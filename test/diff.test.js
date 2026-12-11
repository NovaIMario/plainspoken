import assert from 'node:assert/strict';
import test from 'node:test';

import { countChanges, diffTexts, tokenize } from '../js/diff.js';
import { EXAMPLE } from '../js/example.js';
import { humanize } from '../js/humanize.js';
import { makeRng } from '../js/text.js';

function check(a, b) {
  const segs = diffTexts(a, b);
  const join = (types) => segs.filter((s) => types.includes(s.type)).map((s) => s.text).join('');
  assert.equal(join(['eq', 'del']), a, 'eq + del rebuilds the original');
  assert.equal(join(['eq', 'ins']), b, 'eq + ins rebuilds the rewrite');
  segs.forEach((s, i) => {
    assert.ok(s.text.length > 0, 'no empty parts');
    if (i > 0) assert.notEqual(s.type, segs[i - 1].type, 'neighbours differ in type');
    if (s.type === 'ins' && i > 0) assert.notEqual(segs[i - 1].type, 'ins');
    if (s.type === 'del' && i < segs.length - 1) assert.notEqual(segs[i + 1].type, 'del');
  });
  // A deletion never comes straight after an insertion.
  segs.forEach((s, i) => {
    if (s.type === 'del' && i > 0) assert.notEqual(segs[i - 1].type, 'ins');
  });
  return segs;
}

test('identical texts are one unchanged part', () => {
  assert.deepEqual(diffTexts('Same text.', 'Same text.'), [{ type: 'eq', text: 'Same text.' }]);
  assert.deepEqual(diffTexts('', ''), []);
});

test('a phrase swap reads as one change', () => {
  const segs = check('It offers a myriad of benefits today.', 'It offers lots of benefits today.');
  assert.deepEqual(
    segs.filter((s) => s.type !== 'eq'),
    [
      { type: 'del', text: 'a myriad' },
      { type: 'ins', text: 'lots' },
    ],
  );
  assert.equal(countChanges(segs), 1);
});

test('the example and its rewrite rebuild exactly', () => {
  const segs = check(EXAMPLE, humanize(EXAMPLE).text);
  assert.ok(countChanges(segs) > 10);
  assert.equal(segs[0].type, 'del', 'the chatbot opener shows as cut');
});

test('a cut sign-off keeps the full stop with the sentence before it', () => {
  const segs = check('The cat sat.\n\nI hope this helps.', 'A cat sat.');
  assert.deepEqual(segs.at(-1), { type: 'del', text: '\n\nI hope this helps.' });
  assert.ok(segs.at(-2).text.endsWith('sat.'), JSON.stringify(segs));
});

test('additions and deletions at the edges', () => {
  check('', 'All new.');
  check('All gone.', '');
  check('Middle.', 'Start. Middle. End.');
});

test('random edits always rebuild both sides', () => {
  const rng = makeRng(42);
  const vocab = ['the', 'cat', 'sat', 'on', 'a', 'mat', ',', '.', 'quietly', 'and', '\n\n', 'it', "it's", 'rain'];
  const make = (n) =>
    Array.from({ length: n }, () => vocab[Math.floor(rng() * vocab.length)])
      .join(' ')
      .replace(/ ([,.])/g, '$1');
  for (let i = 0; i < 200; i++) check(make(Math.floor(rng() * 30)), make(Math.floor(rng() * 30)));
});

test('very long texts fall back to pairing paragraphs and still rebuild', () => {
  const para = (i) => `Paragraph ${i} talks about remote work and the many ways teams adapt to it over time.`;
  const a = Array.from({ length: 400 }, (_, i) => para(i)).join('\n\n');
  const b = Array.from({ length: 400 }, (_, i) => (i % 7 === 0 ? para(i).replace('many', 'countless') : para(i)))
    .filter((_, i) => i !== 5)
    .join('\n\n');
  assert.ok(tokenize(a).length * tokenize(b).length > 4_000_000, 'big enough for the fallback');
  const segs = check(a, b);
  assert.ok(countChanges(segs) >= 57);
});
