// store.js
// Application state and a small event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export function prefs(key, value) {
  const k = `musicstudio.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  localStorage.setItem(k, JSON.stringify(value));
  return value;
}

export const state = {
  songs: [], active: null,
  tool: 'select',                 // timeline: select | cut
  noteTool: 'draw',               // note editor: draw | select
  recording: false,
  metronome: !!prefs('metronome'),
  countIn: prefs('countIn') ?? 1, // bars
  keys: false,                    // the computer keyboard plays notes
  octave: 4,
  velocity: 100,
  latency: prefs('latency') ?? 0, // extra milliseconds a recording is moved forward
  dock: prefs('dock') || 'edit',  // edit | mixer | null
};
