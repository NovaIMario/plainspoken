// The Claude engine. Inside a claude.ai artifact it runs on the viewer's own
// Claude account through the `sample` capability. Anywhere else it calls the
// Claude API straight from the browser with the person's own API key.

export const SDK_URL = 'https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.14.0/+esm';
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
export const MAX_INPUT_CHARS = 60000;

/** Prices are US dollars per million tokens. */
export const MODELS = {
  'claude-opus-5-5': { label: 'Claude Opus 5.5', input: 4, output: 20, fallbacks: true },
  'claude-sonnet-5-5': { label: 'Claude Sonnet 5.5', input: 2, output: 10, fallbacks: true },
  'claude-haiku-5-5': { label: 'Claude Haiku 5.5', input: 0.1, output: 0.5, fallbacks: false },
};
export const DEFAULT_MODEL = 'claude-opus-5-5';
export const EFFORTS = ['low', 'medium', 'high'];
export const TIERS = ['quick', 'default', 'complex'];

let sdkPromise = null;

/** Loads the official Anthropic SDK from the CDN the first time it's needed. */
export function loadSdk() {
  sdkPromise ??= import(SDK_URL).catch((err) => {
    sdkPromise = null;
    throw Object.assign(new Error('Could not load the Claude SDK.'), { code: 'sdk_load', cause: err });
  });
  return sdkPromise;
}

/** The Messages API request for a rewrite. */
export function buildRequest({ model = DEFAULT_MODEL, effort = 'low', prompt }) {
  const id = MODELS[model] ? model : DEFAULT_MODEL;
  const params = {
    model: id,
    max_tokens: 64000,
    system: prompt.system,
    messages: [{ role: 'user', content: prompt.user }],
    output_config: { effort: EFFORTS.includes(effort) ? effort : 'low' },
  };
  if (MODELS[id].fallbacks) {
    // If the model declines, the API retries on another Claude model.
    params.betas = [FALLBACK_BETA];
    params.fallbacks = 'default';
  }
  return params;
}

export function estimateCost(usage, model) {
  const price = MODELS[model] ?? MODELS[DEFAULT_MODEL];
  const input =
    (usage?.input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0);
  return (input * price.input + (usage?.output_tokens ?? 0) * price.output) / 1e6;
}

/**
 * Streams a rewrite from the Claude API.
 * `onText` gets the whole answer so far each time more arrives.
 */
export async function runApi({ sdk, apiKey, model, effort, prompt, signal, onText, fetch }) {
  const Anthropic = sdk.default ?? sdk.Anthropic;
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(fetch ? { fetch } : {}) });
  const params = buildRequest({ model, effort, prompt });
  const stream = params.betas
    ? client.beta.messages.stream(params, { signal })
    : client.messages.stream(params, { signal });

  // A mid-answer fallback keeps the text so far and continues in a new
  // block, so collect every text delta rather than one block's snapshot.
  let streamed = '';
  stream.on('text', (delta) => {
    streamed += delta;
    onText?.(streamed);
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === 'refusal') {
    throw Object.assign(new Error('Claude declined to rewrite this text.'), { code: 'refused' });
  }
  const text = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('');
  return {
    text: text || streamed,
    truncated: message.stop_reason === 'max_tokens',
    usage: message.usage,
    model: params.model,
    cost: estimateCost(message.usage, params.model),
  };
}

/** Runs a rewrite through the claude.ai `sample` capability. */
export async function runSample(sample, prompt, { signal, onText, tier = 'default', fresh = false } = {}) {
  const options = { signal, modelTier: TIERS.includes(tier) ? tier : 'default', onText: ({ text }) => onText?.(text) };
  if (fresh) options.cache = false;
  const result = await sample(prompt.combined, options);
  return { text: result.text, truncated: Boolean(result.truncated) };
}

/** Sample errors after which the Claude engine can't work in this view. */
const PERMANENT = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);

export function isPermanentError(err) {
  return PERMANENT.has(err?.code);
}

export function isCancel(err) {
  const name = err?.name ?? '';
  return err?.code === 'cancelled' || name === 'APIUserAbortError' || name === 'AbortError';
}

/** A message for the person, or null when there is nothing to say (they pressed Stop). */
export function describeError(err) {
  if (isCancel(err)) return null;
  switch (err?.code) {
    case 'refused':
      return 'Claude declined to rewrite this text. Try the built-in engine instead.';
    case 'not_granted':
      return 'Claude wasn’t allowed on this page, so the Claude engine is off for now. The built-in engine still works.';
    case 'sampling_disabled':
    case 'not_declared':
    case 'capability_disabled':
    case 'capability_removed':
      return 'Claude isn’t available here, so the Claude engine is off. The built-in engine still works.';
    case 'rate_limited':
      return err.reason === 'usage_limit'
        ? 'You’ve reached your Claude usage limit. Try again later, or use the built-in engine.'
        : 'Too many requests at once. Wait a moment, then try again.';
    case 'session_expired':
      return 'Your claude.ai session has expired. Sign in again, then try again.';
    case 'prompt_too_large':
      return 'This text is too long for one rewrite. Try a shorter piece.';
    case 'empty_completion':
      return 'Claude came back with nothing. Try again, or try a shorter piece.';
    case 'invalid_request':
    case 'transform_error':
    case 'queue_overflow':
      return 'Claude couldn’t take this request. Try again in a moment.';
    case 'sdk_load':
      return 'Couldn’t load the Claude SDK. Check your connection and try again.';
    case 'no_key':
      return 'Add your Claude API key in Settings to use the Claude engine.';
    case 'upstream_error':
      return 'Claude ran into a problem. Try again.';
    default:
      break;
  }
  const status = err?.status;
  if (status === 401) return 'Your API key was rejected. Check it in Settings.';
  if (status === 402) return 'Your Claude API account is out of credit.';
  if (status === 403) return 'This API key isn’t allowed to use that model.';
  if (status === 404) return 'That model isn’t available to this API key. Pick another in Settings.';
  if (status === 413) return 'This text is too long for one request. Try a shorter piece.';
  if (status === 429) return 'Rate limited by the Claude API. Wait a moment, then try again.';
  if (status === 529) return 'Claude is overloaded right now. Try again in a minute.';
  if (status >= 500) return 'The Claude API had a problem. Try again.';
  if (status === 400) return `The Claude API rejected the request: ${apiMessage(err)}`;
  if (/APIConnection/.test(err?.name ?? '') || /fetch|network/i.test(err?.message ?? '')) {
    return 'Couldn’t reach the Claude API. Check your connection and try again.';
  }
  return err?.message || 'Something went wrong.';
}

function apiMessage(err) {
  return err?.error?.error?.message ?? err?.error?.message ?? err?.message ?? 'unknown error';
}

/** Strips wrappers a model sometimes puts around its answer. */
export function cleanOutput(text, input = '') {
  let t = String(text ?? '').trim();
  const source = input.trim();
  const tag = /^<(text|rewrite|rewritten_text|output|answer)>\s*([\s\S]*?)\s*<\/\1>$/i.exec(t);
  if (tag) t = tag[2];
  const fence = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(t);
  if (fence && !source.startsWith('```')) t = fence[1];
  if (/^here(?:['’]s| is| are) (?:the|a|an|your)\b[^\n]{0,80}:[ \t]*\n/i.test(t) && !/^here/i.test(source)) {
    t = t.replace(/^[^\n]*\n\s*/, '');
  }
  if (/^"[^"]+"$/.test(t) && !source.startsWith('"')) t = t.slice(1, -1);
  return t.trim();
}

/** Text to show while the answer streams in. */
export function streamingView(text) {
  return String(text ?? '').replace(/^\s*<(?:text|rewrite|rewritten_text|output|answer)>\s*/i, '');
}
