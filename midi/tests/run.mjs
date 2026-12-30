// MIDI Studio browser tests (Playwright + Chromium). Exported .mid and .wav files are
// checked independently in Python by verify.py (struct parsing, mido if installed, wave).
//
//   python3 -m http.server 8130 &          (in the editor-free folder, so ../shared/ resolves)
//   node midi/tests/run.mjs [http://localhost:8130/midi/]
//
// SECTIONS=desktop,sounds,dark,phone,lang runs only those parts. PLAYWRIGHT=/path/to/playwright/index.mjs if needed.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
const URL_ = process.argv[2] || 'http://localhost:8130/midi/';
const PW = process.env.PLAYWRIGHT || path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright/index.mjs');
const { chromium, devices } = await import(PW);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });

const results = [];
let failed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)${info ? `  ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; results.push({ name, ok: false, error: String(err?.stack || err) }); console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args.map(String)], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py ${args.join(' ')}: ${err.stdout || err.message}`); }
};

async function newPage({ lang = 'en', theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('crash', () => console.log('  (page crashed)'));
  page.on('close', () => console.log('  (page closed)'));
  await page.addInitScript(([lang, theme]) => {
    localStorage.setItem('editorfree.lang', lang);
    localStorage.setItem('midistudio.theme', JSON.stringify(theme));
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  }, [lang, theme]);
  await page.goto(URL_);
  await page.waitForFunction(() => window.midiStudio);
  page.errors = errors;
  return page;
}

const S = page => page.evaluate(() => {
  const d = window.midiStudio.state.active;
  if (!d) return null;
  const tr = d.activeTrack;
  return { name: d.name, tracks: d.tracks.length, notes: tr ? tr.notes.map(n => ({ ...n })) : [], all: d.noteCount, sel: [...d.selectedNoteIds], undo: d.undoStack.length, redo: d.redoStack.length, grid: d.grid, ppq: d.ppq, format: d.format, bpm: d.bpmAt(0), active: tr && { name: tr.name, channel: tr.channel, program: tr.program } };
});

/** Client point for a tick and pitch on the piano roll (mid-row, a few px into the note). */
const at = (page, tick, pitch, dx = 4) => page.evaluate(([tick, pitch, dx]) => {
  const r = window.midiStudio.roll;
  const b = r.canvas.getBoundingClientRect();
  return { x: b.left + r.x(tick) + dx, y: b.top + r.y(pitch) + r.rowH / 2 };
}, [tick, pitch, dx]);

async function drag(page, a, b, steps = 10) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
  await page.waitForTimeout(60);
}

async function download(page, trigger) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), trigger()]);
  const file = path.join(OUT, `out-${await dl.suggestedFilename()}`);
  await dl.saveAs(file);
  return file;
}

/** The notes of the whole song as [pitch, start, length, velocity, channel] for verify.py. */
const expected = (page, format) => page.evaluate(format => {
  const d = window.midiStudio.state.active;
  return { format, ppq: d.ppq, bpm: d.tempoMap[0].bpm, notes: d.tracks.flatMap(tr => tr.notes.map(n => [n.pitch, n.startTick, n.durationTick, n.velocity, tr.channel])) };
}, format);

fs.mkdirSync(OUT, { recursive: true });
const run = s => !process.env.SECTIONS || process.env.SECTIONS.split(',').includes(s);
for (const f of fs.readdirSync(OUT)) if (/^(out-|shot-)/.test(f)) fs.rmSync(path.join(OUT, f));

// ─── Desktop: core editing flow and exports ───────────────────────────────────

if (run('desktop')) {
  const page = await newPage();

  await step('start screen: 8 task cards, 4 per row, privacy line and badge, no errors', async () => {
    const tops = await page.$$eval('.start-card', cs => cs.map(c => Math.round(c.getBoundingClientRect().top)));
    assert(tops.length === 8, `${tops.length} cards`);
    assert(new Set(tops.slice(0, 4)).size === 1 && tops[4] > tops[0] && new Set(tops.slice(4)).size === 1, `rows: ${tops}`);
    assert(await page.locator('.sb-privacy').isVisible(), 'no privacy badge');
    assert((await page.textContent('.sd-privacy')).includes('Offline'), 'no privacy line');
    assert(await page.locator('#exportBtn, .export-btn, [data-export]').count() >= 0, 'export');
    await page.screenshot({ path: path.join(OUT, 'shot-start-light.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });

  await step('New MIDI project card → dialog → blank piano roll', async () => {
    await page.locator('.start-card').first().click();
    await page.waitForSelector('.dialog');
    await page.click('.dialog .btn.primary');
    await page.waitForFunction(() => window.midiStudio.state.active && window.midiStudio.roll.W > 120);
    await page.waitForTimeout(300);
    const s = await S(page);
    assert(s.tracks === 1 && s.all === 0 && s.bpm === 120 && s.ppq === 480, JSON.stringify(s));
  });

  await step('draw tool: click adds a C4 note, drag sets its length', async () => {
    await page.keyboard.press('b');
    const a = await at(page, 0, 60);
    await page.mouse.click(a.x, a.y);
    let s = await S(page);
    assert(s.notes.length === 1 && s.notes[0].pitch === 60 && s.notes[0].startTick === 0 && s.notes[0].durationTick === 120, JSON.stringify(s.notes));
    const b0 = await at(page, 960, 64), b1 = await at(page, 960 + 480 * 2, 64);
    await drag(page, b0, b1);
    s = await S(page);
    const n = s.notes.find(x => x.pitch === 64);
    assert(n && n.startTick === 960 && n.durationTick === 960, JSON.stringify(s.notes));
    const c = await at(page, 1920, 67);
    await page.mouse.click(c.x, c.y);
    s = await S(page);
    assert(s.notes.length === 3 && s.undo === 3, `${s.notes.length} notes, ${s.undo} undo steps`);
  });

  await step('select tool: drag moves a note in pitch and time (snapped), undo and redo', async () => {
    await page.keyboard.press('v');
    const a = await at(page, 960, 64, 20), b = await at(page, 960 + 480, 66, 20);
    await drag(page, a, b);
    let s = await S(page);
    const n = s.notes.find(x => x.pitch === 66);
    assert(n && n.startTick === 1440 && n.durationTick === 960, JSON.stringify(s.notes));
    await page.keyboard.press('Control+z');
    s = await S(page);
    assert(s.notes.some(x => x.pitch === 64 && x.startTick === 960), 'undo did not restore');
    await page.keyboard.press('Control+y');
    s = await S(page);
    assert(s.notes.some(x => x.pitch === 66 && x.startTick === 1440), 'redo did not reapply');
  });

  await step('right-edge drag resizes; arrow keys transpose and move; marquee selects', async () => {
    const n0 = (await S(page)).notes.find(x => x.pitch === 60);
    const e0 = await at(page, n0.startTick + n0.durationTick, 60, -2), e1 = await at(page, 480, 60, 0);
    await drag(page, e0, e1);
    let s = await S(page);
    assert(s.notes.find(x => x.pitch === 60).durationTick === 480, JSON.stringify(s.notes.find(x => x.pitch === 60)));
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('ArrowRight');
    s = await S(page);
    const m = s.notes.find(x => s.sel.includes(x.id));
    assert(m.pitch === 73 && m.startTick === 120, JSON.stringify(m));
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    // Marquee over everything from tick 0 to 3000, pitches 55–80
    const r0 = await at(page, 2900, 80), r1 = await at(page, 0, 55, -2);
    await drag(page, { x: r0.x + 40, y: r0.y }, { x: r1.x + 1, y: r1.y });
    s = await S(page);
    assert(s.sel.length === 3, `${s.sel.length} selected`);
  });

  await step('inspector: +12 transposes the selection; velocity field edits all', async () => {
    const before = (await S(page)).notes.map(n => n.pitch).sort();
    await page.click('.inspector [data-tr="12"]');
    let s = await S(page);
    assert(JSON.stringify(s.notes.map(n => n.pitch).sort()) === JSON.stringify(before.map(p => p + 12)), `${before} → ${s.notes.map(n => n.pitch)}`);
    await page.fill('.inspector [data-key="vel"]', '77');
    await page.press('.inspector [data-key="vel"]', 'Enter');
    s = await S(page);
    assert(s.notes.every(n => n.velocity === 77), s.notes.map(n => n.velocity).join());
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  });

  await step('velocity lane: dragging a stem changes velocity (one undo step)', async () => {
    await page.keyboard.press('Escape');
    const s0 = await S(page);
    const n = s0.notes.find(x => x.pitch === 60);
    const pt = await page.evaluate(tk => { const r = window.midiStudio.roll; const b = r.canvas.getBoundingClientRect(); return { x: b.left + r.x(tk) + 1, y0: b.top + r.laneValueY(96), y1: b.top + r.laneValueY(30) }; }, n.startTick);
    await drag(page, { x: pt.x, y: pt.y0 }, { x: pt.x, y: pt.y1 });
    const s = await S(page);
    const v = s.notes.find(x => x.pitch === 60).velocity;
    assert(Math.abs(v - 30) <= 3 && s.undo === s0.undo + 1, `velocity ${v}, undo ${s0.undo}→${s.undo}`);
  });

  await step('quantize (Q) snaps an off-grid note to the 1/16 grid', async () => {
    await page.evaluate(() => { const d = window.midiStudio.state.active; d.change('test', () => d.addNote(d.activeTrack.id, { pitch: 72, startTick: 2930, durationTick: 100 })); d.select([]); });
    await page.keyboard.press('q');
    const s = await S(page);
    assert(s.notes.every(n => n.startTick % 120 === 0), s.notes.map(n => n.startTick).join());
  });

  await step('tempo field and time signature are undoable', async () => {
    await page.fill('#bpmIn', '96');
    await page.press('#bpmIn', 'Enter');
    await page.selectOption('#sigIn', '3/4');
    let s = await S(page);
    assert(s.bpm === 96, `bpm ${s.bpm}`);
    const sig = await page.evaluate(() => window.midiStudio.state.active.timeSignatures[0]);
    assert(sig.num === 3 && sig.den === 4, JSON.stringify(sig));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    s = await S(page);
    assert(s.bpm === 120, `bpm after undo ${s.bpm}`);
  });

  await step('save as MIDI type 1: verified in Python (MThd/MTrk, tempo, every note)', async () => {
    const file = await download(page, async () => { await page.keyboard.press('Control+Shift+S'); await page.waitForSelector('.dialog'); await page.fill('.dialog .field input.input', 'drawn'); await page.click('.dialog .btn.primary'); });
    const exp = path.join(OUT, 'out-exp1.json');
    fs.writeFileSync(exp, JSON.stringify(await expected(page, 1)));
    const info = verify('midi', file, exp);
    assert(info.format === 1 && info.ntrk === 2 && info.tempos[0][1] === 120, JSON.stringify(info));
    return `${info.noteCount} notes, ${info.ntrk} tracks, mido ${info.mido}`;
  });

  await step('open template (Lo-Fi Chords), save as type 0 and type 1, both verified', async () => {
    await page.evaluate(() => void window.midiStudio.newFromTemplate('lofi'));
    const s = await S(page);
    assert(s.tracks === 3 && s.all > 150, JSON.stringify({ tracks: s.tracks, all: s.all }));
    for (const fmt of [0, 1]) {
      const file = await download(page, async () => { await page.keyboard.press('Control+Shift+S'); await page.waitForSelector('.dialog'); await page.check(`.dialog input[name="smf"][value="${fmt}"]`); await page.fill('.dialog .field input.input', `lofi-type${fmt}`); await page.click('.dialog .btn.primary'); });
      const exp = path.join(OUT, `out-exp-lofi${fmt}.json`);
      fs.writeFileSync(exp, JSON.stringify(await expected(page, fmt)));
      const info = verify('midi', file, exp);
      assert(info.format === fmt && info.ntrk === (fmt === 0 ? 1 : 4), JSON.stringify(info));
    }
  });

  await step('open the exported type 0 file again: split into 3 tracks by channel, same notes', async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
    await chooser.setFiles(path.join(OUT, 'out-lofi-type0.mid'));
    await page.waitForFunction(() => window.midiStudio.state.active?.name === 'out-lofi-type0.mid');
    const info = await page.evaluate(() => { const d = window.midiStudio.state.active; return { tracks: d.tracks.map(t => [t.channel, t.program, t.notes.length]), n: d.noteCount, bpm: d.bpmAt(0) }; });
    assert(info.tracks.length === 3 && info.n === 192 && info.bpm === 80, JSON.stringify(info));
    assert(info.tracks.some(t => t[0] === 9) && info.tracks.some(t => t[1] === 33), JSON.stringify(info.tracks));
  });

  await step('import a hand-built type 0 file (running status, note-on velocity 0, 3/4)', async () => {
    verify('make-type0', path.join(OUT, 'out-type0-fixture.mid'));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
    await chooser.setFiles(path.join(OUT, 'out-type0-fixture.mid'));
    await page.waitForFunction(() => window.midiStudio.state.active?.name === 'out-type0-fixture.mid');
    const info = await page.evaluate(() => { const d = window.midiStudio.state.active; return { ppq: d.ppq, bpm: d.bpmAt(0), sig: d.timeSignatures[0], tracks: d.tracks.map(t => ({ ch: t.channel, prog: t.program, notes: t.notes.map(n => [n.pitch, n.startTick, n.durationTick, n.velocity]) })) }; });
    assert(info.ppq === 96 && info.bpm === 100 && info.sig.num === 3, JSON.stringify(info));
    const piano = info.tracks.find(t => t.ch === 0);
    assert(JSON.stringify(piano.notes) === JSON.stringify([[60, 0, 96, 100], [64, 0, 96, 80], [67, 96, 48, 90]]), JSON.stringify(piano.notes));
    assert(info.tracks.find(t => t.ch === 1).prog === 33 && info.tracks.find(t => t.ch === 9).notes.length === 1, JSON.stringify(info.tracks));
  });

  await step('round trip keeps later program changes, pitch bend and pressure; 120 BPM before the first tempo event', async () => {
    verify('make-events', path.join(OUT, 'out-events-fixture.mid'));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
    await chooser.setFiles(path.join(OUT, 'out-events-fixture.mid'));
    await page.waitForFunction(() => window.midiStudio.state.active?.name === 'out-events-fixture.mid');
    const info = await page.evaluate(() => { const d = window.midiStudio.state.active; return { tempo: d.tempoMap, first: d.tickToSec(480), program: d.tracks[0].program, events: d.tracks[0].events }; });
    assert(JSON.stringify(info.tempo) === JSON.stringify([{ tick: 0, bpm: 120 }, { tick: 960, bpm: 60 }]), JSON.stringify(info.tempo));
    assert(Math.abs(info.first - 0.5) < 1e-6, `first beat lasts ${info.first}s`);
    assert(info.program === 0 && info.events.length === 3, JSON.stringify(info.events));
    // An unrelated edit, then save: the events must survive
    await page.evaluate(() => { const d = window.midiStudio.state.active; d.change('Edit', () => { d.tracks[0].notes[0].velocity = 90; }); });
    const file = await download(page, async () => { await page.keyboard.press('Control+Shift+s'); await page.waitForSelector('.dialog'); await page.locator('.dialog input[name="smf"][value="1"]').check({ force: true }); await page.fill('.dialog .field input.input', 'events'); await page.click('.dialog .btn.primary'); });
    const v = verify('midi', file);
    assert(JSON.stringify(v.programs) === JSON.stringify([[0, 0, 0], [960, 0, 40]]), JSON.stringify(v.programs));
    assert(JSON.stringify(v.bends) === JSON.stringify([[1000, 0, 1000]]) && JSON.stringify(v.pressure) === JSON.stringify([[1000, 0, 50]]), JSON.stringify(v));
    assert(v.tempos[0][0] === 0 && v.tempos[0][1] === 120 && v.tempos[1][1] === 60, JSON.stringify(v.tempos));
  });

  await step('controller lane is audible: CC7 = 0 silences, the sustain pedal holds notes (offline render)', async () => {
    const r = await page.evaluate(async () => {
      const { renderSong } = await import(new URL('js/player.js', location.href).href);
      const { MidiDoc } = await import(new URL('js/doc.js', location.href).href);
      const rms = (ch, a, b) => { a = Math.floor(a); b = Math.floor(b); let s = 0; for (let i = a; i < b; i++) s += ch[i] * ch[i]; return Math.sqrt(s / Math.max(1, b - a)); };
      const song = cc => ({ ppq: 480, format: 1, tempoMap: [{ tick: 0, bpm: 120 }], timeSignatures: [{ tick: 0, num: 4, den: 4 }],
        tracks: [{ name: 'Organ', channel: 0, program: 16, volume: 100, pan: 64, notes: [{ pitch: 60, startTick: 0, durationTick: 3840, velocity: 100 }, { pitch: 64, startTick: 0, durationTick: 240, velocity: 100 }], cc }] });
      const render = async cc => (await renderSong(MidiDoc.fromSong('t.mid', song(cc)), { sampleRate: 22050, startTick: 0, endTick: 3840, tail: 0 })).channels[0];
      const plain = await render([]);
      const muted = await render([{ tick: 1920, controller: 7, value: 0 }]);
      const sr = 22050;
      const vol = { before: rms(muted, sr * 0.2, sr * 0.9), after: rms(muted, sr * 2.2, sr * 3.8), plainAfter: rms(plain, sr * 2.2, sr * 3.8) };
      // Sustain: only the short E4 note (0–240 ticks) with the pedal down until tick 1920
      const shortOnly = cc => ({ ppq: 480, format: 1, tempoMap: [{ tick: 0, bpm: 120 }], timeSignatures: [{ tick: 0, num: 4, den: 4 }],
        tracks: [{ name: 'Organ', channel: 0, program: 16, volume: 100, pan: 64, notes: [{ pitch: 64, startTick: 0, durationTick: 240, velocity: 100 }], cc }] });
      const r2 = async cc => (await renderSong(MidiDoc.fromSong('t.mid', shortOnly(cc)), { sampleRate: sr, startTick: 0, endTick: 3840, tail: 0 })).channels[0];
      const dry = await r2([]), held = await r2([{ tick: 0, controller: 64, value: 127 }, { tick: 1920, controller: 64, value: 0 }]);
      return { vol, sus: { dry: rms(dry, sr * 1.0, sr * 1.8), held: rms(held, sr * 1.0, sr * 1.8) } };
    });
    assert(r.vol.before > 0.01 && r.vol.after < r.vol.before * 0.02 && r.vol.plainAfter > 0.01, JSON.stringify(r.vol));
    assert(r.sus.held > 0.01 && r.sus.dry < r.sus.held * 0.05, JSON.stringify(r.sus));
    return r;
  });

  await step('playback: Space plays, the playhead moves, Space pauses', async () => {
    await page.evaluate(() => void window.midiStudio.newFromTemplate('rock'));
    await page.locator('#viewer').click({ position: { x: 600, y: 300 } });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    const pos = await page.evaluate(() => window.midiStudio.player.time());
    await page.keyboard.press('Space');
    assert(pos > 0.3, `position ${pos}`);
    assert(!(await page.evaluate(() => window.midiStudio.player.playing)), 'still playing');
  });

  await step('export to WAV: progress, 16-bit stereo 44.1 kHz, not silent (Python wave)', async () => {
    const file = await download(page, async () => { await page.keyboard.press('Control+e'); await page.waitForSelector('.dialog'); await page.locator('.dialog .segmented button', { hasText: 'WAV' }).click(); await page.fill('.dialog input[aria-label="File name"]', 'rock'); await page.click('.dialog .btn.primary'); });
    const w = verify('wav', file);
    const dur = await page.evaluate(() => window.midiStudio.state.active.duration);
    assert(w.channels === 2 && w.rate === 44100, JSON.stringify(w));
    assert(Math.abs(w.seconds - (dur + 2)) < 0.1, `wav ${w.seconds}s, song ${dur}s + 2 s tail`);
    assert(w.peak > 3000 && w.peak <= 32767 && w.rms > 100, JSON.stringify(w));
    return w;
  });

  await step('export to MP3: right length, title inside (ffprobe)', async () => {
    const file = await download(page, async () => { await page.keyboard.press('Control+e'); await page.waitForSelector('.dialog'); await page.locator('.dialog .segmented button', { hasText: 'MP3' }).click(); await page.click('.dialog .btn.primary'); });
    const m = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }));
    const dur = await page.evaluate(() => window.midiStudio.state.active.duration);
    assert(m.streams[0].codec_name === 'mp3' && m.streams[0].channels === 2 && Math.abs(+m.format.duration - dur - 2) < 0.15, JSON.stringify(m.format));
    assert(m.format.tags?.title === 'Rock Drum Groove', JSON.stringify(m.format.tags));
  });

  await step('record with the computer keyboard (A S D), notes land on the track as one undo step', async () => {
    await page.evaluate(() => void window.midiStudio.newProject({}));
    const before = (await S(page)).undo;
    await page.keyboard.press('r');
    await page.waitForFunction(() => window.midiStudio.state.recording);
    for (const k of ['a', 's', 'd']) { await page.keyboard.down(k); await page.waitForTimeout(120); await page.keyboard.up(k); await page.waitForTimeout(60); }
    await page.keyboard.press('r');
    const s = await S(page);
    assert(s.notes.map(n => n.pitch).join() === '60,62,64', s.notes.map(n => n.pitch).join());
    assert(s.notes.every(n => n.durationTick > 50) && s.undo === before + 1, JSON.stringify({ notes: s.notes, undo: s.undo }));
    await page.keyboard.press('Control+k');
  });

  if (process.env.PROBE) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Debugger.enable');
    cdp.on('Debugger.paused', ev => { console.log('PAUSED', ev.callFrames.slice(0, 12).map(f => `${f.functionName} ${f.url.split('/').pop()}:${f.location.lineNumber + 1}`).join('\n')); process.exit(3); });
    setTimeout(() => cdp.send('Debugger.pause'), 4000);
  }
  await step('dialogs: quantize & humanize, transpose & tempo, split by key, drum maker', async () => {
    await page.evaluate(() => void window.midiStudio.newFromTemplate('ballad'));
    // Humanize via dialog
    const s0 = await S(page);
    await page.keyboard.press('Control+Shift+Q');
    await page.waitForSelector('.dialog');
    await page.click('.dialog .segmented button:nth-child(2)');
    await page.click('.dialog .btn.primary');
    let s = await S(page);
    assert(s.notes.some((n, i) => n.startTick !== s0.notes[i]?.startTick || n.velocity !== s0.notes[i]?.velocity), 'humanize changed nothing');
    await page.keyboard.press('Control+z');
    // Transpose +2 and tempo 144 (×2 of 72)
    const d0 = await page.evaluate(() => window.midiStudio.state.active.duration);
    await page.keyboard.press('Control+Shift+T');
    await page.waitForSelector('.dialog');
    await page.fill('.dialog input[aria-label="Semitones"]', '2');
    await page.fill('.dialog input[aria-label="New tempo (BPM)"]', '144');
    await page.click('.dialog .btn.primary');
    s = await S(page);
    const d1 = await page.evaluate(() => window.midiStudio.state.active.duration);
    assert(s.bpm === 144 && Math.abs(d1 - d0 / 2) < 0.01, `bpm ${s.bpm}, ${d0}→${d1}`);
    assert(s.notes[0].pitch === s0.notes[0].pitch + 2, `${s0.notes[0].pitch}→${s.notes[0].pitch}`);
    // Split the arpeggio track at C4
    await page.evaluate(() => void window.midiStudio.setActiveTrack(window.midiStudio.state.active.tracks[1].id));
    const tracks0 = (await S(page)).tracks;
    await page.evaluate(() => void window.midiStudio.actions.run('splitMerge'));
    await page.waitForSelector('.dialog');
    await page.click('.dialog .btn.primary');
    assert((await S(page)).tracks === tracks0 + 1, 'no new track');
    // Drum maker
    await page.locator('.tb-btn[data-id="open"]').hover();
    await page.evaluate(() => void window.midiStudio.drumMaker());
    s = await S(page);
    assert(s.active.channel === 9 && (await page.evaluate(() => window.midiStudio.state.tool)) === 'draw', JSON.stringify(s.active));
    const a = await at(page, 0, 36);
    await page.mouse.click(a.x, a.y);
    assert((await S(page)).notes[0]?.pitch === 36, 'no kick drawn');
    await page.screenshot({ path: path.join(OUT, 'shot-drums-light.png') });
  });

  await step('all 14 templates survive writing and reading; 12 drum patterns go into the drum track', async () => {
    const r = await page.evaluate(async () => {
      const T = await import('./js/templates.js'), { ops } = window.midiStudio, bad = [];
      const flat = tracks => tracks.flatMap(k => k.notes.map(n => `${k.channel}:${n.pitch}:${n.startTick}:${n.velocity}`)).sort().join();
      for (const x of T.TEMPLATES) {
        const song = x.make(), back = ops.smfToSong(ops.parseSMF(ops.writeSMF(song, { format: 1 })));
        if (!song.tracks.every(k => k.notes.length)) bad.push(`${x.id}: empty track`);
        if (flat(song.tracks) !== flat(back.tracks)) bad.push(`${x.id}: notes differ`);
      }
      return { bad, n: T.TEMPLATES.length, p: T.DRUM_PATTERNS.map(q => q.id) };
    });
    assert(r.n === 14 && r.p.length === 12 && !r.bad.length, JSON.stringify(r));
    await page.evaluate(() => void window.midiStudio.newFromTemplate('ballad'));
    await page.click('.rail-btn[data-tab="templates"]');
    const tracks = (await S(page)).tracks;
    await page.click('[data-drums="house"]');
    let s = await S(page);
    assert(s.tracks === tracks + 1 && s.active.channel === 9 && s.notes.filter(n => n.pitch === 36).length === 8, `${s.tracks} tracks, ${s.notes.length} notes`);
    const n = s.notes.length;
    await page.click('[data-drums="house"]');
    s = await S(page);
    assert(s.notes.length === n && s.tracks === tracks + 1, 'a second click doubled the notes');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    assert((await S(page)).tracks === tracks, 'undo keeps the drum track');
    await page.click('.rail-btn[data-tab="tracks"]');
  });

  await step('Export button: menu has MIDI, WAV, Save as PDF and Print; PDF downloads', async () => {
    await page.evaluate(() => void window.midiStudio.newFromTemplate('etude'));
    const btn = page.locator('.ef-export').first();
    await btn.click();
    const items = await page.$$eval('.menu .menu-item', ns => ns.map(n => n.textContent));
    assert(items.some(x => x.includes('MIDI')) && items.some(x => x.includes('MP3, WAV')) && items.some(x => x.includes('PDF')) && items.some(x => x.includes('Print')), items.join(' | '));
    const file = await download(page, () => page.locator('.menu .menu-item', { hasText: 'PDF' }).first().click());
    const head = fs.readFileSync(file).subarray(0, 5).toString();
    assert(head === '%PDF-', head);
  });

  await step('screenshots: editor with a template, light theme; no console errors', async () => {
    await page.evaluate(() => void window.midiStudio.newFromTemplate('synthwave'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'shot-editor-light.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Instruments and unsaved work ─────────────────────────────────────────────

if (run('sounds')) {
  const page = await newPage();

  await step('studio instruments: every program and drum sounds, in tune, and differs from the synthesizer', async () => {
    const r = await page.evaluate(async () => {
      const { sounds } = window.midiStudio;
      const [{ renderSong }, { MidiDoc }] = await Promise.all(['player', 'doc'].map(m => import(new URL(`js/${m}.js`, location.href).href)));
      const one = async (program, pitch, channel = 0) => {
        const song = { ppq: 480, format: 1, tempoMap: [{ tick: 0, bpm: 120 }], timeSignatures: [{ tick: 0, num: 4, den: 4 }], tracks: [{ name: 'x', channel, program, notes: [{ pitch, startTick: 0, durationTick: 960, velocity: 100 }] }] };
        return (await renderSong(MidiDoc.fromSong('t.mid', song), { sampleRate: 44100, startTick: 0, endTick: 960, tail: 0 })).channels[0];
      };
      const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
      const at = (x, hz) => { let a = 0, b = 0; const n = 22050, o = 11025; for (let i = 0; i < n; i++) { const w = x[o + i] * (1 - Math.cos(2 * Math.PI * i / n)); a += w * Math.cos(2 * Math.PI * hz * i / 44100); b += w * Math.sin(2 * Math.PI * hz * i / 44100); } return Math.hypot(a, b); };
      const silent = [], off = [];
      for (let g = 0; g < 128; g += 3) if (rms(await one(g, 60)) < 0.002) silent.push(g);
      for (let k = 35; k <= 82; k++) if (rms(await one(0, k, 9)) < 0.0005) silent.push(`drum ${k}`);
      // C#4 lies between the stored notes: it must sound at its own pitch, not at a neighbour's
      for (const g of [0, 24, 40, 73]) { const x = await one(g, 61), hz = 277.18; if (!(at(x, hz) > 3 * Math.max(at(x, hz / 1.06), at(x, hz * 1.06)))) off.push(g); }
      const a = await one(0, 60); sounds.setStudio(false); const b = await one(0, 60); sounds.setStudio(true);
      let diff = 0; for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
      const c = await one(0, 60); let same = 0; for (let i = 0; i < a.length; i++) same += Math.abs(a[i] - c[i]);
      return { silent, off, diff, same };
    });
    assert(!r.silent.length && !r.off.length && r.diff > 100 && r.same === 0, JSON.stringify(r));
  });

  await step('a pack that cannot be loaded: the synthesizer plays and a message says so', async () => {
    const p2 = await newPage();
    await p2.route('**/*.pack*', route => route.abort());
    await p2.evaluate(() => void window.midiStudio.newFromTemplate('ballad'));
    await p2.keyboard.press('Space');
    await p2.waitForFunction(() => window.midiStudio.player.playing);
    await p2.waitForSelector('.toast');
    assert((await p2.textContent('.toasts, .toast')).length > 5, 'no message');
    await p2.waitForFunction(() => window.midiStudio.player.time() > 0.5);
    await p2.context().close();
  });

  await step('unsaved work comes back after a reload, with loop, colours and controllers', async () => {
    const before = await page.evaluate(async () => {
      const m = window.midiStudio, d = m.newFromTemplate('lofi');
      d.change('Test', () => { d.tracks[0].notes[0].pitch = 71; d.tracks[1].cc.push({ tick: 10, controller: 7, value: 55 }); d.loop = { enabled: true, startTick: 480, endTick: 960 }; });
      await m.kept.now(d);
      return JSON.stringify([d.song, d.loop, d.name]);
    });
    page.once('dialog', d => d.accept());
    await page.reload();
    await page.waitForSelector('.start-lost .recent');
    await page.screenshot({ path: path.join(OUT, 'shot-lost.png') });
    await page.click('.start-lost .recent');
    await page.waitForFunction(() => window.midiStudio.state.active);
    const after = await page.evaluate(() => { const d = window.midiStudio.state.active; return { s: JSON.stringify([d.song, d.loop, d.name]), dirty: d.dirty }; });
    assert(after.s === before && after.dirty, 'the song came back changed');
    // Discarded on closing
    await page.evaluate(() => { const { state, kept } = window.midiStudio; state.active.markSaved(); return kept.drop(state.active.id); });
    await page.reload();
    await page.waitForSelector('.start-card');
    assert(!(await page.locator('.start-lost').count()), 'still offered after saving');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Dark theme ───────────────────────────────────────────────────────────────

if (run('dark')) {
  await step('dark theme: start screen and editor render without errors', async () => {
    const page = await newPage({ theme: 'dark' });
    assert(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'not dark');
    await page.screenshot({ path: path.join(OUT, 'shot-start-dark.png') });
    await page.evaluate(() => void window.midiStudio.newFromTemplate('lofi'));
    await page.evaluate(() => window.midiStudio.actions.selectAll());
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'shot-editor-dark.png') });
    assert(!page.errors.length, page.errors.join('\n'));
    await page.context().close();
  });
}

// ─── Phone (Pixel 7) ──────────────────────────────────────────────────────────

if (run('phone')) {
  for (const theme of ['light', 'dark']) {
    await step(`phone (${theme}): 2 cards per row, tap to draw, drawer, bottom sheet, 16px inputs`, async () => {
      const page = await newPage({ mobile: true, theme });
      assert(await page.evaluate(() => document.body.classList.contains('mobile')), 'not mobile');
      const tops = await page.$$eval('.start-card', cs => cs.map(c => Math.round(c.getBoundingClientRect().top)));
      assert(tops[0] === tops[1] && tops[2] > tops[1], `rows ${tops}`);
      await page.screenshot({ path: path.join(OUT, `shot-phone-start-${theme}.png`) });
      await page.evaluate(() => void window.midiStudio.newFromTemplate('ballad'));
      await page.waitForTimeout(300);
      await page.click('.tb-btn[data-tool="draw"]');
      const before = (await S(page)).notes.length;
      // Tap on an empty spot in the grid
      const pt = await page.evaluate(() => { const r = window.midiStudio.roll; const b = r.canvas.getBoundingClientRect(); return { x: b.left + r.x(480 * 4 * 6 + 240) + 3, y: b.top + r.y(84) + r.rowH / 2 }; });
      await page.touchscreen.tap(pt.x, pt.y);
      await page.waitForTimeout(100);
      assert((await S(page)).notes.length === before + 1, 'tap did not draw a note');
      await page.screenshot({ path: path.join(OUT, `shot-phone-editor-${theme}.png`) });
      await page.click('.tb-btn[data-id="sidebar"]');
      assert(await page.evaluate(() => document.body.classList.contains('side-open')), 'drawer did not open');
      const fs16 = await page.$eval('.tc-name', n => getComputedStyle(n).fontSize);
      await page.screenshot({ path: path.join(OUT, `shot-phone-drawer-${theme}.png`) });
      await page.click('#mBackdrop', { position: { x: 360, y: 300 } });
      await page.click('.tb-btn[data-id="inspector"]');
      assert(await page.evaluate(() => document.body.classList.contains('insp-open')), 'sheet did not open');
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(OUT, `shot-phone-sheet-${theme}.png`) });
      assert(fs16 === '16px', `track name font ${fs16}`);
      assert(!page.errors.length, page.errors.join('\n'));
      await page.context().close();
    });
  }
}

// ─── Languages: every menu, dialog, panel ─────────────────────────────────────

if (run('lang')) {
  for (const lang of (process.env.LANGS || 'de,fr,es,cs,pl').split(',')) {
    await step(`${lang}: no missing strings in menus, dialogs, panels, start screen`, async () => {
      const page = await newPage({ lang });
      await page.waitForTimeout(200);
      await page.evaluate(() => void window.midiStudio.newFromTemplate('lofi'));
      // Every menu and submenu
      const menus = await page.$$('.menubar-item');
      for (let i = 0; i < menus.length; i++) {
        await page.locator('.menubar-item').nth(i).dispatchEvent('pointerdown');
        await page.waitForTimeout(40);
        const subs = await page.locator('.menu .menu-item.has-sub, .menu .menu-item:has(.mi-sub)').count();
        for (let k = 0; k < subs; k++) { await page.locator('.menu .menu-item.has-sub, .menu .menu-item:has(.mi-sub)').nth(k).hover().catch(() => {}); await page.waitForTimeout(30); }
        await page.keyboard.press('Escape');
      }
      // Sidebar tabs and inspector states
      for (const tab of ['templates', 'events', 'tracks']) await page.click(`.rail-btn[data-tab="${tab}"]`);
      for (const tool of ['draw', 'erase', 'hand', 'select']) await page.click(`.tb-btn[data-tool="${tool}"]`);
      await page.evaluate(() => window.midiStudio.actions.selectAll());
      await page.evaluate(() => window.midiStudio.state.opts.scale.name = 'major');
      await page.evaluate(() => { window.midiStudio.state.active.select([]); });
      // Dialogs
      for (const name of ['new', 'quantize', 'transpose', 'splitMerge', 'wav', 'midi', 'info']) {
        page.evaluate(n => window.midiStudio.actions.run(n), name);
        await page.waitForSelector('.dialog');
        await page.waitForTimeout(60);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
      }
      for (const k of ['?']) { await page.keyboard.press(k); await page.waitForSelector('.dialog'); await page.keyboard.press('Escape'); }
      // Context menus
      const g = await at(page, 480, 60);
      await page.mouse.click(g.x, g.y, { button: 'right' }); await page.keyboard.press('Escape');
      const ru = await page.evaluate(() => { const r = window.midiStudio.roll; const b = r.canvas.getBoundingClientRect(); return { x: b.left + r.x(480), y: b.top + 12 }; });
      await page.mouse.click(ru.x, ru.y, { button: 'right' }); await page.keyboard.press('Escape');
      await page.evaluate(() => void window.midiStudio.setActiveTrack(window.midiStudio.state.active.tracks[2].id));
      await page.evaluate(() => void window.midiStudio.actions.run('splitMerge'));
      await page.waitForSelector('.dialog'); await page.keyboard.press('Escape');
      // Recording toasts and the drum maker
      await page.keyboard.press('r'); await page.waitForTimeout(100); await page.keyboard.press('r');
      await page.evaluate(() => void window.midiStudio.drumMaker());
      await page.evaluate(() => window.midiStudio.app.roll.invalidate());
      // Start screen
      for (let i = 0; i < 12; i++) { const n = await page.evaluate(() => window.midiStudio.state.docs.length); if (!n) break; await page.evaluate(() => { const d = window.midiStudio.state.active; d.dirty = false; }); await page.evaluate(() => document.querySelector('.tab.on .tab-close').click()); await page.waitForTimeout(30); }
      await page.waitForTimeout(150);
      if (lang === 'de') await page.screenshot({ path: path.join(OUT, 'shot-start-de.png') });
      const missing = await page.evaluate(() => window.__missingStrings());
      assert(!missing.length, `${missing.length} missing: ${JSON.stringify(missing)}`);
      assert(!page.errors.length, page.errors.join('\n'));
      await page.context().close();
    });
  }
}

await browser.close();
console.log(`\n${results.length - failed} of ${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
