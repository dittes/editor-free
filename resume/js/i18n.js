// i18n.js
// Interface strings are written in English in the code; t() looks them up in the
// table for the chosen language (from the browser, or picked under Help > Language).

export const LANGUAGES = [
  ['en', 'English'], ['de', 'Deutsch'], ['fr', 'Français'], ['es', 'Español'], ['cs', 'Čeština'], ['pl', 'Polski'],
];
const CODES = LANGUAGES.map(l => l[0]);

const stored = localStorage.getItem('resumestudio.lang');
const fromBrowser = (navigator.languages || [navigator.language]).map(l => (l || '').slice(0, 2).toLowerCase()).find(l => CODES.includes(l));
export const LANG = CODES.includes(stored) ? stored : (fromBrowser || 'en');
document.documentElement.lang = LANG;

let TABLE = {};
if (LANG !== 'en') {
  try { TABLE = (await import(`./i18n-${LANG}.js`)).default; } catch (err) { console.warn('Missing translation', LANG, err); }
}

const missing = new Set();

export function t(text, params) {
  let s = text;
  if (LANG !== 'en' && /\p{L}/u.test(text)) {
    if (TABLE[text] !== undefined) s = TABLE[text];
    else missing.add(text);
  }
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

export function setLang(lang) {
  localStorage.setItem('resumestudio.lang', lang);
  location.reload();
}

/** For development: strings with no translation in the current language yet. */
window.__missingStrings = () => [...missing];
