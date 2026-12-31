// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts are cached the first time they are used.

const CACHE = 'animationstudio-v8';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/entry.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'css/app.css', 'css/animation.css',
  '../shared/anim/index.js', '../shared/anim/gif.js', '../shared/anim/png.js', '../shared/anim/webp.js', '../shared/anim/palette.js', '../shared/anim/worker.js',
  'js/app.js', 'js/store.js', 'js/anim.js', 'js/render.js', 'js/doc.js', 'js/shapes.js', 'js/text.js', 'js/viewer.js', 'js/timeline.js', 'js/ops.js', 'js/templates.js',
  'js/sidebar.js', 'js/inspector.js', 'js/tools.js', 'js/formats.js', 'js/exporters.js', 'js/autosave.js',
  'js/ui.js', 'js/icons.js', 'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'js/recent.js', 'js/lib.js',
  'vendor/fonts/AbrilFatface-Regular.woff2', 'vendor/fonts/ArchivoBlack-Regular.woff2', 'vendor/fonts/BebasNeue-Regular.woff2', 'vendor/fonts/Bungee-Regular.woff2', 'vendor/fonts/DMSerifDisplay-Regular.woff2', 'vendor/fonts/Lobster-Regular.woff2', 'vendor/fonts/Pacifico-Regular.woff2', 'vendor/fonts/Poppins-Bold.woff2', 'vendor/fonts/Poppins-Regular.woff2', 'vendor/fonts/Righteous-Regular.woff2', 'vendor/fonts/SpaceMono-Bold.woff2',
  'vendor/fflate/fflate.js', 'vendor/mediabunny/mediabunny.min.mjs', 'vendor/symbols/phosphor.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('animationstudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
