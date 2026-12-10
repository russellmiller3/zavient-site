import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { scrubQuery, normalizeQuery, logSiteSearch } from '../worker/search-log.mjs';
import { searchIndexDocs, handleAgentSearch } from '../worker/agent-search.mjs';

const root = new URL('../', import.meta.url).pathname;

test('scrubQuery redacts emails and phone numbers before logging', () => {
  const scrubbed = scrubQuery('NetSuite invoice help for bob@acme.com or 415-555-1212');
  assert.equal(scrubbed.includes('bob@acme.com'), false);
  assert.equal(scrubbed.includes('415-555-1212'), false);
  assert.match(scrubbed, /\[email\]/);
  assert.match(scrubbed, /\[phone\]/);
});

test('normalizeQuery strips punctuation and collapses spaces', () => {
  assert.equal(normalizeQuery('  NetSuite   AP — Invoices?? '), 'netsuite ap invoices');
});

test('logSiteSearch writes zero_result event to D1 binding', async () => {
  const bound = [];
  const fakeDb = {
    prepare() {
      return {
        bind(...args) {
          bound.push(args);
          return { run: async () => ({ success: true }) };
        },
      };
    },
  };
  const req = new Request('https://zavient.com/api/search-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: 'SAP S4HANA invoice matching',
      resultCount: 0,
      sourcePage: '/ai-work.html',
    }),
  });
  const res = await logSiteSearch({ request: req, env: { ASK_AI_DB: fakeDb } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(bound.length, 1);
  assert.equal(bound[0][2], 'sap s4hana invoice matching');
  assert.equal(bound[0][6], 'zero_result');
});

test('built site ships site-search-index.json and nav search trigger', { skip: !existsSync(root + 'dist/index.html') && 'no build' }, () => {
  const indexPath = root + 'dist/assets/site-search-index.json';
  assert.equal(existsSync(indexPath), true, 'dist/assets/site-search-index.json must exist');
  const idx = JSON.parse(readFileSync(indexPath, 'utf8'));
  assert.equal(idx.site, 'zavient');
  assert.ok(idx.docs.length >= 25, `expected >= 25 indexed docs, got ${idx.docs.length}`);
  assert.ok(idx.popular.length >= 6, 'expected popular search suggestions');
  const home = readFileSync(root + 'dist/index.html', 'utf8');
  assert.match(home, /data-site-search-open/);
  assert.match(home, /\/assets\/site-search\.js/);
  assert.match(home, /\/assets\/site-search\.css/);
  assert.equal(existsSync(root + 'dist/search-index.json'), true, 'dist/search-index.json must exist');
  assert.equal(existsSync(root + 'dist/for-agents.html'), true, 'dist/for-agents.html must exist');
});

test('handleAgentSearch returns ranked JSON with CORS headers for /api/search', async () => {
  const fakeIndex = {
    version: 1,
    site: 'zavient',
    synonyms: { pe: ['private equity'], ap: ['accounts payable'] },
    docs: [
      {
        u: '/ai-work/private-credit-covenant-ai-monitoring.html',
        t: 'Private Credit Real-Time Covenant AI Monitoring',
        s: 'Tasks',
        d: 'Compress 2-3 week quarterly IC prep into real-time borrower covenant monitoring.',
        k: ['Real-time covenant monitoring', 'FinExtractBench accuracy'],
      },
      {
        u: '/compare/tvpi-vs-dpi.html',
        t: 'RVPI vs TVPI vs DPI: Cash vs Paper Value in PE (2026)',
        s: 'Compare',
        d: 'Compare RVPI, TVPI, and DPI across private equity vintages.',
        k: ['RVPI vs TVPI vs DPI'],
      },
    ],
  };
  const env = {
    ASSETS: {
      fetch: async () => new Response(JSON.stringify(fakeIndex), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    },
  };
  const res = await handleAgentSearch(
    new Request('https://zavient.com/api/search?q=private+credit+covenant&limit=5'),
    env
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('content-type') || '', /application\/json/);
  const body = await res.json();
  assert.equal(body.query, 'private credit covenant');
  assert.ok(body.results.length >= 1);
  assert.equal(body.results[0].url, 'https://zavient.com/ai-work/private-credit-covenant-ai-monitoring.html');
  assert.ok(body.results[0].score > (body.results[1]?.score || 0));
  assert.equal(body.indexUrl, 'https://zavient.com/search-index.json');

  const syn = searchIndexDocs(fakeIndex, 'pe', { limit: 5 });
  assert.ok(syn.results.length >= 1, 'synonym expansion should match pe -> private equity');
});
