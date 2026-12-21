import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../worker/index.js';

const dist = new URL('../dist/', import.meta.url).pathname;

function makeFakeD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      let bound = [];
      return {
        bind(...args) {
          bound = args;
          return this;
        },
        async run() {
          if (/CREATE TABLE/i.test(sql)) return { success: true, meta: { changes: 0 } };
          if (/INSERT OR IGNORE/i.test(sql)) {
            const [email, sourcePage, createdAt] = bound;
            if (rows.has(email)) return { success: true, meta: { changes: 0 } };
            rows.set(email, { email, source_page: sourcePage, created_at: createdAt });
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 0 } };
        },
      };
    },
  };
}

test('POST /api/subscribe stores subscriber in D1, emails Russell once, and deduplicates repeats', async () => {
  const db = makeFakeD1();
  const sent = [];
  const env = {
    ASK_AI_DB: db,
    ASK_AI_EMAIL_FROM: 'tracking@alerts.zavient.com',
    ASK_AI_EMAIL: {
      send: async (msg) => {
        sent.push(msg);
        return { messageId: '<sub-1@alerts.zavient.com>' };
      },
    },
  };

  const makeReq = (email) =>
    new Request('https://zavient.com/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, page: '/essays.html' }),
    });

  const res1 = await worker.fetch(makeReq('partner@pefirm.com'), env);
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.alreadySubscribed, false);
  assert.equal(db.rows.has('partner@pefirm.com'), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].subject, /\[Zavient Subscriber\] partner@pefirm\.com/);

  // Repeat signup succeeds quietly without spamming Russell's inbox
  const res2 = await worker.fetch(makeReq('PARTNER@PEFIRM.COM'), env);
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.ok, true);
  assert.equal(body2.alreadySubscribed, true);
  assert.equal(sent.length, 1);
});

test('POST /api/subscribe rejects invalid email with 400 and fails loud with 503 if unconfigured', async () => {
  const bad = await worker.fetch(
    new Request('https://zavient.com/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    }),
    { ASK_AI_DB: makeFakeD1() },
  );
  assert.equal(bad.status, 400);

  const unconfigured = await worker.fetch(
    new Request('https://zavient.com/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'cfo@company.com' }),
    }),
    {},
  );
  assert.equal(unconfigured.status, 503);
});

test('Built /essays.html, seed essay, and /rss.xml include 1-field subscribe form and clean branding', {
  skip: !existsSync(join(dist, 'index.html')) && 'no build',
}, () => {
  const hubPath = join(dist, 'essays.html');
  const essayPath = join(dist, 'essays/ai-is-cheap-wrong-numbers-are-expensive.html');
  const rssPath = join(dist, 'rss.xml');

  assert.ok(existsSync(hubPath), 'dist/essays.html missing');
  assert.ok(existsSync(essayPath), 'seed essay HTML missing');
  assert.ok(existsSync(rssPath), 'dist/rss.xml missing');

  const hub = readFileSync(hubPath, 'utf8');
  assert.match(hub, /data-subscribe-form/);
  assert.match(hub, /action="\/api\/subscribe"/);
  assert.doesNotMatch(hub, /Zavient LLC/i);

  const rss = readFileSync(rssPath, 'utf8');
  assert.match(rss, /<rss version="2\.0">/);
  assert.match(rss, /ai-is-cheap-wrong-numbers-are-expensive\.html/);
});
