// store.js
// Shared application state, preferences and a tiny event bus.

export const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const on = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

export const state = {
  docs: [],
  active: null,     // RecDoc
};

export function prefs(key, value) {
  const k = `screenrecorder.${key}`;
  if (value === undefined) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
  try { localStorage.setItem(k, JSON.stringify(value)); } catch { /* private mode */ }
  return value;
}

/** Recording settings; remembered between visits. */
export const SETTINGS = {
  countdown: 3,        // seconds
  fps: 30,             // 30 | 60
  quality: 'standard', // standard | high
  denoise: true,       // microphone: noise suppression, echo cancellation, automatic level
  systemAudio: true,   // ask for the sound of the shared tab or screen
  floating: true,      // floating controls (Document Picture-in-Picture)
  cameraId: '', micId: '',
  notes: '',
  ...(prefs('settings') || {}),
};
export function setSetting(key, value) {
  SETTINGS[key] = value;
  prefs('settings', SETTINGS);
  emit('settings', key);
}
