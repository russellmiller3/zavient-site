#!/usr/bin/env node
// Shared Above-the-Fold Search-Intent, ICP/JTBD/HOW, Readability, and SERP-Benchmark Gate for Zavient.
// Scans EVERY built indexable HTML page in dist/ so ANY page (Astro, JSON, or Markdown) passes.
// Reuses ~/.claude/hooks/lib/above-fold-gate.mjs (with CI vendor fallback src/lib/vendor/cog-load/above-fold-gate.mjs).
// Usage:
//   node scripts/check-above-fold-gate.mjs
//   node scripts/check-above-fold-gate.mjs --write-baseline
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(ROOT, 'dist');
const SERP_BENCHMARKS_FILE = join(HERE, 'serp-benchmarks.json');
const BASELINE_FILE = join(HERE, 'above-fold-baseline.json');

const SHARED_PATH = join(homedir(), '.claude/hooks/lib/above-fold-gate.mjs');
const VENDOR_PATH = join(ROOT, 'src/lib/vendor/cog-load/above-fold-gate.mjs');
const GATE_PATH = existsSync(SHARED_PATH) ? SHARED_PATH : VENDOR_PATH;
if (!existsSync(GATE_PATH)) {
  throw new Error(`Shared above-fold-gate engine not found at ${SHARED_PATH} or ${VENDOR_PATH}`);
}
const { checkAboveTheFoldPage, validateSerpBenchmarks } = await import(pathToFileURL(GATE_PATH).href);

export const PRIORITY_SERP_PAGES = [
  '/ai-consulting/ai-consulting-services.html',
  '/customer-cube.html',
  '/industries/private-equity.html',
  '/ai-work/ai-invoice-processing.html',
];

const STRICT_ICP_PATHS = new Set(['/customer-cube.html', '/revenue-bridge.html', '/arr-waterfall.html']);
const UTILITY_PATHS = new Set(['/404.html', '/privacy.html', '/contact.html', '/about.html', '/press.html', '/for-agents.html']);

function walkHtml(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walkHtml(full));
    else if (name.endsWith('.html')) out.push(full);
  }
  return out.sort();
}

export function checkZavientPageAboveTheFold(html, path = '/') {
  return checkAboveTheFoldPage(html, {
    path,
    requireIcpJtbdHow: STRICT_ICP_PATHS.has(path),
    checkHeroReadability: true,
    icpRe: /Who it is for:/i,
    jtbdRe: /What (?:Zavient delivers|you get):/i,
    howRe: /How we prevent[^:]*:|How it works:/i,
  });
}

function runCli() {
  const writeBaseline = process.argv.includes('--write-baseline');

  if (!existsSync(SERP_BENCHMARKS_FILE)) {
    console.error(`ZAVIENT ABOVE-FOLD FAIL: missing ${SERP_BENCHMARKS_FILE}`);
    process.exit(1);
  }
  const serpData = JSON.parse(readFileSync(SERP_BENCHMARKS_FILE, 'utf8'));
  const serpIssues = validateSerpBenchmarks(serpData, PRIORITY_SERP_PAGES);
  if (serpIssues.length) {
    for (const s of serpIssues) console.error(`SERP-BENCHMARK FAIL [${s.path}] ${s.code}: ${s.reason}`);
    process.exit(1);
  }

  if (!existsSync(DIST)) {
    console.error(`ZAVIENT ABOVE-FOLD FAIL: dist/ not found (${DIST}). Run astro build first.`);
    process.exit(1);
  }

  const files = walkHtml(DIST);
  const results = [];
  for (const f of files) {
    const rel = relative(DIST, f).replace(/\\/g, '/');
    const html = readFileSync(f, 'utf8');
    if (/<meta name="robots" content="[^"]*noindex/i.test(html)) continue;
    const path = rel === 'index.html' ? '/' : `/${rel}`;
    if (UTILITY_PATHS.has(path) || path.startsWith('/tools/embed/') || path.startsWith('/demos/')) continue;
    const issues = checkZavientPageAboveTheFold(html, path);
    results.push({ path, issues });
  }

  if (writeBaseline) {
    const pages = {};
    for (const r of results) {
      if (r.issues.length > 0 && !STRICT_ICP_PATHS.has(r.path)) {
        pages[r.path] = r.issues.length;
      }
    }
    writeFileSync(
      BASELINE_FILE,
      JSON.stringify({ updated: new Date().toISOString().slice(0, 10), note: 'Shrinking ratchet for legacy Zavient above-the-fold pages. All new pages and strict ICP pages must pass with 0 violations.', pages }, null, 2) + '\n',
    );
    console.log(`Wrote ${BASELINE_FILE}: ${Object.keys(pages).length}/${results.length} legacy pages tracked.`);
    return;
  }

  const baseline = existsSync(BASELINE_FILE) ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).pages || {} : {};
  const failures = [];
  let spotless = 0;

  for (const r of results) {
    if (r.issues.length === 0) {
      spotless += 1;
      continue;
    }
    if (STRICT_ICP_PATHS.has(r.path)) {
      failures.push(`STRICT ${r.path}: ${r.issues.map((i) => `${i.code} (${i.reason})`).join('; ')}`);
      continue;
    }
    const allowed = baseline[r.path];
    if (allowed === undefined) {
      failures.push(`NEW/UNBASELINED ${r.path}: ${r.issues.length} above-the-fold issue(s) (${r.issues[0].reason})`);
      continue;
    }
    if (r.issues.length > allowed) {
      failures.push(`REGRESSION ${r.path}: above-the-fold issues grew ${allowed} -> ${r.issues.length} (${r.issues[0].reason})`);
    }
  }

  if (failures.length) {
    console.error(failures.slice(0, 20).join('\n'));
    console.error(`ZAVIENT ABOVE-FOLD FAIL: ${failures.length}/${results.length} pages failed Above-the-Fold Search-Intent & SERP Gate.`);
    process.exit(1);
  }
  console.log(
    `ZAVIENT ABOVE-FOLD PASS: ${results.length} indexable pages (${spotless} spotless, ${Object.keys(serpData.pages || {}).length} live SERP benchmarks verified, 0 regressions).`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli();
}
