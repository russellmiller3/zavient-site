// Human rules (SEO-ARCHITECTURE.md, Rule #1 and H1 to H7, 3 Dec 2026). The built site must pass every rule, so
// `npm run build` fails on a page that a searcher would find thin, robotic or unclear. Each rule is also broken on
// purpose in a small throwaway site, and the test checks that its check fires.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { contentProblems, RULES, MIN_BODY_WORDS } from '../src/lib/content-quality.mjs';
import { SKILL_DIR, VENDOR_DIR, FILES } from '../scripts/sync-voice-checker.mjs';

const root = new URL('..', import.meta.url).pathname;
const killList = JSON.parse(readFileSync(join(root, 'src/lib/vendor/longform/kill-list.json'), 'utf8'));
const { allow } = JSON.parse(readFileSync(join(root, 'src/lib/vendor/longform/voice-profile.json'), 'utf8'));

test('the built site passes every human rule', () => {
  const out = contentProblems(join(root, 'dist'), 'https://zavient.com', { killList, allow });
  for (const [k, list] of Object.entries(out)) assert.deepEqual(list, [], `rule ${k} (${RULES[k]}) fails:\n${list.slice(0, 20).join('\n')}`);
});

test("the copy of Russell's voice checker matches the longform-article skill", { skip: !existsSync(SKILL_DIR) && 'skill not on this machine (Cloudflare build)' }, () => {
  for (const [from, to] of Object.entries(FILES)) {
    assert.equal(readFileSync(join(VENDOR_DIR, to), 'utf8'), readFileSync(join(SKILL_DIR, from), 'utf8'), `${to} differs from the skill: run node scripts/sync-voice-checker.mjs`);
  }
});

// A healthy page: a question, a first-screen answer, 500+ plain words, a good description, a named author and date.
const filler = Array.from({ length: 70 }, (_, i) => `We timed ${i + 20} real invoices by hand last week, and the team kept every decision.`).join(' ');
const page = (o = {}) => {
  const p = {
    title: 'Invoices and AI | Zavient',
    task: 'Can AI pay our invoices?', author: 'Russell Miller', date: '2026-12-03',
    desc: 'How a 200-person firm can let AI read and code invoices while people approve each payment, with costs, rules and a test plan.',
    answer: '<div class="bluf"><ul><li>Yes, for reading and coding. People still approve the payment.</li></ul></div>',
    byline: '<p class="byline">By Russell Miller, Zavient &middot; updated 3 December 2026</p>', before: '', body: `<p>${filler}</p>`, links: '<a href="/a.html">the invoice guide</a>', img: '<img src="/x.png" alt="An invoice with its fields marked">', ...o,
  };
  return `<!doctype html><html><head><title>${p.title}</title><meta name="description" content="${p.desc}">` +
    (p.author ? `<meta name="author" content="${p.author}">` : '') + (p.date ? `<meta property="article:modified_time" content="${p.date}">` : '') +
    (p.task ? `<meta name="search-task" content="${p.task}">` : '') +
    `</head><body><nav>Menu</nav><header><h1>${p.task || 'Invoices'}</h1>${p.before}${p.answer}${p.byline}</header><main>${p.body}${p.links}${p.img}</main><footer>f</footer></body></html>`;
};

const failing = (pages) => {
  const dir = mkdtempSync(join(tmpdir(), 'content-rules-'));
  try {
    for (const [rel, html] of Object.entries(pages)) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), html); }
    return Object.entries(contentProblems(dir, 'https://zavient.com', { killList, allow })).filter(([, l]) => l.length).map(([k]) => k);
  } finally { rmSync(dir, { recursive: true }); }
};

test('the healthy throwaway page passes, so every failure below comes from the one fault added', () => {
  assert.deepEqual(failing({ 'a.html': page() }), []);
});

const faults = [
  ['H1', 'no search-task question', { task: '' }],
  ['H1', 'a search task that is not a question', { task: 'Invoices and AI' }],
  ['H1', 'no first-screen answer block', { answer: '' }],
  ['H1', 'an answer pushed below the first screen', { before: `<p>${'Long preamble before the point arrives. '.repeat(60)}</p>` }],
  ['H2', 'an AI tell in our own words', { body: `<p>${filler} This cutting-edge workflow will delve into your invoices.</p>` }],
  ['H3', `a page under ${MIN_BODY_WORDS} words`, { body: '<p>Short page.</p>' }],
  ['H4', 'a title over 60 characters', { title: 'x'.repeat(61) }],
  ['H4', 'a description under 120 characters', { desc: 'AI for invoices.' }],
  ['H4', 'a description over 160 characters', { desc: 'x'.repeat(161) }],
  ['H5', 'a "click here" link', { links: '<a href="/a.html">click here</a>' }],
  ['H5', 'an empty link', { links: '<a href="/a.html"></a>' }],
  ['H6', 'an image with no alt text', { img: '<img src="/x.png">' }],
  ['H6', 'an image with empty alt that is not marked decorative', { img: '<img src="/x.png" alt="">' }],
  ['H7', 'no named author', { author: '' }],
  ['H7', 'the company as author', { author: 'Zavient' }],
  ['H7', 'no updated date', { date: '' }],
  ['H7', 'no visible byline', { byline: '' }],
  ['H7', 'a byline that names the company only', { byline: '<p class="byline">By Zavient</p>' }],
];
for (const [rule, what, o] of faults) {
  test(`rule ${rule} (${RULES[rule]}) fails on ${what}`, () => assert.deepEqual(failing({ 'a.html': page(o) }), [rule]));
}

test('rule H2 ignores other people\'s words: cited titles, quotations and a named allowance', () => {
  const cited = `<p>${filler}</p><p><a href="https://www.gartner.com/x">Gartner, Data quality: why it matters</a> and the survey said "this is a game-changer for every team we surveyed".</p>`;
  assert.deepEqual(failing({ 'a.html': page({ body: cited }) }), []);
  assert.deepEqual(failing({ 'a.html': page({ body: `<p>${filler} The task is to summarize documents.</p>` }) }), [], '"to summarize" mid-sentence names a task');
});

test('rule H3 exempts the privacy notice by name, and nothing else', () => {
  assert.deepEqual(failing({ 'privacy.html': page({ body: '<p>Short legal notice.</p>' }) }), []);
  assert.deepEqual(failing({ 'other.html': page({ body: '<p>Short legal notice.</p>' }) }), ['H3']);
});

test('noindex pages are skipped: they are not in search results', () => {
  const hidden = page({ task: '', body: '<p>Draft.</p>' }).replace('<head>', '<head><meta name="robots" content="noindex, follow">');
  assert.deepEqual(failing({ 'draft.html': hidden }), []);
});
