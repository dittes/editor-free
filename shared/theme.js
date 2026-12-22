// theme.js (shared): one light/dark setting for all editors and the main page.
// localStorage editorfree.theme is 'light', 'dark' or 'system'. The main page reads the same key.
const KEY = 'editorfree.theme';
const VALID = ['light', 'dark', 'system'];
const APP = document.querySelector('meta[name="app-id"]')?.content || 'editorfree';
const LEGACY = `${{ spreadsheetstudio: 'sheetstudio', presentationstudio: 'slidestudio' }[APP] || APP}.theme`; // two apps store under another name

// Until 2026-12 every app had its own setting. The first app opened with a light or dark choice passes it on.
try {
  const own = JSON.parse(LEGACY !== KEY && localStorage.getItem(LEGACY) || 'null');
  if (!VALID.includes(localStorage.getItem(KEY)) && (own === 'light' || own === 'dark')) localStorage.setItem(KEY, own);
  if (own) localStorage.removeItem(LEGACY);
} catch {}

let current = null;
current = read();

function read() {
  try { const v = localStorage.getItem(KEY); return VALID.includes(v) ? v : 'system'; } catch { return current || 'system'; }
}

export const getTheme = () => current;

export function setTheme(theme) {
  if (theme === current) return;
  current = theme;
  try { localStorage.setItem(KEY, theme); } catch {}
}

/** Calls fn(theme) when the setting changes in another tab, or the system switches between light and dark. */
export function onThemeChange(fn) {
  const sync = () => { const v = read(); if (v !== current) { current = v; fn(v); } };
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) sync(); });
  addEventListener('pageshow', e => { if (e.persisted) sync(); }); // back button: the page comes back as it was left
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => fn(current));
}
