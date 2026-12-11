// What the AI engines share. On the website the AI engine is Gemini
// (gemini.js). Inside a claude.ai artifact it is Claude on the viewer's own
// account, through the `sample` capability below.

export const MAX_INPUT_CHARS = 60000;
export const TIERS = ['quick', 'default', 'complex'];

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
  return err?.code === 'cancelled' || err?.name === 'AbortError';
}

/**
 * A message for the person, or null when there is nothing to say (they
 * pressed Stop). Gemini errors carry their own message. `name` is the name of
 * the engine that ran.
 */
export function describeError(err, name = 'Claude') {
  if (isCancel(err)) return null;
  if (err?.userMessage) return err.userMessage;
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
      return `${name} came back with nothing. Try again, or try a shorter piece.`;
    case 'invalid_request':
    case 'transform_error':
    case 'queue_overflow':
      return 'Claude couldn’t take this request. Try again in a moment.';
    case 'upstream_error':
      return 'Claude ran into a problem. Try again.';
    default:
      return err?.message || 'Something went wrong.';
  }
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
