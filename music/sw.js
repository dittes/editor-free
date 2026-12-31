// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Vendored libraries
// are cached the first time they are used.

const CACHE = 'musicstudio-v5';
const SOUNDS = 'musicsounds-2';   // the first set was replaced as a whole
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/takes.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/entry.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/denoise.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg',
  'css/app.css', 'css/music.css',
  'js/app.js', 'js/automix.js', 'js/compose.js', 'js/dialogs.js', 'js/doc.js', 'js/dock.js', 'js/dsp-worker.js',
  'js/dsp.js', 'js/effects.js', 'js/engine.js', 'js/files.js', 'js/generator.js', 'js/i18n.js', 'js/icons.js',
  'js/inspector.js', 'js/instruments.js', 'js/kits.js', 'js/lib.js', 'js/loops.js', 'js/noise.js', 'js/mp3-worker.js', 'js/noteedit.js',
  'js/process.js', 'js/project.js', 'js/recent.js', 'js/record-worklet.js', 'js/recorder.js', 'js/samples.js', 'js/sheet.js', 'js/sidebar.js',
  'js/smf.js', 'js/store.js', 'js/theory.js', 'js/timeline.js', 'js/ui.js', 'js/i18n-de.js', 'js/i18n-fr.js',
  'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  '../audio/js/ops.js', '../audio/js/lib.js', '../audio/js/flac.js', '../audio/js/process-worker.js',
  'vendor/fflate/fflate.js', 'vendor/lamejs/lame.min.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('musicstudio-') && k !== CACHE || k.startsWith('musicsounds') && k !== SOUNDS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isVendor = url.pathname.includes('/vendor/'), isSound = url.pathname.endsWith('.pack');
  e.respondWith((async () => {
    // The sounds are large: kept apart so that an update of the app does not fetch them again
    const cache = await caches.open(isSound ? SOUNDS : CACHE);
    if (isVendor || isSound) {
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
