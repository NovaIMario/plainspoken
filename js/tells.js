// The habit checker: finds phrases and patterns that make text read as
// machine-written, and turns them into a 0–100 "robot score". It is a style
// check, not an AI detector: plenty of people write this way too.

import { countWords, maskedRanges, splitSentences } from './text.js';

export const CATEGORIES = {
  chatbot: {
    label: 'Chatbot voice',
    hint: 'Assistant openers and sign-offs, like “Certainly!” and “I hope this helps”.',
    weight: 3,
    color: 'pink',
  },
  filler: {
    label: 'Filler',
    hint: 'Phrases that delay the point, like “It is important to note that”.',
    weight: 1.5,
    color: 'pink',
  },
  transition: {
    label: 'Stock transitions',
    hint: 'Moreover, Furthermore and friends at the start of a sentence.',
    weight: 1,
    color: 'pink',
  },
  wrapup: {
    label: 'Wrap-ups',
    hint: 'Summary openers like “In conclusion”.',
    weight: 1.5,
    color: 'pink',
  },
  formula: {
    label: 'Formulas',
    hint: 'Set patterns like “not only… but also” and “it’s not just X, it’s Y”.',
    weight: 1.5,
    color: 'pink',
  },
  buzzword: {
    label: 'Buzzwords',
    hint: 'Words chatbots use far more often than people do.',
    weight: 1,
    color: 'yellow',
  },
  wordy: {
    label: 'Wordy phrases',
    hint: 'Long ways to say short things, like “in order to”.',
    weight: 0.75,
    color: 'yellow',
  },
  intensifier: {
    label: 'Intensifiers',
    hint: 'Words like “truly” and “incredibly” that inflate instead of inform.',
    weight: 0.5,
    color: 'yellow',
  },
  dash: {
    label: 'Em dashes',
    hint: 'Leaning on em dashes is a common AI habit.',
    weight: 0.75,
    color: 'blue',
  },
};

const BUZZWORDS = [
  'delve', 'delves', 'delved', 'delving', 'tapestry', 'tapestries', 'testament', 'realm', 'realms', 'leverage',
  'leverages', 'leveraged', 'leveraging', 'utili[sz]e', 'utili[sz]es', 'utili[sz]ed', 'utili[sz]ing', 'utili[sz]ation',
  'seamless', 'seamlessly', 'robust', 'pivotal', 'crucial', 'foster', 'fosters', 'fostered', 'fostering', 'bolster',
  'bolsters', 'bolstered', 'bolstering', 'underscores?', 'underscored', 'underscoring', 'showcases?', 'showcased',
  'showcasing', 'elevate', 'elevates', 'elevating', 'embark', 'embarks', 'embarked', 'embarking', 'unleash', 'unleashes',
  'unleashed', 'unleashing', 'unlock', 'unlocks', 'unlocking', 'harness', 'harnessing', 'vibrant', 'bustling',
  'meticulous', 'meticulously', 'intricate', 'intricacies', 'multi-?faceted', 'holistic', 'holistically', 'paramount',
  'noteworthy', 'commendable', 'invaluable', 'ever-evolving', 'ever-changing', 'cutting-edge', 'state-of-the-art',
  'game-?changer', 'game-?changing', 'transformative', 'revolutioni[sz]e', 'revolutioni[sz]es', 'revolutioni[sz]ing',
  'groundbreaking', 'synergy', 'synergies', 'paradigm', 'plethora', 'myriad', 'endeavou?r', 'endeavou?rs', 'beacon',
  'symphony', 'labyrinth', 'kaleidoscope', 'interplay', 'treasure trove', 'landscape', 'navigate', 'navigates',
  'navigating', 'streamline', 'streamlines', 'streamlined', 'streamlining', 'empower', 'empowers', 'empowering',
  'empowerment', 'facilitate', 'facilitates', 'facilitating', 'enhance', 'enhances', 'enhancing', 'comprehensive',
  'nuanced', 'resonate', 'resonates', 'resonating', 'captivating', 'insightful', 'indelible', 'unwavering', 'commence',
  'commences', 'ascertain', 'boasts', 'pinnacle', 'elucidate', 'encompass', 'encompasses', 'encompassing', 'spearhead',
  'spearheaded', 'spearheading', 'underpin', 'underpins',
];

const PATTERNS = [
  { cat: 'chatbot', start: true, re: /\b(?:certainly|absolutely|of course|sure)!/gi },
  { cat: 'chatbot', re: /\b(?:great|good|what a great) question\b[!.]?/gi },
  {
    cat: 'chatbot',
    re: /\bhere(?:['’]s| is) (?:a|an|the|your) (?:revised|rewritten|polished|improved|updated|refined|short|brief|quick|concise|draft|possible|sample|detailed|comprehensive|clear)\b[^:\n]{0,80}:/gi,
  },
  { cat: 'chatbot', re: /\b(?:i hope (?:this|that|these) (?:helps|was helpful|is helpful)|hope (?:this|that) helps)\b[!.]?/gi },
  { cat: 'chatbot', re: /\blet me know if you(?:['’]d| would) like\b[^.!?\n]*[.!?]?/gi },
  { cat: 'chatbot', re: /\bfeel free to (?:ask|reach out|let me know)\b[^.!?\n]*[.!?]?/gi },
  { cat: 'chatbot', re: /\bwould you like me to\b[^.!?\n]*\??/gi },
  { cat: 'chatbot', re: /\bas an ai(?: language model)?\b/gi },
  { cat: 'chatbot', re: /\bi(?:['’]d| would) be (?:happy|glad|delighted) to help\b/gi },

  {
    cat: 'filler',
    re: /\bit(?:['’]s| is) (?:also |especially )?(?:important|essential|crucial|vital|worth|key|interesting) (?:to (?:note|remember|recogni[sz]e|understand|mention|emphasi[sz]e|highlight|point out|keep in mind|acknowledge|consider|reali[sz]e|stress)|noting|mentioning)\b/gi,
  },
  { cat: 'filler', re: /\bit should be noted\b/gi },
  { cat: 'filler', re: /\b(?:it goes without saying|needless to say|it is no secret|there(?:['’]s| is) no denying)\b/gi },
  { cat: 'filler', re: /\bin today['’]s (?:[\w-]+ ){0,3}(?:world|landscape|age|era|society|environment|economy|market)\b/gi },
  {
    cat: 'filler',
    re: /\bin (?:an? |the )?(?:(?:increasingly|ever-evolving|ever-changing|rapidly evolving|rapidly changing|fast-paced|digital|interconnected) )+(?:world|landscape|age|era)\b/gi,
  },
  { cat: 'filler', re: /\bin this day and age\b/gi },
  { cat: 'filler', re: /\bi hope (?:this|my) (?:e-?mail|message|note|letter) finds you well\b/gi },
  { cat: 'filler', re: /\b(?:please )?do(?: not|n['’]t) hesitate to (?:reach out|contact|ask|get in touch)\b/gi },
  { cat: 'filler', re: /\bwhen it comes to\b/gi },
  { cat: 'filler', re: /\bat the end of the day\b/gi },
  {
    cat: 'filler',
    re: /\bplays? an? (?:crucial|vital|pivotal|key|significant|critical|major|important|central|essential|fundamental|instrumental|integral) role\b/gi,
  },
  { cat: 'filler', re: /\b(?:is|are|was|were|stands as|serves as|remains)\s+(?:a |an )?(?:true |clear |powerful |living |real )?testament to\b/gi },
  { cat: 'filler', re: /\bnavigat(?:e|es|ed|ing) (?:the |these )?(?:complexities|intricacies|challenges|nuances)\b/gi },
  { cat: 'filler', re: /\blet['’]?s (?:dive|delve)\b/gi },
  { cat: 'filler', re: /\b(?:dive|dives|diving) (?:deep |deeper )?into\b|\bdeep dive\b/gi },
  { cat: 'filler', re: /\bunlock(?:s|ing)? the (?:full )?potential\b|\bharness(?:es|ing)? the (?:full )?power\b/gi },

  {
    cat: 'transition',
    start: true,
    re: /\b(?:moreover|furthermore|additionally|in addition|consequently|therefore|thus|hence|nevertheless|nonetheless|subsequently|accordingly|notably|importantly|interestingly|indeed|essentially|undoubtedly|conversely)\b,?/gi,
  },
  { cat: 'wrapup', start: true, re: /\b(?:in conclusion|in summary|to summari[sz]e|in closing|ultimately|to conclude)\b,?/gi },

  {
    cat: 'formula',
    re: /\bnot (?:only|just)\b[^.!?\n]{1,120}?\bbut(?: also)?\b/gi,
  },
  {
    cat: 'formula',
    re: /(?:\b(?:is|was|are)(?: not|n['’]t)|['’]s not|['’]re not)\s+(?:just|only|merely|simply)\b[^.!?\n]{1,80}?(?:[;—–,]|\s-\s)\s*(?:it['’]s|it is|they['’]re|they are|this is|it was|but)\b/gi,
  },
  { cat: 'formula', re: /\bwhether you['’]re an? [^,.!?\n]{1,40}? or\b/gi },
  { cat: 'formula', re: /\bin a world where\b|\bimagine a world\b/gi },
  { cat: 'formula', re: /\bthe (?:key|real|main) takeaway\b/gi },

  {
    cat: 'wordy',
    re: /\bin order to\b|\bdue to the fact that\b|\bin the event that\b|\bat this point in time\b|\bfor the purpose of\b|\b(?:with|in) regards? to\b|\bprior to\b|\bthe (?:vast )?majority of\b|\ba (?:wide|broad|vast|diverse) (?:range|array|variety|spectrum) of\b|\ban? (?:myriad|plethora|multitude|abundance) of\b|\b(?:is|are) able to\b|\b(?:has|have) the ability to\b|\bmake use of\b|\ba (?:large|significant|substantial) (?:number|amount) of\b/gi,
  },
  {
    cat: 'intensifier',
    re: /\b(?:truly|incredibly|remarkably|undeniably|unquestionably|profoundly|exceptionally|immensely|tremendously)\b/gi,
  },
  { cat: 'dash', re: /—|(?<=\s)--(?=\s)|(?<=\s)–(?=\s)/g },
  { cat: 'buzzword', re: new RegExp(`\\b(?:${BUZZWORDS.join('|')})\\b`, 'gi') },
];

function atSentenceStart(text, index) {
  const before = text.slice(Math.max(0, index - 60), index);
  if (index <= 60 && /^[\s“"'(]*$/.test(before)) return true;
  return /(?:[.!?]["'”’)\]]*\s+|\n[ \t]*(?:[-*•+][ \t]+|\d{1,3}[.)][ \t]+|>[ \t]*)?)[“"'(]?$/.test(before);
}

function overlaps(start, end, ranges) {
  return ranges.some(([s, e]) => start < e && end > s);
}

function sentenceLengths(text) {
  const lengths = [];
  for (const line of text.split(/\n+/)) {
    if (/^\s*#/.test(line)) continue;
    const body = line.replace(/^\s*(?:[-*•+]\s+|\d{1,3}[.)]\s+|>\s*)/, '');
    for (const s of splitSentences(body)) {
      const n = countWords(s);
      if (n >= 3) lengths.push(n);
    }
  }
  return lengths;
}

/** Sentence-length spread. A low coefficient of variation reads as monotonous. */
export function rhythm(text) {
  const lengths = sentenceLengths(text);
  if (lengths.length < 4) return null;
  const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
  const sd = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length);
  return { count: lengths.length, mean, sd, cv: sd / mean, min: Math.min(...lengths), max: Math.max(...lengths) };
}

const CONTRACTED =
  /\b(?:\w+n['’]t|(?:i|you|we|they)['’](?:re|ve|ll|d|m)|(?:it|that|there|here|he|she|what|who|let)['’]s|(?:he|she|it)['’](?:ll|d))\b/gi;
const UNCONTRACTED =
  /\b(?:(?:do|does|did|is|are|was|were|have|has|had|would|should|could|will) not|cannot|(?:it|that|there|here|he|she) is(?=\s+[a-z])|(?:you|we|they) are(?=\s+[a-z])|i am(?=\s+[a-z])|(?:i|you|we|they) will(?=\s+[a-z]))\b/gi;

function countMatches(re, text) {
  re.lastIndex = 0;
  return (text.match(re) ?? []).length;
}

/** Combines habit density, rhythm and contraction use into a 0–100 score. */
export function robotScore({ words, weighted, rhythm: r, contractions }) {
  if (words < 25) return null;
  const density = (weighted / words) * 100;
  let score = 100 * (1 - Math.exp(-density / 3.2));
  if (r) {
    if (r.cv < 0.3) score += 8;
    else if (r.cv < 0.4) score += 4;
    else if (r.cv > 0.65) score -= 6;
  }
  const chances = contractions.used + contractions.missed;
  if (chances >= 3) {
    const rate = contractions.used / chances;
    if (rate < 0.2) score += 6;
    else if (rate > 0.6) score -= 4;
  }
  return Math.round(Math.min(100, Math.max(0, score)));
}

export function verdict(score) {
  if (score == null) return 'Too short to score';
  if (score < 25) return 'Reads human';
  if (score < 50) return 'Mostly natural';
  if (score < 75) return 'Some robotic habits';
  return 'Sounds like AI';
}

/**
 * Finds AI writing habits in `text`.
 * @returns {{words: number, total: number, score: number|null, ranges: {start: number, end: number, cat: string, text: string}[],
 *   categories: Record<string, {count: number, examples: [string, number][]}>, rhythm: object|null,
 *   contractions: {used: number, missed: number}}}
 */
export function analyze(text) {
  const words = countWords(text);
  const masked = maskedRanges(text);
  const found = [];
  for (const p of PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    while ((m = p.re.exec(text))) {
      if (!m[0]) {
        p.re.lastIndex++;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      if (p.start && !atSentenceStart(text, start)) continue;
      if (overlaps(start, end, masked)) continue;
      found.push({ start, end, cat: p.cat });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const ranges = [];
  let lastEnd = -1;
  for (const f of found) {
    if (f.start >= lastEnd) {
      ranges.push({ ...f, text: text.slice(f.start, f.end) });
      lastEnd = f.end;
    }
  }

  const categories = {};
  for (const r of ranges) {
    const c = (categories[r.cat] ??= { count: 0, examples: new Map() });
    c.count++;
    const key = r.text.toLowerCase().replace(/\s+/g, ' ').replace(/[,.!?:;]+$/, '').trim();
    c.examples.set(key, (c.examples.get(key) ?? 0) + 1);
  }
  for (const c of Object.values(categories)) c.examples = [...c.examples].sort((a, b) => b[1] - a[1]);

  const weighted = ranges.reduce((sum, r) => sum + CATEGORIES[r.cat].weight, 0);
  const r = rhythm(text);
  const contractions = { used: countMatches(CONTRACTED, text), missed: countMatches(UNCONTRACTED, text) };
  return {
    words,
    total: ranges.length,
    ranges,
    categories,
    rhythm: r,
    contractions,
    score: robotScore({ words, weighted, rhythm: r, contractions }),
  };
}
