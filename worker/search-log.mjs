import { json } from './ask-ai-kit/common.mjs';

const VALID_EVENTS = new Set(['search', 'click', 'zero_result', 'suggestion']);
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

export function scrubQuery(raw) {
  return String(raw ?? '')
    .replace(EMAIL_RE, '[email]')
    .replace(PHONE_RE, '[phone]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

export function normalizeQuery(q) {
  return scrubQuery(q)
    .toLowerCase()
    .replace(/[^a-z0-9\s/+.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanPath(raw) {
  const s = String(raw ?? '').trim().slice(0, 240);
  if (!s) return '';
  if (s.startsWith('/')) return s.split('?')[0].split('#')[0];
  try {
    return new URL(s).pathname.slice(0, 240);
  } catch {
    return '';
  }
}

export async function logSiteSearch({ request, env = {}, waitUntil }) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Invalid JSON' }, 400);
  }

  const query = scrubQuery(payload?.query);
  const queryNorm = normalizeQuery(query);
  if (queryNorm.length < 2) return json({ ok: true, skipped: true }, 200);

  const resultCount = Math.max(0, Math.min(10000, Number.parseInt(payload?.resultCount ?? payload?.result_count ?? 0, 10) || 0));
  let eventType = String(payload?.eventType ?? payload?.event_type ?? 'search').trim().toLowerCase();
  if (!VALID_EVENTS.has(eventType)) eventType = resultCount === 0 ? 'zero_result' : 'search';
  if (eventType === 'search' && resultCount === 0) eventType = 'zero_result';

  const clickedPath = cleanPath(payload?.clickedPath ?? payload?.clicked_path ?? '');
  const clickedTitle = scrubQuery(payload?.clickedTitle ?? payload?.clicked_title ?? '').slice(0, 160);
  const sourcePage = cleanPath(payload?.sourcePage ?? payload?.source_page ?? '/') || '/';

  if (!env.ASK_AI_DB) return json({ ok: true, stored: false }, 200);

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const writePromise = env.ASK_AI_DB.prepare(
    `INSERT INTO site_search_queries
      (id, query, query_norm, result_count, clicked_path, clicked_title, event_type, source_page, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
  )
    .bind(id, query, queryNorm, resultCount, clickedPath, clickedTitle, eventType, sourcePage, createdAt)
    .run()
    .catch((err) => {
      console.error(JSON.stringify({ event: 'site_search_log_failed', error: String(err?.message || err) }));
    });

  if (typeof waitUntil === 'function') {
    waitUntil(writePromise);
  } else {
    await writePromise;
  }

  return json({ ok: true, id }, 200);
}

export async function querySiteSearch({ request, env = {} }) {
  const token = env.ASK_AI_ADMIN_TOKEN;
  if (!token || !env.ASK_AI_DB) return json({ error: 'Search analytics unavailable' }, 503);
  const supplied = request.headers.get('authorization');
  if (supplied !== `Bearer ${token}`) return json({ error: 'Unauthorized' }, 401);

  const url = new URL(request.url);
  const days = Math.max(1, Math.min(365, Number.parseInt(url.searchParams.get('days') || '30', 10) || 30));
  const cutoff = new Date(Date.now() - days * 86400 * 1000).toISOString();

  try {
    const [topRes, zeroRes, recentRes] = await Promise.all([
      env.ASK_AI_DB.prepare(`
        SELECT query_norm AS query,
               count(*) AS total_events,
               sum(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
               sum(CASE WHEN event_type = 'zero_result' OR result_count = 0 THEN 1 ELSE 0 END) AS zero_results,
               round(avg(result_count), 1) AS avg_results,
               max(created_at) AS last_seen
        FROM site_search_queries
        WHERE created_at >= ?1
        GROUP BY query_norm
        ORDER BY total_events DESC, last_seen DESC
        LIMIT 100
      `).bind(cutoff).all(),
      env.ASK_AI_DB.prepare(`
        SELECT query_norm AS query,
               count(*) AS searches,
               max(source_page) AS sample_page,
               max(created_at) AS last_seen
        FROM site_search_queries
        WHERE created_at >= ?1 AND (event_type = 'zero_result' OR result_count = 0)
        GROUP BY query_norm
        ORDER BY searches DESC, last_seen DESC
        LIMIT 50
      `).bind(cutoff).all(),
      env.ASK_AI_DB.prepare(`
        SELECT query, query_norm, result_count, clicked_path, event_type, source_page, created_at
        FROM site_search_queries
        WHERE created_at >= ?1
        ORDER BY created_at DESC
        LIMIT 50
      `).bind(cutoff).all(),
    ]);

    return json({
      days,
      cutoff,
      topQueries: topRes.results || [],
      zeroResultQueries: zeroRes.results || [],
      recent: recentRes.results || [],
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'site_search_query_read_failed', error: String(err?.message || err) }));
    return json({ error: 'Search analytics unavailable' }, 503);
  }
}
