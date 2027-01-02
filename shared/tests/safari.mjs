// Two things Safari cannot do, imitated in Chromium: a private window stores no File or Blob in
// IndexedDB, and no canvas writes WebP. Usage: node shared/tests/safari.mjs [baseUrl]
import { createRequire } from 'node:module';
import { starter, GLOBAL } from './start.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = (process.argv[2] || 'http://localhost:8765').replace(/\/+$/, '');
const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let failed = 0;
const ok = (what, good, info = '') => { if (!good) failed++; console.log(good ? '✓' : '✗', what, good ? '' : `← ${info}`); };

const { context, active, start } = await starter(browser, base);
const ctx = await context();
await ctx.addInitScript(() => {
  const holds = v => v instanceof Blob || (!!v && typeof v === 'object' && !ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer) && Object.values(v).some(holds));
  const { put } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.put = function (v, ...k) { if (holds(v)) throw new DOMException('BlobURLs are not yet supported', 'DataCloneError'); return put.call(this, v, ...k); };
  const noWebp = type => (type === 'image/webp' ? 'image/png' : type);
  const C = HTMLCanvasElement.prototype, { toBlob, toDataURL } = C, O = OffscreenCanvas.prototype, { convertToBlob } = O;
  C.toBlob = function (fn, type, q) { return toBlob.call(this, fn, noWebp(type), q); };
  C.toDataURL = function (type, q) { return toDataURL.call(this, noWebp(type), q); };
  O.convertToBlob = function (o = {}) { return convertToBlob.call(this, { ...o, type: noWebp(o.type) }); };
});

const labels = page => page.evaluate(() => [...document.querySelectorAll('.menu .mi-label')].map(n => n.textContent));
for (const app of ['photo', 'animation']) {
  const page = await start(ctx, app);
  await page.click('#efExport');
  const list = await labels(page);
  ok(`${app}: no WebP in the export menu`, list.length > 3 && !list.some(l => /webp/i.test(l)), list.join(', '));
  if (app === 'photo') {
    await page.locator('.menu > .menu-item', { hasText: 'Open in…' }).hover();
    const popup = ctx.waitForEvent('page');
    await page.locator('.menu .submenu .menu-item', { hasText: 'Drawing' }).first().click();
    const tab = await popup;
    await active(tab, 'drawing').catch(() => {});
    ok('photo: "Open in…" in a private window', await tab.evaluate(g => !!window[g]?.state.active, GLOBAL.drawing), page.errors.join(' | '));
    await tab.close();
  }
  await page.close();
}
// Screen Recorder → Video hands over recordings
const page = await ctx.newPage();
await page.goto(`${base}/imprint/`);
const got = await page.evaluate(async () => {
  const H = await import('/shared/handoff.js');
  await H.sendHandoff('x1', { name: 'n', files: [new File(['hello'], 'a.webm', { type: 'video/webm' })] });
  const p = await H.takeHandoff('x1', 1000), f = p.files[0];
  return [p.name, f instanceof File, f.name, f.type, await f.text()].join();
});
ok('recordings go to Video Studio from a private window', got === 'n,true,a.webm,video/webm,hello', got);
await browser.close();
process.exit(failed ? 1 : 0);
