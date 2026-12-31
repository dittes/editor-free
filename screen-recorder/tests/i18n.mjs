// Walks through every screen, menu and dialog in each language and checks that
// window.__missingStrings() stays empty and the console stays clean.
// Usage: node tests/i18n.mjs [url] [langs]
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const url = process.argv[2] || 'http://localhost:8765/screen-recorder/';
const langs = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

async function run(lang) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true });
  await ctx.addInitScript(l => { if (location.protocol === 'about:') return; localStorage.setItem('editorfree.lang', l); localStorage.setItem('screenrecorder.settings', '{"countdown":0}'); delete window.showSaveFilePicker; }, lang);
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  const Q = (fn, arg) => page.evaluate(fn, arg);
  const wait = ms => page.waitForTimeout(ms);
  const phase = p => page.waitForFunction(x => screenRecorder.state.active?.phase === x, p, { timeout: 30000 });
  const esc = async () => { await wait(250); await page.keyboard.press('Escape'); await wait(150); };
  /** Closes the question an action asks, once it is there: an Escape before that would leave it open for good. */
  const decline = async (fn, arg) => { const done = Q(fn, arg); await page.waitForSelector('.backdrop.show .dialog'); await esc(); await done; };
  const menus = async () => {
    const n = await page.locator('#menubar .menubar-item').count();
    for (let i = 0; i < n; i++) {
      await page.locator('#menubar .menubar-item').nth(i).click();
      await wait(60);
      const subs = page.locator('.menu .has-sub, .menu [aria-haspopup]');
      for (let j = 0; j < await subs.count(); j++) { try { await subs.nth(j).hover({ timeout: 400 }); await wait(50); } catch { /* disabled */ } }
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    }
  };
  const tips = async () => { for (const n of await page.locator('[data-tip]:visible').all()) { try { await n.hover({ timeout: 250 }); await wait(15); } catch { /* covered */ } } };
  await menus();
  // Setup, with every source switched off once
  await page.click('[data-task="both"]');
  await page.waitForFunction(() => { const s = screenRecorder.state.active?.session?.streams; return s?.screen && s.camera && s.mic; });
  await wait(300); await menus(); await tips();
  await page.locator('.src-more').nth(1).click(); await wait(100); await page.keyboard.press('Escape');
  await page.locator('.rec-count-btn').click(); await wait(100); await page.keyboard.press('Escape');
  for (const k of ['screen', 'camera', 'mic']) { await Q(x => screenRecorder.actions.toggleSource(x, false), k); await wait(60); }
  for (const kind of ['screen', 'camera', 'mic']) for (const name of ['NotAllowedError', 'NotFoundError', 'Unplugged', 'NotReadableError']) await Q(([k, n]) => screenRecorder.state.active.session.dispatchEvent(new CustomEvent('error', { detail: { kind: k, name: n } })), [kind, name]);
  await Q(() => { const s = screenRecorder.state.active.session; for (const e of ['nosystemaudio', 'storage']) s.dispatchEvent(new CustomEvent(e)); s.dispatchEvent(new CustomEvent('recordererror', { detail: { kind: 'camera' } })); });
  await Q(() => screenRecorder.actions.toggleSource('screen', true));
  await Q(() => screenRecorder.actions.toggleSource('camera', true));
  await Q(() => screenRecorder.actions.toggleSource('mic', true));
  await wait(500);
  // Recording, paused, discard question
  await page.click('#recordBtn'); await phase('recording'); await menus();
  await page.click('#pauseBtn'); await wait(150);
  await decline(() => screenRecorder.actions.discardRecording());
  await page.click('#pauseBtn'); await wait(500);
  await page.click('#stopBtn'); await phase('ready'); await wait(600);
  // Finished: every layout, tab, menu and dialog
  await menus(); await tips();
  for (const scene of ['side', 'screen', 'camera', 'bubble']) { await page.click(`[data-scene="${scene}"]`); await wait(50); }
  await page.click('[data-bg="ocean"]'); await wait(50); await page.click('[data-corner="10"]');
  await Q(() => { const d = screenRecorder.state.active; for (const f of ['1:1']) d.change('Format', e => { e.look.aspect = f; }); d.change('Trim', e => { e.trim.start = 0.3; }); screenRecorder.actions.setTrim('end'); });
  await Q(() => { while (screenRecorder.state.active.canUndo) screenRecorder.undo(); });
  // Cuts, zooms and subtitles
  await Q(() => screenRecorder.sidebar.show('subtitles')); await wait(80); await tips();
  await Q(() => { screenRecorder.actions.seek(0.5); screenRecorder.actions.addCut(); }); await wait(150); await tips();
  await Q(() => { screenRecorder.actions.seek(0.9); screenRecorder.actions.addZoom(); screenRecorder.actions.addZoom(); }); await wait(150); await tips();
  await Q(() => { screenRecorder.actions.addCue(); }); await page.keyboard.type('Text'); await page.keyboard.press('Tab'); await wait(150); await tips(); await menus();
  await Q(() => { screenRecorder.actions.cutPauses(); screenRecorder.state.active.wave = null; screenRecorder.actions.cutPauses(); }); await wait(80);
  await decline(() => screenRecorder.actions.autoSubtitles());
  await Q(() => { while (screenRecorder.state.active.canUndo) screenRecorder.undo(); });
  await Q(() => screenRecorder.sidebar.show('notes')); await wait(80); await tips(); await Q(() => screenRecorder.sidebar.show('recordings'));
  await page.locator('.take-main').first().waitFor();
  await page.locator('.take .icon-btn, .take [data-menu-trigger]').first().click().catch(() => {}); await wait(80); await page.keyboard.press('Escape');
  await page.locator('.rec-canvas').click({ button: 'right', position: { x: 60, y: 60 } }); await wait(80); await page.keyboard.press('Escape');
  await page.keyboard.press('Control+e'); await wait(400);
  for (const f of await page.locator('.dialog .choice input:enabled').all()) { await f.check(); await wait(30); }
  await esc();
  await page.click('.titlebar-right button >> nth=0'); await wait(100); await page.keyboard.press('Escape');
  await Promise.all([page.waitForEvent('download'), Q(() => screenRecorder.tools.runExport(screenRecorder.app, 'wav', {}))]);
  await page.keyboard.press('?'); await esc();
  for (const f of ['renameTake', 'deleteTake']) await decline(x => screenRecorder.actions[x](screenRecorder.state.active.id), f);
  await Q(() => { const d = screenRecorder.state.active; d.stored = false; d.dispatchEvent(new Event('phase')); });
  await decline(() => screenRecorder.closeDoc(screenRecorder.state.active));
  await Q(() => { screenRecorder.state.active.stored = true; return screenRecorder.closeDoc(screenRecorder.state.active); });
  await wait(300); await tips();
  // Voice only, without sound options
  await page.click('[data-task="voice"]'); await wait(700); await page.click('#recordBtn'); await phase('recording'); await wait(1000); await page.click('#stopBtn'); await phase('ready'); await wait(300);
  await Q(() => screenRecorder.actions.openTake('nothing'));
  const missing = await Q(() => window.__missingStrings());
  const wide = await Q(() => [...document.querySelectorAll('.rec-bar, .toolbar, .statusbar')].filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className));
  const ok = !missing.length && !errors.length && !wide.length;
  console.log(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing strings, ${errors.length} console errors${wide.length ? `, too wide: ${wide}` : ''}`);
  for (const m of missing) console.log('   missing:', JSON.stringify(m));
  for (const e of errors) console.log('   ', e);
  await ctx.close();
  return ok;
}
// One language at a time: only one recording gets the browser's full attention
let fail = 0;
for (const lang of langs) if (!(await run(lang).catch(e => { console.log(`✗ ${lang}: ${e.message.split('\n').slice(0, 4).join(' ')}`); return false; }))) fail++;
await browser.close();
process.exit(fail ? 1 : 0);
