// The app opens and packs without a network once the service worker is installed, and never calls another site.
//   node archive/tests/offline.mjs [url]
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = process.argv[2] || 'http://localhost:8140/archive/', browser = await chromium.launch(), ctx = await browser.newContext(), page = await ctx.newPage(), other = [], errors = [];
page.on('request', r => { if (!/^(blob|data):/.test(r.url()) && new URL(r.url()).origin !== new URL(url).origin) other.push(r.url()); });
page.on('pageerror', e => errors.push(e.message));
await page.goto(url); await page.waitForSelector('.start-card');
await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready; });
await page.waitForFunction(() => navigator.serviceWorker.controller);
await ctx.setOffline(true); await page.reload(); await page.waitForSelector('.start-card');
const size = await page.evaluate(async () => { const a = archiveStudio; await a.addItems([{ path: 'a.txt', file: new File(['x'.repeat(5000)], 'a.txt') }]); const r = await a.ops.pack(a.state.active.entries, { level: 9 }); await a.openFile(new File([r.blob], 'b.zip')); return [r.blob.size, a.state.active.root.count]; });
const rar = await page.evaluate(async b => { const d = await archiveStudio.openFile(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], 'a.rar')); return d && (await d.entries.find(e => e.path === 'readme.txt').content.data()).size; }, readFileSync(new URL('files/rar5.rar', import.meta.url)).toString('base64'));
const ok = rar === 9000 && size[0] < 400 && size[1] === 1 && !other.length && !errors.length;
console.log(ok ? 'ok   works offline, no other site called' : `FAIL ${rar} ${size} ${other} ${errors}`);
await browser.close(); process.exit(ok ? 0 : 1);
