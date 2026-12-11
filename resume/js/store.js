// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('resumestudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  view: { guides: true },
};

export const state = {
  docs: [],
  active: null,           // ResumeDoc
  tool: 'select',         // select | hand
  sub: {},
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,        // { sec, item } — item may be null when a whole section is selected; sec 'profile' for the header
  editing: null,          // bind key of the field being edited on the page
};

export function saveToolOpts() {
  localStorage.setItem('resumestudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool, extra) {
  state.tool = tool;
  if (extra) Object.assign(state.sub, extra);
  emit('tool', tool);
}

export function select(sec, item = null) {
  const next = sec ? { sec, item } : null;
  if (JSON.stringify(next) === JSON.stringify(state.selection)) return;
  state.selection = next;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `resumestudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
