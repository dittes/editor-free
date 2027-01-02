// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline. Large libraries
// (ffmpeg.wasm, encoders) are cached the first time they are used.

const CACHE = 'videostudio-v14';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/entry.js', '../shared/handoff.js', '../shared/speech.js', '../shared/sound-spans.js', '../shared/keep.js', '../shared/denoise.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-180.png',
  'css/app.css', 'css/video.css',
  'js/app.js', 'js/doc.js', 'js/media.js', 'js/render.js', 'js/player.js', 'js/viewer.js', 'js/timeline.js',
  'js/sidebar.js', 'js/inspector.js', 'js/tools.js', 'js/ops.js',
  'js/ui.js', 'js/store.js', 'js/icons.js', 'js/i18n.js', 'js/lib.js', 'js/recent.js',
  'js/effects.js', 'js/path.js', 'js/sound.js', 'js/titles.js', 'js/backdrops.js', 'js/transitions.js', 'js/transition-panel.js', 'js/templates.js', 'js/gallery.js',
  '../audio/js/ops.js', '../audio/js/lib.js', '../audio/js/flac.js', '../audio/js/process-worker.js', '../music/js/dsp.js',
  'js/speech.js', 'js/speech-model.js', 'js/speech-core.js', 'js/speech-worker.js',
  'vendor/fonts/Anton-latin.woff2', 'vendor/fonts/Anton-latin-ext.woff2',
  'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
  'vendor/mediabunny/mediabunny.min.mjs', 'vendor/mp4-muxer/mp4-muxer.mjs', 'vendor/webm-muxer/webm-muxer.mjs', 'vendor/fflate/fflate.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('videostudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/whisper/')) return;   // js/speech-worker.js keeps the speech model itself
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
