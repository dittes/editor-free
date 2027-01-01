// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts come from the cache first. All of them are stored on install, so
// opening, writing and exporting documents work offline from the start.

const CACHE = 'documentstudio-v9';
const CORE = [
  '../shared/app.css', '../shared/phone.css', '../shared/phone.js', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/entry.js', '../shared/odt.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  '../shared/vendor/pdf-lib/pdf-lib.esm.min.js', '../shared/vendor/pdf-lib/fontkit.umd.min.js?v=2', 'css/app.css', 'css/document.css',
  'js/app.js', 'js/clip.js', 'js/doc.js', 'js/docx-read.js', 'js/docx-write.js', 'js/drafts.js', 'js/editor.js', 'js/exporters.js',
  'js/fonts.js', 'js/i18n-cs.js', 'js/i18n-de.js', 'js/i18n-es.js', 'js/i18n-fr.js', 'js/i18n-pl.js', 'js/i18n.js', 'js/icons.js',
  'js/importers.js', 'js/inspector.js', 'js/lib.js', 'js/lists.js', 'js/model.js', 'js/ox.js', 'js/pager.js', 'js/pdf.js', 'js/props.js',
  'js/recent.js', 'js/search.js', 'js/sidebar.js', 'js/store.js', 'js/styles.js', 'js/tables.js', 'js/templates.js', 'js/thumb.js',
  'js/toc.js', 'js/tools.js', 'js/ui.js', 'js/view.js', 'vendor/fflate/fflate.js', 'vendor/marked/marked.esm.js',
  'vendor/fonts/Caladea-Bold.ttf', 'vendor/fonts/Caladea-BoldItalic.ttf', 'vendor/fonts/Caladea-Italic.ttf',
  'vendor/fonts/Caladea-Regular.ttf', 'vendor/fonts/Carlito-Bold.ttf', 'vendor/fonts/Carlito-BoldItalic.ttf',
  'vendor/fonts/Carlito-Italic.ttf', 'vendor/fonts/Carlito-Regular.ttf', 'vendor/fonts/DejaVuSans-Bold.ttf',
  'vendor/fonts/DejaVuSans-BoldItalic.ttf', 'vendor/fonts/DejaVuSans-Italic.ttf', 'vendor/fonts/DejaVuSans-Regular.ttf',
  'vendor/fonts/Gelasio-Bold.ttf', 'vendor/fonts/Gelasio-BoldItalic.ttf', 'vendor/fonts/Gelasio-Italic.ttf',
  'vendor/fonts/Gelasio-Regular.ttf', 'vendor/fonts/Inter-Bold.ttf', 'vendor/fonts/Inter-BoldItalic.ttf', 'vendor/fonts/Inter-Italic.ttf',
  'vendor/fonts/Inter-Regular.ttf', 'vendor/fonts/LiberationMono-Bold.ttf', 'vendor/fonts/LiberationMono-BoldItalic.ttf',
  'vendor/fonts/LiberationMono-Italic.ttf', 'vendor/fonts/LiberationMono-Regular.ttf', 'vendor/fonts/LiberationSans-Bold.ttf',
  'vendor/fonts/LiberationSans-BoldItalic.ttf', 'vendor/fonts/LiberationSans-Italic.ttf', 'vendor/fonts/LiberationSans-Regular.ttf',
  'vendor/fonts/LiberationSerif-Bold.ttf', 'vendor/fonts/LiberationSerif-BoldItalic.ttf', 'vendor/fonts/LiberationSerif-Italic.ttf',
  'vendor/fonts/LiberationSerif-Regular.ttf',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('documentstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
