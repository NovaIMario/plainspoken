import assert from 'node:assert/strict';
import test from 'node:test';

import { describeError, isCancel } from '../js/ai.js';
import {
  DEFAULT_MODEL,
  FALLBACK_MODEL,
  MODELS,
  buildRequest,
  estimateCost,
  priceFor,
  readSse,
  runGemini,
} from '../js/gemini.js';
import { buildPrompt } from '../js/prompt.js';

const prompt = buildPrompt({ text: 'Moreover, it rained.' });
const near = (a, b) => Math.abs(a - b) < 1e-12;
const noWait = async () => {};

/** A body that arrives in awkward pieces, as a network would send it. */
function streamOf(text, size = 23) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}

// Gemini's server-sent events: one JSON chunk per event, CRLF line ends.
const sse = (chunks) => streamOf(chunks.map((c) => `data: ${JSON.stringify(c)}\r\n\r\n`).join(''));
const textChunk = (text, extra = {}) => ({ candidates: [{ content: { parts: [{ text }], role: 'model' }, index: 0, ...extra }] });
const USAGE = { promptTokenCount: 1000, candidatesTokenCount: 400, thoughtsTokenCount: 100, totalTokenCount: 1500 };

function answer(parts = ['It ', 'rained.'], finish = 'STOP') {
  return [...parts.map((t) => textChunk(t)), { ...textChunk('', { finishReason: finish }), usageMetadata: USAGE }];
}

const ok = (chunks) => new Response(sse(chunks), { status: 200, headers: { 'content-type': 'text/event-stream' } });
// Google sends errors as plain JSON, even from the streaming endpoint.
const fail = (status, error = {}) =>
  new Response(JSON.stringify({ error: { code: status, ...error } }), { status, headers: { 'content-type': 'text/event-stream' } });

/** A fetch that answers with each maker in turn, repeating the last. */
function mockFetch(...makers) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) });
    return makers[Math.min(calls.length - 1, makers.length - 1)](init);
  };
  return { fetch, calls };
}

const modelOf = (call) => /models\/([^:]+):/.exec(call.url)[1];

test('a rewrite streams from the chosen model, with its thinking level and the key in a header', async () => {
  const { fetch, calls } = mockFetch(() => ok(answer(['It ', 'rained', '.'])));
  const seen = [];
  const res = await runGemini({ apiKey: 'AQ.test', model: 'gemini-3.8-flash', effort: 'low', prompt, fetch, onText: (t) => seen.push(t) });

  assert.equal(res.text, 'It rained.');
  assert.deepEqual(seen, ['It ', 'It rained', 'It rained.']);
  assert.equal(res.truncated, false);
  assert.equal(res.model, 'gemini-3.8-flash');
  assert.equal(res.requested, 'gemini-3.8-flash');
  assert.deepEqual(res.usage, USAGE);
  assert.ok(near(res.cost, estimateCost(USAGE, 'gemini-3.8-flash')));

  assert.equal(calls.length, 1);
  const { url, headers, body } = calls[0];
  assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse');
  assert.equal(headers.get('x-goog-api-key'), 'AQ.test');
  assert.ok(!url.includes('AQ.test'), 'the key stays out of the URL');
  assert.equal(headers.get('content-type'), 'application/json');
  assert.deepEqual(body.systemInstruction, { parts: [{ text: prompt.system }] });
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: prompt.user }] }]);
  assert.deepEqual(body.generationConfig, { maxOutputTokens: 65536, thinkingConfig: { thinkingLevel: 'LOW' } });
});

test('each model gets a thinking level it supports, and odd settings fall back to defaults', () => {
  const level = (model, effort) => buildRequest({ model, effort, prompt }).body.generationConfig.thinkingConfig.thinkingLevel;
  assert.equal(level('gemini-3.8-flash', 'low'), 'LOW', 'the API rejects MINIMAL for 3.8 Flash');
  assert.equal(level('gemini-3.5-flash-lite', 'low'), 'MINIMAL');
  assert.equal(level('gemini-3.8-flash', 'medium'), 'MEDIUM');
  assert.equal(level('gemini-4-hydrogen', 'high'), 'HIGH');
  const odd = buildRequest({ model: 'claude-opus-5-5', effort: 'ludicrous', prompt });
  assert.equal(odd.model, DEFAULT_MODEL);
  assert.equal(odd.body.generationConfig.thinkingConfig.thinkingLevel, 'LOW');
  for (const [id, m] of Object.entries(MODELS)) assert.ok(m.thinking.low && m.thinking.medium && m.thinking.high, id);
});

test('prices follow Google’s table, including the 1 January 2027 rise for 3.8 Flash', () => {
  const at = (model, when) => {
    const p = priceFor(model, when);
    return [p.input, p.output];
  };
  assert.deepEqual(at('gemini-3.8-flash', Date.UTC(2026, 11, 31, 23, 59)), [0.75, 3.75]);
  assert.deepEqual(at('gemini-3.8-flash', Date.UTC(2027, 0, 1)), [1.5, 7.5]);
  assert.deepEqual(at('gemini-3.5-flash-lite', Date.UTC(2027, 5, 1)), [0.3, 2.5]);
  assert.deepEqual(at('gemini-4-hydrogen', Date.UTC(2026, 11, 11)), [1.5, 7.5]);
  // Thinking is billed as output.
  const usage = { promptTokenCount: 1_000_000, candidatesTokenCount: 600_000, thoughtsTokenCount: 400_000 };
  assert.ok(near(estimateCost(usage, 'gemini-3.5-flash-lite'), 2.8));
  assert.ok(near(estimateCost(usage, 'gemini-3.8-flash', Date.UTC(2027, 1, 1)), 9));
  assert.equal(estimateCost(null, 'gemini-3.8-flash'), 0);
});

/** Runs a rewrite against `makers`, noting each pause and each step. */
async function runWith(model, ...makers) {
  const { fetch, calls } = mockFetch(...makers);
  const waits = [];
  const steps = [];
  const res = await runGemini({
    apiKey: 'k',
    model,
    effort: 'low',
    prompt,
    fetch,
    wait: async (ms) => waits.push(ms),
    onRetry: (step) => steps.push(step),
  }).catch((err) => err);
  return { res, models: calls.map(modelOf), calls, waits, steps };
}

const busy = () => fail(503, { message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' });

test('a busy model hands over to Flash-Lite at once, and the result says why', async () => {
  const { res, models, calls, waits, steps } = await runWith('gemini-3.8-flash', busy, () => ok(answer()));
  assert.equal(res.text, 'It rained.');
  assert.equal(res.model, FALLBACK_MODEL);
  assert.equal(res.requested, 'gemini-3.8-flash');
  assert.equal(res.fallback, 'Gemini 3.8 Flash was busy');
  assert.ok(near(res.cost, estimateCost(USAGE, FALLBACK_MODEL)), 'priced as the model that answered');
  assert.deepEqual(models, ['gemini-3.8-flash', FALLBACK_MODEL]);
  assert.equal(calls[1].body.generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL', 'the fallback uses its own level');
  assert.deepEqual(waits, [], 'no pause before switching model');
  assert.deepEqual(steps, ['Gemini 3.8 Flash is busy. Trying Gemini 3.5 Flash-Lite…']);
});

test('a rate limit also goes straight to Flash-Lite, and says so', async () => {
  const limited = () => fail(429, { message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' });
  const { res, models, waits, steps } = await runWith('gemini-4-hydrogen', limited, () => ok(answer()));
  assert.equal(res.model, FALLBACK_MODEL);
  assert.equal(res.fallback, 'Gemini 4 Hydrogen hit its rate limit');
  assert.deepEqual(models, ['gemini-4-hydrogen', FALLBACK_MODEL]);
  assert.deepEqual(waits, []);
  assert.deepEqual(steps, ['Gemini 4 Hydrogen hit its rate limit. Trying Gemini 3.5 Flash-Lite…']);
});

test('a server error gets one more try after a pause before the fallback', async () => {
  const broken = () => fail(500, { message: 'Internal error', status: 'INTERNAL' });
  let run = await runWith('gemini-3.8-flash', broken, () => ok(answer()));
  assert.equal(run.res.model, 'gemini-3.8-flash', 'the retry answered');
  assert.equal(run.res.fallback, '');
  assert.deepEqual(run.waits, [1500]);
  assert.deepEqual(run.steps, ['Gemini 3.8 Flash had a problem. Trying again…']);

  run = await runWith('gemini-3.8-flash', broken, broken, () => ok(answer()));
  assert.deepEqual(run.models, ['gemini-3.8-flash', 'gemini-3.8-flash', FALLBACK_MODEL]);
  assert.equal(run.res.fallback, 'Gemini 3.8 Flash had a problem');
  assert.deepEqual(run.waits, [1500], 'only the retry of the same model waits');
});

test('when every try fails the error says so, and Flash-Lite alone is not retried while busy', async () => {
  let run = await runWith('gemini-3.8-flash', busy);
  assert.equal(run.res.status, 503);
  assert.match(describeError(run.res), /overloaded/);
  assert.deepEqual(run.models, ['gemini-3.8-flash', FALLBACK_MODEL]);

  run = await runWith(FALLBACK_MODEL, busy);
  assert.deepEqual(run.models, [FALLBACK_MODEL]);
  run = await runWith(FALLBACK_MODEL, () => fail(504, { status: 'DEADLINE_EXCEEDED' }));
  assert.deepEqual(run.models, [FALLBACK_MODEL, FALLBACK_MODEL], 'a timeout gets its one retry');
});

test('key, model and request errors turn into plain messages and are not retried', async () => {
  const attempt = async (maker) => {
    const { fetch, calls } = mockFetch(maker);
    const err = await runGemini({ apiKey: 'bad', model: 'gemini-3.8-flash', prompt, fetch, wait: noWait }).catch((e) => e);
    assert.equal(calls.length, 1, 'no retry');
    return describeError(err);
  };
  // The first two are the real API's replies to made-up keys.
  const badKey = {
    message: 'API key not valid. Please pass a valid API key.',
    status: 'INVALID_ARGUMENT',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }],
  };
  assert.match(await attempt(() => fail(400, badKey)), /API key was rejected/);
  assert.match(await attempt(() => fail(401, { message: 'API key not valid.', status: 'UNAUTHENTICATED' })), /API key was rejected/);
  assert.match(await attempt(() => fail(404, { message: 'models/x is not found', status: 'NOT_FOUND' })), /isn’t available to this API key/);
  assert.match(
    await attempt(() => fail(400, { message: 'Thinking level MINIMAL is not supported for this model.', status: 'INVALID_ARGUMENT' })),
    /rejected the request: Thinking level MINIMAL/,
  );
  const referrer = { message: 'Requests from this referer are blocked.', details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] };
  assert.match(await attempt(() => fail(403, referrer)), /isn’t allowed on this website/);
  assert.match(await attempt(() => new Response('<html>teapot</html>', { status: 418 })), /HTTP 418/);
});

test('safety stops and blocked prompts throw as blocked, which keeps nothing', async () => {
  const run = (chunks) => runGemini({ apiKey: 'k', prompt, fetch: mockFetch(() => ok(chunks)).fetch }).catch((e) => e);
  let err = await run([textChunk('Partial '), textChunk('', { finishReason: 'SAFETY' })]);
  assert.equal(err.code, 'blocked');
  assert.match(describeError(err), /safety filters/);
  err = await run([{ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }]);
  assert.equal(err.code, 'blocked');
  err = await run([textChunk('Echo', { finishReason: 'RECITATION' })]);
  assert.match(describeError(err), /too close to published text/);
  err = await run([textChunk('Half', { finishReason: 'OTHER' })]);
  assert.equal(err.code, 'stopped', 'an unexplained stop keeps the partial text');
});

test('MAX_TOKENS is reported as cut short, and thought parts are left out', async () => {
  const chunks = [
    { candidates: [{ content: { parts: [{ text: 'Planning the rewrite…', thought: true }] } }] },
    textChunk('It rained', { finishReason: 'MAX_TOKENS' }),
  ];
  const res = await runGemini({ apiKey: 'k', prompt, fetch: mockFetch(() => ok(chunks)).fetch });
  assert.equal(res.text, 'It rained');
  assert.equal(res.truncated, true);
});

test('errors mid-stream, dropped connections and a missing key are described', async () => {
  const midStream = [textChunk('It '), { error: { code: 503, message: 'overloaded', status: 'UNAVAILABLE' } }];
  let err = await runGemini({ apiKey: 'k', prompt, fetch: mockFetch(() => ok(midStream)).fetch }).catch((e) => e);
  assert.match(describeError(err), /overloaded/);

  let pulls = 0;
  const first = new TextEncoder().encode(`data: ${JSON.stringify(textChunk('It '))}\r\n\r\n`);
  const dropping = new ReadableStream({
    pull(controller) {
      if (pulls++ === 0) controller.enqueue(first);
      else controller.error(new TypeError('network error'));
    },
  });
  const seen = [];
  err = await runGemini({ apiKey: 'k', prompt, fetch: async () => new Response(dropping), onText: (t) => seen.push(t) }).catch((e) => e);
  assert.equal(err.code, 'network');
  assert.match(describeError(err), /dropped partway/);
  assert.deepEqual(seen, ['It '], 'the text so far was shown before the drop');

  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  err = await runGemini({ apiKey: 'k', prompt, fetch: offline }).catch((e) => e);
  assert.match(describeError(err), /Couldn’t reach the Gemini API/);
  err = await runGemini({ apiKey: '', prompt, fetch: offline }).catch((e) => e);
  assert.match(describeError(err), /Add your Gemini API key/);
});

test('Stop works while waiting for a reply and during the pause before a retry', async () => {
  const hanging = (init) =>
    new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    });
  let controller = new AbortController();
  let pending = runGemini({ apiKey: 'k', prompt, fetch: mockFetch(hanging).fetch, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, (err) => isCancel(err) && describeError(err) === null);

  controller = new AbortController();
  pending = runGemini({ apiKey: 'k', prompt, fetch: mockFetch(() => fail(500)).fetch, signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, (err) => isCancel(err));
});

test('the stream reader copes with split lines, CRLF, comments and no final blank line', async () => {
  const text = 'data: {"a":1}\r\n\r\ndata: {"b":\r\ndata: 2}\r\n\r\n: keep-alive\r\n\r\ndata: {"c":3}';
  for (const size of [1, 2, 5, 64]) {
    const got = [];
    for await (const event of readSse(streamOf(text, size))) got.push(event);
    assert.deepEqual(got, [{ a: 1 }, { b: 2 }, { c: 3 }], `pieces of ${size} bytes`);
  }
});
