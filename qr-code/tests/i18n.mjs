// Opens every menu, dialog, panel and content form in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
// Usage: node tests/i18n.mjs [url] [langs]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/qr-code/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const here = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch();
let fail = 0;
for (const lang of langs) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage();
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  const closeDlg = async () => { await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(150); };
  if (process.env.STEP) console.error('step start');
  // start-screen dialogs
  for (const task of ['scan', 'event', 'batch']) { await page.click(`[data-task="${task}"]`); await closeDlg(); }
  await page.click('[data-task="event"]'); await page.waitForTimeout(200); await page.locator('.dialog .dlg-footer .btn.primary').click(); await page.waitForTimeout(300);
  if (process.env.STEP) console.error('step types');
  // every content type, with an example and with invalid input
  for (const type of ['url', 'wifi', 'vcard', 'email', 'sms', 'phone', 'geo', 'event', 'text']) {
    await page.evaluate(t => window.qrStudio.actions.setType(t), type);
    await page.waitForTimeout(120);
    const ex = page.locator('.qr-form .link-btn'); if (await ex.count()) await ex.click();
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('wifi'); x.fields = { ssid: 'a', password: 'short', encryption: 'WPA', hidden: false }; }); });
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('geo'); x.fields = { lat: '99', lng: '200', label: '' }; }); });
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('email'); x.fields = { to: 'nope', subject: '', body: '' }; }); });
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('event'); x.fields = { title: 'a', start: '2027-01-02T10:00', end: '2027-01-01T10:00', allDay: false, location: '', description: '' }; }); });
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('url'); x.fields = { url: 'not a url' }; }); });
  await page.waitForTimeout(200);
  if (process.env.STEP) console.error('step style');
  // style states: gradient, logo, every frame, warnings, empty and too long
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.fields = { url: 'https://example.com' }; x.style.fgGradient.enabled = true; x.frame.style = 'badge'; }); });
  await page.locator('#inspector .pick-row').first().waitFor();
  await page.setInputFiles('input[type=file]', []).catch(() => {});
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#logoUpload')]);
  await chooser.setFiles(path.join(here, 'fixtures', 'logo.png'));
  await page.waitForTimeout(600);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.ecc = 'L'; x.logo.sizeRatio = 0.28; x.style.fgColor = '#cccccc'; }); });
  await page.waitForTimeout(800);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.style.fgColor = '#ffffff'; x.style.bgColor = '#000000'; x.logo.dataUrl = null; }); });
  await page.waitForTimeout(800);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.style.fgColor = '#ffff00'; x.style.bgColor = '#ffffff'; }); });
  await page.waitForTimeout(800);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('text'); x.fields = { text: 'x'.repeat(4000) }; }); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.fields = { text: '' }; }); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const d = window.qrStudio.state.active; d.change('x', x => { x.setType('url'); x.fields = { url: 'https://example.com' }; x.style.fgColor = '#111111'; x.style.fgGradient.enabled = false; }); });
  if (process.env.STEP) console.error('step tabs');
  // sidebar tabs and scan results
  for (const tab of ['templates', 'scan', 'content']) { await page.evaluate(t => window.qrStudio.sidebar.show(t), tab); await page.waitForTimeout(200); }
  await page.evaluate(() => { window.qrStudio.sidebar.showDecoded('WIFI:T:WPA;S:x;P:12345678;;', 'a.png'); window.qrStudio.sidebar.showDecoded(null); });
  if (process.env.STEP) console.error('step menus');
  // menus and submenus
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click();
    await page.waitForTimeout(80);
    const subs = page.locator('.menu .has-sub, .menu [aria-haspopup]');
    const n = await subs.count();
    for (let j = 0; j < n; j++) { try { await subs.nth(j).hover({ timeout: 500 }); await page.waitForTimeout(60); } catch {} }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  if (process.env.STEP) console.error('step toolbar');
  // toolbar menus, export button, dialogs, context menu
  for (const id of ['types', 'frame']) { await page.click(`#toolbar [data-id="${id}"]`); await page.waitForTimeout(100); await page.keyboard.press('Escape'); }
  await page.click('#exportBtn, .export-btn, [data-suite-export]').catch(() => {}); await page.waitForTimeout(100); await page.keyboard.press('Escape');
  await page.evaluate(() => { window.qrStudio.tools.exportTool(); }); await page.waitForTimeout(900); await closeDlg();
  await page.evaluate(() => { window.qrStudio.tools.batchTool(); }); await closeDlg();
  await page.keyboard.press('?'); await closeDlg();
  await page.evaluate(() => document.querySelector('#menubar .menubar-item:last-child')); 
  await page.click('#viewer', { button: 'right', position: { x: 300, y: 300 } }).catch(() => {}); await page.keyboard.press('Escape');
  if (process.env.STEP) console.error('step hover');
  // hover every tooltip target briefly
  for (const sel of ['#toolbar [data-tip]', '#rail [data-tip]', '#inspector [data-tip]', '#statusbar [data-tip]', '#qrDiag [data-tip]']) {
    const els = page.locator(sel); const n = await els.count();
    for (let i = 0; i < n; i++) { try { await els.nth(i).hover({ timeout: 300 }); await page.waitForTimeout(30); } catch {} }
  }
  await page.evaluate(() => { const L = window.qrStudio; L.app.actions.resetStyle(); L.undo(); L.redo(); });
  await page.waitForTimeout(400);
  const missing = await page.evaluate(() => window.__missingStrings());
  const ok = !missing.length && !errors.length;
  if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors`);
  for (const m of missing) console.log('   missing:', JSON.stringify(m));
  for (const e of errors) console.log('   ', e);
  await ctx.close();
}
await browser.close();
process.exit(fail ? 1 : 0);
