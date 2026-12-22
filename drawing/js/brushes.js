// brushes.js
// The built-in brush presets, the user's own brushes and the current brush of each painting tool.

import { state, emit, prefs } from './store.js';
import { registerCustomTip } from './engine.js';

const ink = { engine: 'ink', opacity: 1, flow: 1, spacing: 0.06, tip: 'round', hardness: 1 };
const st = { engine: 'stamp', opacity: 1, flow: 1, spacing: 0.1, tip: 'round', hardness: 0.9 };

/** pSize / pOpacity: how strongly pen pressure changes size and opacity (0–1). */
export const PRESETS = [
  { id: 'pencil', cat: 'Sketch', name: 'Pencil', ...st, tip: 'pencil', size: 7, flow: 0.55, spacing: 0.12, pSize: 0.35, pOpacity: 0.75, tilt: 0.9, angleMode: 'random', grain: 'paper', grainAmt: 0.8, smoothing: 0.15 },
  { id: 'softpencil', cat: 'Sketch', name: 'Soft pencil 6B', ...st, tip: 'pencil', size: 20, flow: 0.38, spacing: 0.08, pSize: 0.3, pOpacity: 0.85, tilt: 1, angleMode: 'random', grain: 'paper', grainAmt: 0.9, smoothing: 0.1 },
  { id: 'colorpencil', cat: 'Sketch', name: 'Coloured pencil', ...st, tip: 'pencil', size: 13, flow: 0.4, spacing: 0.1, pSize: 0.25, pOpacity: 0.7, tilt: 0.7, angleMode: 'random', grain: 'rough', grainAmt: 0.85, colorJitter: 0.08, smoothing: 0.1 },
  { id: 'charcoal', cat: 'Sketch', name: 'Charcoal', ...st, tip: 'charcoal', size: 42, flow: 0.42, spacing: 0.07, pSize: 0.35, pOpacity: 0.8, tilt: 0.7, angleMode: 'random', grain: 'rough', grainAmt: 0.92, smoothing: 0.05 },
  { id: 'chalk', cat: 'Sketch', name: 'Chalk', ...st, tip: 'sponge', size: 34, flow: 0.7, spacing: 0.08, pSize: 0.2, pOpacity: 0.5, angleMode: 'random', grain: 'rough', grainAmt: 1, smoothing: 0.05 },

  { id: 'inkpen', cat: 'Ink', name: 'Ink pen', ...ink, size: 12, pSize: 0.9, minSize: 0.06, taper: 1, smoothing: 0.45 },
  { id: 'technical', cat: 'Ink', name: 'Technical pen', ...ink, size: 6, pSize: 0, smoothing: 0.35 },
  { id: 'brushpen', cat: 'Ink', name: 'Brush pen', ...ink, size: 40, pSize: 1, minSize: 0.02, taper: 1.4, smoothing: 0.6 },
  { id: 'dryink', cat: 'Ink', name: 'Dry ink', ...st, tip: 'charcoal', size: 22, spacing: 0.05, pSize: 0.75, minSize: 0.1, angleMode: 'random', grain: 'rough', grainAmt: 0.55, smoothing: 0.35 },
  { id: 'calligraphy', cat: 'Ink', name: 'Calligraphy pen', ...st, tip: 'square', size: 34, roundness: 0.16, angle: -40, spacing: 0.02, pSize: 0.15, smoothing: 0.5 },
  { id: 'marker', cat: 'Ink', name: 'Marker', ...st, tip: 'square', size: 38, roundness: 0.45, angle: -30, spacing: 0.04, opacity: 0.6, blend: 'multiply', smoothing: 0.25 },
  { id: 'pixel', cat: 'Ink', name: 'Pixel', engine: 'pixel', tip: 'square', size: 1, opacity: 1, flow: 1, spacing: 0.5, pSize: 0, smoothing: 0 },

  { id: 'round', cat: 'Paint', name: 'Round brush', ...st, hardness: 0.72, size: 46, flow: 0.75, spacing: 0.06, pSize: 0.6, minSize: 0.15, pOpacity: 0.3, smoothing: 0.2 },
  { id: 'flat', cat: 'Paint', name: 'Flat brush', ...st, tip: 'comb', size: 70, flow: 0.7, spacing: 0.03, pSize: 0.15, pOpacity: 0.4, angleMode: 'follow', smoothing: 0.35 },
  { id: 'oil', cat: 'Paint', name: 'Oil paint (mixes)', engine: 'mix', tip: 'bristle', hardness: 0.8, size: 56, opacity: 1, flow: 0.85, spacing: 0.06, pSize: 0.3, pOpacity: 0.4, mix: 0.55, smoothing: 0.25 },
  { id: 'gouache', cat: 'Paint', name: 'Gouache', ...st, tip: 'bristle', size: 58, flow: 0.8, spacing: 0.05, pSize: 0.35, pOpacity: 0.35, angleMode: 'random', grain: 'canvas', grainAmt: 0.35, colorJitter: 0.05, smoothing: 0.2 },
  { id: 'watercolor', cat: 'Paint', name: 'Watercolour', ...st, hardness: 0.86, size: 80, flow: 0.9, spacing: 0.06, opacity: 0.75, pSize: 0.55, minSize: 0.2, wetEdge: 0.55, blend: 'multiply', smoothing: 0.35 },
  { id: 'airbrush', cat: 'Paint', name: 'Soft airbrush', ...st, hardness: 0, size: 160, flow: 0.12, spacing: 0.08, angleMode: 'random', pSize: 0, pOpacity: 0.85, smoothing: 0.1 },

  { id: 'spray', cat: 'Texture', name: 'Spray paint', ...st, tip: 'spray', size: 130, flow: 0.45, spacing: 0.12, pOpacity: 0.5, angleMode: 'random', smoothing: 0.05 },
  { id: 'splatter', cat: 'Texture', name: 'Ink splatter', ...st, tip: 'splatter', size: 120, spacing: 0.7, sizeJitter: 0.6, scatter: 0.35, angleMode: 'random', pSize: 0.4 },
  { id: 'sponge', cat: 'Texture', name: 'Sponge', ...st, tip: 'sponge', size: 110, flow: 0.55, spacing: 0.28, scatter: 0.12, angleMode: 'random', opJitter: 0.5, pOpacity: 0.4 },
  { id: 'clouds', cat: 'Texture', name: 'Clouds', ...st, tip: 'cloud', size: 200, flow: 0.28, spacing: 0.16, scatter: 0.22, sizeJitter: 0.5, angleMode: 'random', opJitter: 0.4, pOpacity: 0.5 },
  { id: 'leaves', cat: 'Texture', name: 'Leaves', ...st, tip: 'leaf', size: 60, roundness: 0.8, spacing: 0.35, count: 2, scatter: 0.8, sizeJitter: 0.55, angleMode: 'random', colorJitter: 0.6 },
  { id: 'grass', cat: 'Texture', name: 'Grass', ...st, tip: 'grass', size: 90, spacing: 0.2, scatter: 0.12, sizeJitter: 0.45, angleJitter: 0.05, colorJitter: 0.4 },
  { id: 'stars', cat: 'Texture', name: 'Stars', ...st, tip: 'star', size: 34, spacing: 1.1, scatter: 1.6, sizeJitter: 0.85, opJitter: 0.4, angleJitter: 0.08 },
];

export const ERASERS = [
  { id: 'e-hard', name: 'Hard eraser', ...ink, size: 40, pSize: 0, smoothing: 0.1 },
  { id: 'e-soft', name: 'Soft eraser', ...st, hardness: 0.1, size: 90, flow: 0.35, spacing: 0.07, pOpacity: 0.7, smoothing: 0.1 },
  { id: 'e-pencil', name: 'Pencil eraser', ...st, tip: 'charcoal', size: 46, flow: 0.5, spacing: 0.08, pOpacity: 0.6, angleMode: 'random', grain: 'paper', grainAmt: 0.5 },
  { id: 'e-pixel', name: 'Pixel eraser', engine: 'pixel', tip: 'square', size: 1, opacity: 1, flow: 1, spacing: 0.5, pSize: 0 },
];

export const SMUDGERS = [
  { id: 's-finger', name: 'Finger', engine: 'mix', tip: 'round', hardness: 0.35, size: 50, opacity: 0.8, spacing: 0.06, pSize: 0.2, pOpacity: 0.5 },
  { id: 's-soft', name: 'Soft blender', engine: 'mix', tip: 'round', hardness: 0, size: 110, opacity: 0.55, spacing: 0.05, pOpacity: 0.6 },
  { id: 's-bristle', name: 'Dry brush blender', engine: 'mix', tip: 'bristle', hardness: 0.5, size: 64, opacity: 0.85, spacing: 0.06, pSize: 0.2, pOpacity: 0.4 },
];

export const CATEGORIES = ['Sketch', 'Ink', 'Paint', 'Texture'];
export const listFor = tool => (tool === 'eraser' ? ERASERS : tool === 'smudge' ? SMUDGERS : PRESETS);

export let custom = prefs('customBrushes') || [];
export const customFor = tool => custom.filter(b => (b.tool || 'brush') === tool);
export const findPreset = (tool, id) => [...listFor(tool), ...customFor(tool)].find(b => b.id === id);

export async function initBrushes() {
  await Promise.all(custom.filter(b => b.tipUrl).map(b => registerCustomTip(b.tipId, b.tipUrl).catch(() => {})));
  const saved = prefs('brushState') || {};
  for (const [tool, def] of [['brush', 'pencil'], ['eraser', 'e-hard'], ['smudge', 's-finger']]) {
    const s = saved[tool], base = findPreset(tool, s?.id) || findPreset(tool, def);
    state.brushes[tool] = { ...base, ...(s && s.id === base.id ? s : {}), name: base.name };
  }
}

let timer = 0;
function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => prefs('brushState', Object.fromEntries(Object.entries(state.brushes).map(([k, b]) => { const { tipUrl, ...rest } = b; return [k, rest]; }))), 300);
}

const tweaks = {};   // brush id -> settings changed in this session, so switching back keeps them

export function pickBrush(tool, id) {
  const cur = state.brushes[tool];
  if (cur) tweaks[cur.id] = cur;
  const base = findPreset(tool, id);
  if (!base) return;
  state.brushes[tool] = tweaks[id] ? { ...tweaks[id] } : { ...base };
  persist();
  emit('brush', { tool, picked: true });
}

export function setBrush(tool, patch) {
  state.brushes[tool] = { ...state.brushes[tool], ...patch };
  persist();
  emit('brush', { tool });
}

export function resetBrush(tool) {
  const b = findPreset(tool, state.brushes[tool].id);
  delete tweaks[b.id];
  state.brushes[tool] = { ...b };
  persist();
  emit('brush', { tool, picked: true });
}

export function addCustom(tool, name, patch = {}) {
  const b = { ...state.brushes[tool], ...patch, id: `c${Date.now().toString(36)}`, name, tool, custom: true };
  delete b.cat;
  custom = [...custom, b];
  prefs('customBrushes', custom);
  pickBrush(tool, b.id);
  return b;
}

export function removeCustom(id) {
  const b = custom.find(x => x.id === id);
  if (!b) return;
  custom = custom.filter(x => x.id !== id);
  prefs('customBrushes', custom);
  const tool = b.tool || 'brush';
  if (state.brushes[tool].id === id) pickBrush(tool, listFor(tool)[0].id);
  else emit('brush', { tool, picked: true });
}

export const MAX_SIZE = 600;
/** Slider position 0–1 to brush size and back: small sizes get more room. */
export const sizeFromPos = u => { const s = Math.pow(u, 2.4) * (MAX_SIZE - 1) + 1; return s < 20 ? Math.round(s * 2) / 2 : Math.round(s); };
export const posFromSize = s => Math.pow((s - 1) / (MAX_SIZE - 1), 1 / 2.4);
