// editor-free.com landing page: theme toggle and closing the language menu.
const root = document.documentElement;
const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
document.getElementById('themeBtn')?.addEventListener('click', () => {
  const next = dark() ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('editorfree.theme', next); } catch {}
});
// The editors use the same setting: follow a change made in another tab, or before the back button.
const syncTheme = () => {
  let s = null;
  try { s = localStorage.getItem('editorfree.theme'); } catch {}
  if (s === 'light' || s === 'dark') root.dataset.theme = s; else delete root.dataset.theme;
};
addEventListener('storage', e => { if (e.key === 'editorfree.theme' || e.key === null) syncTheme(); });
addEventListener('pageshow', e => { if (e.persisted) syncTheme(); });
document.addEventListener('click', e => {
  document.querySelectorAll('details.lang[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('details.lang[open]').forEach(d => { d.open = false; });
});
// Opening an editor from a translated page opens it in that language too (the editors share editorfree.lang).
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  // Switching the language here is a choice for the editors as well, also back to English.
  if (a?.hreflang) {
    try { localStorage.setItem('editorfree.lang', a.hreflang); } catch {}
    return;
  }
  if (!a || !/^\/[a-z-]+\/$/.test(new URL(a.href, location.href).pathname) || /^\/(de|fr|es|cs|pl|privacy|imprint)\/$/.test(new URL(a.href, location.href).pathname)) return;
  const lang = root.lang.slice(0, 2);
  if (lang !== 'en') try { localStorage.setItem('editorfree.lang', lang); } catch {}
});
// The editors' feature lists on the main page are closed; a link to one of them (/#pdf) opens it.
const reveal = () => {
  const d = /^#[\w-]+$/.test(location.hash) && document.querySelector(`details.app-sec[id="${location.hash.slice(1)}"]`);
  if (d) { d.open = true; d.scrollIntoView(); }
};
addEventListener('hashchange', reveal);
reveal();
