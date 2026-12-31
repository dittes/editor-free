// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts are cached the first time they are used.

const CACHE = 'chartstudio-v5';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js',
  '../shared/entry.js', '../shared/unsaved.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'css/app.css', 'css/chart.css', 'vendor/fonts/Inter-Regular.woff2', 'vendor/fonts/Inter-Bold.woff2',
  'js/app.js', 'js/doc.js', 'js/data.js', 'js/geo.js', 'js/frame.js', 'js/scene.js', 'js/charts.js', 'js/suggest.js', 'js/samples.js', 'js/theme.js',
  'js/viewer.js', 'js/table.js', 'js/sidebar.js', 'js/inspector.js', 'js/tools.js', 'js/readfile.js', 'js/export.js', 'js/live.js',
  'js/ui.js', 'js/store.js', 'js/icons.js', 'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'js/recent.js', 'js/lib.js',
  'maps/world.json', 'maps/cities.json', 'maps/de.json', 'maps/at.json', 'maps/ch.json', 'maps/us.json', 'maps/fr.json', 'maps/es.json', 'maps/it.json', 'maps/pl.json', 'maps/cz.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('chartstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
