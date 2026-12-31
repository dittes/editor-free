// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('audiostudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  fade: { inSec: 1, outSec: 2, curve: 'linear' },
  normalize: { targetDb: -1 },
  export: { format: 'mp3', bitrate: 192, sampleRate: 0, channels: 0 },
  merge: { crossfade: 0 },
  silence: { thresholdDb: -45, minSec: 0.6, keepSec: 0.15 },
  tone: { freq: 440, seconds: 2, levelDb: -12, wave: 'sine' },
  snap: { on: true },
  speed: { keepPitch: true },
  noise: { amount: 0.6 },
};

export const state = {
  docs: [],
  active: null,           // AudioDoc
  tool: 'select',         // select | split | hand
  sub: {},
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,        // { trackId, objId } — objId is the selected clip
  trackId: null,          // the focused track (for recording, pasting, new clips)
  loop: false,
  playing: false,
  recording: false,
};

export function saveToolOpts() {
  localStorage.setItem('audiostudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool, extra) {
  state.tool = tool;
  if (extra) Object.assign(state.sub, extra);
  emit('tool', tool);
}

export function select(trackId, objId) {
  state.selection = objId ? { trackId, objId } : null;
  if (trackId) state.trackId = trackId;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `audiostudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
