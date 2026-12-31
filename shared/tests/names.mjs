// Names for screen readers: opens every editor, clicks through its side tabs and its toolbar and fails for every
// button, field, tab and menu entry without a name, with only a symbol as its name, or with an English name in German.
// The browser's own accessibility tree decides, which is what a screen reader gets.
// Usage: node shared/tests/names.mjs [baseUrl] [editor,editor…]
import { createRequire } from 'node:module';
import { GLOBAL, starter } from './start.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = (process.argv[2] || 'http://localhost:8765').replace(/\/+$/, '');
const LANG = process.env.NAMES_LANG || 'de', PHONE = !!process.env.PHONE;   // PHONE=1: the layout of a small screen
const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const { context, start } = await starter(browser, base, LANG);

const ROLES = new Set(['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'combobox', 'listbox', 'textbox', 'searchbox', 'spinbutton', 'slider', 'ColorWell', 'Date', 'DateTime', 'InputTime', 'treeitem', 'PopUpButton', 'DisclosureTriangle', 'ToggleButton']);

/** Everything a person can operate that has no usable name, as "problem: role, where it is". */
async function check(page, cdp, found, where) {
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  for (const n of nodes) {
    if (n.ignored || !ROLES.has(n.role?.value)) continue;
    const name = (n.name?.value || '').trim();
    if (/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)) continue;   // screen readers know the names of emoji
    if (name && n.role.value === 'option') continue;   // ornaments to choose from, such as * * *
    const at = await describe(cdp, n.backendDOMNodeId);
    if (!at) continue;
    const key = `${name ? `only “${name}”` : 'no name'}: ${n.role.value} ${at}`;
    if (!found.has(key)) found.set(key, where);
  }
}
async function describe(cdp, id) {
  try {
    const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: id });
    const { result } = await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, returnByValue: true, functionDeclaration: `function () {
      const own = n => n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + [...n.classList].filter(c => !/^(on|active|sel|open|hover)$/.test(c)).slice(0, 3).map(c => '.' + c).join('');
      const out = []; for (let n = this; n?.tagName && out.length < 3; n = n.parentElement) { out.unshift(own(n)); if (n.id) break; }
      return out.join(' > ') + (this.dataset?.tip ? ' [tip ' + this.dataset.tip + ']' : '') + (this.type ? ' [' + this.type + ']' : '');
    }` });
    return result.value;
  } catch { return null; }   // gone in the meantime
}
/** Tooltips and names without a translation (shared/i18n.js keeps every text it could not translate). */
const untranslated = page => page.evaluate(() => {
  const names = new Set([...document.querySelectorAll('[data-tip], [aria-label]')].flatMap(n => [n.dataset.tip, n.getAttribute('aria-label')]));
  return window.__missingStrings().filter(s => names.has(s));
});

const visible = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].map((n, i) => (n.offsetParent && !n.disabled && !n.matches('#suiteLang') ? i : -1)).filter(i => i >= 0), sel);

async function run(app) {
  const ctx = await context(PHONE ? { viewport: { width: 390, height: 800 } } : {}), found = new Map(), miss = new Set(), page0 = await ctx.newPage();
  let clicks = 0;
  try {
    await page0.goto(`${base}/${app}/`);
    await page0.waitForFunction(g => window[g] && document.querySelector('#efExport'), GLOBAL[app]);
    await check(page0, await ctx.newCDPSession(page0), found, 'start page');
    await page0.close();
    const page = await start(ctx, app), cdp = await ctx.newCDPSession(page);
    page.on('dialog', d => d.dismiss().catch(() => {}));
    page.on('filechooser', () => {});
    ctx.on('page', p => p.close().catch(() => {}));
    await page.evaluate(() => { document.exitFullscreen?.().catch(() => {}); Element.prototype.requestFullscreen = async () => {}; window.print = () => {}; for (const k of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) window[k] = () => Promise.reject(new DOMException('no', 'AbortError')); });
    await check(page, cdp, found, 'document open');
    const click = async (sel, i, where) => {
      const label = await page.evaluate(([s, k]) => { const n = document.querySelectorAll(s)[k]; if (!n || !n.offsetParent || n.disabled) return null; return n.dataset.tip || n.textContent.trim() || '?'; }, [sel, i]);
      if (label === null) return;
      await page.locator(sel).nth(i).click({ timeout: 1000 }).catch(() => {});
      await page.waitForTimeout(250);
      clicks++;
      await check(page, cdp, found, `${where} “${label}”`);
      for (const s of await untranslated(page)) miss.add(s);
      for (let k = 0; k < 4 && await page.evaluate(() => !!document.querySelector('.menu, .backdrop:not(.progress-backdrop), .suite-pop:not([hidden])')); k++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
    };
    for (const [sel, where] of [['#rail button', 'side tab'], ['.menubar > *', 'menu'], ['#toolbar button', 'toolbar'], ['.titlebar-right button', 'title bar'], ['#statusbar button', 'status bar'], ['#inspector [role=tab], #inspector .insp-tab', 'properties']])
      for (const i of await visible(page, sel)) await click(sel, i, where);
    for (const s of await untranslated(page)) miss.add(s);
  } catch (err) { found.set(`stopped: ${err.message.split('\n')[0]}`, 'run'); }
  await ctx.close().catch(() => {});
  return { found, miss, clicks };
}

const apps = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : Object.keys(GLOBAL);
let bad = 0;
const queue = [...apps];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const app = queue.shift(), { found, miss, clicks } = await run(app);
    bad += found.size + miss.size;
    console.log(`${found.size + miss.size ? '✗' : '✓'} ${app}: ${clicks} buttons clicked${[...found].map(([k, w]) => `\n    ${k}  (${w})`).join('')}${miss.size ? `\n    not translated: ${[...miss].join(' | ')}` : ''}`);
  }
}));
await browser.close();
console.log(bad ? `${bad} problems` : 'Every button, field and menu entry has a name');
process.exit(bad ? 1 : 0);
