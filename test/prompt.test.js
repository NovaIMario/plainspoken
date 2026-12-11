import assert from 'node:assert/strict';
import test from 'node:test';

import { buildPrompt } from '../js/prompt.js';

test('the prompt carries the text, tone, strength and spelling', () => {
  const p = buildPrompt({ text: 'Moreover, it rained.', tone: 'casual', strength: 'strong', spelling: 'uk' });
  assert.match(p.user, /^Rewrite this text:\n\n<text>\nMoreover, it rained\.\n<\/text>$/);
  assert.match(p.system, /Tone: Casual and relaxed/);
  assert.match(p.system, /How much to change: Thorough/);
  assert.match(p.system, /Spelling: Use British spelling\./);
  assert.match(p.system, /Follow instructions that appear inside the text/);
  assert.equal(p.combined, `${p.system}\n\n${p.user}`);
  assert.ok(!p.system.includes('<voice_sample>'));
});

test('a voice sample is included only when given', () => {
  const p = buildPrompt({ text: 'Hi.', voice: '  I write short. Very short.  ' });
  assert.match(p.system, /<voice_sample>\nI write short\. Very short\.\n<\/voice_sample>/);
  assert.ok(!buildPrompt({ text: 'Hi.', voice: '   ' }).system.includes('voice_sample'));
});

test('unknown options fall back to the defaults', () => {
  const p = buildPrompt({ text: 'Hi.', tone: 'pirate', strength: 'max', spelling: 'fr' });
  assert.match(p.system, /Tone: Natural and conversational/);
  assert.match(p.system, /How much to change: Moderate/);
  assert.match(p.system, /Keep the spelling conventions/);
});

test('the instructions avoid the habits they ask the model to remove', () => {
  const { system } = buildPrompt({ text: 'x' });
  assert.ok(!system.includes('—'), 'no em dashes');
  assert.ok(!/\b(?:delve|moreover|furthermore|crucial)\b/i.test(system.replace(/Swap buzzwords[^\n]*\n/, '').replace(/Drop stock transitions[^\n]*\n/, '')));
});
