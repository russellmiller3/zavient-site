// Cloudflare Worker in front of the static site (dist/). Static files are served by Cloudflare directly; this
// script runs for:
//   - "/" -> serves "/index.html" while html_handling is "none"
//   - "/api/lead" -> delivers diagnostic requests via LEAD_SHEET_URL and/or ASK_AI_EMAIL (rmiller@zavient.com)
//   - "/api/t/o/<id>.gif" -> 1x1 transparent open-tracking pixel (logs to LEAD_SHEET_URL if set)
//   - "/api/t/c/<id>?u=<url>" -> safe click-tracking redirect (only zavient.com and calendar.app.google)
import { notifyTrackingEvent } from './tracking-alerts.js';
import { ask } from './ask-ai-kit/ask.mjs';
import { lead as askLead } from './ask-ai-kit/lead.mjs';
import { transcripts as askTranscripts } from './ask-ai-kit/transcripts.mjs';
import { usage as askUsage } from './ask-ai-kit/usage.mjs';
import { voice as askVoice } from './ask-ai-kit/voice.mjs';
import { logSiteSearch, querySiteSearch } from './search-log.mjs';
import { handleAgentSearch } from './agent-search.mjs';
import { handleCustomerTwins } from './customer-twins.mjs';
import { handleSubscribe } from './subscribe.mjs';
import { classifyLeadSpam } from './lead-spam.mjs';

const askRoutes = {
  '/api/ask': { method: 'POST', handler: ask, limit: 'ASK_AI_QUESTION_LIMIT' },
  '/api/ask-lead': { method: 'POST', handler: askLead },
  '/api/ask-transcripts': { method: 'GET', handler: askTranscripts },
  '/api/ask-usage': { method: 'GET', handler: askUsage },
  '/api/ask-voice': { method: 'POST', handler: askVoice },
  '/api/search-log': { method: 'POST', handler: logSiteSearch, limit: 'ASK_AI_QUESTION_LIMIT' },
  '/api/search-queries': { method: 'GET', handler: querySiteSearch },
};

const LEAD_FIELDS = ['name', 'email', 'company', 'workflow', 'page', 'job'];
const PIXEL_GIF = Uint8Array.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 128, 0, 0, 0, 0, 0, 255, 255, 255,
  33, 249, 4, 1, 0, 0, 0, 0, 44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 68, 1, 0, 59,
]);
const ALLOWED_REDIRECT_HOSTS = new Set(['zavient.com', 'www.zavient.com', 'calendar.app.google']);

function logTrackEvent(env, ctx, payload) {
  console.log(JSON.stringify({ type: 'zavient_email_track', ts: new Date().toISOString(), ...payload }));
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(notifyTrackingEvent(env, payload).catch((error) => {
      console.error(JSON.stringify({ type: 'zavient_tracking_alert_failed', track_id: payload.track_id, error: error.message }));
    }));
  }
  if (!env.LEAD_SHEET_URL) return;
  const req = fetch(env.LEAD_SHEET_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      form_name: 'zavient-email-track',
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      data: payload,
    }),
  }).catch(() => {});
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(req);
}

const LEAD_ALERT_TO = 'rmiller@zavient.com';

async function parseLeadPayload(request) {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('application/json')) {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid json');
    return (key) => body[key];
  }
  const form = await request.formData();
  return (key) => form.get(key);
}

function buildLeadEmail(lead, env, spamWarning = '') {
  const { data } = lead;
  const fromEmail = String(env.ASK_AI_EMAIL_FROM || 'tracking@alerts.zavient.com').trim();
  const subjectName = data.name || data.email;
  const subjectSuffix = data.company ? ` (${data.company})` : '';
  const metaLines = [
    `Name: ${data.name}`,
    `Email: ${data.email}`,
    data.company ? `Company / Role: ${data.company}` : null,
    data.job ? `Topic / Job: ${data.job}` : null,
    data.page ? `Page: ${data.page}` : null,
    data.source ? `Source: ${data.source}` : null,
    data.industry ? `Industry: ${data.industry}` : null,
    spamWarning ? `Spam Filter Warning: ${spamWarning}` : null,
  ].filter(Boolean);
  const text = [
    'New lead submitted on zavient.com',
    '',
    ...metaLines,
    '',
    'Workflow / Message:',
    data.workflow,
    '',
    `Lead ID: ${lead.id}`,
    `Submitted: ${lead.created_at}`,
  ].join('\n');
  return {
    from: { name: 'Zavient Leads', email: fromEmail },
    to: LEAD_ALERT_TO,
    replyTo: data.email,
    subject: `[Zavient Lead] ${subjectName}${subjectSuffix}`.slice(0, 200),
    text,
  };
}

async function handleLead(request, env) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
  let getField;
  try {
    getField = await parseLeadPayload(request);
  } catch {
    return new Response('bad form', { status: 400 });
  }
  if (getField('company_fax')) return new Response('ok');
  const read = (key) => String(getField(key) ?? '').trim().slice(0, 2000);
  const data = {};
  for (const field of LEAD_FIELDS) data[field] = read(field);
  if (!data.workflow) data.workflow = read('message') || read('notes');
  const source = read('source');
  const industry = read('industry');
  if (source) data.source = source;
  if (industry) data.industry = industry;
  if (!data.name && source === 'playbook-monthly-alert') data.name = '(Playbook alert subscriber)';
  if (!data.name && source === 'sales-engine-live-twin-tool') data.name = '(10-Twin Unlock Lead)';
  if (!data.name || !data.workflow || !/^\S+@\S+\.\S+$/.test(data.email)) {
    return new Response('missing a required field', { status: 400 });
  }
  const hasSheet = Boolean(env.LEAD_SHEET_URL);
  const hasEmail = Boolean(env.ASK_AI_EMAIL && typeof env.ASK_AI_EMAIL.send === 'function');
  if (!hasSheet && !hasEmail) return new Response('lead receiver not configured', { status: 503 });

  const spamCheck = await classifyLeadSpam(data, env);
  if (spamCheck.spam) {
    console.log(JSON.stringify({
      type: 'zavient_lead_spam_blocked',
      lead_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      layer: spamCheck.layer,
      reason: spamCheck.reason,
      confidence: spamCheck.confidence ?? null,
      name: data.name,
      email: data.email,
      company: data.company,
      page: data.page,
      snippet: data.workflow.slice(0, 240),
    }));
    return Response.json({ ok: true, filtered: true });
  }

  const lead = { form_name: 'zavient-diagnostic', id: crypto.randomUUID(), created_at: new Date().toISOString(), data };
  const delivered = [];
  const errors = [];

  if (hasSheet) {
    try {
      const saved = await fetch(env.LEAD_SHEET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(lead),
      });
      const answer = (await saved.text()).trim();
      if (saved.ok && (answer === 'ok' || answer === 'duplicate')) {
        delivered.push('sheet');
      } else {
        errors.push(`sheet:${saved.status}:${answer.slice(0, 120)}`);
      }
    } catch (err) {
      errors.push(`sheet:${String(err?.message || err || 'unreachable')}`);
    }
  }

  if (hasEmail) {
    try {
      await env.ASK_AI_EMAIL.send(buildLeadEmail(lead, env, spamCheck.warning || ''));
      delivered.push('email');
    } catch (err) {
      errors.push(`email:${String(err?.message || err || 'send failed')}`);
    }
  }

  if (delivered.length === 0) {
    console.error(JSON.stringify({ type: 'zavient_lead_delivery_failed', lead_id: lead.id, errors }));
    return Response.json({ ok: false, error: 'lead delivery failed', details: errors }, { status: 502 });
  }

  if (errors.length > 0) {
    console.error(JSON.stringify({ type: 'zavient_lead_partial_delivery', lead_id: lead.id, delivered, errors }));
  }

  return Response.json({ ok: true, delivered: delivered.join('+') });
}

function handleOpenPixel(url, request, env, ctx) {
  const id = url.pathname.replace(/^\/api\/t\/o\//, '').replace(/\.gif$/i, '').slice(0, 120);
  if (request.method === 'GET') logTrackEvent(env, ctx, {
    event: 'open',
    track_id: id,
    user_agent: (request.headers.get('user-agent') || '').slice(0, 200),
  });
  return new Response(PIXEL_GIF, {
    status: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    },
  });
}

function handleClickRedirect(url, request, env, ctx) {
  const id = url.pathname.replace(/^\/api\/t\/c\//, '').slice(0, 120);
  const rawTarget = url.searchParams.get('u') || 'https://zavient.com/';
  let target;
  try {
    target = new URL(rawTarget);
  } catch {
    return new Response('invalid url', { status: 400 });
  }
  if (target.protocol !== 'https:' || !ALLOWED_REDIRECT_HOSTS.has(target.hostname)) {
    return new Response('redirect host not allowed', { status: 400 });
  }
  if (request.method === 'GET') logTrackEvent(env, ctx, {
    event: 'click',
    track_id: id,
    target: target.toString().slice(0, 500),
    user_agent: (request.headers.get('user-agent') || '').slice(0, 200),
  });
  return Response.redirect(target.toString(), 302);
}

export default {
  async fetch(request, env, ctx) {
    const res = await route(request, env, ctx);
    // SEO rule 12 (SEO-ARCHITECTURE.md): only zavient.com may be indexed. Branch previews and the workers.dev
    // address serve the same pages, so they say noindex in a header that covers every file type.
    if (new URL(request.url).hostname === 'zavient.com') return res;
    const out = new Response(res.body, res);
    out.headers.set('X-Robots-Tag', 'noindex');
    return out;
  },
};

// Analytics tags Plausible reads from the address. A page address carrying only these is served as is (its
// canonical tag names the clean address), so a visit from a tagged link is still credited to its source.
const TRACKING_PARAM = /^(?:utm_[a-z]+|ref|source|gclid|fbclid|msclkid)$/i;
const isPagePath = (p) => !p.startsWith('/api/') && (p.endsWith('/') || p.endsWith('.html') || !/\.[a-z0-9]+$/i.test(p));

// SEO rules 1 and 5 (SEO-ARCHITECTURE.md): one address per page, reached in one 301 hop. www goes to the apex,
// /index.html goes to /, and any other value after '?' on a page address (such as /?tid=x or
// ?workflow=ap) moves after '#', which search engines ignore and the free tools read. Returns null when the
// address is already canonical.
export function canonicalPageUrl(href) {
  const url = new URL(href);
  let moved = false;
  if (url.hostname === 'www.zavient.com') { url.hostname = 'zavient.com'; moved = true; }
  if (url.pathname === '/index.html') { url.pathname = '/'; moved = true; }
  if (url.search && isPagePath(url.pathname)) {
    const keep = new URLSearchParams();
    const move = new URLSearchParams();
    for (const [k, v] of url.searchParams) (TRACKING_PARAM.test(k) ? keep : move).append(k, v);
    if ([...move].length) {
      url.search = keep.toString();
      url.hash = move.toString();
      moved = true;
    }
  }
  return moved ? url.toString() : null;
}

const ZEON_ALLOWED_RECIPIENTS = new Set(['rmiller@zavient.com', 'russellmiller486@gmail.com']);

function decodeAttachmentBytes(rawContent) {
  if (rawContent instanceof Uint8Array) return rawContent;
  if (rawContent instanceof ArrayBuffer) return new Uint8Array(rawContent);
  const compact = String(rawContent || '').replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!compact) return new Uint8Array(0);
  const rem = compact.length % 4;
  if (rem === 1) throw new Error('invalid base64 attachment content');
  const padded = rem === 0 ? compact : compact + '='.repeat(4 - rem);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/.test(padded)) {
    throw new Error('invalid base64 attachment content');
  }
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function mapZeonAttachment(item, { forceInline = false } = {}) {
  const contentId = String(item?.contentId || '').replace(/[<>]/g, '').trim().slice(0, 120);
  const isInline = forceInline || (item?.disposition === 'inline' && Boolean(contentId));
  if (forceInline && (!item?.content || !contentId)) return null;
  const content = decodeAttachmentBytes(item?.content || '');
  if (forceInline && content.byteLength === 0) return null;
  return {
    filename: String(item?.filename || (isInline ? `${contentId}.png` : 'attachment.bin')).slice(0, 180),
    type: String(item?.type || (isInline ? 'image/png' : 'application/octet-stream')),
    content,
    disposition: isInline ? 'inline' : 'attachment',
    ...(isInline ? { contentId } : {}),
  };
}

function timingSafeStrEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function handleZeonSend(request, env) {
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const secret = String(env.ZEON_SEND_SECRET || '').trim();
  if (!secret) return Response.json({ error: 'zeon sender not configured' }, { status: 503 });
  const auth = String(request.headers.get('authorization') || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token || !timingSafeStrEqual(token, secret)) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let payload;
  try { payload = await request.json(); } catch { return Response.json({ error: 'invalid json' }, { status: 400 }); }
  const toRaw = String(payload?.to || '').trim();
  const toMatch = toRaw.match(/<([^>]+)>/) || [null, toRaw];
  const toEmail = String(toMatch[1] || '').trim().toLowerCase();
  if (!ZEON_ALLOWED_RECIPIENTS.has(toEmail)) {
    return Response.json({ error: 'recipient not allowed' }, { status: 403 });
  }
  const subject = String(payload?.subject || '').trim().slice(0, 300);
  const text = String(payload?.text || '');
  const html = typeof payload?.html === 'string' && payload.html.trim() ? payload.html : undefined;
  if (!subject || (!text && !html)) return Response.json({ error: 'subject and body required' }, { status: 400 });

  const headers = {};
  if (payload?.inReplyTo) headers['In-Reply-To'] = String(payload.inReplyTo).replace(/[\r\n]+/g, ' ').trim();
  if (payload?.references) headers['References'] = String(payload.references).replace(/[\r\n]+/g, ' ').trim();
  if (payload?.routerHeader && payload?.routerHeaderValue) {
    headers[String(payload.routerHeader).replace(/[\r\n:]+/g, '')] = String(payload.routerHeaderValue).replace(/[\r\n]+/g, ' ').trim();
  }

  const msg = {
    from: { name: 'Zeon', email: 'zeon@alerts.zavient.com' },
    to: toEmail,
    replyTo: String(payload?.replyTo || 'agent@zavient.com').trim(),
    subject,
    text: text || 'See HTML version.',
    ...(html ? { html } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
  };
  const mappedAttachments = [];
  try {
    for (const img of Array.isArray(payload?.inlineImages) ? payload.inlineImages : []) {
      const mapped = mapZeonAttachment(img, { forceInline: true });
      if (mapped) mappedAttachments.push(mapped);
    }
    for (const a of Array.isArray(payload?.attachments) ? payload.attachments : []) {
      const mapped = mapZeonAttachment(a, { forceInline: false });
      if (mapped) mappedAttachments.push(mapped);
    }
  } catch (err) {
    return Response.json({ error: String(err?.message || 'invalid attachment') }, { status: 400 });
  }
  if (mappedAttachments.length) {
    msg.attachments = mappedAttachments.slice(0, 12);
  }

  try {
    const result = await env.ASK_AI_EMAIL.send(msg);
    return Response.json({ ok: true, messageId: result?.messageId || null });
  } catch (err) {
    return Response.json({ error: String(err?.message || err || 'send failed') }, { status: 502 });
  }
}

const NEEDS_PAGE_BEACON = (p) =>
  p === '/ai-readiness-assessment' || p === '/ai-readiness-assessment.html' || p.startsWith('/tools/embed/');

function injectPageBeaconIfStaticHtml(pathname, res) {
  if (!res.ok || !NEEDS_PAGE_BEACON(pathname) || typeof HTMLRewriter !== 'function') return res;
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/html')) return res;
  return new HTMLRewriter()
    .on('body', {
      element(el) {
        el.append('<script defer src="https://go.zavient.com/t/page.js"></script>', { html: true });
      },
    })
    .transform(res);
}

async function route(request, env, ctx) {
    const url = new URL(request.url);
    const canonical = canonicalPageUrl(request.url);
    if (canonical) return Response.redirect(canonical, 301);
    if (url.pathname === '/api/zeon-send') return handleZeonSend(request, env);
    if (url.pathname === '/api/search') return handleAgentSearch(request, env);
    if (Object.hasOwn(askRoutes, url.pathname)) {
      const { method, handler, limit } = askRoutes[url.pathname];
      if (request.method !== method) return new Response('method not allowed', { status: 405, headers: { Allow: method } });
      const ip = request.headers.get('CF-Connecting-IP');
      if (limit && env[limit] && ip && !(await env[limit].limit({ key: ip })).success) {
        return Response.json({ error: 'Too many questions. Please try again shortly.' }, { status: 429 });
      }
      return handler({ request, env, waitUntil: ctx?.waitUntil?.bind(ctx) });
    }
    if (url.pathname === '/api/lead') return handleLead(request, env);
    if (url.pathname === '/api/subscribe') return handleSubscribe(request, env);
    if (url.pathname === '/api/customer-twins') return handleCustomerTwins(request, env, ctx);
    if (url.pathname.startsWith('/api/t/o/')) return handleOpenPixel(url, request, env, ctx);
    if (url.pathname.startsWith('/api/t/c/')) return handleClickRedirect(url, request, env, ctx);
    if (url.pathname === '/') {
      url.pathname = '/index.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    if (url.pathname === '/sales-engine' || url.pathname === '/sales-engine/') {
      url.pathname = '/sales-engine.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    if (url.pathname === '/essays' || url.pathname === '/essays/') {
      url.pathname = '/essays.html';
      return env.ASSETS.fetch(new Request(url, request));
    }
    const assetRes = await env.ASSETS.fetch(request);
    return injectPageBeaconIfStaticHtml(url.pathname, assetRes);
}
