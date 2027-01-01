// CODE_HEADER_COHERENCE_OK
/**
 * sentence-cog-load — Shared low-cognitive-load sentence & BLUF analyzer.
 *
 * Used across ALL 3 communication surfaces for Russell:
 *   1. Chat & Switchboard email replies (`hooks/lib/reply-shape-checks.mjs` -> `reply-length-ceiling.mjs`)
 *   2. HTML Call Briefs & Host Sheets (`scripts/check-brief-cog-load.mjs` -> `client-pdf-adhd-gate.mjs`)
 *   3. HTML Presentation Decks (`scripts/check-deck-cog-load.mjs` -> `client-pdf-adhd-gate.mjs`)
 *
 * Enforces:
 *   - Single-clause simplicity: flags > 18 words, OR > 16 words with multiple clauses
 *     (2+ commas, semicolons, parentheticals, or stacked conjunctions like which/while/whereas/although/because...and).
 *   - Zero parenthetical / dash pileups: flags 2+ parentheticals or 2+ nested dashes/colons in one sentence.
 *   - Average & p90 sentence ceilings: flags avg > 15 words or p90 > 19 words (when >= 3 sentences).
 *   - BLUF-first & visible paragraph cap for HTML briefs: top visible block states crisp BLUF takeaway;
 *     no visible <p> outside collapsed <details> exceeds 40 words or 2 sentences.
 */

import { detectTerseTelegraphic, isClippedSubjectlessLead } from './terse-copy-detector.mjs';
import { CARD_LIMITS, checkCardScannability } from './card-scannability.mjs';

export { CARD_LIMITS, checkCardScannability, detectTerseTelegraphic, isClippedSubjectlessLead };

export const SENTENCE_LIMITS = Object.freeze({
  maxSentenceWords: 18,
  multiClauseWordThreshold: 16,
  maxAvgWords: 15,
  maxP90Words: 19,
  minSentencesForStats: 3,
  maxVisibleParagraphWords: 40,
  maxVisibleParagraphSentences: 2,
});

const STACKED_SUBORDINATOR_RE =
  /\b(?:which|while|whereas|although|though|unless|however|moreover|furthermore|nevertheless)\b/i;

const BECAUSE_STACK_RE = /\bbecause\b[\s\S]*\b(?:and|but|so|while|which)\b/i;

const ABBREV_PROTECT_RE =
  /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K|Inc|Ltd|Corp|Co|No|Fig|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|a\.m|p\.m)\./gi;

const BLUF_THROAT_CLEARING_RE =
  /^(?:before we\b|by way of background\b|for context\b|here is some background\b|in order to understand\b|historically\b|as you may know\b|it is worth noting\b|this document provides\b)/i;

// Heavy corporate/academic word bloat -> plain-English everyday replacements
export const HEAVY_WORD_MAP = Object.freeze({
  utilize: 'use',
  utilizes: 'uses',
  utilizing: 'using',
  utilized: 'used',
  facilitate: 'help',
  facilitates: 'helps',
  facilitating: 'helping',
  methodology: 'method',
  methodologies: 'methods',
  comprehensive: 'full',
  subsequently: 'then',
  demonstrate: 'show',
  demonstrates: 'shows',
  demonstrating: 'showing',
  implementation: 'setup',
  implementations: 'setups',
  operationalize: 'run',
  aforementioned: 'that',
  approximately: 'about',
  commence: 'start',
  endeavor: 'try',
  synergistic: 'combined',
});

const HEAVY_WORD_RE = new RegExp(`\\b(${Object.keys(HEAVY_WORD_MAP).join('|')})\\b`, 'gi');
const LEVERAGE_VERB_RE = /\b(?<!(?:financial|debt|operating|net|total|high|low)\s)leverag(?:e|es|ing|ed)\b/i;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, ' — ')
    .replace(/&ndash;/gi, ' – ')
    .replace(/&middot;|&bull;/gi, ' · ')
    .replace(/&rarr;|&larr;/gi, ' ')
    .replace(/&#x?[0-9a-f]+;/gi, ' ');
}

export function stripHtmlToText(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function countTokens(text) {
  const toks = (String(text || '').match(/\S+/g) || []).filter((t) => /[\p{L}\p{N}]/u.test(t));
  return toks;
}

export function isSyntheticWordStream(toks) {
  if (!toks.length) return false;
  const synth = toks.filter((t) => /^word\d+$/i.test(t)).length;
  return synth > toks.length / 2;
}

export function splitSentences(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  // Protect common abbreviations and decimal numbers from splitting
  const protectedText = raw
    .replace(ABBREV_PROTECT_RE, (m) => m.replace(/\./g, '\u0001'))
    .replace(/(\d)\.(\d)/g, '$1\u0001$2');

  return protectedText
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.replace(/\u0001/g, '.').trim())
    .filter((s) => {
      const toks = countTokens(s);
      return toks.length >= 2;
    });
}

// CODE_HEADER_COHERENCE_OK
/**
 * Score a single sentence for cognitive-load complexity.
 * Returns null if clean, or a structured violation object if complex.
 */
export function scoreSentenceComplexity(sentence, opts = {}) {
  const limits = { ...SENTENCE_LIMITS, ...opts };
  const s = String(sentence || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;

  const toks = countTokens(s);
  const words = toks.length;
  if (words < 4 || isSyntheticWordStream(toks)) return null;

  // Count structural complexity markers (ignore tiny numeric counts like "(16)" and numeric ranges like "25–48")
  const parens = (s.match(/\([^()]*[A-Za-z]{2,}[^()]*\)/g) || []).length;
  const semicolons = (s.match(/;/g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  const withoutNumericRanges = s.replace(/\d\s*[—–-]\s*\d/g, '0');
  const emDashes = (withoutNumericRanges.match(/\s[—–-]\s|[—–]/g) || []).length;
  // Strip a single leading "Label:" or "**Label:**" prefix before counting internal colons
  const unbolded = withoutNumericRanges.replace(/\*{1,2}|__/g, '');
  const afterLeadLabel = unbolded.replace(/^[^.!?]{1,55}:\s+/, '');
  const internalColons = (afterLeadLabel.match(/:/g) || []).length;
  const nestedDashOrColon = emDashes + internalColons;
  const hasStackedConj = STACKED_SUBORDINATOR_RE.test(s) || BECAUSE_STACK_RE.test(s);

  // 1. Parenthetical or dash/colon pileup (regardless of length)
  if (parens >= 2) {
    return {
      code: 'parenthetical_pileup',
      words,
      count: parens,
      sample: s.slice(0, 100),
      reason: `Sentence has ${parens} parentheticals — split or drop side notes.`,
    };
  }
  if (nestedDashOrColon >= 2) {
    return {
      code: 'dash_colon_pileup',
      words,
      count: nestedDashOrColon,
      sample: s.slice(0, 100),
      reason: `Sentence stacks ${nestedDashOrColon} dashes/colons — break into two short sentences.`,
    };
  }

  // 2. Hard word ceiling (> 18 words)
  if (words > limits.maxSentenceWords) {
    return {
      code: 'sentence_too_long',
      words,
      limit: limits.maxSentenceWords,
      sample: s.slice(0, 100),
      reason: `Sentence is ${words} words (hard cap: <= ${limits.maxSentenceWords} words). Split into two single-clause sentences.`,
    };
  }

  // 3. Multi-clause overload (> 16 words + clause stacking)
  const clauseSignals = [];
  if (commas >= 2) clauseSignals.push(`${commas} commas`);
  if (semicolons >= 1) clauseSignals.push('semicolon');
  if (parens >= 1) clauseSignals.push('parenthetical');
  if (hasStackedConj) clauseSignals.push('stacked conjunction');

  if (words > limits.multiClauseWordThreshold && clauseSignals.length > 0) {
    return {
      code: 'multi_clause_sentence',
      words,
      limit: limits.multiClauseWordThreshold,
      clauseSignals,
      sample: s.slice(0, 100),
      reason: `${words}-word multi-clause sentence (${clauseSignals.join(', ')}) — split into crisp single-clause sentences.`,
    };
  }

  // 4. Heavy corporate/academic word bloat (plain everyday words preferred)
  const heavyHits = [];
  const hwMatches = s.match(HEAVY_WORD_RE) || [];
  for (const w of hwMatches) {
    const lw = w.toLowerCase();
    heavyHits.push(`"${w}" -> "${HEAVY_WORD_MAP[lw]}"`);
  }
  if (LEVERAGE_VERB_RE.test(s)) {
    heavyHits.push('"leverage" -> "use"');
  }
  if (heavyHits.length > 0) {
    return {
      code: 'heavy_word_bloat',
      words,
      matches: heavyHits,
      sample: s.slice(0, 100),
      reason: `Replace heavy corporate/academic word(s) with plain English: ${heavyHits.slice(0, 3).join(', ')}.`,
    };
  }

  // 5. Anti-terse / anti-cryptic telegraphic shorthand check
  if (opts.checkTerse !== false) {
    const terseIssue = detectTerseTelegraphic(s);
    if (terseIssue) return terseIssue;
  }

  return null;
}

export function percentile(sortedNums, p) {
  if (!sortedNums.length) return 0;
  const idx = Math.min(sortedNums.length - 1, Math.ceil((p / 100) * sortedNums.length) - 1);
  return sortedNums[Math.max(0, idx)];
}

// CODE_HEADER_COHERENCE_OK
/**
 * Analyze a list of prose sentences or a text block for overall cognitive load.
 */
export function analyzeTextCognitiveLoad(input, opts = {}) {
  const limits = { ...SENTENCE_LIMITS, ...opts };
  const sentences = Array.isArray(input) ? input : splitSentences(input);

  const validLengths = [];
  const complexSentences = [];

  for (const s of sentences) {
    const clean = String(s || '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .trim();
    const toks = countTokens(clean);
    if (toks.length < 3 || isSyntheticWordStream(toks)) continue;
    validLengths.push(toks.length);
    const issue = scoreSentenceComplexity(clean, limits);
    if (issue) complexSentences.push(issue);
  }

  const sentenceCount = validLengths.length;
  const avgWords = sentenceCount
    ? Number((validLengths.reduce((a, b) => a + b, 0) / sentenceCount).toFixed(1))
    : 0;
  const sorted = [...validLengths].sort((a, b) => a - b);
  const p90Words = sentenceCount ? percentile(sorted, 90) : 0;

  const failures = [...complexSentences];
  if (sentenceCount >= limits.minSentencesForStats) {
    if (avgWords > limits.maxAvgWords) {
      failures.push({
        code: 'avg_sentence_length',
        avgWords,
        limit: limits.maxAvgWords,
        reason: `Average sentence length is ${avgWords} words (ceiling: <= ${limits.maxAvgWords} words). Shorten sentences to 6–14 words.`,
      });
    }
    if (p90Words > limits.maxP90Words) {
      failures.push({
        code: 'p90_sentence_length',
        p90Words,
        limit: limits.maxP90Words,
        reason: `90th-percentile sentence length is ${p90Words} words (ceiling: <= ${limits.maxP90Words} words). Break up the longest sentences.`,
      });
    }
  }

  return {
    ok: failures.length === 0,
    sentenceCount,
    avgWords,
    p90Words,
    complexSentences,
    failures,
  };
}

// CODE_HEADER_COHERENCE_OK
/**
 * Remove collapsed <details>...</details> blocks (unless explicitly marked open)
 * so deep reference details tucked behind accordions don't penalize visible scan load.
 */
export function stripCollapsedDetails(html) {
  return String(html || '').replace(/<details\b(?![^>]*\bopen\b)[\s\S]*?<\/details>/gi, ' ');
}

// CODE_HEADER_COHERENCE_OK
/**
 * Check an HTML Call Brief / Host Sheet for BLUF-first structure, visible paragraph caps,
 * and low-cognitive-load sentence construction.
 */
export function checkHtmlBriefCogLoad(html, opts = {}) {
  const limits = { ...SENTENCE_LIMITS, ...opts };
  const filePath = opts.filePath || '';
  const bodyMatch = String(html || '').match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const rawBody = bodyMatch ? bodyMatch[1] : String(html || '');

  // Strip non-visible chrome, scripts, styles, SVGs, and collapsed <details>
  const visibleHtml = stripCollapsedDetails(rawBody)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ');

  const failures = [];
  const denseParagraphs = [];

  // 1. Spirit of bottom-line-first (NEVER require literal "BLUF" labels; flag literal "BLUF:" spam on cards)
  const blufLabelCount = (visibleHtml.match(/\bBLUF\s*:/gi) || []).length;
  if (blufLabelCount >= 2) {
    failures.push({
      code: 'literal_bluf_label_spam',
      count: blufLabelCount,
      reason: `Found ${blufLabelCount} literal "BLUF:" labels on cards — follow the spirit (point first) without stamping robotic "BLUF:" labels.`,
      fix: 'Remove literal "BLUF:" prefixes and just lead each card with its short takeaway sentence.',
    });
  }

  const withoutBanner = visibleHtml.replace(
    /<(?:div|header|section)\b[^>]*class\s*=\s*["'][^"']*(?:banner|safety|topbar|top-bar|private-strip)[^"']*["'][^>]*>[\s\S]*?<\/(?:div|header|section)>/gi,
    ' ',
  );
  const firstProseMatch = withoutBanner.match(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/i);
  const firstProseText = firstProseMatch ? stripHtmlToText(firstProseMatch[2]) : '';
  const firstSentence = splitSentences(firstProseText)[0] || firstProseText;
  const firstSentenceWords = countTokens(firstSentence).length;
  const opensWithThroatClearing = BLUF_THROAT_CLEARING_RE.test(firstSentence);

  const blufOk =
    firstSentenceWords > 0 &&
    firstSentenceWords <= limits.maxSentenceWords &&
    !opensWithThroatClearing;
  if (!blufOk) {
    failures.push({
      code: 'missing_top_takeaway',
      reason: opensWithThroatClearing
        ? `Top of brief opens with background throat-clearing ("${firstSentence.slice(0, 70)}") instead of the main point.`
        : `Top of brief starts with a ${firstSentenceWords}-word sentence (cap: <= ${limits.maxSentenceWords} words) instead of a crisp takeaway.`,
      fix: 'Lead the very top card with a short, plain-English takeaway (<= 18 words) — no robotic "BLUF:" label needed.',
    });
  }

  // 2. Dense visible <p> check (> 40 words OR > 2 sentences outside collapsed <details>)
  const pRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
  const allSentences = [];
  let m;
  while ((m = pRe.exec(visibleHtml)) !== null) {
    const text = stripHtmlToText(m[1]);
    const toks = countTokens(text);
    if (!toks.length || isSyntheticWordStream(toks)) continue;
    const sents = splitSentences(text);
    allSentences.push(...sents);

    if (toks.length > limits.maxVisibleParagraphWords || sents.length > limits.maxVisibleParagraphSentences) {
      denseParagraphs.push({
        words: toks.length,
        sentences: sents.length,
        sample: text.slice(0, 100),
      });
      failures.push({
        code: 'dense_visible_paragraph',
        words: toks.length,
        sentences: sents.length,
        sample: text.slice(0, 100),
        reason: `Visible <p> has ${toks.length} words / ${sents.length} sentences (limits: <= ${limits.maxVisibleParagraphWords}w and <= ${limits.maxVisibleParagraphSentences} sentences).`,
        fix: 'Break into short 1-line bullets or move deep background inside a collapsed <details> block.',
      });
    }
  }

  // Also collect <li> and prose <td> sentences for cognitive-load & anti-terse scoring
  const liTdRe = /<(li|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  while ((m = liTdRe.exec(visibleHtml)) !== null) {
    const rawInner = m[2];
    if (m[1].toLowerCase() === 'td' && /<code\b/i.test(rawInner)) continue;
    const text = stripHtmlToText(rawInner);
    if (m[1].toLowerCase() === 'td') {
      if (!text || /^=|^["'“‘]/.test(text) || countTokens(text).length < 4) continue;
    }
    const sents = splitSentences(text);
    allSentences.push(...sents);
  }

  // 3. Sentence-level cognitive-load analysis across all visible prose
  const sentenceStats = analyzeTextCognitiveLoad(allSentences, limits);
  for (const f of sentenceStats.failures) {
    failures.push(f);
  }

  // 4. Card-level scannability check (catches stacked-prose UI cards that sneak past sentence caps)
  for (const c of checkCardScannability(visibleHtml, { filePath, isBrief: true })) {
    failures.push(c);
  }

  // 5. Brief structural coherence & layout guard (Russell, 2026-12-31):
  //    blocks red safety-banner clutter, vertical tab stacks, and background history ahead of call steps.
  if (/(?:class\s*=\s*["'][^"']*safety-banner[^"']*["']|PRIVATE HOST SHEET\s*[—-]\s*DO NOT SCREEN-SHARE)/i.test(rawBody)) {
    failures.push({
      code: 'brief_banner_clutter',
      reason: 'Brief contains a top "PRIVATE HOST SHEET" safety banner box — remove that banner so the call flow starts immediately.',
      fix: 'Delete the safety-banner block from the top of <body>.',
    });
  }
  const hasTabsNav = /role\s*=\s*["']tablist["']/i.test(rawBody);
  if (hasTabsNav && /flex-direction\s*:\s*column/i.test(String(html || '').match(/\.tabs-bar\s*\{[^}]*\}/i)?.[0] || '')) {
    failures.push({
      code: 'brief_vertical_tabs',
      reason: 'Call brief tabs stack vertically instead of sitting on one horizontal pill row.',
      fix: 'Use display:flex; flex-wrap:nowrap; and pill border-radius on .tabs-bar / .tab-btn.',
    });
  }
  const firstPanel = rawBody.match(/<section\b[^>]*id\s*=\s*["']panel-flow["'][^>]*>([\s\S]*?)<\/section>/i)?.[1] || '';
  if (firstPanel) {
    const emailHistIdx = firstPanel.search(/Email Correspondence History/i);
    const stepOneIdx = firstPanel.search(/\b(?:Step 1|Box 1|Your Goals for This Call)\b/i);
    if (emailHistIdx !== -1 && stepOneIdx !== -1 && emailHistIdx < stepOneIdx) {
      failures.push({
        code: 'brief_incoherent_order',
        reason: 'Email Correspondence History appears ahead of call goals/Step 1 on Tab 1 — tuck background history below the call flow.',
        fix: 'Order Tab 1 chronologically: Goals -> Step 1..N -> Close -> Email History at the bottom.',
      });
    }
  }

  return {
    ok: failures.length === 0,
    filePath,
    blufOk,
    blufLabelCount,
    sentenceCount: sentenceStats.sentenceCount,
    avgWords: sentenceStats.avgWords,
    p90Words: sentenceStats.p90Words,
    denseParagraphCount: denseParagraphs.length,
    complexSentenceCount: sentenceStats.complexSentences.length,
    failures,
  };
}

const FINITE_VERB_RE =
  /\b(?:is|are|was|were|be|been|has|have|had|do|does|did|can|could|will|would|may|might|must|pays?|paid|helps?|gives?|gave|runs?|ran|keeps?|kept|builds?|built|protects?|carves?|lets?|let|shows?|turns?|matches?|connects?|delivers?|checks?|uses?|works?|takes?|took|starts?|covers?|earns?|needs?|gets?|got|makes?|made|sells?|sold|buys?|bought|licenses?|estimates?|requests?|submits?|finds?|found|compares?|scopes?|clears?|cleared|avoids?|replaces?|verifies?|automates?|cuts?|cut|saves?|brings?|brought|sends?|sent|holds?|held|leaves?|left|moves?|fixes?|stops?|flags?|prevents?|ensures?|handles?|tracks?|proves?|confirms?|reduces?|eliminates?|means?|stays?|remains?|comes?|came|goes?|went|tells?|told|says?|said|explains?|includes?|contains?|requires?|supports?|provides?|drives?|creates?|produces?|flows?|feeds?|pulls?|pushes?|lands?|scales?|grows?|drops?|rises?|falls?|shifts?|changes?|breaks?|stalls?|allows?|enables?|wins?|won|loses?|lost|charges?|bills?|collects?|reports?|logs?|alerts?|triggers?|blocks?|writes?|reads?|opens?|closes?|signs?|signed|ships?|packs?|strips?|routes?|filters?|ranks?|scores?|excludes?|solves?|raises?|lowers?|offers?|accepts?|qualifies?|applies?|depends?|follows?|wants?|knows?|sees?|reviews?|reviewed|approved|agreed|sued|filed|launched|owns?|ties?|tied|shares?|books?|maps?|transfers?|completes?|promises?|promised|sets?|set|sources?|inspects?|specify|specifies|audits?|measures?|adds?|calls?|called|posts?|posted|spends?|spent|faces?|faced|beats?|beat|advises?|advised|improves?|improved|regulates?|regulated|hallucinates?|hallucinated|piles?|piled|expects?|expected|hurts?|hurt|matters?|mattered|tops?|topped|averages?|averaged)\b/i;

const IMPERATIVE_PREFIX_RE = /^(?:Start|Run|Keep|Never|Let|Subtract|Count|Expect|Focus|Use|Book|Pick|Select|Check|Audit|Verify|Match|Review|Build|Compare|Estimate|Request|Share|Assign|Note|Map|Confirm)\b/;

// CODE_HEADER_COHERENCE_OK
/**
 * Detect choppy staccato bursts (3+ consecutive <=7-word sentences in a single block)
 * and verbless "Label: noun list" telegraph fragments.
 */
export function checkChoppyProse(text) {
  const cleaned = String(text || '').replace(/\*{1,2}|__/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const issues = [];

  // 1. Verbless "Label: noun pile" fragment (e.g. "Who it is for: Bankruptcy trustees, lawyers, CROs.")
  const labelMatch = cleaned.match(/^([^.!?]{2,45}):\s+(.+)$/);
  if (labelMatch) {
    const label = labelMatch[1].trim();
    const body = labelMatch[2].trim();
    const bodyWords = countTokens(body).length;
    if (bodyWords >= 4 && !IMPERATIVE_PREFIX_RE.test(label) && !FINITE_VERB_RE.test(body)) {
      issues.push({
        code: 'verbless_label_fragment',
        words: bodyWords,
        reason: `Label bullet "${label}:" is a verbless noun fragment (${bodyWords} words). Write a smooth, complete sentence instead.`,
        sample: cleaned.slice(0, 100),
      });
    }
  }

  // 2. Staccato burst: 3+ consecutive sentences all <= 7 words in one paragraph
  const sents = splitSentences(cleaned);
  let shortRun = 0;
  for (const s of sents) {
    const w = countTokens(s).length;
    if (w > 0 && w <= 7) {
      shortRun += 1;
      if (shortRun === 3) {
        issues.push({
          code: 'choppy_staccato_prose',
          words: w,
          reason: 'Three or more consecutive ultra-short sentences (<= 7 words each) read choppy. Combine related ideas for natural rhythm.',
          sample: sents.slice(0, 3).join(' ').slice(0, 110),
        });
        break;
      }
    } else {
      shortRun = 0;
    }
  }
  return issues;
}

export { checkReadabilityAdhd, checkGeneralCopyCogLoad } from './readability-adhd.mjs';
