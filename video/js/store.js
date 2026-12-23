// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('videostudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  // Text sizes are fractions of the frame height, so they look the same at every resolution
  text: { font: 'sans', size: 0.075, color: '#ffffff', bg: null, bold: true, italic: false, align: 'center', outline: true },
  subtitle: { font: 'sans', size: 0.05, color: '#ffffff', bg: '#000000', bold: false, italic: false, align: 'center', outline: false },
  transition: { type: 'fade', dur: 0.6, dir: 'left' },
  timeline: { snap: true, zoom: 60 },
};

export const state = {
  docs: [],
  active: null,           // VideoDoc
  tool: 'select',         // select | hand | razor | crop | text
  sub: {},
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,        // clip id
  editingId: null,        // text clip being typed into on the stage
};

export function saveToolOpts() {
  localStorage.setItem('videostudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool, extra) {
  state.tool = tool;
  if (extra) Object.assign(state.sub, extra);
  emit('tool', tool);
}

export function select(clipId) {
  state.selection = clipId || null;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `videostudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
