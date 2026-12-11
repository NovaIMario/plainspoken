// The Gemini engine on the website. It calls Google's Gemini API straight from
// the browser with the person's own API key, which is only ever sent to Google.

export const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Google's paid-tier prices in US dollars per million tokens, as listed in
 * December 2026. Output includes thinking tokens. Keys on the free tier aren't
 * charged. `thinking` maps the Low / Medium / High setting to a thinkingLevel
 * the model accepts: Gemini 3.8 Flash has no MINIMAL.
 */
export const MODELS = {
  'gemini-3.8-flash': {
    label: 'Gemini 3.8 Flash',
    prices: [
      { until: Date.UTC(2027, 0, 1), input: 0.75, output: 3.75 },
      { input: 1.5, output: 7.5 },
    ],
    thinking: { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' },
  },
  'gemini-3.5-flash-lite': {
    label: 'Gemini 3.5 Flash-Lite',
    prices: [{ input: 0.3, output: 2.5 }],
    thinking: { low: 'MINIMAL', medium: 'MEDIUM', high: 'HIGH' },
  },
  'gemini-4-hydrogen': {
    label: 'Gemini 4 Hydrogen',
    prices: [{ input: 1.5, output: 7.5 }],
    thinking: { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' },
  },
};
export const DEFAULT_MODEL = 'gemini-3.8-flash';
/** Does the rewrite when the chosen model stays busy. */
export const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
export const EFFORTS = ['low', 'medium', 'high'];

const MAX_OUTPUT_TOKENS = 65536;
const RETRY_DELAY_MS = 1500;
// Worth another try: rate limits, server errors and "high demand".
const BUSY = new Set([429, 500, 503, 504]);
// Worth trying the same model again after a pause. A rate limit or "high
// demand" won't clear in a second and a half, so those go straight to the
// fallback model, as Google suggests for 503s.
const TRANSIENT = new Set([500, 504]);
const FINISHED = new Set(['STOP', 'MAX_TOKENS', 'FINISH_REASON_UNSPECIFIED']);
const SAFETY = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

/** The price in force at `now`. Gemini 3.8 Flash doubles on 1 January 2027. */
export function priceFor(model, now = Date.now()) {
  const { prices } = MODELS[model] ?? MODELS[DEFAULT_MODEL];
  return prices.find((p) => !p.until || now < p.until) ?? prices.at(-1);
}

/** What a rewrite costs at paid rates. Discounts for cached tokens are ignored. */
export function estimateCost(usage, model, now) {
  const price = priceFor(model, now);
  const output = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
  return ((usage?.promptTokenCount ?? 0) * price.input + output * price.output) / 1e6;
}

/** The streamGenerateContent request for a rewrite. */
export function buildRequest({ model = DEFAULT_MODEL, effort = 'low', prompt }) {
  const id = MODELS[model] ? model : DEFAULT_MODEL;
  return {
    model: id,
    url: `${API_BASE}/models/${id}:streamGenerateContent?alt=sse`,
    body: {
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
      // No temperature: Gemini 3.6 and later ignore it.
      generationConfig: {
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        thinkingConfig: { thinkingLevel: MODELS[id].thinking[EFFORTS.includes(effort) ? effort : 'low'] },
      },
    },
  };
}

/**
 * Streams a rewrite from the Gemini API. `onText` gets the whole answer so far
 * each time more arrives. When the chosen model is busy, rate-limited or
 * failing, the fallback model takes over (after one more try for a server
 * error), and `onRetry` hears about each step. `fallback` in the result says
 * why another model answered. Failed tries return no tokens, so they cost
 * nothing.
 */
export async function runGemini({ apiKey, model, effort, prompt, signal, onText, onRetry, fetch = globalThis.fetch, wait = sleep }) {
  if (!apiKey) throw geminiError('no_key', 'Add your Gemini API key in Settings to use the Gemini engine.');
  const chosen = MODELS[model] ? model : DEFAULT_MODEL;
  const plan = chosen === FALLBACK_MODEL ? [chosen, chosen] : [chosen, chosen, FALLBACK_MODEL];
  let error = null;
  for (let i = 0; i < plan.length; i++) {
    const id = plan[i];
    if (error) {
      const again = id === plan[i - 1];
      if (again && !TRANSIENT.has(error.status)) continue;
      const what = `${MODELS[chosen].label} ${trouble(error.status)}.`;
      onRetry?.(again ? `${what} Trying again…` : `${what} Trying ${MODELS[id].label}…`);
      if (again) await wait(RETRY_DELAY_MS, signal);
    }
    const req = buildRequest({ model: id, effort, prompt });
    const res = await post(req, apiKey, { signal, fetch });
    if (res.ok) {
      const answer = await readAnswer(res, onText);
      const fallback = id === chosen ? '' : `${MODELS[chosen].label} ${trouble(error.status, true)}`;
      return { ...answer, model: id, requested: chosen, fallback, cost: estimateCost(answer.usage, id) };
    }
    error = await httpError(res);
    if (!BUSY.has(res.status)) throw error;
  }
  throw error;
}

/** Why the chosen model didn't answer, in words for the status line. */
function trouble(status, past = false) {
  if (status === 429) return 'hit its rate limit';
  if (status === 503) return past ? 'was busy' : 'is busy';
  return 'had a problem';
}

async function post(req, apiKey, { signal, fetch }) {
  try {
    return await fetch(req.url, {
      method: 'POST',
      // The key goes in a header, so it stays out of URLs and logs.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(req.body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') throw cancelled();
    throw geminiError('network', 'Couldn’t reach the Gemini API. Check your connection and try again.', { cause: err });
  }
}

async function readAnswer(res, onText) {
  let text = '';
  let finish = '';
  let usage = null;
  try {
    for await (const chunk of readSse(res.body)) {
      if (chunk.error) {
        const status = Number(chunk.error.code) || 500;
        throw geminiError('http', describeStatus(status, '', chunk.error.message), { status });
      }
      const blocked = chunk.promptFeedback?.blockReason;
      if (blocked) throw stopped(blocked, true);
      const candidate = chunk.candidates?.[0];
      let added = '';
      for (const part of candidate?.content?.parts ?? []) {
        if (!part.thought && typeof part.text === 'string') added += part.text;
      }
      if (added) {
        text += added;
        onText?.(text);
      }
      if (candidate?.finishReason) finish = candidate.finishReason;
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
    }
  } catch (err) {
    if (err?.userMessage || err?.code === 'cancelled' || err?.name === 'AbortError') throw err;
    throw geminiError('network', 'The connection to Gemini dropped partway. Try again.', { cause: err });
  }
  if (finish && !FINISHED.has(finish)) throw stopped(finish);
  return { text, truncated: finish === 'MAX_TOKENS', usage };
}

/** Reads a server-sent event stream and yields each event's JSON data. */
export async function* readSse(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  let done = false;
  try {
    while (!done) {
      const chunk = await reader.read();
      done = chunk.done;
      buffer += done ? decoder.decode() : decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      if (done) lines.push(''); // the stream may end without a blank line
      for (const raw of lines) {
        const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
        if (line.startsWith('data:')) {
          data.push(line.slice(line.startsWith('data: ') ? 6 : 5));
        } else if (line === '' && data.length) {
          yield parseEvent(data.join('\n'));
          data = [];
        }
      }
    }
  } finally {
    // Stop downloading if the reader gave up early.
    if (!done) reader.cancel().catch(() => {});
  }
}

function parseEvent(data) {
  try {
    return JSON.parse(data);
  } catch {
    throw geminiError('bad_response', 'Gemini sent an answer this page couldn’t read. Try again.');
  }
}

async function httpError(res) {
  let info = {};
  try {
    info = JSON.parse(await res.text())?.error ?? {};
  } catch {
    // Not JSON, so go by the status alone.
  }
  const reason = info.details?.find((d) => d?.reason)?.reason ?? '';
  return geminiError('http', describeStatus(res.status, reason, info.message), { status: res.status, reason });
}

function describeStatus(status, reason, message = '') {
  if (status === 401 || reason === 'API_KEY_INVALID') return 'Your Gemini API key was rejected. Check it in Settings.';
  if (reason === 'API_KEY_HTTP_REFERRER_BLOCKED') {
    return 'This API key isn’t allowed on this website. Allow the site for the key in Google Cloud, or use another key.';
  }
  if (status === 402) return 'Your Gemini API prepaid credit has run out.';
  if (status === 403) return `Google refused the request: ${message || 'permission denied'}`;
  if (status === 404) return 'That model isn’t available to this API key. Pick another in Settings.';
  if (status === 429) {
    return 'You’ve hit Gemini’s rate limit or daily quota. Wait a minute and try again. Free-tier keys also have a daily cap.';
  }
  if (status >= 500) return 'Gemini is overloaded or having problems right now. Try again in a minute.';
  return `Gemini rejected the request: ${message || `HTTP ${status}`}`;
}

function stopped(reason, prompt = false) {
  if (SAFETY.has(reason)) {
    return geminiError('blocked', 'Gemini’s safety filters blocked this text. Try the built-in engine instead.', { reason });
  }
  if (reason === 'RECITATION') {
    return geminiError(
      'blocked',
      'Gemini stopped because its rewrite came too close to published text. Try Another version or the built-in engine.',
      { reason },
    );
  }
  if (reason === 'LANGUAGE') {
    return geminiError('blocked', 'Gemini doesn’t support this text’s language. Try the built-in engine.', { reason });
  }
  if (prompt) return geminiError('blocked', 'Gemini wouldn’t take this text. Try the built-in engine instead.', { reason });
  return geminiError('stopped', `Gemini stopped before it finished (${reason}). Try again.`, { reason });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelled());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(cancelled());
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const cancelled = () => Object.assign(new Error('Stopped.'), { code: 'cancelled' });

/** Errors carry the message to show, so the page needn't know Gemini's codes. */
function geminiError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, userMessage: message, ...extra });
}
