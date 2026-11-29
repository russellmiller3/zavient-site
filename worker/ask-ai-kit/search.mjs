export const INDEX_PATH = '/_ask-ai-index.json';
export const INDEX_VERSION = 2;

const STOP = new Set((
  'a an and are as at be been but by can could did do does for from had has have how i if in is it its me my of on or our ' +
  'please should so than that the their them then there these they this those to us was we were what when where which who why will with would you your ' +
  'about also actually tell explain answer mean really just want know'
).split(' '));

const CONCEPTS = [
  [/^(?:qualif\w*|eligib\w*|prequalif\w*)$/, 'qualification'],
  [/^(?:retain\w*|retention)$/, 'retention'],
  [/^(?:delet\w*|eras\w*)$/, 'deletion'],
  [/^(?:approve\w*|approv\w*|authoriz\w*|authoris\w*)$/, 'approval'],
  [/^(?:licen[cs]\w*)$/, 'license'],
  [/^(?:forecast\w*|predict\w*)$/, 'forecast'],
];

export function terms(text) {
  return (String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter((word) => word.length > 1 && !STOP.has(word))
    .map((word) => {
      const concept = CONCEPTS.find(([pattern]) => pattern.test(word));
      if (concept) return concept[1];
      return word.length > 4
        ? word.replace(/ies$/, 'y').replace(/^(.{4,})(?:ing|ed)$/, '$1').replace(/(?<!s)s$/, '').replace(/e$/, '')
        : word;
    });
}

function safePath(value) {
  return typeof value === 'string' && /^\/(?![\\/])[^\r\n\\]*$/.test(value);
}

const indexes = new Map();
export async function loadIndex(assets, requestOrigin, corpusOrigin = requestOrigin) {
  if (!assets?.fetch) return null;
  const cacheKey = requestOrigin + ' ' + corpusOrigin;
  if (indexes.has(cacheKey)) return indexes.get(cacheKey);
  try {
    const response = await assets.fetch(new Request(new URL(INDEX_PATH, requestOrigin)));
    if (!response.ok) return null;
    const index = await response.json();
    if (index.version !== INDEX_VERSION || index.origin !== corpusOrigin ||
        !index.pages?.length || !index.chunks?.length) return null;
    indexes.set(cacheKey, index);
    return index;
  } catch {
    return null;
  }
}

function rank(index, { question, selection, normalizedPage, prior }) {
  const scores = new Map();
  const query = new Map();
  const add = (input, weight) => {
    for (const word of new Set(terms(input))) query.set(word, Math.max(weight, query.get(word) || 0));
  };
  const clauses = question.split(/(?<=[.?!])\s+/);
  const direct = clauses.filter((clause) => clause.trimEnd().endsWith('?'));
  add(question, direct.length ? 0.3 : 1);
  if (direct.length) add(direct.join(' '), 1);
  add(selection, 0.52);
  // Resolve short, elliptical follow-ups with the prior visitor question. Earlier model guesses do not retrieve evidence.
  if (prior) add(prior.content, terms(question).length <= 5 ? 0.5 : 0.18);

  const n = index.chunks.length;
  for (const [word, weight] of query) {
    const matches = Object.hasOwn(index.postings, word) ? index.postings[word] : [];
    const df = matches.length / 2;
    if (!df) continue;
    const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
    for (let i = 0; i < matches.length; i += 2) {
      const id = matches[i];
      const tf = matches[i + 1];
      const lengthRatio = index.chunks[id][3] / index.meanLength;
      const score = weight * idf * (tf * 2.2) / (tf + 1.2 * (0.35 + 0.65 * lengthRatio));
      scores.set(id, (scores.get(id) || 0) + score);
    }
  }
  const pageWeights = new Map();
  const asksForRules = /\b(?:when (?:does|do|can|will|should)|require(?:ment|s)?|qualif\w*|eligib\w*|how (?:does|is)|calculat\w*)\b/i.test(question);
  return [...scores].map(([id, score]) => {
    const [pageId, heading] = index.chunks[id];
    const [path, title] = index.pages[pageId];
    if (!pageWeights.has(pageId)) {
      const nTopicMatches = [...new Set(terms(title + ' ' + path))].filter((word) => query.get(word) === 1).length;
      const topicWeight = 1 + 0.1 * Math.min(5, nTopicMatches);
      const pageWeight = path === normalizedPage ? (selection ? 1.7 : 1.06) : 1;
      pageWeights.set(pageId, topicWeight * pageWeight);
    }
    const referenceWeight = /^(sources|references|related guides)$/i.test(heading) ? 0.2 : 1;
    const methodWeight = asksForRules && /\b(?:how it works|method(?:ology)?|condition|requirement|eligib\w*|qualif\w*|calculat\w*)\b/i.test(heading) ? 1.65 : 1;
    const ruleTitle = asksForRules && /\b(?:eligib\w*|qualif\w*|requirements?)\b/i.test(title) &&
      (query.has('qualification') || query.has('requirement')) && heading.toLowerCase() === title.replace(/\s*\|.*$/, '').toLowerCase();
    return [id, score * pageWeights.get(pageId) * referenceWeight * methodWeight * (ruleTitle ? 1.8 : 1)];
  }).sort((a, b) => b[1] - a[1]);
}

// The site's own pages describe the business: its home page and its about page.
function ownerPages(index) {
  return index.pages
    .map(([path], pageId) => [path, pageId])
    .filter(([path]) => /^\/(?:index\.html)?$|^\/about(?:-us)?(?:\/|\.html)?$/i.test(path))
    .sort(([a], [b]) => a.length - b.length)
    .map(([, pageId]) => pageId);
}

// A visitor addressing the business ("do you buy...", "Is Zarlent...") is asking about the
// site owner. Search drops "you" as a filler word, so name the site's own pages explicitly.
function asksAboutOwner(index, question) {
  let brand = '';
  try {
    brand = terms(new URL(index.origin).hostname.replace(/^www\./, '').split('.')[0].replace(/-/g, ' '))[0] || '';
  } catch {}
  return /\byou\b/i.test(question) || (brand && terms(question).includes(brand));
}

export function search(index, { question, selection = '', page = '/', history = [] }) {
  const normalizedPage = page.replace(/\/index\.html$/, '/');
  const prior = history.filter((turn) => turn.role === 'user').at(-1);
  const options = { selection, normalizedPage, prior };
  const ranked = rank(index, { ...options, question });
  const questions = question.split(/(?<=[.?!])\s+/).filter((clause) => clause.trimEnd().endsWith('?'));
  // Reserve an evidence candidate per explicit question before filling from the overall ranking.
  const clauseRanks = questions.length > 1
    ? questions.slice(0, 3).map((clause) => rank(index, { ...options, question: clause }))
    : [];
  const boilerplate = new Set();
  if (clauseRanks.length) {
    const seen = new Map();
    for (const [pageId, heading, excerpt] of index.chunks) {
      const signature = heading + '\n' + excerpt;
      if (seen.has(signature) && seen.get(signature) !== pageId) boilerplate.add(signature);
      else seen.set(signature, pageId);
    }
  }
  // Each explicit question gets its own top two sections, taken in turns, so the
  // terms of one long clause cannot crowd another clause out of the evidence.
  const usable = ([id]) => {
    const [pageId, heading, excerpt] = index.chunks[id];
    return !boilerplate.has(heading + '\n' + excerpt) && safePath(index.pages[pageId][0]);
  };
  const clauseMatches = clauseRanks.map((matches) => matches.filter(usable).slice(0, 2));
  const firstMatches = clauseMatches.map((matches) => matches[0]).filter(Boolean);
  // A second section per clause fits only when there are at most two clauses; with three,
  // the reservations alone would fill the evidence list.
  const secondMatches = questions.length <= 2 ? clauseMatches.map((matches) => matches[1]).filter(Boolean) : [];

  const introductionOf = (pageId) => [index.chunks.findIndex(([owner]) => owner === pageId)];
  // Pair each clause's best section with the introduction to its page. A FAQ can
  // outrank the page summary even when it answers a narrower, adjacent question.
  const introductions = firstMatches.map(([id]) => introductionOf(index.chunks[id][0]));
  // The business's own pages follow the strongest topical matches, so a passing "you"
  // ("the number you ask for") never displaces a section that answers the question.
  const owner = asksAboutOwner(index, question) ? ownerPages(index).map(introductionOf) : [];

  const perPage = new Map();
  const sections = new Set();
  const results = [];
  let contextLength = 0;
  const candidates = [...firstMatches, ...introductions, ...secondMatches, ...ranked.slice(0, 3), ...owner, ...ranked.slice(3)];
  for (const [id] of candidates) {
    if (id < 0) continue;
    const [pageId, heading, excerpt] = index.chunks[id];
    const [path, title] = index.pages[pageId];
    const used = perPage.get(pageId) || 0;
    const section = pageId + ':' + heading;
    if (used >= 3 || sections.has(section) || !safePath(path)) continue;
    sections.add(section);
    const previous = index.chunks[id - 1];
    // A high-scoring row may be separated from its method or qualifying paragraph by a chunk boundary.
    const sectionContext = previous?.[0] === pageId && previous[1] === heading
      ? previous[2] + '\n' + excerpt
      : excerpt;
    if (contextLength + sectionContext.length > 11_000 && results.length >= 3) continue;
    results.push({ id: results.length + 1, path, title, heading, excerpt: sectionContext });
    contextLength += sectionContext.length;
    perPage.set(pageId, used + 1);
    if (results.length >= 8) break;
  }
  // With no usable query terms, a question about a named page can still use that page's opening text.
  if (!results.length && normalizedPage !== '/' && safePath(normalizedPage)) {
    const pageId = index.pages.findIndex(([path]) => path === normalizedPage);
    const first = index.chunks.find(([owner]) => owner === pageId);
    if (first) results.push({ id: 1, path: normalizedPage, title: index.pages[pageId][1], heading: first[1], excerpt: first[2] });
  }
  return results;
}
