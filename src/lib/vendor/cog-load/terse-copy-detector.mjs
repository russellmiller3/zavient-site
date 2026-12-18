/**
 * terse-copy-detector — Anti-terse & anti-cryptic telegraphic copy scanner.
 *
 * Shared across ALL copy surfaces (decks including <td> tables, HTML briefs, proposals,
 * web pages, outbound emails, and chat replies) via sentence-cog-load.mjs,
 * cryptic-phrasing.mjs, and scripts/lib/deck-cog-load-checks.mjs.
 *
 * Catches three high-precision terse/cryptic failure modes:
 *   1. Dangling unitless numbers after verbs ("books spread 12.", "Contract runs 36;").
 *   2. Semicolon-crammed clipped verb stubs ("; matches true month.", "; prevents fake churn.").
 *   3. Article-starved subjectless 3rd-person shorthand ("Flags renewal gaps before locking churn.",
 *      "Looks like churn plus a new buyer.") while disambiguating plural-noun leads.
 */

const DANGLING_NUMBER_VERB_RE =
  /\b(?:spread|spreads|split|splits|cover|covers|amortize|amortizes|defer|defers|book|books|bill|bills|charge|charges|last|lasts|span|spans|carry|carries|run|runs)\s+\d{1,3}(?=\s*(?:[.!?;]|$))/i;

const CLIPPED_ACTION_VERBS = new Set([
  'flags', 'exports', 'ties', 'locks', 'prevents', 'stops', 'matches', 'spreads', 'pulls', 'maps',
  'handles', 'catches', 'tracks', 'proves', 'confirms', 'ensures', 'protects', 'avoids', 'replaces',
  'splits', 'merges', 'reconciles', 'calculates', 'extracts', 'audits', 'verifies', 'blocks',
  'enforces', 'delivers', 'eliminates', 'reduces', 'improves', 'generates', 'automates', 'syncs',
  'cleans', 'encrypts', 'deletes', 'wipes', 'retains', 'allocates', 'amortizes', 'defers',
  'reverses', 'cancels', 'inflates', 'distorts', 'fakes', 'skews', 'stalls', 'keeps', 'cuts',
  'adds', 'removes', 'drops', 'hides', 'sends', 'saves', 'finds', 'shows', 'uses', 'runs',
  'builds', 'creates', 'turns', 'converts', 'links', 'connects', 'strips', 'routes', 'signs',
  'ships', 'packs', 'normalizes', 'standardizes', 'isolates', 'purges', 'filters', 'ranks',
  'scores', 'groups', 'tags', 'queues', 'schedules', 'refreshes', 'updates', 'alerts', 'triggers',
  'excludes', 'includes', 'solves', 'fixes', 'forces', 'raises', 'lowers',
]);

// Subset of CLIPPED_ACTION_VERBS that can also act as plural nouns ("Exports from...", "Flags stay...")
const NOUN_VERB_HOMOGRAPHS = new Set([
  'flags', 'exports', 'ties', 'locks', 'stops', 'matches', 'pulls', 'maps', 'handles', 'catches',
  'tracks', 'splits', 'merges', 'audits', 'blocks', 'keeps', 'cuts', 'drops', 'hides', 'saves',
  'finds', 'shows', 'uses', 'runs', 'builds', 'turns', 'links', 'strips', 'routes', 'signs',
  'ships', 'packs', 'filters', 'ranks', 'scores', 'groups', 'tags', 'queues', 'schedules',
  'updates', 'alerts', 'triggers', 'fixes', 'forces', 'raises', 'lowers', 'fakes', 'stalls',
]);

// Words immediately after a plural noun homograph ("Exports from...", "Checks pass...", "Flags stay...")
const PLURAL_NOUN_FOLLOWERS = new Set([
  'are', 'were', 'have', 'had', 'do', 'did', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'let', 'stay', 'remain', 'become', 'seem', 'look', 'feel', 'appear',
  'come', 'go', 'run', 'work', 'tie', 'reconcile', 'match', 'arrive', 'happen', 'occur', 'start',
  'begin', 'end', 'stop', 'fail', 'pass', 'cost', 'take', 'make', 'give', 'keep', 'show', 'tell',
  'prove', 'confirm', 'include', 'contain', 'hold', 'carry', 'cover', 'need', 'require', 'help',
  'hurt', 'drive', 'create', 'cause', 'produce', 'flow', 'feed', 'pull', 'push', 'live', 'sit',
  'land', 'scale', 'grow', 'drop', 'rise', 'fall', 'move', 'shift', 'change', 'vary', 'differ',
  'break', 'stall', 'fake', 'hide', 'skew', 'distort', 'inflate', 'protect', 'prevent', 'catch',
  'flag', 'trigger', 'block', 'allow', 'enable', 'support', 'deliver', 'provide', 'save', 'cut',
  'add', 'remove', 'replace', 'reduce', 'improve', 'increase', 'boost', 'unlock', 'reveal',
  'expose', 'surface', 'highlight', 'explain', 'clarify', 'map', 'link', 'connect', 'sync',
  'update', 'refresh', 'clean', 'delete', 'wipe', 'store', 'retain', 'turn', 'convert', 'split',
  'merge', 'spread', 'lock', 'leave', 'get', 'set', 'put', 'bring', 'send', 'ship', 'win',
  'lose', 'pay', 'earn', 'charge', 'bill', 'collect', 'report', 'log', 'alert', 'notify',
  'launch', 'deploy', 'automate', 'read', 'write', 'open', 'close', 'sign',
  'of', 'from', 'for', 'in', 'on', 'to', 'at', 'by', 'with', 'into', 'across', 'between', 'per',
  'that', 'which', 'who', 'where', 'when', 'and', 'or',
]);

const NATURAL_DETERMINER_RE =
  /\b(?:the|a|an|your|our|their|his|her|my|this|that|these|those|every|each)\b/i;

const SHORT_CLAUSE_VERB_RE =
  /\b(?:hits|hit|spreads?|splits?|runs?|locks?|flags?|ties?|exports?|matches?|prevents?|cuts?|drops?|pulls?|maps?|signs?|ships?|stops?|keeps?|saves?|tracks?|routes?|strips?|moves?|beats?|fakes?|breaks?|stalls?|skews?|hides?|covers?|bills?|pays?|sends?|takes?|gives?|holds?|cleans?|syncs?|wipes?)\b/i;

function getTokens(text) {
  return (String(text || '').match(/\S+/g) || []).filter((t) => /[\p{L}\p{N}]/u.test(t));
}

function isSynthStream(toks) {
  if (!toks.length) return false;
  return toks.filter((t) => /^word\d+$/i.test(t)).length > toks.length / 2;
}

/**
 * Returns true if a sentence starts with a clipped subjectless 3rd-person verb
 * (e.g., "Flags renewal gaps before locking churn.", "Looks like churn plus a new buyer.").
 * Disambiguates plural-noun subjects ("Exports from Stripe tie cleanly.", "Checks pass in 1s.").
 */
export function isClippedSubjectlessLead(sentence) {
  const s = String(sentence || '').replace(/\*{1,2}|__/g, '').trim();
  if (!s || /^["'“‘(\[]/.test(s)) return false;
  if (/^[^.!?]{1,55}:\s+/.test(s)) return false;

  const toks = getTokens(s);
  if (toks.length < 5) return false;
  if (/^Looks\s+like\b/.test(s)) return true;

  const firstRaw = toks[0].replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  const secondRaw = (toks[1] || '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  if (!firstRaw || !/^[A-Z]/.test(firstRaw)) return false;

  const first = firstRaw.toLowerCase();
  const second = secondRaw.toLowerCase();
  if (!CLIPPED_ACTION_VERBS.has(first)) return false;
  if (NOUN_VERB_HOMOGRAPHS.has(first) && second && PLURAL_NOUN_FOLLOWERS.has(second)) return false;
  return true;
}

/**
 * Detect overly terse, telegraphic, or cryptic shorthand sentences across decks, tables,
 * briefs, emails, and chat. Returns null if clear, or a structured violation object.
 */
export function detectTerseTelegraphic(sentence) {
  const s = String(sentence || '').replace(/\*{1,2}|__/g, '').replace(/\s+/g, ' ').trim();
  if (!s || /^["'“‘(\[]/.test(s)) return null;

  const toks = getTokens(s);
  const words = toks.length;
  if (words < 4 || isSynthStream(toks)) return null;

  // 1. Dangling unitless number after verb ("books spread 12.", "Contract runs 36; billing splits 12.")
  const danglingMatch = s.match(DANGLING_NUMBER_VERB_RE);
  if (danglingMatch) {
    return {
      code: 'terse_telegraphic_copy',
      subcode: 'terse_dangling_number',
      words,
      match: danglingMatch[0],
      sample: s.slice(0, 100),
      reason: `Terse cryptic shorthand ("${danglingMatch[0]}") drops the unit or subject — spell it out in plain English (e.g., "spread it over 12 months").`,
    };
  }

  // 2. Semicolon-crammed clipped verb stub ("Exports credits separately; matches true month.", "Team approves merge list; prevents fake churn.")
  if (s.includes(';') && words <= 14) {
    const parts = s.split(';').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const left = parts[0];
      const right = parts[1];
      const leftToks = getTokens(left);
      const rightToks = getTokens(right);
      const rightFirst = (rightToks[0] || '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').toLowerCase();
      const rightSecond = (rightToks[1] || '').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').toLowerCase();
      const rightIsClippedVerb =
        Boolean(rightFirst) &&
        CLIPPED_ACTION_VERBS.has(rightFirst) &&
        !(NOUN_VERB_HOMOGRAPHS.has(rightFirst) && rightSecond && PLURAL_NOUN_FOLLOWERS.has(rightSecond));

      if (rightIsClippedVerb) {
        return {
          code: 'terse_telegraphic_copy',
          subcode: 'terse_semicolon_verb_stub',
          words,
          match: `; ${right.slice(0, 60)}`,
          sample: s.slice(0, 100),
          reason: `Terse semicolon stub ("; ${right.slice(0, 50)}") drops the subject — write a full natural spoken sentence.`,
        };
      }

      if (
        words <= 9 &&
        leftToks.length <= 4 &&
        rightToks.length <= 4 &&
        SHORT_CLAUSE_VERB_RE.test(left) &&
        SHORT_CLAUSE_VERB_RE.test(right) &&
        (!NATURAL_DETERMINER_RE.test(left) || !NATURAL_DETERMINER_RE.test(right))
      ) {
        return {
          code: 'terse_telegraphic_copy',
          subcode: 'terse_semicolon_micro_stub',
          words,
          match: s.slice(0, 80),
          sample: s.slice(0, 100),
          reason: `Terse semicolon shorthand ("${s.slice(0, 70)}") packs two clipped fragments — expand into clear, natural spoken English.`,
        };
      }
    }
  }

  // 3. Subjectless clipped 3rd-person shorthand ("Looks like churn plus a new buyer.", "Flags renewal gaps before locking churn.")
  if (words >= 5 && words <= 7 && isClippedSubjectlessLead(s)) {
    const isConversationalDrop = /^Looks\s+like\b/.test(s);
    const articleStarved = !NATURAL_DETERMINER_RE.test(s);
    if (isConversationalDrop || articleStarved) {
      return {
        code: 'terse_telegraphic_copy',
        subcode: 'terse_clipped_verb_lead',
        words,
        match: s.slice(0, 80),
        sample: s.slice(0, 100),
        reason: `Terse subjectless shorthand ("${s.slice(0, 70)}") drops who acts — name the subject in a full plain-English sentence.`,
      };
    }
  }

  return null;
}

/**
 * Scan multiline unquoted prose (including markdown tables & bullets) for terse telegraphic sentences.
 */
export function scanTerseProseLines({ unquotedProse, prose, splitSentencesFn, isNegatedFn, makeSnippetFn, record }) {
  let lineOffset = 0;
  for (const rawLine of unquotedProse.split(/\r?\n/)) {
    const trimmedLine = rawLine.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    const segments = trimmedLine.includes('|')
      ? trimmedLine.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()).filter(Boolean)
      : [trimmedLine];
    for (const seg of segments) {
      if (!seg || /^#{1,6}\s+/.test(seg) || /^[-:|=\s]+$/.test(seg)) continue;
      for (const sent of splitSentencesFn(seg)) {
        const hit = detectTerseTelegraphic(sent);
        if (!hit) continue;
        const idx = Math.max(0, prose.indexOf(sent.slice(0, 30), lineOffset));
        if (isNegatedFn(unquotedProse, idx)) continue;
        record(
          {
            code: 'terse_telegraphic_copy',
            match: hit.match || sent.slice(0, 80),
            snippet: makeSnippetFn(prose, idx, sent.length),
            message: hit.reason,
            fixHint: 'Write a complete, natural spoken English sentence with a clear subject and unit.',
          },
          `terse:${sent.toLowerCase().slice(0, 50)}`,
        );
      }
    }
    lineOffset += rawLine.length + 1;
  }
}
