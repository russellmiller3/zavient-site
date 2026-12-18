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

test('GREEN: crisp above-the-fold ICP + JTBD + deterministic Python HOW passes with zero issues', () => {
  const clean = `<!doctype html><html><body><header class="article-hero">
    <h1>White-Label Customer Cube in 5 Days</h1>
    <ul>
      <li><strong>Who it is for:</strong> Fractional CFO firms running PE-backed client reporting.</li>
      <li><strong>What Zavient delivers:</strong> A client-ready 9-tab Customer Cube databook in 5 days.</li>
      <li><strong>How we prevent model errors:</strong> Deterministic Python runs every calculation so zero AI math errors reach the books.</li>
    </ul>
  </header></body></html>`;
  const issues = checkZavientPageAboveTheFold(clean, '/customer-cube.html');
  assert.equal(issues.length, 0, JSON.stringify(issues));
});
