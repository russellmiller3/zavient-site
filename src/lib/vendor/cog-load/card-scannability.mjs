/**
 * card-scannability — Structural ADHD card-scannability gate for HTML pages, dashboards, and decks.
 *
 * Catches cards that sneak past sentence-only checks by stacking multiple short paragraphs or dense
 * div prose inside a narrow UI box without bold scan anchors.
 *
 * Rules enforced on every visible UI card (excluding collapsed <details> and full-width form/bio blocks):
 *   1. card_too_wordy: Card body text (excluding tag/heading) must stay <= 32 words (default).
 *   2. card_prose_wall: A card may not stack 2+ prose <p> paragraphs totaling > 24 words — use 1 short
 *      punchline or crisp bold-anchored <li> bullets instead.
 */

export const CARD_LIMITS = Object.freeze({
  maxCardBodyWords: 32,
  maxCardProseParagraphs: 1,
  maxCardProseWords: 24,
});

export const BRIEF_CARD_LIMITS = Object.freeze({
  maxCardBodyWords: 130,
  maxCardProseParagraphs: 2,
  maxCardProseWords: 40,
});

const CALL_BRIEF_PATH_RE = /(?:^|\/)Calls\/|[-_]brief\.html?$|host[-_]?sheet/i;
const MARKETING_TILE_CLASS_RE =
  /\b(?:build-card|hub-card|step-card|offer-card|feature-card|pillar-card|service-card|role-card|proof-tile|home-proof-tile)\b/i;

const CARD_CLASS_RE =
  /\b(?:build-card|hub-card|step-card|offer-card|feature-card|pillar-card|service-card|role-card|proof-tile|home-proof-tile|card)\b/i;

const EXCLUDED_CARD_CLASS_RE = /\b(?:founder-card|cred-card|cta-card|lead-card|form-card)\b/i;

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&mdash;|&ndash;|&middot;|&bull;|&rarr;|&larr;/gi, ' ')
    .replace(/&#x?[0-9a-f]+;/gi, ' ');
}

function stripTags(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text) {
  return (String(text || '').match(/\S+/g) || []).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

/**
 * Extract balanced HTML elements matching UI card classes without regex nesting bugs.
 */
function extractCardElements(html) {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<details\b(?![^>]*\bopen\b)[\s\S]*?<\/details>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ');

  const openRe = /<(a|article|div|section)\b([^>]*\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*)>/gi;
  const cards = [];
  let m;
  while ((m = openRe.exec(cleaned)) !== null) {
    const tag = m[1].toLowerCase();
    const classVal = m[3] ?? m[4] ?? '';
    if (!CARD_CLASS_RE.test(classVal) || EXCLUDED_CARD_CLASS_RE.test(classVal)) continue;

    // Walk forward counting matching open/close tags of the same tag name
    const tagScanRe = new RegExp(`<(\\/?)${tag}\\b[^>]*>`, 'gi');
    tagScanRe.lastIndex = openRe.lastIndex;
    let depth = 1;
    let endIdx = -1;
    let tm;
    while ((tm = tagScanRe.exec(cleaned)) !== null) {
      if (tm[1] === '/') {
        depth -= 1;
        if (depth === 0) {
          endIdx = tm.index;
          break;
        }
      } else if (!/\/>\s*$/.test(tm[0])) {
        depth += 1;
      }
    }
    if (endIdx === -1) continue;
    const inner = cleaned.slice(openRe.lastIndex, endIdx);
    // Skip wrapper containers that enclose nested cards or full forms/tables
    if (/<(?:form|table)\b/i.test(inner)) continue;
    cards.push({ tag, classVal, inner });
    // Advance past this card so inner sub-elements aren't double-counted
    openRe.lastIndex = endIdx + tag.length + 3;
  }
  return cards;
}

/**
 * Scan HTML for cards that are too wordy or stack multiple prose paragraphs.
 */
export function checkCardScannability(html, opts = {}) {
  const isBrief = Boolean(opts.isBrief || CALL_BRIEF_PATH_RE.test(String(opts.filePath || '').replace(/\\/g, '/')));
  const defaultLimits = { ...CARD_LIMITS, ...opts };
  const briefLimits = { ...BRIEF_CARD_LIMITS, ...opts };
  const cards = extractCardElements(html);
  const violations = [];

  for (const card of cards) {
    const useBriefLimits = isBrief && !MARKETING_TILE_CLASS_RE.test(card.classVal);
    const limits = useBriefLimits ? briefLimits : defaultLimits;
    const headingMatch = card.inner.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
    const title = headingMatch ? stripTags(headingMatch[1]).slice(0, 60) : card.classVal.trim();

    // Strip heading and tiny eyebrow/tag/label spans when measuring body reading load
    const bodyHtml = card.inner
      .replace(/<h[1-6]\b[^>]*>[\s\S]*?<\/h[1-6]>/gi, ' ')
      .replace(/<span\b[^>]*class\s*=\s*["'][^"']*(?:tag|label|num|kicker|badge|cta|link)[^"']*["'][^>]*>[\s\S]*?<\/span>/gi, ' ');

    const bodyText = stripTags(bodyHtml);
    const bodyWords = countWords(bodyText);

    // Count prose <p> paragraphs inside the card
    const pTexts = [];
    for (const pm of card.inner.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      const pt = stripTags(pm[1]);
      if (countWords(pt) >= 4) pTexts.push(pt);
    }
    const pWords = pTexts.reduce((sum, pt) => sum + countWords(pt), 0);

    if (pTexts.length > limits.maxCardProseParagraphs && pWords > limits.maxCardProseWords) {
      violations.push({
        code: 'card_prose_wall',
        words: pWords,
        paragraphs: pTexts.length,
        sample: `${title}: ${bodyText.slice(0, 80)}`,
        reason: `Card "${title}" stacks ${pTexts.length} prose paragraphs (${pWords} words). Replace with 1 short punchline or 2–3 bold-anchored <li> bullets.`,
      });
      continue;
    }

    if (bodyWords > limits.maxCardBodyWords) {
      violations.push({
        code: 'card_too_wordy',
        words: bodyWords,
        limit: limits.maxCardBodyWords,
        sample: `${title}: ${bodyText.slice(0, 80)}`,
        reason: `Card "${title}" has ${bodyWords} body words (ADHD scan cap: <= ${limits.maxCardBodyWords} words). Cut prose to crisp 6–10 word bold-anchored bullets.`,
      });
    }
  }

  return violations;
}
