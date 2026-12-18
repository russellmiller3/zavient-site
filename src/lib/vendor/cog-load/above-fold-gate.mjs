/**
 * above-fold-gate — Shared Above-the-Fold Search-Intent, ICP/JTBD/HOW, Readability, & SERP-Benchmark Gate.
 *
 * Used across BOTH zarlent.com and zavient.com builds so every page:
 *   1. Answers search intent directly above the fold (before the first H2 / inside hero) with concrete proof,
 *      zero throat-clearing/teaser openers.
 *   2. Declares ICP (Who it is for), JTBD (What we deliver), and HOW (the mechanism) above the fold.
 *   3. Passes Russell's Readability Gate (<= 18 words/sentence, zero stacked clauses, zero corporate bloat)
 *      across all above-the-fold prose.
 *   4. Validates dated live SERP benchmarks (`serp-benchmarks.json`) proving the hero beats top Google SERP results.
 */
import { scoreSentenceComplexity, splitSentences, countTokens, stripHtmlToText } from './sentence-cog-load.mjs';

const TEASER_OPEN_RE =
  /^(?:in this (?:guide|article|post|page)\b|have you ever wondered\b|before we dive\b|welcome to\b|let'?s explore\b|today we'?ll\b|this guide explores\b)/i;

const CONCRETE_PROOF_RE =
  /(?:\$[\d,.]+|\b\d+(?:\.\d+)?%|\b\d+\s*(?:days?|weeks?|months?|years?|staff|employees?|deals?|pages?|reports?|clients?|firms?|records?|industries|hours?|minutes?|seconds?)\b|\bsection\s*363\b|\b11\s*u\.?s\.?c\.?\b|\bdeterministic\s+python\b|\b0\s+errors?\b|\bno\s+upfront\b|\$0\b)/i;

export function extractAboveTheFoldHtml(html, path = '/') {
  const raw = String(html || '');
  if (path === '/' || path === '/index.html') {
    const heroDiv = raw.match(/<div\b[^>]*class="[^"]*\bhero\b[^"]*"[^>]*>[\s\S]*?(?:<div\b[^>]*class="calc"|<\/section>|<section\b)/i);
    if (heroDiv) return heroDiv[0];
    const heroHeader = raw.match(/<header\b[^>]*class="[^"]*\bhero\b[^"]*"[^>]*>[\s\S]*?<\/header>/i);
    if (heroHeader) return heroHeader[0];
  }
  const articleHero = raw.match(/<header\b[^>]*class="[^"]*\barticle-hero\b[^"]*"[^>]*>[\s\S]*?<\/header>/i);
  if (articleHero) return articleHero[0];

  const main = (raw.match(/<main[\s\S]*?<\/main>/i) || [raw])[0];
  return main.split(/<h2[\s>]/i)[0] || main;
}

export function extractHeroProseBlocks(heroHtml) {
  const cleaned = String(heroHtml || '')
    .replace(/<(script|style|nav|svg|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<sup\b[\s\S]*?<\/sup>/gi, '');

  const blocks = [];
  for (const [, tag, inner] of cleaned.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    if (/<(ul|ol|li)\b/i.test(inner)) continue;
    if (/class="[^"]*\b(?:meta|source|proof|hero-fit-cta|fine|eyebrow|crumbs|pill)\b/i.test(inner)) continue;
    const text = stripHtmlToText(inner);
    if (!text) continue;
    if (/^Updated\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}\b/i.test(text)) continue;
    if (/^See how it works\b/i.test(text)) continue;
    if (/^Sources?:/i.test(text)) continue;
    if (/^\d+\s+free guides\b/i.test(text)) continue;
    blocks.push({ tag: tag.toLowerCase(), text });
  }
  return blocks;
}

export function checkAboveTheFoldPage(html, opts = {}) {
  const {
    path = '/',
    requireIcpJtbdHow = true,
    checkHeroReadability = true,
    icpRe = /Who it is for:/i,
    jtbdRe = /What (?:Zarlent|Zavient) delivers:/i,
    howRe = /How (?:we protect you|we prevent[^:]*|it works|Zarlent|Zavient)/i,
  } = opts;

  const issues = [];
  const heroHtml = extractAboveTheFoldHtml(html, path);
  const heroPlain = stripHtmlToText(
    heroHtml
      .replace(/<(script|style|nav|svg|form)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<h1\b[\s\S]*?<\/h1>/gi, ' '),
  );
  const blocks = extractHeroProseBlocks(heroHtml);

  const wordCount = countTokens(heroPlain).length;
  if (wordCount < 15) {
    issues.push({
      code: 'hero_too_thin',
      reason: `Above-the-fold hero has only ${wordCount} words (min 15 to answer search intent directly).`,
    });
  }
  const firstProse = blocks[0]?.text || heroPlain;
  if (TEASER_OPEN_RE.test(firstProse)) {
    issues.push({
      code: 'hero_teaser_opener',
      reason: `Above-the-fold copy opens with throat-clearing instead of answering search intent: "${firstProse.slice(0, 80)}"`,
    });
  }
  if (!CONCRETE_PROOF_RE.test(heroPlain)) {
    issues.push({
      code: 'hero_missing_concrete_proof',
      reason: 'Above-the-fold answer lacks a concrete proof figure, price band, statute, or timeframe.',
    });
  }

  if (requireIcpJtbdHow) {
    if (!icpRe.test(heroPlain)) {
      issues.push({ code: 'missing_icp', reason: 'Missing above-the-fold ICP ("Who it is for:").' });
    }
    if (!jtbdRe.test(heroPlain)) {
      issues.push({ code: 'missing_jtbd', reason: 'Missing above-the-fold JTBD offer ("What Zarlent/Zavient delivers:").' });
    }
    if (!howRe.test(heroPlain)) {
      issues.push({ code: 'missing_how', reason: 'Missing above-the-fold HOW mechanism ("How we protect you:" / "How we prevent...").' });
    }
  }

  if (checkHeroReadability) {
    for (const b of blocks) {
      for (const s of splitSentences(b.text)) {
        const cog = scoreSentenceComplexity(s, {
          maxSentenceWords: 18,
          multiClauseWordThreshold: 16,
          checkTerse: false,
        });
        if (cog) {
          issues.push({
            code: `hero_${cog.code}`,
            reason: `Above-the-fold <${b.tag}>: ${cog.reason} ("${s.slice(0, 75)}")`,
          });
        }
      }
    }
  }

  return issues;
}

export function validateSerpBenchmarks(benchmarksObj, requiredPaths = []) {
  const issues = [];
  const entries = benchmarksObj?.pages || {};

  for (const p of requiredPaths) {
    if (!entries[p]) {
      issues.push({ path: p, code: 'missing_serp_benchmark', reason: `Priority page ${p} has no live SERP benchmark record.` });
    }
  }

  for (const [path, entry] of Object.entries(entries)) {
    if (!entry || typeof entry !== 'object') {
      issues.push({ path, code: 'invalid_serp_entry', reason: `Invalid SERP benchmark entry for ${path}.` });
      continue;
    }
    if (!String(entry.query || '').trim()) {
      issues.push({ path, code: 'missing_serp_query', reason: `${path}: SERP benchmark missing target query.` });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry.checked || ''))) {
      issues.push({ path, code: 'missing_serp_date', reason: `${path}: SERP benchmark missing YYYY-MM-DD checked date.` });
    }
    const top = Array.isArray(entry.topSerp) ? entry.topSerp : [];
    if (top.length < 2) {
      issues.push({ path, code: 'too_few_serp_comps', reason: `${path}: SERP benchmark needs >= 2 live Google SERP competitors (has ${top.length}).` });
    } else {
      for (const comp of top) {
        if (!comp.domain || !comp.url || !/^https?:\/\//.test(comp.url)) {
          issues.push({ path, code: 'invalid_serp_comp', reason: `${path}: SERP competitor missing real domain/URL.` });
        }
      }
    }
    if (!String(entry.serpGap || '').trim()) {
      issues.push({ path, code: 'missing_serp_gap', reason: `${path}: SERP benchmark missing serpGap (what top results miss above the fold).` });
    }
    if (!String(entry.ourEdge || '').trim()) {
      issues.push({ path, code: 'missing_our_edge', reason: `${path}: SERP benchmark missing ourEdge (how our hero beats top SERP results).` });
    }
  }

  return issues;
}
