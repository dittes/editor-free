// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('textstudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  find: { regex: false, caseSensitive: false, wholeWord: false },
  diff: { layout: 'split', ignoreWhitespace: false, hideUnchanged: false, inputs: true },
  sort: { order: 'az', caseSensitive: false, unique: false, removeBlank: false, trim: false },
  editor: { fontSize: 13, tabSize: 4, wordWrap: false, whitespace: false, minimap: false },
  format: { indent: 'spaces:2' },
  prefix: { prefix: '', suffix: '' },
};

export const state = {
  docs: [],
  active: null,           // TextDoc
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  search: '',             // the query of the Find results panel
};

export function saveToolOpts() {
  localStorage.setItem('textstudio.tools', JSON.stringify(state.opts));
}

export function prefs(key, value) {
  const k = `textstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
