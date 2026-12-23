// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('photostudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  text: { font: 'sans', size: 0.06, color: '#ffffff', bold: true, italic: false, align: 'left', outline: '#000000', bg: null, shadow: true },
  rect: { stroke: '#e03131', fill: null, width: 0.006, opacity: 1 },
  ellipse: { stroke: '#e03131', fill: null, width: 0.006, opacity: 1 },
  arrow: { stroke: '#e03131', width: 0.008, opacity: 1 },
  pen: { stroke: '#ffd43b', width: 0.008, opacity: 1 },
  redact: { mode: 'redactPixelate', strength: 0.5 },
  brush: { size: 0.07, mode: 'erase' },   // retouch and cutout brushes
};

export const state = {
  docs: [],
  active: null,           // PhotoDoc
  tool: 'select',
  sub: { shape: 'rect' },
  cropAspect: 'free',     // aspect lock of the crop tool
  compare: false,         // before/after split view
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,        // { pageId, objId } (pageId is always 'img')
  editingId: null,        // text object in edit mode
};

export function saveToolOpts() {
  localStorage.setItem('photostudio.tools', JSON.stringify(state.opts));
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
  const k = `photostudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
