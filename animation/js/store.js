// store.js
// Shared application state, a tiny event bus and saved preferences.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export function prefs(key, value) {
  const k = `animationstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  try { localStorage.setItem(k, JSON.stringify(value)); } catch (err) { console.info('prefs', err.message); }
  return value;
}

export const DRAW_TOOLS = ['brush', 'eraser', 'fill'];

export const state = {
  docs: [],
  active: null,            // AnimDoc
  tool: 'select',          // select hand brush eraser fill
  playing: false,
  record: false,           // every change sets a keyframe
  onion: prefs('onion') ?? true,
  snap: prefs('snap') ?? true,
  brush: { size: 10, color: '#1f2937', smooth: 0.5, ...(prefs('brush') || {}) },
  dock: 'timeline',        // timeline | frames
};

export function setTool(tool) {
  if (state.tool === tool) return;
  const prev = state.tool;
  state.tool = tool;
  emit('tool', { tool, prev });
}
export function setBrush(patch) { Object.assign(state.brush, patch); prefs('brush', state.brush); emit('brush'); }
