// store.js
// Shared application state, a tiny event bus and saved preferences.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export function prefs(key, value) {
  const k = `drawingstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  try { localStorage.setItem(k, JSON.stringify(value)); } catch (err) { console.info('prefs', err.message); }
  return value;
}

// Tools that paint with a brush preset. Each keeps its own preset, size and opacity.
export const PAINT_TOOLS = ['brush', 'eraser', 'smudge'];

export const state = {
  docs: [],
  active: null,                 // DrawDoc
  tool: 'brush',                // brush eraser smudge fill gradient shape text picker select transform hand
  color: prefs('color') || '#1f2937',
  color2: prefs('color2') || '#ffffff',
  recentColors: prefs('recentColors') || [],
  brushes: {},                  // tool -> live brush settings (a preset plus the user's changes)
  opts: {
    fill: { tolerance: 24, allLayers: true, grow: 1, contiguous: true },
    shape: { kind: 'line', mode: 'outline' },
    select: { kind: 'lasso', mode: 'new', tolerance: 24 },
    gradient: { kind: 'linear', to: 'transparent' },
    ...(prefs('opts') || {}),
  },
  pen: { gamma: 1, simulate: true, finger: 'auto', quickShape: true, ...(prefs('pen') || {}) },
  penSeen: false,
};

export function setTool(tool) {
  if (state.tool === tool) return;
  const prev = state.tool;
  state.tool = tool;
  emit('tool', { tool, prev });
}

export function setOpt(tool, key, value) {
  state.opts[tool] = { ...state.opts[tool], [key]: value };
  prefs('opts', state.opts);
  emit('opts', { tool });
}

export function setColor(hex, { quiet = false } = {}) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return;
  state.color = hex.toLowerCase();
  prefs('color', state.color);
  emit('color', { quiet });
}

export function swapColors() {
  [state.color, state.color2] = [state.color2, state.color];
  prefs('color', state.color); prefs('color2', state.color2);
  emit('color', {});
}

export function rememberColor(hex) {
  if (state.recentColors[0] === hex) return;
  state.recentColors = [hex, ...state.recentColors.filter(c => c !== hex)].slice(0, 16);
  prefs('recentColors', state.recentColors);
  emit('recentColors');
}
