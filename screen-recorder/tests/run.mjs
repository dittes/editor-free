// End-to-end tests for Screen Recorder. Usage: node tests/run.mjs [url] [outDir]
// Uses Chromium's fake screen, camera and microphone. Fails on any console error or warning and
// on any failed check. Exports go to outDir and are measured with ffprobe.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/screen-recorder/';
const out = process.argv[3] || '/tmp/recorder-out';
fs.mkdirSync(out, { recursive: true });
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok]); console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${info})` : ''}`); };
const args = ['--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ args: [...args, '--use-fake-ui-for-media-stream'] });

async function session(opts = {}, theme = 'light', from = browser) {
  const ctx = await from.newContext({ viewport: { width: 1360, height: 850 }, ...opts, colorScheme: theme, acceptDownloads: true });
  const errors = [];
  await ctx.addInitScript(() => {
    if (location.protocol === 'about:') return;   // the floating window
    if (!localStorage.getItem('editorfree.lang')) localStorage.setItem('editorfree.lang', 'en');
    if (!localStorage.getItem('screenrecorder.settings')) localStorage.setItem('screenrecorder.settings', '{"countdown":0}');
    delete window.showSaveFilePicker;
  });
  const watch = page => {
    page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/willReadFrequently/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.setDefaultTimeout(15000);
  };
  ctx.on('page', watch);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.waitForSelector('.start-card');
  return { ctx, page, errors };
}
const doc = page => page.evaluate(() => {
  const d = screenRecorder.state.active;
  return d && { phase: d.phase, duration: d.duration, length: d.length, stored: d.stored, look: d.look, edit: d.edit, tracks: Object.fromEntries(Object.entries(d.tracks).map(([k, t]) => [k, { size: t.blob.size, duration: t.duration, hasAudio: t.hasAudio, width: t.width, height: t.height }])) };
});
const phase = (page, p) => page.waitForFunction(x => screenRecorder.state.active?.phase === x, p, { timeout: 30000 });
const sources = (page, ...kinds) => page.waitForFunction(k => k.every(x => screenRecorder.state.active?.session?.streams[x]), kinds);
async function record(page, mode, seconds) {
  await page.click(`[data-task="${mode}"]`);
  await sources(page, ...{ both: ['screen', 'camera', 'mic'], screen: ['screen', 'mic'], camera: ['camera', 'mic'], voice: ['mic'] }[mode]);
  await page.waitForTimeout(500);
  await page.click('#recordBtn');
  await phase(page, 'recording');
  await page.waitForTimeout(seconds * 1000);
  await page.click('#stopBtn');
  await phase(page, 'ready');
}
async function exported(page, format, opts, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.evaluate(([f, o]) => screenRecorder.tools.runExport(screenRecorder.app, f, o), [format, opts])]);
  const file = path.join(out, `${name}.${format}`);
  await dl.saveAs(file);
  return probe(file);
}
function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]));
  const v = j.streams.find(s => s.codec_type === 'video'), a = j.streams.find(s => s.codec_type === 'audio');
  return { file, v: v?.codec_name, a: a?.codec_name, w: v?.width, h: v?.height, d: +j.format.duration };
}
/** Colour of one pixel of a video frame, [r, g, b]. */
const pixel = (file, t, x, y) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-'])].slice(0, 3);
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const closeAll = page => page.evaluate(async () => { for (const d of [...screenRecorder.state.docs]) await screenRecorder.closeDoc(d); });

// ─── Everything together ──────────────────────────────────────────────────────
{
  const { ctx, page, errors } = await session();
  check('four start cards in one row', (await page.locator('.start-card').evaluateAll(n => n.length === 4 && new Set(n.map(x => x.getBoundingClientRect().top)).size === 1)));
  await page.click('[data-task="both"]');
  await sources(page, 'screen', 'camera', 'mic');
  check('nothing is recorded during setup', (await doc(page)).phase === 'setup' && (await page.evaluate(async () => (await screenRecorder.library.list()).length)) === 0);
  await page.evaluate(() => screenRecorder.setSetting('countdown', 3));
  await page.click('#recordBtn');
  await page.waitForTimeout(400);
  check('countdown shows', await page.locator('.rec-count').textContent() === '3');
  await page.evaluate(() => screenRecorder.actions.discardRecording());
  await phase(page, 'setup');
  check('countdown can be cancelled', await page.evaluate(() => !!screenRecorder.state.active.session.streams.screen));
  await page.waitForTimeout(3200);
  check('a cancelled countdown never records', (await doc(page)).phase === 'setup');
  await page.evaluate(() => screenRecorder.setSetting('countdown', 0));
  await page.click('#recordBtn');
  await phase(page, 'recording');
  check('floating controls open', await page.evaluate(() => !!window.documentPictureInPicture?.window));
  await page.waitForTimeout(2000);
  await page.click('#pauseBtn');
  await phase(page, 'paused');
  await page.waitForTimeout(2000);
  await page.keyboard.press('p');
  await phase(page, 'recording');
  await page.waitForTimeout(2000);
  check('running time in the tab title', /● 00:0\d/.test(await page.title()), await page.title());
  await page.keyboard.press('r');
  await phase(page, 'ready');
  let d = await doc(page);
  check('pause leaves no gap', near(d.duration, 4.1, 0.6), d.duration);
  check('screen and camera have the same length', near(d.tracks.screen.duration, d.tracks.camera.duration, 0.25), `${d.tracks.screen.duration} / ${d.tracks.camera.duration}`);
  check('voice sits in the camera file', d.tracks.camera.hasAudio && !d.tracks.mic);
  check('kept in the browser', d.stored);
  check('floating controls close', await page.evaluate(() => !window.documentPictureInPicture?.window));
  check('camera and microphone are released', await page.evaluate(() => !screenRecorder.state.active.session));

  await page.click('#playBtn');
  await page.waitForTimeout(900);
  const time = await page.evaluate(() => screenRecorder.viewer.player.time);
  await page.keyboard.press('Home');
  check('plays', time > 0.3 && time < 2, time);

  await page.click('[data-bg="dusk"]');
  await page.click('[data-corner="00"]');
  d = await doc(page);
  check('camera moves to the top left', d.look.cam.x < 0.3 && d.look.cam.y < 0.3);
  const size = await page.evaluate(() => { const c = screenRecorder.viewer.canvas; return [c.width, c.height]; }).catch(() => null);
  void size;
  let v = await exported(page, 'mp4', {}, 'both');
  check('MP4 is H.264 + AAC', v.v === 'h264' && v.a === 'aac', `${v.w}×${v.h}, ${v.d} s`);
  check('MP4 length matches', near(v.d, d.length, 0.15));
  const bg = pixel(v.file, 1, 6, v.h - 10), scr = pixel(v.file, 1, Math.round(v.w * 0.8), Math.round(v.h * 0.8));
  check('MP4 shows background and screen', bg[2] > bg[1] + 20 && scr[1] > scr[0] + 60, `${bg} | ${scr}`);
  v = await exported(page, 'webm', { short: 480 }, 'both-480');
  check('WebM is VP9 + Opus at 480p', v.v === 'vp9' && v.a === 'opus' && v.h === 480);

  const box = await page.locator('.st-handle.is-start').boundingBox();
  await page.mouse.move(box.x + 6, box.y + 30); await page.mouse.down(); await page.mouse.move(box.x + 150, box.y + 30, { steps: 4 }); await page.mouse.up();
  d = await doc(page);
  check('trim by dragging', d.edit.trim.start > 0.3, d.edit.trim.start);
  const a = await exported(page, 'mp3', {}, 'trimmed'), w = await exported(page, 'wav', {}, 'trimmed');
  check('MP3 and WAV follow the trim', a.a === 'mp3' && w.a === 'pcm_s16le' && near(a.d, d.length, 0.2) && near(w.d, d.length, 0.1), `${a.d} / ${w.d} / ${d.length}`);
  await page.keyboard.press('Control+z');
  check('undo restores the trim', (await doc(page)).edit.trim.start === 0);
  await page.keyboard.press('Control+y');

  for (const scene of ['side', 'screen', 'camera', 'bubble']) { await page.click(`[data-scene="${scene}"]`); await page.waitForTimeout(80); }
  await page.locator('.rec-cam').focus();
  const x0 = (await doc(page)).look.cam.x;
  await page.keyboard.press('ArrowRight');
  check('camera moves with the arrow keys', (await doc(page)).look.cam.x > x0);
  const [png] = await Promise.all([page.waitForEvent('download'), page.click('#toolbar [data-id="frame"]')]);
  check('frame as PNG', /\.png$/.test(png.suggestedFilename()));
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+Alt+p')]);
  check('storyboard as PDF', /\.pdf$/.test(pdf.suggestedFilename()));

  // Handing over to Video Studio
  const [video] = await Promise.all([ctx.waitForEvent('page'), page.click('#toVideo')]);
  await video.waitForSelector('body.has-doc', { timeout: 30000 });
  const project = await video.evaluate(() => { const s = window.videoStudio?.state || window.vs?.state; const p = s?.active; return p && { name: p.name, dirty: p.dirty, dur: p.duration, clips: p.clips.map(c => [c.kind, c.radius, c.transform?.flipH]), tracks: p.tracks.map(t => t.kind), w: p.settings.width }; });
  d = await doc(page);
  check('Video Studio opens it as background, screen and camera', project?.clips.length === 3 && project.clips[0][0] === 'image' && project.clips[2][1] === 0.5 && project.clips[2][2] === true, JSON.stringify(project));
  check('titles stay above the pictures', project?.tracks[0] === 'text');
  check('Video Studio length matches the trim', near(project?.dur, d.length, 0.3));
  check('handover is removed from storage', await video.evaluate(() => new Promise(res => { const q = indexedDB.open('editorfree-handoff', 1); q.onsuccess = () => { const r = q.result.transaction('items').objectStore('items').count(); r.onsuccess = () => res(r.result === 0); }; })));
  await video.screenshot({ path: path.join(out, 'video-studio.png') });
  await video.close();

  // Reload: the recording and its edits are still there
  await page.waitForTimeout(800);
  await page.reload();
  await page.click('.take-open');
  await phase(page, 'ready');
  const again = await doc(page);
  check('edits survive a reload', again.look.bg === 'dusk' && near(again.edit.trim.start, d.edit.trim.start, 0.01) && again.tracks.screen.size === d.tracks.screen.size);

  // Discard: asks first, then nothing is left behind
  await closeAll(page);
  await page.click('[data-task="both"]');
  await sources(page, 'screen', 'camera', 'mic');
  await page.waitForTimeout(300);
  await page.click('#recordBtn'); await phase(page, 'recording'); await page.waitForTimeout(1200);
  const pending = page.evaluate(() => screenRecorder.actions.discardRecording());
  await page.click('.dialog .btn.danger');
  await pending;
  check('discarded recordings are gone', await page.evaluate(async () => (await screenRecorder.library.list()).length) === 1);
  check('sources stay ready after discarding', (await doc(page))?.phase === 'setup');

  // The browser's own "Stop sharing" button ends the recording
  await page.click('#recordBtn'); await phase(page, 'recording'); await page.waitForTimeout(1200);
  await page.evaluate(() => { const tr = screenRecorder.state.active.session.streams.screen.getVideoTracks()[0]; tr.stop(); tr.dispatchEvent(new Event('ended')); });
  await phase(page, 'ready');
  check('ending the share finishes the recording', (await doc(page)).duration > 0.8, (await doc(page)).duration);

  // Delete
  await page.evaluate(() => { screenRecorder.actions.deleteTake(screenRecorder.state.active.id); });
  await page.click('.dialog .btn.danger');
  await page.waitForFunction(() => !screenRecorder.state.active);
  check('delete removes it', await page.evaluate(async () => (await screenRecorder.library.list()).length) === 1);

  // A tab that is closed in the middle: recovered at the next start
  await page.click('[data-task="voice"]'); await sources(page, 'mic'); await page.waitForTimeout(300);
  await page.click('#recordBtn'); await phase(page, 'recording'); await page.waitForTimeout(3300);
  await page.close({ runBeforeUnload: false });
  const next = await ctx.newPage();
  await next.goto(url);
  for (let i = 0; i < 50 && await next.evaluate(async () => (await screenRecorder.library.list()).length) < 2; i++) await next.waitForTimeout(200);
  const list = await next.evaluate(async () => (await screenRecorder.library.list()).map(r => [r.duration, Object.keys(r.tracks)]));
  check('a closed tab loses at most a second', list.length === 2 && list[0][0] > 2, JSON.stringify(list));
  check('no console errors', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

// ─── The other modes ──────────────────────────────────────────────────────────
{
  const { ctx, page, errors } = await session({}, 'dark');
  await record(page, 'screen', 2);
  let d = await doc(page);
  check('screen only: screen and voice files', d.tracks.screen && d.tracks.mic && !d.tracks.camera);
  let v = await exported(page, 'mp4', {}, 'screen');
  check('screen only exports with sound', v.v === 'h264' && v.a === 'aac' && near(v.d, d.length, 0.15));
  await page.screenshot({ path: path.join(out, 'dark.png') });
  await closeAll(page);
  await record(page, 'camera', 2);
  d = await doc(page);
  v = await exported(page, 'mp4', {}, 'camera');
  check('camera only', d.tracks.camera && !d.tracks.screen && v.w === 1280 && v.a === 'aac');
  await closeAll(page);
  await record(page, 'voice', 2);
  d = await doc(page);
  v = await exported(page, 'mp3', {}, 'voice');
  check('voice only', d.tracks.mic && Object.keys(d.tracks).length === 1 && v.a === 'mp3' && near(v.d, d.length, 0.2));
  await page.screenshot({ path: path.join(out, 'voice.png') });
  const [video] = await Promise.all([ctx.waitForEvent('page'), page.click('#toVideo')]);
  await video.waitForSelector('body.has-doc', { timeout: 30000 });
  check('voice reaches Video Studio as a sound track', await video.evaluate(() => (window.videoStudio || window.vs).state.active.clips.map(c => c.kind).join()) === 'audio');
  check('no console errors (dark, other modes)', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

// ─── A still screen, and the computer's sound switched off after sharing ──────
{
  const { ctx, page, errors } = await session();
  await page.evaluate(() => {
    screenRecorder.setSetting('systemAudio', true);
    const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async o => {
      const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 }), g = c.getContext('2d');
      const draw = col => { g.fillStyle = col; g.fillRect(0, 0, 1280, 720); };
      window.drawScreen = draw; draw('#00f');
      return new MediaStream([...c.captureStream(30).getVideoTracks(), ...(await real({ video: true, audio: true })).getAudioTracks()]);
    };
  });
  await page.click('[data-task="screen"]');
  await sources(page, 'screen', 'mic');
  await page.evaluate(() => screenRecorder.actions.toggleSource('mic', false));
  await page.locator('#inspector .check, #inspector label').filter({ hasText: 'computer’s sound' }).locator('input').uncheck();
  check('the sound option shows at once', !/with sound/.test(await page.locator('.src').first().textContent()));
  await page.click('#recordBtn'); await phase(page, 'recording');
  await page.evaluate(() => drawScreen('#f00')); await page.waitForTimeout(400); await page.evaluate(() => drawScreen('#0f0'));
  await page.waitForTimeout(2600);
  await page.click('#stopBtn'); await phase(page, 'ready');
  const d = await doc(page);
  check('computer sound is not recorded when switched off', !d.tracks.screen.hasAudio);
  const v = await exported(page, 'webm', {}, 'still');
  check('a still screen exports at full length', d.duration > 2.8 && near(v.d, d.duration, 0.2), `file ${d.tracks.screen.duration}, shown ${d.duration}, export ${v.d}`);
  const px = pixel(v.file, 2.5, 600, 300);
  check('the last picture is held', px[1] > 200 && px[0] < 60, px.join());
  const [video] = await Promise.all([ctx.waitForEvent('page'), page.click('#toVideo')]);
  await video.waitForSelector('body.has-doc', { timeout: 30000 });
  const p = await video.evaluate(() => { const x = window.videoStudio.state.active; return { dur: x.duration, clips: x.clips.map(c => [c.kind, c.timelineStart, c.outSec - c.inSec, c.trackId]) }; });
  check('Video Studio holds the last picture too', near(p.dur, d.duration, 0.05) && p.clips.length === 2 && p.clips[0][3] === p.clips[1][3], JSON.stringify(p));
  await video.evaluate(() => window.videoStudio.player.seek(2)); await video.waitForTimeout(500);
  await video.screenshot({ path: path.join(out, 'held.png') });
  check('no console errors (still screen)', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

// ─── Cutting, zooming and subtitles ───────────────────────────────────────────
{
  // A microphone that speaks a sentence, is silent for three seconds and speaks again
  const speech = path.join(out, 'speech.wav'), jfk = new URL('../../video/tests/fixtures/jfk.mp3', import.meta.url).pathname;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', jfk, '-af', 'apad=pad_dur=3', '-ar', '48000', '-ac', '1', speech]);
  const talking = await chromium.launch({ args: [...args, '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${speech}`] });
  const { ctx, page, errors } = await session({}, 'light', talking);
  const near2 = (a, b, tol = 0.06) => near(a, b, tol);
  await record(page, 'both', 15);
  await page.waitForFunction(() => screenRecorder.state.active.wave, null, { timeout: 15000 });
  const full = await doc(page);
  // Pauses
  await page.click('#cutPauses');
  const p = await doc(page);
  check('the long pause is cut out', p.edit.cuts.some(c => c.end - c.start > 2 && c.end - c.start < 3.4), JSON.stringify(p.edit.cuts));
  await page.evaluate(() => screenRecorder.undo());
  check('undo brings the pause back', near2((await doc(page)).length, full.length, 0.001));
  // A part in the middle, by button, mouse and keyboard
  const seek = x => page.evaluate(v => screenRecorder.actions.seek(v), x);
  await seek(4);
  await page.click('#cutBtn');
  let cut = (await doc(page)).edit.cuts[0];
  check('a cut begins at the playhead', near2(cut.start, 4), JSON.stringify(cut));
  const track = await page.locator('.st-track').boundingBox(), at = s => track.x + track.width * s / full.duration, y = track.y + track.height / 2;
  await page.mouse.move(at(cut.end) + 3, y); await page.mouse.down(); await page.mouse.move(at(6) + 3, y, { steps: 6 }); await page.mouse.up();
  cut = (await doc(page)).edit.cuts[0];
  check('its end can be dragged', near2(cut.start, 4) && near2(cut.end, 6, 0.08), JSON.stringify(cut));
  check('the length shown is the shorter one', near2((await doc(page)).length, full.duration - (cut.end - cut.start)));
  await page.keyboard.press('Shift+ArrowRight');
  check('arrow keys move the end', near2((await doc(page)).edit.cuts[0].end, cut.end + 0.1, 0.01));
  cut = (await doc(page)).edit.cuts[0];
  await page.keyboard.press('Escape');
  await seek(3.4);
  await page.keyboard.press('Space');
  await page.waitForFunction(end => screenRecorder.viewer.player.time > end + 0.1, cut.end, { polling: 50, timeout: 3500 });
  check('playing leaps over the cut', true);
  await page.keyboard.press('Space');
  // Zoom on the corner of the picture
  await seek(8);
  await page.click('#zoomBtn');
  check('the whole picture is shown while placing', await page.locator('.rec-zoom').isVisible());
  const box = await page.locator('.rec-zoom').boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x - 900, box.y - 900, { steps: 5 }); await page.mouse.up();
  let z = (await doc(page)).edit.zooms[0];
  check('the frame stops at the edge of the picture', near2(z.x, 0.5 / z.scale, 0.001) && near2(z.y, 0.5 / z.scale, 0.001), JSON.stringify(z));
  await page.locator('#inspector input[type=range]').first().evaluate(n => { n.value = 3; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); });
  z = (await doc(page)).edit.zooms[0];
  check('the slider changes the zoom', z.scale === 3, z.scale);
  // Subtitles written from the speech
  await page.click('#autoSubs');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => screenRecorder.state.active.edit.subs.cues.length, null, { timeout: 120000 });
  let s = (await doc(page)).edit.subs.cues;
  const words = s.map(c => c.text).join(' ').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ');
  check('subtitles say what was said', /fellow americans? ask(ed)? not what your country can do for you/.test(words), words);
  check('subtitles are in order and inside the recording', s.every((c, i) => c.end > c.start && c.end <= full.duration + 0.05 && (!i || c.start >= s[i - 1].end - 0.01)), JSON.stringify(s.map(c => [c.start, c.end])));
  check('the list shows them', await page.locator('.cue textarea').count() === s.length);
  await page.locator('.cue textarea').first().fill('A better text');
  await page.keyboard.press('Tab');
  check('a text can be changed', (await doc(page)).edit.subs.cues[0].text === 'A better text');
  await page.screenshot({ path: path.join(out, 'edited.png') });
  const [srt] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => screenRecorder.actions.saveSubtitles('srt'))]);
  await srt.saveAs(path.join(out, 'subs.srt'));
  const text = fs.readFileSync(path.join(out, 'subs.srt'), 'utf8');
  const lastEnd = text.match(/--> (\S+)/g).at(-1).slice(4).split(/[:,]/).map(Number), lastSec = lastEnd[0] * 3600 + lastEnd[1] * 60 + lastEnd[2] + lastEnd[3] / 1000;
  const shown = await doc(page);
  check('the SRT file has the times of the shorter video', /^1\n00:00:\d\d,\d{3} --> 00:00:\d\d,\d{3}\nA better text\n/.test(text) && lastSec <= shown.length + 0.01, lastSec);
  // The exported file
  const v = await exported(page, 'mp4', {}, 'cuts');
  check('the export is shorter by the cut', near2(v.d, shown.length, 0.12), `${v.d} of ${full.duration}`);
  const sound = f => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', '8000', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length >> 2) * 4)); };
  await page.evaluate(() => screenRecorder.state.active.change('x', e => { window.keep = structuredClone(e); e.cuts = []; }));
  const whole = sound((await exported(page, 'wav', {}, 'whole')).file);
  await page.evaluate(() => screenRecorder.undo());
  const short = sound((await exported(page, 'wav', {}, 'short')).file);
  let worst = 0, when = 0;
  for (let i = 400; i < short.length - 400; i++) { const src = i < cut.start * 8000 ? i : i + Math.round((cut.end - cut.start) * 8000); if (Math.abs(i - cut.start * 8000) > 100) { const d = Math.abs(short[i] - (whole[src] ?? 0)); if (d > worst) { worst = d; when = i / 8000; } } }
  check('the sound after the cut is the right one', worst < 0.02, `${worst} at ${when} s, cut at ${cut.start}`);
  // A busy computer drops pieces of sound: what follows must keep its time, here and in Video Studio
  const holes = await page.evaluate(async () => {
    const { openInput, PcmReader } = await import('./js/media.js'), video = await import('../video/js/media.js'), { soundTimes } = await import('../shared/sound-spans.js');
    const { mb, input } = await openInput(screenRecorder.state.active.voiceTrack.blob), track = await input.getPrimaryAudioTrack(), target = new mb.BufferTarget();
    const out = new mb.Output({ format: new mb.WebMOutputFormat(), target }), to = new mb.EncodedAudioPacketSource('opus'), { times, step } = await soundTimes(mb, track);
    out.addAudioTrack(to); await out.start();
    const meta = { decoderConfig: await track.getDecoderConfig() }; let i = 0, n = 0;
    for await (const p of new mb.EncodedPacketSink(track).packets()) { const at = i++ * step; if (at > 1 && at < 2) continue; await to.add(p.clone({ timestamp: at, duration: step }), n++ ? undefined : meta); }
    await out.finalize();
    const file = new File([target.buffer], 'holes.webm', { type: 'video/webm' });
    const { input: again } = await openInput(file), found = (await soundTimes(mb, await again.getPrimaryAudioTrack())).times;
    const read = async from => { const r = await PcmReader.open(file), L = new Float32Array(24000); r.start(from); await r.mix([L, new Float32Array(24000)], 24000, 1); r.close(); return L; };
    const whole = await (async () => { const r = await PcmReader.open(file), L = new Float32Array(48000 * 5); r.start(0); await r.mix([L, new Float32Array(L.length)], L.length, 1); r.close(); return L; })();
    const part = await read(4), buf = (await video.decodeAudio({ file, hasAudio: true })).getChannelData(0);
    const off = (x, a) => { let best = [Infinity, 0]; for (let s = -4800; s <= 4800; s += 8) { let e = 0; for (let k = 0; k < 24000; k += 24) e += Math.abs((x[a + s + k] || 0) - part[k]); if (e < best[0]) best = [e, s]; } return best[1]; };
    let hole = 0; for (let k = 48000 * 1.2; k < 48000 * 1.9; k++) hole = Math.max(hole, Math.abs(whole[k]), Math.abs(buf[k]));
    return { packets: [times.length, found.length], recorder: off(whole, 192000), video: off(buf, 192000), hole };
  });
  check('holes in a recording do not move the sound after them', holes.packets[1] < holes.packets[0] - 10 && holes.recorder === 0 && Math.abs(holes.video) < 480 && holes.hole < 0.001, JSON.stringify(holes));
  const mid = await page.evaluate(id => { const d = screenRecorder.state.active, q = d.edit.zooms.find(x => x.id === id); return d.toOut((q.start + q.end) / 2); }, z.id);
  const picture = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(mid), '-i', v.file, '-frames:v', '1', '-vf', 'scale=16:9:flags=area,format=rgba', '-f', 'rawvideo', '-']);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(mid), '-i', v.file, '-frames:v', '1', path.join(out, 'zoomed.png')]);
  const same = await page.evaluate(async ([t, file]) => {   // the picture at that moment with the zoom and without it, next to the file's
    const d = screenRecorder.state.active, img = async () => { const b = await createImageBitmap(await screenRecorder.ops.stillFrame(d, t)); const c = new OffscreenCanvas(16, 9), g = c.getContext('2d'); g.drawImage(b, 0, 0, 16, 9); return [...g.getImageData(0, 0, 16, 9).data]; };
    const a = await img(); d.change('x', e => { e.zooms = []; }); const b = await img(); screenRecorder.undo();
    const diff = (p, q) => p.reduce((n, x, i) => n + Math.abs(x - q[i]), 0) / p.length;
    return [diff(a, b), diff(a, file), diff(b, file)];
  }, [(z.start + z.end) / 2, [...picture]]);
  check('the export zooms in like the preview', same[0] > 4 && same[1] < same[2] * 0.6, same.map(n => n.toFixed(1)).join());
  // Kept when reopened
  await page.waitForTimeout(1200);
  const id = await page.evaluate(() => screenRecorder.state.active.id);
  await page.evaluate(() => screenRecorder.closeDoc(screenRecorder.state.active));
  await page.evaluate(x => screenRecorder.actions.openTake(x), id);
  await phase(page, 'ready');
  const again = await doc(page);
  check('cuts, zooms and subtitles are kept', again.edit.cuts.length === 1 && again.edit.zooms.length === 1 && again.edit.subs.cues.length === s.length, JSON.stringify(again.edit.cuts));
  // Video Studio gets the pieces, the zoom and the subtitles
  const [video] = await Promise.all([ctx.waitForEvent('page'), page.click('#toVideo')]);
  await video.waitForSelector('body.has-doc', { timeout: 30000 });
  const q = await video.evaluate(() => { const x = window.videoStudio.state.active; return { dur: x.duration, clips: x.clips.map(c => ({ kind: c.kind, at: c.timelineStart, end: c.timelineStart + c.outSec - c.inSec, track: c.trackId, in: c.inSec, crop: c.crop })) }; });
  const screens = q.clips.filter(c => c.kind === 'video' && c.crop && c.crop.w < 0.4);
  check('Video Studio gets the same length', near2(q.dur, shown.length, 0.1), JSON.stringify(q.dur));
  check('Video Studio gets the subtitles', q.clips.filter(c => c.kind === 'text').length === s.length, q.clips.map(c => c.kind).join());
  check('Video Studio shows the enlarged part', screens.length === 1 && near2(screens[0].crop.w, 1 / 3, 0.01), JSON.stringify(screens));
  await video.evaluate(t => window.videoStudio.player.seek(t), mid); await video.waitForTimeout(700);
  await video.screenshot({ path: path.join(out, 'video-cuts.png') });
  // Take the cut back
  await page.bringToFront();
  await page.locator('.is-cuts').hover();
  await page.locator('.is-cuts .st-x').click();
  check('the × puts the part back', near2((await doc(page)).length, full.duration, 0.01));
  check('no console errors (cutting)', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
  await talking.close();
}

// ─── No permission ────────────────────────────────────────────────────────────
{
  const strict = await chromium.launch({ args });   // nobody answers yes here
  const { page, errors, ctx } = await session({ permissions: [] }, 'light', strict);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
  await page.click('[data-task="camera"]');
  await page.waitForSelector('.toast');
  check('blocked camera is explained', /blocked/.test(await page.locator('.toast').first().textContent()));
  check('cannot record without a source', await page.locator('#recordBtn').isDisabled());
  check('no console errors (blocked)', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
  await strict.close();
}

// ─── Phone ────────────────────────────────────────────────────────────────────
{
  const { ctx, page, errors } = await session(devices['Pixel 7']);
  check('phone: screen modes are off', await page.locator('[data-task="both"]').isDisabled() && await page.locator('[data-task="screen"]').isDisabled());
  await page.screenshot({ path: path.join(out, 'phone-start.png') });
  await page.click('[data-task="camera"]');
  await sources(page, 'camera', 'mic');
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, 'phone-setup.png') });
  await page.click('#recordBtn'); await phase(page, 'recording'); await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, 'phone-rec.png') });
  await page.click('#stopBtn'); await phase(page, 'ready');
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, 'phone-ready.png') });
  check('phone: no sideways scrolling', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.click('#toolbar [data-id="inspector"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'phone-panel.png') });
  check('no console errors (phone)', !errors.length, errors.slice(0, 4).join(' | '));
  await ctx.close();
}

await browser.close();
const bad = results.filter(r => !r[1]);
console.log(`\n${results.length - bad.length}/${results.length} passed`);
process.exit(bad.length ? 1 : 0);
