// Word-level diff for the Changes view.

import { words } from './text.js';

const TOKEN_RE = /\s+|[\p{L}\p{N}]+(?:['’][\p{L}]+)*|[^\s\p{L}\p{N}]/gu;
const MAX_CELLS = 4_000_000;

export function tokenize(text) {
  return text.match(TOKEN_RE) ?? [];
}

/**
 * Compares two texts word by word.
 * Joining the `eq` and `del` parts gives back `a`; joining `eq` and `ins` gives `b`.
 * @returns {{type: 'eq'|'del'|'ins', text: string}[]}
 */
export function diffTexts(a, b) {
  const A = tokenize(a);
  const B = tokenize(b);
  if (A.length * B.length <= MAX_CELLS) return tidy(diffTokens(A, B));
  // Too big to compare in one go: pair up paragraphs first, then compare each pair.
  const pa = chunks(a);
  const pb = chunks(b);
  const ops = [];
  for (const [i, j] of alignChunks(pa, pb)) {
    if (i == null) ops.push({ type: 'ins', text: pb[j] });
    else if (j == null) ops.push({ type: 'del', text: pa[i] });
    else ops.push(...diffTokens(tokenize(pa[i]), tokenize(pb[j])));
  }
  return tidy(ops);
}

/** Longest-common-subsequence diff over two token lists. */
function diffTokens(A, B) {
  const ops = [];
  let start = 0;
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length;
  let endB = B.length;
  while (endA > start && endB > start && A[endA - 1] === B[endB - 1]) {
    endA--;
    endB--;
  }
  for (let k = 0; k < start; k++) ops.push({ type: 'eq', text: A[k] });

  const ids = new Map();
  const id = (t) => {
    let v = ids.get(t);
    if (v === undefined) ids.set(t, (v = ids.size));
    return v;
  };
  const a = Int32Array.from(A.slice(start, endA), id);
  const b = Int32Array.from(B.slice(start, endB), id);
  const n = a.length;
  const m = b.length;

  if (n && m && (n + 1) * (m + 1) > MAX_CELLS) {
    ops.push({ type: 'del', text: A.slice(start, endA).join('') }, { type: 'ins', text: B.slice(start, endB).join('') });
  } else {
    const w = m + 1;
    const dp = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        ops.push({ type: 'eq', text: A[start + i] });
        i++;
        j++;
      } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
        ops.push({ type: 'del', text: A[start + i++] });
      } else {
        ops.push({ type: 'ins', text: B[start + j++] });
      }
    }
    while (i < n) ops.push({ type: 'del', text: A[start + i++] });
    while (j < m) ops.push({ type: 'ins', text: B[start + j++] });
  }

  for (let k = endA; k < A.length; k++) ops.push({ type: 'eq', text: A[k] });
  return ops;
}

/** Paragraphs, each with the blank lines that follow it. */
function chunks(text) {
  const parts = text.split(/(\n[ \t]*\n\s*)/);
  const out = [];
  for (let i = 0; i < parts.length; i += 2) {
    const chunk = parts[i] + (parts[i + 1] ?? '');
    if (chunk) out.push(chunk);
  }
  return out;
}

function similarity(x, y) {
  if (!x.size || !y.size) return 0;
  const [small, big] = x.size < y.size ? [x, y] : [y, x];
  let common = 0;
  for (const w of small) if (big.has(w)) common++;
  return common / (x.size + y.size - common);
}

/** Pairs up similar paragraphs in order. Unpaired ones come back as [i, null] or [null, j]. */
function alignChunks(A, B) {
  const sa = A.map((t) => new Set(words(t.toLowerCase())));
  const sb = B.map((t) => new Set(words(t.toLowerCase())));
  const n = A.length;
  const m = B.length;
  const w = m + 1;
  const sim = new Float64Array(n * m);
  const best = new Float64Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = similarity(sa[i], sb[j]);
      sim[i * m + j] = s;
      let v = Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
      if (s >= 0.2) v = Math.max(v, best[(i + 1) * w + j + 1] + s);
      best[i * w + j] = v;
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const s = sim[i * m + j];
    if (s >= 0.2 && best[i * w + j] === best[(i + 1) * w + j + 1] + s) pairs.push([i++, j++]);
    else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) pairs.push([i++, null]);
    else pairs.push([null, j++]);
  }
  while (i < n) pairs.push([i++, null]);
  while (j < m) pairs.push([null, j++]);
  return pairs;
}

/**
 * Makes the diff readable: short unchanged bits between two changes join the
 * change, each run of changes becomes one deletion and one insertion, and
 * spaces both sides share move outside the change.
 */
function tidy(ops) {
  const merged = [];
  const add = (list, op) => {
    if (!op.text) return;
    const last = list[list.length - 1];
    if (last && last.type === op.type) last.text += op.text;
    else list.push({ type: op.type, text: op.text });
  };
  for (const op of ops) add(merged, op);

  // A lone cut or addition that begins with the unchanged text after it can
  // slide left past that text. "itself" + cut ".\n\nI hope this helps" + kept "."
  // reads better as "itself." + cut "\n\nI hope this helps.". Both sides rebuild the same.
  const segs = [];
  for (let k = 0; k < merged.length; k++) {
    const s = merged[k];
    const next = merged[k + 1];
    const alone = k === 0 || merged[k - 1].type === 'eq';
    if (s.type !== 'eq' && alone && next?.type === 'eq' && s.text.length > next.text.length && s.text.startsWith(next.text)) {
      add(segs, { type: 'eq', text: next.text });
      add(segs, { type: s.type, text: s.text.slice(next.text.length) + next.text });
      k++;
    } else {
      add(segs, s);
    }
  }

  const folded = [];
  segs.forEach((s, k) => {
    const between = k > 0 && k < segs.length - 1;
    const small = !s.text.includes('\n') && (s.text.trim() === '' || s.text.trim().length <= 3);
    if (s.type === 'eq' && between && small) folded.push({ type: 'del', text: s.text }, { type: 'ins', text: s.text });
    else folded.push(s);
  });

  const out = [];
  const pushEq = (text) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.type === 'eq') last.text += text;
    else out.push({ type: 'eq', text });
  };
  let del = '';
  let ins = '';
  const flush = () => {
    if (!del && !ins) return;
    let lead = 0;
    while (lead < del.length && lead < ins.length && del[lead] === ins[lead] && /\s/.test(del[lead])) lead++;
    pushEq(del.slice(0, lead));
    del = del.slice(lead);
    ins = ins.slice(lead);
    let trail = 0;
    while (
      trail < del.length &&
      trail < ins.length &&
      del[del.length - 1 - trail] === ins[ins.length - 1 - trail] &&
      /\s/.test(del[del.length - 1 - trail])
    ) {
      trail++;
    }
    const tail = del.slice(del.length - trail);
    if (trail) {
      del = del.slice(0, -trail);
      ins = ins.slice(0, -trail);
    }
    if (del) out.push({ type: 'del', text: del });
    if (ins) out.push({ type: 'ins', text: ins });
    pushEq(tail);
    del = '';
    ins = '';
  };
  for (const s of folded) {
    if (s.type === 'eq') {
      flush();
      pushEq(s.text);
    } else if (s.type === 'del') del += s.text;
    else ins += s.text;
  }
  flush();
  return out;
}

/** How many separate places changed. */
export function countChanges(segments) {
  let n = 0;
  segments.forEach((s, i) => {
    if (s.type !== 'eq' && (i === 0 || segments[i - 1].type === 'eq')) n++;
  });
  return n;
}
