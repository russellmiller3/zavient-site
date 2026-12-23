import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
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

test('POST /api/lead blocks Emily Taylor SEO/appointment spam before email or sheet', async () => {
  const sent = [];
  let sheetCalls = 0;
  const sheetServer = http.createServer((_req, res) => {
    sheetCalls += 1;
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
  await new Promise((resolve) => sheetServer.listen(0, '127.0.0.1', resolve));
  const { port } = sheetServer.address();
  try {
    const env = {
      LEAD_SHEET_URL: `http://127.0.0.1:${port}/hook`,
      ASK_AI_EMAIL: {
        send: async (msg) => {
          sent.push(msg);
          return { messageId: '<should-not-send@alerts.zavient.com>' };
        },
      },
    };
    const fd = new FormData();
    fd.set('name', 'Emily Taylor');
    fd.set('email', 'emily@seoleadsxpert.com');
    fd.set('company', 'seoleadsxpert.com');
    fd.set('workflow', 'Hi,\nWhat if you could get qualified SEO and web design prospects with appointments already booked for your team?\nWe offer:\n* 100% exclusive leads – never shared or resold.\n* Pre-qualified prospects interested in your services.\n* Just $20 per attended appointment.\n* Zero payment for no-shows.');
    fd.set('page', '/');
    fd.set('job', 'AI in any part of your business');

    const res = await worker.fetch(new Request('https://zavient.com/api/lead', { method: 'POST', body: fd }), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.filtered, true);
    assert.equal(sent.length, 0);
    assert.equal(sheetCalls, 0);
  } finally {
    await new Promise((resolve) => sheetServer.close(resolve));
  }
});

test('POST /api/lead blocks Coldmy contact-form spam blaster and VA/MAVIS blasts', async () => {
  const sent = [];
  const env = {
    ASK_AI_EMAIL: { send: async (msg) => sent.push(msg) },
  };
  const spamCases = [
    {
      name: 'Dan Hoky',
      email: 'dan@coldmy.com',
      company: 'coldmy',
      workflow: "Hi Zavient team, You are reading this in your own contact form inbox, and that is the point. We run outreach through website contact forms... I will run the first 500 free, for your agency or for one of your clients.",
    },
    {
      name: 'Jenny Belfonte',
      email: 'jenny@businesscoachvas.com',
      company: 'Business Coach VAs',
      workflow: 'Good Day, We offer trained human Virtual Assistants supported by our custom-built AI system, MAVIS (My Advanced Virtual Intelligent System), that easily replaces the workload of a 10-person team.',
    },
  ];
  for (const payload of spamCases) {
    const req = new Request('https://zavient.com/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.filtered, true);
  }
  assert.equal(sent.length, 0);
});

test('POST /api/lead delivers legitimate consulting leads without false positives', async () => {
  const sent = [];
  const env = {
    ASK_AI_EMAIL: { send: async (msg) => sent.push(msg) },
  };
  const realCases = [
    {
      name: 'Sarah Chen',
      email: 'schen@northstarfo.com',
      company: 'Northstar Family Office · Managing Director',
      workflow: 'We want to automate quarterly K-1 and capital call PDF extraction across 45 LP fund managers and tie numbers into our SQL warehouse.',
    },
    {
      name: 'Marcus Reed',
      email: 'mreed@midwestmfg.com',
      company: 'Midwest Mfg · CFO',
      workflow: 'Looking for help cleaning up ERP customer profitability reporting and churn flags across 3 plants.',
    },
    {
      name: 'Elena Vance',
      email: 'elena@ridgeviewpe.com',
      company: 'Ridgeview Capital · Operating Partner',
      workflow: 'Evaluating AI agents for our portco sales ops and SEO content audit workflow — would love a 30-minute diagnostic.',
    },
  ];
  for (const payload of realCases) {
    const req = new Request('https://zavient.com/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const res = await worker.fetch(req, env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.delivered, 'email');
  }
  assert.equal(sent.length, 3);
});
