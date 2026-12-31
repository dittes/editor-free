// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Large libraries
// (HEIC decoder) are cached the first time they are used. The AI models are kept by
// js/ai.js in a cache of their own, so a new version of the app does not load them again.

const CACHE = 'photostudio-v12';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/entry.js', '../shared/curves.js', '../shared/unsaved.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'css/app.css', 'css/photo.css',
  'js/app.js', 'js/doc.js', 'js/viewer.js', 'js/sidebar.js', 'js/inspector.js', 'js/objects.js', 'js/pixels.js',
  'js/tools.js', 'js/ui.js', 'js/store.js', 'js/icons.js', 'js/i18n.js',
  'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'js/recent.js', 'js/lib.js', 'js/ops.js', 'js/templates.js', 'js/gallery.js', 'js/ai.js', 'js/ai-worker.js', 'js/raw.js', 'js/project.js',
  'vendor/fonts/Poppins-Regular.woff2', 'vendor/fonts/Poppins-Bold.woff2', 'vendor/fonts/BebasNeue-Regular.woff2', 'vendor/fonts/DMSerifDisplay-Regular.woff2', 'vendor/fonts/Pacifico-Regular.woff2',
  'vendor/exifr/exifr.esm.mjs', 'vendor/fflate/fflate.js', 'vendor/upng/UPNG.js', 'vendor/upng/pako.min.js', 'vendor/utif/UTIF.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('photostudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/vendor\/(models\/|ort\/.*\.wasm$)/.test(url.pathname)) return;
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
