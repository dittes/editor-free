// Opens every panel, menu, dialog and template in each language; window.__missingStrings() has to stay
// empty and the console clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir] [fixtureDir]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const url = process.argv[2] || 'http://localhost:8140/video/', langs = (process.argv[3] || 'de,fr,es,cs,pl').split(','), shots = process.argv[4], fx = process.argv[5] || '/tmp/video-fx';
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch();
let fail = 0;
await Promise.all(langs.map(async lang => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('download', d => d.cancel());
  await page.goto(url); await page.waitForSelector('.start-card');
  const wait = ms => page.waitForTimeout(ms), shot = n => shots && page.screenshot({ path: `${shots}/${lang}-${n}.png` });
  const shut = async () => { for (let i = 0; i < 4 && await page.locator('.dialog').count(); i++) { await page.keyboard.press('Escape'); await wait(200); } };
  await shot('start');
  // Gallery and every form
  await page.evaluate(() => { void videoStudio.actions.openTemplates(); }); await page.waitForSelector('.tpl-dlg .tpl');
  for (let i = 0; i < 4; i++) { await page.locator('.tpl-dlg .segmented button').nth(i).click(); await wait(250); await shot(`gallery-${i}`); }
  await shut();
  for (const id of await page.evaluate(() => videoStudio.TEMPLATES.map(x => x.id))) { await page.evaluate(i => { void videoStudio.actions.useTemplate(videoStudio.TEMPLATES.find(x => x.id === i)); }, id); await page.waitForSelector('.tpl-form'); await wait(80); await shot(`form-${id}`); await shut(); }
  // A project with everything in it
  await page.evaluate(async files => {
    const V = videoStudio, F = ([n, b, type]) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type });
    await V.openFiles(files.map(F));
    const d = V.state.active;
    d.change('Transition', () => { d.setTransition(d.clips[1], { type: 'push', dir: 'up', dur: 0.5 }); });
    V.player.seek(1); V.actions.addText({ preset: V.LOWER_THIRDS[0] }); V.viewer.finishEditing();
  }, [['red.mp4', 'video/mp4'], ['blue.mp4', 'video/mp4'], ['yellow.png', 'image/png']].map(([n, type]) => [n, fs.readFileSync(`${fx}/${n}`).toString('base64'), type]));
  await wait(400);
  for (const tab of ['media', 'templates', 'text', 'trans', 'subs', 'export']) { await page.evaluate(x => videoStudio.app.showSidebar(x), tab); await wait(150); await shot(`side-${tab}`); }
  const pick = i => page.evaluate(async n => { const { select } = await import(new URL('js/store.js', location.href)); select(videoStudio.state.active.clips.at(n).id); }, i);
  for (const i of [0, 1, 2, -1]) { await pick(i); await wait(120); await shot(`clip-${i}`); }
  // Inspector with a design, a plain text and a background
  await page.evaluate(() => { const V = videoStudio; V.actions.addBackground?.(); }); await wait(150); await shot('background');
  await page.evaluate(() => { videoStudio.runTool('subtitles'); }); await wait(250); await shot('subs-dialog'); await shut();
  await page.evaluate(() => { void videoStudio.actions.autoSubtitles(); }); await wait(300); await shot('auto-subs'); await shut();
  for (const tool of ['export', 'trim', 'compress', 'convert', 'merge', 'resize', 'speed', 'audio']) { await page.evaluate(x => { try { void videoStudio.runTool(x); } catch { /* not a dialog */ } }, tool); await wait(150); await shut(); }
  const tops = await page.locator('#menubar .menubar-item').count();
  for (let i = 0; i < tops; i++) {
    await page.locator('#menubar .menubar-item').nth(i).click(); await wait(80); await shot(`menu-${i}`);
    for (const s of await page.locator('.menu-item:has(.mi-key svg)').all()) await s.hover({ timeout: 400 }).catch(() => {});
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  // Every text that only shows up now and then: read the calls and labels out of the sources
  const lost = await page.evaluate(async () => {
    const { t } = await import(new URL('./js/i18n.js', location.href)), files = ['app', 'sidebar', 'inspector', 'tools', 'timeline', 'viewer', 'speech', 'gallery', 'transition-panel', 'templates', 'transitions', 'titles', 'backdrops', 'render'];
    const Q = `'((?:[^'\\\\\\n]|\\\\.)+)'`;
    for (const f of files) {
      const src = await (await fetch(`js/${f}.js`)).text();
      for (const re of [`\\bt\\(${Q}`, `\\.change\\(${Q}`, `\\btoast\\(${Q}`, `\\b(?:label|desc|title|tip|slotName|hint):\\s*${Q}`, `'data-tip':\\s*${Q}`, `\\b(?:plainField|field|section|toggle)\\(${Q}`]) for (const m of src.matchAll(new RegExp(re, 'g'))) t(m[1].replace(/\\(.)/g, '$1'));
    }
    const lists = [['transitions', 'TRANSITIONS'], ['transitions', 'DIRECTIONS'], ['titles', 'ANIMS'], ['titles', 'LOOK_OPTIONS'], ['render', 'MOTIONS'], ['backdrops', 'BACKDROPS']];
    for (const [f, name] of lists) for (const x of (await import(new URL(`js/${f}.js`, location.href)))[name]) t(x.label || x[1]);
    return window.__missingStrings();
  });
  await shot('end');
  const clean = lost.filter(s => !/^(SRT|WebVTT|MP4|WebM|GIF|MP3|WAV|\d.*|[a-z-]+)$/.test(s));
  if (clean.length || errors.length) fail++;
  console.log(`${lang}: ${clean.length} missing${clean.length ? '\n' + clean.map(s => JSON.stringify(s)).join('\n') : ''}${errors.length ? '\n' + [...new Set(errors)].slice(0, 8).join('\n') : ''}`);
  await ctx.close();
}));
await browser.close();
process.exit(fail ? 1 : 0);
