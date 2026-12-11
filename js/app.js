// Plainspoken: page logic.

import {
  MAX_INPUT_CHARS,
  TIERS,
  cleanOutput,
  describeError,
  isCancel,
  isPermanentError,
  runSample,
  streamingView,
} from './ai.js';
import { DEFAULT_MODEL, EFFORTS, MODELS, priceFor, runGemini } from './gemini.js';
import { diffTexts } from './diff.js';
import { EXAMPLE } from './example.js';
import { STRENGTHS, TONES, humanize } from './humanize.js';
import { buildPrompt } from './prompt.js';
import { CATEGORIES, analyze, verdict } from './tells.js';

const $ = (id) => document.getElementById(id);

const els = {
  input: $('input'),
  backdrop: $('backdrop'),
  editor: $('editor'),
  inCount: $('in-count'),
  inScore: $('in-score'),
  habits: $('habits'),
  habitList: $('habit-list'),
  habitNotes: $('habit-notes'),
  output: $('output'),
  outCount: $('out-count'),
  outScore: $('out-score'),
  run: $('run-btn'),
  runLabel: $('run-label'),
  runKbd: $('run-kbd'),
  copy: $('copy-btn'),
  again: $('again-btn'),
  status: $('status'),
  tabResult: $('tab-result'),
  tabChanges: $('tab-changes'),
  example: $('example-btn'),
  clear: $('clear-btn'),
  aiOpts: $('ai-opts'),
  spelling: $('spelling'),
  voice: $('voice'),
  voiceState: $('voice-state'),
  engineNote: $('engine-note'),
  settingsBtn: $('settings-btn'),
  dialog: $('settings'),
  apiKey: $('api-key'),
  rememberKey: $('remember-key'),
  model: $('model'),
  effort: $('effort'),
  tier: $('tier'),
  forgetKey: $('forget-key'),
  sampleState: $('sample-state'),
};

// ---------------------------------------------------------------- storage
// Browser storage can be missing or blocked (private windows, previews), so
// every read and write is guarded and the page works without it.

const PREFIX = 'plainspoken:';

function area(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

function load(key, kind = 'local') {
  try {
    return area(kind)?.getItem(PREFIX + key) ?? null;
  } catch {
    return null;
  }
}

function save(key, value, kind = 'local') {
  try {
    const s = area(kind);
    if (!s) return;
    if (value == null) s.removeItem(PREFIX + key);
    else s.setItem(PREFIX + key, value);
  } catch {
    // Full or blocked storage only costs the convenience.
  }
}

const ENGINES = ['builtin', 'ai'];
const SPELLINGS = ['keep', 'us', 'uk'];
const TIER_LABELS = { quick: 'Quick', default: 'Balanced', complex: 'Most capable' };

function readSettings() {
  let saved = {};
  try {
    saved = JSON.parse(load('settings') ?? '{}') ?? {};
  } catch {
    saved = {};
  }
  const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);
  return {
    tone: pick(saved.tone, TONES, 'natural'),
    strength: pick(saved.strength, STRENGTHS, 'medium'),
    // The AI engine was saved as 'claude' before the site moved to Gemini.
    engine: pick(saved.engine === 'claude' ? 'ai' : saved.engine, ENGINES, null),
    spelling: pick(saved.spelling, SPELLINGS, 'keep'),
    model: pick(saved.model, Object.keys(MODELS), DEFAULT_MODEL),
    effort: pick(saved.effort, EFFORTS, 'low'),
    tier: pick(saved.tier, TIERS, 'default'),
    voice: typeof saved.voice === 'string' ? saved.voice.slice(0, 20000) : '',
  };
}

const settings = readSettings();
const writeSettings = () => save('settings', JSON.stringify(settings));

// The Gemini API key lives in session storage unless the person asks to
// remember it.
const apiKey = {
  get: () => load('gemini-key', 'session') ?? load('gemini-key') ?? '',
  remembered: () => Boolean(load('gemini-key')),
  set(value, remember) {
    save('gemini-key', null);
    save('gemini-key', null, 'session');
    if (value) save('gemini-key', value, remember ? 'local' : 'session');
  },
};

// This slot held a Claude API key before the site moved to Gemini. Nothing
// reads it now, so don't leave the secret lying around.
save('key', null);
save('key', null, 'session');

// ---------------------------------------------------------------- host
// Inside a claude.ai artifact, Claude runs on the viewer's own account.

const host = {
  inClaude: typeof window.claude?.use === 'function',
  sample: undefined, // undefined while connecting, then a function or null
  blocked: '', // why the Claude engine can't run in this view
};
host.samplePromise = host.inClaude
  ? Promise.resolve()
      .then(() => window.claude.use('sample'))
      .catch(() => null)
  : Promise.resolve(null);

// The AI engine: Gemini on the website, Claude inside claude.ai.
const AI_NAME = host.inClaude ? 'Claude' : 'Gemini';

if (!settings.engine) settings.engine = host.inClaude || apiKey.get() ? 'ai' : 'builtin';

const engine = () => (settings.engine === 'ai' && !host.blocked ? 'ai' : 'builtin');

// ---------------------------------------------------------------- state

const state = {
  variant: 0,
  results: { builtin: null, ai: null },
  view: 'result',
  job: null, // an AI rewrite in progress
  message: null, // a one-off status line: {text, tone, action}
  analysis: null,
};

const shownResult = () => state.results[engine()];

function settingsKey(kind) {
  return kind === 'ai'
    ? JSON.stringify([settings.tone, settings.strength, settings.spelling, settings.voice.trim()])
    : JSON.stringify([settings.tone, settings.strength]);
}

// An AI rewrite also depends on the model. Switching model doesn't make the
// last rewrite out of date, but it does make a new call worth paying for.
function aiRunKey() {
  return JSON.stringify([settingsKey('ai'), host.inClaude ? settings.tier : [settings.model, settings.effort]]);
}

// ---------------------------------------------------------------- helpers

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function costLabel(cost) {
  if (cost < 0.005) return 'under 1¢';
  if (cost < 1) return `about ${Math.round(cost * 100)}¢`;
  return `about $${cost.toFixed(2)}`;
}

function fail(code) {
  return Object.assign(new Error(code), { code });
}

const isNarrow = () => window.matchMedia('(max-width: 900px)').matches;

// ---------------------------------------------------------------- draft

function autoGrow() {
  const ta = els.input;
  // Hold the page height while measuring so the page doesn't jump.
  els.editor.style.minHeight = `${els.editor.offsetHeight}px`;
  ta.style.height = 'auto';
  ta.style.height = `${ta.scrollHeight}px`;
  els.editor.style.minHeight = '';
}

let analysisFrame = 0;
let analysisTimer = 0;

function scheduleAnalysis() {
  cancelAnimationFrame(analysisFrame);
  clearTimeout(analysisTimer);
  if (els.input.value.length > 20000) {
    // Long drafts: keep the backdrop in step now, add highlights after a pause.
    els.backdrop.textContent = els.input.value;
    analysisTimer = setTimeout(runAnalysis, 300);
  } else {
    analysisFrame = requestAnimationFrame(runAnalysis);
  }
}

function runAnalysis() {
  const text = els.input.value;
  const a = analyze(text);
  state.analysis = a;
  renderBackdrop(text, a.ranges);
  els.inCount.textContent = text.trim() ? plural(a.words, 'word') : '';
  renderScore(els.inScore, a, text);
  renderHabits(a);
}

function renderBackdrop(text, ranges) {
  const frag = document.createDocumentFragment();
  let pos = 0;
  for (const r of ranges) {
    if (r.start > pos) frag.append(text.slice(pos, r.start));
    frag.append(el('mark', `hl-${CATEGORIES[r.cat].color}`, text.slice(r.start, r.end)));
    pos = r.end;
  }
  frag.append(text.slice(pos));
  els.backdrop.replaceChildren(frag);
}

function renderScore(node, a, text) {
  if (!text.trim()) {
    node.hidden = true;
    return;
  }
  node.hidden = false;
  if (a.score == null) {
    node.dataset.level = '';
    node.replaceChildren(el('span', 'score-label', 'Robot score'), el('span', '', 'needs 25+ words'));
    node.title = '';
    return;
  }
  const level = a.score < 25 ? 'good' : a.score < 50 ? 'fair' : a.score < 75 ? 'warn' : 'bad';
  node.dataset.level = level;
  const meter = el('span', 'meter');
  const fill = el('span', 'meter-fill');
  fill.style.width = `${Math.max(3, a.score)}%`;
  meter.append(fill);
  node.replaceChildren(
    el('span', 'score-label', 'Robot score'),
    el('span', 'score-num', String(a.score)),
    meter,
    el('span', 'score-verdict', verdict(a.score)),
  );
  node.title = 'How many chatbot writing habits the text has, from 0 to 100. A style check, not an AI detector.';
}

function renderHabits(a) {
  const entries = Object.entries(a.categories).sort(
    ([x, cx], [y, cy]) => CATEGORIES[y].weight * cy.count - CATEGORIES[x].weight * cx.count,
  );
  const items = entries.map(([cat, info]) => {
    const meta = CATEGORIES[cat];
    const li = el('li', 'habit');
    li.title = meta.hint;
    const shown = info.examples
      .slice(0, 3)
      .map(([t, n]) => (n > 1 ? `“${t}” ×${n}` : `“${t}”`))
      .join(', ');
    li.append(
      el('span', `swatch swatch-${meta.color}`),
      el('span', 'habit-name', meta.label),
      el('span', 'habit-count', String(info.count)),
      el('span', 'habit-examples', info.examples.length > 3 ? `${shown}, …` : shown),
    );
    return li;
  });
  els.habitList.replaceChildren(...items);

  const notes = [];
  if (a.rhythm && a.rhythm.cv < 0.35) {
    notes.push(
      `Sentence lengths are very even (${a.rhythm.min} to ${a.rhythm.max} words). Mixing short and long sentences reads more naturally.`,
    );
  }
  const chances = a.contractions.used + a.contractions.missed;
  if (chances >= 3 && a.contractions.used / chances < 0.2) {
    notes.push(`Few contractions: ${plural(a.contractions.missed, 'phrase')} like “it is” or “do not” could be shortened.`);
  }
  els.habitNotes.replaceChildren(...notes.map((n) => el('li', '', n)));
  els.habitNotes.hidden = !notes.length;
  els.habits.hidden = !items.length && !notes.length;
}

let saveTimer = 0;

function saveDraft() {
  clearTimeout(saveTimer);
  const text = els.input.value;
  save('draft', text.length <= 200000 ? text : null);
}

function scheduleDraftSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveDraft, 400);
}

let builtinTimer = 0;

function scheduleBuiltin() {
  clearTimeout(builtinTimer);
  builtinTimer = setTimeout(runBuiltin, els.input.value.length > 20000 ? 400 : 120);
}

function onDraftChanged({ now = false } = {}) {
  state.message = null;
  autoGrow();
  if (now) runAnalysis();
  else scheduleAnalysis();
  scheduleDraftSave();
  if (engine() === 'builtin') {
    if (now) runBuiltin();
    else scheduleBuiltin();
  } else {
    render();
  }
}

function replaceDraft(text, message, undoable = true) {
  const previous = els.input.value;
  els.input.value = text;
  state.variant = 0;
  onDraftChanged({ now: true });
  if (undoable && previous.trim() && previous !== text) {
    setStatus(message, { action: { label: 'Undo', run: () => replaceDraft(previous, 'Draft restored.', false) } });
  } else if (message) {
    setStatus(message);
  }
}

// ---------------------------------------------------------------- engines

function runBuiltin() {
  clearTimeout(builtinTimer);
  const input = els.input.value;
  if (!input.trim()) {
    state.results.builtin = null;
    render();
    return;
  }
  const { text, edits } = humanize(input, {
    tone: settings.tone,
    strength: settings.strength,
    variant: state.variant,
  });
  state.results.builtin = {
    input,
    text,
    engine: 'builtin',
    key: settingsKey('builtin'),
    note: edits ? `Built-in engine · ${plural(edits, 'edit')}` : 'Built-in engine · nothing it knows how to change',
  };
  render();
}

function anotherVersion() {
  if (engine() === 'ai') {
    runAi({ fresh: true });
    return;
  }
  const before = state.results.builtin?.text;
  for (let tries = 0; tries < 6; tries++) {
    state.variant++;
    runBuiltin();
    if (state.results.builtin?.text !== before) {
      setStatus(`Version ${state.variant + 1} · built-in engine`);
      return;
    }
  }
  setStatus(`The built-in engine has no other wording for this text. Try the ${AI_NAME} engine.`);
}

async function runAi({ fresh = false } = {}) {
  const input = els.input.value;
  if (!input.trim()) {
    setStatus('Paste some text into the draft first.');
    els.input.focus();
    return;
  }
  if (input.length > MAX_INPUT_CHARS) {
    setStatus(
      `That’s ${input.length.toLocaleString()} characters. The ${AI_NAME} engine takes up to ${MAX_INPUT_CHARS.toLocaleString()} at a time, so try a shorter piece or the built-in engine.`,
      { tone: 'error' },
    );
    return;
  }
  if (!host.inClaude && !apiKey.get()) {
    openSettings('Add your Gemini API key to use the Gemini engine.');
    return;
  }

  const prompt = buildPrompt({
    text: input,
    tone: settings.tone,
    strength: settings.strength,
    spelling: settings.spelling,
    voice: settings.voice,
  });
  const key = settingsKey('ai');
  const runKey = aiRunKey();
  const job = { controller: new AbortController(), text: '', phase: `Waiting for ${AI_NAME}…` };
  const { signal } = job.controller;
  state.job = job;
  state.message = null;
  if (state.view === 'changes') setView('result', false);
  render();
  if (isNarrow()) els.output.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const onText = (text) => {
    if (state.job !== job) return;
    job.text = text;
    job.phase = `${AI_NAME} is writing…`;
    renderOutput();
    renderStatus();
  };

  try {
    let res;
    let note;
    if (host.inClaude) {
      if (host.sample === undefined) {
        job.phase = 'Connecting to Claude…';
        renderStatus();
      }
      const sample = await host.samplePromise;
      if (!sample) throw fail('sampling_disabled');
      if (signal.aborted) throw fail('cancelled');
      job.phase = 'Waiting for Claude…';
      renderStatus();
      res = await runSample(sample, prompt, { signal, tier: settings.tier, fresh, onText });
      note = 'Rewritten by Claude on your claude.ai account';
    } else {
      res = await runGemini({
        apiKey: apiKey.get(),
        model: settings.model,
        effort: settings.effort,
        prompt,
        signal,
        onText,
        onRetry: (phase) => {
          if (state.job !== job) return;
          job.phase = phase;
          renderStatus();
        },
      });
      note = `Rewritten by ${MODELS[res.model].label}`;
      if (res.fallback) note += ` (${res.fallback})`;
      note += ` · ${costLabel(res.cost)} at paid rates`;
    }
    const text = cleanOutput(res.text, input);
    if (!text) throw fail('empty_completion');
    if (res.truncated) note += ' · cut short at the length limit';
    // Only a finished rewrite by the chosen model gets a runKey, so a partial
    // one, or one the fallback model wrote, can always be redone.
    const asked = !res.requested || res.model === res.requested;
    state.results.ai = { input, text, engine: 'ai', key, runKey: asked ? runKey : undefined, note };
  } catch (err) {
    if (state.job === job) handleAiError(err, job, input, key);
  } finally {
    if (state.job === job) state.job = null;
    render();
  }
}

function handleAiError(err, job, input, key) {
  if (isCancel(err)) {
    state.message = { text: 'Stopped.' };
    return;
  }
  if (isPermanentError(err)) {
    host.blocked = describeError(err, AI_NAME);
    state.message = { text: host.blocked, tone: 'error' };
    renderSegs();
    renderEngine();
    runBuiltin();
    return;
  }
  // After a dropped connection, keep what had been written, marked as such.
  // A refusal or a safety block withdraws the partial answer instead.
  const partial = err?.code === 'refused' || err?.code === 'blocked' ? '' : (err?.text ?? job.text ?? '');
  if (partial.trim()) {
    state.results.ai = {
      input,
      text: cleanOutput(partial, input),
      engine: 'ai',
      key,
      note: 'Interrupted partway',
    };
  }
  state.message = { text: describeError(err, AI_NAME), tone: 'error' };
}

function stop() {
  state.job?.controller.abort();
}

function humanizeClicked() {
  if (state.job) {
    stop();
    return;
  }
  if (!els.input.value.trim()) {
    setStatus('Paste some text into the draft first.');
    els.input.focus();
    return;
  }
  if (engine() === 'ai') {
    const last = state.results.ai;
    if (last?.runKey === aiRunKey() && last.input === els.input.value) {
      setStatus(`Already up to date, so ${AI_NAME} wasn’t called again. For a different rewrite, press Another version.`);
      return;
    }
    runAi();
    return;
  }
  state.message = null;
  runBuiltin();
  if (isNarrow()) els.output.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------------------------------------------------------------- output

function setView(view, draw = true) {
  state.view = view;
  const result = view === 'result';
  els.tabResult.setAttribute('aria-selected', String(result));
  els.tabChanges.setAttribute('aria-selected', String(!result));
  els.tabResult.tabIndex = result ? 0 : -1;
  els.tabChanges.tabIndex = result ? -1 : 0;
  els.output.setAttribute('aria-labelledby', result ? 'tab-result' : 'tab-changes');
  if (draw) renderOutput();
}

function thinking() {
  const node = el('span', 'thinking', 'Thinking');
  for (let i = 0; i < 3; i++) node.append(el('span', 'dot', '.'));
  return node;
}

function renderOutput() {
  const out = els.output;
  if (state.job) {
    const text = streamingView(state.job.text);
    const caret = el('span', 'caret');
    caret.setAttribute('aria-hidden', 'true');
    out.replaceChildren(...(text ? [text, caret] : [thinking()]));
    return;
  }
  const r = shownResult();
  if (!r) {
    let hint = 'Your rewrite will appear here.';
    if (els.input.value.trim() && engine() === 'ai') hint = `Press Humanize and ${AI_NAME} will rewrite your draft here.`;
    out.replaceChildren(el('span', 'placeholder', hint));
    return;
  }
  if (state.view === 'changes') {
    r.diff ??= diffTexts(r.input, r.text);
    const frag = document.createDocumentFragment();
    for (const seg of r.diff) {
      if (seg.type === 'eq') frag.append(seg.text);
      else frag.append(el(seg.type, '', seg.text));
    }
    out.replaceChildren(frag);
  } else {
    out.textContent = r.text;
  }
}

function renderOutputMeta() {
  const r = state.job ? null : shownResult();
  if (!r) {
    els.outCount.textContent = '';
    els.outScore.hidden = true;
    return;
  }
  r.analysis ??= analyze(r.text);
  const before = state.analysis?.words ?? 0;
  let count = plural(r.analysis.words, 'word');
  if (before && r.input === els.input.value) {
    const change = Math.round(((r.analysis.words - before) / before) * 100);
    if (change <= -1) count += ` · ${-change}% shorter`;
    else if (change >= 1) count += ` · ${change}% longer`;
  }
  els.outCount.textContent = count;
  renderScore(els.outScore, r.analysis, r.text);
}

function renderButtons() {
  const running = Boolean(state.job);
  const r = shownResult();
  els.run.classList.toggle('is-running', running);
  els.runLabel.textContent = running ? 'Stop' : 'Humanize';
  els.copy.disabled = running || !r;
  els.again.disabled = running || !r || !els.input.value.trim();
  els.tabChanges.disabled = running || !r;
}

function setStatus(text, { tone = '', action = null } = {}) {
  state.message = text ? { text, tone, action } : null;
  renderStatus();
}

function renderStatus() {
  const s = els.status;
  s.dataset.tone = '';
  if (state.job) {
    s.textContent = state.job.phase;
    return;
  }
  if (state.message) {
    const { text, tone, action } = state.message;
    s.dataset.tone = tone ?? '';
    s.replaceChildren(text);
    if (action) {
      const btn = el('button', 'link-btn', action.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        state.message = null;
        action.run();
      });
      s.append(btn);
    }
    return;
  }
  const r = shownResult();
  if (!r) {
    s.textContent = '';
    return;
  }
  let text = r.note;
  if (r.engine === 'ai' && (r.input !== els.input.value || r.key !== settingsKey('ai'))) {
    text += '. Out of date: press Humanize to update.';
  } else if (r.input.trim() === r.text.trim()) {
    text += ' · no changes';
  }
  s.textContent = text;
}

function render() {
  renderOutput();
  renderOutputMeta();
  renderButtons();
  renderStatus();
}

async function copyResult() {
  const r = shownResult();
  if (!r) return;
  let ok = false;
  try {
    await navigator.clipboard.writeText(r.text);
    ok = true;
  } catch {
    ok = legacyCopy(r.text);
  }
  if (ok) {
    els.copy.textContent = 'Copied';
    setTimeout(() => {
      els.copy.textContent = 'Copy';
    }, 1600);
    return;
  }
  // No clipboard access here: select the text so it can be copied by hand.
  setView('result');
  window.getSelection()?.selectAllChildren(els.output);
  setStatus(`Press ${isMac() ? '⌘' : 'Ctrl'}+C to copy the selected text.`);
}

function legacyCopy(text) {
  const ta = el('textarea', 'offscreen');
  ta.value = text;
  ta.setAttribute('readonly', '');
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// ---------------------------------------------------------------- settings UI

function renderSegs() {
  for (const group of document.querySelectorAll('.seg[data-setting]')) {
    const key = group.dataset.setting;
    const value = key === 'engine' ? engine() : settings[key];
    for (const btn of group.querySelectorAll('button')) {
      const on = btn.dataset.value === value;
      btn.setAttribute('aria-checked', String(on));
      btn.tabIndex = on ? 0 : -1;
    }
  }
  const aiBtn = document.querySelector('.seg[data-setting="engine"] [data-value="ai"]');
  aiBtn.disabled = Boolean(host.blocked);
  aiBtn.title = host.blocked;
}

function settingsLink(label) {
  const btn = el('button', 'link-btn', label);
  btn.type = 'button';
  btn.addEventListener('click', () => openSettings());
  return btn;
}

function renderEngine() {
  els.aiOpts.hidden = engine() !== 'ai';
  if (host.inClaude) {
    els.engineNote.replaceChildren('Runs on your claude.ai account · ', settingsLink(`Model: ${TIER_LABELS[settings.tier]}`));
  } else if (apiKey.get()) {
    els.engineNote.replaceChildren(`${MODELS[settings.model].label}, ${settings.effort} thinking · `, settingsLink('Settings'));
  } else {
    els.engineNote.replaceChildren('Needs your Gemini API key · ', settingsLink('Add key'));
  }
  els.voiceState.textContent = settings.voice.trim() ? 'On' : '';
}

function choose(key, value) {
  if (key === 'engine') {
    chooseEngine(value);
    return;
  }
  if (settings[key] === value) return;
  settings[key] = value;
  writeSettings();
  state.message = null;
  renderSegs();
  if (engine() === 'builtin') runBuiltin();
  else render();
}

function chooseEngine(value) {
  if (value === 'ai' && host.blocked) return;
  if (settings.engine === value) return;
  settings.engine = value;
  writeSettings();
  state.message = null;
  renderSegs();
  renderEngine();
  if (value === 'builtin') {
    runBuiltin();
    return;
  }
  render();
  if (!host.inClaude && !apiKey.get()) openSettings();
}

function openSettings(message) {
  els.apiKey.value = apiKey.get();
  els.rememberKey.checked = apiKey.remembered();
  els.model.value = settings.model;
  els.effort.value = settings.effort;
  els.tier.value = settings.tier;
  els.forgetKey.hidden = host.inClaude || !apiKey.get();
  let sampleState = '';
  if (host.blocked) sampleState = host.blocked;
  else if (host.inClaude && host.sample === undefined) sampleState = 'Connecting to Claude…';
  els.sampleState.textContent = sampleState;
  if (message) setStatus(message);
  if (typeof els.dialog.showModal === 'function') {
    if (!els.dialog.open) els.dialog.showModal();
  } else {
    els.dialog.setAttribute('open', '');
  }
  if (!host.inClaude && !els.apiKey.value) els.apiKey.focus();
}

function closeSettings() {
  if (host.inClaude) {
    settings.tier = TIERS.includes(els.tier.value) ? els.tier.value : 'default';
  } else {
    apiKey.set(els.apiKey.value.trim(), els.rememberKey.checked);
    settings.model = MODELS[els.model.value] ? els.model.value : DEFAULT_MODEL;
    settings.effort = EFFORTS.includes(els.effort.value) ? els.effort.value : 'low';
  }
  writeSettings();
  if (!host.inClaude && settings.engine === 'ai' && apiKey.get() && state.message?.text?.startsWith('Add your')) {
    state.message = null;
  }
  renderEngine();
  render();
}

// ---------------------------------------------------------------- events

function bind() {
  els.input.addEventListener('input', () => onDraftChanged());

  for (const group of document.querySelectorAll('.seg[data-setting]')) {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn && !btn.disabled) choose(group.dataset.setting, btn.dataset.value);
    });
    group.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!step && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const buttons = [...group.querySelectorAll('button:not(:disabled)')];
      const i = buttons.indexOf(document.activeElement);
      let next = i;
      if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = buttons.length - 1;
      else next = (i + step + buttons.length) % buttons.length;
      buttons[next].focus();
      choose(group.dataset.setting, buttons[next].dataset.value);
    });
  }

  // The button turns into Stop while the AI works, so a double-click or a held
  // key would start a call and cancel it straight away.
  els.run.addEventListener('click', (e) => {
    if (e.detail > 1) return;
    humanizeClicked();
  });
  els.run.addEventListener('keydown', (e) => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
  els.again.addEventListener('click', anotherVersion);
  els.copy.addEventListener('click', copyResult);
  els.example.addEventListener('click', () => replaceDraft(EXAMPLE, 'Example loaded.'));
  els.clear.addEventListener('click', () => {
    replaceDraft('', 'Draft cleared.');
    els.input.focus();
  });

  els.tabResult.addEventListener('click', () => setView('result'));
  els.tabChanges.addEventListener('click', () => {
    if (!els.tabChanges.disabled) setView('changes');
  });
  for (const tab of [els.tabResult, els.tabChanges]) {
    tab.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const target = state.view === 'result' && !els.tabChanges.disabled ? els.tabChanges : els.tabResult;
      target.focus();
      setView(target === els.tabResult ? 'result' : 'changes');
    });
  }

  els.spelling.addEventListener('change', () => {
    settings.spelling = SPELLINGS.includes(els.spelling.value) ? els.spelling.value : 'keep';
    writeSettings();
    renderStatus();
  });
  let voiceTimer = 0;
  els.voice.addEventListener('input', () => {
    settings.voice = els.voice.value.slice(0, 20000);
    renderEngine();
    renderStatus();
    clearTimeout(voiceTimer);
    voiceTimer = setTimeout(writeSettings, 400);
  });

  els.settingsBtn.addEventListener('click', () => openSettings());
  els.dialog.addEventListener('close', closeSettings);
  els.forgetKey.addEventListener('click', () => {
    els.apiKey.value = '';
    els.rememberKey.checked = false;
    apiKey.set('', false);
    els.forgetKey.hidden = true;
    renderEngine();
    els.apiKey.focus();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) humanizeClicked();
    } else if (e.key === 'Escape' && state.job && !els.dialog.open) {
      stop();
    }
  });

  // Don't lose the last few keystrokes when the tab closes.
  window.addEventListener('pagehide', saveDraft);

  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(autoGrow);
  });
  document.fonts?.ready.then(autoGrow);

  host.samplePromise.then((sample) => {
    host.sample = sample ?? null;
    if (host.inClaude && !sample && !host.blocked) {
      host.blocked = 'Claude isn’t available here, so the Claude engine is off. The built-in engine still works.';
      renderSegs();
      renderEngine();
      if (!state.job && !state.results.builtin) runBuiltin();
      else render();
    }
  });
}

function init() {
  document.body.dataset.host = host.inClaude ? 'claude' : 'web';
  els.model.replaceChildren(
    ...Object.entries(MODELS).map(([id, m]) => {
      const price = priceFor(id);
      const option = el('option', '', `${m.label} ($${price.input.toFixed(2)} / $${price.output.toFixed(2)})`);
      option.value = id;
      return option;
    }),
  );
  if (isMac()) els.runKbd.textContent = '⌘ ↵';
  els.spelling.value = settings.spelling;
  els.voice.value = settings.voice;

  const draft = load('draft');
  els.input.value = draft ?? EXAMPLE;

  renderSegs();
  renderEngine();
  setView('result', false);
  bind();
  autoGrow();
  runAnalysis();
  if (engine() === 'builtin') runBuiltin();
  else render();
}

init();
