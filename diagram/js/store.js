// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = {
  docs: [],
  active: null,          // DiagramDoc
  tool: 'select',        // select | hand | connect | text | shape:<id>
  selection: [],         // ids of selected nodes and connectors
};

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

/** Select nodes or connectors by id (array, single id, or nothing). */
export function select(ids) {
  state.selection = ids ? (Array.isArray(ids) ? [...new Set(ids)] : [ids]) : [];
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `diagramstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
