// Opens every menu, dialog, tool and panel in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
// Usage: node tests/i18n.mjs [url] [langs]   (MISSING_OUT=file writes the missing list as JSON)
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8790/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const here = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let fail = 0;
const allMissing = new Set();
for (const lang of langs) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(l => { localStorage.setItem('websitestudio.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message + (process.env.V ? e.stack : '')));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  const W = (fn, arg) => page.evaluate(fn, arg);
  const closeDlg = async () => { await page.waitForTimeout(350); await page.keyboard.press('Escape'); await page.waitForTimeout(200); };
  const frame = page.frameLocator('#viewer iframe').first();

  // Start-screen cards that open dialogs, and the "no document" prompt
  for (const task of ['new', 'email', 'clean']) { await page.click(`[data-task="${task}"]`); await closeDlg(); }
  for (const task of ['split', 'seo']) { await page.click(`[data-task="${task}"]`); await closeDlg(); }

  // A SaaS site with every block
  await page.click('[data-task="new"]'); await page.waitForSelector('.tpl-card');
  await page.locator('.dialog .dlg-footer .btn.primary').last().click();
  await page.waitForTimeout(900);
  await W(() => document.querySelector('.rail-btn[data-tab=blocks]').click());
  const blocks = await page.locator('.block-card').count();
  for (let i = 0; i < blocks; i++) { await W(() => window.websiteStudio.select(null)); await page.locator('.block-card').nth(i).click(); await page.waitForTimeout(80); }
  for (const b of await page.locator('.elem-grid button').all()) { await b.click(); await page.waitForTimeout(60); }
  await closeDlg();

  for (const tool of ['replace', 'check']) { await W(n => { window.websiteStudio.actions.run(n); }, tool); await page.waitForSelector('.dialog'); await closeDlg(); }

  // Menus with all submenus
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click();
    await page.waitForTimeout(80);
    const subs = page.locator('.menu .has-sub, .menu [aria-haspopup]');
    const n = await subs.count();
    for (let j = 0; j < n; j++) { try { await subs.nth(j).hover({ timeout: 500 }); await page.waitForTimeout(60); } catch {} }
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  await page.locator('#toolbar .tb-btn.has-menu').first().click(); await page.waitForTimeout(100); await page.keyboard.press('Escape');

  // Inspector for many kinds of element, in each viewport
  const selectors = ['h1', 'p', 'a.btn', 'img', 'ul', 'input', 'textarea', 'form', 'details', 'section', 'nav', 'button', 'footer', 'blockquote', 'hr', 'label'];
  for (const vp of ['desktop', 'tablet', 'mobile']) {
    await W(v => window.websiteStudio.viewer.setViewport(v), vp);
    for (const s of selectors) {
      await W(s => { const n = window.websiteStudio.viewer.body.querySelector(s); if (n) window.websiteStudio.select(n); }, s);
      await page.waitForTimeout(60);
      await page.locator('#inspector .insp-head[aria-expanded=false]').evaluateAll(hs => hs.forEach(h => h.click()));
      await page.waitForTimeout(40);
    }
    // class style target
    await W(() => { const n = window.websiteStudio.viewer.body.querySelector('.btn'); window.websiteStudio.select(n); });
    await page.waitForTimeout(60);
    await page.locator('#inspector .insp-target select, #inspector select').first().selectOption({ index: 1 }).catch(() => {});
    await page.waitForTimeout(60);
  }
  await W(() => window.websiteStudio.viewer.setViewport('desktop'));
  await W(() => window.websiteStudio.select(null)); await page.waitForTimeout(100);
  await page.locator('#inspector .insp-head[aria-expanded=false]').evaluateAll(hs => hs.forEach(h => h.click()));

  // Element context menu, page menu, asset menu
  await frame.locator('h1').first().click({ button: 'right' }); await page.waitForTimeout(120); await page.keyboard.press('Escape');
  await W(() => document.querySelector('.rail-btn[data-tab=pages]').click());
  await page.locator('.page-row').first().click({ button: 'right' }); await page.waitForTimeout(120); await page.keyboard.press('Escape');
  await page.locator('.tree-row').nth(2).click({ button: 'right' }).catch(() => {}); await page.waitForTimeout(120); await page.keyboard.press('Escape');
  await W(() => document.querySelector('.rail-btn[data-tab=assets]').click());
  await page.locator('.asset-tile').first().click({ button: 'right' }).catch(() => {}); await page.waitForTimeout(120); await page.keyboard.press('Escape');

  // Text editing toolbar
  await frame.locator('h1').first().dblclick(); await page.waitForTimeout(150); await page.keyboard.press('Escape');

  // Dialogs and tools
  for (const tool of ['seo', 'clean', 'inline', 'export', 'exportZip', 'exportSingle', 'exportEmail', 'newPage', 'newSite', 'newEmail']) {
    await W(t => { window.websiteStudio.actions.run(t); }, tool);
    await closeDlg();
  }
  await W(() => { window.websiteStudio.actions.run('responsive'); }); await page.waitForTimeout(400); await page.keyboard.press('Escape');
  await page.locator('#toolbar .tb-btn:has-text("SEO")').first().click().catch(() => {}); await closeDlg();
  await W(() => document.body.focus()); await page.keyboard.press('?'); await closeDlg();
  for (const mode of ['split', 'code', 'visual']) { await W(m => window.websiteStudio.viewer.setViewMode(m), mode); await page.waitForTimeout(150); }
  await W(() => window.websiteStudio.setTool('preview')); await page.waitForTimeout(100); await W(() => window.websiteStudio.setTool('select'));

  // Open a hand-written page (paused script and missing image warnings) and a ZIP
  for (const f of ['page.html', 'site.zip']) {
    await page.keyboard.press('Escape'); const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#toolbar .tb-btn[data-id=open]').click()]);
    await fc.setFiles(path.join(here, 'fixtures', f));
    await page.waitForTimeout(900);
  }
  await W(() => { const n = window.websiteStudio.viewer.body.querySelector('img'); if (n) window.websiteStudio.select(n); });
  await page.waitForTimeout(100);

  // An e-mail document
  await W(() => { window.websiteStudio.actions.run('newEmail'); });
  await page.waitForSelector('.tpl-card'); await page.locator('.dialog .dlg-footer .btn.primary').last().click(); await page.waitForTimeout(700);
  await W(() => document.querySelector('.rail-btn[data-tab=blocks]').click());
  await W(() => window.websiteStudio.select(null)); await page.waitForTimeout(100);
  for (const tool of ['inline', 'export']) { await W(t => { window.websiteStudio.actions.run(t); }, tool); await closeDlg(); }

  // Close a document with changes: save prompt
  await page.keyboard.press('Control+w').catch(() => {}); await closeDlg();

  // Phone layout
  await page.setViewportSize({ width: 412, height: 860 });
  await page.waitForTimeout(400);
  await page.locator('#menuBtn').click(); await page.waitForTimeout(150);
  const subs = page.locator('.menu .has-sub, .menu [aria-haspopup]');
  if (await subs.count()) { await subs.first().click().catch(() => {}); await page.waitForTimeout(150); }
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');

  const missing = await W(() => window.__missingStrings());
  missing.forEach(m => allMissing.add(m));
  const ok = missing.length === 0 && errors.length === 0;
  if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors`);
  if (missing.length && !process.env.MISSING_OUT) console.log('   missing:', missing.slice(0, 15).join(' | '));
  if (errors.length) console.log('   errors:', errors.slice(0, 5).join(' | '));
  await ctx.close();
}
if (process.env.MISSING_OUT) fs.writeFileSync(process.env.MISSING_OUT, JSON.stringify([...allMissing].sort(), null, 0));
await browser.close();
process.exit(fail ? 1 : 0);
