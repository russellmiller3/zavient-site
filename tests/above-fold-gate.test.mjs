import test from 'node:test';
import assert from 'node:assert/strict';
import { checkZavientPageAboveTheFold } from '../scripts/check-above-fold-gate.mjs';
import { TYPES } from '../src/lib/page-types.mjs';

test('RED: teaser glossary opener without proof or ICP/JTBD/HOW fails Zavient Above-the-Fold Gate', () => {
  const dry = `<!doctype html><html><body><header class="article-hero">
    <h1>What is a Customer Cube?</h1>
    <p>In this guide we will explore how modern finance teams think about customer analytics.</p>
  </header></body></html>`;
  const issues = checkZavientPageAboveTheFold(dry, '/customer-cube.html');
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('hero_teaser_opener'));
  assert.ok(codes.has('hero_missing_concrete_proof'));
  assert.ok(codes.has('missing_icp'));
  assert.ok(codes.has('missing_jtbd'));
  assert.ok(codes.has('missing_how'));
});

test('RED: choppy verbless Label: noun-pile bullets fail Zavient Above-the-Fold Gate', () => {
  const choppy = `<!doctype html><html><body><header class="article-hero">
    <h1>White-Label Customer Cube in 5 Days</h1>
    <ul>
      <li><strong>Who it is for:</strong> Fractional CFO firms running PE-backed client reporting.</li>
      <li><strong>What Zavient delivers:</strong> A client-ready 9-tab Customer Cube databook in 5 days.</li>
      <li><strong>How we prevent model errors:</strong> Deterministic Python runs every calculation so zero AI math errors reach the books.</li>
    </ul>
  </header></body></html>`;
  const issues = checkZavientPageAboveTheFold(choppy, '/customer-cube.html');
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('hero_choppy_fragments'), JSON.stringify(issues));
});

test('GREEN: smooth flowing ICP + JTBD + verified Python HOW passes with zero issues', () => {
  const clean = `<!doctype html><html><head>
    <title>White-Label Customer Cube in 5 Days | Zavient</title>
    <meta name="description" content="Built for fractional finance chiefs preparing clients for a sale. Zavient delivers a 9-tab Excel Customer Cube in five days with verified Python tied to $0.00." />
  </head><body><header class="article-hero">
    <h1>White-Label Customer Cube in 5 Days</h1>
    <p><strong>Built for fractional finance chiefs preparing clients for a sale.</strong> Zavient delivers a 9-tab Excel Customer Cube in five days. Verified Python runs every calculation so all 36 months tie at $0.00.</p>
  </header></body></html>`;
  const issues = checkZavientPageAboveTheFold(clean, '/customer-cube.html');
  assert.equal(issues.length, 0, JSON.stringify(issues));
});

test('RED: title > 60 chars or too-short/unsynced meta description fails Meta Summary Gate', () => {
  const badMeta = `<!doctype html><html><head>
    <title>White-Label Customer Cube Databook Delivery Service For Fractional CFO Firms | Zavient</title>
    <meta name="description" content="Short summary." />
  </head><body><header class="article-hero">
    <h1>White-Label Customer Cube in 5 Days</h1>
    <p><strong>Built for fractional finance chiefs preparing clients for a sale.</strong> Zavient delivers a 9-tab Excel Customer Cube in five days. Verified Python runs every calculation so all 36 months tie at $0.00.</p>
  </header></body></html>`;
  const issues = checkZavientPageAboveTheFold(badMeta, '/customer-cube.html');
  const codes = new Set(issues.map((i) => i.code));
  assert.ok(codes.has('meta_title_too_long'), JSON.stringify(issues));
  assert.ok(codes.has('meta_description_too_short'), JSON.stringify(issues));
});

test('GREEN: every page-type hero diagnostic nudge (TYPES[*].offer) passes without choppy staccato bursts', () => {
  for (const [typeName, def] of Object.entries(TYPES)) {
    if (!def?.offer) continue;
    const hero = `<!doctype html><html><head>
      <title>Free AI Agent Cost Estimator: First-Year Run Cost (2027)</title>
      <meta name="description" content="Estimate one AI workflow's setup, monthly fees ($0.99/chat to $21/seat) and team review hours at $46.89/hr. Low-to-high year-one total, no email needed." />
    </head><body><header class="article-hero">
      <h1>AI workflow cost estimator for ${typeName}</h1>
      <ul><li>Ready-made tools charge $0.99 to $2 for each item they handle.</li></ul>
      <p class="diag-nudge">${def.offer} <a href="#diagnostic">Get the free 30-minute diagnostic</a></p>
    </header></body></html>`;
    const issues = checkZavientPageAboveTheFold(hero, `/tools/${typeName}.html`);
    const codes = new Set(issues.map((i) => i.code));
    assert.equal(codes.has('hero_choppy_staccato_prose'), false, `${typeName}: ${JSON.stringify(issues)}`);
  }
});
