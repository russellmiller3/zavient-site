// Two-layer inbound lead spam filter for zavient.com POST /api/lead.
// Layer 1: high-precision vendor-pitch signatures (instant, $0, zero false positives on real buyers).
// Layer 2: Cloudflare Workers AI semantic classifier (3.5s timeout, strict >= 0.85 spam threshold, fails open with loud warning).

const SAFE_SENDER_DOMAINS = new Set(['zavient.com', 'zarlent.com']);
const SAFE_SOURCES = new Set(['playbook-monthly-alert', 'sales-engine-live-twin-tool']);
const SPAM_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SPAM_AI_TIMEOUT_MS = 5000;
const SPAM_AI_MIN_CONFIDENCE = 0.85;

const SYSTEM_PROMPT = [
  'You classify inbound website contact-form submissions for Zavient, an independent AI & ML consulting firm serving mid-market companies, private equity firms, and family offices.',
  'Return ONLY compact JSON: {"verdict":"spam"|"real_lead","confidence":0.0,"reason":"short reason"}.',
  'Label "spam" ONLY when the sender is unmistakably trying to SELL or PITCH their own services/products TO Zavient (such as SEO, web design, lead generation, pay-per-appointment sales, virtual assistants, offshore staffing, contact-form blasting, guest posts/backlinks, video/podcast editing, social media marketing, business loans/MCA, crypto, or gibberish).',
  'Label "real_lead" for ANY prospective AI/ML consulting buyer, company asking about their own workflow, CFO/COO/PE/family office inquiry, investor/acquirer note, partnership inquiry, journalist/press inquiry, or anything ambiguous.',
  'When in doubt, ALWAYS return "real_lead". False positives on real clients are unacceptable.',
].join(' ');

function emailDomain(email) {
  const at = String(email || '').trim().toLowerCase().lastIndexOf('@');
  return at >= 0 ? String(email).trim().toLowerCase().slice(at + 1) : '';
}

export function detectVendorPitchSpam(data = {}) {
  const domain = emailDomain(data.email);
  if (SAFE_SENDER_DOMAINS.has(domain)) return { spam: false, layer: 'safe_domain', reason: 'internal domain' };
  if (SAFE_SOURCES.has(String(data.source || '').trim())) return { spam: false, layer: 'safe_source', reason: 'known signup source' };

  const text = `${data.name || ''}\n${data.company || ''}\n${data.email || ''}\n${data.workflow || ''}`;
  const body = String(data.workflow || '').toLowerCase();

  // 1. Contact-form spam blasters (e.g. coldmy.com)
  if (
    domain === 'coldmy.com' ||
    /\bcoldmy\.com\b/i.test(text) ||
    (/contact form/i.test(body) && /(outreach through website contact forms|reading this in your own contact form|first 500 free|contact forms on the target)/i.test(body))
  ) {
    return { spam: true, layer: 'deterministic', confidence: 0.99, reason: 'contact-form outreach blaster' };
  }

  // 2. Pay-per-appointment / SEO / web-design lead-gen pitches (e.g. seoleadsxpert.com)
  if (
    /(per attended appointment|zero payment for no-shows|appointments already booked for your team|qualified seo and web design)/i.test(body) ||
    (/100%\s*exclusive leads/i.test(body) && /(we offer|booked|appointment|prospects interested in your services)/i.test(body)) ||
    (/(seoleads|leadgen|rankboost|backlink|guestpost)/i.test(domain) && /(we offer|we provide|exclusive leads|booked|seo|web design|generate new business)/i.test(body))
  ) {
    return { spam: true, layer: 'deterministic', confidence: 0.99, reason: 'cold SEO/lead-gen appointment pitch' };
  }

  // 3. Virtual Assistant / MAVIS / offshore staffing blasts
  if (
    /(my advanced virtual intelligent system|trained human virtual assistant|virtual assistants who work alongside|delegate tasks to one trained va|pass tasks to your human virtual assistant)/i.test(body) ||
    (/virtual assistant/i.test(body) && /(we offer|we provide|full-time or part-time)/i.test(body) && /(social media|lead generation|graphic design|video editing|backend operations)/i.test(body))
  ) {
    return { spam: true, layer: 'deterministic', confidence: 0.98, reason: 'cold VA agency blast' };
  }

  // 4. Guest-post / backlink / link-insertion sales
  if (
    /(guest post|link insertion|do-?follow backlink|sponsored post|paid placement)/i.test(body) &&
    /(we offer|pricing|rate card|publish on|high da|dr\s*[4-9]\d|list of sites|your blog|your website)/i.test(body)
  ) {
    return { spam: true, layer: 'deterministic', confidence: 0.97, reason: 'cold backlink/guest-post pitch' };
  }

  // 5. Merchant cash advance / cold working-capital funding blasts
  if (
    /(merchant cash advance|same-day business funding|unsecured working capital|pre-approved for up to \$|funding options for your business)/i.test(body)
  ) {
    return { spam: true, layer: 'deterministic', confidence: 0.97, reason: 'cold business-funding spam' };
  }

  return { spam: false, layer: 'deterministic', reason: 'no deterministic match' };
}

function parseAiVerdict(raw) {
  const payload = raw?.response ?? raw?.result?.response ?? raw?.choices?.[0]?.message?.content ?? raw;
  let parsed = null;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    parsed = payload;
  } else {
    const text = String(payload || '');
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      parsed = JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
  const verdict = String(parsed?.verdict || '').trim().toLowerCase();
  const confidence = Number(parsed?.confidence);
  const reason = String(parsed?.reason || '').trim().slice(0, 160);
  if ((verdict !== 'spam' && verdict !== 'real_lead') || !Number.isFinite(confidence)) return null;
  return { verdict, confidence, reason };
}

export async function classifyLeadSpam(data = {}, env = {}) {
  const det = detectVendorPitchSpam(data);
  if (det.spam || det.layer === 'safe_domain' || det.layer === 'safe_source') {
    return det;
  }

  if (!env?.AI || typeof env.AI.run !== 'function') {
    return { spam: false, layer: 'none', confidence: 0, reason: 'ai binding unset' };
  }

  const userPrompt = [
    `Name: ${data.name || ''}`,
    `Email: ${data.email || ''}`,
    `Company/Role: ${data.company || ''}`,
    `Page: ${data.page || ''}`,
    `Topic: ${data.job || ''}`,
    `Message:\n${String(data.workflow || '').slice(0, 1200)}`,
  ].join('\n');

  try {
    const model = String(env.LEAD_SPAM_MODEL || SPAM_AI_MODEL).trim();
    let timer;
    const result = await Promise.race([
      env.AI.run(model, {
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 140,
        temperature: 0.1,
        response_format: {
          type: 'json_schema',
          json_schema: {
            type: 'object',
            properties: {
              verdict: { type: 'string', enum: ['spam', 'real_lead'] },
              confidence: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['verdict', 'confidence', 'reason'],
          },
        },
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('ai_timeout')), SPAM_AI_TIMEOUT_MS);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });

    const parsed = parseAiVerdict(result);
    if (!parsed) {
      const sample = JSON.stringify(result).slice(0, 140);
      const warning = `AI spam classifier returned unparseable output (${sample}) — delivered fail-open for review`;
      console.error(JSON.stringify({ type: 'zavient_lead_spam_ai_unparseable', email: data.email, sample }));
      return { spam: false, layer: 'ai_fallback', confidence: 0, reason: 'unparseable ai response', warning };
    }
    if (parsed.verdict === 'spam' && parsed.confidence >= SPAM_AI_MIN_CONFIDENCE) {
      return { spam: true, layer: 'ai', confidence: parsed.confidence, reason: parsed.reason || 'semantic spam' };
    }
    return { spam: false, layer: 'ai', confidence: parsed.confidence, reason: parsed.reason || 'real lead' };
  } catch (err) {
    const detail = String(err?.message || err || 'ai error').slice(0, 160);
    const warning = `AI spam classifier failed (${detail}) — delivered fail-open for review`;
    console.error(JSON.stringify({
      type: 'zavient_lead_spam_ai_fallback',
      email: data.email,
      error: detail,
    }));
    return { spam: false, layer: 'ai_fallback', confidence: 0, reason: 'ai error fail-open', warning };
  }
}
