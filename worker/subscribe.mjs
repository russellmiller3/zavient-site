// Handles POST /api/subscribe for Zavient's 1-field essay email list.
// Stores subscribers durably in D1 (email_subscribers) and notifies rmiller@zavient.com on new signups.
// Fails loud with 503 if neither ASK_AI_DB nor ASK_AI_EMAIL is configured, and 502 if delivery fails.

const CREATE_SUBSCRIBERS_SQL = `CREATE TABLE IF NOT EXISTS email_subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  source_page TEXT,
  created_at TEXT NOT NULL
)`;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function handleSubscribe(request, env) {
  if (request.method !== 'POST') {
    return new Response('method not allowed', { status: 405, headers: { Allow: 'POST' } });
  }

  const ip = request.headers.get('CF-Connecting-IP');
  if (env.ASK_AI_LEAD_LIMIT && ip) {
    const { success } = await env.ASK_AI_LEAD_LIMIT.limit({ key: `sub:${ip}` });
    if (!success) {
      return Response.json({ ok: false, error: 'Too many signup requests. Please try again shortly.' }, { status: 429 });
    }
  }

  const ct = request.headers.get('content-type') || '';
  let email = '';
  let sourcePage = '';
  let honeypot = '';

  if (ct.includes('application/json')) {
    let body = {};
    try {
      body = await request.json();
    } catch {
      return Response.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
    }
    email = String(body.email || '').trim().toLowerCase().slice(0, 160);
    sourcePage = String(body.page || '').trim().slice(0, 200);
    honeypot = String(body.company_fax || '').trim();
  } else {
    const fd = await request.formData();
    email = String(fd.get('email') || '').trim().toLowerCase().slice(0, 160);
    sourcePage = String(fd.get('page') || '').trim().slice(0, 200);
    honeypot = String(fd.get('company_fax') || '').trim();
  }

  // Silently accept bots filling the hidden honeypot field
  if (honeypot) {
    return Response.json({ ok: true, alreadySubscribed: false });
  }

  if (!email || !EMAIL_RE.test(email)) {
    return Response.json({ ok: false, error: 'Please enter a valid work email address.' }, { status: 400 });
  }

  const hasDb = Boolean(env.ASK_AI_DB && typeof env.ASK_AI_DB.prepare === 'function');
  const hasEmail = Boolean(env.ASK_AI_EMAIL && typeof env.ASK_AI_EMAIL.send === 'function');
  if (!hasDb && !hasEmail) {
    console.error(JSON.stringify({ type: 'zavient_subscribe_unconfigured', email }));
    return Response.json({ ok: false, error: 'Subscription storage is unavailable right now.' }, { status: 503 });
  }

  const now = new Date().toISOString();
  let stored = false;
  let alreadySubscribed = false;
  const errors = [];

  if (hasDb) {
    try {
      await env.ASK_AI_DB.prepare(CREATE_SUBSCRIBERS_SQL).run();
      const res = await env.ASK_AI_DB.prepare(
        'INSERT OR IGNORE INTO email_subscribers (email, source_page, created_at) VALUES (?, ?, ?)',
      )
        .bind(email, sourcePage || '/essays.html', now)
        .run();
      stored = true;
      alreadySubscribed = (res?.meta?.changes ?? 1) === 0;
    } catch (err) {
      errors.push(`db:${String(err?.message || err || 'd1 error')}`);
    }
  }

  let emailed = false;
  if (hasEmail && !alreadySubscribed) {
    try {
      const fromEmail = env.ASK_AI_EMAIL_FROM || 'tracking@alerts.zavient.com';
      await env.ASK_AI_EMAIL.send({
        to: 'rmiller@zavient.com',
        from: { email: fromEmail, name: 'Zavient Essays' },
        replyTo: email,
        subject: `[Zavient Subscriber] ${email}`,
        text: [
          'New Zavient essay subscriber',
          `Email: ${email}`,
          `Page: ${sourcePage || '/essays.html'}`,
          `Time: ${now}`,
          stored ? 'Saved to Cloudflare D1 (email_subscribers).' : 'D1 unavailable; captured via email alert only.',
        ].join('\n'),
      });
      emailed = true;
    } catch (err) {
      errors.push(`email:${String(err?.message || err || 'send failed')}`);
    }
  }

  if (!stored && !emailed) {
    console.error(JSON.stringify({ type: 'zavient_subscribe_failed', email, errors }));
    return Response.json({ ok: false, error: 'Could not save subscription right now.', details: errors }, { status: 502 });
  }

  return Response.json({
    ok: true,
    alreadySubscribed,
    stored,
    emailed,
  });
}
