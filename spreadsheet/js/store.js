// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('sheetstudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  view: { gridlines: true, formulas: false, headings: true },
  pdf: { orientation: 'landscape', paper: 'a4', fit: 'width', gridlines: true, headings: false, scope: 'sheet', title: true },
  csv: { delimiter: 'auto', header: true, trim: true, dedupe: true, emptyRows: true, caseInsensitive: false },
  convert: { target: 'xlsx' },
  chart: { type: 'column' },
};

export const state = {
  docs: [],
  active: null,           // WorkbookDoc
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  pivotTab: 'pivot',      // what the format panel shows on a pivot table: 'pivot' or 'cells'
  clipboard: null,        // internal copy: {clip, text, cut, sheetId, range, docId}
};

export function saveToolOpts() {
  localStorage.setItem('sheetstudio.tools', JSON.stringify(state.opts));
}

export function prefs(key, value) {
  const k = `sheetstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
