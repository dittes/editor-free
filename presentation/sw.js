// sw.js — offline support. App files are served network-first (so updates
// show up at once) and fall back to the cache when offline.

const CACHE = 'slidestudio-v14';
const CORE = [
  '../shared/app.css', '../shared/ui.js', '../shared/names.js', '../shared/i18n.js', '../shared/theme.js', '../shared/safety.js', '../shared/recent.js', '../shared/suite.js', '../shared/suite.css', '../shared/export.js', '../shared/open-in.js', '../shared/filetypes.js', '../shared/stats.js', '../shared/entry.js', '../shared/unsaved.js', '../shared/chart-xml.js',
  './', 'index.html', 'manifest.webmanifest', 'icons/icon.svg',
  'css/app.css', 'css/deck.css',
  'js/app.js', 'js/doc.js', 'js/layouts.js', 'js/themes.js', 'js/render.js', 'js/viewer.js', 'js/presenter.js', 'js/sidebar.js', 'js/inspector.js', 'js/tools.js',
  'js/ops.js', 'js/media.js', 'js/player.js', 'js/pptx-video.js', 'js/pptx-chart.js', 'js/pptx-timing.js', 'js/pptx-finish.js', 'js/pptx-keep.js', 'js/pptx-patch.js', 'js/pptx-outline.js', 'js/shapes.js', 'js/anim.js', 'js/pen.js', 'js/footer.js', 'js/charts.js', 'js/templates.js', 'js/template-text.js', 'js/ui.js', 'js/store.js', 'js/icons.js', 'js/lib.js', 'js/recent.js',
  'js/i18n.js', 'js/i18n-de.js', 'js/i18n-fr.js', 'js/i18n-es.js', 'js/i18n-cs.js', 'js/i18n-pl.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('slidestudio-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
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
