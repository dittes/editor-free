// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Vendored libraries
// are cached the first time they are used.

const CACHE = 'midistudio-v9';
const SOUNDS = 'musicsounds-2';   // the instruments, shared with Music Studio (same name as in music/sw.js)
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/entry.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/keep.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg',
  'css/app.css', 'css/midi.css',
  'js/app.js', 'js/doc.js', 'js/ops.js', 'js/synth.js', 'js/sounds.js', 'js/player.js', 'js/viewer.js', 'js/sidebar.js', 'js/inspector.js',
  'js/tools.js', 'js/templates.js', 'js/input.js', 'js/ui.js', 'js/store.js', 'js/icons.js', 'js/lib.js', 'js/recent.js',
  'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'vendor/fflate/fflate.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('midistudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isSound = url.pathname.endsWith('.pack'), isVendor = isSound || url.pathname.includes('/vendor/');
  e.respondWith((async () => {
    const cache = await caches.open(isSound ? SOUNDS : CACHE);
    if (isVendor) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) {
        if (isSound) for (const k of await cache.keys()) if (new URL(k.url).pathname === url.pathname) cache.delete(k);   // an older version
        cache.put(e.request, res.clone());
      }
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
