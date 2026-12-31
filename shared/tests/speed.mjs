// Checks the published form of the site, made by _src/speed.mjs, as a phone sees it.
// Usage: node shared/tests/speed.mjs <empty folder>   (needs esbuild, see tests.yml)
//   - every editor starts without errors and shows its start screen, in English and in German
//   - no script is fetched level by level: all the start needs are named in the page
//   - nothing jumps while the editor starts
//   - a second visit is answered by the service worker, also offline
//   - a new release arrives with the visit after next, as a whole
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.resolve(process.argv[2] || '/tmp/speed'), SITE = `${OUT}/site`;
let failed = 0;
const ok = (what, good, more = '') => { if (!good) failed++; console.log(`${good ? '✓' : '✗'} ${what}${good || !more ? '' : `: ${more}`}`); };

// The copy that pages.yml makes
fs.rmSync(SITE, { recursive: true, force: true });
fs.cpSync(ROOT, SITE, { recursive: true, filter: f => { const b = path.basename(f); return f === ROOT || !(/^\./.test(b) || ['_src', '_site', 'tests', 'README.md', 'node_modules'].includes(b) || /\.(command|zip)$/.test(b)); } });
const modules = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
const ESBUILD = process.env.ESBUILD || `${modules}/esbuild/lib/main.js`;
console.log(execFileSync(process.execPath, [`${ROOT}/_src/speed.mjs`, SITE], { env: { ...process.env, ESBUILD }, encoding: 'utf8' }).trim());

const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', wasm: 'application/wasm', woff2: 'font/woff2', ttf: 'font/ttf' };
let offline = false;
const server = http.createServer((req, res) => {
  if (offline) { req.socket.destroy(); return; }
  let f = path.join(SITE, decodeURIComponent(req.url.split('?')[0]));
  if (f.endsWith('/')) f += 'index.html';
  if (!f.startsWith(SITE) || !fs.existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f).slice(1)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}`;

const apps = fs.readdirSync(SITE).filter(d => fs.existsSync(`${SITE}/${d}/sw.js`)), phone = { viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true };
const started = page => page.waitForFunction(() => { const s = document.querySelector('#start'); return s?.querySelector('button') && s.getBoundingClientRect().height > 50; }, null, { timeout: 20000 });
const browser = await pw.chromium.launch();
async function app(id) {
  for (const locale of ['en-GB', 'de-DE']) {
    const ctx = await browser.newContext({ ...phone, locale }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' || /preload/.test(m.text())) errors.push(m.text()); });
    await page.addInitScript(() => { window.jump = 0; new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.jump += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    await page.goto(`${base}/${id}/`);
    await started(page).catch(() => errors.push('no start screen'));
    await page.waitForTimeout(300);
    ok(`${id} ${locale.slice(0, 2)}: starts`, !errors.length, errors.join(' | '));
    // Which other scripts an editor loads later is its own business; these are part of every start
    const late = await page.evaluate(() => {
      const named = new Set([...document.querySelectorAll('link[rel=modulepreload], script[src]')].map(l => l.href || l.src));
      return performance.getEntriesByType('resource').map(r => r.name).filter(u => /\/(i18n-\w\w|i18n|icons|store|ui|doc|viewer|theme|entry|export)\.js$/.test(u) && !named.has(u));
    });
    ok(`${id} ${locale.slice(0, 2)}: scripts named up front`, !late.length, late.join(', '));
    const jump = await page.evaluate(() => window.jump);
    ok(`${id} ${locale.slice(0, 2)}: nothing jumps`, jump < 0.05, jump.toFixed(2));
    await ctx.close();
  }
}
const queue = [...apps];
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await app(queue.shift()); }));
await browser.close();

// Second visit, new release and offline, with the smallest editor. The editors leave the service worker out under test control.
const ctx = await pw.chromium.launchPersistentContext(`${OUT}/profile`, { ...phone, args: ['--disable-blink-features=AutomationControlled'] }), page = ctx.pages()[0];
const visit = async (query = '') => { await page.goto(`${base}/text/${query}`); await started(page); return page.evaluate(async () => ({ title: document.querySelector('.start-hero h1').textContent, held: (await caches.keys()).filter(k => k.startsWith('textstudio-')) })); };
const settled = async name => {
  for (let i = 0; i < 100; i++) {
    if (await page.evaluate(async n => { const k = (await caches.keys()).filter(x => x.startsWith('textstudio-')), r = await navigator.serviceWorker.getRegistration(); return k.length === 1 && (!n || k[0] === n) && r?.active?.state === 'activated' && !r.installing; }, name)) return;
    await new Promise(r => setTimeout(r, 200));
  }
};
await visit(); await settled();
const asked = []; server.on('request', r => asked.push(r.url));
const second = await visit();
ok('second visit: only sw.js is asked for', !asked.some(u => !/sw\.js|manifest|icon/.test(u)), asked.join(', '));
for (const f of ['js/app.js', 'sw.js']) fs.writeFileSync(`${SITE}/text/${f}`, fs.readFileSync(`${SITE}/text/${f}`, 'utf8').replaceAll('Text Studio', 'Next Release').replace(second.held[0], 'textstudio-next'));
ok('new release: the visit that finds it is still whole', (await visit()).title === 'Text Studio');
await settled('textstudio-next');
ok('new release: the visit after shows it', (await visit()).title === 'Next Release');
offline = true; server.closeAllConnections();
ok('offline: opens', (await visit('?from=test')).title === 'Next Release');
await ctx.close(); server.close();
fs.rmSync(SITE, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll fine');
process.exit(failed ? 1 : 0);
