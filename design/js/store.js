// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = {
  docs: [],
  active: null,          // DesignDoc
  tool: 'select',        // select | hand
};

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

export function prefs(key, value) {
  const k = `designstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  try { localStorage.setItem(k, JSON.stringify(value)); } catch { /* storage is off */ }
  return value;
}
