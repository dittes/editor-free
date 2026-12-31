// "Open in…": makes something in every editor, sends it through the menu to every editor listed there
// and checks that it arrives. Usage: node shared/tests/open-in.mjs [baseUrl] [editor,editor…] [screenshot folder]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLOBAL, starter } from './start.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = (process.argv[2] || 'http://localhost:8765').replace(/\/+$/, ''), shots = process.argv[4];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let passed = 0; const failed = [];
const ok = (what, good, info = '') => { if (good) passed++; else failed.push(what); console.log(good ? '✓' : '✗', what, good ? info : `← ${info}`); };

const { START, context, active, agree, start } = await starter(browser, base);
const rows = page => page.evaluate(() => [...document.querySelectorAll('.menu .submenu .menu-item')].map(n => ({ name: n.querySelector('.mi-label').textContent, hint: n.querySelector('.mi-key').textContent, icon: n.querySelector('img')?.src || '' })));
async function openMenu(page) {
  await page.keyboard.press('Escape');
  await page.click('#efExport');
  await page.locator('.menu > .menu-item', { hasText: 'Open in…' }).hover();
  await page.waitForSelector('.menu .submenu .menu-item', { timeout: 5000 });
  return rows(page);
}
const toasts = page => page.evaluate(() => [...document.querySelectorAll('.toast.error, .toast.warn')].map(n => n.textContent));

async function run(app) {
  const ctx = await context();
  try {
    const page = await start(ctx, app), list = await openMenu(page);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${app}.png`) }); }
    ok(`${app}: menu`, list.length > 0, list.map(r => `${r.name}${r.hint ? ` ${r.hint}` : ''}`).join(', '));
    for (const [i, row] of list.entries()) {
      const to = new URL(row.icon).pathname.split('/').at(-3), what = `${app} → ${to}${row.hint ? ` (${row.hint})` : ''}`;
      try {
        if (i) await openMenu(page);
        const popup = ctx.waitForEvent('page', { timeout: 90000 });
        await page.locator('.menu .submenu .menu-item').nth(i).click();
        // When making the file took too long for the browser, one more click is needed
        const again = page.locator('.btn.primary', { hasText: /^Open / });
        const asked = again.waitFor({ timeout: 90000 }).then(() => again.click(), () => {});
        const tab = await popup;
        void asked;
        await tab.waitForFunction(g => window[g], GLOBAL[to]);
        for (let k = 0; k < 60 && !await tab.evaluate(g => !!window[g].state.active, GLOBAL[to]); k++) { await agree(tab); await tab.waitForTimeout(250); }
        await active(tab, to);
        await tab.waitForTimeout(400);
        const info = await tab.evaluate(g => window[g].state.active.name, GLOBAL[to]), bad = [...await toasts(tab), ...await toasts(page), ...tab.errors, ...page.errors];
        ok(what, !bad.length && !/[?&](task|files)=/.test(tab.url()), bad.join(' | ') || info);
        if (shots) await tab.screenshot({ path: path.join(shots, `${app}-${to}.png`) });
        page.errors.length = 0;
        await tab.close();
      } catch (err) {
        ok(what, false, `${err.message.split('\n')[0]} ${(await toasts(page)).join(' | ')} ${page.errors.join(' | ')}`);
        for (const p of ctx.pages()) if (p !== page) await p.close();
        page.errors.length = 0;
      }
    }
  } catch (err) { ok(app, false, err.message.split('\n')[0]); }
  await ctx.close();
}

/** Work without an open document, a blocked tab, blocked storage and every language. */
async function special() {
  const ctx = await context(), page = await ctx.newPage();
  await page.goto(`${base}/photo/`);
  await page.waitForFunction(() => window.photoStudio && document.querySelector('#efExport'));
  await page.click('#efExport');
  ok('nothing open: menu entry is grey', await page.locator('.menu > .menu-item.disabled', { hasText: 'Open in…' }).count() === 1);
  await page.close();
  const work = await start(ctx, 'photo');
  await work.evaluate(() => { const real = window.open; window.open = () => { window.open = real; return null; }; });
  await openMenu(work);
  await work.locator('.menu .submenu .menu-item', { hasText: 'Meme Studio' }).click();
  const popup = ctx.waitForEvent('page');
  await work.locator('.btn.primary', { hasText: 'Open Meme Studio' }).click();
  const tab = await popup;
  await tab.waitForFunction(() => window.memeStudio);
  await active(tab, 'meme');
  ok('blocked tab: one more click opens it', true);
  await tab.close();
  await work.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new Error('off'); }; });
  await openMenu(work);
  await work.locator('.menu .submenu .menu-item', { hasText: 'Meme Studio' }).click();
  await work.waitForSelector('.toast.error');
  ok('no storage: says what to do instead', /Export it/.test(await work.textContent('.toast.error')));
  // On a phone the menu drills down instead of opening beside
  await work.setViewportSize({ width: 390, height: 800 });
  await work.waitForFunction(() => document.body.classList.contains('mobile'));
  await work.keyboard.press('Escape');
  await work.click('#efExport');
  await work.locator('.menu > .menu-item', { hasText: 'Open in…' }).click();
  await work.waitForSelector('.menu > .menu-back');
  ok('phone: menu fits', await work.evaluate(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && document.querySelectorAll('.menu > .menu-item img').length > 3; }));
  if (shots) await work.screenshot({ path: path.join(shots, 'phone.png') });
  await ctx.close();
  const src = fs.readFileSync(path.join(ROOT, 'shared/open-in.js'), 'utf8'), TEXT = new Function(`return ${/const TEXT = (\{[^]*?\n\});/.exec(src)[1]}`)();
  const keys = o => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v).map(x => `${k}.${x}`) : k));
  for (const l of ['de', 'fr', 'es', 'cs', 'pl']) ok(`${l}: texts complete`, TEXT[l] && keys(TEXT[l]).join() === keys(TEXT.en).join());
}

const apps = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : Object.keys(GLOBAL);
const missing = Object.keys(GLOBAL).filter(a => !START[a]);
ok('every editor is tested', !missing.length, missing.join(', '));
const queue = [...apps, ...(apps.length > 5 || apps.includes('photo') ? [special] : [])];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) { const x = queue.shift(); await (typeof x === 'string' ? run(x) : x().catch(err => ok('special cases', false, err.message.split('\n')[0]))); } }));
await browser.close();
console.log(`\n${passed} passed, ${failed.length} failed${failed.length ? `:\n  ${failed.join('\n  ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
