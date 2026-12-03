// Checks a long-form draft for AI tells, even rhythm and hard reading before Russell sees it.
// Usage: node check-article.mjs <draft.md> [--json]
//        node check-article.mjs --write-kill-list-doc
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const KILL_LIST_PATH = join(SKILL_DIR, 'kill-list.json');
const VOICE_PROFILE_PATH = join(SKILL_DIR, 'references', 'voice-profile.json');
const KILL_LIST_DOC_PATH = join(SKILL_DIR, 'references', 'ai-tells-kill-list.md');

const NOTES_HEADING = /^#{1,6}\s+notes for russell\b/i;
const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'if', 'in', 'into', 'is', 'it', 'nor', 'of', 'on', 'or', 'per', 'so', 'the', 'to', 'up', 'via', 'vs', 'with', 'yet']);

// Style warnings set from references/checker-calibration.md (Russell's writing vs AI-drafted documents,
// October 21, 2026). Re-run scripts/calibrate-checker.mjs before changing them.
export const THRESHOLDS = {
  minSentencesForRhythm: 10,
  evenRhythmCv: 0.45, // just under the 10th percentile of Russell's messages (0.46); AI documents' 10th is 0.39
  maxReadingGrade: 9, // AI documents' median is 9.8; Russell's messages 8.4, his emails 4.5
  longSentenceWords: 30,
  minParagraphsForSameness: 6,
  sameParagraphCv: 0.25,
  // Instruction-tuned models write noun-heavy prose (Reinhart et al. 2025; Herbold et al. 2023).
  maxNominalizationsPer100: 3, // Russell's 90th percentile is 2.5; AI documents' median is 3.8
  minContractionsPer100: 1.5, // Russell's emails 3.6; AI documents 0.7
  minWordsForContractions: 300,
};

const NOMINALIZATION = /\b[A-Za-z]{3,}(?:tions?|ments?|ances?|ences?|ities|ity|ness|izations?|isations?)\b/g;
const CONTRACTION = /\b[A-Za-z]+(?:n['’]t|['’](?:re|s|ll|ve|d|m))\b/g;
const per100 = (count, words) => (words ? (count * 100) / words : 0);

const blank = text => ' '.repeat(text.length);

// Returns the draft as one string per original line: `scan` keeps heading text for the kill list,
// `prose` drops headings for rhythm and reading-level math. Code, URLs and the notes section are removed.
function prepare(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const scan = [];
  const prose = [];
  const headings = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (NOTES_HEADING.test(line)) break;
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; scan.push(''); prose.push(''); continue; }
    if (inFence) { scan.push(''); prose.push(''); continue; }
    line = line
      .replace(/`[^`]*`/g, blank)
      .replace(/\[([^\]]*)\]\(([^)]*)\)/g, (_, text, url) => text + blank(url) + '    ')
      .replace(/https?:\/\/\S+/g, blank);
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      headings.push({ level: heading[1].length, text: heading[2].trim(), line: i + 1 });
      scan.push(heading[2]);
      prose.push('');
      continue;
    }
    scan.push(line);
    prose.push(line);
  }
  return { scan: scan.join('\n'), prose: prose.join('\n'), headings };
}

const stripMarkup = text => text.replace(/^\s*>\s?/, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/[*_]{1,3}/g, '');

function paragraphsOf(prose) {
  const paragraphs = [];
  for (const block of prose.split(/\n\s*\n/)) {
    const lines = block.split('\n').filter(l => l.trim() && !/^\s*(?:---+|\*\*\*+)\s*$/.test(l));
    if (!lines.length) continue;
    const isList = lines.every(l => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l));
    if (isList) lines.forEach(l => paragraphs.push({ text: stripMarkup(l).trim(), list: true }));
    else paragraphs.push({ text: lines.map(stripMarkup).join(' ').trim(), list: false });
  }
  return paragraphs.filter(p => p.text);
}

const SENTENCE_BREAK = /(?<=[.!?…])["'”’)\]]*\s+(?=["“'‘(]?[A-Z0-9])/;
const wordsOf = text => text.match(/[A-Za-z0-9$][A-Za-z0-9'’%-]*/g) || [];

function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 1;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, m => m[0]).replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function stats(values) {
  if (!values.length) return { mean: 0, sd: 0, cv: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
  return { mean, sd, cv: mean ? sd / mean : 0 };
}

const round = (n, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (text[i] === '\n') line++;
  return line;
}

function isTitleCase(heading) {
  const words = heading.replace(/[^A-Za-z'’\s-]/g, ' ').split(/\s+/).filter(Boolean).slice(1);
  const major = words.filter(w => !SMALL_WORDS.has(w.toLowerCase()));
  return major.length >= 2 && major.every(w => /^[A-Z]/.test(w));
}

export function checkArticle(markdown, { killList = { rules: [] }, allow = [] } = {}) {
  const allowed = new Set(allow.map(a => a.toLowerCase()));
  const { scan, prose, headings } = prepare(markdown);
  const errors = [];
  const warnings = [];
  const notes = [];

  for (const rule of killList.rules) {
    if (rule.severity === 'manual' || !rule.pattern) continue; // listed for the writer, judged by reading
    const pattern = new RegExp(rule.pattern, rule.flags ?? 'gi');
    for (const match of scan.matchAll(pattern)) {
      const hit = { rule: rule.id, label: rule.label, category: rule.category, match: match[0].trim(), line: lineAt(scan, match.index), fix: rule.fix };
      if (allowed.has(rule.id.toLowerCase())) notes.push({ ...hit, detail: "on Russell's own allowlist" });
      else if (rule.severity === 'warning') warnings.push(hit);
      else errors.push(hit);
    }
  }

  const paragraphs = paragraphsOf(prose);
  const sentences = paragraphs.flatMap(p => p.text.split(SENTENCE_BREAK)).map(s => s.trim()).filter(s => wordsOf(s).length);
  const lengths = sentences.map(s => wordsOf(s).length);
  const words = sentences.flatMap(wordsOf);
  const sentenceStats = stats(lengths);
  const syllableCount = words.reduce((n, w) => n + (/^\d/.test(w) ? 1 : syllables(w)), 0);
  const readingGrade = words.length ? 0.39 * (words.length / sentences.length) + 11.8 * (syllableCount / words.length) - 15.59 : 0;
  const longSentences = sentences.filter(s => wordsOf(s).length > THRESHOLDS.longSentenceWords);
  const proseParagraphs = paragraphs.filter(p => !p.list);
  const paragraphStats = stats(proseParagraphs.map(p => wordsOf(p.text).length));
  const emDashes = (prose.match(/—|\s--\s/g) || []).length;
  const proseText = sentences.join(' ');
  const nominalizationsPer100 = per100((proseText.match(NOMINALIZATION) || []).length, words.length);
  const contractionsPer100 = per100((proseText.match(CONTRACTION) || []).length, words.length);
  if (nominalizationsPer100 > THRESHOLDS.maxNominalizationsPer100) {
    warnings.push({ rule: 'noun-heavy', detail: `${round(nominalizationsPer100, 1)} -tion/-ment/-ity words per 100 (aim for ${THRESHOLDS.maxNominalizationsPer100} or fewer)`, fix: 'Turn nouns back into verbs: "we decided," not "the decision was made."' });
  }
  if (words.length >= THRESHOLDS.minWordsForContractions && contractionsPer100 < THRESHOLDS.minContractionsPer100) {
    warnings.push({ rule: 'stiff', detail: `${round(contractionsPer100, 1)} contractions per 100 words (Russell's emails run about 3.6)`, fix: "Use contractions: it's, don't, we'll." });
  }

  if (sentences.length >= THRESHOLDS.minSentencesForRhythm && sentenceStats.cv < THRESHOLDS.evenRhythmCv) {
    warnings.push({ rule: 'even-rhythm', detail: `sentence lengths vary too little (variation ${round(sentenceStats.cv)}, aim for ${THRESHOLDS.evenRhythmCv} or more)`, fix: 'Mix short punches with longer sentences.' });
  }
  if (readingGrade > THRESHOLDS.maxReadingGrade) {
    warnings.push({ rule: 'reading-level', detail: `reading grade ${round(readingGrade, 1)} (aim for ${THRESHOLDS.maxReadingGrade} or lower)`, fix: 'Use shorter words and sentences.' });
  }
  if (longSentences.length) {
    warnings.push({ rule: 'long-sentences', detail: `${longSentences.length} sentence(s) over ${THRESHOLDS.longSentenceWords} words: "${longSentences[0].slice(0, 80)}..."`, fix: 'Split them.' });
  }
  if (proseParagraphs.length >= THRESHOLDS.minParagraphsForSameness && paragraphStats.cv < THRESHOLDS.sameParagraphCv) {
    warnings.push({ rule: 'same-paragraphs', detail: `paragraphs are all about ${Math.round(paragraphStats.mean)} words`, fix: 'Vary paragraph length.' });
  }
  if (emDashes) {
    const hit = { rule: 'em-dash', detail: `${emDashes} em dash(es)`, fix: 'Use a period, comma, colon or parentheses.' };
    (allowed.has('em-dash') ? notes : warnings).push(hit);
  }
  for (const heading of headings.filter(h => h.level >= 2 && isTitleCase(h.text))) {
    warnings.push({ rule: 'title-case-heading', detail: heading.text, line: heading.line, fix: 'Use sentence case.' });
  }

  return {
    errors,
    warnings,
    notes,
    metrics: {
      words: words.length,
      sentences: sentences.length,
      meanSentenceLength: round(sentenceStats.mean, 1),
      sentenceLengthSd: round(sentenceStats.sd, 1),
      sentenceLengthCv: round(sentenceStats.cv),
      readingGrade: round(readingGrade, 1),
      longSentences: longSentences.length,
      paragraphs: proseParagraphs.length,
      emDashes,
      nominalizationsPer100: round(nominalizationsPer100, 1),
      contractionsPer100: round(contractionsPer100, 1),
    },
  };
}

export function exitCode(result) {
  return result.errors.length ? 1 : 0;
}

export function renderKillListDoc(killList) {
  const byCategory = new Map();
  for (const rule of killList.rules) {
    if (!byCategory.has(rule.category)) byCategory.set(rule.category, []);
    byCategory.get(rule.category).push(rule);
  }
  const cell = text => String(text ?? '').replace(/\|/g, '\\|');
  const sections = [...byCategory].map(([category, rules]) => [
    `## ${category}`,
    '',
    '| Tell | Level | Fix | Source |',
    '| --- | --- | --- | --- |',
    ...rules.map(r => `| ${cell(r.label)} | ${r.severity === 'warning' ? 'warning' : 'error'} | ${cell(r.fix)} | ${cell(r.source)} |`),
  ].join('\n'));
  return [
    '# AI tells kill list',
    '',
    'Generated from `kill-list.json` by `node scripts/check-article.mjs --write-kill-list-doc`. Do not edit by hand.',
    '',
    `${killList.rules.length} tells. Errors fail the checker. Warnings ask for a second look. Words on Russell's own allowlist (\`references/voice-profile.json\`) pass as notes.`,
    '',
    ...sections.flatMap(s => [s, '']),
  ].join('\n');
}

function loadJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
}

function report(file, result) {
  const lines = [`${exitCode(result) ? 'FAIL' : 'PASS'}: ${file}`];
  lines.push(`  ${result.errors.length} error(s), ${result.warnings.length} warning(s), ${result.notes.length} note(s)`);
  const m = result.metrics;
  lines.push(`  ${m.words} words, ${m.sentences} sentences, average ${m.meanSentenceLength} words (variation ${m.sentenceLengthCv}), reading grade ${m.readingGrade}`);
  for (const e of result.errors) lines.push(`  ERROR line ${e.line}: ${e.label} -> "${e.match}". ${e.fix}`);
  for (const w of result.warnings) lines.push(`  WARN${w.line ? ` line ${w.line}` : ''}: ${w.label ?? w.rule}${w.match ? ` -> "${w.match}"` : ''}${w.detail ? ` (${w.detail})` : ''}. ${w.fix ?? ''}`);
  for (const n of result.notes) lines.push(`  NOTE${n.line ? ` line ${n.line}` : ''}: ${n.label ?? n.rule}${n.match ? ` -> "${n.match}"` : ''} (${n.detail})`);
  return lines.join('\n');
}

function main() {
  const killList = loadJson(KILL_LIST_PATH, { rules: [] });
  if (process.argv.includes('--write-kill-list-doc')) {
    writeFileSync(KILL_LIST_DOC_PATH, renderKillListDoc(killList));
    console.log(`wrote ${KILL_LIST_DOC_PATH} (${killList.rules.length} tells)`);
    return;
  }
  const file = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!file) {
    console.error('usage: node check-article.mjs <draft.md> [--json] | --write-kill-list-doc');
    process.exit(2);
  }
  const allow = loadJson(VOICE_PROFILE_PATH, { allow: [] }).allow ?? [];
  const result = checkArticle(readFileSync(file, 'utf8'), { killList, allow });
  console.log(process.argv.includes('--json') ? JSON.stringify(result, null, 2) : report(file, result));
  process.exit(exitCode(result));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
