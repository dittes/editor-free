// One light/dark setting for the whole suite. Usage: node shared/tests/theme.mjs [baseUrl]
// Every app: takes over the shared choice before the first paint, writes it, follows other tabs, and has
// imprint and privacy in Help but not in the app menu. Also the main page, "same as system" and the old per-app setting.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = process.argv[2] || 'http://localhost:8765';
const root = new URL('../../', import.meta.url);
const apps = fs.readdirSync(root).filter(d => fs.existsSync(new URL(`${d}/sw.js`, root)));
const browser = await pw.chromium.launch();
let passed = 0; const failed = [];
const ok = (what, good) => { if (good) passed++; else { failed.push(what); console.log('✗', what); } };
const open = async (ctx, path) => {
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => m.type() === 'error' && page.errors.push(m.text()));
  await page.goto(base + path);
  if (/^\/[a-z-]{3,}\/$/.test(path)) await page.waitForFunction(() => document.querySelector('#themeBtn')?.innerHTML.trim() && document.querySelector('#suitePop'));
  return page;
};
const shown = page => page.evaluate(() => document.documentElement.dataset.theme);
const stored = page => page.evaluate(() => localStorage.getItem('editorfree.theme'));
const becomes = (page, v) => page.waitForFunction(x => (document.documentElement.dataset.theme || '') === x, v, { timeout: 4000 }).then(() => true, () => false);

async function app(id) {
  const ctx = await browser.newContext({ colorScheme: 'light', locale: 'en-GB' });
  const home = await open(ctx, '/');
  await home.click('#themeBtn');
  const page = await ctx.newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.route('**/js/app.js', r => setTimeout(() => r.continue(), 300));
  await page.goto(`${base}/${id}/`, { waitUntil: 'commit' });
  await page.waitForSelector('body', { state: 'attached' });
  ok(`${id}: dark before the app starts`, await shown(page) === 'dark');
  await page.waitForFunction(() => document.querySelector('#themeBtn')?.innerHTML.trim() && document.querySelector('#suitePop'));
  ok(`${id}: dark from the main page`, await shown(page) === 'dark');
  await page.click('#themeBtn');
  ok(`${id}: button switches and stores`, await shown(page) === 'light' && await stored(page) === 'light');
  ok(`${id}: main page follows`, await becomes(home, 'light'));
  await home.click('#themeBtn');
  ok(`${id}: follows the main page`, await becomes(page, 'dark'));
  ok(`${id}: no imprint in the app menu`, await page.locator('#suitePop a[href*="imprint"], #suitePop a[href*="privacy"]').count() === 0);
  const js = fs.readFileSync(new URL(`${id}/js/app.js`, root), 'utf8');
  ok(`${id}: imprint and privacy in Help`, /label: 'Imprint'/.test(js) && /label: 'Privacy'/.test(js));
  ok(`${id}: no errors ${page.errors.join(' | ')}`, !page.errors.length);
  await ctx.close();
}
for (let i = 0; i < apps.length; i += 4) await Promise.all(apps.slice(i, i + 4).map(app));

{ // old per-app setting is taken over once and then shared
  const ctx = await browser.newContext({ colorScheme: 'light' });
  const home = await open(ctx, '/');
  await home.evaluate(() => { localStorage.setItem('photostudio.theme', '"dark"'); localStorage.setItem('textstudio.theme', '"light"'); });
  const photo = await open(ctx, '/photo/');
  ok('old setting taken over', await shown(photo) === 'dark' && await stored(photo) === 'dark');
  const text = await open(ctx, '/text/');
  ok('shared setting beats another old one', await shown(text) === 'dark');
  await ctx.close();
}
for (const id of apps) { // every app finds its own old setting under the name it used
  const key = /`([a-z0-9]+)\.\$\{key\}`/.exec(fs.readFileSync(new URL(`${id}/js/store.js`, root), 'utf8'))[1];
  const ctx = await browser.newContext({ colorScheme: 'light' });
  await ctx.addInitScript(k => { if (!localStorage.getItem('editorfree.theme')) localStorage.setItem(k, '"dark"'); }, `${key}.theme`);
  ok(`${id}: old setting ${key}.theme`, await shown(await open(ctx, `/${id}/`)) === 'dark');
  await ctx.close();
}
{ // same as system, everywhere
  const ctx = await browser.newContext({ colorScheme: 'light', locale: 'en-GB' });
  const home = await open(ctx, '/'); await home.click('#themeBtn');
  const photo = await open(ctx, '/photo/');
  await photo.click('.menubar >> text=View'); await photo.hover('.menu-item:has-text("Theme"), .menu-item:has-text("Appearance")'); await photo.click('.menu-item:has-text("Same as system")');
  ok('system: app light', await shown(photo) === 'light' && await stored(photo) === 'system');
  ok('system: main page has no fixed theme', await becomes(home, ''));
  const hex = await open(ctx, '/hex/');
  await photo.emulateMedia({ colorScheme: 'dark' }); await hex.emulateMedia({ colorScheme: 'dark' });
  ok('system: open apps follow the system', await becomes(photo, 'dark') && await becomes(hex, 'dark'));
  await ctx.close();
}
{ // no setting at all: system
  const ctx = await browser.newContext({ colorScheme: 'dark' });
  const page = await open(ctx, '/pdf/');
  ok('nothing chosen: system, nothing stored', await shown(page) === 'dark' && await stored(page) === null);
  await ctx.close();
}
await browser.close();
console.log(`${passed} passed, ${failed.length} failed (${apps.length} apps)`);
process.exit(failed.length ? 1 : 0);
