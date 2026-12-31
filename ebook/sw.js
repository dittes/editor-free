// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts come from the cache first. All of them are stored on install, so
// importing, exporting and the cover designer work offline from the start.

const CACHE = 'ebookstudio-v9';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/entry.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/odt.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'css/app.css', 'css/ebook.css',
  'js/app.js', 'js/check.js', 'js/code.js', 'js/cover.js', 'js/doc.js', 'js/docx.js', 'js/drafts.js', 'js/epub.js', 'js/exporters.js', 'js/i18n-cs.js',
  'js/i18n-de.js', 'js/i18n-es.js', 'js/i18n-fr.js', 'js/i18n-pl.js', 'js/i18n.js', 'js/icons.js', 'js/importers.js', 'js/inspector.js',
  'js/lib.js', 'js/page.js', 'js/preview.js', 'js/recent.js', 'js/search.js', 'js/sidebar.js', 'js/store.js', 'js/templates.js',
  'js/themes.js', 'js/tools.js', 'js/ui.js', 'js/viewer.js', 'js/writer.js', 'js/xhtml.js',
  'vendor/fflate/fflate.js', 'vendor/fonts/AbrilFatface-Regular.ttf', 'vendor/fonts/BebasNeue-Regular.ttf', 'vendor/fonts/DMSerifDisplay-Regular.ttf',
  'vendor/fonts/GreatVibes-Regular.ttf', 'vendor/fonts/IBMPlexSans-Bold.ttf', 'vendor/fonts/IBMPlexSans-BoldItalic.ttf',
  'vendor/fonts/IBMPlexSans-Italic.ttf', 'vendor/fonts/IBMPlexSans-Regular.ttf', 'vendor/fonts/Poppins-Bold.ttf', 'vendor/fonts/Poppins-Regular.ttf',
  'vendor/fonts/SourceSerif4-Bold.ttf', 'vendor/fonts/SourceSerif4-BoldItalic.ttf', 'vendor/fonts/SourceSerif4-Italic.ttf',
  'vendor/fonts/SourceSerif4-Regular.ttf', 'vendor/marked/marked.esm.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ebookstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isVendor = url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isVendor) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request)) || (await cache.match('index.html'));
    }
  })());
});
