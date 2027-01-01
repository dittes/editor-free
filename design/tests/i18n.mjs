// Opens the menus, panels, dialogs and all templates in each language and checks that nothing is
// left untranslated and no button text is cut off.
// Usage: node design/tests/i18n.mjs [languages]     (server as for run.mjs)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');
const url = process.env.URL || 'http://localhost:8190/design/', OUT = process.env.OUT || '/tmp/design-tests';
const langs = (process.argv[2] || 'de,fr,es,cs,pl').split(',');
// File types, sizes put together from translated parts, and the names of months, which come from the browser
const SAME = /^(PNG|JPG|WebP|SVG|PDF)$|: \d+ × \d+ px$/;
const browser = await chromium.launch();
let fail = 0;
const check = async lang => {
  const months = new Set(Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(2027, i, 1))).flatMap(m => [m]).concat(lang === 'cs' || lang === 'pl' ? Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(lang, { month: 'long', year: undefined }).format(new Date(2027, i, 1))) : []).map(m => m.toLowerCase()));
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), errors = [];
  page.on('filechooser', () => {});
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  await page.goto(url); await page.waitForSelector('.start-card');
  await page.screenshot({ path: `${OUT}/${lang}-start.png` });
  const cutoff = () => page.evaluate(() => [...document.querySelectorAll('button, .chip, .prop-label, .side-head span')].filter(n => n.offsetParent && n.scrollWidth > n.clientWidth + 1 && !n.closest('.tab, .recent, .ds-tpls, .ds-fonts, .ds-texts')).map(n => n.textContent.trim()).filter(Boolean));
  const cut = new Set(await cutoff());
  // every template, every drawing name, every kind of object in the panel
  await page.evaluate(async () => {
    const m = window.designStudio, A = m.actions, wait = ms => new Promise(r => setTimeout(r, ms));
    const { buildTemplate } = await import('./js/templates.js'), { t } = await import('./js/i18n.js');
    for (const x of m.TEMPLATES) await buildTemplate(x.id);
    m.newEmpty({ w: 800, h: 600, unit: 'px' });
    for (const s of ['templates', 'elements', 'text', 'pictures', 'design', 'layers']) { m.sidebar.show(s); await wait(150); }
    await A.addText({ text: 'Abc' }); A.addShape('star'); A.addLine(); A.addQr(); A.addCalendar(); A.useScene('sc-beach'.replace('sc-', '')); await wait(200);
    const d = m.state.active;
    m.sidebar.show('layers');
    for (const o of d.objects) { d.select(o.id); await wait(60); }
    const two = d.objects.slice(0, 3).map(o => o.id); d.select(two); await wait(60);
    A.align('l'); A.align('dh'); A.group(); A.ungroup(); A.order('front'); A.flip('fx'); A.duplicate(); A.lock(true); A.lock(false); A.remove(); A.shuffle();
    await wait(60); d.select([]);
    void t;
  });
  const menus = await page.locator('.menubar-item').count();
  for (let i = 0; i < menus; i++) {
    await page.locator('.menubar-item').nth(i).click(); await page.waitForTimeout(80);
    for (const item of await page.locator('.menu .has-sub, .menu [aria-haspopup]').all()) { await item.hover().catch(() => {}); await page.waitForTimeout(150); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
  }
  const dialogs = [['new', 'tools.newDialog()'], ['resize', 'tools.resizeDialog()'], ['png', 'tools.exportTool("png")'], ['jpg', 'tools.exportTool("jpg")'], ['svg', 'tools.exportTool("svg")'], ['pdf', 'tools.exportTool("pdf")'], ['bulk', 'tools.bulkTool()'], ['template', 'saveTemplate()'], ['close', 'closeDoc(m.state.active)']];
  for (const [name, fn] of dialogs) {
    await page.evaluate(`{ const m = window.designStudio; void m.${fn}; }`); await page.waitForSelector('.backdrop.show .dialog'); await page.waitForTimeout(250);
    for (const c of await cutoff()) cut.add(c);
    if (name === 'pdf') await page.screenshot({ path: `${OUT}/${lang}-export.png` });
    await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.backdrop.show')); await page.waitForTimeout(150);
  }
  await page.evaluate(() => window.designStudio.newFrom('sm-badge')); await page.waitForFunction(() => window.designStudio.state.active.objects.length > 2);
  await page.evaluate(() => { void window.designStudio.tools.bulkTool(); }); await page.waitForSelector('.backdrop.show .ds-list'); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.evaluate(() => { const d = window.designStudio.state.active; d.select(d.objects.find(o => o.type === 'text').id); });
  await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/${lang}-doc.png` });
  for (const c of await cutoff()) cut.add(c);
  const missing = await page.evaluate(() => [...window.__missingStrings(), ...window.__missingWords()]).then(list => list.filter(x => !SAME.test(x) && !months.has(x.toLowerCase())));
  if (missing.length || errors.length || cut.size) fail++;
  console.log(lang, 'missing', JSON.stringify(missing), 'cut off', JSON.stringify([...cut]), 'errors', JSON.stringify(errors));
};
await Promise.all(langs.map(check));
await browser.close();
process.exit(fail ? 1 : 0);
