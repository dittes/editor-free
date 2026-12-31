// Unsaved work survives a window that goes away (shared/drafts.js), in every editor that uses it.
//   node shared/tests/drafts.mjs [http://localhost:8130]
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const { chromium } = pw;
const ORIGIN = (process.argv[2] || 'http://localhost:8130').replace(/\/$/, '');
let failed = 0;
const ok = (name, good, info = '') => { if (!good) failed++; console.log(`${good ? '✓' : '✗'} ${name}${good ? '' : `  ${JSON.stringify(info)}`}`); };

const APPS = {
  text: {
    make: () => { const s = window.textStudio, d = s.newDoc({ name: 'poem.md', language: 'markdown' }); d.change('Type', x => { x.text = 'Größe\nzwei'; x.eol = '\r\n'; }); },
    read: () => { const d = window.textStudio.state.active; return [d.name, d.text, d.eol, d.language, d.dirty]; },
    want: ['poem.md', 'Größe\nzwei', '\r\n', 'markdown', true],
  },
  hex: {
    make: () => { const d = window.hexStudio.openBlob(new Blob([new Uint8Array(200000).fill(7)]), 'rom.bin'); d.change('Edit', () => { d.overwrite(3, new Uint8Array([1, 2])); d.insert(150000, new Uint8Array([9])); }); d.bookmarks.push({ start: 3, end: 5, name: 'here' }); },
    read: async () => { const d = window.hexStudio.state.active; const b = new Uint8Array(await d.toBlob().arrayBuffer()); return [d.name, b.length, [...b.slice(2, 6)], b[150000], b[199999], d.bookmarks.length, d.dirty]; },
    want: ['rom.bin', 200001, [7, 1, 2, 7], 9, 7, 1, true],
  },
  website: {
    make: () => {
      const s = window.websiteStudio, blob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'], { type: 'image/svg+xml' });
      const d = s.newDoc({ css: 'p{color:red}', pages: [{ filename: 'index.html', bodyHtml: '<p>One</p>' }, { filename: 'b.html', bodyHtml: '<img src="assets/x.svg">' }], assets: [{ filename: 'x.svg', mime: 'image/svg+xml', blob }] }, 'Shop');
      d.change('Edit', () => { d.pages[0].title = 'Hallo'; });
    },
    read: async () => { const d = window.websiteStudio.state.active; return [d.name, d.pages.map(p => p.filename), d.pages[0].title, d.css, (await d.assets[0].blob.text()).slice(0, 4), d.dirty]; },
    want: ['Shop', ['index.html', 'b.html'], 'Hallo', 'p{color:red}', '<svg', true],
  },
};

const browser = await chromium.launch();
await Promise.all(Object.entries(APPS).map(async ([app, a]) => {
  const ctx = await browser.newContext({ locale: 'de-DE' });
  const errors = [];
  const openApp = async () => {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${ORIGIN}/${app}/`);
    await page.waitForFunction(() => document.querySelector('.start-grid'));
    return page;
  };
  try {
    let page = await openApp();
    ok(`${app}: nothing left over at first`, !(await page.locator('.start-drafts').count()));
    await page.evaluate(a.make);
    await page.waitForTimeout(3300);
    const second = await openApp();
    ok(`${app}: work in an open window is not offered elsewhere`, !(await second.locator('.start-drafts').count()));
    await second.close();
    await page.close();                          // no question asked: like a crash
    page = await openApp();
    ok(`${app}: offered after the window is gone, in German`, /Noch nicht gespeichert/.test(await page.locator('.start-drafts').innerText()));
    await page.locator('.start-drafts .primary').click();
    await page.waitForFunction(k => window[k].state.active, `${app}Studio`);
    const got = await page.evaluate(a.read);
    ok(`${app}: everything is back`, JSON.stringify(got) === JSON.stringify(a.want), got);
    await page.waitForTimeout(500);
    await page.close();
    page = await openApp();
    ok(`${app}: the restored work is safe again`, (await page.locator('.lost-row').count()) === 1, await page.locator('.lost-row').count());
    await page.locator('.start-drafts .btn:not(.primary)').click();
    await page.locator('.dialog .danger').click();
    await page.waitForFunction(() => !document.querySelector('.start-drafts'));
    if (app !== 'website') {
      await page.evaluate(a.make);
      await page.waitForTimeout(3000);
      await page.evaluate(app === 'hex' ? (() => window.hexStudio.state.active.undo()) : (() => { while (window.textStudio.state.active.canUndo) window.textStudio.undo(); }));
      await page.waitForTimeout(300);
      await page.close();
      page = await openApp();
      ok(`${app}: nothing is kept once the change is undone`, !(await page.locator('.start-drafts').count()));
    }
    ok(`${app}: no errors`, !errors.length, errors);
  } catch (err) { ok(`${app}: ran to the end`, false, `${err.message}`.slice(0, 400)); }
  await ctx.close();
}));
await browser.close();
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('All fine.');
