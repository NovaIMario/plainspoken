import assert from 'node:assert/strict';
import test from 'node:test';

import { EXAMPLE } from '../js/example.js';
import { humanize } from '../js/humanize.js';
import { CATEGORIES, analyze, rhythm, verdict } from '../js/tells.js';

const HUMAN =
  'I moved to Leeds in March. The flat was cold, the landlord vanished for weeks, and the boiler made a noise like a tractor. Still, I liked it. My neighbour Sam taught me to make proper gravy, which I had somehow never learned. We would sit on the back step and argue about football until the streetlights came on. I miss that step more than the flat.';

test('the chatbot example scores as AI and names its habits', () => {
  const a = analyze(EXAMPLE);
  assert.ok(a.score >= 75, `score ${a.score}`);
  assert.equal(verdict(a.score), 'Sounds like AI');
  for (const cat of ['chatbot', 'filler', 'buzzword', 'transition', 'wrapup', 'formula']) {
    assert.ok(a.categories[cat]?.count > 0, `expected ${cat}`);
  }
  const chatbot = a.categories.chatbot.examples.map(([t]) => t);
  assert.ok(chatbot.includes('certainly'));
  assert.ok(chatbot.includes('i hope this helps'));
});

test('ordinary human writing scores low', () => {
  const a = analyze(HUMAN);
  assert.ok(a.score < 25, `score ${a.score}`);
  assert.equal(verdict(a.score), 'Reads human');
});

test('the rewrite scores lower than the original', () => {
  assert.ok(analyze(humanize(EXAMPLE).text).score < analyze(EXAMPLE).score - 40);
});

test('ranges are sorted, separate and point at the matched text', () => {
  const a = analyze(EXAMPLE);
  let last = -1;
  for (const r of a.ranges) {
    assert.ok(r.start >= last, 'sorted without overlap');
    assert.equal(EXAMPLE.slice(r.start, r.end), r.text);
    assert.ok(CATEGORIES[r.cat]);
    last = r.end;
  }
  assert.equal(a.total, a.ranges.length);
});

test('code, links and email addresses are not flagged', () => {
  const text =
    'Our docs live at https://example.com/delve/leverage-robust and the helper is `leverage_robust()`. Write to delve@example.com with questions about the API, the pricing, the limits and anything else you need to know before launch.';
  const a = analyze(text);
  assert.equal(a.total, 0, JSON.stringify(a.ranges));
});

test('transitions count only at the start of a sentence', () => {
  const a = analyze('Moreover, it rained.');
  assert.equal(a.categories.transition?.count, 1);
  const b = analyze('It rained, and moreover it was cold.');
  assert.equal(b.categories.transition, undefined);
});

test('short texts are not scored', () => {
  assert.equal(analyze('Certainly! Here is a quick note.').score, null);
  assert.equal(verdict(null), 'Too short to score');
});

test('rhythm measures how even sentence lengths are', () => {
  const even = rhythm('One two three four five. One two three four five. One two three four five. One two three four five.');
  assert.ok(even.cv < 0.01);
  const varied = rhythm(
    'We stopped there. Then the rain came down for hours over the hills and the river rose until it reached the road. We waited inside. Nobody slept that night or the next one either, not even the dog.',
  );
  assert.ok(varied.cv > 0.6, `cv ${varied.cv}`);
  assert.equal(rhythm('Too short. Really.'), null);
});
