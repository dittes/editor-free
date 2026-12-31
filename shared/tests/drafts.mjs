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
    if (app === 'text') {
      await page.evaluate(() => { const s = window.textStudio, d = s.newDoc({ name: 'emptied.txt', text: 'gone' }); d.untitled = false; d.change('Delete', x => { x.text = ''; }); });
      await page.waitForTimeout(3300);
      await page.close();
      page = await openApp();
      ok('text: a file that was emptied is offered too', /emptied\.txt/.test(await page.locator('.start-drafts').innerText({ timeout: 4000 }).catch(() => '')));
      await page.locator('.start-drafts .primary').click();
      await page.waitForFunction(() => window.textStudio.state.active);
      const d = await page.evaluate(() => { const x = window.textStudio.state.active; return [x.name, x.text, x.dirty]; });
      ok('text: and comes back empty', JSON.stringify(d) === '["emptied.txt","",true]', d);
    }
    ok(`${app}: no errors`, !errors.length, errors);
  } catch (err) { ok(`${app}: ran to the end`, false, `${err.message}`.slice(0, 400)); }
  await ctx.close();
}));

// The module on its own, with a made-up document: work that is too large for a while, and storage that is full.
{
  const ctx = await browser.newContext(), page = await ctx.newPage();
  await page.goto(`${ORIGIN}/text/`);
  await page.waitForFunction(() => document.querySelector('.start-grid'));
  const got = await page.evaluate(async () => {
    const { keepDrafts } = await import('/shared/drafts.js');
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const rows = store => new Promise((res, rej) => { const o = indexedDB.open('textstudio-drafts'); o.onerror = () => rej(o.error); o.onsuccess = () => { const q = o.result.transaction(store).objectStore(store).getAll(); q.onsuccess = () => { o.result.close(); res(q.result.length); }; }; });
    const out = {}, blob = new Blob(['original']), docs = [];
    const make = id => { const d = Object.assign(new EventTarget(), { id, name: id, dirty: true }); docs.push(d); return d; };
    let large = false;
    const drafts = keepDrafts({ docs: () => docs, toDraft: () => (large ? null : { data: 1, blobs: { original: blob } }), open: () => make('restored') });
    const doc = make('a'), save = async () => { drafts.soon(doc); drafts.flush(); await wait(300); };
    await save(); large = true; await save();
    out.tooLarge = [await rows('drafts'), await rows('blobs')];
    large = false; await save();
    out.fitsAgain = [await rows('drafts'), await rows('blobs')];
    // the same draft, as if its window were gone, restored while nothing more can be stored
    const id = await new Promise(r => { const o = indexedDB.open('textstudio-drafts'); o.onsuccess = () => { const q = o.result.transaction('drafts').objectStore('drafts').getAll(); q.onsuccess = () => { o.result.close(); r(q.result[0].id); }; }; });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    const back = await drafts.restore({ id, name: 'a' });
    out.full = [!!back, await rows('drafts'), await rows('blobs')];
    IDBObjectStore.prototype.put = put;
    drafts.soon(back); drafts.flush(); await wait(300);
    out.roomAgain = [await rows('drafts'), await rows('blobs')];
    IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
    const again = await drafts.restore({ id: (await new Promise(r => { const o = indexedDB.open('textstudio-drafts'); o.onsuccess = () => { const q = o.result.transaction('drafts').objectStore('drafts').getAll(); q.onsuccess = () => { o.result.close(); r(q.result[0].id); }; }; })), name: 'a' });
    IDBObjectStore.prototype.put = put;
    again.dirty = false; drafts.soon(again); await wait(300);
    out.saved = [await rows('drafts'), await rows('blobs')];
    return out;
  });
  const want = { tooLarge: [0, 0], fitsAgain: [1, 1], full: [true, 1, 1], roomAgain: [1, 1], saved: [0, 0] };
  for (const [k, name] of Object.entries({ tooLarge: 'work that is too large is not kept', fitsAgain: 'its original is stored again once it fits', full: 'a draft stays when its replacement cannot be stored', roomAgain: 'and is replaced once there is room', saved: 'and goes away when the restored work is saved' }))
    ok(`module: ${name}`, JSON.stringify(got[k]) === JSON.stringify(want[k]), got[k]);
  await ctx.close();
}
await browser.close();
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('All fine.');
