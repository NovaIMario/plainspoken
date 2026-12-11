import assert from 'node:assert/strict';
import test from 'node:test';

import { EXAMPLE } from '../js/example.js';
import { STRENGTHS, TONES, humanize, isIndependentClause } from '../js/humanize.js';
import { analyze } from '../js/tells.js';
import { splitSentences } from '../js/text.js';

const run = (text, options) => humanize(text, options).text;
const ALL_OPTIONS = TONES.flatMap((tone) => STRENGTHS.map((strength) => ({ tone, strength })));

test('the example loses its chatbot wrapper, filler and buzzwords', () => {
  const out = run(EXAMPLE);
  for (const gone of [
    'Certainly',
    "Here's a short piece",
    'I hope this helps',
    "Let me know if you'd like",
    'It is important to note',
    'myriad',
    'leverage',
    'cutting-edge',
    'seamlessly',
    'testament',
    'Moreover',
    'Furthermore',
    'In conclusion',
    '—',
    ';',
  ]) {
    assert.ok(!out.includes(gone), `still has "${gone}":\n${out}`);
  }
  assert.match(out, /^(?:Today, r|These days, r|R)emote work has become/);
  assert.equal(out.split(/\n\s*\n/).length, 2, 'two body paragraphs remain');
});

test('the rewrite scores better than the original on every setting', () => {
  const before = analyze(EXAMPLE).score;
  assert.ok(before >= 75, `example should read as AI, got ${before}`);
  for (const options of ALL_OPTIONS) {
    const after = analyze(run(EXAMPLE, options)).score;
    assert.ok(after < before - 40, `${options.tone}/${options.strength}: ${before} -> ${after}`);
  }
});

test('wordy phrases get shorter, in the right verb form', () => {
  assert.equal(run('We need to act in order to win.'), 'We need to act to win.');
  assert.equal(run('They utilized the data.'), 'They used the data.');
  assert.equal(run('She is utilizing every tool.', { tone: 'professional' }), 'She is using every tool.');
  assert.equal(run('Call us prior to the meeting.'), 'Call us before the meeting.');
  assert.equal(run('This happened due to the fact that we were late.', { tone: 'professional' }), 'This happened because we were late.');
  assert.equal(run('The team delved into the numbers.'), run('The team delved into the numbers.'));
  assert.match(run('The team delved into the numbers.'), /^The team (dug|looked) into the numbers\.$/);
  assert.match(run('The majority of the staff agreed.'), /^Most of the staff agreed\.$/);
});

test('openers are cut or swapped and the sentence is recapitalized', () => {
  assert.equal(run('It is important to note that prices rose.', { tone: 'professional' }), 'Prices rose.');
  assert.equal(run('Needless to say, the plan failed.'), 'The plan failed.');
  assert.match(run('Moreover, the plan failed.', { tone: 'professional' }), /^(Also, the plan failed\.|The plan failed\.)$/);
  assert.match(run('In conclusion, the plan failed.', { tone: 'professional' }), /^(In short, the plan failed\.|The plan failed\.)$/);
  assert.match(run('Firstly, check the oil.'), /^First, check the oil\.$/);
});

test('light strength leaves stock transitions alone, medium changes them', () => {
  assert.equal(run('Moreover, the plan failed.', { strength: 'light', tone: 'professional' }), 'Moreover, the plan failed.');
  assert.notEqual(run('Moreover, the plan failed.', { strength: 'medium' }), 'Moreover, the plan failed.');
});

test('em dashes become ordinary punctuation', () => {
  const two = run('This shift is not merely a trend — it is a fundamental change in how we work.', { tone: 'professional' });
  assert.ok(!two.includes('—'), two);
  assert.match(two, /trend\. It is a fundamental change/);

  const aside = run('The results — which surprised everyone — were published today.', { tone: 'professional' });
  assert.equal(aside, 'The results, which surprised everyone, were published today.');

  const dialogue = '— Where are you going?';
  assert.equal(run(dialogue), dialogue, 'a dash at the edge is left alone');
});

test('a lone semicolon between two full sentences becomes a full stop', () => {
  const out = run('The rollout was slow and messy at first; the team learned a great deal from it.', { tone: 'professional' });
  assert.equal(out, 'The rollout was slow and messy at first. The team learned a great deal from it.');
  const list = 'Bring: tea; milk; sugar.';
  assert.equal(run(list), list, 'semicolon lists stay');
});

test('very long sentences split at a joining "and" on strong', () => {
  const long =
    'The committee reviewed every proposal that was submitted during the spring funding round over several weeks, and the members agreed that the strongest applications came from small community groups in rural areas.';
  const out = run(long, { strength: 'strong', tone: 'professional' });
  assert.equal(splitSentences(out).length, 2, out);
  assert.match(out, /funding round over several weeks\. The members agreed/);
});

test('contractions follow the tone', () => {
  const text = 'It is late and we do not have the key, so we are going home.';
  assert.equal(run(text, { tone: 'casual' }), "It's late and we don't have the key, so we're going home.");
  assert.equal(run(text, { tone: 'professional', strength: 'light' }), text);
  const pro = run(text, { tone: 'professional', strength: 'medium' });
  assert.ok(!/\b(?:It's|we're)\b/.test(pro), `professional keeps pronoun forms: ${pro}`);
});

test('contractions match curly apostrophes in curly text', () => {
  const out = run('It’s clear that we do not know. It is late.', { tone: 'casual' });
  assert.equal(out, 'It’s clear that we don’t know. It’s late.');
});

test('quotes, links, email addresses and code are not touched', () => {
  const text =
    'In order to win, read "We will utilize every tool in order to win" at https://example.com/utilize-in-order-to or mail utilize@example.com, then run `utilize --in-order-to`.';
  const out = run(text);
  assert.ok(out.startsWith('To win, read'), out);
  assert.ok(out.includes('"We will utilize every tool in order to win"'));
  assert.ok(out.includes('https://example.com/utilize-in-order-to'));
  assert.ok(out.includes('utilize@example.com'));
  assert.ok(out.includes('`utilize --in-order-to`'));

  const fenced = 'Use this:\n\n```\nutilize(in_order_to)\n```\n\nIt is crucial.';
  assert.ok(run(fenced).includes('```\nutilize(in_order_to)\n```'));
});

test('names and emphasis are left alone', () => {
  assert.equal(run('We met at Crucial Labs on Tuesday.'), 'We met at Crucial Labs on Tuesday.');
  assert.equal(run('This is CRUCIAL for us.'), 'This is CRUCIAL for us.');
  assert.equal(run('The foster parents were thrilled.'), 'The foster parents were thrilled.');
  assert.equal(run('He checked her vital signs.'), 'He checked her vital signs.');
});

test('headings and list markers survive', () => {
  const text = '## In order to win\n\n- Utilize the tools.\n- Leverage the data.\n1. Commence the test.';
  const out = run(text, { tone: 'professional' });
  const lines = out.split('\n');
  assert.equal(lines[0], '## In order to win');
  assert.equal(lines[2], '- Use the tools.');
  assert.match(lines[3], /^- (Use|Draw on) the data\.$/);
  assert.match(lines[4], /^1\. (Start|Begin) the test\.$/);
});

test('a plain email sign-off is kept, chatbot sign-offs go', () => {
  const email = 'Hi Sam,\n\nThe report is attached.\n\nLet me know if you have any questions.';
  assert.equal(run(email), email);
  const bot = 'The report is attached.\n\nI hope this helps! Feel free to ask if you need anything else.';
  assert.equal(run(bot), 'The report is attached.');
});

test('a and an follow the new word', () => {
  assert.match(run('It was a crucial step.'), /^It was (an important|a key) step\.$/);
  assert.match(run('This is an innovative idea.'), /^This is (a new|a fresh|a clever) idea\.$/);
});

test('the same input gives the same output, and versions differ', () => {
  assert.equal(run(EXAMPLE), run(EXAMPLE));
  const versions = new Set([0, 1, 2, 3, 4].map((variant) => run(EXAMPLE, { variant })));
  assert.ok(versions.size >= 3, `only ${versions.size} distinct versions`);
});

test('editing one sentence leaves the wording of the others alone', () => {
  const a = run('Moreover, prices rose. Furthermore, wages fell. Additionally, rents climbed.');
  const b = run('Moreover, prices rose sharply. Furthermore, wages fell. Additionally, rents climbed.');
  assert.equal(a.split('. ').slice(1).join('. '), b.split('. ').slice(1).join('. '));
});

test('nothing leaks: no markers, no placeholders, no stray spacing', () => {
  const samples = [
    EXAMPLE,
    'Certainly!\n\nIn today’s ever-evolving digital landscape, it is crucial to leverage robust tools — and to foster a culture of innovation; this is paramount.',
    'Absolutely! Here is the revised text:\n\n"Quoted" text — with a dash — and `code`; then (a parenthetical) moreover.',
    'Overall, the realm of possibilities is vast. Furthermore, it is worth noting that we can harness AI to unlock new opportunities.',
    'Short.',
    '',
    '   \n\n  ',
  ];
  for (const sample of samples) {
    for (const options of ALL_OPTIONS) {
      for (const variant of [0, 1]) {
        const out = run(sample, { ...options, variant });
        assert.ok(!/[\u0001-]/.test(out), `marker leaked: ${JSON.stringify(out)}`);
        assert.ok(!/ {2}| ,| \.|,,|\.,|,\./.test(out), `bad spacing: ${JSON.stringify(out)}`);
        assert.ok(!/(^|[.!?]\s+)\p{Ll}/u.test(out.replace(/`[^`]*`/g, '')), `lowercase sentence start: ${JSON.stringify(out)}`);
      }
    }
  }
});

test('isIndependentClause tells clauses from fragments', () => {
  assert.ok(isIndependentClause('it is a fundamental change'));
  assert.ok(isIndependentClause('the team learned a lot'));
  assert.ok(isIndependentClause('this matters a lot'));
  assert.ok(isIndependentClause('these are the results'));
  assert.ok(isIndependentClause('the needs of the team were clear'));
  assert.ok(!isIndependentClause('a fundamental change in how we work'));
  assert.ok(!isIndependentClause('the needs of the team'));
  assert.ok(!isIndependentClause('not really'));
});
