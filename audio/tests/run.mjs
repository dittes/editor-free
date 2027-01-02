// Audio Studio browser tests (Playwright + Chromium). Every exported file is
// checked independently with ffprobe and Python (wave/numpy) via verify.py.
//
//   python3 tests/make-fixtures.py tests/out
//   python3 -m http.server 8123 &          (in the app folder)
//   node tests/run.mjs [http://localhost:8123/]
//
// Set CHROME=/path/to/chrome and PLAYWRIGHT=/path/to/playwright/index.mjs if needed.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
const URL_ = process.argv[2] || 'http://localhost:8123/';
const { chromium, devices } = await import(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs');
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});

const results = [];
let failed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info }); console.log(`✓ ${name}${info ? `  ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; results.push({ name, ok: false, error: String(err?.stack || err) }); console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args.map(String)], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py ${args.join(' ')}: ${err.stdout || err.message}`); }
};

async function newPage({ lang = 'en', theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['microphone']).catch(() => {});
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  await page.addInitScript(([lang, theme]) => {
    localStorage.setItem('audiostudio.lang', lang);
    localStorage.setItem('audiostudio.theme', JSON.stringify(theme));
    // Downloads instead of native file pickers, so Playwright can catch them
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  }, [lang, theme]);
  await page.goto(URL_);
  await page.waitForFunction(() => window.audioStudio);
  page.errors = errors;
  return page;
}

async function openFile(page, file) {
  // The file before may have the same name: wait for another document, not only for the name
  await page.evaluate(() => { window.docBefore = window.audioStudio.state.active; });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
  await chooser.setFiles(path.join(OUT, file));
  await page.waitForFunction(n => window.audioStudio.state.active !== window.docBefore && window.audioStudio.state.active?.name === n, file, { timeout: 15000 });
  await page.waitForTimeout(200);
}

/** Client coordinates of a timeline time on track i. */
async function at(page, tm, track = 0, part = 'body') {
  return page.evaluate(([tm, track, part]) => {
    const tl = window.audioStudio.timeline;
    const r = tl.lanesCanvas.getBoundingClientRect();
    const y = track * tl.H + (part === 'header' ? 10 : part === 'fade' ? 3 + tl.headerH : tl.H * 0.6) - tl.body.scrollTop;
    return { x: r.left + tl.x(tm), y: r.top + y };
  }, [tm, track, part]);
}

async function drag(page, a, b, steps = 12) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
  await page.waitForTimeout(80);
}

const TYPE = { wav: 'WAV', mp3: 'MP3', m4a: 'M4A', ogg: 'OGG', fla: 'FLAC', pro: 'Project' };
async function chooseFormat(page, id) {
  await page.click(`.dialog .fmt-types button:has-text("${TYPE[id.slice(0, 3)]}")`);
  await page.check(`input[name="fmt"][value="${id}"]`);
}

async function exportVia(page, formatId, name) {
  await page.keyboard.press('Control+Shift+S');
  await page.waitForSelector('.dialog');
  await chooseFormat(page, formatId);
  const nameInput = page.locator('.dialog .field input.input').last();
  await nameInput.fill(name);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('.dialog .btn.primary')]);
  const file = path.join(OUT, await dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}

const doc = page => page.evaluate(() => {
  const d = window.audioStudio.state.active;
  return d && { duration: d.duration, clips: d.clips.length, tracks: d.tracks.length, sel: d.selection, sampleRate: d.sampleRate, channels: d.channels, undo: d.undoStack.length, clip0: d.clips[0] && { ...d.clips[0] } };
});

fs.mkdirSync(OUT, { recursive: true });
// SECTIONS=desktop,dark,work,phone,lang runs only those parts (default: all).
const run = s => !process.env.SECTIONS || process.env.SECTIONS.split(',').includes(s);
for (const f of fs.readdirSync(OUT)) if (/^(out-|shot-)/.test(f)) fs.rmSync(path.join(OUT, f), { force: true });

// ─── Desktop: core editing flow and exports ───────────────────────────────────

let page;
if (run('desktop')) {
page = await newPage();

await step('start screen: 12 task cards, privacy line and badge, no errors', async () => {
  const cards = await page.locator('.start-card').count();
  assert(cards === 12, `${cards} cards`);
  assert(await page.locator('.sb-privacy').isVisible(), 'no privacy badge');
  assert((await page.textContent('.sd-privacy')).includes('Offline'), 'no privacy line');
  await page.screenshot({ path: path.join(OUT, 'shot-start-light.png') });
  assert(!page.errors.length, page.errors.join('\n'));
});

await step('open a 6 s stereo sine WAV through the Open button', async () => {
  await openFile(page, 'sine.wav');
  const d = await doc(page);
  assert(Math.abs(d.duration - 6) < 1e-6 && d.sampleRate === 44100 && d.channels === 2, JSON.stringify(d));
  await page.screenshot({ path: path.join(OUT, 'shot-doc-light.png') });
  return { duration: d.duration, rate: d.sampleRate };
});

await step('drag a range 1 s → 2 s on the waveform, Delete closes the gap', async () => {
  await drag(page, await at(page, 1), await at(page, 2));
  let d = await doc(page);
  assert(d.sel && Math.abs(d.sel.startSec - 1) < 0.02 && Math.abs(d.sel.endSec - 2) < 0.02, `selection ${JSON.stringify(d.sel)}`);
  await page.keyboard.press('Delete');
  d = await doc(page);
  assert(Math.abs(d.duration - 5) < 0.03 && d.clips === 2, `after delete ${d.duration} s, ${d.clips} clips`);
  return `${d.duration.toFixed(3)} s`;
});

await step('undo and redo restore the exact state', async () => {
  await page.keyboard.press('Control+z');
  let d = await doc(page);
  assert(Math.abs(d.duration - 6) < 1e-9 && d.clips === 1, `undo → ${d.duration}`);
  await page.keyboard.press('Control+y');
  d = await doc(page);
  assert(Math.abs(d.duration - 5) < 0.03, `redo → ${d.duration}`);
  await page.keyboard.press('Control+z');
  d = await doc(page);
  assert(d.clips === 1, 'second undo');
});

await step('type a millisecond-exact selection 1.000–3.000 and Trim to it', async () => {
  await page.evaluate(() => { window.audioStudio.select(null); });
  const start = page.locator('.inspector input[data-key="ss"]');
  await start.fill('1.000'); await start.press('Enter');
  const end = page.locator('.inspector input[data-key="se"]');
  await end.fill('0:03.000'); await end.press('Enter');
  let d = await doc(page);
  assert(d.sel.startSec === 1 && d.sel.endSec === 3, JSON.stringify(d.sel));
  await page.click('.inspector button:has-text("Trim")');
  d = await doc(page);
  assert(d.duration === 2 && d.clip0.offsetSec === 1 && d.clip0.startSec === 0, JSON.stringify(d));
  return `${d.duration} s from source offset ${d.clip0.offsetSec} s`;
});

await step('normalize to −1 dB from the properties panel', async () => {
  await page.evaluate(() => window.audioStudio.select(null));
  await page.click('.inspector button:has-text("Normalize")');
  const d = await doc(page);
  assert(Math.abs(d.clip0.gain - (-1 + 6.0206)) < 0.02, `gain ${d.clip0.gain}`);
  return `clip gain ${d.clip0.gain.toFixed(2)} dB`;
});

await step('export WAV 16-bit: exact length, −1 dB peak, sample-accurate (wave + ffprobe)', async () => {
  const file = await exportVia(page, 'wav16', 'out-trim');
  const r = verify('wav-trim', file, 88200, 44100, -1, 1, path.join(OUT, 'sine.wav'));
  return { frames: r.frames, peak: r.peak_db, errLsb: r.max_err_lsb, oneSampleOffErrLsb: r.shifted_err_lsb, codec: r.ffprobe.codec };
});

await step('tags + export MP3 192 kbps (ffprobe: codec, rate, channels, bitrate, duration, title)', async () => {
  await page.evaluate(() => window.audioStudio.state.active.change('Edit tags', () => { window.audioStudio.state.active.meta.title = 'Sine Test'; }));
  const file = await exportVia(page, 'mp3-192', 'out-trim');
  const r = verify('mp3', file, 192, 2, 44100, 2, 'Sine Test');
  return { bitrate: r.ffprobe.bit_rate, duration: r.ffprobe.duration, title: r.ffprobe.tags.title };
});

await step('drag the fade-in handle to 0.5 s; exported WAV ramps from silence', async () => {
  await page.click('.tb-btn[data-tool="select"]');
  // Select the clip by clicking its title bar, then drag the fade-in square
  const h = await at(page, 1, 0, 'header');
  await page.mouse.click(h.x, h.y);
  const a = await at(page, 0, 0, 'fade');
  await drag(page, { x: a.x + 1, y: a.y }, await at(page, 0.5, 0, 'fade'));
  const d = await doc(page);
  assert(Math.abs(d.clip0.fadeInSec - 0.5) < 0.03, `fadeIn ${d.clip0.fadeInSec}`);
  await page.evaluate(() => { const s = window.audioStudio; s.state.active.change('Fade in', () => { s.state.active.clips[0].fadeInSec = 0.5; }); });
  const file = await exportVia(page, 'wav16', 'out-fade');
  const r = verify('wav-fade', file, 0.5);
  return r.fade;
});

await step('split tool, move a clip by its title bar, clip trims with edge drag', async () => {
  await page.keyboard.press('b');
  const p = await at(page, 1);
  await page.mouse.click(p.x, p.y);
  let d = await doc(page);
  assert(d.clips === 2, `split → ${d.clips} clips`);
  await page.keyboard.press('v');
  // drag the second clip's right edge 0.5 s to the left
  const e = await at(page, 2);
  await drag(page, { x: e.x - 2, y: e.y }, { x: (await at(page, 1.5)).x - 2, y: e.y });
  d = await doc(page);
  assert(Math.abs(d.duration - 1.5) < 0.03, `trim edge → ${d.duration}`);
  // move it later by its title bar
  const hb = await at(page, 1.2, 0, 'header');
  await drag(page, hb, { x: hb.x + (await at(page, 2.2)).x - (await at(page, 1.2)).x, y: hb.y });
  d = await doc(page);
  assert(Math.abs(d.duration - 2.5) < 0.05, `move → ${d.duration}`);
  return `${d.clips} clips, ${d.duration.toFixed(2)} s`;
});

await step('play, level meter moves, pause', async () => {
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.audioStudio.player.playing, null, { timeout: 5000 });   // the first start of the sound device can take 2 s
  await page.waitForTimeout(700);
  const st = await page.evaluate(() => ({ playing: window.audioStudio.player.playing, t: window.audioStudio.player.time(), meter: window.audioStudio.player.meter.peaks[0] }));
  await page.keyboard.press('Space');
  assert(st.playing && st.t > 0.2, `not playing ${JSON.stringify(st)}`);
  assert(st.meter > 0.05, `meter ${st.meter}`);
  return { t: st.t.toFixed(2), meter: st.meter.toFixed(3) };
});

await step('loop selection (L) wraps playback inside the range', async () => {
  await page.evaluate(() => { const s = window.audioStudio; s.state.active.selection = { startSec: 0.2, endSec: 0.6 }; });
  await page.keyboard.press('l');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1300);
  const tm = await page.evaluate(() => window.audioStudio.player.time());
  await page.keyboard.press('Space');
  await page.keyboard.press('l');
  assert(tm >= 0.2 && tm <= 0.6, `time ${tm} outside the loop`);
  return `t = ${tm.toFixed(3)} s`;
});

await step('markers: M adds, sidebar lists, click jumps', async () => {
  await page.evaluate(() => window.audioStudio.player.seek(0.8));
  await page.keyboard.press('m');
  await page.click('.rail-btn[data-tab="markers"]');
  assert(await page.locator('.mk-row').count() === 1, 'no marker row');
  await page.evaluate(() => window.audioStudio.player.seek(0));
  await page.click('.mk-time');
  const tm = await page.evaluate(() => window.audioStudio.player.time());
  assert(Math.abs(tm - 0.8) < 0.01, `jump → ${tm}`);
  await page.click('.rail-btn[data-tab="info"]');
  await page.waitForTimeout(300);
  const info = await page.textContent('.info-view');
  assert(info.includes('44,100 Hz') || info.includes('44 100') || info.includes('44.100'), 'no sample rate in file info');
  await page.click('.rail-btn[data-tab="tracks"]');
});

await step('record 1.5 s from the (fake) microphone into a new track', async () => {
  await page.evaluate(() => window.audioStudio.player.seek(0));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.audioStudio.state.recording, null, { timeout: 5000 });
  await page.waitForTimeout(1600);
  await page.keyboard.press('r');
  await page.waitForFunction(() => !window.audioStudio.state.recording && window.audioStudio.state.active.tracks.length === 2, null, { timeout: 10000 });
  await page.waitForTimeout(300);
  const d = await page.evaluate(() => { const a = window.audioStudio.state.active; const c = a.clips.find(x => x.trackId === a.tracks[1].id); return c && { dur: c.durationSec }; });
  assert(d && d.dur > 1 && d.dur < 2.5, `recorded ${JSON.stringify(d)}`);
  await page.screenshot({ path: path.join(OUT, 'shot-recorded.png') });
  return `${d.dur.toFixed(2)} s`;
});

await step('no console errors so far (desktop, light)', async () => { assert(!page.errors.length, page.errors.join('\n')); });
await page.context().close();
}

// ─── Voice cleanup, merge, video ──────────────────────────────────────────────

if (run('dark')) {
page = await newPage({ theme: 'dark' });

await step('voice cleanup dialog: 30 Hz rumble removed, normalized to −1 dB (numpy FFT)', async () => {
  await openFile(page, 'voice.wav');
  await page.click('.menubar-item:has-text("Effects")');
  await page.click('.menu-item:has-text("Voice cleanup")');
  await page.click('.dialog .btn.primary');
  const fx = await page.evaluate(() => window.audioStudio.state.active.effects);
  assert(fx.highPassHz === 80 && fx.compressor && fx.normalizePeakDb === -1, JSON.stringify(fx));
  const file = await exportVia(page, 'wav16', 'out-voice');
  const r = verify('wav-voice', file, 20);
  await page.screenshot({ path: path.join(OUT, 'shot-doc-dark.png') });
  return { rumble: `${r.ratio_30_to_220_db} dB vs voice`, peak: r.peak_db };
});

await step('remove silence cuts the 1 s pause', async () => {
  await page.click('.menubar-item:has-text("Effects")');
  await page.click('.menu-item:has-text("Remove silence")');
  await page.waitForSelector('.dialog');
  const note = await page.textContent('.dialog .peak-note');
  await page.click('.dialog .btn.primary');
  const d = await doc(page);
  assert(d.duration < 3.4 && d.duration > 2, `duration ${d.duration}`);
  return `${note.trim()} → ${d.duration.toFixed(2)} s`;
});

await step('merge two files with a 0.5 s crossfade (order and length checked)', async () => {
  await page.click('.menubar-item:has-text("File")');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.menu-item:has-text("Merge files")')]);
  await chooser.setFiles([path.join(OUT, 'a.wav'), path.join(OUT, 'b.wav')]);
  await page.waitForSelector('.dialog .merge-row');
  await page.locator('.dialog input.slider').fill('0.5');
  await page.locator('.dialog .segmented button').nth(1).click();
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => window.audioStudio.state.active?.name === 'Merged audio' && window.audioStudio.state.active.clips.length === 2, null, { timeout: 15000 });
  const d = await doc(page);
  assert(Math.abs(d.duration - 4.5) < 1e-6 && d.clips === 2, JSON.stringify(d));
  const file = await exportVia(page, 'wav16', 'out-merge');
  const r = verify('wav-merge', file, 4.5);
  return `${r.duration} s`;
});

await step('extract audio from an MP4 and save it as WAV (1 kHz, 3 s, 48 kHz)', async () => {
  await page.click('.menubar-item:has-text("File")');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.menu-item:has-text("Extract audio from video")')]);
  await chooser.setFiles(path.join(OUT, 'clip.mp4'));
  await page.waitForSelector('.dialog .fmt-types', { timeout: 15000 });
  await chooseFormat(page, 'wav16');
  await page.locator('.dialog .field input.input').last().fill('out-video');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.dialog .btn.primary')]);
  const file = path.join(OUT, await dl.suggestedFilename());
  await dl.saveAs(file);
  const d = await doc(page);
  const r = verify('wav-freq', file, 1000, 3, d.sampleRate, d.channels);
  return { hz: r.dominant_hz, rate: d.sampleRate };
});

await step('export dialog shows live size estimates for every format', async () => {
  await page.keyboard.press('Control+Shift+S');
  const sizes = await page.locator('.dialog .choice-size b').allTextContents();
  await page.keyboard.press('Escape');
  assert(sizes.length >= 11 && sizes.every(s => /\d/.test(s)), sizes.join(', '));
  return sizes.join(' | ');
});

await step('no console errors (dark theme flows)', async () => { assert(!page.errors.length, page.errors.join('\n')); });
await page.context().close();
}

// ─── Projects, unsaved work, noise, speed and pitch, more formats ─────────────

if (run('work')) {
page = await newPage();
const mix = () => page.evaluate(async () => { const a = window.audioStudio, b = await a.engine.renderMix(a.state.active), x = b.getChannelData(0); let h = 0; for (let i = 0; i < x.length; i++) h = (h * 31 + Math.round(x[i] * 1e6)) | 0; return [b.length, h]; });
const same = (a, b) => assert(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

await step('several tracks: Save suggests a project, which opens again exactly as it was', async () => {
  await openFile(page, 'sine.wav');
  await page.evaluate(async () => {
    const a = window.audioStudio, d = a.state.active, f = await (await fetch('tests/out/voice.wav')).blob();
    await a.importFiles([new File([f], 'voice.wav')], { at: 1 });
    d.change('x', () => { d.tracks[1].gain = -6; d.splitAt(2); d.clips[0].fadeInSec = 0.4; d.markers.push({ id: 'm1', timeSec: 2, label: 'Here' }); });
  });
  const before = await mix();
  await page.keyboard.press('Control+s');
  await page.waitForSelector('.dialog .fmt-types');
  assert(await page.locator('.dialog input[value="project"]').isChecked(), 'project not suggested');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.dialog .btn.primary')]);
  const file = path.join(OUT, 'out-mix.audioproj');
  await dl.saveAs(file);
  assert(dl.suggestedFilename() === 'sine.audioproj', dl.suggestedFilename());
  assert(!(await page.evaluate(() => window.audioStudio.state.active.dirty)), 'still unsaved');
  await page.evaluate(() => window.audioStudio.state.active.dispatchEvent(new CustomEvent('saved')));
  await openFile(page, 'out-mix.audioproj');
  same(before, await mix());
  const d = await page.evaluate(() => { const x = window.audioStudio.state.active; return [x.tracks.length, x.clips.length, x.markers[0].label, x.name]; });
  same(d, [2, await page.evaluate(() => window.audioStudio.state.docs[0].clips.length), 'Here', 'out-mix.audioproj']);
  // An MP3 made from it is a copy; the project stays a project
  await exportVia(page, 'mp3-128', 'out-copy');
  assert(await page.evaluate(() => window.audioStudio.state.active.format) === 'audioproj', 'became an MP3');
});

await step('unsaved work comes back after the window was closed, and only then', async () => {
  await page.evaluate(async () => { const a = window.audioStudio, d = a.state.active; d.change('x', () => { d.clips[0].gain = -3; }); await a.kept.now(d); });
  const before = await mix();
  const other = await page.context().newPage();
  await other.goto(URL_); await other.waitForSelector('.start-card');
  assert(await other.locator('.start-lost').count() === 0, 'offered while it is still open');
  await other.close();
  page.on('dialog', d => d.accept());
  await page.reload(); await page.waitForSelector('.start-lost .recent');
  await page.click('.start-lost .recent');
  await page.waitForFunction(() => window.audioStudio.state.active?.dirty);
  same(before, await mix());
  await page.evaluate(() => window.audioStudio.state.active.markSaved());
  await page.waitForTimeout(300);
  await page.reload(); await page.waitForSelector('.start-card');
  await page.waitForTimeout(200);
  assert(await page.locator('.start-lost').count() === 0, 'offered after it was saved');
});

await step('remove noise: the pauses get quiet, the tone stays (numpy)', async () => {
  await openFile(page, 'sine.wav');
  // A tone that comes and goes, in noise
  await page.evaluate(() => {
    const a = window.audioStudio, sr = 44100, b = a.ops.makeBuffer(1, sr * 6, sr), x = b.getChannelData(0); let seed = 1;
    for (let i = 0; i < x.length; i++) { seed = (seed * 16807) % 2147483647; x[i] = (seed / 1073741823.5 - 1) * 0.02 + (i / sr % 2 < 1 ? 0.3 * Math.sin(i / sr * 2 * Math.PI * 440) : 0); }
    a.state.active.change('x', () => { const d = a.state.active; d.clips = []; d.newClip(d.tracks[0].id, d.addSource(b, 'noisy'), 0); });
  });
  await page.click('.inspector button:has-text("Remove noise")');
  await page.click('.dialog button:has-text("After")');
  await page.waitForSelector('.dialog .btn[aria-pressed="true"]:has-text("After")');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => window.audioStudio.state.active.undoStack.at(-1).label === 'Remove noise');
  const r = await page.evaluate(() => { const d = window.audioStudio.state.active, x = d.source(d.clips[0].sourceId).buffer.getChannelData(0), rms = (a, b) => { let s = 0; for (let i = a * 44100 | 0; i < b * 44100; i++) s += x[i] ** 2; return 10 * Math.log10(s / ((b - a) * 44100)); }; return { tone: rms(2.2, 2.8), pause: rms(3.2, 3.8) }; });
  assert(Math.abs(r.tone - -13.5) < 1, `tone ${r.tone}`); assert(r.pause < -50, `pause ${r.pause}`);
  return r;
});

await step('slower with the same pitch, then three semitones up; clips, gaps and markers move along', async () => {
  await openFile(page, 'sine.wav');
  await page.evaluate(() => { const d = window.audioStudio.state.active; d.change('x', () => { d.splitAt(2); d.markers.push({ id: 'a', timeSec: 3, label: '' }); }); });
  await page.locator('.inspector input[data-key="speed"]').fill('80');
  await page.click('.insp-sec:has(input[data-key="speed"]) .btn.block');
  await page.waitForFunction(() => window.audioStudio.state.active.duration > 7);
  const d = await page.evaluate(() => { const x = window.audioStudio.state.active; return { dur: x.duration, second: x.clips[1].startSec, mark: x.markers[0].timeSec }; });
  assert(Math.abs(d.dur - 7.5) < 0.01 && Math.abs(d.second - 2.5) < 0.001 && Math.abs(d.mark - 3.75) < 0.001, JSON.stringify(d));
  const slow = verify('wav-freq', await exportVia(page, 'wav16', 'out-slow'), 440, 7.5, 44100, 2).dominant_hz;
  await page.evaluate(() => window.audioStudio.actions.setSound({ pitch: 3 }));
  const high = verify('wav-freq', await exportVia(page, 'wav16', 'out-high'), 440 * 2 ** 0.25, 7.5, 44100, 2).dominant_hz;
  return { slow, high };
});

await step('M4A, OGG and FLAC files (ffprobe), FLAC exact to the last bit', async () => {
  await openFile(page, 'sine.wav');
  const out = {};
  for (const [id, codec, rate] of [['m4a-192', 'aac', 44100], ['ogg-128', 'opus', 48000], ['flac16', 'flac', 44100], ['flac24', 'flac', 44100]]) {
    const r = verify('codec', await exportVia(page, id, `out-${id}`), codec, rate, 6);
    out[id] = r.duration;
  }
  const wav = await exportVia(page, 'wav16', 'out-same');
  verify('same-pcm', wav, path.join(OUT, 'out-flac16.flac'));
  return out;
});

await step('no console errors (projects and new tools)', async () => { assert(!page.errors.length, page.errors.join('\n')); });
await page.context().close();
}

// ─── Phone ────────────────────────────────────────────────────────────────────

if (run('phone')) {
page = await newPage({ mobile: true });

await step('phone: hamburger menu drills down in place, drawer and bottom sheet', async () => {
  await page.screenshot({ path: path.join(OUT, 'shot-phone-start.png') });
  await openFile(page, 'sine.wav');
  assert(await page.evaluate(() => document.body.classList.contains('mobile')), 'no body.mobile');
  await page.tap('#menuBtn');
  await page.tap('.menu-item:has-text("Edit")');
  assert(await page.locator('.menu .menu-back').count() === 1, 'no back row');
  await page.tap('.menu .menu-back');
  await page.waitForTimeout(100);
  assert(await page.locator('.menu .menu-item:has-text("View")').count() === 1, 'back did not return to the top menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  assert(await page.locator('.menu').count() === 0, 'Escape did not close the menu');
  await page.tap('.tb-btn[data-id="sidebar"]');
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => document.body.classList.contains('side-open')), 'drawer closed');
  await page.screenshot({ path: path.join(OUT, 'shot-phone-drawer.png') });
  await page.tap('#mBackdrop', { position: { x: 380, y: 400 } });
  await page.tap('.tb-btn[data-id="inspector"]');
  await page.waitForTimeout(300);
  const h = await page.evaluate(() => { const r = document.querySelector('#inspector').getBoundingClientRect(); return r.height / innerHeight; });
  assert(h <= 0.63, `sheet height ${h}`);
  await page.screenshot({ path: path.join(OUT, 'shot-phone-sheet.png') });
  await page.tap('#mBackdrop', { position: { x: 200, y: 150 } });
  const fs16 = await page.evaluate(() => getComputedStyle(document.querySelector('.inspector input.time-in')).fontSize);
  assert(fs16 === '16px' || parseFloat(fs16) >= 14, `input font ${fs16}`);
});

await step('phone: touch-drag the trim handle and pinch zoom (CDP touch events)', async () => {
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
  // select the clip with a tap on the title bar, then drag its right edge to 4 s
  const hb = await at(page, 2, 0, 'header');
  await touch('touchStart', [hb]); await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const e = await at(page, 6);
  const to = await at(page, 4);
  await touch('touchStart', [{ x: e.x - 3, y: e.y }]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: e.x - 3 + (to.x - e.x) * i / 8, y: e.y }]);
  await touch('touchEnd', []);
  await page.waitForTimeout(100);
  const d = await doc(page);
  assert(Math.abs(d.duration - 4) < 0.15, `trim by touch → ${d.duration}`);
  const before = await page.evaluate(() => window.audioStudio.timeline.pps);
  const c = await at(page, 1, 0);
  await touch('touchStart', [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }]);
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: c.x - 30 - i * 12, y: c.y }, { x: c.x + 30 + i * 12, y: c.y }]);
  await touch('touchEnd', []);
  const after = await page.evaluate(() => window.audioStudio.timeline.pps);
  assert(after > before * 1.5, `pinch ${before} → ${after}`);
  await page.screenshot({ path: path.join(OUT, 'shot-phone-doc.png') });
  return { duration: d.duration.toFixed(2), zoom: `${(after / before).toFixed(1)}×` };
});

await step('no console errors (phone)', async () => { assert(!page.errors.length, page.errors.join('\n')); });
await page.context().close();
}

// ─── All languages: every menu, submenu, dialog and panel state ──────────────

async function exerciseUi(page) {
  await page.waitForTimeout(150);
  await openFile(page, 'sine.wav');
  const items = await page.locator('.menubar-item').count();
  for (let i = 0; i < items; i++) {
    await page.locator('.menubar-item').nth(i).dispatchEvent('pointerdown');
    const subs = await page.locator('.menu .menu-item:has(.mi-key svg)').count();
    for (let j = 0; j < subs; j++) { await page.locator('.menu .menu-item:has(.mi-key svg)').nth(j).hover(); }
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 300);
  }
  const dialogs = ['export', 'merge-skip', 'normalize', 'fade', 'voice', 'noise', 'speed', 'silence', 'tone', 'insertSilence', 'properties', 'splitMarkers'];
  for (const d of dialogs) {
    if (d === 'merge-skip') continue;
    await page.evaluate(n => { window.audioStudio.actions.run(n); }, d);
    await page.waitForTimeout(250);
    if (await page.locator('.dialog').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  }
  // Inspector states: range, clip, tools; sidebar tabs; context menus; help
  await page.evaluate(() => { const s = window.audioStudio; s.state.active.selection = { startSec: 1, endSec: 2 }; s.inspector.render(); });
  await page.evaluate(() => { const s = window.audioStudio; s.select(s.state.active.tracks[0].id, s.state.active.clips[0].id); });
  for (const tool of ['split', 'hand', 'select']) await page.evaluate(n => window.audioStudio.setTool(n), tool);
  await page.evaluate(() => { window.audioStudio.select(null); window.audioStudio.inspector.render(); });
  for (const tab of ['tracks', 'markers', 'info']) { await page.click(`.rail-btn[data-tab="${tab}"]`); await page.waitForTimeout(150); }
  const p = await at(page, 1.5);
  await page.mouse.click(p.x, p.y, { button: 'right' }); await page.keyboard.press('Escape');
  await page.mouse.click(p.x, p.y + 400, { button: 'right' }); await page.keyboard.press('Escape');
  await page.locator('.track-head').first().click({ button: 'right' }); await page.keyboard.press('Escape');
  await page.keyboard.press('?'); await page.waitForTimeout(100); await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelectorAll('[data-tip]').forEach(n => n.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))));
  await page.click('.menubar-item:has-text("Help"), .menubar-item >> nth=6').catch(() => {});
  await page.locator('.menu .menu-item').last().click().catch(() => {});
  await page.keyboard.press('Escape');
}

if (run('lang')) for (const lang of ['de', 'fr', 'es', 'cs', 'pl', 'en']) {
  await step(`language ${lang}: zero missing strings`, async () => {
    const pg = await newPage({ lang });
    await exerciseUi(pg);
    // tooltips are translated on show; make t() see every data-tip and the empty-state text
    const missing = await pg.evaluate(async () => {
      const { t } = await import('./js/i18n.js');
      document.querySelectorAll('[data-tip]').forEach(n => t(n.dataset.tip));
      return window.__missingStrings();
    });
    if (lang === 'de') await pg.screenshot({ path: path.join(OUT, 'shot-de.png') });
    const errs = pg.errors;
    await pg.context().close();
    assert(!missing.length, `${missing.length} missing: ${JSON.stringify(missing.slice(0, 60))}`);
    assert(!errs.length, errs.join('\n'));
  });
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
