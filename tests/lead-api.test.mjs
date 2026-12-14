import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';

test('POST /api/lead delivers via ASK_AI_EMAIL when LEAD_SHEET_URL is unset (FormData)', async () => {
  const sent = [];
  const env = {
    ASK_AI_EMAIL_FROM: 'tracking@alerts.zavient.com',
    ASK_AI_EMAIL: {
      send: async (msg) => {
        sent.push(msg);
        return { messageId: '<lead-1@alerts.zavient.com>' };
      },
    },
  };

  const fd = new FormData();
  fd.set('name', 'Dana Smith');
  fd.set('email', 'dana@acme.com');
  fd.set('company', 'Acme Corp · COO');
  fd.set('workflow', 'Invoice approvals for 150-person manufacturer');
  fd.set('page', '/ai-work/ai-accounts-payable.html');
  fd.set('job', 'accounts payable');

  const res = await worker.fetch(new Request('https://zavient.com/api/lead', { method: 'POST', body: fd }), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { ok: true, delivered: 'email' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'rmiller@zavient.com');
  assert.equal(sent[0].replyTo, 'dana@acme.com');
  assert.equal(sent[0].from.email, 'tracking@alerts.zavient.com');
  assert.match(sent[0].subject, /\[Zavient Lead\] Dana Smith \(Acme Corp · COO\)/);
  assert.match(sent[0].text, /Invoice approvals for 150-person manufacturer/);
  assert.match(sent[0].text, /\/ai-work\/ai-accounts-payable\.html/);
});

test('POST /api/lead accepts JSON with message alias and delivers via ASK_AI_EMAIL', async () => {
  const sent = [];
  const env = {
    ASK_AI_EMAIL: {
      send: async (msg) => {
        sent.push(msg);
        return { messageId: '<lead-2@alerts.zavient.com>' };
      },
    },
  };

  const req = new Request('https://zavient.com/api/lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Zeon Smoke Test',
      email: 'rmiller@zavient.com',
      message: '[Automated Smoke Test] Verifying /api/lead HTTP 200 delivery',
    }),
  });

  const res = await worker.fetch(req, env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { ok: true, delivered: 'email' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'rmiller@zavient.com');
  assert.match(sent[0].text, /Verifying \/api\/lead HTTP 200 delivery/);
});

test('POST /api/lead fails loud with 503 when neither LEAD_SHEET_URL nor ASK_AI_EMAIL is configured', async () => {
  const fd = new FormData();
  fd.set('name', 'Dana Smith');
  fd.set('email', 'dana@acme.com');
  fd.set('workflow', 'Invoice approvals');

  const res = await worker.fetch(new Request('https://zavient.com/api/lead', { method: 'POST', body: fd }), {});
  assert.equal(res.status, 503);
});

test('POST /api/lead fails loud with 502 when ASK_AI_EMAIL.send throws and no sheet succeeds', async () => {
  const env = {
    ASK_AI_EMAIL: {
      send: async () => {
        throw new Error('SMTP rejected');
      },
    },
  };
  const fd = new FormData();
  fd.set('name', 'Dana Smith');
  fd.set('email', 'dana@acme.com');
  fd.set('workflow', 'Invoice approvals');

  const res = await worker.fetch(new Request('https://zavient.com/api/lead', { method: 'POST', body: fd }), env);
  assert.equal(res.status, 502);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.match(body.details[0], /email:SMTP rejected/);
});
