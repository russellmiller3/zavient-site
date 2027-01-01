import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkZavientHtmlCogLoad, checkZavientPageCogLoad } from '../scripts/check-cog-load.mjs';
import { SOURCE_DIR, VENDOR_DIR, FILES, transformForVendor } from '../scripts/sync-cog-load-checker.mjs';

test('CI vendor copy stays byte-identical to local ~/.claude/hooks/lib when present', () => {
  for (const name of FILES) {
    const vendored = join(VENDOR_DIR, name);
    assert.ok(existsSync(vendored), `missing vendored CI fallback: ${vendored}`);
    const local = join(SOURCE_DIR, name);
    if (existsSync(local)) {
      assert.equal(
        readFileSync(vendored, 'utf8'),
        transformForVendor(name, readFileSync(local, 'utf8')),
        `run node scripts/sync-cog-load-checker.mjs to sync ${name}`,
      );
    }
  }
});

test('CI vendor modules are self-contained and import cleanly without ~/.claude', async () => {
  for (const name of [...FILES, 'mobile-ux-gate.mjs']) {
    const vendored = join(VENDOR_DIR, name);
    const mod = await import(`${pathToFileURL(vendored).href}?t=${Date.now()}`);
    assert.ok(mod && Object.keys(mod).length > 0, `vendored module exported nothing: ${name}`);
  }
});

test('RED: dense multi-clause verdict and summary fail Zavient cog-load gate', () => {
  const dense = {
    verdict: [
      'In a large enterprise deployment the legacy vendor system requires extensive manual integration, while custom workflows often stall for months because internal teams must coordinate security reviews, data migrations, and stakeholder sign-offs across multiple business units.[^1][^2]',
    ],
    summary:
      'Most mid-market teams spend twelve to eighteen months trying to build comprehensive internal dashboards utilizing fragmented data pipelines before seeing measurable financial impact on revenue or margin.[^1]',
  };
  const res = checkZavientPageCogLoad(dense);
  assert.ok(res.topIssues.length >= 2, `expected >= 2 top issues, got ${res.topIssues.length}`);
  const codes = new Set(res.topIssues.map((i) => i.code));
  assert.ok(codes.has('sentence_too_long'));
});

test('UNSEEN CLASS: catches heavy corporate bloat and stacked clauses in healthcare compliance copy', () => {
  const unseen = {
    verdict: ['Hospitals can utilize comprehensive methodologies to facilitate claims automation across regional billing units.[^1][^2]'],
    summary: 'Health systems often delay compliance workflows because legacy vendors require lengthy security reviews, manual exports, and custom connectors.[^1]',
  };
  const res = checkZavientPageCogLoad(unseen);
  assert.ok(res.topIssues.length >= 2, `expected >= 2 unseen violations, got ${res.topIssues.length}`);
});

test('GREEN: crisp <=18-word bullets and summary pass Zavient cog-load gate cleanly', () => {
  const clean = {
    verdict: [
      'Most mid-market teams recoup build costs in under four months.[^1][^2]',
      'Start with one painful invoice workflow before buying a full platform.[^1][^2]',
    ],
    summary: 'Mid-market operators win fastest by automating one narrow bottleneck first.[^1]',
    faq: [{ q: 'How long does it take?', a: 'Most focused pilots ship in six weeks.[^1]' }],
  };
  const res = checkZavientPageCogLoad(clean);
  assert.equal(res.topIssues.length, 0, JSON.stringify(res.topIssues));
  assert.equal(res.bodyIssues.length, 0, JSON.stringify(res.bodyIssues));
});

test('CARD SCANNABILITY GATE: catches stacked-prose UI cards and passes crisp bold-anchored 3-bullet cards', () => {
  const denseHtml = `<article class="article-body"><a class="build-card" href="/customer-cube.html">
    <span class="build-tag">Diligence</span><h3>Customer and Margin Cube</h3>
    <div class="build-row"><p>High-level revenue summaries hide customer churn. Hand-built spreadsheets burn senior hours and often fail buyer reviews.</p></div>
    <div class="build-row"><p>Deterministic Python builds a 9-tab live Excel workbook from your billing exports in five days.</p></div>
    <div class="build-proof">Every monthly total matches your accounting books down to the penny.</div>
  </a></article>`;
  const bad = checkZavientHtmlCogLoad(denseHtml);
  assert.ok(bad.some((i) => i.code === 'card_prose_wall' || i.code === 'card_too_wordy'), JSON.stringify(bad));

  const crispHtml = `<article class="article-body"><a class="build-card" href="/customer-cube.html">
    <span class="build-tag">Diligence</span><h3>Customer and Margin Cube</h3>
    <ul class="build-points">
      <li><strong>Fix:</strong> Replace error-prone diligence spreadsheets.</li>
      <li><strong>Output:</strong> 9-tab live Excel workbook in 5 days.</li>
      <li><strong>Proof:</strong> Python checks every total to the penny.</li>
    </ul>
  </a></article>`;
  const good = checkZavientHtmlCogLoad(crispHtml);
  assert.equal(good.length, 0, JSON.stringify(good));
});
