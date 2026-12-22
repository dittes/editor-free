// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = {
  docs: [],
  active: null,          // FontDoc
  mode: 'glyphs',        // glyphs (overview) | edit (one glyph) | spacing | preview
  tool: 'select',        // select | pen | brush | rect | ellipse | hand (glyph editor)
  glyph: null,           // id of the glyph in the editor
  picked: new Set(),     // glyph ids selected in the overview
  category: 'all',
  query: '',
};

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

export function prefs(key, value) {
  const k = `fontstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}

/** Tool options with their defaults; changed ones are remembered. */
export const options = {
  brush: { width: 80, nib: 'round', angle: 40, smooth: 0.5, pressure: true },
  template: { on: true, font: 'sans' },
  snap: true, fill: true, radius: 0, autoSpace: true, sideBearing: 50,
  text: 'Hamburgefonstiv',
  preview: { size: 72, line: 1.3, align: 'left', invert: false, sample: 'waterfall' },
  ...(prefs('options') || {}),
};
export function setOption(key, value) {
  options[key] = value !== null && typeof value === 'object' ? { ...options[key], ...value } : value;
  prefs('options', options);
  emit('options', key);
}
