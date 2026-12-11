// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('pdfstudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  text: { font: 'helvetica', size: 14, color: '#1f2328', bold: false, italic: false, align: 'left' },
  highlight: { color: '#ffd43b', opacity: 0.45 },
  underline: { color: '#2f9e44' },
  strike: { color: '#e03131' },
  pen: { stroke: '#1c7ed6', width: 2, opacity: 1 },
  rect: { stroke: '#e03131', fill: null, width: 2, opacity: 1 },
  ellipse: { stroke: '#e03131', fill: null, width: 2, opacity: 1 },
  line: { stroke: '#e03131', width: 2, opacity: 1 },
  arrow: { stroke: '#e03131', width: 2, opacity: 1 },
  note: { color: '#ffd43b' },
  whiteout: { fill: '#ffffff' },
  stamp: { color: '#c92a2a', text: 'APPROVED' },
};

export const state = {
  docs: [],
  active: null,           // PdfDoc
  tool: 'select',
  sub: { shape: 'rect' },
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,        // { pageId, objId }
  pending: null,          // object waiting to be placed (image, signature, stamp)
  editingId: null,        // text object in edit mode
  author: localStorage.getItem('pdfstudio.author') || '',
};

export function saveToolOpts() {
  localStorage.setItem('pdfstudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool, extra) {
  state.tool = tool;
  if (tool !== 'place') state.pending = null;
  if (extra) Object.assign(state.sub, extra);
  emit('tool', tool);
}

export function select(pageId, objId) {
  state.selection = objId ? { pageId, objId } : null;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `pdfstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
