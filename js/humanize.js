// The built-in engine: a rule-based rewrite that runs entirely in the browser.
// It cuts chatbot framing and filler, swaps buzzwords for plain words, breaks
// up em dashes and overlong sentences, and adds the contractions people use.

import { ANY_RULES, START_RULES, replacementWords } from './rules.js';
import { CAP, apostropheStyle, countWords, hashString, makeRng, protect, splitSentences, upperFirst } from './text.js';

export const TONES = ['casual', 'natural', 'professional'];
export const STRENGTHS = ['light', 'medium', 'strong'];

const LEAD = /^[\s\u0001"“‘'(\[*_]*/;
const LEAD_ONLY = /^[\s\u0001"“‘'(\[*_]*$/;
const ARTICLE_WORDS = replacementWords();

// Chatbot framing at the very start or end of a reply.
const INTERJECTION =
  /^(?:certainly|sure(?: thing)?|absolutely|of course|great question|good question|what a great question|great|okay|ok|alright|happy to help|no problem|i(?:['’]d| would) be (?:happy|glad|delighted) to help(?: (?:with )?(?:that|this|you))?)[!.]*$/i;
const HERE_IS = /^(?:here(?:['’]s| is| are)|below is|below are|the following is)\b[^\n]*:$/i;
const CLOSER =
  /^(?:i hope (?:this|that|these|it) (?:helps|was helpful|is helpful)|hope (?:this|that) helps|let me know if you(?:['’]d| would) like (?:me to|any|another|a different|more)|feel free to (?:ask|let me know|reach out if you(?:['’]d| would) like)|would you like me to|happy (?:writing|reading|coding|learning|editing)|is there anything else (?:i can|you(?:['’]d| would) like)|i(?:['’]m| am) happy to (?:adjust|revise|tweak|help further)|i can also (?:help|make|adjust|provide|write))/i;

// Contraction odds per tone, for [light, medium, strong].
const CONTRACT = {
  casual: [{ neg: 0.9, pron: 0.9 }, { neg: 1, pron: 1 }, { neg: 1, pron: 1 }],
  natural: [{ neg: 0.7, pron: 0.6 }, { neg: 0.9, pron: 0.85 }, { neg: 0.95, pron: 0.9 }],
  professional: [{ neg: 0, pron: 0 }, { neg: 0.6, pron: 0 }, { neg: 0.75, pron: 0 }],
};

const PRONOUNS = new Set(['i', 'we', 'you', 'they', 'he', 'she', 'it', 'there', 'here']);
const SUBJECT_WORDS = new Set([
  'this', 'that', 'these', 'those', 'the', 'a', 'an', 'our', 'their', 'its', 'my', 'your', 'his', 'her', 'many', 'most',
  'some', 'each', 'every', 'no', 'all', 'both', 'few', 'several', 'such', 'one', 'everyone', 'nobody', 'someone',
  'something', 'nothing', 'everything', 'people',
]);
// Subjects that can be followed straight away by their verb ("this matters",
// "these are"). The singular ones also take a plain -s verb.
const SINGULAR_SUBJECTS = new Set(['this', 'that', 'everyone', 'nobody', 'someone', 'something', 'nothing', 'everything', 'one']);
const PLURAL_SUBJECTS = new Set(['these', 'those', 'many', 'most', 'some', 'all', 'both', 'few', 'several', 'people']);
// Only words that can't also be nouns ("change", "work" and "needs" can), so
// a noun phrase like "a fundamental change in how we work" isn't taken for a clause.
const VERB_WORD =
  /^(?:is|are|was|were|has|have|had|can|could|will|would|should|may|might|must|do|does|did|made|meant|gave|took|became|kept|went|came|got|felt|seemed|led|ran|grew|fell|rose|showed|[a-z]+n['’]t|[a-z]+['’](?:re|ve|ll|d|m)|[a-z]{3,}ed)$/;
// Words that start a subordinate part, after which a verb no longer counts.
const SUBORDINATE = new Set([
  'how', 'that', 'which', 'who', 'whom', 'whose', 'when', 'where', 'why', 'if', 'because', 'while', 'although',
  'though', 'whether', 'since', 'unless', 'until', 'as',
]);

/**
 * Rewrites `input` with the built-in rules.
 * @param {string} input
 * @param {{tone?: string, strength?: string, variant?: number}} [options]
 * @returns {{text: string, edits: number}}
 */
export function humanize(input, options = {}) {
  const tone = TONES.includes(options.tone) ? options.tone : 'natural';
  const strength = STRENGTHS.indexOf(options.strength) + 1 || 2;
  const variant = options.variant ?? 0;
  // Word choices are seeded per sentence, so editing one sentence of the
  // draft doesn't reshuffle the wording of all the others.
  const salt = Math.imul(variant + 1, 0x9e3779b1);
  const ctx = {
    tone,
    strength,
    edits: 0,
    last: Object.create(null),
    salt,
    rng: makeRng(salt >>> 0),
    apos: apostropheStyle(input),
  };
  ctx.pick = (id, choices) => pickFrom(ctx, id, choices);

  const { text, restore } = protect(input.replace(/\r\n?/g, '\n'));
  const parts = text.split(/(\n[ \t]*\n\s*)/);
  const blocks = parts.filter((_, i) => i % 2 === 0);
  const seps = parts.filter((_, i) => i % 2 === 1);

  stripWrappers(blocks, ctx);

  const kept = [];
  blocks.forEach((block, i) => {
    const out = block
      .split('\n')
      .map((line) => processLine(line, ctx))
      .join('\n');
    if (out.trim()) kept.push((kept.length ? seps[i - 1] ?? '\n\n' : '') + out);
  });

  let out = finish(kept.join(''), ctx);
  out = restore(out).trim();
  return { text: out, edits: ctx.edits };
}

function pickFrom(ctx, id, choices) {
  if (choices.length === 1) return choices[0];
  let i = Math.floor(ctx.rng() * choices.length);
  if (ctx.last[id] === choices[i]) i = (i + 1) % choices.length;
  ctx.last[id] = choices[i];
  return choices[i];
}

function expand(template, groups) {
  return template.replace(/\$(\d)/g, (_, d) => groups[Number(d) - 1] ?? '');
}

function resolve(rule, info, ctx) {
  const pick = (choices) => ctx.pick(rule.group ?? rule.id, choices);
  let to = rule.to;
  if (typeof to === 'function') return to({ ...info, pick, tone: ctx.tone });
  if (!Array.isArray(to)) to = to[ctx.tone] ?? to.natural;
  return expand(pick(to), info.groups);
}

/** Removes "Certainly! Here's…" openers and "I hope this helps!" sign-offs. */
function stripWrappers(blocks, ctx) {
  for (let i = 0; i < blocks.length; i++) {
    if (!blocks[i].trim()) continue;
    let rest = blocks[i].trimStart();
    let changed = false;
    for (;;) {
      const pieces = splitSentences(rest);
      if (pieces.length && INTERJECTION.test(pieces[0].trim())) {
        rest = pieces.slice(1).join('');
        changed = true;
      } else break;
    }
    if (HERE_IS.test(rest.trim()) && countWords(rest) <= 30) {
      rest = '';
      changed = true;
    }
    if (changed) {
      ctx.edits++;
      blocks[i] = rest;
    }
    if (rest.trim()) break;
  }

  for (let i = blocks.length - 1, seen = 0; i >= 0 && seen < 2; i--) {
    if (!blocks[i].trim()) continue;
    seen++;
    const pieces = splitSentences(blocks[i].trimEnd());
    let changed = false;
    while (pieces.length && CLOSER.test(pieces[pieces.length - 1].trim())) {
      pieces.pop();
      changed = true;
    }
    if (changed) {
      ctx.edits++;
      blocks[i] = pieces.join('').trimEnd();
    }
    if (blocks[i].trim()) break;
  }
}

function processLine(line, ctx) {
  if (!line.trim()) return line;
  if (/^\s*#{1,6}\s/.test(line)) return line; // Markdown heading
  if (/^\s*(?:\|.*\||[-*_]{3,}\s*$)/.test(line)) return line; // table row or horizontal rule
  const m = /^(\s*(?:[-*•+]\s+|\d{1,3}[.)]\s+|>\s*)?)([\s\S]*)$/.exec(line);
  const prefix = m[1];
  const body = m[2];
  if (looksLikeTitle(body)) return line;
  const rewritten = splitSentences(body)
    .map((piece) => processSentence(piece, ctx))
    .join('');
  return prefix + tidy(rewritten);
}

function looksLikeTitle(s) {
  const t = s.replace(/[*_`]+/g, '').trim();
  if (!t) return false;
  const n = t.split(/\s+/).length;
  if (/:$/.test(t)) return n <= 8;
  if (/[.!?…]["'”’)\]]*$/.test(t)) return false;
  if (n > 10) return false;
  const capitalized = t.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).length;
  return n <= 4 || capitalized / n >= 0.6;
}

function processSentence(piece, ctx) {
  const ws = /\s*$/.exec(piece)[0];
  let t = piece.slice(0, piece.length - ws.length);
  if (!t.trim()) return piece;
  ctx.rng = makeRng((hashString(t) + ctx.salt) >>> 0);
  if (/^[\s\u0001"“‘'(\[*_]*as an ai\b/i.test(t)) {
    ctx.edits++;
    return '';
  }
  t = applyStartRules(t, ctx);
  for (const rule of ANY_RULES) {
    if (rule.min <= ctx.strength) t = applyRule(t, rule, ctx);
  }
  t = fixDashes(t, ctx);
  if (ctx.strength >= 2) t = fixSemicolons(t, ctx);
  t = splitLong(t, ctx);
  t = contract(t, ctx);
  if (!t.replace(/[\s\u0001]/g, '')) return CAP;
  return t + ws;
}

function applyStartRules(t, ctx) {
  for (const rule of START_RULES) {
    if (rule.min > ctx.strength) continue;
    const lead = LEAD.exec(t)[0];
    const body = t.slice(lead.length);
    const m = rule.re.exec(body);
    if (!m) continue;
    const after = body.slice(m[0].length);
    const rep = resolve(rule, { match: m[0], groups: m.slice(1), before: lead, after, atStart: true }, ctx);
    if (rep == null) continue;
    ctx.edits++;
    t = lead + (rep === '' ? CAP : upperFirst(rep)) + after;
  }
  return t;
}

function applyRule(t, rule, ctx) {
  rule.re.lastIndex = 0;
  return t.replace(rule.re, (...args) => {
    const match = args[0];
    const offset = args[args.length - 2];
    const whole = args[args.length - 1];
    const groups = args.slice(1, -2);
    const before = whole.slice(0, offset);
    const after = whole.slice(offset + match.length);
    const atStart = LEAD_ONLY.test(before);
    const firstWord = /\p{L}[\p{L}'’-]*/u.exec(match)?.[0] ?? '';
    const capitalized = firstWord && firstWord[0] !== firstWord[0].toLowerCase();
    if (rule.guard !== false) {
      // A capitalized word mid-sentence is probably a name or a title; an
      // all-caps word is emphasis. Leave both alone.
      if (capitalized && !atStart) return match;
      if (firstWord.length > 1 && firstWord === firstWord.toUpperCase()) return match;
    }
    let rep = resolve(rule, { match, groups, before, after, atStart }, ctx);
    if (rep == null) return match;
    ctx.edits++;
    if (rep === '') return atStart ? CAP : '';
    if (atStart || (capitalized && rule.guard !== false)) rep = upperFirst(rep);
    return rep;
  });
}

/** True when `s` reads like a full clause (subject and verb), not a fragment. */
export function isIndependentClause(s) {
  const t = s.replace(/^[\s\u0001"“‘'(]+/, '');
  const n = countWords(t);
  if (n < 3) return false;
  const first = (/^[\p{L}'’]+/u.exec(t)?.[0] ?? '').toLowerCase();
  if (/^(?:it|that|there|here|he|she|what|who)['’]s$/.test(first)) return true;
  if (/^(?:i|we|you|they)['’](?:m|re|ve|ll|d)$/.test(first)) return true;
  if (PRONOUNS.has(first)) return true;
  if (!SUBJECT_WORDS.has(first)) return false;
  // A determiner, a short noun phrase, then a verb: "the team learned…".
  const ws = t
    .split(/\s+/)
    .slice(0, 8)
    .map((w) => w.replace(/[^\p{L}'’]/gu, '').toLowerCase());
  const stop = ws.findIndex((w, i) => i > 0 && SUBORDINATE.has(w));
  const scope = stop > 0 ? ws.slice(0, stop) : ws;
  if (SINGULAR_SUBJECTS.has(first) && /^[a-z]{2,}[^s]s$/.test(scope[1] ?? '')) return true;
  const bare = SINGULAR_SUBJECTS.has(first) || PLURAL_SUBJECTS.has(first);
  return scope.slice(bare ? 1 : 2).some((w) => VERB_WORD.test(w));
}

const DASHES = /\s*—\s*|\s+--\s+|(?<=\p{L})--(?=\p{L})|\s+–\s+/gu;

/** Replaces em dashes with commas, periods, colons or parentheses. */
function fixDashes(t, ctx) {
  DASHES.lastIndex = 0;
  if (!DASHES.test(t)) return t;
  DASHES.lastIndex = 0;
  const parts = t.split(DASHES);
  if (parts.some((p) => !/[\p{L}\p{N}]/u.test(p))) return t; // a dash at the edge, as in dialogue
  ctx.edits += parts.length - 1;
  if (parts.length === 2) {
    const a = parts[0].replace(/[,;:]$/, '');
    const b = parts[1];
    if (countWords(a) >= 4 && isIndependentClause(b) && !/^(?:and|but|or|so|yet)\b/i.test(b)) return `${a}. ${CAP}${b}`;
    if (countWords(a) >= 3 && countWords(b) <= 6 && /[.!?]["'”’)]*$/.test(b)) return `${a}: ${b}`;
    return `${a}, ${b}`;
  }
  if (parts.length === 3) {
    const [a, mid, b] = parts;
    const tail = /^[.,;:!?]/.test(b) ? b : null;
    if (!mid.includes(',') && countWords(mid) <= 10) return `${a}, ${mid}${tail ?? ', ' + b}`;
    return `${a} (${mid})${tail ?? ' ' + b}`;
  }
  return parts.join(', ');
}

const SEMI_TRANSITION =
  /^(however|moreover|furthermore|additionally|therefore|thus|consequently|hence|nevertheless|nonetheless|indeed|instead|otherwise|meanwhile|in addition|as a result|in fact),?\s+/i;

/** Splits a sentence at a lone semicolon when both halves stand alone. */
function fixSemicolons(t, ctx) {
  if ((t.match(/;/g) ?? []).length !== 1) return t;
  const i = t.indexOf(';');
  const a = t.slice(0, i);
  let b = t.slice(i + 1).replace(/^\s+/, '');
  if (!b || !/[\p{L}\p{N}]/u.test(a)) return t;
  const m = SEMI_TRANSITION.exec(b);
  if (m) {
    const word = m[1].toLowerCase();
    b = b.slice(m[0].length);
    let lead;
    if (word === 'however') lead = ctx.tone === 'professional' ? 'However, ' : ctx.pick('semi-however', ['But ', 'Still, ']);
    else if (/^(?:moreover|furthermore|additionally|in addition)$/.test(word))
      lead = ctx.pick('semi-also', ctx.tone === 'casual' ? ['Plus, ', 'Also, '] : ['Also, ', '']);
    else if (/^(?:therefore|thus|consequently|hence|as a result)$/.test(word))
      lead = ctx.tone === 'professional' ? 'As a result, ' : 'So ';
    else if (/^(?:nevertheless|nonetheless)$/.test(word)) lead = 'Still, ';
    else if (/^(?:indeed|in fact)$/.test(word)) lead = '';
    else lead = upperFirst(m[1]) + ', ';
    ctx.edits++;
    return `${a}. ${lead ? lead + b : CAP + b}`;
  }
  const min = ctx.strength >= 3 ? 3 : 5;
  if (countWords(a) >= min && countWords(b) >= min && isIndependentClause(b)) {
    ctx.edits++;
    return `${a}. ${CAP}${b}`;
  }
  return t;
}

/** Breaks one overlong sentence in two at a joining "and", "but", "so" or "yet". */
function splitLong(t, ctx) {
  const n = countWords(t);
  const limit = ctx.strength >= 3 ? 24 : ctx.strength === 2 ? 34 : Infinity;
  if (n < limit) return t;
  const re = /,\s+(and|but|so|yet)\s+/gi;
  let best = null;
  let m;
  while ((m = re.exec(t))) {
    const before = t.slice(0, m.index);
    const after = t.slice(m.index + m[0].length);
    const wb = countWords(before);
    if (wb < 8 || countWords(after) < 6 || !isIndependentClause(after)) continue;
    const conj = m[1].toLowerCase();
    if (ctx.tone === 'professional' && conj !== 'and') continue;
    const distance = Math.abs(wb - n / 2);
    if (!best || distance < best.distance) best = { index: m.index, length: m[0].length, conj, distance };
  }
  if (!best) return t;
  const before = t.slice(0, best.index);
  const after = t.slice(best.index + best.length);
  const lead = {
    and: ctx.tone === 'casual' ? ctx.pick('split-and', ['And ', '']) : '',
    but: 'But ',
    so: 'So ',
    yet: ctx.pick('split-yet', ['Yet ', 'Still, ']),
  }[best.conj];
  ctx.edits++;
  return `${before}. ${lead ? lead + after : CAP + after}`;
}

const NOT_RE = /\b(do|does|did|is|are|was|were|have|has|had|would|should|could) not\b/gi;
const WILL_NOT_RE = /\bwill not\b/gi;
const CANNOT_RE = /\bcan(?:not| not(?! only\b))\b/gi;
const FOLLOWED = String.raw`(?=\s+[\p{L}\p{N}])`;
const PRONOUN_FORMS = [
  [new RegExp(String.raw`\b(it|that|there|here|he|she) is\b` + FOLLOWED, 'giu'), 's'],
  [new RegExp(String.raw`\b(you|we|they) are\b` + FOLLOWED, 'giu'), 're'],
  [new RegExp(String.raw`\b(I) am\b` + FOLLOWED, 'gu'), 'm'],
  [new RegExp(String.raw`\b(I|you|we|they|he|she) will\b(?=\s+\p{L})`, 'gu'), 'll'],
  [new RegExp(String.raw`\b(I|you|we|they|he|she) would\b(?=\s+\p{L})`, 'gu'), 'd'],
  [
    /\b(I|you|we|they) have\b(?=\s+(?:been|got|gotten|done|seen|made|had|found|learned|learnt|noticed|heard|tried|never|always|already|just|also|come|gone|become|taken|given|used|worked|spent|lost|built|written|read|said|told|known|started|decided|chosen|created|developed|shown|put|kept)\b)/g,
    've',
  ],
];
const HAS_BEEN_RE = /\b(it|that|there) has been\b/gi;

/** Adds the contractions a person would use, at a rate set by tone and strength. */
function contract(t, ctx) {
  const odds = CONTRACT[ctx.tone][ctx.strength - 1];
  if (!odds.neg && !odds.pron) return t;
  const a = ctx.apos;
  const maybe = (p, m, out) => {
    if (m === m.toUpperCase() || ctx.rng() >= p) return m;
    ctx.edits++;
    return out;
  };
  const caseLike = (m, out) => (/^\p{Lu}/u.test(m) ? upperFirst(out) : out);
  if (odds.neg) {
    t = t.replace(NOT_RE, (m, w) => maybe(odds.neg, m, `${w}n${a}t`));
    t = t.replace(WILL_NOT_RE, (m) => maybe(odds.neg, m, caseLike(m, `won${a}t`)));
    t = t.replace(CANNOT_RE, (m) => maybe(odds.neg, m, caseLike(m, `can${a}t`)));
  }
  if (odds.pron) {
    for (const [re, ending] of PRONOUN_FORMS) {
      re.lastIndex = 0;
      t = t.replace(re, (m, w) => maybe(odds.pron, m, `${w}${a}${ending}`));
    }
    t = t.replace(HAS_BEEN_RE, (m, w) => maybe(odds.pron, m, `${w}${a}s been`));
  }
  return t;
}

function tidy(s) {
  return s
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/,\s*([.!?;:])/g, '$1')
    .replace(/([.!?])\s*,/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/^([\s\u0001]*),\s*/, '$1')
    .replace(/\u0001\s*,\s*/g, '\u0001');
}

function startsWithVowelSound(word) {
  const w = word.toLowerCase();
  if (/^(?:hour|honest|honou?r|heir)/.test(w)) return true;
  if (/^(?:uni|use|usu|eu|one|once)/.test(w)) return false;
  return /^[aeiou]/.test(w);
}

/** Fixes "a"/"an" in front of words the rules swapped in. */
function fixArticles(s) {
  return s.replace(/\b(a|an|A|An)(\s+)([A-Za-z][\w-]*)/g, (m, article, space, word) => {
    if (!ARTICLE_WORDS.has(word.toLowerCase())) return m;
    const an = startsWithVowelSound(word);
    const upper = article[0] === 'A';
    return (an ? (upper ? 'An' : 'an') : upper ? 'A' : 'a') + space + word;
  });
}

function finish(s, ctx) {
  let out = s.replace(/\u0001+([\s"“‘'(\[*_]*)(\p{L})/gu, (_, pre, ch) => pre + ch.toUpperCase());
  out = out.replace(/\u0001/g, '');
  out = out.replace(/[ \t]+\n/g, '\n');
  out = fixArticles(out);
  if (ctx.apos === '’') out = out.replace(/(\p{L})'(\p{L})/gu, '$1’$2');
  return out;
}
