// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const VIEWS = ['edit', 'translate', 'look'];

export const state = {
  docs: [],
  active: null,          // SubDoc
  view: 'edit',          // one of VIEWS
  tap: false,            // setting times while the video plays
};

export function setView(view) {
  if (!VIEWS.includes(view)) return;
  state.view = view;
  emit('view', view);
}

export function prefs(key, value) {
  const k = `subtitlestudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
