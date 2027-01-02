// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts are cached the first time they are used.

const CACHE = 'designstudio-v1';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/unsaved.js', '../shared/recent.js', '../shared/entry.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'css/app.css', 'css/design.css',
  'js/actions.js', 'js/app.js', 'js/art.js', 'js/calendar.js', 'js/doc.js', 'js/draw.js', 'js/export.js', 'js/files.js', 'js/fonts.js', 'js/formats.js', 'js/gallery.js', 'js/i18n.js', 'js/icons.js', 'js/id.js', 'js/inspector.js', 'js/lib.js', 'js/library.js', 'js/pages.js', 'js/paint.js', 'js/palettes.js', 'js/path.js', 'js/pictures.js', 'js/qr.js', 'js/recent.js', 'js/render.js', 'js/sanitize.js', 'js/scenes.js', 'js/shapes.js', 'js/sidebar.js', 'js/store.js', 'js/templates-cards.js', 'js/templates-print.js', 'js/templates-social.js', 'js/templates.js', 'js/text.js', 'js/tools.js', 'js/ui.js', 'js/viewer.js',
  'js/i18n-cs.js', 'js/i18n-de.js', 'js/i18n-es.js', 'js/i18n-fr.js', 'js/i18n-pl.js', 'js/words-cs.js', 'js/words-de.js', 'js/words-es.js', 'js/words-fr.js', 'js/words-pl.js',
  'vendor/opentype/opentype.module.js', 'vendor/fflate/fflate.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('designstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
