// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = {
  docs: [],
  active: null,      // InvoiceDoc
  selection: null,   // { sec, item }: sec is doc | buyer | seller | tax | pay | design | item
  editing: null,     // address of the field being edited on the page
};

export function select(sec, item = null) {
  const next = sec ? { sec, item } : null;
  if (JSON.stringify(next) === JSON.stringify(state.selection)) return;
  state.selection = next;
  emit('selection', next);
}

export function prefs(key, value) {
  const k = `invoicestudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  try { localStorage.setItem(k, JSON.stringify(value)); } catch (err) { console.warn('storage', err); }
  return value;
}
