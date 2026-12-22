import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = join(process.cwd(), 'dist');
const PAGES = ['customer-cube.html', 'revenue-bridge.html', 'arr-waterfall.html'];
const FORBIDDEN_RE = /\b(?:now\s*cfo|bodi|nikhil|rellim|axial)\b/i;

test('all 3 Customer Cube pages build cleanly with zero confidential client leaks and non-truncated source labels', () => {
  for (const file of PAGES) {
    const full = join(DIST, file);
    assert.equal(existsSync(full), true, `Missing built page: ${file}`);
    const html = readFileSync(full, 'utf8');
    assert.equal(FORBIDDEN_RE.test(html), false, `Confidential name leaked into ${file}`);

    const sourceMatches = [...html.matchAll(/<li id="fn-\d+"[^>]*><a[^>]*>([^<]+)<\/a>/g)];
    assert.ok(sourceMatches.length >= 2, `Expected >=2 cited sources in ${file}`);
    for (const m of sourceMatches) {
      const label = m[1].trim();
      assert.ok(
        label.length <= 28,
        `Source label too long for pill (${label.length} chars > 28) in ${file}: "${label}"`,
      );
    }
  }
});

test('all 3 Customer Cube pages lead above the fold with explicit ICP, JTBD offer, and deterministic Python HOW', () => {
  for (const file of PAGES) {
    const html = readFileSync(join(DIST, file), 'utf8');
    const heroMatch = html.match(/<header\b[^>]*class="article-hero"[^>]*>[\s\S]*?<\/header>/i);
    assert.ok(heroMatch, `Missing hero header in ${file}`);
    const hero = heroMatch[0];
    assert.match(hero, /Built for\b/i, `Missing above-the-fold ICP in ${file}`);
    assert.match(hero, /fractional (?:CFO|finance)/i, `Missing fractional CFO/finance ICP above the fold in ${file}`);
    assert.match(hero, /Zavient (?:delivers|gives)/i, `Missing above-the-fold JTBD offer in ${file}`);
    assert.match(hero, /(?:Verified|Deterministic) Python/i, `Missing verified/deterministic Python HOW mechanism in ${file}`);
    assert.match(hero, /\$0\.00/i, `Missing $0.00 tie-out proof above the fold in ${file}`);
  }
});

test('customer-cube.html includes 3-stat strip, 3 interactive role tabs, 4 collapsed buyer FAQs, and sample workbook link', () => {
  const html = readFileSync(join(DIST, 'customer-cube.html'), 'utf8');
  const stats = html.match(/class="cube-stat"/g) || [];
  const tabs = html.match(/role="tab"/g) || [];
  const panels = html.match(/role="tabpanel"/g) || [];
  const faqs = html.match(/class="cube-faq"/g) || [];

  assert.equal(stats.length, 3, 'Expected 3 hero stat cards');
  assert.equal(tabs.length, 3, 'Expected 3 interactive role tabs');
  assert.equal(panels.length, 3, 'Expected 3 matching role panels');
  assert.equal(faqs.length, 4, 'Expected 4 collapsed buyer FAQ drawers');
  assert.match(html, /\/samples\/Zavient-Sample-Customer-Cube-Databook\.xlsx/);
  assert.equal(existsSync(join(DIST, 'samples/Zavient-Sample-Customer-Cube-Databook.xlsx')), true);
});
