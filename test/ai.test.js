import assert from 'node:assert/strict';
import test from 'node:test';

import { cleanOutput, describeError, isCancel, isPermanentError, runSample, streamingView } from '../js/ai.js';
import { buildPrompt } from '../js/prompt.js';

const prompt = buildPrompt({ text: 'Moreover, it rained.' });

test('runSample passes the tier, streams the whole text and skips the cache for a new version', async () => {
  const calls = [];
  const sample = async (input, options) => {
    calls.push({ input, options });
    options.onText({ text: 'It', delta: 'It' });
    options.onText({ text: 'It rained.', delta: ' rained.' });
    return { text: 'It rained.', truncated: false, modelTierApplied: options.modelTier };
  };
  const seen = [];
  const res = await runSample(sample, prompt, { tier: 'quick', onText: (t) => seen.push(t) });
  assert.deepEqual(res, { text: 'It rained.', truncated: false });
  assert.deepEqual(seen, ['It', 'It rained.']);
  assert.equal(calls[0].input, prompt.combined);
  assert.equal(calls[0].options.modelTier, 'quick');
  assert.ok(!('cache' in calls[0].options));
  assert.ok(!('model' in calls[0].options) && !('effort' in calls[0].options));

  await runSample(sample, prompt, { fresh: true, tier: 'bogus' });
  assert.equal(calls[1].options.cache, false);
  assert.equal(calls[1].options.modelTier, 'default');
});

test('sample error codes map to the right handling', () => {
  for (const code of ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']) {
    assert.ok(isPermanentError({ code }), code);
  }
  for (const code of ['rate_limited', 'refused', 'upstream_error', 'cancelled']) assert.ok(!isPermanentError({ code }), code);
  assert.equal(describeError({ code: 'cancelled' }), null);
  assert.match(describeError({ code: 'rate_limited', reason: 'usage_limit' }), /usage limit/);
  assert.match(describeError({ code: 'rate_limited' }), /Wait a moment/);
  assert.match(describeError({ code: 'prompt_too_large' }), /too long/);
  assert.match(describeError({ code: 'something_new' }), /.+/);
});

test('errors that carry their own message keep it, and Stop is silent', () => {
  assert.equal(describeError({ code: 'http', userMessage: 'Your Gemini API key was rejected.' }), 'Your Gemini API key was rejected.');
  assert.equal(describeError({ code: 'empty_completion' }, 'Gemini'), 'Gemini came back with nothing. Try again, or try a shorter piece.');
  const abort = new DOMException('The operation was aborted.', 'AbortError');
  assert.ok(isCancel(abort));
  assert.equal(describeError(abort), null);
  assert.ok(!isCancel(new TypeError('Failed to fetch')));
});

test('cleanOutput strips wrappers a model sometimes adds', () => {
  assert.equal(cleanOutput('<text>\nIt rained.\n</text>'), 'It rained.');
  assert.equal(cleanOutput("Here's the rewritten text:\n\nIt rained."), 'It rained.');
  assert.equal(cleanOutput('```\nIt rained.\n```'), 'It rained.');
  assert.equal(cleanOutput('"It rained."'), 'It rained.');
  assert.equal(cleanOutput('"It rained."', '"Moreover, it rained."'), '"It rained."');
  assert.equal(cleanOutput("Here's the plan:\nGo.", "Here's the plan:\nGo now."), "Here's the plan:\nGo.");
  assert.equal(streamingView('<text>\nIt ra'), 'It ra');
});
