// Text helpers shared by the rewriter, the habit checker and the diff view.

/** Marks "capitalize the next letter" while the rewriter works on a sentence. */
export const CAP = '\u0001';

/** Deterministic PRNG (mulberry32), so the same input and version give the same rewrite. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a hash of a string. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const WORD_RE = /[\p{L}\p{N}](?:[\p{L}\p{N}'’-]*[\p{L}\p{N}])?/gu;

export function words(text) {
  return text.match(WORD_RE) ?? [];
}

export function countWords(text) {
  return words(text).length;
}

/** Uppercases the first letter in `s`, skipping any leading punctuation. */
export function upperFirst(s) {
  const i = s.search(/\p{L}/u);
  if (i < 0) return s;
  return s.slice(0, i) + s[i].toUpperCase() + s.slice(i + 1);
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'inc', 'ltd', 'co',
  'corp', 'no', 'fig', 'approx', 'dept', 'est', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug',
  'sep', 'sept', 'oct', 'nov', 'dec', 'mt', 'u.s', 'u.k', 'a.m', 'p.m', 'al', 'cf', 'ca', 'op',
]);

/**
 * Splits text into sentences. Each piece keeps the whitespace that follows it,
 * so `splitSentences(t).join('') === t`.
 */
export function splitSentences(text) {
  const pieces = [];
  let start = 0;
  const re = /[.!?…]+["'”’)\]]*(?=\s|$)/g;
  let m;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (m[0][0] === '.' && !m[0].startsWith('..')) {
      const w = /([\p{L}.]+)$/u.exec(text.slice(start, m.index));
      if (w) {
        const word = w[1].toLowerCase().replace(/\.+$/, '');
        if (ABBREVIATIONS.has(word) || /^\p{L}$/u.test(word)) continue;
      }
    }
    const rest = text.slice(end);
    const next = /^\s+(\S)/u.exec(rest);
    if (next && /\p{Ll}/u.test(next[1])) continue;
    const ws = /^\s*/.exec(rest)[0];
    pieces.push(text.slice(start, end + ws.length));
    start = end + ws.length;
    re.lastIndex = start;
  }
  if (start < text.length) pieces.push(text.slice(start));
  return pieces;
}

// Placeholders hide code, links, addresses and quotations from the rewriter.
// They use private-use characters, which no word pattern can match.
const PH_OPEN = '';
const PH_CLOSE = '';
const DIGIT0 = 0xe010;
const PH_RE = /([-]+)/g;

const PROTECTED = [
  /```[\s\S]*?```/g, // fenced code
  /`[^`\n]+`/g, // inline code
  /\b(?:https?:\/\/|www\.)[^\s<>"']*[^\s<>"'.,;:!?)\]]/g, // links
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, // email addresses
  /"[^"\n]{1,400}"/g, // quotations, straight quotes
  /“[^”\n]{1,400}”/g, // quotations, curly quotes
];

function encodeIndex(i) {
  return [...String(i)].map((d) => String.fromCharCode(DIGIT0 + Number(d))).join('');
}

function decodeIndex(s) {
  return Number([...s].map((c) => c.charCodeAt(0) - DIGIT0).join(''));
}

/** Swaps protected spans for placeholders; `restore` puts them back. */
export function protect(text) {
  const saved = [];
  let out = text;
  for (const re of PROTECTED) {
    out = out.replace(re, (m) => {
      saved.push(m);
      return PH_OPEN + encodeIndex(saved.length - 1) + PH_CLOSE;
    });
  }
  const restore = (s) => {
    let result = s;
    for (let depth = 0; depth < 6 && PH_RE.test(result); depth++) {
      PH_RE.lastIndex = 0;
      result = result.replace(PH_RE, (_, d) => saved[decodeIndex(d)] ?? '');
    }
    PH_RE.lastIndex = 0;
    return result;
  };
  return { text: out, restore };
}

/** Character ranges [start, end) of code, links and addresses, which the checker skips. */
export function maskedRanges(text) {
  const ranges = [];
  for (const re of PROTECTED.slice(0, 4)) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

/** Which apostrophe the text mostly uses, so inserted contractions match it. */
export function apostropheStyle(text) {
  const curly = (text.match(/\p{L}’\p{L}/gu) ?? []).length;
  const straight = (text.match(/\p{L}'\p{L}/gu) ?? []).length;
  return curly > straight ? '’' : "'";
}
