// Live 3-Twin Free Mini-Tool backend: POST /api/customer-twins
// Grounded strictly in real companies returned by Exa (/findSimilar + optional /search fallback),
// enriched with Cloudflare Workers AI (with explicit degraded fallback) and protected by per-IP + daily rate limits.

const BLOCKED_DOMAINS = new Set([
  'linkedin.com', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com',
  'wikipedia.org', 'wikimedia.org', 'reddit.com', 'quora.com', 'medium.com', 'substack.com',
  'g2.com', 'capterra.com', 'getapp.com', 'softwareadvice.com', 'trustradius.com', 'trustpilot.com',
  'crunchbase.com', 'pitchbook.com', 'cbinsights.com', 'zoominfo.com', 'apollo.io', 'dnb.com',
  'glassdoor.com', 'indeed.com', 'ziprecruiter.com', 'builtin.com', 'wellfound.com', 'angellist.com',
  'yelp.com', 'bbb.org', 'yellowpages.com', 'manta.com', 'mapquest.com', 'thomasnet.com',
  'bloomberg.com', 'forbes.com', 'reuters.com', 'wsj.com', 'nytimes.com', 'techcrunch.com',
  'businesswire.com', 'prnewswire.com', 'globenewswire.com', 'yahoo.com', 'google.com', 'bing.com',
  'apple.com', 'play.google.com', 'github.com', 'amazon.com', 'sec.gov', 'zavient.com',
]);

const IP_HOURLY_LIMIT = 5;
const GLOBAL_DAILY_LIMIT = 40;
const ENRICH_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const ALERT_TO = 'rmiller@zavient.com';

const CREATE_TWINS_TABLE_SQL = `CREATE TABLE IF NOT EXISTS twins_lookups (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  seeds_json TEXT NOT NULL,
  twins_json TEXT NOT NULL,
  is_preset INTEGER NOT NULL DEFAULT 0,
  referrer TEXT,
  country TEXT,
  city TEXT
)`;

const memCounters = new Map();

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, ' ').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeDomain(raw) {
  const cleaned = stripHtml(raw).toLowerCase().replace(/^["'`(<[\s]+|["'`)>\].,;:\s]+$/g, '');
  if (!cleaned || cleaned.length > 180) return null;
  let host = cleaned;
  if (/^https?:\/\//i.test(host)) {
    try { host = new URL(host).hostname.toLowerCase(); } catch { return null; }
  } else {
    host = host.split(/[/?#\s]/)[0];
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  if (!host || host.length > 120) return null;
  if (/^(localhost|\d{1,3}(?:\.\d{1,3}){3})$/.test(host)) return null;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.arpa')) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) return null;
  const tld = host.split('.').pop();
  if (!tld || tld.length < 2 || tld.length > 15 || /^\d+$/.test(tld)) return null;
  return host;
}

export function parseInputDomains(body) {
  let rawList = [];
  if (Array.isArray(body?.domains)) {
    rawList = body.domains;
  } else if (typeof body?.domains === 'string') {
    rawList = body.domains.split(/[\n,;]+/);
  } else if (typeof body?.input === 'string') {
    rawList = body.input.split(/[\n,;]+/);
  }
  const seen = new Set();
  const valid = [];
  const invalid = [];
  for (const item of rawList.slice(0, 8)) {
    const t = stripHtml(item);
    if (!t) continue;
    const d = normalizeDomain(t);
    if (!d) {
      invalid.push(t.slice(0, 60));
      continue;
    }
    if (!seen.has(d)) {
      seen.add(d);
      valid.push(d);
    }
    if (valid.length >= 3) break;
  }
  return { domains: valid, invalid };
}

function rootDomain(host) {
  const parts = String(host || '').toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const last2 = parts.slice(-2).join('.');
  if (['co.uk', 'com.au', 'co.nz', 'com.br', 'co.jp'].includes(last2) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return last2;
}

function isBlockedHost(host) {
  const r = rootDomain(host);
  return BLOCKED_DOMAINS.has(host) || BLOCKED_DOMAINS.has(r);
}

function cleanCompanyName(title, domain) {
  const fallback = domain.split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const raw = stripHtml(title);
  if (!raw) return fallback;
  const part = raw.split(/\s*(?:\||—|–| - |:)\s*/)[0].trim();
  const candidate = part.length >= 2 && part.length <= 48 ? part : raw.slice(0, 48).trim();
  if (/^(home|welcome|index|about|login|sign in|404)$/i.test(candidate)) return fallback;
  return candidate || fallback;
}

async function incrementCounter(kv, key, ttlSeconds) {
  if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') {
    const raw = await kv.get(key);
    const next = (Number.parseInt(raw || '0', 10) || 0) + 1;
    await kv.put(key, String(next), { expirationTtl: ttlSeconds });
    return next;
  }
  const now = Date.now();
  const cur = memCounters.get(key);
  const count = cur && cur.exp > now ? cur.count + 1 : 1;
  memCounters.set(key, { count, exp: now + ttlSeconds * 1000 });
  return count;
}

export function resetCustomerTwinsRateLimitsForTest() {
  memCounters.clear();
}

export async function checkRateLimits(env, ip, now = new Date()) {
  const iso = now.toISOString();
  const dayKey = `twins:day:${iso.slice(0, 10).replace(/-/g, '')}`;
  const hourKey = `twins:ip:${String(ip || 'unknown').slice(0, 64)}:${iso.slice(0, 13).replace(/[-T:]/g, '')}`;
  const kv = env.TRACKING_ALERTS || env.TWINS_RATE_KV || null;
  const ipLimit = Number(env.TWINS_IP_HOURLY_LIMIT) || IP_HOURLY_LIMIT;
  const dayLimit = Number(env.TWINS_GLOBAL_DAILY_LIMIT) || GLOBAL_DAILY_LIMIT;

  const ipCount = await incrementCounter(kv, hourKey, 3600);
  if (ipCount > ipLimit) {
    return { ok: false, reason: 'ip_hourly', limit: ipLimit };
  }
  const dayCount = await incrementCounter(kv, dayKey, 90000);
  if (dayCount > dayLimit) {
    return { ok: false, reason: 'global_daily', limit: dayLimit };
  }
  return { ok: true, ipCount, dayCount };
}

async function fetchExaJson(endpoint, payload, apiKey, fetchFn) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5500);
  try {
    const res = await fetchFn(`https://api.exa.ai/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const txt = (await res.text().catch(() => 'unreadable body')).slice(0, 160);
      throw new Error(`Exa ${endpoint} HTTP ${res.status}: ${txt}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function collectCandidates(results, inputRoots, candidateMap) {
  for (const item of Array.isArray(results) ? results : []) {
    const host = normalizeDomain(item?.url || '');
    if (!host) continue;
    const root = rootDomain(host);
    if (inputRoots.has(root) || isBlockedHost(host)) continue;
    if (candidateMap.has(root)) continue;
    const snippet = stripHtml(item?.text || item?.highlights?.[0] || '').slice(0, 420);
    candidateMap.set(root, {
      domain: root,
      url: `https://${root}`,
      name: cleanCompanyName(item?.title, root),
      snippet,
    });
  }
}

function deterministicTwins(candidates, domains) {
  const seedLabel = domains.slice(0, 2).join(' and ');
  return candidates.slice(0, 3).map((c) => {
    const firstSentence = c.snippet
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .find((s) => s.length >= 25 && s.length <= 150);
    const why = firstSentence
      ? firstSentence
      : `Operates in the same B2B category and buyer footprint as ${seedLabel}.`;
    const angle = `Reference peer workflows at ${domains[0]} and share a concise 1-page outcome benchmark.`;
    return {
      name: c.name,
      domain: c.domain,
      url: c.url,
      whyMatch: why.slice(0, 160),
      openingAngle: angle.slice(0, 160),
    };
  });
}

async function synthesizeWithWorkersAi(ai, domains, candidates) {
  if (!ai || typeof ai.run !== 'function' || candidates.length === 0) return null;
  const candidateRows = candidates.slice(0, 6).map((c, idx) =>
    `${idx + 1}. domain=${c.domain} | title=${c.name} | excerpt=${c.snippet || '(no snippet)'}`
  ).join('\n');

  const messages = [
    {
      role: 'system',
      content: [
        'You are a B2B sales research analyst selecting the 3 best real lookalike companies from a verified candidate list.',
        'RULES:',
        '- Choose EXACTLY 3 domains from the numbered candidate list below. NEVER invent or alter a domain.',
        '- Never pick directories, blogs, news sites, or social networks.',
        '- For each pick, write crisp, plain-English single sentences (max 16 words each):',
        '  1. name: clean company name (no slogans)',
        '  2. domain: exact domain from the candidate list',
        '  3. whyMatch: 1 specific line explaining why this company resembles the seed accounts',
        '  4. openingAngle: 1 specific line a sales rep could use to open a call or email',
        '- Return strict JSON only: {"twins":[{"name":"...","domain":"...","whyMatch":"...","openingAngle":"..."}]}',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Seed best-customer domains: ${domains.join(', ')}\n\nVerified candidate companies:\n${candidateRows}`,
    },
  ];

  const result = await ai.run(ENRICH_MODEL, {
    messages,
    max_tokens: 550,
    temperature: 0.1,
    response_format: { type: 'json_object' },
  });
  const raw = result?.response ?? result?.result?.response ?? result?.choices?.[0]?.message?.content;
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const list = Array.isArray(parsed?.twins) ? parsed.twins : [];
  const byDomain = new Map(candidates.map((c) => [c.domain, c]));
  const verified = [];
  const used = new Set();
  for (const item of list) {
    const dom = normalizeDomain(item?.domain || '');
    const root = dom ? rootDomain(dom) : '';
    const source = byDomain.get(root);
    if (!source || used.has(root)) continue;
    used.add(root);
    verified.push({
      name: stripHtml(item?.name || source.name).slice(0, 60) || source.name,
      domain: source.domain,
      url: source.url,
      whyMatch: stripHtml(item?.whyMatch || '').slice(0, 170) || `Matches buyer profile of ${domains[0]}.`,
      openingAngle: stripHtml(item?.openingAngle || '').slice(0, 170) || `Lead with a concise benchmark from similar teams like ${domains[0]}.`,
    });
    if (verified.length >= 3) break;
  }
  return verified.length >= 3 ? verified : null;
}

async function recordTwinLookup(env, entry) {
  if (!env.ASK_AI_DB || typeof env.ASK_AI_DB.prepare !== 'function') return;
  try {
    await env.ASK_AI_DB.prepare(CREATE_TWINS_TABLE_SQL).run();
    await env.ASK_AI_DB.prepare(
      `INSERT INTO twins_lookups (id, created_at, seeds_json, twins_json, is_preset, referrer, country, city)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
    )
      .bind(
        crypto.randomUUID(),
        entry.createdAt,
        JSON.stringify(entry.seeds),
        JSON.stringify(entry.twins),
        entry.isPreset ? 1 : 0,
        entry.referrer,
        entry.country,
        entry.city
      )
      .run();
  } catch (err) {
    console.error(JSON.stringify({
      type: 'zavient_customer_twins_d1_error',
      error: String(err?.message || err || 'D1 write failed'),
    }));
  }
}

async function sendCustomSearchAlert(env, entry) {
  if (entry.isPreset) return;
  if (!env.ASK_AI_EMAIL || typeof env.ASK_AI_EMAIL.send !== 'function') {
    console.error(JSON.stringify({
      type: 'zavient_customer_twins_alert_unconfigured',
      seeds: entry.seeds,
    }));
    return;
  }
  const fromEmail = String(env.ASK_AI_EMAIL_FROM || 'tracking@alerts.zavient.com').trim();
  const twinLines = entry.twins.map((t, i) => `${i + 1}. ${t.name} (${t.domain}) — ${t.whyMatch}`);
  const location = [entry.city, entry.country].filter(Boolean).join(', ') || 'Unknown';
  const text = [
    'A live visitor searched custom customer domains on zavient.com/sales-engine.',
    '',
    `Searched domains: ${entry.seeds.join(', ')}`,
    `Location: ${location}`,
    `Referrer: ${entry.referrer || '(direct / none)'}`,
    `Timestamp: ${entry.createdAt}`,
    '',
    '3 Twins Shown:',
    ...twinLines,
  ].join('\n');
  try {
    await env.ASK_AI_EMAIL.send({
      from: { name: 'Zavient Twin Tool', email: fromEmail },
      to: ALERT_TO,
      subject: `[Zavient Twin Tool] Custom search: ${entry.seeds.join(', ')}`.slice(0, 200),
      text,
    });
  } catch (err) {
    console.error(JSON.stringify({
      type: 'zavient_customer_twins_alert_error',
      seeds: entry.seeds,
      error: String(err?.message || err || 'email alert failed'),
    }));
  }
}

export async function handleCustomerTwins(request, env = {}, ctxOrOpts = {}) {
  const fetchFn = typeof ctxOrOpts?.fetchFn === 'function' ? ctxOrOpts.fetchFn : fetch;
  const waitUntil = typeof ctxOrOpts?.waitUntil === 'function' ? ctxOrOpts.waitUntil.bind(ctxOrOpts) : null;
  if (request.method !== 'POST') {
    return new Response('method not allowed', { status: 405, headers: { Allow: 'POST' } });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: 'Please send valid JSON with 1 to 3 customer domains.' }, { status: 400 });
  }

  const isPreset = body?.isPreset === true;
  const { domains, invalid } = parseInputDomains(body);
  if (domains.length === 0) {
    return Response.json(
      {
        ok: false,
        error: invalid.length
          ? `Could not read a valid website domain from "${invalid[0]}". Try domains like servicetrade.com or vantaca.com.`
          : 'Enter 1 to 3 customer website domains (for example: servicetrade.com, vantaca.com).',
      },
      { status: 400 }
    );
  }

  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || 'unknown';
  const rate = await checkRateLimits(env, ip);
  if (!rate.ok) {
    return Response.json(
      {
        ok: false,
        rateLimited: true,
        error: rate.reason === 'global_daily'
          ? 'Live demo capacity is full for today. Drop your email below and Russell will send 10 scored twins within 24 hours.'
          : 'You hit the hourly live preview limit (5 lookups/hour). Drop your email below for a full 10-twin sample in 24 hours.',
      },
      { status: 429 }
    );
  }

  const apiKey = String(env.EXA_API_KEY || '').trim();
  if (!apiKey) {
    console.error(JSON.stringify({ type: 'zavient_customer_twins_unconfigured', reason: 'EXA_API_KEY missing' }));
    return Response.json(
      {
        ok: false,
        error: 'Live twin lookup is temporarily offline. Drop your email below and Russell will send 10 twins within 24 hours.',
      },
      { status: 503 }
    );
  }

  const inputRoots = new Set(domains.map(rootDomain));
  const excludeDomains = [...new Set([...domains, ...inputRoots, ...BLOCKED_DOMAINS])].slice(0, 60);
  const candidates = new Map();
  const upstreamErrors = [];

  // Primary grounded call: Exa /findSimilar on the first seed domain.
  try {
    const similarRes = await fetchExaJson(
      'findSimilar',
      {
        url: `https://${domains[0]}`,
        numResults: 8,
        excludeDomains,
        contents: { text: { maxCharacters: 420 } },
      },
      apiKey,
      fetchFn
    );
    collectCandidates(similarRes?.results, inputRoots, candidates);
  } catch (err) {
    const msg = String(err?.message || err || 'findSimilar failed');
    upstreamErrors.push(msg);
    console.error(JSON.stringify({ type: 'zavient_customer_twins_exa_error', endpoint: 'findSimilar', error: msg }));
  }

  // Fallback grounded call ONLY if fewer than 3 clean company domains came back.
  if (candidates.size < 3) {
    try {
      const searchRes = await fetchExaJson(
        'search',
        {
          query: `B2B companies similar to ${domains.join(', ')}`,
          category: 'company',
          numResults: 8,
          excludeDomains,
          contents: { text: { maxCharacters: 420 } },
        },
        apiKey,
        fetchFn
      );
      collectCandidates(searchRes?.results, inputRoots, candidates);
    } catch (err) {
      const msg = String(err?.message || err || 'search failed');
      upstreamErrors.push(msg);
      console.error(JSON.stringify({ type: 'zavient_customer_twins_exa_error', endpoint: 'search', error: msg }));
    }
  }

  const list = [...candidates.values()];
  if (list.length === 0) {
    if (upstreamErrors.length > 0) {
      return Response.json(
        {
          ok: false,
          error: 'Live web lookup hit an upstream error. Drop your work email below and Russell will send 10 verified twins within 24 hours.',
          details: upstreamErrors.slice(0, 2),
        },
        { status: 502 }
      );
    }
    return Response.json(
      {
        ok: false,
        error: 'We could not find enough public web signals for those exact domains. Drop your email below and Russell will build your 10-twin list manually within 24 hours.',
      },
      { status: 404 }
    );
  }

  let twins = null;
  let aiDegraded = false;
  try {
    twins = await synthesizeWithWorkersAi(env.AI, domains, list);
  } catch (err) {
    aiDegraded = true;
    console.error(JSON.stringify({
      type: 'zavient_customer_twins_ai_fallback',
      error: String(err?.message || err || 'Workers AI synthesis failed'),
    }));
  }
  if (!twins) {
    twins = deterministicTwins(list, domains);
  }

  const finalTwins = twins.slice(0, 3);
  const entry = {
    createdAt: new Date().toISOString(),
    seeds: domains,
    twins: finalTwins,
    isPreset,
    referrer: String(request.headers.get('referer') || request.headers.get('referrer') || '').slice(0, 300),
    country: String(request.cf?.country || '').slice(0, 16),
    city: String(request.cf?.city || '').slice(0, 80),
  };

  const sideEffects = Promise.all([
    recordTwinLookup(env, entry),
    sendCustomSearchAlert(env, entry),
  ]);
  if (waitUntil) {
    waitUntil(sideEffects);
  } else {
    await sideEffects;
  }

  return Response.json({
    ok: true,
    seeds: domains,
    twins: finalTwins,
    isPreset,
    grounded: true,
    source: 'exa',
    ...(aiDegraded ? { degraded: 'deterministic_summary' } : {}),
  });
}
