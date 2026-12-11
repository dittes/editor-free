// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('hexstudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  view: { bytesPerRow: 16, group: 4, offsetBase: 'hex', upper: true, encoding: 'ascii', fontSize: 13, endian: 'le', showText: true },
  find: { kind: 'hex', matchCase: true, replace: '' },
};

export const state = {
  docs: [],
  active: null,           // HexDoc
  tool: 'select',
  sub: {},
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,
};

export function saveToolOpts() {
  localStorage.setItem('hexstudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool, extra) {
  state.tool = tool;
  if (extra) Object.assign(state.sub, extra);
  emit('tool', tool);
}

export function select(pageId, objId) {
  state.selection = objId ? { pageId, objId } : null;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `hexstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
