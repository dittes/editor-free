// i18n.js (shared by all editor-free.com apps)
// Interface strings are written in English in the code; t() looks them up in the app's
// table for the chosen language (from the browser, or picked under Help > Language).
// The app is named by <meta name="app-id"> (e.g. "photostudio"), which keys its storage.

export const APP_ID = document.querySelector('meta[name="app-id"]')?.content || 'editorfree';

export const LANGUAGES = [
  ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['cs', 'Čeština'], ['pl', 'Polski'],
];
const CODES = LANGUAGES.map(l => l[0]);

// One language for the whole suite (editorfree.lang); older per-app choices still count.
const stored = localStorage.getItem('editorfree.lang') || localStorage.getItem(`${APP_ID}.lang`);
const fromBrowser = (navigator.languages || [navigator.language]).map(l => (l || '').slice(0, 2).toLowerCase()).find(l => CODES.includes(l));
export const LANG = CODES.includes(stored) ? stored : (fromBrowser || 'en');
document.documentElement.lang = LANG;

let TABLE = {};
if (LANG !== 'en') {
  try { TABLE = (await import(new URL(`js/i18n-${LANG}.js`, document.baseURI).href)).default; }
  catch (err) { console.warn('Missing translation', LANG, err); }
}

const missing = new Set();
// Text that is already translated (helpers such as field() or dialog() translate their
// arguments, and callers sometimes pass a string they translated with parameters) and
// text without letters (sizes, ratios, codec names) passes through unchanged.
const VALUES = new Set(Object.values(TABLE));
const PATTERNS = Object.values(TABLE).filter(v => /\{\w+\}/.test(v)).map(v =>
  new RegExp(`^${v.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '.+')}$`, 's'));
const NEUTRAL = /^[\d\s:×·.,%()+\-–\/≈≤]*(p|px|fps|MB|KB|kbit\/s|×)?[\d\s:×·.,%()+\-–\/≈≤]*$|^(MP4|MP3|WAV|WebM|GIF|SRT|VTT|WebVTT|AAC|H\.264|VP9|Opus|PNG|JPEG)$/;
const isTranslated = text => !/\p{L}/u.test(text) || VALUES.has(text) || NEUTRAL.test(text) || PATTERNS.some(r => r.test(text));

export function t(text, params) {
  let s = text;
  if (LANG !== 'en') {
    if (TABLE[text] !== undefined) s = TABLE[text];
    else if (!isTranslated(text)) missing.add(text);
  }
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function setLang(lang) {
  localStorage.setItem('editorfree.lang', lang);
  localStorage.removeItem(`${APP_ID}.lang`);
  location.reload();
}

/** For development: strings with no translation in the current language yet. */
window.__missingStrings = () => [...missing];
