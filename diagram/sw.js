// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries, fonts
// and the icon library are cached the first time they are used.

const CACHE = 'diagramstudio-v9';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/entry.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/unsaved.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'css/app.css', 'css/diagram.css',
  'js/app.js', 'js/doc.js', 'js/viewer.js', 'js/sidebar.js', 'js/inspector.js', 'js/shapes.js', 'js/themes.js', 'js/tree.js',
  'js/route.js', 'js/scene.js', 'js/text.js', 'js/arrange.js', 'js/formats.js', 'js/symbols.js', 'js/templates.js', 'js/tools.js',
  'js/ui.js', 'js/store.js', 'js/icons.js', 'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'js/recent.js', 'js/lib.js', 'js/mermaid-more.js',
  'vendor/fflate/fflate.js', 'vendor/symbols/phosphor.js',
  'vendor/fonts/Inter-Regular.ttf', 'vendor/fonts/Inter-Bold.ttf', 'vendor/fonts/Inter-Italic.ttf', 'vendor/fonts/Inter-BoldItalic.ttf',
  'vendor/fonts/Inter-Regular.woff2', 'vendor/fonts/Inter-Bold.woff2', 'vendor/fonts/Inter-Italic.woff2', 'vendor/fonts/Inter-BoldItalic.woff2',
  '../shared/vendor/pdf-lib/pdf-lib.esm.min.js', '../shared/vendor/pdf-lib/fontkit.umd.min.js?v=2',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('diagramstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
