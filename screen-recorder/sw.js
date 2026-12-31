// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Libraries and
// fonts are cached the first time they are used.

const CACHE = 'screenrecorder-v7';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/entry.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js',
  '../shared/handoff.js', '../shared/speech.js', '../shared/sound-spans.js', '../video/js/speech-core.js', '../video/js/speech-model.js', '../video/js/speech-worker.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'css/app.css', 'css/recorder.css',
  'js/app.js', 'js/doc.js', 'js/compose.js', 'js/capture.js', 'js/library.js', 'js/media.js', 'js/player.js', 'js/viewer.js', 'js/floating.js',
  'js/sidebar.js', 'js/inspector.js', 'js/tools.js', 'js/ops.js', 'js/lib.js', 'js/store.js', 'js/ui.js', 'js/icons.js',
  'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  '../video/vendor/mediabunny/mediabunny.min.mjs',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('screenrecorder-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/whisper/')) return;   // video/js/speech-worker.js keeps the speech model itself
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
