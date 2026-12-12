// editor-free.com landing page: theme toggle and closing the language menu.
const root = document.documentElement;
const dark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
document.getElementById('themeBtn')?.addEventListener('click', () => {
  const next = dark() ? 'light' : 'dark';
  root.dataset.theme = next;
  try { localStorage.setItem('editorfree.theme', next); } catch {}
});
document.addEventListener('click', e => {
  document.querySelectorAll('details.lang[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('details.lang[open]').forEach(d => { d.open = false; });
});
// Opening an editor from a translated page opens it in that language too (the editors share editorfree.lang).
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || !/^\/[a-z-]+\/$/.test(new URL(a.href, location.href).pathname) || /^\/(de|fr|es|cs|pl|privacy|imprint)\/$/.test(new URL(a.href, location.href).pathname)) return;
  const lang = root.lang.slice(0, 2);
  if (lang !== 'en') try { localStorage.setItem('editorfree.lang', lang); } catch {}
});
