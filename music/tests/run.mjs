// Music Studio browser tests (Playwright + Chromium). Exported files are checked independently
// by verify.py (ffmpeg for sound and loudness, mido for MIDI).
//
//   node shared/tests/run.mjs music                    (from the editor-free folder), or
//   node music/tests/run.mjs [address] [output folder] then python3 music/tests/verify.py <output folder>
//
// SECTIONS=music,edit,sound,files,phone runs only those parts.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const URL_ = process.argv[2] || 'http://localhost:8130/music/', OUT = process.argv[3] || '/tmp/music-tests';
fs.mkdirSync(OUT, { recursive: true });
const PW = process.env.PLAYWRIGHT || path.join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'playwright/index.mjs');
const { chromium, devices } = await import(PW);
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const only = process.env.SECTIONS?.split(',');
let failed = 0;
const assert = (c, m) => { if (!c) throw new Error(m); };
async function step(name, fn) {
  const t0 = Date.now();
  try { const info = await fn(); console.log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)${info === undefined ? '' : `  ${JSON.stringify(info)}`}`); } catch (err) { failed++; console.log(`✗ ${name}\n  ${String(err?.message || err).slice(0, 900)}`); }
}
async function section(id, options, fn) {
  if (only && !only.includes(id)) return;
  console.log(`\n${id}`); const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, locale: 'en-US', acceptDownloads: true, ...options }), page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }); Object.defineProperty(window, 'showOpenFilePicker', { value: undefined }); });
  await page.goto(URL_); await page.waitForFunction(() => window.musicStudio);
  const E = (f, a) => page.evaluate(f, a), clean = () => E(async () => { for (const s of [...musicStudio.state.songs]) await musicStudio.closeSong(s, { force: true }); });
  await fn(page, E, clean, ctx); await step('no errors in the console', () => assert(!errors.length, errors.join('\n'))); await ctx.close();
}
const wait = (page, ms) => page.waitForTimeout(ms);
async function download(page, name, fn) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 100000 }), fn()]); const f = path.join(OUT, name); await d.saveAs(f); assert(fs.statSync(f).size > 100, `${name} is empty`); return d.suggestedFilename(); }

// ─── Loops, instruments, generator ────────────────────────────────────────────
await section('music', {}, async (page, E, clean) => {
  await step('96 loops have valid notes in every key and mode', async () => {
    const r = await E(async () => {
      const { LOOPS, loopNotes } = await import('./js/loops.js'), bad = [];
      for (const l of LOOPS) for (const mode of ['major', 'minor']) for (const root of [0, 5, 11]) { const x = loopNotes(l, { beatsPerBar: 4, key: { root, mode }, chords: [0, 5, 2, 6] }); if (!x.notes.length || x.notes.some(n => !(n.p >= 0 && n.p < 128) || !(n.b >= 0 && n.b < x.size) || !(n.d > 0) || !(n.v > 0 && n.v < 128))) bad.push(`${l.id} ${root} ${mode}`); }
      return { n: LOOPS.length, ids: new Set(LOOPS.map(l => l.id)).size, bad };
    }); assert(r.n === 96 && r.ids === 96 && !r.bad.length, JSON.stringify(r));
  });
  await step('every instrument is in tune, every drum sounds', async () => {
    const r = await E(async () => {
      const { INSTRUMENTS, noteBuffer } = await import('./js/instruments.js'), { KITS, PADS, drumBuffer } = await import('./js/kits.js'), { pitchTrack } = await import('./js/dsp.js'), bad = [];
      for (const i of INSTRUMENTS.filter(x => x.make)) for (const p of [48, 60]) { const { buffer } = noteBuffer(i, p), root = Math.round(p / 3) * 3, f = pitchTrack(buffer.getChannelData(0).subarray(3000, 40000), buffer.sampleRate).filter(Boolean).sort((a, b) => a - b), m = f[f.length >> 1], c = 1200 * Math.log2(m / (440 * 2 ** ((root - 69) / 12))), off = Math.abs(c - Math.round(c / 1200) * 1200); if (m && off > 25) bad.push(`${i.id} ${p}: ${c.toFixed(0)}`); }
      for (const k of KITS) for (const p of PADS) { const d = drumBuffer(k.id, p.key).getChannelData(0); let e = 0; for (const v of d) e += v * v; if (!(e > .01)) bad.push(`${k.id} ${p.type}: silent`); }
      return { bad, n: [INSTRUMENTS.length, KITS.length] };
    }); assert(!r.bad.length, r.bad.join(', ')); return r.n;
  });
  await step('stretching keeps the pitch, shifting keeps the length', async () => {
    const r = await E(async () => { const { stretch, pitchShift, pitchTrack } = await import('./js/dsp.js'), sr = 44100, x = Float32Array.from({ length: 2 * sr }, (_, i) => .5 * Math.sin(2 * Math.PI * 220 * i / sr) + .2 * Math.sin(4 * Math.PI * 220 * i / sr)), f = y => { const p = pitchTrack(y, sr).filter(Boolean).sort((a, b) => a - b); return p[p.length >> 1]; }, a = stretch([x], 1.5, sr)[0], b = pitchShift([x], 7, sr)[0]; return [a.length / sr, f(a), b.length / sr, f(b)]; });
    assert(Math.abs(r[0] - 3) < .02 && Math.abs(r[1] - 220) < 2 && Math.abs(r[2] - 2) < .02 && Math.abs(r[3] - 329.6) < 3, JSON.stringify(r)); return r.map(v => +v.toFixed(2));
  });
  await step('the generator makes a complete song in every style and mood', async () => {
    const r = await E(async () => {
      const { STYLES } = await import('./js/loops.js'), { MOODS } = await import('./js/generator.js'), bad = [];
      for (const st of STYLES) for (const m of MOODS) { const s = new musicStudio.Song('x'), { generate } = await import('./js/generator.js'); generate(s, { style: st.id, mood: m.id, energy: .5, seconds: 120, seed: 7 }, k => k); const len = s.end * s.spb; if (s.tracks.length < 4 || s.sections.length < 5 || len < 90 || len > 155 || s.clips.some(c => !c.notes?.length)) bad.push(`${st.id}/${m.id}: ${s.tracks.length} tracks, ${s.sections.length} sections, ${len.toFixed(0)} s`); }
      return bad;
    }); assert(!r.length, r.join('\n'));
  });
  await step('the same seed gives the same song, another seed a new one', async () => { const r = await E(async () => { const { generate } = await import('./js/generator.js'), make = seed => { const s = new musicStudio.Song('x'); generate(s, { style: 'pop', mood: 'sad', energy: .5, seconds: 60, seed }, k => k); return JSON.stringify(s.clips.map(c => c.notes.map(n => [n.p, n.b]))); }; return [make(3) === make(3), make(3) === make(4)]; }); assert(r[0] && !r[1], JSON.stringify(r)); });
  await step('the window makes a song with the chosen style and parts and plays it', async () => {
    await page.keyboard.press('Control+g'); await page.click('.tile[data-id="house"]'); await page.click('.tile[data-id="dark"]'); await page.click('.make-dlg .chip:has-text("Melody")'); await page.screenshot({ path: path.join(OUT, 'make.png') }); await page.click('.backdrop.show .btn.primary'); await page.waitForFunction(() => musicStudio.state.active?.clips.length && musicStudio.player.playing);
    await wait(page, 1200); const r = await E(() => { const s = musicStudio.state.active, b = musicStudio.player.beat(); musicStudio.player.stop(); return { style: s.made.style, mood: s.key.mode, lead: s.tracks.some(t => t.name === 'Melody'), b }; }); assert(r.style === 'house' && r.mood === 'minor' && !r.lead && r.b > .5, JSON.stringify(r)); await page.screenshot({ path: path.join(OUT, 'song.png') });
  });
  await step('songs with reverb play whatever rate the sound device runs at', async () => {
    const r = await E(async () => { const { Rooms, ROOMS } = await import('./js/effects.js'), bad = []; for (const rate of [44100, 48000, 96000]) for (const id of Object.keys(ROOMS)) { const ctx = new OfflineAudioContext(2, rate / 10, rate); try { new Rooms(ctx, ctx.destination).input(id); } catch (e) { bad.push(`${id} at ${rate}: ${e.name}`); } } return bad; }); assert(!r.length, r.join(', '));
  });
  await step('another one replaces the music, undo brings it back', async () => { const r = await E(() => { const m = musicStudio, s = m.state.active, f = () => JSON.stringify([s.name, s.clips.map(c => c.notes?.map(n => n.p))]), a = f(); m.actions.remake(); const b = f(); m.undo(); const c = f(); m.redo(); const d = f(); m.player.stop(); return [a === b, a === c, b === d]; }); assert(!r[0] && r[1] && r[2], JSON.stringify(r)); });
  await step('new idea changes every kind of clip', async () => { const r = await E(() => { const m = musicStudio, s = m.makeSong({ style: 'pop', mood: 'happy', energy: .6, seconds: 60, seed: 9 }), out = {}; for (const tr of s.tracks) { const c = s.clips.find(q => q.trackId === tr.id && q.notes), f = () => JSON.stringify(s.clipById(c.id).notes.map(n => [n.p, n.b])), a = f(); m.actions.newIdea([c.id]); out[tr.name] = a !== f(); } return out; }); assert(Object.values(r).every(Boolean), JSON.stringify(r)); });
  await step('new chords and key move all loops', async () => { const r = await E(() => { const s = musicStudio.fromTemplate('pop'), f = () => JSON.stringify(s.clips.map(c => c.notes?.map(n => n.p))), a = f(); s.change('x', () => { s.key = { root: (s.key.root + 2) % 12, mode: s.key.mode }; s.refreshLoops(); }); const b = f(); s.change('x', () => { s.chords = [3, 4, 5, 0]; s.refreshLoops(); }); return [a === b, b === f()]; }); assert(!r[0] && !r[1], JSON.stringify(r)); });
  await clean();
});

// ─── Arranging and editing ────────────────────────────────────────────────────
await section('edit', {}, async (page, E, clean) => {
  await step('start screen has at most 4 cards in a row', async () => { const n = await E(() => { const tops = {}; for (const c of document.querySelectorAll('.start-grid .start-card')) tops[c.getBoundingClientRect().top] = (tops[c.getBoundingClientRect().top] || 0) + 1; return Math.max(...Object.values(tops)); }); assert(n <= 4, `${n} cards`); return n; });
  await step('beat maker: clicking the drum grid adds and removes a hit', async () => {
    await page.click('.start-card:has-text("Make a beat")'); await wait(page, 300); const box = await page.locator('#dock .notes-cv, #dock canvas').first().boundingBox(), n = () => E(() => musicStudio.state.active.clips[0].notes.length), a = await n(), x = box.x + box.width * .53, y = box.y + box.height * .37;
    await page.mouse.click(x, y); await wait(page, 60); const b = await n(); await page.mouse.click(x, y); await wait(page, 60); const c = await n(); assert(b === a + 1 && c === a, `${a} ${b} ${c}`); await page.screenshot({ path: path.join(OUT, 'beat.png') });
  });
  await step('space plays and pauses', async () => { await page.keyboard.press('Space'); await wait(page, 700); const a = await E(() => musicStudio.player.playing); await page.keyboard.press('Space'); const b = await E(() => musicStudio.player.playing); assert(a && !b, `${a} ${b}`); });
  await step('copy, paste, duplicate, split, mute, delete, undo', async () => {
    const r = await E(() => { const m = musicStudio, s = m.fromTemplate('rock'), a = m.actions, n = [s.clips.length], first = s.clips[0]; s.select([first.id]); a.copy(); m.player.seek(s.end + 4); a.paste(); n.push(s.clips.length); a.duplicate(); n.push(s.clips.length); m.player.seek(s.selected[0].start + 2); a.splitAtPlayhead(); n.push(s.clips.length); a.muteClips(); n.push(s.selected[0]?.mute); a.remove(); n.push(s.clips.length); while (m.undo(), s.undoStack.length); n.push(s.clips.length); return n; });
    assert(r[1] === r[0] + 1 && r[2] === r[0] + 2 && r[3] === r[0] + 3 && r.at(-1) === r[0], JSON.stringify(r)); return r;
  });
  await step('dragging a clip moves it on the grid', async () => {
    const q = await E(() => { const m = musicStudio, s = m.state.active, c = s.clips.find(k => k.trackId === s.tracks[0].id), r = m.timeline.canvas.getBoundingClientRect(); s.select([]); m.timeline.fit(); return { x: r.x + m.timeline.x(c.start + c.len / 2), y: r.y + 48 + 34, id: c.id, start: c.start, bar: m.timeline.zoom * 4 }; });
    await page.mouse.move(q.x, q.y); await page.mouse.down(); await page.mouse.move(q.x + 10, q.y, { steps: 2 }); await page.mouse.move(q.x + q.bar * 4, q.y, { steps: 6 }); await page.mouse.up(); const at = await E(id => musicStudio.state.active.clipById(id)?.start, q.id); assert(at === q.start + 16, `${q.start} → ${at}`); await page.keyboard.press('Control+z');
  });
  await step('sections can be duplicated and moved with their clips', async () => { const r = await E(() => { const s = musicStudio.makeSong({ style: 'house', mood: 'happy', energy: .6, seconds: 60, seed: 2 }), end = s.end, n = s.clips.length, len = s.sections[0].len; s.change('x', () => s.duplicateSection(s.sections[0])); const a = [s.end - end, len, s.clips.length > n]; const order = s.sections.map(q => q.start); return [...a, order.every((v, i) => !i || v > order[i - 1])]; }); assert(r[0] === r[1] && r[2] && r[3], JSON.stringify(r)); });
  await step('loops can be added from the library', async () => { await E(() => { musicStudio.blankSong(); musicStudio.sidebar.show('loops'); }); await page.locator('.loop-add').nth(0).click(); await page.locator('.loop-add').nth(4).click(); await page.locator('.loop-add').nth(5).click(); const r = await E(() => { const s = musicStudio.state.active; return [s.clips.length, s.tracks.filter(t => s.clips.some(c => c.trackId === t.id)).length]; }); assert(r[0] === 3 && r[1] >= 2, JSON.stringify(r)); return r; });
  await step('one click in the mixer mutes a track', async () => { await E(() => musicStudio.dock.show('mixer')); await page.click('.dock-tools button:has-text("All tracks")'); await page.locator('.ch .mute').first().click(); assert(await E(() => musicStudio.state.active.tracks[0].mute), 'not muted'); await page.locator('.ch .mute').first().click(); });
  await step('faders and effects change the sound without starting playback again', async () => {
    await E(async () => { const m = musicStudio, p = m.player; m.dock.show('mixer'); await p.play(0); window.starts = 0; const f = p.startAt; p.startAt = function (...a) { window.starts++; return f.apply(this, a); }; });
    const f = page.locator('.ch .fd').first(), box = await f.boundingBox(), vol = () => E(() => musicStudio.state.active.tracks[0].vol), a = await vol();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * .4); await page.mouse.down(); for (let i = 1; i <= 12; i++) { await page.mouse.move(box.x + box.width / 2, box.y + box.height * (.4 + i * .03)); await wait(page, 30); } await page.mouse.up(); await wait(page, 150);
    const b = await vol(), r = await E(async () => { const m = musicStudio, s = m.state.active, tr = s.tracks[0], w = ms => new Promise(f => setTimeout(f, ms)); s.change('Effect', () => { tr.fx.reverb.on = true; }); await w(100); const quiet = window.starts; s.change('Notes', () => { s.clips[0].notes.push({ id: 'x', b: 1.1, d: .5, p: 36, v: 90 }); }); await w(400); const { player: p } = m, out = [quiet, window.starts, p.playing]; delete p.startAt; p.stop(); return out; });
    assert(a !== b, `the fader did not move: ${a} ${b}`); assert(r[0] === 0 && r[1] === 1 && r[2], JSON.stringify(r)); return r;
  });
  await step('all instruments are loaded, in tune and hold long notes', async () => {
    const r = await E(async () => {
      const url = f => new URL(`js/${f}.js`, location.href).href, { playFor, warmUp } = await import(url('engine')), { INSTRUMENTS } = await import(url('instruments')), { loadedPack } = await import(url('samples')), { KITS } = await import(url('kits')), bad = [];
      const render = async (tr, p, sec) => { const e = { b: 0, p, v: 95, tr }; await warmUp([e]); const c = new OfflineAudioContext(1, 44100 * sec, 44100); playFor(c, c.destination, tr, { p, v: 95, when: 0, dur: tr.kind === 'drums' ? null : sec, turn: 0 }); return (await c.startRendering()).getChannelData(0); };
      const level = (x, a, b) => { let s = 0; for (let i = a * 44100; i < b * 44100; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a) / 44100); };
      const holds = async i => { await render({ kind: 'inst', inst: i.id, sound: {} }, 60, .2); return loadedPack(i.rec.pack)?.some(z => z.loop); };
      for (const i of INSTRUMENTS.filter(x => !x.sampler)) {
        const long = await holds(i), p = i.group === 2 ? 40 : 64, x = await render({ kind: 'inst', inst: i.id, sound: {} }, p, long ? 9 : 2), f = 440 * 2 ** ((p - 69) / 12); if (!loadedPack(i.rec.pack)) bad.push(`${i.id}: not loaded`);
        // The note's own pitch must be clearly stronger than the semitones beside it (short notes and sections have a broad pitch)
        const at = hz => { let c = 0, s = 0; for (let k = 4410; k < 48510; k++) { c += x[k] * Math.cos(2 * Math.PI * hz * k / 44100); s += x[k] * Math.sin(2 * Math.PI * hz * k / 44100); } return Math.hypot(c, s); }, both = q => at(f * q) + at(2 * f * q);
        if (both(1) < 2 * Math.max(both(2 ** (1 / 12)), both(2 ** (-1 / 12)))) bad.push(`${i.id}: out of tune`); if (long && level(x, 8, 9) < level(x, 1, 2) * .3) bad.push(`${i.id}: fades away`);
      }
      for (const k of KITS) if (level(await render({ kind: 'drums', kit: k.id, pads: {} }, 38, 1), 0, 1) < .01 || !loadedPack(k.pack)) bad.push(k.id); return bad;
    }); assert(!r.length, r.join(', '));
  });
  await step('without the packs simpler sounds play', async () => {
    const ctx = await browser.newContext(), p = await ctx.newPage(); await p.route('**/*.pack*', q => q.abort()); await p.goto(URL_); await p.waitForFunction(() => window.musicStudio);
    const r = await p.evaluate(async () => { const s = musicStudio.makeSong({ style: 'pop', mood: 'happy', energy: .6, seconds: 30, seed: 1 }); await musicStudio.player.play(20); await new Promise(f => setTimeout(f, 700)); return [musicStudio.player.playing, Math.max(...musicStudio.player.levels.master), s.tracks.length]; }); await ctx.close(); assert(r[0] && r[1] > .02, JSON.stringify(r));
  });
  await step('a long note keeps sounding after a cut, in playback and in MIDI', async () => {
    const r = await E(async () => {
      const m = musicStudio, s = m.blankSong(), url = f => new URL(`js/${f}.js`, location.href).href, { clipNotes } = await import(url('engine')), { exportMidi, importMidi } = await import(url('project')), Song = s.constructor;
      const tr = m.actions.addTrack('inst', { inst: 'strings' }) || s.tracks.at(-1), c = s.addNoteClip(tr.id, 0, { len: 8, notes: [{ id: 'n', b: 1, d: 6, p: 60, v: 90 }] }); s.select([c.id]); m.player.seek(4); m.actions.splitAtPlayhead();
      const all = s.clips.filter(k => k.trackId === tr.id).flatMap(k => clipNotes(k)).map(x => [x.b, x.d]).sort((x, y) => x[0] - y[0]), t = new Song(); importMidi(t, exportMidi(s)); return { all, midi: t.clips.flatMap(k => k.notes.map(n => [k.start + n.b, n.d])).sort((x, y) => x[0] - y[0]) };
    });
    const want = JSON.stringify([[1, 3], [4, 3]]); assert(JSON.stringify(r.all) === want && JSON.stringify(r.midi) === want, JSON.stringify(r)); return r;
  });
  await step('a recorded note keeps its full length', async () => {
    const r = await E(async () => {
      const m = musicStudio, s = m.blankSong(), { placeNotes } = await import(new URL('js/recorder.js', location.href).href), tr = m.actions.addTrack('inst', { inst: 'strings' }) || s.tracks.at(-1), n = (b, d) => ({ id: `${b}`, b, d, p: 60, v: 90 });
      const f = c => [c.len, ...c.notes.map(x => x.d)]; const a = f(placeNotes(s, tr, { start: 0, notes: [n(0, 8)] })), b = f(placeNotes(s, tr, { start: 4, notes: [n(0, 8)] })), late = f(placeNotes(s, tr, { start: 16, notes: [n(0, 4.1)] })); return [a, b, late];
    });
    assert(JSON.stringify(r) === '[[8,8],[12,8,8],[4,4]]', JSON.stringify(r)); return r;
  });
  await step('unsaved songs come back after a reload', async () => {
    await E(() => { musicStudio.makeSong({ style: 'funk', mood: 'happy', energy: .6, seconds: 30, seed: 5 }); }); const name = await E(() => musicStudio.state.active.name); await wait(page, 1500); page.once('dialog', d => d.accept()); await page.reload(); await page.waitForFunction(() => window.musicStudio); await page.click(`.recent:has-text("${name}")`); await page.waitForFunction(() => musicStudio.state.active?.clips.length); assert(await E(() => musicStudio.state.active.name) === name, 'other song');
  });
  await step('dark mode is shared with the suite', async () => { await page.click('#themeBtn'); const r = await E(() => [document.documentElement.dataset.theme, localStorage.getItem('editorfree.theme')]); assert(r.every(v => v === 'dark'), JSON.stringify(r)); await page.screenshot({ path: path.join(OUT, 'dark.png') }); });
  await clean();
});

// ─── Recording and imported sound ─────────────────────────────────────────────
await section('sound', {}, async (page, E, clean) => {
  await step('a loop file: finds 120 BPM, follows another tempo', async () => {
    const r = await E(async () => {
      const sr = 44100, x = new Float32Array(sr * 8); let q = 1; for (let b = 0; b < 16; b++) for (let i = 0; i < 6000; i++) { q = (q * 16807) % 2147483647; x[b * sr / 2 + i] = b % 2 ? .5 * (q / 1073741824 - 1) * Math.exp(-i / 1200) : .8 * Math.sin(2 * Math.PI * 60 * i / sr) * Math.exp(-i / 2500); }
      const { encodeWav } = await import('./js/files.js'); await musicStudio.openFiles([new File([encodeWav([x], sr, { bits: 16 })], 'loop.wav', { type: 'audio/wav' })], { own: true, beat: 0 });
      const s = musicStudio.state.active, c = s.clips[0], bpm = s.bpm; s.change('x', () => s.setTempo(100)); return { bpm, warp: c.warp, loop: c.loop, len: s.clips[0].len };
    }); assert(Math.abs(r.bpm - 120) < 1 && r.warp && r.loop && r.len === 16, JSON.stringify(r)); return r;
  });
  await step('record with count-in', async () => {
    await E(() => { musicStudio.actions.addTrack('audio'); musicStudio.player.seek(0); }); await page.keyboard.press('r'); await page.waitForSelector('.count'); await page.waitForFunction(() => musicStudio.state.recording && !document.querySelector('.count')); await wait(page, 2500); await page.keyboard.press('Space'); await page.waitForFunction(() => musicStudio.state.active.clips.length === 2 && !musicStudio.state.recording);
    const r = await E(() => { const s = musicStudio.state.active, c = s.clips.at(-1), d = s.sources.get(c.sourceId).buffer.getChannelData(0); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); return { start: c.start, seconds: +(c.len * s.spb).toFixed(2), p: +p.toFixed(2) }; }); assert(r.start === 0 && r.seconds > 1.5 && r.seconds < 4 && r.p > .1, JSON.stringify(r)); return r;
  });
  await step('noise is taken out of a recording, and undo brings it back', async () => {
    const file = await E(async () => { const { encodeWav } = await import(new URL('js/files.js', location.href).href), sr = 44100, x = new Float32Array(sr * 6).map((_, i) => (Math.random() - .5) * .06 + (i % sr < sr / 3 && i > sr * 2 ? Math.sin(i / sr * 2 * Math.PI * 330) * .4 : 0)); window.QUIET = b => { const d = b.getChannelData(0).slice(sr * .5, sr * 1.8); return 20 * Math.log10(Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length) + 1e-9); }; window.CLIP = () => { const s = musicStudio.state.active, c = s.clips.find(q => q.name.startsWith('hiss')); return { c, src: s.sources.get(c.sourceId) }; }; await musicStudio.openFiles([new File([encodeWav([x], sr)], 'hiss.wav')]); const { c, src } = CLIP(); musicStudio.state.active.select([c.id]); musicStudio.dock.show('edit'); return { id: src.id, db: QUIET(src.buffer) }; });
    await page.click('.audio-ctl [data-act=denoise]'); await page.click('.backdrop.show [data-listen=after]'); await page.waitForSelector('.backdrop.show [data-listen=after][aria-pressed=true]'); await page.click('.backdrop.show .btn.primary'); await page.waitForFunction(id => CLIP().src.id !== id, file.id);
    const r = await E(async () => { const a = QUIET(CLIP().src.buffer), ext = CLIP().src.ext, n = CLIP().src.bytes.length; musicStudio.undo(); const id = CLIP().src.id; musicStudio.undo(); return { a, ext, n, id }; }); assert(r.a < file.db - 10 && r.ext === 'flac' && r.n > 1000 && r.id === file.id, JSON.stringify([file, r]));
  });
  await step('record notes with the computer keyboard', async () => {
    await E(() => { musicStudio.actions.addTrack('inst', { inst: 'piano' }); musicStudio.player.seek(0); }); await page.keyboard.press('r'); await page.waitForFunction(() => musicStudio.state.recording && !document.querySelector('.count')); await wait(page, 200); for (const k of 'adg') { await page.keyboard.down(k); await wait(page, 200); await page.keyboard.up(k); } await page.keyboard.press('Space'); await page.waitForFunction(() => musicStudio.state.active.clips.length === 3);
    const r = await E(() => musicStudio.state.active.clips.at(-1).notes.map(n => n.p)); assert(r.join() === '60,64,67', r.join()); await E(() => musicStudio.actions.toggleKeys(false));
  });
  await step('project file keeps recordings, tracks and settings', async () => {
    await download(page, 'song.musicproj', () => E(() => { void musicStudio.save(); })); const b64 = fs.readFileSync(path.join(OUT, 'song.musicproj')).toString('base64');
    const r = await E(async b64 => { const s = musicStudio.state.active, u = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), o = await musicStudio.openProject(u, 'song.musicproj'), f = q => JSON.stringify([q.bpm, q.sig, q.key, q.chords, q.tracks, q.clips]); const a = [...s.sources.values()][0].buffer.getChannelData(0), b = [...o.sources.values()][0].buffer.getChannelData(0); let d = 0; for (let i = 0; i < a.length; i += 7) d = Math.max(d, Math.abs(a[i] - b[i])); return { same: f(s) === f(o), d, dirty: o.dirty, missing: o.missing }; }, b64); assert(r.same && r.d < .001 && !r.dirty && !r.missing, JSON.stringify(r));
  });
  await step('a broken project file gives a message', async () => { const r = await E(async () => { const n = musicStudio.state.songs.length; await musicStudio.openProject(new Uint8Array(500), 'broken.musicproj'); return [musicStudio.state.songs.length === n, document.querySelector('#toasts').textContent]; }); assert(r[0] && /could not be opened/.test(r[1]), JSON.stringify(r)); });
  await clean();
});

// ─── Exported files ───────────────────────────────────────────────────────────
await section('files', {}, async (page, E, clean) => {
  const exportAs = async (format, name) => { await E(f => { void musicStudio.exportSong(f); }, format); await page.waitForSelector('.backdrop.show .btn.primary'); return download(page, name, () => page.click('.backdrop.show .btn.primary')); };
  const facts = {}, make = (style, seconds) => E(([style, seconds]) => { const s = musicStudio.makeSong({ style, mood: 'happy', energy: .7, seconds, seed: 11 }); return { seconds: s.end * s.spb, bpm: s.bpm, title: s.name, tracks: s.tracks.length, notes: s.clips.reduce((a, c) => { let n = 0; for (let r = 0; r * c.size < c.off + c.len; r++) for (const x of c.notes) { const at = r * c.size + x.b - c.off; if (at > -1e-6 && at < c.len - 1e-6) n++; } return a + n; }, 0) }; }, [style, seconds]);
  await step('automatic mix changes the levels and can be undone', async () => { await make('rock', 30); const r = await E(async () => { const s = musicStudio.state.active, f = () => s.tracks.map(t => t.vol).join(); s.change('x', () => { s.tracks[0].vol = -30; }); const a = f(); await musicStudio.actions.autoMix(); const b = s.tracks[0].vol; musicStudio.undo(); return [b, a === f()]; }); assert(r[0] > -12 && r[1], JSON.stringify(r)); return r[0]; });
  await step('MP3 export', async () => { facts.mp3 = await make('lofi', 30); return exportAs('mp3', 'song.mp3'); });
  await step('M4A and FLAC export', async () => { facts.m4a = await make('pop', 20); await exportAs('m4a', 'song.m4a'); facts.flac = await make('house', 20); return exportAs('flac', 'song.flac'); });
  await step('WAV export', async () => { facts.wav = await make('trap', 30); return exportAs('wav', 'song.wav'); });
  await step('MIDI export', () => download(page, 'song.mid', () => E(() => { void musicStudio.exportMidi(); })));
  await step('MIDI file opens again with the same notes', async () => { const b64 = fs.readFileSync(path.join(OUT, 'song.mid')).toString('base64'), n = await E(async b64 => { await musicStudio.openFiles([new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'song.mid')], { own: true }); const s = musicStudio.state.active; return s.clips.reduce((a, c) => a + c.notes.length, 0); }, b64); assert(n === facts.wav.notes, `${n} of ${facts.wav.notes} notes`); return n; });
  await step('one file for every track', async () => { facts.zip = await make('ambient', 30); return download(page, 'tracks.zip', () => E(() => { void musicStudio.exportTracks(); })); });
  await step('Save as PDF gives an overview of the song', () => download(page, 'song.pdf', () => page.keyboard.press('Control+Alt+p')));
  await step('a single A is exported at 440 Hz', async () => { await E(() => { const s = musicStudio.blankSong(); s.change('x', () => { const c = s.addNoteClip(s.tracks[1].id, 0, { len: 8, name: 'A' }); c.notes.push({ id: 'n1', p: 69, b: 0, d: 6, v: 100 }); }); }); return exportAs('wav', 'a440.wav'); });
  fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify(facts)); await clean();
});

// ─── Phone ────────────────────────────────────────────────────────────────────
await section('phone', devices['Pixel 7'], async (page, E, clean) => {
  await step('make a song, mixer, editor and panels fit the screen', async () => {
    await page.tap('#startMake'); await wait(page, 350); await page.screenshot({ path: path.join(OUT, 'phone-make.png') }); await page.tap('.backdrop.show .btn.primary'); await page.waitForFunction(() => musicStudio.state.active?.clips.length); await E(() => musicStudio.player.stop());
    for (const d of ['mixer', 'keys', 'edit']) { await E(d => { const s = musicStudio.state.active; s.select([s.clips[0].id]); musicStudio.dock.show(d); }, d); await wait(page, 150); const h = await E(() => document.querySelector('#dock').getBoundingClientRect().height); assert(h > 200, `${d}: ${h}px high`); await page.screenshot({ path: path.join(OUT, `phone-${d}.png`) }); }
    await page.tap('#toolbar [data-id="sidebar"]'); await wait(page, 350); assert(await page.locator('.loop-add').first().isVisible(), 'loops not visible'); await page.tap('#toolbar [data-id="sidebar"]');
    const w = await E(() => [document.documentElement.scrollWidth, innerWidth]); assert(w[0] <= w[1], JSON.stringify(w));
  });
  await step('play is reachable without scrolling the toolbar', async () => { const b = await page.locator('#toolbar [data-id="play"]').boundingBox(); assert(b.x >= 0 && b.x + b.width < 412, JSON.stringify(b)); });
  await clean();
});

await browser.close();
console.log(failed ? `\n${failed} failed` : '\nAll passed'); process.exit(failed ? 1 : 0);
