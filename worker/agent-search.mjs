// Live JSON search endpoint for AI agents and CLI tools: GET /api/search?q=<query>&limit=<n>&section=<section>
// Reads the static site-search-index.json asset built by src/lib/build-search-index.mjs and returns ranked JSON.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const JSON_HEADERS = {
  ...CORS_HEADERS,
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=300',
};

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function expandTerms(tokens, synonyms = {}) {
  const expanded = new Set(tokens);
  for (const t of tokens) {
    const syns = synonyms[t];
    if (Array.isArray(syns)) {
      for (const s of syns) {
        for (const piece of tokenize(s)) expanded.add(piece);
      }
    }
  }
  return [...expanded];
}

export function scoreDoc(doc, rawQuery, terms, expandedTerms) {
  const q = rawQuery.toLowerCase().trim();
  const title = String(doc.t || '').toLowerCase();
  const h1 = String(doc.h || '').toLowerCase();
  const desc = String(doc.d || '').toLowerCase();
  const url = String(doc.u || '').toLowerCase();
  const section = String(doc.s || '').toLowerCase();
  const headings = Array.isArray(doc.k) ? doc.k.join(' ').toLowerCase() : '';

  let score = 0;

  if (q.length >= 2) {
    if (title.includes(q)) score += 40;
    if (h1 && h1.includes(q)) score += 30;
    if (headings.includes(q)) score += 22;
    if (desc.includes(q)) score += 16;
    if (url.includes(q.replace(/\s+/g, '-'))) score += 24;
  }

  let matchedCore = 0;
  for (const term of terms) {
    let hit = false;
    if (title.includes(term)) { score += 14; hit = true; }
    if (h1 && h1.includes(term)) { score += 10; hit = true; }
    if (url.includes(term)) { score += 9; hit = true; }
    if (headings.includes(term)) { score += 7; hit = true; }
    if (desc.includes(term)) { score += 5; hit = true; }
    if (section.includes(term)) { score += 3; hit = true; }
    if (hit) matchedCore += 1;
  }

  // Bonus when every query term matches somewhere in the document
  if (terms.length > 1 && matchedCore === terms.length) {
    score += 18;
  }

  // Synonym expansion gives lighter credit so exact matches always win
  const coreSet = new Set(terms);
  for (const term of expandedTerms) {
    if (coreSet.has(term)) continue;
    if (title.includes(term)) score += 5;
    else if (headings.includes(term) || desc.includes(term)) score += 2;
  }

  return score;
}

export function searchIndexDocs(index, rawQuery, { limit = 10, section = '', origin = 'https://zavient.com' } = {}) {
  const docs = Array.isArray(index?.docs) ? index.docs : [];
  const synonyms = index?.synonyms && typeof index.synonyms === 'object' ? index.synonyms : {};
  const q = String(rawQuery || '').trim();
  const secFilter = String(section || '').trim().toLowerCase();
  const clampedLimit = Math.max(1, Math.min(50, Number.parseInt(String(limit || 10), 10) || 10));

  const filtered = secFilter
    ? docs.filter((d) => String(d.s || '').toLowerCase() === secFilter)
    : docs;

  if (!q) {
    const results = filtered.slice(0, clampedLimit).map((d) => ({
      title: d.t,
      url: `${origin}${d.u}`,
      path: d.u,
      snippet: d.d || '',
      section: d.s || 'Guides',
      headings: Array.isArray(d.k) ? d.k : [],
      score: 1,
    }));
    return {
      query: '',
      total: filtered.length,
      limit: clampedLimit,
      results,
    };
  }

  const terms = tokenize(q);
  const expanded = expandTerms(terms, synonyms);

  const scored = [];
  for (const doc of filtered) {
    const score = scoreDoc(doc, q, terms, expanded);
    if (score > 0) scored.push({ doc, score });
  }

  scored.sort((a, b) => b.score - a.score || a.doc.t.localeCompare(b.doc.t));

  return {
    query: q,
    total: scored.length,
    limit: clampedLimit,
    results: scored.slice(0, clampedLimit).map(({ doc, score }) => ({
      title: doc.t,
      url: `${origin}${doc.u}`,
      path: doc.u,
      snippet: doc.d || '',
      section: doc.s || 'Guides',
      headings: Array.isArray(doc.k) ? doc.k : [],
      score,
    })),
  };
}

export async function handleAgentSearch(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed. Use GET /api/search?q=...' }), {
      status: 405,
      headers: { ...JSON_HEADERS, Allow: 'GET, OPTIONS' },
    });
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
  const limit = url.searchParams.get('limit') || '10';
  const section = url.searchParams.get('section') || '';

  if (!env?.ASSETS || typeof env.ASSETS.fetch !== 'function') {
    return new Response(JSON.stringify({ error: 'Search index asset binding unavailable' }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  const indexUrl = new URL('/assets/site-search-index.json', url.origin);
  const assetRes = await env.ASSETS.fetch(new Request(indexUrl.toString(), { method: 'GET' }));
  if (!assetRes.ok) {
    return new Response(JSON.stringify({ error: 'Search index not found' }), {
      status: 503,
      headers: JSON_HEADERS,
    });
  }

  let index;
  try {
    index = await assetRes.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Search index unreadable' }), {
      status: 502,
      headers: JSON_HEADERS,
    });
  }

  const origin = url.hostname === 'zavient.com' ? 'https://zavient.com' : url.origin;
  const payload = searchIndexDocs(index, q, { limit, section, origin });

  return new Response(
    JSON.stringify({
      ...payload,
      indexUrl: `${origin}/search-index.json`,
      llmsTxt: `${origin}/llms.txt`,
      forAgents: `${origin}/for-agents.html`,
    }),
    { status: 200, headers: JSON_HEADERS }
  );
}
