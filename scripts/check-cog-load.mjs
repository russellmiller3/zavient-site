#!/usr/bin/env node
// Shared low-cognitive-load copy review gate for Zavient pages.
// Reuses Russell's canonical sentence-cog-load.mjs engine (~/.claude/hooks/lib/sentence-cog-load.mjs)
// with a shrinking ratchet baseline (scripts/cog-load-baseline.json) so new or edited pages must pass
// the strict <=18-word single-clause rule while legacy pages are tracked cleanly and can only shrink.
// Usage:
//   node scripts/check-cog-load.mjs                    (enforces ratchet baseline across indexed JSON + HTML pages)
//   node scripts/check-cog-load.mjs --top-report       (prints pages with top verdict/summary cog-load issues)
//   node scripts/check-cog-load.mjs --strict <slug>    (enforces 0 violations on specific slug)
//   node scripts/check-cog-load.mjs --write-baseline   (writes scripts/cog-load-baseline.json from current pages)
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';
import { HTML_PAGES } from './check-readability.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const CONTENT_DIR = join(ROOT, 'src/content/ai-work');
const BASELINE_FILE = join(HERE, 'cog-load-baseline.json');

const SHARED_ENGINE_PATH = join(homedir(), '.claude/hooks/lib/sentence-cog-load.mjs');
const VENDOR_ENGINE_PATH = join(ROOT, 'src/lib/vendor/cog-load/sentence-cog-load.mjs');
const ENGINE_PATH = existsSync(SHARED_ENGINE_PATH) ? SHARED_ENGINE_PATH : VENDOR_ENGINE_PATH;
if (!existsSync(ENGINE_PATH)) {
  throw new Error(`Shared sentence-cog-load engine not found at ${SHARED_ENGINE_PATH} or ${VENDOR_ENGINE_PATH}`);
}
const {
  checkCardScannability,
  checkChoppyProse,
  scoreSentenceComplexity,
  splitSentences,
  countTokens,
  SENTENCE_LIMITS,
} = await import(pathToFileURL(ENGINE_PATH).href);

export const ZAVIENT_COG_LIMITS = Object.freeze({
  ...SENTENCE_LIMITS,
  maxSummaryWords: 40,
});

function cleanText(str) {
  return String(str || '')
    .replace(/\[\^\d+\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/"[^"\n]{1,400}"|“[^”\n]{1,400}”/g, 'quoted')
    .replace(/\s+/g, ' ')
    .trim();
}

function scanField(text, where, out) {
  const cleaned = cleanText(text);
  if (!cleaned) return;
  for (const ch of checkChoppyProse(cleaned)) {
    if (ch.code === 'choppy_staccato_prose') {
      out.push({ where, code: ch.code, words: ch.words, reason: ch.reason, sample: ch.sample });
    }
  }
  for (const s of splitSentences(cleaned)) {
    const issue = scoreSentenceComplexity(s, {
      maxSentenceWords: ZAVIENT_COG_LIMITS.maxSentenceWords,
      multiClauseWordThreshold: ZAVIENT_COG_LIMITS.multiClauseWordThreshold,
      checkTerse: false,
    });
    if (issue) {
      out.push({ where, code: issue.code, words: issue.words, reason: issue.reason, sample: issue.sample });
    }
  }
}

export function checkZavientPageCogLoad(d) {
  const topIssues = [];
  const bodyIssues = [];

  (d.verdict || []).forEach((b, i) => scanField(b, `verdict[${i}]`, topIssues));
  if (d.summary) {
    const sumClean = cleanText(d.summary);
    const sumWords = countTokens(sumClean).length;
    if (sumWords > ZAVIENT_COG_LIMITS.maxSummaryWords) {
      topIssues.push({
        where: 'summary',
        code: 'summary_too_long',
        words: sumWords,
        reason: `Summary is ${sumWords} words (max ${ZAVIENT_COG_LIMITS.maxSummaryWords}).`,
        sample: sumClean.slice(0, 100),
      });
    }
    scanField(d.summary, 'summary', topIssues);
  }

  for (const field of ['watchOuts', 'pickElse', 'howToTest', 'humanRole', 'teamAfter', 'walkAway', 'forward']) {
    (d[field] || []).forEach((t, i) => scanField(t, `${field}[${i}]`, bodyIssues));
  }
  if (d.buyVsBuild) {
    scanField(d.buyVsBuild.buy, 'buyVsBuild.buy', bodyIssues);
    scanField(d.buyVsBuild.build, 'buyVsBuild.build', bodyIssues);
  }
  if (d.offer?.body) scanField(d.offer.body, 'offer.body', bodyIssues);
  (d.faq || []).forEach((x, i) => scanField(x.a, `faq[${i}].a`, bodyIssues));
  (d.ranked || []).forEach((x, i) => scanField(x.why, `ranked[${i}].why`, bodyIssues));
  (d.spokes || []).forEach((x, i) => scanField(x.why, `spokes[${i}].why`, bodyIssues));

  return { topIssues, bodyIssues, totalIssues: topIssues.length + bodyIssues.length };
}

const decodeHtml = (t) =>
  String(t || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&[a-z#0-9]+;/g, ' ');

export function checkZavientHtmlCogLoad(html) {
  const issues = [];
  const body = String(html || '')
    .replace(/<(script|style|table|pre|header class="site|footer|nav)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<section class="article-cta"[\s\S]*?<\/section>/g, ' ')
    .replace(/<sup[\s\S]*?<\/sup>/g, '');
  let idx = 0;
  for (const [, tag, inner] of body.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    if (/<(ul|ol|li)\b/.test(inner)) continue;
    idx += 1;
    for (const line of inner.split(/<br\s*\/?>/)) {
      const t = decodeHtml(line.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (!t) continue;
      scanField(t, `${tag}#${idx}`, issues);
    }
  }
  for (const c of checkCardScannability(body)) {
    issues.push({ where: 'card', code: c.code, words: c.words, reason: c.reason, sample: c.sample });
  }
  return issues;
}

function runCli() {
  const args = process.argv.slice(2);
  const writeBaseline = args.includes('--write-baseline');
  const strict = args.includes('--strict');
  const topReport = args.includes('--top-report');
  const slugsArg = args.filter((a) => !a.startsWith('--'));

  const slugs = slugsArg.length
    ? slugsArg
    : readdirSync(CONTENT_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .sort();

  const results = [];
  for (const slug of slugs) {
    const data = JSON.parse(readFileSync(join(CONTENT_DIR, `${slug}.json`), 'utf8'));
    if (!slugsArg.length && !data.index) continue;
    const res = checkZavientPageCogLoad(data);
    results.push({ key: `ai-work/${slug}`, top: res.topIssues.length, body: res.bodyIssues.length, ...res });
  }

  const distDir = join(ROOT, 'dist');
  const walkAllHtml = (dir) => {
    const out = [];
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) out.push(...walkAllHtml(full));
      else if (name.endsWith('.html')) out.push(full);
    }
    return out.sort();
  };
  if (!slugsArg.length && existsSync(distDir)) {
    const coveredByJson = new Set(slugs);
    for (const full of walkAllHtml(distDir)) {
      const rel = relative(distDir, full).replace(/\\/g, '/');
      if (rel === '404.html' || rel.startsWith('tools/embed/') || rel.startsWith('demos/')) continue;
      const html = readFileSync(full, 'utf8');
      if (/<meta name="robots" content="[^"]*noindex/i.test(html)) continue;
      const baseSlug = rel.split('/').pop()?.replace(/\.html$/, '') || '';
      if (coveredByJson.has(baseSlug) && !HTML_PAGES.includes(rel)) continue;
      const issues = checkZavientHtmlCogLoad(html);
      results.push({ key: `html/${rel}`, top: 0, body: issues.length, topIssues: [], bodyIssues: issues, totalIssues: issues.length });
    }
  }

  if (topReport) {
    const badTop = results.filter((r) => r.top > 0);
    console.log(`Top verdict/summary violations: ${badTop.length}/${results.filter((r) => r.key.startsWith('ai-work/')).length} indexed pages`);
    for (const r of badTop) {
      console.log(`  ${r.key} (${r.top}): ${r.topIssues.map((i) => `${i.where}:${i.code}`).join(', ')}`);
    }
    return;
  }

  if (writeBaseline) {
    const pages = {};
    for (const r of results) {
      if (r.totalIssues > 0) pages[r.key] = { top: r.top, body: r.body };
    }
    const payload = {
      updated: new Date().toISOString().slice(0, 10),
      note: 'Shrinking ratchet baseline for legacy Zavient pages. New pages must pass with 0 violations. Legacy counts may only decrease.',
      limits: ZAVIENT_COG_LIMITS,
      pages,
    };
    writeFileSync(BASELINE_FILE, JSON.stringify(payload, null, 2) + '\n');
    console.log(`Wrote ${BASELINE_FILE}: ${Object.keys(pages).length}/${results.length} legacy pages tracked.`);
    return;
  }

  if (strict) {
    let bad = 0;
    for (const r of results) {
      if (r.totalIssues > 0) {
        bad += r.totalIssues;
        console.error(`FAIL ${r.key} (${r.top} top, ${r.body} body):`);
        for (const i of [...r.topIssues, ...r.bodyIssues].slice(0, 8)) {
          console.error(`  - [${i.where}] ${i.code}: ${i.reason}`);
        }
      } else {
        console.log(`PASS ${r.key} (0 cognitive-load violations)`);
      }
    }
    process.exit(bad ? 1 : 0);
  }

  const baseline = existsSync(BASELINE_FILE)
    ? JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).pages || {}
    : {};

  const failures = [];
  let spotless = 0;
  let tracked = 0;

  for (const r of results) {
    if (r.totalIssues === 0) {
      spotless += 1;
      continue;
    }
    const base = baseline[r.key];
    if (!base) {
      const first = r.topIssues[0] || r.bodyIssues[0];
      failures.push(`NEW/UNBASELINED ${r.key}: ${r.top} top + ${r.body} body violations (first: [${first.where}] ${first.reason})`);
      continue;
    }
    if (r.top > base.top) {
      failures.push(`REGRESSION ${r.key}: top violations grew ${base.top} -> ${r.top} (${r.topIssues[0].reason})`);
    }
    if (r.body > base.body) {
      failures.push(`REGRESSION ${r.key}: body violations grew ${base.body} -> ${r.body} (${r.bodyIssues[0].reason})`);
    }
    tracked += 1;
  }

  if (failures.length) {
    console.error(failures.join('\n'));
    console.error(`ZAVIENT COG-LOAD FAIL: ${failures.length} page(s) violate Russell's low-cognitive-load copy gate.`);
    process.exit(1);
  }
  console.log(`ZAVIENT COG-LOAD PASS: ${results.length} pages checked (${spotless} spotless, ${tracked} in ratchet baseline, 0 regressions)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli();
}
