import test from 'node:test';
import assert from 'node:assert/strict';
import { checkZavientPageAboveTheFold } from '../scripts/check-above-fold-gate.mjs';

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
