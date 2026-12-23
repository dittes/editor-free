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

// A click only happens when the same element is still there on release. While a button in a panel is held down,
// the panel must not be rebuilt: afterRelease() waits for the click, or runs at once when nothing is held.
let held = null;
const waiting = new Map();
// Runs what waited, except for a panel where the next button is already held down
const flush = () => { for (const [root, fn] of [...waiting]) if (!held || !root.contains(held)) { waiting.delete(root); fn(); } };
const release = () => { if (!held) return; held = null; setTimeout(flush, 60); };
addEventListener('pointerdown', e => { held = e.target.closest?.('button, label, select'); }, true);
for (const type of ['pointerup', 'pointercancel', 'dragend', 'blur']) window.addEventListener(type, release, type !== 'blur');
export function afterRelease(root, fn) { if (held && root.contains(held)) waiting.set(root, fn); else fn(); }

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
