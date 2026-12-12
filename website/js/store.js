// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('websitestudio.tools') || '{}'); } catch { return {}; } })();

// Defaults for new documents and the editor.
export const DEFAULTS = {
  site: { primary: '#ea580c', name: 'My Website' },
  export: { format: 'zip', pretty: true },
  editor: { viewMode: 'visual', viewport: 'desktop', outlines: false },
};

export const state = {
  docs: [],
  active: null,          // SiteDoc
  tool: 'select',        // 'select' (edit) or 'preview' (no overlays, links work like a browser preview)
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  selection: null,       // the selected element inside the preview (live DOM node) or null
  editing: null,         // element being edited inline
};

export function saveToolOpts() {
  localStorage.setItem('websitestudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

/** Select an element of the preview (or null). The doc remembers it as a path. */
export function select(node) {
  state.selection = node || null;
  emit('selection', state.selection);
}

export function prefs(key, value) {
  const k = `websitestudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
