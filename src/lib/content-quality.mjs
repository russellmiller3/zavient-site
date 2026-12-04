// Human rules for every indexable page (SEO-ARCHITECTURE.md, "Rule #1" and rules H1 to H8, 3 Dec 2026).
// Russell's rule #1: "every page should help humans do what they are searching for, and content should sound human."
// contentProblems(distDir, site) returns { rule id: [problem, ...] }; tests/content-quality.test.mjs runs it on dist/
// so a page that breaks a rule fails `npm run build` and never deploys. The phone-width rule (H8) needs a browser and
// lives in tests/phone-width.test.mjs.
//
// Thresholds are named constants so the Zarlent site can copy this file and change only these lines.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { checkArticle } from './vendor/longform/check-article.mjs';

export const MIN_BODY_WORDS = 500; // H3: below this a page reads as thin to people and to Google
export const THIN_PAGE_EXEMPT = { 'privacy.html': 'a legal notice; padding it would not help the reader' };
export const TITLE_MAX_CHARS = 60; // H4: longer gets truncated in Google search results
export const DESCRIPTION_MIN_CHARS = 120; // H4: shorter wastes the search-result snippet
export const DESCRIPTION_MAX_CHARS = 160; // H4: longer gets cut off in the search result
export const FIRST_SCREEN_WORDS = 250; // H1: the "Bottom line" answer must start within this many body words
export const BANNED_LINK_TEXT = ['click here', 'here', 'read more', 'learn more', 'more', 'this link', 'link', 'this page', 'go', 'this'];
export const AUTHOR_NAME = 'Russell Miller'; // H7: a named person, not the company
export const MAX_VOICE_ERRORS = 0; // H2: Russell's longform-article kill list, errors only (warnings are style hints)
// H2: words the kill list bans that are the correct term on one page. Each entry names the page and why.
export const VOICE_ALLOWED = {
  'ai-work/ai-post-merger-integration.html': { synergies: 'the M&A term for the cost and revenue gains a deal is priced on', synergy: 'same term, singular' },
  'ai-work.html': { synergies: 'names the M&A post-merger guide, where it is the term of art' },
  'ai-work/ai-invoice-processing.html': { 'best-in-class': "APQC's name for its top benchmark tier, used as the label of that data" },
};

const htmlFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : []);
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((v) => v !== undefined);
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;|&middot;|&mdash;|&ndash;|&rarr;|&darr;/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
const metas = (html) => [...html.matchAll(/<meta\b[^>]*>/gi)].map(([t]) => t);
const meta = (html, key, val) => metas(html).find((t) => new RegExp(`^${val}$`, 'i').test(attr(t, key) || ''));
const words = (text) => text.split(/\s+/).filter((w) => /[a-z0-9]/i.test(w)).length;

// The page body a reader reads: no site menu, footer, scripts, styles or drawings.
export function bodyHtml(html) {
  return (html.match(/<body[^>]*>([\s\S]*)<\/body>/i) || [, ''])[1]
    .replace(/<(script|style|template|svg|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<nav\b(?![^>]*on-page)[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ');
}
export const bodyWords = (html) => words(decode(bodyHtml(html).replace(/<[^>]+>/g, ' ')));

// Zavient's own words as markdown for the voice checker. Other people's words are left out: the titles of cited
// works (external link text), quotations, <cite> and footnote markers.
export function ownWordsMarkdown(html) {
  let b = bodyHtml(html)
    .replace(/<sup\b[\s\S]*?<\/sup>/gi, '')
    .replace(/<(blockquote|cite|q)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*href\s*=\s*["']https?:\/\/(?!(?:www\.)?zavient\.com)[^>]*>[\s\S]*?<\/a>/gi, ' ');
  b = b.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(+n)} ${t.replace(/<[^>]+>/g, '').trim()}\n\n`)
    .replace(/<\/(p|li|td|th|div|section|dd|dt|figcaption|summary|header)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
  return decode(b)
    .replace(/[“"][^“”"\n]{12,}[”"]/g, ' ') // quotations of others
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n');
}

export const RULES = {
  H1: 'Each page names the question its reader searched for, and its first screen answers it',
  H2: "Each page sounds human: no AI tells from Russell's longform-article kill list in Zavient's own words",
  H3: `Each page has at least ${MIN_BODY_WORDS} words of body text`,
  H4: `Each title is at most ${TITLE_MAX_CHARS} characters and each description is ${DESCRIPTION_MIN_CHARS} to ${DESCRIPTION_MAX_CHARS} characters`,
  H5: 'Link text says where the link goes (no "click here", no empty links)',
  H6: 'Every image has alt text, or is marked decorative',
  H7: `Each page names its author (${AUTHOR_NAME}) and the date it was updated`,
};

export function contentProblems(distDir, site = 'https://zavient.com', { killList, allow = [] } = {}) {
  const out = Object.fromEntries(Object.keys(RULES).map((k) => [k, []]));
  for (const f of htmlFiles(distDir)) {
    const rel = relative(distDir, f).split(sep).join('/');
    if (rel === '404.html') continue;
    const html = readFileSync(f, 'utf8');
    if (metas(html).some((t) => /^robots$/i.test(attr(t, 'name') || '') && /noindex/i.test(attr(t, 'content') || ''))) continue;
    const body = bodyHtml(html);

    const task = attr(meta(html, 'name', 'search-task') || '', 'content');
    if (!task || !decode(task).trim().endsWith('?')) out.H1.push(`${rel}: no search-task meta written as a question`);
    const answerAt = body.search(/class\s*=\s*["'][^"']*\b(?:bluf|dek)\b/i);
    if (answerAt < 0) out.H1.push(`${rel}: no "Bottom line" (bluf) or summary (dek) answer block`);
    else if (words(decode(body.slice(0, answerAt).replace(/<[^>]+>/g, ' '))) > FIRST_SCREEN_WORDS) out.H1.push(`${rel}: the answer block starts after ${FIRST_SCREEN_WORDS} words, below the first screen`);

    if (killList) {
      const allowed = VOICE_ALLOWED[rel] || {};
      const errors = checkArticle(ownWordsMarkdown(html), { killList, allow }).errors
        .filter((e) => !Object.hasOwn(allowed, String(e.match).toLowerCase()));
      if (errors.length > MAX_VOICE_ERRORS) out.H2.push(...errors.map((e) => `${rel}: AI tell "${e.match}" (${e.label}). ${e.fix}`));
    }

    const n = bodyWords(html);
    if (n < MIN_BODY_WORDS && !THIN_PAGE_EXEMPT[rel]) out.H3.push(`${rel}: ${n} body words`);

    const title = decode((html.match(/<title>([^<]*)<\/title>/i) || [, ''])[1]).trim();
    if (title.length > TITLE_MAX_CHARS) out.H4.push(`${rel}: title is ${title.length} characters (max ${TITLE_MAX_CHARS})`);
    const desc = decode(attr(meta(html, 'name', 'description') || '', 'content') || '');
    if (desc.length < DESCRIPTION_MIN_CHARS || desc.length > DESCRIPTION_MAX_CHARS) out.H4.push(`${rel}: description is ${desc.length} characters`);

    for (const [, open, inner] of body.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/gi)) {
      const text = decode(inner.replace(/<img\b[^>]*>/gi, (t) => ` ${attr(t, 'alt') || ''} `).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      const label = text || attr(open, 'aria-label') || attr(open, 'title') || '';
      if (!label) out.H5.push(`${rel}: a link to ${attr(open, 'href')} has no text`);
      else if (BANNED_LINK_TEXT.includes(label.toLowerCase().replace(/[.:!→>\s]+$/, ''))) out.H5.push(`${rel}: link text "${label}" (to ${attr(open, 'href')}) does not say where it goes`);
    }

    for (const [t] of body.matchAll(/<img\b[^>]*>/gi)) {
      const alt = attr(t, 'alt');
      const decorative = /aria-hidden\s*=\s*["']true|role\s*=\s*["'](?:presentation|none)/i.test(t);
      if (alt === undefined || (!alt.trim() && !decorative)) out.H6.push(`${rel}: image ${attr(t, 'src')} has no alt text`);
    }

    const author = attr(meta(html, 'name', 'author') || '', 'content');
    if (author !== AUTHOR_NAME) out.H7.push(`${rel}: author is ${author ? `"${author}"` : 'missing'}`);
    const date = attr(meta(html, 'property', 'article:modified_time') || '', 'content');
    if (!/^\d{4}-\d{2}-\d{2}/.test(date || '')) out.H7.push(`${rel}: no updated date`);
    const by = html.search(/class="(?:[^"]*\s)?byline[\s"]/);
    if (by < 0) out.H7.push(`${rel}: no visible byline (class="byline")`);
    else if (!html.slice(by, by + 300).includes(AUTHOR_NAME)) out.H7.push(`${rel}: byline does not name ${AUTHOR_NAME}`);
  }
  return out;
}
