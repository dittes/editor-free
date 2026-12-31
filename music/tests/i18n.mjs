// Opens every menu, panel and window in each language and lists texts without a translation.
//   node music/tests/i18n.mjs [address] [de,fr,es,cs,pl]
import path from 'path';
import { execFileSync } from 'child_process';

const URL_ = process.argv[2] || 'http://localhost:8130/music/', LANGS = (process.argv[3] || 'de,fr,es,cs,pl').split(',');
const PW = process.env.PLAYWRIGHT || path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright/index.mjs');
const { chromium } = await import(PW);
const browser = await chromium.launch();
// Note and chord names, key names on the keyboard and the invented song titles stay as they are
const SAME = /^([A-G][b#]?m?( – )?)+$|^(Ctrl|Shift|Del|Alt|M4A|FLAC)$/;
let failed = 0;
async function check(lang) {
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 850 } })).newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(l => localStorage.setItem('editorfree.lang', l), lang); await page.goto(URL_); await page.waitForFunction(() => window.musicStudio); await page.waitForSelector('.start-grid');
  const names = await page.evaluate(async () => {
    const m = musicStudio, { t } = await import('./js/i18n.js'), { INSTRUMENTS } = await import('./js/instruments.js'), { FX_DEFAULTS } = await import('./js/effects.js'), { LOOPS } = await import('./js/loops.js'), { default: table } = await import(`./js/i18n-${document.documentElement.lang}.js`); void table;
    for (const l of LOOPS) t(l.name); m.fromTemplate('rock'); const s = m.makeSong({ style: 'pop', mood: 'happy', energy: .6, seconds: 120, seed: 3 }), a = m.actions;
    s.change('x', () => { for (const tr of s.tracks) for (const k in FX_DEFAULTS) tr.fx[k] = { ...structuredClone(FX_DEFAULTS[k]), ...tr.fx[k], on: true }; }); m.actions.addTrack('audio'); m.actions.addTrack('inst', { inst: 'sampler' });
    for (const tr of s.tracks) { s.selectTrack(tr.id); m.inspector.update(); a.trackMenu(tr); a.emptyMenu(tr, 0); } a.clipMenu(s.clips[0], 0); a.sectionMenu(s.sections[0]); a.padMenu(s.tracks[0], 36); a.addTrackMenu();
    for (const i of INSTRUMENTS) t(i.name); for (const c of [s.clips[0], s.clips.find(q => q.trackId !== s.clips[0].trackId)]) { s.select([c.id]); m.dock.show('edit'); a.noteMenu(m.dock.notes); } for (const d of ['keys', 'mixer']) m.dock.show(d); for (const d of ['loops', 'sounds', 'song']) m.sidebar.show(d);
    return m.state.songs.map(q => q.name);
  });
  const items = page.locator('#menubar .menubar-item'); for (let i = 0; i < await items.count(); i++) { await items.nth(i).dispatchEvent('pointerdown'); await page.waitForTimeout(40); await page.keyboard.press('Escape'); }
  const windows = [() => page.keyboard.press('Control+g'), () => page.keyboard.press('Control+e'), () => page.keyboard.press('?'), () => page.evaluate(() => { void musicStudio.actions.newSong(); }), () => page.evaluate(() => { const m = musicStudio; void m.actions.pickSound(m.state.active.tracks[0]); }), () => page.evaluate(() => { const m = musicStudio; void m.actions.pickSound(m.state.active.tracks[1]); })];
  for (const open of windows) { await open(); await page.waitForSelector('.backdrop.show', { timeout: 8000 }).catch(() => { throw new Error(`${lang}: window ${windows.indexOf(open)} did not open`); }); await page.waitForTimeout(80); await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.backdrop')); }
  for (const sel of ['#toolbar [data-tip]', '.dock-tools [data-tip]', '#statusbar [data-tip]']) { const n = page.locator(sel); for (let i = 0; i < await n.count(); i++) await n.nth(i).hover({ timeout: 400 }).catch(() => {}); }
  const missing = (await page.evaluate(() => window.__missingStrings())).filter(k => !SAME.test(k) && !names.some(n => n.includes(k)) && k.length > 1), ok = !missing.length && !errors.length; failed += !ok;
  console.log(`${ok ? '✓' : '✗'} ${lang}: ${missing.length} missing texts, ${errors.length} errors`, ...missing.map(k => `\n   ${JSON.stringify(k)}`), ...errors); await page.context().close();
}
for (let i = 0; i < LANGS.length; i += 3) await Promise.all(LANGS.slice(i, i + 3).map(check));
await browser.close(); process.exit(failed ? 1 : 0);
