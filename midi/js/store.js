// store.js
// Shared application state and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

const saved = (() => { try { return JSON.parse(localStorage.getItem('midistudio.tools') || '{}'); } catch { return {}; } })();

export const DEFAULTS = {
  quantize: { grid: '1/16', strength: 100, ends: false, swing: 0 },
  humanize: { timing: 12, velocity: 10, length: 0 },
  transpose: { semis: 0 },
  audio: { format: 'mp3', kbps: 192, sampleRate: 44100, tail: 2, range: 'song' },
  newNote: { velocity: 96, length: 0 },
  scale: { root: 0, name: 'off' },
  keyboard: { octave: 4, velocity: 100 },
  chord: { root: 0, octave: 4, type: 'maj', length: 4 },
};

export const state = {
  docs: [],
  active: null,           // MidiDoc
  tool: 'select',         // select | draw | erase | hand
  opts: Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, { ...v, ...(saved[k] || {}) }])),
  playing: false,
  recording: false,
  metronome: false,
  qwerty: false,          // computer keyboard plays notes
  lane: 'velocity',       // velocity | cc number as string
};

export function saveToolOpts() {
  localStorage.setItem('midistudio.tools', JSON.stringify(state.opts));
}

export function setTool(tool) {
  state.tool = tool;
  emit('tool', tool);
}

export function prefs(key, value) {
  const k = `midistudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}
