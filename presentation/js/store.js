// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('slidestudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  view: { snap: true, guides: true, notes: true, grid: false },
  pdf: { notes: false, hidden: false },
  images: { format: 'png', scale: 2, hidden: false },
  present: { loop: false },
};

export const state = {
  docs: [],
  active: null,           // DeckDoc
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  clipboard: null,        // {objects:[...], slides:[...]}
};

export function saveToolOpts() {
  localStorage.setItem('slidestudio.tools', JSON.stringify(state.opts));
}

export function prefs(key, value) {
  const k = `slidestudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
