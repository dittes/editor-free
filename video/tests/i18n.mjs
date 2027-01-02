// Opens every panel, menu, dialog and template in each language; window.__missingStrings() has to stay
// empty and the console clean. Usage: node tests/i18n.mjs [url] [langs] [screenshotDir] [fixtureDir]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const url = process.argv[2] || 'http://localhost:8140/video/', langs = (process.argv[3] || 'de,fr,es,cs,pl').split(','), shots = process.argv[4], fx = process.argv[5] || '/tmp/video-fx';
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
let fail = 0;
await Promise.all(langs.map(async lang => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning' && !/GPU stall due to ReadPixels/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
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
  // Several clips, and a movement path
  await page.evaluate(() => { document.activeElement.blur(); videoStudio.viewer.finishEditing(); }); await page.keyboard.press('Control+a'); await wait(150); await shot('several');
  if (!await page.locator('#inspector [data-tip], #inspector h3').count() || await page.evaluate(() => videoStudio.state.selected.length) < 4) errors.push('the clips were not selected');
  await page.evaluate(() => { const d = videoStudio.state.active, c = d.clips.at(-1); videoStudio.emit('clipmenu', { x: 300, y: 300, id: c.id }); }); await wait(80); await shot('several-menu'); await page.keyboard.press('Escape');
  await pick(-1);
  await page.evaluate(() => { const V = videoStudio, c = V.state.active.clips.at(-1); V.actions.editPath(c); V.actions.usePath(c, 'arc'); }); await wait(150);
  await page.locator('[data-act="path-remove"]').scrollIntoViewIfNeeded(); await shot('path');
  await page.keyboard.press('Escape');
  // Inspector with a design, a plain text and a background
  await page.evaluate(() => { const V = videoStudio; V.actions.addBackground?.(); }); await wait(150); await shot('background');
  // Green screen, a look, noise and the voice-over
  await pick(0);
  await page.evaluate(() => { const d = videoStudio.state.active, c = d.clips[0]; d.change('x', () => { c.fx = { look: 'cinema', amount: 1, warmth: 0.2, vignette: 0.3 }; c.speed = 1.5; }); videoStudio.actions.setKey(c, true); }); await wait(200);
  for (const id of ['pick', 'behind', 'denoise']) await page.locator(`[data-act="${id}"]`).first().scrollIntoViewIfNeeded(); await shot('effects');
  await page.evaluate(() => { void videoStudio.actions.removeNoise(videoStudio.state.active.clips[0]); }); await page.waitForSelector('.dialog'); await shot('noise'); await shut();
  await page.evaluate(() => { void videoStudio.actions.recordVoice(); }); await page.waitForSelector('.dialog'); await wait(200); await shot('voice');
  await page.click('.dialog .btn.primary'); await page.waitForSelector('.voice-bar.on'); await shot('voice-bar'); await page.locator('.voice-bar .btn').first().click(); await wait(300);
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
    const { t } = await import(new URL('./js/i18n.js', location.href)), files = ['app', 'sidebar', 'inspector', 'tools', 'timeline', 'viewer', 'speech', '../../shared/speech', 'sound', 'gallery', 'transition-panel', 'templates', 'transitions', 'titles', 'backdrops', 'render'];
    const Q = `'((?:[^'\\\\\\n]|\\\\.)+)'`;
    for (const f of files) {
      const src = await (await fetch(`js/${f}.js`)).text();
      for (const re of [`\\bt\\(${Q}`, `\\.change\\(${Q}`, `\\btoast\\(${Q}`, `\\b(?:label|desc|title|tip|slotName|hint):\\s*${Q}`, `'data-tip':\\s*${Q}`, `\\b(?:plainField|field|section|toggle)\\(${Q}`]) for (const m of src.matchAll(new RegExp(re, 'g'))) t(m[1].replace(/\\(.)/g, '$1'));
    }
    const lists = [['transitions', 'TRANSITIONS'], ['transitions', 'DIRECTIONS'], ['effects', 'LOOKS'], ['titles', 'ANIMS'], ['titles', 'LOOK_OPTIONS'], ['render', 'MOTIONS'], ['path', 'EASES'], ['path', 'READY_PATHS'], ['backdrops', 'BACKDROPS']];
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
