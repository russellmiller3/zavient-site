// Tests for the Consulting-Site Funnel Guard (src/lib/funnel-guard.mjs, 4 Dec 2026).
// Proves every rule bites on deliberate SaaS-substitute promotion faults, passes on Systems of Record (allies),
// enforces strict failure on all new/v2/clean pages, and keeps LEGACY_FUNNEL_REMEDIATION exact and shrinking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rawFunnelProblems, funnelProblems, LEGACY_FUNNEL_REMEDIATION, isAllyHost, isSubstitutePricingUrl } from '../src/lib/funnel-guard.mjs';

const contentDir = join(new URL('..', import.meta.url).pathname, 'src/content/ai-work');

test('ally hosts vs SaaS substitute pricing URLs are distinguished accurately', () => {
  assert.equal(isAllyHost('https://aws.amazon.com/textract/pricing/'), true);
  assert.equal(isAllyHost('https://www.netsuite.com/portal/products/erp.shtml'), true);
  assert.equal(isAllyHost('https://www.salesforce.com/pricing/'), true);
  assert.equal(isAllyHost('https://www.postgresql.org/docs/'), true);
  assert.equal(isSubstitutePricingUrl('https://aws.amazon.com/textract/pricing/'), false);
  assert.equal(isSubstitutePricingUrl('https://www.salesforce.com/pricing/'), false);

  assert.equal(isAllyHost('https://ramp.com/pricing'), false);
  assert.equal(isSubstitutePricingUrl('https://ramp.com/pricing'), true);
  assert.equal(isSubstitutePricingUrl('https://www.bill.com/product/pricing'), true);
  assert.equal(isSubstitutePricingUrl('https://stampli.com/request-demo'), true);
  assert.equal(isSubstitutePricingUrl('https://www.apqc.org/What-Is-the-Average-Cost-to-Process-an-Invoice'), false);
});

test('deliberate fault: verdict promoting a turnkey SaaS substitute fails hard', () => {
  const bad = {
    templateVersion: 2,
    verdict: ['Default Pick: Buy Ramp for free or BILL at $49/user.'],
    summary: 'Standard AP automation overview.',
    sources: [],
  };
  const { fail } = funnelProblems(bad, 'new-ap-page');
  assert.ok(fail.some((p) => /verdict\[1\] promotes a SaaS substitute/i.test(p)), `expected verdict failure, got: ${fail}`);
});

test('deliberate fault: table linking to SaaS substitute pricing page fails hard', () => {
  const bad = {
    templateVersion: 2,
    verdict: ['Off-the-shelf AP tools plateau on the messy 20% of multi-entity invoices.'],
    tables: [{ title: 'Vendors', rows: [{ name: 'Stampli', url: 'https://stampli.com/pricing', cells: ['AP'] }] }],
    sources: [],
  };
  const { fail } = funnelProblems(bad, 'new-ap-page');
  assert.ok(fail.some((p) => /links directly to 1 SaaS substitute pricing/i.test(p)), `expected table link failure, got: ${fail}`);
});

test('deliberate fault: multi-vendor quote-only SaaS catalog fails hard', () => {
  const bad = {
    templateVersion: 2,
    verdict: ['Close controls fail when multi-entity exceptions pile up.'],
    ownData: {
      rows: [
        ['Vendor A', 'Quote only'],
        ['Vendor B', 'Demo only'],
        ['Vendor C', 'Not published'],
      ],
    },
    sources: [],
  };
  const { fail } = funnelProblems(bad, 'new-close-page');
  assert.ok(fail.some((p) => /3-row "quote\/demo only" SaaS catalog/i.test(p)), `expected catalog failure, got: ${fail}`);
});

test('deliberate fault: 3+ substitute pricing URLs in sources fail hard', () => {
  const bad = {
    templateVersion: 2,
    verdict: ['Test models on your own invoices before signing anything.'],
    sources: [
      { name: 'Ramp pricing', url: 'https://ramp.com/pricing', what: 'Free tier.' },
      { name: 'Tipalti pricing', url: 'https://tipalti.com/pricing/', what: 'From $99/mo.' },
      { name: 'Medius pricing', url: 'https://www.medius.com/pricing/', what: 'Quote only.' },
    ],
  };
  const { fail } = funnelProblems(bad, 'new-page');
  assert.ok(fail.some((p) => /cites 3 SaaS substitute pricing\/demo pages/i.test(p)), `expected sources failure, got: ${fail}`);
});

test('v2 page with Systems of Record, honest boundary, and authoritative sources passes cleanly', () => {
  const good = {
    templateVersion: 2,
    verdict: [
      'Off-the-shelf AP tools stall on the messy 20%: multi-entity NetSuite coding, look-alike tables, and vendor scams.',
      'Under 200 simple bills a month in QuickBooks or Xero? Turn on built-in bill capture—you do not need custom AI.',
    ],
    summary: 'Wire grounded AI exception triage directly into NetSuite, Salesforce, or Postgres without replacing your ERP.',
    tables: [
      {
        title: 'Failure modes vs ERP controls',
        rows: [
          { name: 'Look-alike totals', url: '/benchmarks/finextractbench.html', cells: ['7 of 10 tools failed blind'] },
          { name: 'NetSuite GL split', url: 'https://www.netsuite.com/portal/products/erp.shtml', cells: ['Entity-aware coder'] },
        ],
      },
    ],
    sources: [
      { name: 'APQC', url: 'https://www.apqc.org/What-Is-the-Average-Cost-to-Process-an-Invoice', what: '$6.00 median.' },
      { name: 'AWS Textract pricing', url: 'https://aws.amazon.com/textract/pricing/', what: '$10 per 1,000 pages.' },
      { name: 'Google Document AI pricing', url: 'https://cloud.google.com/products/document-ai/pricing', what: '$0.10 per invoice.' },
    ],
  };
  const { fail, warn } = funnelProblems(good, 'ai-invoice-processing');
  assert.deepEqual(fail, []);
  assert.deepEqual(warn, []);
});

test('templateVersion >= 2 is NEVER exempted even if its slug is in LEGACY_FUNNEL_REMEDIATION', () => {
  const regressedV2 = {
    templateVersion: 2,
    verdict: ['Buy an AP suite such as BILL, Ramp or Tipalti.'],
    sources: [],
  };
  const { fail } = funnelProblems(regressedV2, 'ai-invoice-processing');
  assert.ok(fail.length > 0, 'v2 rewrite must never inherit legacy v1 exemption');
});

test('every live page passes Funnel Guard (clean pages 0 errors; legacy set has no stale slugs)', () => {
  const files = readdirSync(contentDir).filter((f) => f.endsWith('.json')).sort();
  const seen = new Set();
  for (const f of files) {
    const slug = f.replace(/\.json$/, '');
    seen.add(slug);
    const d = JSON.parse(readFileSync(join(contentDir, f), 'utf8'));
    const { fail } = funnelProblems(d, slug);
    assert.deepEqual(fail, [], `${slug} failed Funnel Guard: ${fail.join('; ')}`);
    if (LEGACY_FUNNEL_REMEDIATION.has(slug)) {
      assert.ok(rawFunnelProblems(d).length > 0, `${slug} is now clean — remove it from LEGACY_FUNNEL_REMEDIATION so it stays locked clean`);
    }
  }
  for (const slug of LEGACY_FUNNEL_REMEDIATION) {
    assert.ok(seen.has(slug), `LEGACY_FUNNEL_REMEDIATION lists unknown slug "${slug}"`);
  }
});
