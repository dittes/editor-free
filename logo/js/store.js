// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('logostudio.tools') || '{}'); } catch { return {}; } })();

// Defaults for new objects, per tool. Lengths are fractions of the artboard width.
export const DEFAULTS = {
  shape: { fill: '#e11d48', stroke: null, sw: 0.006 },
  line: { stroke: '#1f2328', sw: 0.008, cap: 'round' },
  pen: { fill: null, stroke: '#1f2328', sw: 0.006 },
  text: { font: 'poppins-700', size: 0.09, fill: '#1f2328', ls: 0 },
  curvedText: { font: 'poppins-700', size: 0.06, fill: '#1f2328', ls: 0.12 },
  polygon: { sides: 6 },
  star: { points: 5, inner: 0.48 },
};

export const state = {
  docs: [],
  active: null,          // LogoDoc
  tool: 'select',
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: [],         // ids of selected objects
  editingId: null,       // text object being edited inline
};

export function saveToolOpts() {
  localStorage.setItem('logostudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

/** Select objects by id (array, single id, or nothing). */
export function select(ids) {
  state.selection = ids ? (Array.isArray(ids) ? [...ids] : [ids]) : [];
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `logostudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
