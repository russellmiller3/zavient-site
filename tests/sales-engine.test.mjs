import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../worker/index.js';
import { handleCustomerTwins, resetCustomerTwinsRateLimitsForTest } from '../worker/customer-twins.mjs';
import { checkHtml } from '../scripts/check-readability.mjs';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');

test('worker serves /sales-engine and /sales-engine/ from /sales-engine.html with HTTP 200', async () => {
  const seen = [];
  const env = {
    ASSETS: {
      fetch: async (r) => {
        seen.push(new URL(r.url ?? r).pathname);
        return new Response('<html><title>Sales Engine</title></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      },
    },
  };
  const r1 = await worker.fetch(new Request('https://zavient.com/sales-engine'), env);
  const r2 = await worker.fetch(new Request('https://zavient.com/sales-engine/'), env);
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.deepEqual(seen, ['/sales-engine.html', '/sales-engine.html']);
});

test('sales-engine.html contains required offer blocks, lead form, privacy compliance, and zero inline SVGs', { skip: !existsSync(join(dist, 'sales-engine.html')) && 'no build' }, () => {
  const html = readFileSync(join(dist, 'sales-engine.html'), 'utf8');
  assert.match(html, /Upsell &amp; Cross-Sell Gap Engine/);
  assert.match(html, /Customer Twin Lookalikes/);
  assert.match(html, /Live Buying-Signal Radar/);
  assert.match(html, /data-se-tab="saas"[^>]*>B2B SaaS</);
  assert.match(html, /data-se-panel="saas"/);
  assert.match(html, /92% of seat cap/);
  assert.match(html, /94% match/);
  assert.match(html, /Free 10-Twin Sample/);
  assert.match(html, /\$5,000/);
  assert.match(html, /\$10,000/);
  assert.match(html, /action="\/api\/lead"/);
  assert.match(html, /https:\/\/calendar\.app\.google\/2xXiMLiamRFtfFKH9/);
  assert.match(html, /class="byline"[^>]*>[\s\S]*?Russell Miller/);
  assert.match(html, /<link rel="canonical" href="https:\/\/zavient\.com\/sales-engine\.html"/);
  assert.doesNotMatch(html, /\baxial\b/i, 'Public copy must never name Axial');
  // No inline SVG diagrams inside page article/hero/cta (only nav search icon lives in Base.astro)
  const mainBody = html.slice(html.indexOf('<header class="article-hero"'), html.indexOf('<footer>'));
  assert.doesNotMatch(mainBody, /<svg\b/i, 'Sales engine page must not contain inline SVG diagrams');
  assert.deepEqual(checkHtml(html), [], 'sales-engine.html must pass ADHD readability check');
});

test('sales-engine.html is linked site-wide in nav, footer, ConsultingCta, FinExtractBench, and top PE/Sales pages', { skip: !existsSync(join(dist, 'index.html')) && 'no build' }, () => {
  const mustLink = [
    'index.html',
    'about.html',
    'benchmarks/finextractbench.html',
    'industries/private-equity.html',
    'ai-work/agentic-ai-private-equity.html',
    'industries/pe-field-service-ai.html',
    'ai-work/ai-value-creation-plan.html',
    'ai-work/sales-analytics.html',
    'ai-work/private-credit-portfolio-monitoring.html',
    'industries/accounting-firms.html',
  ];
  for (const rel of mustLink) {
    const html = readFileSync(join(dist, rel), 'utf8');
    const matches = html.match(/href="\/sales-engine\.html"/g) || [];
    assert.ok(matches.length >= 2, `${rel}: expected >= 2 links to /sales-engine.html (nav + footer/body), found ${matches.length}`);
  }
  const peHtml = readFileSync(join(dist, 'industries/private-equity.html'), 'utf8');
  assert.match(peHtml, /data-sales-engine-callout/, 'private-equity page missing contextual Sales Engine callout');
  const finHtml = readFileSync(join(dist, 'benchmarks/finextractbench.html'), 'utf8');
  assert.match(finHtml, /See the Sales, Upsell &amp; Buying-Signal Engine/, 'FinExtractBench missing contextual Sales Engine link');
  const seHtml = readFileSync(join(dist, 'sales-engine.html'), 'utf8');
  assert.match(seHtml, /data-twin-form/, 'sales-engine.html missing live 3-twin finder form');
  assert.match(seHtml, /data-twin-preset="servicetrade\.com, vantaca\.com"/, 'sales-engine.html missing B2B SaaS preset button');
  assert.match(seHtml, /data-locked-twins-preview/, 'sales-engine.html missing blurred #4-#10 locked preview');
  assert.match(seHtml, /Verified lookalike \+ VP Sales email/, 'sales-engine.html missing #4 locked teaser');
  assert.match(seHtml, /Verified lookalike \+ CRO email/, 'sales-engine.html missing #5 locked teaser');
  assert.match(seHtml, /data-unlock-form/, 'sales-engine.html missing 10-twin unlock form');
  assert.match(seHtml, /Unlock all 10 twins/, 'sales-engine.html missing 1-field unlock button');
  assert.match(seHtml, /id="faq"/, 'sales-engine.html missing visible Buyer FAQ section');
  const ldMatch = seHtml.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'sales-engine.html missing JSON-LD script');
  const schemas = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(schemas), 'sales-engine.html JSON-LD must be an array of schema objects');
  assert.ok(schemas.some((s) => s['@type'] === 'Service'), 'sales-engine.html missing Service JSON-LD');
  const faqSchema = schemas.find((s) => s['@type'] === 'FAQPage');
  assert.ok(faqSchema && faqSchema.mainEntity?.length === 4, 'sales-engine.html missing 4-item FAQPage JSON-LD');
  assert.ok(schemas.some((s) => s['@type'] === 'SoftwareApplication'), 'sales-engine.html missing SoftwareApplication JSON-LD');
  assert.ok(schemas.some((s) => s['@type'] === 'BreadcrumbList' && s.itemListElement?.length === 2), 'sales-engine.html missing BreadcrumbList JSON-LD');
  const forAgentsHtml = readFileSync(join(dist, 'for-agents.html'), 'utf8');
  const forAgentsArticle = forAgentsHtml.slice(forAgentsHtml.indexOf('<article'), forAgentsHtml.indexOf('</article>'));
  assert.match(forAgentsArticle, /href="\/sales-engine\.html"/, 'for-agents.html body must list /sales-engine.html');
});

test('POST /api/customer-twins validates inputs strictly and rejects bad domains with 400', async () => {
  resetCustomerTwinsRateLimitsForTest();
  const rEmpty = await worker.fetch(new Request('https://zavient.com/api/customer-twins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: '' }),
  }), {});
  assert.equal(rEmpty.status, 400);

  const rBad = await worker.fetch(new Request('https://zavient.com/api/customer-twins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: 'http://localhost:8080, 127.0.0.1, <script>alert(1)</script>' }),
  }), {});
  assert.equal(rBad.status, 400);
});

test('POST /api/customer-twins returns 3 grounded Exa twins and enforces per-IP rate limit (5/hr)', async () => {
  resetCustomerTwinsRateLimitsForTest();
  const mockFetch = async () => new Response(JSON.stringify({
    results: [
      { url: 'https://www.servicetitan.com/features', title: 'ServiceTitan | Field Service Software', text: 'Cloud software for commercial and residential trade contractors managing dispatch and invoicing.' },
      { url: 'https://linkedin.com/company/noise', title: 'LinkedIn Directory', text: 'Directory should be filtered out.' },
      { url: 'https://www.buildops.com/', title: 'BuildOps - Commercial Contractor Platform', text: 'All-in-one software built for commercial mechanical, HVAC, and refrigeration contractors.' },
      { url: 'https://simprogroup.com/', title: 'Simpro | Field Service Management', text: 'End-to-end operations platform for commercial trade and fire protection service businesses.' },
      { url: 'https://servicetrade.com/about', title: 'ServiceTrade', text: 'Input seed domain must be excluded.' },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const env = { EXA_API_KEY: 'test-key-only', TWINS_IP_HOURLY_LIMIT: 2, TWINS_GLOBAL_DAILY_LIMIT: 10 };
  const makeReq = () => new Request('https://zavient.com/api/customer-twins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10' },
    body: JSON.stringify({ input: 'servicetrade.com, vantaca.com' }),
  });

  const res1 = await handleCustomerTwins(makeReq(), env, { fetchFn: mockFetch });
  assert.equal(res1.status, 200);
  const data1 = await res1.json();
  assert.equal(data1.ok, true);
  assert.equal(data1.grounded, true);
  assert.equal(data1.twins.length, 3);
  const domains = data1.twins.map((t) => t.domain);
  assert.deepEqual(domains, ['servicetitan.com', 'buildops.com', 'simprogroup.com']);
  assert.ok(!domains.includes('linkedin.com'));
  assert.ok(!domains.includes('servicetrade.com'));

  const res2 = await handleCustomerTwins(makeReq(), env, { fetchFn: mockFetch });
  assert.equal(res2.status, 200);

  const res3 = await handleCustomerTwins(makeReq(), env, { fetchFn: mockFetch });
  assert.equal(res3.status, 429);
  const data3 = await res3.json();
  assert.equal(data3.rateLimited, true);
});

test('POST /api/customer-twins logs lookups to D1 and emails rmiller@zavient.com ONLY for custom searches (not presets)', async () => {
  resetCustomerTwinsRateLimitsForTest();
  const mockFetch = async () => new Response(JSON.stringify({
    results: [
      { url: 'https://www.servicetitan.com/', title: 'ServiceTitan', text: 'Field service software for commercial contractors.' },
      { url: 'https://www.buildops.com/', title: 'BuildOps', text: 'Commercial mechanical contractor platform.' },
      { url: 'https://simprogroup.com/', title: 'Simpro', text: 'Operations software for commercial trade teams.' },
    ],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  const sqlCalls = [];
  const sentEmails = [];
  const env = {
    EXA_API_KEY: 'test-key-only',
    ASK_AI_EMAIL_FROM: 'tracking@alerts.zavient.com',
    ASK_AI_DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          run: async () => { sqlCalls.push({ sql, args }); return { success: true }; },
        }),
        run: async () => { sqlCalls.push({ sql, args: [] }); return { success: true }; },
      }),
    },
    ASK_AI_EMAIL: {
      send: async (msg) => { sentEmails.push(msg); return { messageId: '<twin-alert-1>' }; },
    },
  };

  // 1) Preset lookup: logged to D1 (is_preset=1), ZERO inbox alert email.
  const presetReq = new Request('https://zavient.com/api/customer-twins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1', referer: 'https://zavient.com/sales-engine' },
    body: JSON.stringify({ input: 'servicetrade.com, vantaca.com', isPreset: true }),
  });
  const presetRes = await handleCustomerTwins(presetReq, env, { fetchFn: mockFetch });
  assert.equal(presetRes.status, 200);
  assert.equal(sentEmails.length, 0, 'Preset demo clicks must NOT email Russell');
  assert.ok(sqlCalls.some((c) => /CREATE TABLE IF NOT EXISTS twins_lookups/i.test(c.sql)));
  const presetInsert = sqlCalls.find((c) => /INSERT INTO twins_lookups/i.test(c.sql));
  assert.ok(presetInsert, 'Preset lookup must be logged to D1');
  assert.equal(presetInsert.args[4], 1, 'Preset lookup must record is_preset = 1');

  // 2) Custom lookup (isPreset: false): logged to D1 (is_preset=0) AND fires inbox alert email.
  const customReq = new Request('https://zavient.com/api/customer-twins', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.2', referer: 'https://linkedin.com/' },
    body: JSON.stringify({ input: 'acme-hvac.com', isPreset: false }),
  });
  Object.defineProperty(customReq, 'cf', { value: { country: 'US', city: 'Chicago' } });
  const customRes = await handleCustomerTwins(customReq, env, { fetchFn: mockFetch });
  assert.equal(customRes.status, 200);
  assert.equal(sentEmails.length, 1, 'Custom search must email rmiller@zavient.com');
  assert.equal(sentEmails[0].to, 'rmiller@zavient.com');
  assert.equal(sentEmails[0].subject, '[Zavient Twin Tool] Custom search: acme-hvac.com');
  assert.match(sentEmails[0].text, /Chicago, US/);
  assert.match(sentEmails[0].text, /https:\/\/linkedin\.com\//);
  assert.match(sentEmails[0].text, /buildops\.com/);

  // 3) 1-field work-email unlock bar posts to /api/lead without requiring a name field.
  const unlockFd = new FormData();
  unlockFd.set('email', 'vp@acme-hvac.com');
  unlockFd.set('workflow', '[Unlock All 10 Twins + Buyer Emails] Seeds: acme-hvac.com');
  unlockFd.set('source', 'sales-engine-live-twin-tool');
  const unlockRes = await worker.fetch(new Request('https://zavient.com/api/lead', { method: 'POST', body: unlockFd }), env);
  assert.equal(unlockRes.status, 200);
  assert.equal(sentEmails.length, 2);
  assert.equal(sentEmails[1].replyTo, 'vp@acme-hvac.com');
});
