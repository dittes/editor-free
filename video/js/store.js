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
  selected: [],           // ids of the selected clips; the one chosen last is the main one
  get selection() { return this.selected.at(-1) || null; },
  set selection(id) { this.selected = id ? [id] : []; },
  several: false,         // a tap adds a clip to the selection (for touch screens)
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

/** Select one clip, several (a list of ids) or none. */
export function select(ids) {
  state.selected = Array.isArray(ids) ? [...new Set(ids)] : ids ? [ids] : [];
  emit('selection', state.selection);
}
export const isSelected = id => state.selected.includes(id);
/** Add a clip to the selection or take it out. */
export const toggleSelected = id => select(isSelected(id) ? state.selected.filter(x => x !== id) : [...state.selected, id]);

export function prefs(key, value) {
  const k = `videostudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
