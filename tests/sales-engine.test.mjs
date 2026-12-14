import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import worker from '../worker/index.js';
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
});
