import assert from 'node:assert/strict';
import test from 'node:test';

import * as sdk from '@anthropic-ai/sdk';

import {
  FALLBACK_BETA,
  buildRequest,
  cleanOutput,
  describeError,
  estimateCost,
  isCancel,
  isPermanentError,
  runApi,
  runSample,
  streamingView,
} from '../js/claude.js';
import { buildPrompt } from '../js/prompt.js';

const prompt = buildPrompt({ text: 'Moreover, it rained.' });

function sse(events) {
  const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  const bytes = new TextEncoder().encode(body);
  return new ReadableStream({
    start(controller) {
      // Send it in small pieces, as a network would.
      for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.slice(i, i + 37));
      controller.close();
    },
  });
}

function messageEvents({ model = 'claude-opus-5-5', blocks = [['text', ['It ', 'rained.']]], stop = 'end_turn' } = {}) {
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1000, output_tokens: 1 },
      },
    },
  ];
  blocks.forEach(([kind, parts], index) => {
    if (kind === 'thinking') {
      events.push({ type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } });
      events.push({ type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: 'sig' } });
    } else {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
      for (const text of parts) events.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } });
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } });
  events.push({ type: 'message_stop' });
  return events;
}

function mockFetch(respond) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: String(url), headers, body });
    return respond({ url: String(url), headers, body, signal: init.signal });
  };
  return { fetch, calls };
}

const streamResponse = (events) =>
  new Response(sse(events), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': 'req_test' } });

test('Opus requests stream with effort, refusal fallback and browser access', async () => {
  const { fetch, calls } = mockFetch(() => streamResponse(messageEvents({ blocks: [['thinking'], ['text', ['It ', 'rained', '.']]] })));
  const seen = [];
  const res = await runApi({ sdk, apiKey: 'sk-test', model: 'claude-opus-5-5', effort: 'low', prompt, fetch, onText: (t) => seen.push(t) });

  assert.equal(res.text, 'It rained.');
  assert.deepEqual(seen, ['It ', 'It rained', 'It rained.']);
  assert.equal(res.truncated, false);
  assert.equal(res.model, 'claude-opus-5-5');
  assert.equal(res.cost, (1000 * 4 + 500 * 20) / 1e6);

  assert.equal(calls.length, 1);
  const { url, headers, body } = calls[0];
  assert.match(url, /^https:\/\/api\.anthropic\.com\/v1\/messages\b/);
  assert.equal(headers.get('authorization'), 'Bearer sk-test', 'SDK 1.x sends the key as a bearer token');
  assert.equal(headers.get('anthropic-version'), '2026-10-21');
  assert.equal(headers.get('anthropic-dangerous-direct-browser-access'), 'true');
  assert.ok(headers.get('anthropic-beta').split(',').includes(FALLBACK_BETA));
  assert.equal(body.model, 'claude-opus-5-5');
  assert.equal(body.max_tokens, 64000);
  assert.equal(body.stream, true);
  assert.deepEqual(body.output_config, { effort: 'low' });
  assert.equal(body.fallbacks, 'default');
  assert.equal(body.system, prompt.system);
  assert.deepEqual(body.messages, [{ role: 'user', content: prompt.user }]);
  for (const banned of ['temperature', 'top_p', 'top_k', 'thinking', 'betas']) assert.ok(!(banned in body), `no ${banned}`);
});

test('Haiku requests go without fallbacks or the beta header', async () => {
  const { fetch, calls } = mockFetch(() => streamResponse(messageEvents({ model: 'claude-haiku-5-5' })));
  const res = await runApi({ sdk, apiKey: 'sk-test', model: 'claude-haiku-5-5', effort: 'medium', prompt, fetch });
  assert.equal(res.text, 'It rained.');
  const { headers, body } = calls[0];
  assert.equal(headers.get('anthropic-beta'), null);
  assert.ok(!('fallbacks' in body));
  assert.equal(body.model, 'claude-haiku-5-5');
  assert.deepEqual(body.output_config, { effort: 'medium' });
});

test('Sonnet keeps the fallback, and unknown settings fall back to safe defaults', () => {
  const sonnet = buildRequest({ model: 'claude-sonnet-5-5', effort: 'high', prompt });
  assert.equal(sonnet.fallbacks, 'default');
  assert.deepEqual(sonnet.betas, [FALLBACK_BETA]);
  const odd = buildRequest({ model: 'gpt-9', effort: 'ludicrous', prompt });
  assert.equal(odd.model, 'claude-opus-5-5');
  assert.deepEqual(odd.output_config, { effort: 'low' });
});

test('text after a mid-answer fallback is joined to the part before it', async () => {
  const events = messageEvents({ blocks: [['text', ['It ']], ['text', ['rained.']]] });
  const { fetch } = mockFetch(() => streamResponse(events));
  const seen = [];
  const res = await runApi({ sdk, apiKey: 'k', model: 'claude-opus-5-5', effort: 'low', prompt, fetch, onText: (t) => seen.push(t) });
  assert.equal(res.text, 'It rained.');
  assert.equal(seen.at(-1), 'It rained.');
});

test('a refusal throws and keeps nothing', async () => {
  const { fetch } = mockFetch(() => streamResponse(messageEvents({ blocks: [['text', ['Partial']]], stop: 'refusal' })));
  await assert.rejects(
    runApi({ sdk, apiKey: 'k', model: 'claude-opus-5-5', effort: 'low', prompt, fetch }),
    (err) => err.code === 'refused' && /declined/.test(describeError(err)),
  );
});

test('a max_tokens stop is reported as cut short', async () => {
  const { fetch } = mockFetch(() => streamResponse(messageEvents({ stop: 'max_tokens' })));
  const res = await runApi({ sdk, apiKey: 'k', model: 'claude-opus-5-5', effort: 'low', prompt, fetch });
  assert.equal(res.truncated, true);
});

test('API errors turn into plain messages', async () => {
  const error = (status, type, message) =>
    mockFetch(
      () =>
        new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    ).fetch;
  const attempt = (fetch) => runApi({ sdk, apiKey: 'bad', model: 'claude-opus-5-5', effort: 'low', prompt, fetch }).then(
    () => assert.fail('should reject'),
    (err) => err,
  );

  const auth = await attempt(error(401, 'authentication_error', 'invalid x-api-key'));
  assert.equal(auth.status, 401);
  assert.match(describeError(auth), /API key was rejected/);

  const bad = await attempt(error(400, 'invalid_request_error', 'prompt is too long'));
  assert.match(describeError(bad), /prompt is too long/);
});

test('aborting stops the request quietly', async () => {
  const { fetch } = mockFetch(
    ({ signal }) =>
      new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      }),
  );
  const controller = new AbortController();
  const pending = runApi({ sdk, apiKey: 'k', model: 'claude-opus-5-5', effort: 'low', prompt, fetch, signal: controller.signal });
  setTimeout(() => controller.abort(), 20);
  await assert.rejects(pending, (err) => isCancel(err) && describeError(err) === null);
});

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

test('cleanOutput strips wrappers a model sometimes adds', () => {
  assert.equal(cleanOutput('<text>\nIt rained.\n</text>'), 'It rained.');
  assert.equal(cleanOutput("Here's the rewritten text:\n\nIt rained."), 'It rained.');
  assert.equal(cleanOutput('```\nIt rained.\n```'), 'It rained.');
  assert.equal(cleanOutput('"It rained."'), 'It rained.');
  assert.equal(cleanOutput('"It rained."', '"Moreover, it rained."'), '"It rained."');
  assert.equal(cleanOutput("Here's the plan:\nGo.", "Here's the plan:\nGo now."), "Here's the plan:\nGo.");
  assert.equal(streamingView('<text>\nIt ra'), 'It ra');
});

test('cost estimates use the model price', () => {
  assert.equal(estimateCost({ input_tokens: 1_000_000, output_tokens: 1_000_000 }, 'claude-haiku-5-5'), 0.6);
  assert.equal(estimateCost({ input_tokens: 500_000, cache_read_input_tokens: 500_000, output_tokens: 0 }, 'claude-sonnet-5-5'), 2);
});
