// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

// Defaults for a new QR code. Users can make their current style the default (prefs 'defaults').
export const DEFAULTS = {
  ecc: 'M',
  style: {
    moduleShape: 'square', finderOuter: 'square', finderInner: 'square',
    fgColor: '#111827', fgGradient: { enabled: false, color2: '#0891b2', angle: 45 },
    bgColor: '#ffffff', transparentBg: false, quietZone: 4, sizePx: 1024,
  },
  logo: { dataUrl: null, sizeRatio: 0.22, padding: 1, shape: 'rounded', excavate: true },
  frame: { style: 'none', labelText: 'SCAN ME', labelColor: '#ffffff', frameColor: '#111827' },
};

export const state = {
  docs: [],
  active: null,          // QrDoc
  tool: 'select',        // select | hand
};

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

export function prefs(key, value) {
  const k = `qrstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
