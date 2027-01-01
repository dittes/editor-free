// Opens every panel, menu, dialog and sample in each language; window.__missingStrings() has to stay empty, nothing may be
// wider than its place and the console has to be clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { strings } from './strings.mjs';
const { chromium } = process.env.PLAYWRIGHT ? await import(process.env.PLAYWRIGHT) : createRequire('/opt/node22/lib/node_modules/')('playwright');
const url = process.argv[2] || 'http://localhost:8123/subtitle/', langs = (process.argv[3] || 'de,fr,es,cs,pl').split(','), shots = process.argv[4];
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch(), all = [...strings()];
const FONTS = /^(Inter|Poppins|Anton|Bebas Neue|Comic Neue|Bangers|Permanent Marker|Libre Caslon|Righteous|Special Elite|Space Mono|Press Start 2P)$/;
let fail = 0;
await Promise.all(langs.map(async lang => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: lang });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [], cut = new Set();
  page.on('filechooser', () => {}); page.setDefaultTimeout(8000);
  page.on('console', m => { if (/error|warning/.test(m.type()) && !/goatcounter|ERR_|GPU stall/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  const wait = ms => page.waitForTimeout(ms);
  const shot = async n => {
    for (const s of await page.evaluate(() => [...document.querySelectorAll('button, .menubar-item, .field label, h1, h2, h3, th')].filter(b => b.offsetWidth && !b.closest('.cue, .tabs, .tabbar, .recent-list') && b.scrollWidth > b.clientWidth + 2 && b.textContent.trim()).map(b => b.textContent.trim().slice(0, 60)))) cut.add(`${n}: ${s}`);
    if (shots) await page.screenshot({ path: `${shots}/${lang}-${n}.png` });
  };
  const shut = async () => { for (let i = 0; i < 4 && await page.locator('.dialog').count(); i++) { await page.keyboard.press('Escape'); await wait(150); } };
  await page.goto(url); await page.waitForSelector('.start-card'); await shot('start');
  await page.evaluate(() => subtitleStudio.actions.openSample('broken').then(() => 1)); await wait(250); await shot('problems');
  const tabs = page.locator('#sidebar [role=tab], #sidebar .rail button, .side-rail button'), n = await tabs.count();
  for (let i = 0; i < n; i++) { await tabs.nth(i).click(); await wait(120); await shot(`side-${i}`); }
  for (const v of ['translate', 'look', 'edit']) { await page.evaluate(x => subtitleStudio.setView(x), v); await wait(150); await shot(`view-${v}`); }
  for (const tool of ['shiftTool', 'syncTool', 'rateTool', 'cleanTool', 'textTool', 'cutTool', 'speechTool', 'translateTool', 'exportTool', 'burnTool']) { await page.evaluate(x => { void subtitleStudio.tools[x](); }, tool); await wait(200); await shot(tool); await shut(); }
  await page.evaluate(() => subtitleStudio.startTap()); await wait(150); await shot('tap'); await page.evaluate(() => subtitleStudio.stopTap());
  const tops = page.locator('#menubar .menubar-item');
  for (let i = 0; i < await tops.count(); i++) { await tops.nth(i).click(); await wait(80); await shot(`menu-${i}`); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
  // What only shows up now and then comes from the sources
  const missing = await page.evaluate(async list => { const { t } = await import(new URL('./js/i18n.js', location.href)); list.forEach(s => t(s)); return window.__missingStrings(); }, all).then(l => l.filter(x => !FONTS.test(x)));
  if (missing.length || errors.length || cut.size) fail++;
  console.log(`${lang}: ${missing.length} missing, ${cut.size} cut off, ${errors.length} errors${[...missing.map(s => `missing ${JSON.stringify(s)}`), ...[...cut].map(s => `cut off ${s}`), ...new Set(errors)].map(s => `\n  ${s}`).join('')}`);
  await ctx.close();
}));
await browser.close();
process.exit(fail ? 1 : 0);
