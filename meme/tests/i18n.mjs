// Opens the menus, panels, dialogs and all templates in each language and checks that nothing is
// left untranslated and no button text is cut off.
// Usage: node meme/tests/i18n.mjs [languages]     (server as for run.mjs)
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const url = process.env.URL || 'http://localhost:8171/meme/', OUT = process.env.OUT || '/tmp/meme-tests';
const langs = (process.argv[2] || 'de,fr,es,cs,pl').split(',');
const browser = await chromium.launch();
let fail = 0;
const check = async lang => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errors = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  await page.goto(url); await page.waitForSelector('.start-card');
  await page.screenshot({ path: `${OUT}/${lang}-start.png` });
  await page.evaluate(async () => {
    const m = window.memeStudio, A = m.actions, wait = ms => new Promise(r => setTimeout(r, ms));
    const esc = async () => { await wait(120); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelector('.backdrop.show .dlg-close, .backdrop.show .dialog-close, .backdrop.show .dlg-x')?.click(); await wait(250); };
    window.__esc = esc;
    const { TEMPLATES, LAYOUTS } = await import('./js/templates.js');
    for (const x of TEMPLATES) await m.newFrom(x.id);
    await m.newFrom('beforeafter');
    A.addText('comic'); await wait(60); A.addSticker('fire'); A.addEmoji('🔥'); for (const c of ['pixelate', 'blur', 'bar']) { A.addCensor(c); await wait(20); }
    m.setTool('pen'); await wait(20); m.setTool('select');
    A.duplicate(); A.order(1); A.remove(); A.setLayout(LAYOUTS[0][2]); m.undo(); m.redo();
    const d = m.state.active; d.select(d.objects.slice(0, 2).map(o => o.id)); await wait(20); d.select([], d.panels[0].id); await wait(20); d.select([]);
    document.querySelector('[data-motion=shake]').click(); await wait(20);
    document.querySelector('#inspector details').open = true;
    d.select(d.objects[0].id);
    for (const s of ['stickers', 'layout', 'layers', 'templates']) { m.sidebar.show(s); await wait(20); }
  });
  for (let i = 0; i < 6; i++) {
    await page.locator('.menubar-item').nth(i).click(); await page.waitForTimeout(80);
    for (const item of await page.locator('.menu .has-sub, .menu [aria-haspopup]').all()) { await item.hover().catch(() => {}); await page.waitForTimeout(250); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
  }
  for (const [name, fn] of [['export', 'm.tools.exportTool()'], ['bulk', 'm.tools.bulkTool()'], ['template', 'm.actions.saveTemplate()'], ['close', 'm.closeDoc(m.state.active)']]) {
    await page.evaluate(`{ const m = window.memeStudio; void ${fn}; }`); await page.waitForSelector('.backdrop.show .dialog'); await page.waitForTimeout(300);
    if (name === 'export') await page.screenshot({ path: `${OUT}/${lang}-export.png` });
    await page.keyboard.press('Escape'); await page.waitForTimeout(350);
  }
  for (const n of [0, 1]) { await page.locator('.menubar-item').nth(5).click(); await page.locator('.menu .menu-item, .menu [role=menuitem]').nth(n).click(); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(350); }
  // caption, style and property panel
  await page.evaluate(() => { const d = window.memeStudio.state.active; d.select(d.objects.find(o => o.type === 'text').id); });
  await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/${lang}-doc.png` });
  const cut = await page.evaluate(() => [...document.querySelectorAll('button, .chip, .prop-label, .side-head span')].filter(n => n.offsetParent && n.scrollWidth > n.clientWidth + 1 && !n.closest('.tab, .mm-tpl, .recent, .mm-em-grid')).map(n => n.textContent.trim()).filter(Boolean));
  const missing = await page.evaluate(() => window.__missingStrings());
  if (missing.length || errors.length || cut.length) fail++;
  console.log(lang, 'missing', JSON.stringify(missing), 'cut off', JSON.stringify(cut), 'errors', JSON.stringify(errors));
};
await Promise.all(langs.map(check));
await browser.close();
process.exit(fail ? 1 : 0);
