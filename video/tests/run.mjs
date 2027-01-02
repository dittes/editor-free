// End-to-end tests for Video Studio. Needs ffmpeg and ffprobe.
//   sh tests/fixtures.sh /tmp/video-fx && node tests/run.mjs [url] [outDir] [fixtureDir]
// SECTIONS=edit,several,path,convert,export,cuts,effects,sound,kept,templates,slots,lower,speech,phone picks parts. Fails on any console error
// or warning, any request to another server and any failed check.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] || 'http://localhost:8140/video/', out = process.argv[3] || '/tmp/video-out', fx = process.argv[4] || '/tmp/video-fx';
const sections = (process.env.SECTIONS || 'edit,several,path,convert,export,cuts,effects,sound,kept,templates,slots,lower,speech,phone').split(',');
const own = new URL('./fixtures/', import.meta.url).pathname, engine = process.env.BROWSER || 'chromium';
fs.mkdirSync(out, { recursive: true });
let failed = 0, passed = 0;
const check = (name, ok, info = '') => { ok ? passed++ : failed++; console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`); };
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

async function session(opts = {}, lang = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, acceptDownloads: true, ...opts });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); window.__testDownloads = true; delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [], requests = [];
  page.setDefaultTimeout(10000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall due to ReadPixels/.test(m.text())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message} ${e.stack?.split('\n')[1] || ''}`));
  page.on('request', r => { requests.push(r.url()); if (!r.url().startsWith(new URL(url).origin) && !/^(data|blob):/.test(r.url())) errors.push(`outside request: ${r.url()}`); });
  await page.goto(url);
  await page.waitForSelector('.start-card');
  await page.evaluate(() => {
    const V = window.videoStudio;
    window.D = () => V.state.active;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    window.T = {
      wait,
      file: ([name, b64]) => new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, { type: { mp4: 'video/mp4', png: 'image/png', mp3: 'audio/mpeg', srt: 'application/x-subrip' }[name.split('.').pop()] || '' }),
      open: async list => { await V.openFiles(list.map(T.file)); },
      /** The preview at a moment, as an ImageData of w × h. */
      async frame(time, w = 64, h = 36) {
        V.player.pause(); V.player.seek(time);
        for (let i = 0; i < 100; i++) { await wait(30); if (![...V.player.els.values()].some(r => r.el && (r.el.seeking || r.el.readyState < 2))) break; }
        await wait(60);
        // Plain averages of the full-size picture, like ffmpeg's area filter in still()
        const img = await createImageBitmap(await V.player.snapshot()), W = img.width, H = img.height, c = new OffscreenCanvas(W, H), g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, W, H).data, res = [];
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const sum = [0, 0, 0], x0 = Math.floor(x * W / w), x1 = Math.floor((x + 1) * W / w), y0 = Math.floor(y * H / h), y1 = Math.floor((y + 1) * H / h);
          for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) for (let k = 0; k < 3; k++) sum[k] += px[(j * W + i) * 4 + k];
          res.push(...sum.map(v => v / ((x1 - x0) * (y1 - y0))));
        }
        return res;
      },
      b64: async blob => { const a = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); },
      clips: () => D().clips.map(c => ({ kind: c.kind, start: +c.timelineStart.toFixed(3), dur: +((c.outSec - c.inSec) / (c.speed || 1)).toFixed(3), tr: c.transition?.type || null })),
    };
  });
  return { ctx, page, errors, requests, close: async tag => { check(`${tag}: no console errors`, !errors.length, errors.slice(0, 4).join(' | ')); await ctx.close(); } };
}
const data = name => [path.basename(name), fs.readFileSync(name.includes('/') ? name : path.join(fx, name)).toString('base64')];
const open = (page, ...names) => page.evaluate(l => T.open(l), names.map(data));
const save = async (page, name, run) => { const wait = page.waitForEvent('download', { timeout: 60000 }); await run(); const d = await wait, to = path.join(out, name || d.suggestedFilename()); await d.saveAs(to); return { to, name: d.suggestedFilename(), size: fs.statSync(to).size }; };
/** Pick files in the system dialog that `run` opens. */
const choose = async (page, run, names) => { const wait = page.waitForEvent('filechooser'); await run(); await (await wait).setFiles(names.map(n => path.join(fx, n))); };
const toDisk = async (page, name, fn, arg) => { const b = await page.evaluate(fn, arg), to = path.join(out, name); fs.writeFileSync(to, Buffer.from(b, 'base64')); return to; };
const probe = f => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]).toString());
const stream = (p, type) => p.streams.find(s => s.codec_type === type) || {};
// Firefox's encoder converts colours by BT.601 but labels them BT.709: read its files the way they were written
const MATRIX = engine === 'firefox' ? ':in_color_matrix=bt601' : '';
/** One picture of a finished file, as rgb numbers of w × h. */
const still = (f, time, w = 64, h = 36) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(time), '-i', f, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area${MATRIX}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])];
const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
/** The colour in the middle of a small picture. */
const mid = (p, x = 0.5, y = 0.5, w = 64, h = 36) => { const i = (Math.floor(y * h) * w + Math.floor(x * w)) * 3; return p.slice(i, i + 3); };
const near = (a, b, d = 24) => a.length === 3 && a.every((v, i) => Math.abs(v - b[i]) <= d);
const RED = [192, 24, 24], BLUE = [24, 48, 192];
/** Loudness of one tone (in dB) in part of a file. */
const tone = (f, hz, from, len) => +/mean_volume: (-?[\d.]+|-inf)/.exec(execFileSync('sh', ['-c', `ffmpeg -hide_banner -ss ${from} -t ${len} -i "${f}" -af "bandpass=f=${hz}:width_type=h:w=40,bandpass=f=${hz}:width_type=h:w=40,volumedetect" -vn -f null - 2>&1`]).toString())[1].replace('-inf', '-99');
const render = (page, name, opts) => toDisk(page, name, async o => T.b64(await videoStudio.ops.renderVideo(D(), { format: 'mp4', width: 640, height: 360, fps: 30, ...o })), opts);

// ─── Importing, cutting, undo, projects, subtitle files ───────────────────────
if (sections.includes('edit')) {
  const { page, close } = await session();
  await open(page, 'red.mp4', 'blue.mp4');
  let clips = await page.evaluate(() => T.clips());
  check('two videos lie one after another', clips.length === 2 && clips[1].start === clips[0].dur && Math.abs(clips[0].dur - 6) < 0.05, clips);
  check('project takes the size of the video', await page.evaluate(() => D().settings.width === 640 && D().settings.height === 360));
  check('preview shows the first clip', near(mid(await page.evaluate(() => T.frame(2))), RED));
  check('preview shows the second clip', near(mid(await page.evaluate(() => T.frame(8))), BLUE));
  await page.evaluate(() => { videoStudio.player.seek(2); });
  await page.keyboard.press('s');
  check('S splits at the playhead', (await page.evaluate(() => T.clips())).length === 3);
  await page.evaluate(() => { const c = D().clips.find(c => c.timelineStart > 1.9 && c.timelineStart < 2.1); videoStudio.state.selection = c.id; videoStudio.actions.deleteSelected(true); });
  check('ripple delete closes the gap', await page.evaluate(() => Math.abs(D().duration - 8) < 0.05), await page.evaluate(() => D().duration));
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  check('undo brings both clips back', (await page.evaluate(() => T.clips())).length === 2);
  await page.evaluate(() => { const d = D(); d.change('Speed', () => d.setSpeed(d.clips[0], 2)); });
  check('double speed halves the length and moves the next clip', await page.evaluate(() => { const c = T.clips(); return Math.abs(c[0].dur - 3) < 0.03 && Math.abs(c[1].start - 3) < 0.03; }));
  await open(page, 'lines.srt');
  check('subtitle file is read', await page.evaluate(() => D().clipsOn(D().subtitleTrack().id).map(c => c.text).join('|')) === 'First line|Second line');
  const srt = await save(page, 'back.srt', () => page.evaluate(() => videoStudio.actions.exportSubtitles('srt')));
  check('subtitles are written with the same times', /00:00:00,500 --> 00:00:01,500\s+First line/.test(fs.readFileSync(srt.to, 'utf8')));
  await page.evaluate(() => { const d = D(); d.change('x', () => { d.setTransition(d.clips[1], { type: 'push', dir: 'up', dur: 0.5 }); d.clips[0].motion = 'in'; }); });
  const before = await page.evaluate(() => JSON.stringify(D().toJSON().clips));
  const proj = await save(page, 'p.vstudio', () => page.evaluate(() => { void videoStudio.saveProject(); }));
  await page.evaluate(async f => { await T.open([f]); }, data(proj.to));
  await page.waitForFunction(() => videoStudio.state.docs.length === 2);
  check('saved project opens again unchanged', await page.evaluate(b => JSON.stringify(D().toJSON().clips) === b, before));
  check('and still plays its video', near(mid(await page.evaluate(() => T.frame(1.2))), RED));
  await page.evaluate(() => { videoStudio.player.seek(0); void videoStudio.player.play(); });
  await page.waitForTimeout(1500);
  check('playing moves on', await page.evaluate(() => videoStudio.player.time) > 0.6, await page.evaluate(() => +videoStudio.player.time.toFixed(2)));
  await page.evaluate(() => videoStudio.player.pause());
  await close('edit');
}

// ─── Several clips at once ────────────────────────────────────────────────────
if (sections.includes('several')) {
  const { page, close } = await session();
  await open(page, 'red.mp4', 'blue.mp4', 'short.mp4', 'yellow.png');
  const spot = (i, x = 0.5) => page.evaluate(([n, q]) => { const r = document.querySelector(`[data-clip="${D().clips[n].id}"]`).getBoundingClientRect(); return [r.left + r.width * q, r.top + r.height / 2]; }, [i, x]);
  const picked = () => page.evaluate(() => videoStudio.state.selected.map(id => D().clips.findIndex(c => c.id === id)).sort().join());
  const starts = () => page.evaluate(() => D().clips.map(c => +c.timelineStart.toFixed(2)));
  const click = async (i, keys = []) => { for (const k of keys) await page.keyboard.down(k); await page.mouse.click(...await spot(i)); for (const k of keys) await page.keyboard.up(k); };
  await page.waitForTimeout(300);
  await click(0); await click(1, ['Shift']); await click(3, ['Control']);
  check('Shift and Ctrl add clips to the selection', await picked() === '0,1,3', await picked());
  check('the panel says how many', /3 clips selected/.test(await page.locator('#inspector').innerText()));
  await click(1, ['Shift']);
  check('a second click takes one out', await picked() === '0,3');
  await click(3);
  check('a plain click keeps only that clip', await picked() === '3');
  // A frame drawn with the mouse, from below the tracks
  const [ax, ay] = await spot(1, 0.9), [bx, by] = await spot(3, 0.3), low = await page.evaluate(() => { const r = document.querySelector('.tl-drop-row .tl-lane').getBoundingClientRect(); return Math.min(r.top + 10, document.querySelector('.tl-scroll').getBoundingClientRect().bottom - 8); });
  await page.evaluate(() => videoStudio.player.seek(1));
  await page.mouse.move(ax, low); await page.mouse.down(); await page.mouse.move(bx - 20, by, { steps: 4 }); await page.mouse.move(bx, by);
  await page.screenshot({ path: path.join(out, 'several-frame.png') });
  await page.mouse.up();
  check('a frame selects what it touches and leaves the playhead alone', await picked() === '1,2,3' && await page.evaluate(() => videoStudio.player.time) === 1, [await picked(), ay]);
  const was = await starts(), pps = await page.evaluate(() => videoStudio.viewer.timeline.pps);
  await page.evaluate(() => { videoStudio.viewer.timeline.snapBtn.click(); });
  const [cx, cy] = await spot(2);
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 30, cy, { steps: 3 }); await page.mouse.move(cx + pps, cy); await page.mouse.up();
  let now = await starts();
  check('dragging one moves them all and nothing is cut', now[0] === 0 && [1, 2, 3].every(i => Math.abs(now[i] - was[i] - 1) < 0.05) && (await page.evaluate(() => T.clips().map(c => c.dur))).join() === '6,6,1,5', now);
  await page.keyboard.press('Control+z');
  check('one undo brings them all back', (await starts()).join() === was.join());
  // To the left they stop together at the start
  await page.evaluate(() => { D().change('x', () => { for (const c of D().clips) c.timelineStart += 1; }); });
  await page.keyboard.press('Control+a');
  const [dx, dy] = await spot(1);
  await page.mouse.move(dx, dy); await page.mouse.down(); await page.mouse.move(dx - 30, dy, { steps: 2 }); await page.mouse.move(dx - 3 * pps, dy); await page.mouse.up();
  check('at the start of the video they keep their distances', (await starts()).join() === was.join(), await starts());
  // Another track
  await page.evaluate(() => videoStudio.actions.addTrack('video'));
  const up = await page.evaluate(() => { const r = document.querySelectorAll('.tl-lane[data-kind=video]')[0].getBoundingClientRect(); return r.top + r.height / 2; });
  const [ex, ey] = await spot(1);
  await page.mouse.move(ex, ey); await page.mouse.down(); await page.mouse.move(ex, ey - 10, { steps: 2 }); await page.mouse.move(ex, up); await page.mouse.up();
  check('they change tracks together', await page.evaluate(() => { const tr = D().tracks.filter(t => t.kind === 'video')[0].id; return D().clips.length === 4 && D().clips.every(c => c.trackId === tr); }));
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  // Copies, speed, mute, ripple delete
  await click(0); await click(1, ['Shift']);
  await page.keyboard.press('Control+d');
  let list = await page.evaluate(() => T.clips().sort((a, b) => a.start - b.start).map(c => [c.start, c.dur].map(Math.round).join('+')).join(' '));
  check('duplicates follow as a group, the rest moves along', list === '0+6 6+6 12+6 18+6 24+1 25+5', list);
  await page.keyboard.press('Shift+Delete');
  check('ripple delete takes the group out again', (await starts()).join() === was.join(), await starts());
  await page.keyboard.press('Control+a');
  await page.evaluate(() => videoStudio.actions.setSpeed(2));
  list = await page.evaluate(() => T.clips().map(c => [c.start, c.dur].join('+')).join(' '));
  check('one speed for all videos, without gaps', list === '0+3 3+3 6+0.5 6.5+5', list);
  await page.keyboard.press('m');
  check('M mutes all', await page.evaluate(() => D().clips.filter(c => c.kind === 'video').every(c => c.muted)));
  await page.locator('#inspector .prop', { hasText: 'Look' }).locator('select').selectOption('mono');
  check('a look for all pictures', await page.evaluate(() => D().clips.every(c => c.fx?.look === 'mono')));
  await page.evaluate(() => { videoStudio.player.seek(1); });
  await page.screenshot({ path: path.join(out, 'several.png') });
  // Copy into another project: the files go along
  await page.keyboard.press('Control+c');
  await page.evaluate(() => { videoStudio.newProject(); videoStudio.player.seek(0); });
  await page.keyboard.press('Control+v');
  check('pasting into another project brings the files', await page.evaluate(() => D().clips.length === 4 && D().clips.every(c => D().source(c.sourceId))) && (await starts()).join() === '0,3,6,6.5', await starts());
  const p = mid(await page.evaluate(() => T.frame(1)));
  check('and they can be seen', p[0] > 30 && Math.abs(p[0] - p[1]) < 4, p);
  // On the video: two pictures and a text move together
  await page.evaluate(() => { const V = videoStudio, d = D(); d.change('x', () => { d.clips.splice(1); Object.assign(d.clips[0], { fit: 'custom' }); Object.assign(d.clips[0].transform, { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }); }); V.player.seek(1); V.actions.addText({}); V.viewer.finishEditing(); });
  await page.keyboard.press('Control+a');
  const st = await page.locator('.vs-stage').boundingBox(), before = await page.evaluate(() => D().clips.map(c => [c.transform.x, c.transform.y]));
  await page.mouse.move(st.x + st.width * 0.25, st.y + st.height * 0.25); await page.mouse.down(); await page.mouse.move(st.x + st.width * 0.3, st.y + st.height * 0.3, { steps: 2 }); await page.mouse.move(st.x + st.width * 0.38, st.y + st.height * 0.34); await page.mouse.up();
  const after = await page.evaluate(() => D().clips.map(c => [c.transform.x, c.transform.y]));
  check('on the video they move together', after.length === 2 && after.every((a, i) => Math.abs(a[0] - before[i][0] - 0.13) < 0.02 && Math.abs(a[1] - before[i][1] - 0.09) < 0.02), [before, after]);
  await page.evaluate(() => { const d = D(); d.track(d.clips[0].trackId).locked = true; });
  await page.keyboard.press('Delete');
  check('clips on a locked track stay', await page.evaluate(() => D().clips.length === 1 && D().clips[0].kind === 'video'));
  // What lay on top is on top in the other project too, whichever clip was chosen first
  const order = await page.evaluate(() => {
    const V = videoStudio, stack = () => { const d = D(); return d.tracks.flatMap(tr => d.clips.filter(c => c.trackId === tr.id).map(c => c.name)).join(); };
    const file = D().sources.find(s => s.name === 'yellow.png') || D().sources[0];
    V.newProject(); const d = D(); d.sources.push(file);
    d.change('x', () => { const low = d.tracks.find(x => x.kind === 'video').id, up = d.addTrack('video').id; d.clips.push({ ...d.makeClip(file, { trackId: up }), name: 'upper' }, { ...d.makeClip(file, { trackId: low }), name: 'lower' }); });
    return stack();
  });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.evaluate(() => { videoStudio.newProject(); videoStudio.player.seek(0); });
  await page.keyboard.press('Control+v');
  const pasted = await page.evaluate(() => { const d = D(); return d.tracks.flatMap(tr => d.clips.filter(c => c.trackId === tr.id).map(c => c.name)).join(); });
  check('pasted clips keep what lies on top', order === 'upper,lower' && pasted === order, [order, pasted]);
  await close('several');
}

// ─── Movement along a path ────────────────────────────────────────────────────
if (sections.includes('path')) {
  const { page, close } = await session();
  await open(page, 'red.mp4', 'yellow.png');
  // The yellow picture, small, above the video for 4 seconds
  await page.evaluate(() => { const d = D(); d.change('x', () => { const c = d.clips[1], tr = d.addTrack('video'); Object.assign(c, { trackId: tr.id, timelineStart: 0, outSec: 4, fit: 'custom' }); Object.assign(c.transform, { x: 0.1, y: 0.4, w: 0.15, h: 0.2 }); }); });
  const YELLOW = [224, 160, 16];
  /** Middle of everything yellow in a 64 × 36 picture, as fractions. */
  const where = p => { let n = 0, x = 0, y = 0; for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 90 && p[i + 2] < 90) { n++; x += (i / 3) % 64 + 0.5; y += Math.floor(i / 3 / 64) + 0.5; } return n ? [x / n / 64, y / n / 36, n] : null; };
  const at = async t => where(await page.evaluate(s => T.frame(s), t));
  const close2 = (a, b, d = 0.02) => !!a && Math.abs(a[0] - b[0]) < d && Math.abs(a[1] - b[1]) < d;
  const choose1 = () => page.evaluate(() => { const c = D().clips[1]; document.querySelector(`[data-clip="${c.id}"]`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })); dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); });
  await choose1();
  check('without a path it stays in its place', close2(await at(0.1), [0.175, 0.5]) && close2(await at(3.8), [0.175, 0.5]), await at(3.8));
  await page.evaluate(() => videoStudio.player.seek(0));
  await page.locator('[data-act="path"]').click();
  const st = await page.locator('.vs-stage').boundingBox(), P = (x, y) => [st.x + st.width * x, st.y + st.height * y];
  await page.mouse.click(...P(0.5, 0.2)); await page.mouse.click(...P(0.8, 0.5));
  await page.screenshot({ path: path.join(out, 'path.png') });
  const pts = await page.evaluate(() => D().clips[1].path.pts);
  check('two clicks make a path that begins at the clip', pts.length === 3 && pts[0].join() === '0,0' && Math.abs(pts[2][0] - 0.625) < 0.01, pts);
  await page.keyboard.press('Escape');
  await page.locator('#inspector .prop', { hasText: 'Pace' }).locator('select').selectOption('');
  const seen = []; for (const t of [0, 1, 2, 3, 3.96]) seen.push(await at(t));
  check('it goes from the first to the last point', close2(seen[0], [0.175, 0.5]) && close2(seen[2], [0.5, 0.2], 0.03) && close2(seen[4], [0.8, 0.5], 0.03), seen);
  check('on a round line, at an even pace', seen[1][1] < 0.34 && Math.abs(seen[1][0] - 0.175 - (0.8 - seen[3][0])) < 0.04, seen);
  const f = await render(page, 'path.mp4', { audio: false });
  for (const [i, t] of [[1, 1], [3, 3]]) check(`the file shows it at the same place after ${t} s`, close2(where(still(f, t)), seen[i], 0.015), [where(still(f, t)), seen[i]]);
  // Points: drag, add between, remove, keyboard
  await page.evaluate(() => videoStudio.player.seek(0));
  const spot = sel => page.evaluate(q => { const b = [...document.querySelectorAll(q)].at(-1).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, sel), dot = i => spot(`.vs-dot[data-i="${i}"]`);
  const pull = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2); await page.mouse.move(...to); await page.mouse.up(); };
  await pull(await dot(2), P(0.8, 0.8));
  check('a point can be dragged', close2(await at(3.98), [0.8, 0.8], 0.03), await at(3.98));
  await page.evaluate(() => videoStudio.player.seek(0));
  await pull(await spot('.vs-dot.mid'), P(0.9, 0.4));
  check('a point can be added between two others', await page.evaluate(() => D().clips[1].path.pts.length) === 4);
  await page.mouse.dblclick(...await dot(2));
  check('a double-click removes it', await page.evaluate(() => D().clips[1].path.pts.length) === 3);
  await page.locator('.vs-dot[data-i="1"]').focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  check('arrow keys move a point and stay on it', await page.evaluate(() => Math.abs(D().clips[1].path.pts[1][0] - 0.345) < 0.006 && document.activeElement.dataset.i === '1' && videoStudio.player.time === 0), await page.evaluate(() => D().clips[1].path.pts[1]));
  // Moving the clip moves its path
  const b0 = await at(2);
  await page.evaluate(() => videoStudio.player.seek(0));
  await pull(P(0.13, 0.44), P(0.13, 0.54));
  check('moving the clip takes the path along', close2(await at(2), [b0[0], b0[1] + 0.1], 0.025), [b0, await at(2)]);
  // A cut in the middle changes nothing in the movement
  const whole = []; for (const t of [0.5, 1.5, 2.5, 3.5]) whole.push(await at(t));
  await page.evaluate(() => { videoStudio.player.seek(1.8); });
  await page.keyboard.press('s');
  const halves = []; for (const t of [0.5, 1.5, 2.5, 3.5]) halves.push(await at(t));
  check('a cut clip goes on along its path', await page.evaluate(() => D().clips.length) === 3 && whole.every((w, i) => close2(w, halves[i], 0.01)), [whole, halves]);
  await page.keyboard.press('Control+z');
  await choose1();
  // Size, direction, time
  await page.evaluate(() => { const c = D().clips[1]; D().change('x', () => { Object.assign(c.path, { size: 2, start: 1, dur: 1 }); }); });
  const a = await at(0.9), z = await at(2.5);
  check('it waits, goes and grows', close2(a, [0.175, 0.6], 0.02) && z[2] > a[2] * 2.6 && z[2] < a[2] * 4.6, [a, z]);
  const g = await render(page, 'path-size.mp4', { audio: false });
  check('and so does the file', close2(where(still(g, 2.5)), z, 0.015) && Math.abs(where(still(g, 2.5))[2] - z[2]) < z[2] * 0.08);
  // A hand-drawn line, ready-made paths, text
  await page.locator('[data-act="path-remove"]').click();
  check('the path can be removed', await page.evaluate(() => !D().clips[1].path));
  await page.evaluate(() => videoStudio.player.seek(0));
  await page.keyboard.press('p');
  await page.mouse.move(...P(0.15, 0.62)); await page.mouse.down();
  for (let i = 1; i <= 24; i++) await page.mouse.move(...P(0.15 + i * 0.025, 0.62 - Math.sin(i / 24 * Math.PI) * 0.4));
  await page.mouse.up();
  const drawn = await page.evaluate(() => D().clips[1].path.pts);
  check('a drawn line becomes a few points, from where the clip is', drawn.length >= 3 && drawn.length <= 12 && Math.hypot(...drawn[0]) < 0.01 && Math.abs(drawn.at(-1)[0] - 0.6) < 0.02, drawn.length);
  await page.keyboard.press('Escape');
  for (const id of ['left', 'circle']) {
    await page.locator('[data-act="path-remove"]').click();
    await page.locator(`[data-path="${id}"]`).click();
    const s = [await at(0), await at(id === 'left' ? 1.5 : 2), await at(3.98)];
    check(`ready-made: ${id}`, id === 'left' ? !s[0] && close2(s[1], [0.175, 0.6], 0.02) : close2(s[0], s[2], 0.02) && !close2(s[0], s[1], 0.1), s);
  }
  await page.evaluate(() => { const V = videoStudio; V.player.seek(1); V.actions.addText({}); V.viewer.finishEditing(); D().change('x', () => { const c = D().clips.at(-1); c.style.size = 0.2; c.style.look = undefined; }); });
  const t0 = await page.evaluate(() => T.frame(1.2)), moved = await page.evaluate(async () => { D().change('x', () => { D().clips.at(-1).path = { pts: [[0, 0], [0, -0.4]], curve: true, ease: '', turn: true, size: 1, start: 0, dur: 0.1 }; }); return T.frame(1.2); });
  check('texts can move as well', diff(t0, moved) > 2, diff(t0, moved).toFixed(1));
  const keep = await save(page, 'path.vstudio', () => page.evaluate(() => { void videoStudio.saveProject(); }));
  const json = await page.evaluate(() => JSON.stringify(D().clips));
  await page.evaluate(async x => { await T.open([x]); }, data(keep.to));
  await page.waitForFunction(() => videoStudio.state.docs.length === 2);
  check('paths are saved in the project', await page.evaluate(j => JSON.stringify(D().clips) === j, json));
  await close('path');
}

// ─── Videos the browser cannot play (HEVC) ────────────────────────────────────
if (sections.includes('convert')) {
  const { page, close } = await session();
  const can = await page.evaluate(() => document.createElement('video').canPlayType('video/mp4; codecs="hvc1.2.4.L120.B0"'));
  if (can) console.log('– this browser plays HEVC: nothing to convert');
  else {
    const opening = open(page, 'iphone.mov', 'red.mp4');
    await page.waitForSelector('.dialog');
    check('opening an HEVC video offers to convert it', /iphone\.mov/.test(await page.locator('.dialog').innerText()));
    await page.screenshot({ path: path.join(out, 'convert.png') });
    await page.click('.dialog .btn:not(.primary)');
    await opening;
    await page.evaluate(() => videoStudio.player.seek(0.5));
    check('after a No the picture says why it is black', await page.locator('.vs-notice [data-act="convert"]').isVisible());
    await page.screenshot({ path: path.join(out, 'notice.png') });
    await page.click('.vs-notice [data-act="convert"]');
    await page.waitForFunction(() => D().sources[0].playable && !document.querySelector('.progress-backdrop'), null, { timeout: 90000 });
    const s = await page.evaluate(() => { const s = D().sources[0]; return { w: s.width, h: s.height, dur: s.duration, sound: s.hasAudio, dirty: D().dirty }; });
    check('it is converted upright, with its sound', s.w === 360 && s.h === 640 && Math.abs(s.dur - 1) < 0.1 && s.sound && s.dirty, s);
    const p = await page.evaluate(() => T.frame(0.5));
    check('the picture is there, in the right colours', near(mid(p, 0.5, 0.25), RED) && near(mid(p, 0.5, 0.75), BLUE) && await page.locator('.vs-notice').isHidden(), [mid(p, 0.5, 0.25), mid(p, 0.5, 0.75)]);
    const f = still(await render(page, 'iphone.mp4', { width: 360, height: 640, end: 1 }), 0.5);
    check('and it can be exported', diff(f, p) < 6, diff(f, p).toFixed(1));
    // Into an open project, two at once: one question
    void page.evaluate(l => { void videoStudio.actions.importFiles(l.map(T.file), {}); }, [data('iphone.mov'), ['second.mov', data('iphone.mov')[1]]]);
    await page.waitForSelector('.dialog');
    check('several videos are asked about once', /2 of these videos/.test(await page.locator('.dialog').innerText()));
    await page.click('.dialog .btn.primary');
    await page.waitForFunction(() => D().sources.length === 4 && D().sources.every(s => s.playable), null, { timeout: 90000 });
    check('and both are converted', true);
  }
  await close('convert');
}

// ─── Every export format ──────────────────────────────────────────────────────
if (sections.includes('export')) {
  const { page, close } = await session();
  await open(page, 'red.mp4', 'blue.mp4');
  await page.evaluate(() => { const d = D(); d.change('x', () => { d.clips[0].outSec = 2; d.clips[1].outSec = 2; d.closeGaps(d.clips[0].trackId); }); });
  for (const format of ['mp4', 'webm']) {
    const f = await render(page, `out.${format}`, { format }), p = probe(f), v = stream(p, 'video'), a = stream(p, 'audio');
    check(`${format}: size, length and codecs`, v.width === 640 && v.height === 360 && Math.abs(p.format.duration - 4) < 0.15 && (format === 'mp4' ? v.codec_name === 'h264' && a.codec_name === 'aac' : /vp[89]|av1/.test(v.codec_name) && a.codec_name === 'opus'), [v.codec_name, a.codec_name, p.format.duration]);
    check(`${format}: pictures in the right order`, near(mid(still(f, 1)), RED) && near(mid(still(f, 3)), BLUE), [mid(still(f, 1)), mid(still(f, 3))]);
    check(`${format}: sound in the right order`, tone(f, 440, 0.3, 1.2) > tone(f, 880, 0.3, 1.2) + 15 && tone(f, 880, 2.5, 1.2) > tone(f, 440, 2.5, 1.2) + 15);
  }
  for (const format of ['mp3', 'wav']) {
    const p = probe(await toDisk(page, `out.${format}`, async f => T.b64(await videoStudio.ops.renderAudio(D(), { format: f })), format));
    check(`${format}: sound only, whole length`, p.streams.length === 1 && Math.abs(p.format.duration - 4) < 0.15, [p.streams[0].codec_name, p.format.duration]);
  }
  const g = probe(await toDisk(page, 'out.gif', async () => T.b64(await videoStudio.ops.renderGif(D(), { width: 160, fps: 5, end: 3 }))));
  check('gif: size and length', stream(g, 'video').codec_name === 'gif' && stream(g, 'video').width === 160 && Math.abs(g.format.duration - 3) < 0.3, g.format.duration);
  await page.evaluate(() => { videoStudio.runTool('export'); });
  await page.waitForSelector('.dialog');
  const d = await save(page, 'dialog.mp4', () => page.click('.dialog .btn.primary'));
  check('export dialog delivers a file', probe(d.to).format.duration > 3.8, d.name);
  await close('export');
}

// ─── Transitions: preview, finished file, sound, undo ─────────────────────────
if (sections.includes('cuts')) {
  const { page, close } = await session();
  await open(page, 'red.mp4', 'blue.mp4');
  await page.evaluate(() => { const d = D(); d.change('x', () => { d.clips[0].outSec = 3; d.clips[1].outSec = 3; d.closeGaps(d.clips[0].trackId); }); });
  await page.locator('.tl-cut').first().click();
  await page.click('[data-trans=fade]');
  check('a click on the cut and on a transition sets it', await page.evaluate(() => D().clips[1].transition?.type) === 'fade');
  check('the video keeps its length', await page.evaluate(() => Math.abs(D().duration - 6) < 0.01));
  const m = mid(await page.evaluate(() => T.frame(3 + D().clips[1].transition.dur / 2)));
  check('crossfade mixes both clips', m[0] > 60 && m[2] > 60, m);
  check('before and after it nothing is mixed', near(mid(await page.evaluate(() => T.frame(2.9))), RED) && near(mid(await page.evaluate(() => T.frame(4.4))), BLUE));
  await page.keyboard.press('Control+z');
  check('undo takes it away', await page.evaluate(() => !D().clips[1].transition));
  const types = await page.evaluate(async () => { const m = await import(new URL('js/transitions.js', location.href)); return m.TRANSITIONS.map(x => x.id || x[0]); });
  check('there are 12 transitions', types.length === 12, types.join(' '));
  for (const type of types) {
    await page.evaluate(ty => { const d = D(); d.change('x', () => d.setTransition(d.clips[1], { type: ty, dir: 'left', dur: 1 })); }, type);
    const a = [], at = [3.3, 3.5, 3.8];
    for (const s of at) a.push(await page.evaluate(x => T.frame(x), s));
    const f = await render(page, `cut-${type}.mp4`, { start: 2.5, end: 4.5, audio: false });
    const ds = at.map((s, i) => +diff(a[i], still(f, s - 2.5)).toFixed(1));
    const pure = [RED, BLUE].map(c => diff(a[1], a[1].map((_, i) => c[i % 3])));
    check(`${type}: the file shows what the preview showed`, Math.max(...ds) < (type === 'blinds' ? 12 : 5), ds);   // files store colour at half size, which softens its many thin edges
    check(`${type}: both clips or an effect are visible half way`, Math.min(...pure) > 4, pure.map(Math.round));
  }
  await page.evaluate(() => { const d = D(); d.change('x', () => d.setTransition(d.clips[1], { type: 'fade', dir: 'left', dur: 1 })); });
  const f = await render(page, 'cut-sound.mp4', {});
  check('sound crosses over too', tone(f, 440, 3.05, 0.4) > -45 && tone(f, 880, 3.5, 0.4) > -45 && tone(f, 440, 4.3, 1) < -50, [tone(f, 440, 3.05, 0.4), tone(f, 880, 3.5, 0.4), tone(f, 440, 4.3, 1)]);
  // A clip without anything left after its end holds its last picture
  await page.evaluate(() => { const d = D(); d.change('x', () => { const c = d.clips[0]; c.inSec = 3; c.outSec = 6; }); });
  const held = mid(await page.evaluate(() => T.frame(3.3)));
  check('a used-up clip holds its last picture', held[0] > 90, held);
  check('and does so in the file', mid(still(await render(page, 'cut-held.mp4', { start: 2.5, end: 4.5, audio: false }), 0.8))[0] > 90);
  await close('cuts');
}

// ─── Templates ────────────────────────────────────────────────────────────────
if (sections.includes('templates')) {
  const { page, close } = await session();
  const fits = page => page.evaluate(async () => {
    const { ASPECTS } = await import(new URL('js/doc.js', location.href)), { textBox } = await import(new URL('js/titles.js', location.href)), { drawFrame } = await import(new URL('js/render.js', location.href));
    await document.fonts.load('40px Anton');
    const bad = [], g = new OffscreenCanvas(320, 320).getContext('2d');
    for (const tpl of videoStudio.TEMPLATES) for (const a of ['16:9', '9:16', '1:1', '4:5']) {
      const [W, H] = ASPECTS[a], d = videoStudio.buildTemplate(tpl, { size: [W, H], aspect: a }), tag = `${tpl.id} ${a}`;
      if (!d.clips.length || !(d.duration > 2)) bad.push(`${tag}: empty`);
      for (const c of d.clips) {
        if (!d.tracks.some(t => t.id === c.trackId)) bad.push(`${tag}: clip without track`);
        const same = d.clips.filter(o => o !== c && o.trackId === c.trackId && o.timelineStart < c.timelineStart + (c.outSec - c.inSec) - 1e-3 && o.timelineStart >= c.timelineStart - 1e-6);
        if (same.length) bad.push(`${tag}: overlapping clips`);
        if (c.kind !== 'text') continue;
        const b = textBox(g, c, W, H);
        if (b.x < -2 || b.y < -2 || b.x + b.w > W + 2 || b.y + b.h > H + 2 || b.L.width > b.w + 2 || b.L.rows.some(r => r.w > r.room * 1.01)) bad.push(`${tag}: "${c.text}" leaves the picture`);
      }
      for (let t = 0; t < d.duration; t += d.duration / 7) drawFrame(g, d, t, 320, Math.round(320 * H / W), () => null);
    }
    return bad;
  });
  const bad = await fits(page);
  check('all templates fit all four formats', !bad.length, bad.slice(0, 8).join(' | '));
  await Promise.all(['de', 'fr', 'es', 'cs', 'pl'].map(async lang => {
    const s = await session({}, lang), b = await fits(s.page);
    check(`also with the texts in ${lang}`, !b.length, b.slice(0, 8).join(' | '));
    await s.close(lang);
  }));

  check('a very long word gets smaller instead of leaving the picture', await page.evaluate(async () => {
    const { textBox } = await import(new URL('js/titles.js', location.href)), g = new OffscreenCanvas(8, 8).getContext('2d');
    const d = videoStudio.buildTemplate(videoStudio.TEMPLATES.find(t => t.id === 'offer'), { size: [1080, 1920], aspect: '9:16', texts: { title: 'Donaudampfschifffahrtsgesellschaft' } });
    return textBox(g, d.clips.find(c => c.text?.startsWith('Donau')), 1080, 1920).L.rows.every(r => r.w <= r.room);
  }));

  await page.click('[data-task=templates]');
  check('gallery opens with cards', await page.locator('.tpl-dlg .tpl').count() === 6);
  await page.click('.tpl-dlg [data-tpl=clean]');
  await page.fill('.tpl-form [data-key=title]', 'Hello there');
  await page.click('.tpl-form button:has-text("9:16")');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D());
  check('template opens as a project with the texts and format chosen', await page.evaluate(() => D().settings.width === 1080 && D().settings.height === 1920 && D().clips.some(c => c.text?.startsWith('Hello there'))));
  const f = await toDisk(page, 'clean.mp4', async () => T.b64(await videoStudio.ops.renderVideo(D(), { format: 'mp4', width: 270, height: 480, fps: 30 })));
  const d = diff(await page.evaluate(() => T.frame(2.5, 36, 64)), still(f, 2.5, 36, 64));
  check('its file looks like the preview', d < 7, +d.toFixed(1));

  // Into an open project
  await open(page, 'red.mp4');
  for (const [id, group] of [['countdown', 'start'], ['ending', 'end']]) {
    const was = await page.evaluate(() => D().duration);
    await page.evaluate(i => { void videoStudio.actions.useTemplate(videoStudio.TEMPLATES.find(t => t.id === i)); }, id);
    await page.click('.dialog .btn.primary');
    await page.waitForFunction(w => D().duration > w + 1, was);
    const red = await page.evaluate(() => D().clips.find(c => c.kind === 'video').timelineStart);
    check(`${id} goes to the ${group} of the open video`, group === 'start' ? Math.abs(red - 7.5) < 0.01 : Math.abs(red - 7.5) < 0.01 && Math.abs(await page.evaluate(() => D().duration) - was - 6) < 0.01, red);
  }
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  check('each insertion is one undo step', await page.evaluate(() => D().clips.length === 1 && D().clips[0].timelineStart === 0));
  await close('templates');
}

// ─── Own pictures in templates ────────────────────────────────────────────────
if (sections.includes('slots')) {
  const { page, close } = await session();
  const setUp = id => page.evaluate(i => { void videoStudio.actions.useTemplate(videoStudio.TEMPLATES.find(t => t.id === i)); }, id);
  await setUp('memories');
  await choose(page, () => page.click('.tpl-add'), ['yellow.png', 'red.mp4', 'teal.png']);
  await page.waitForFunction(() => document.querySelectorAll('.tpl-item').length === 3);
  await page.locator('.tpl-item').nth(2).locator('[data-tip="Move forward"]').click();
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D());
  let c = await page.evaluate(() => D().clips.filter(c => c.kind !== 'text').map(c => D().source(c.sourceId).name));
  check('slideshow holds the chosen files in the chosen order', c.join() === 'yellow.png,teal.png,red.mp4', c);
  check('picture fills the frame', near(mid(await page.evaluate(() => T.frame(3)), 0.05, 0.05), [224, 160, 16]));
  await setUp('tips');
  await page.click('.dialog .segmented button:has-text("New project"), .tpl-form button:has-text("New project")').catch(() => {});
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D().clips.some(c => c.slot));
  check('empty places stay as slots', await page.evaluate(() => D().clips.filter(c => c.slot).length) === 3);
  const n = await page.evaluate(() => D().clips.length), dur = await page.evaluate(() => D().duration);
  await page.evaluate(l => videoStudio.actions.fillSlots(l.map(T.file)), ['yellow.png', 'blue.mp4', 'tall.mp4'].map(data));
  c = await page.evaluate(() => ({ slots: D().clips.filter(c => c.slot).length, n: D().clips.length, dur: D().duration, kinds: D().clips.filter(c => c.sourceId).map(c => c.kind).join() }));
  check('files fill them without changing the timing', !c.slots && c.n === n && Math.abs(c.dur - dur) < 0.01 && c.kinds === 'image,video,video', c);
  await setUp('gallery');
  await choose(page, () => page.click('.tpl-add'), ['teal.png']);
  await page.waitForSelector('.tpl-item');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D().settings.background === '#f3efe6');
  const g = await page.evaluate(() => T.frame(5));
  check('gallery keeps the whole picture in its frame', near(mid(g), [16, 176, 176]) && near(mid(g, 0.1, 0.5), [243, 239, 230]), [mid(g), mid(g, 0.1, 0.5)]);
  await setUp('cinema');
  await choose(page, () => page.click('.tpl-add'), ['short.mp4']);
  await page.waitForSelector('.tpl-item');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D().sources.some(s => s.name === 'short.mp4'));
  c = await page.evaluate(() => D().clips.filter(c => c.kind === 'video').map(c => [c.timelineStart, (c.outSec - c.inSec) / c.speed, c.speed, c.fadeIn, c.fadeOut]).sort((a, b) => a[0] - b[0]));
  check('a very short video repeats until its place is full', c.length === 3 && c.every((x, i) => Math.abs(x[0] - i * 2) < 0.03 && Math.abs(x[1] - 2) < 0.03 && x[2] >= 0.5) && c[0][3] > 0 && !c[0][4] && c[2][4] > 0, c);
  check('and the picture is there at the end of it', near(mid(await page.evaluate(() => T.frame(4.6)), 0.1, 0.5), [160, 32, 160], 30));
  await close('slots');
}

// ─── Lower thirds, designs and animations ─────────────────────────────────────
if (sections.includes('lower')) {
  const { page, close } = await session();
  await open(page, 'red.mp4');
  const r = await page.evaluate(async () => {
    const res = [], V = videoStudio, plain = await T.frame(2);
    for (const p of V.LOWER_THIRDS) {
      V.player.seek(0); V.actions.addText({ preset: p }); V.viewer.finishEditing();
      const c = D().clips.at(-1), on = await T.frame(2), gone = await T.frame(c.timelineStart + c.outSec - c.inSec + 0.3);
      const d = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
      res.push([p.look, +d(on, plain).toFixed(2), +d(gone, await T.frame(5.6)).toFixed(2)]);
      V.undo();
      if (D().clips.length !== 1) res.push(['undo failed', 0, 9]);
    }
    return res;
  });
  check('all eight lower thirds show up and leave again', r.length === 8 && r.every(x => x[1] > 0.5 && x[2] < 1.5), r);
  const anims = await page.evaluate(async () => {
    const { ANIMS } = await import(new URL('js/titles.js', location.href)), res = [];
    videoStudio.player.seek(0); videoStudio.actions.addText({ preset: { ...videoStudio.LOWER_THIRDS[0], text: 'Four words to show', style: { font: 'sans', size: 0.15, color: '#ffffff', bold: true, align: 'center' } } }); videoStudio.viewer.finishEditing();
    const c = D().clips.at(-1), sum = f => f.reduce((s, v) => s + v, 0);
    for (const [id] of ANIMS) { D().change('x', () => { c.anim = { in: id, out: 'none', dur: 1 }; }); const a = sum(await T.frame(0.35)), b = sum(await T.frame(2)); res.push([id, Math.abs(a - b)]); }
    return res;
  });
  check('every animation differs from the finished text', anims.every(([id, d]) => (id === 'none' ? d < 3000 : d > 300)), anims);
  await close('lower');
}

// ─── Looks, green screen, freeze frame ────────────────────────────────────────
if (sections.includes('effects')) {
  const { page, close } = await session();
  await open(page, 'green.mp4');
  const pick = i => page.evaluate(n => { const c = D().clips[n]; document.querySelector(`[data-clip="${c.id}"]`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })); dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); }, i);
  await pick(0);
  const sec = title => page.locator('.insp-sec', { has: page.locator('h3', { hasText: title }) });
  await sec('Green screen').locator('input[type=checkbox]').check();
  const key = await page.evaluate(() => D().clips[0].key.color);
  const [r, g, b] = [1, 3, 5].map(i => parseInt(key.slice(i, i + 2), 16));
  check('the colour of the cloth is found', g > r * 2 && g > b * 1.6, key);
  await choose(page, () => page.click('[data-act="behind"]'), ['blue.mp4']);
  await page.waitForFunction(() => D().clips.length === 2);
  check('the background lies on the track below, equally long', await page.evaluate(() => { const [a, z] = D().clips, t = D().tracks.map(x => x.id); return t.indexOf(a.trackId) < t.indexOf(z.trackId) && Math.abs(z.outSec - z.inSec - 2) < 0.05 && z.muted; }));
  const corners = p => [mid(p, 0.03, 0.05), mid(p, 0.97, 0.05), mid(p, 0.03, 0.7), mid(p, 0.97, 0.8)];
  const shown = await page.evaluate(() => T.frame(1));
  check('the cloth is gone everywhere, though unevenly lit', corners(shown).every(c => near(c, BLUE, 30)), corners(shown));
  check('the square in front keeps its colour', near(mid(shown), [192, 48, 32], 26), mid(shown));
  const file = await render(page, 'green.mp4', {}), seen = still(file, 1);
  check('the export shows the same', diff(shown, seen) < 6, diff(shown, seen).toFixed(2));
  // Picking the colour by hand: the red square goes, the cloth stays
  await page.evaluate(() => { document.querySelector('[data-act="pick"]').click(); });
  const box = await page.locator('.vs-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const other = await page.evaluate(() => T.frame(1));
  check('a colour can be picked in the video', near(mid(other), BLUE, 30) && other[1] > other[0] * 2 && other[1] > other[2], [mid(other), other.slice(0, 3)]);
  await page.evaluate(() => { videoStudio.undo(); videoStudio.undo(); videoStudio.undo(); });
  // Looks
  const plain = await page.evaluate(() => T.frame(1)), sum = {};
  for (const id of ['vivid', 'warm', 'cool', 'cinema', 'film', 'vintage', 'mono', 'sepia']) sum[id] = await page.evaluate(async i => { D().change('x', () => { D().clips[0].fx = { look: i, amount: 1, warmth: 0, vignette: 0 }; }); return T.frame(1); }, id);
  check('every look changes the picture', Object.values(sum).every(p => diff(p, plain) > 2), Object.fromEntries(Object.entries(sum).map(([k, p]) => [k, +diff(p, plain).toFixed(1)])));
  check('black and white has no colour', Math.max(...Array.from({ length: 64 * 36 }, (_, i) => Math.abs(sum.mono[i * 3] - sum.mono[i * 3 + 1]))) < 3);
  const bw = still(await render(page, 'sepia.mp4', {}), 1);
  check('the look is exported', diff(bw, sum.sepia) < 5, diff(bw, sum.sepia).toFixed(2));
  // The graphics card gives the same as the canvas filter that Safari does not have
  const pair = await page.evaluate(async () => {
    const c = D().clips[0]; D().change('x', () => { delete c.fx; Object.assign(c.color, { brightness: 1.2, contrast: 0.8, saturation: 1.5 }); });
    const a = await T.frame(1); D().change('x', () => { c.fx = { look: '', amount: 1, warmth: 1e-6, vignette: 0 }; }); return [a, await T.frame(1)];
  });
  check('colour settings without canvas filters look the same', diff(...pair) < 2, diff(...pair).toFixed(2));
  // Freeze frame
  await page.evaluate(() => { while (D().canUndo) videoStudio.undo(); });
  await open(page, 'red.mp4');
  const before = await page.evaluate(() => { videoStudio.player.seek(3); return D().duration; });
  await page.keyboard.press('f');
  await page.waitForFunction(() => D().clips.length === 3);
  const parts = await page.evaluate(() => T.clips().sort((a, b) => a.start - b.start));
  check('freeze frame puts a picture between the two halves', JSON.stringify(parts.map(c => [c.kind, c.start, c.dur])) === JSON.stringify([['video', 0, 3], ['image', 3, 2], ['video', 5, before - 3]]), parts);
  const fr = await page.evaluate(async () => [await T.frame(3.0), await T.frame(4.8), await T.frame(5)]);
  check('it holds the picture of that moment', diff(fr[0], fr[1]) < 0.5 && diff(fr[1], fr[2]) < 2, [diff(fr[0], fr[1]), diff(fr[1], fr[2])].map(n => n.toFixed(2)));
  await page.evaluate(() => { videoStudio.undo(); videoStudio.player.seek(0); });
  await page.keyboard.press('f');
  await page.waitForFunction(() => D().clips.length === 2);
  check('at the first picture nothing is split off', await page.evaluate(() => { const l = T.clips().sort((a, b) => a.start - b.start); return l[0].kind === 'image' && l[1].start === 2; }));
  await close('effects');
}

// ─── Voice-over, noise, pitch ─────────────────────────────────────────────────
if (sections.includes('sound')) {
  const { page, close } = await session({ permissions: ['microphone'] });
  await open(page, 'red.mp4');
  await page.evaluate(() => videoStudio.player.seek(3.5));
  await page.click('[data-id="voice"]');
  await page.click('.dialog .btn.primary');
  await page.waitForSelector('.voice-bar.on');
  check('the video plays without its sound meanwhile', await page.evaluate(async () => { await T.wait(300); return videoStudio.player.playing && videoStudio.player.silent; }));
  await page.waitForFunction(() => D().clips.length === 2, null, { timeout: 15000 });
  const take = await page.evaluate(() => ({ list: T.clips(), dur: D().duration, silent: videoStudio.player.silent, tracks: D().tracks.filter(x => x.kind === 'audio').length }));
  check('the take starts where the playhead was and ends with the video', take.list[1].kind === 'audio' && take.list[1].start === 3.5 && Math.abs(take.list[1].dur - 2.5) < 0.12 && Math.abs(take.dur - 6) < 0.05, take);
  check('the sound of the video is back', !take.silent);
  await page.evaluate(() => { videoStudio.player.seek(1); });
  await page.click('[data-id="voice"]'); await page.click('.dialog .btn.primary'); await page.waitForSelector('.voice-bar.on'); await page.waitForTimeout(500);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => D().clips.length === 3, null, { timeout: 10000 });
  check('Space ends a take early', await page.evaluate(() => { const c = T.clips()[2]; return c.start === 1 && c.dur > 0.3 && c.dur < 2; }));
  await page.click('[data-id="voice"]'); await page.click('.dialog .btn.primary'); await page.waitForSelector('.voice-bar.on');
  await page.click('.voice-bar .btn:not(.primary)');
  await page.waitForFunction(() => !document.querySelector('.voice-bar'));
  check('discarding leaves nothing behind', await page.evaluate(() => D().clips.length === 3 && !videoStudio.player.playing));
  // Noise
  await open(page, 'noisy.wav');
  await page.evaluate(() => { const c = D().clips[0]; document.querySelector(`[data-clip="${c.id}"]`).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 })); dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); });
  const wav = name => toDisk(page, name, async () => T.b64(await videoStudio.ops.renderAudio(D(), { format: 'wav' })));
  const level = (f, from, len) => +/mean_volume: (-?[\d.]+)/.exec(execFileSync('sh', ['-c', `ffmpeg -hide_banner -ss ${from} -t ${len} -i "${f}" -af volumedetect -f null - 2>&1`]).toString())[1];
  const was = await wav('noisy.wav');
  await page.click('[data-act="denoise"]');
  await page.click('[data-listen="after"]');
  await page.waitForSelector('[data-listen="after"][aria-pressed="true"]', { timeout: 20000 });
  check('before and after can be compared', true);
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D().sources.length === 2, null, { timeout: 30000 });
  await page.waitForTimeout(200);
  const now = await wav('clean.wav');
  const quiet = [level(was, 2.55, 0.45), level(now, 2.55, 0.45)], loud = [level(was, 0.3, 2), level(now, 0.3, 2)];
  check('the hiss in a pause is much quieter', quiet[1] < quiet[0] - 8, quiet);
  check('the speech is as loud as before', Math.abs(loud[1] - loud[0]) < 1.5, loud);
  // Speed: the 440 Hz tone stays at 440 Hz
  await open(page, 'red.mp4');
  await page.evaluate(() => { D().change('x', () => D().setSpeed(D().clips[0], 2)); });
  const fast = await wav('fast.wav');
  check('twice as fast keeps the pitch', tone(fast, 440, 0.5, 2) > tone(fast, 880, 0.5, 2) + 20, [tone(fast, 440, 0.5, 2), tone(fast, 880, 0.5, 2)]);
  check('it is half as long', Math.abs(+probe(fast).format.duration - 3) < 0.05, probe(fast).format.duration);
  await page.evaluate(() => D().change('x', () => { D().clips[0].keepPitch = false; }));
  const tape = await wav('tape.wav');
  check('without it the pitch rises', tone(tape, 880, 0.5, 2) > tone(tape, 440, 0.5, 2) + 20);
  await close('sound');
}

// ─── Unsaved work ─────────────────────────────────────────────────────────────
if (sections.includes('kept')) {
  const { ctx, page, close } = await session();
  await open(page, 'red.mp4');
  await page.evaluate(async () => { D().change('x', () => D().splitAt(D().clips[0], 2)); await videoStudio.kept.now(D()); });
  await page.close({ runBeforeUnload: false });
  const next = await ctx.newPage();
  await next.goto(url);
  await next.waitForSelector('.start-lost .recent');
  check('unsaved work is offered after a crash', true);
  await next.screenshot({ path: path.join(out, 'kept.png') });
  await next.click('.start-lost .recent');
  await next.waitForSelector('body.has-doc');
  const got = await next.evaluate(() => { const d = videoStudio.state.active; return { n: d.clips.length, dur: d.duration, dirty: d.dirty, playable: d.sources[0].playable, clips: d.clips.every(c => d.source(c.sourceId)) }; });
  check('it comes back with its media', got.n === 2 && Math.abs(got.dur - 6) < 0.05 && got.dirty && got.clips, got);
  await next.evaluate(async () => { await videoStudio.saveProject(); });
  await next.waitForTimeout(300);
  check('after saving nothing is kept', await next.evaluate(async () => { const n = (await videoStudio.kept.files(videoStudio.state.active.id)).size; return n === 0; }));
  await close('kept');
}

// ─── Automatic subtitles ──────────────────────────────────────────────────────
if (sections.includes('speech')) {
  const { page, close, requests } = await session();
  const model = () => requests.filter(u => u.includes('/whisper/')).length;
  await open(page, path.join(own, 'jfk.mp3'));
  check('model is not loaded before it is needed', model() === 0 && !requests.some(u => u.includes('/onnxruntime/')));
  await page.evaluate(() => { videoStudio.app.showSidebar('subs'); });
  await page.click('button:has-text("Create automatically")');
  await page.waitForSelector('.dialog');
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D().subtitleTrack(), null, { timeout: 90000 });
  const cues = await page.evaluate(() => D().clipsOn(D().subtitleTrack().id).map(c => ({ text: c.text, start: +c.timelineStart.toFixed(2), end: +(c.timelineStart + c.outSec - c.inSec).toFixed(2) })));
  const words = cues.map(c => c.text).join(' ').replace(/\s+/g, ' ').toLowerCase().replace(/[^a-z ]/g, '');
  check('the words are right', words === 'and so my fellow americans ask not what your country can do for you ask what you can do for your country', words);
  check('lines are short, in order and inside the sound', cues.length >= 3 && cues.every(c => c.end - c.start < 7) && cues.every((c, i) => c.end > c.start + 0.3 && c.end <= 11.3 && (!i || c.start >= cues[i - 1].end - 0.01)), cues);
  const loads = model();
  await page.evaluate(() => { videoStudio.undo(); });
  check('undo removes them in one step', await page.evaluate(() => !D().subtitleTrack()));
  await page.evaluate(() => videoStudio.createSubtitles(D(), { language: 'en', length: 'short' }));
  check('the second time nothing is downloaded', model() === loads && loads > 0, loads);
  check('short lines for Reels', await page.evaluate(() => D().clipsOn(D().subtitleTrack().id).every(c => c.text.length <= 24)));
  void page.evaluate(() => { void videoStudio.createSubtitles(D()); });
  await page.click('.speech-box button');
  await page.waitForFunction(() => !document.querySelector('.speech-box'));
  check('cancel stops it', true);
  await close('speech');
}

// ─── Phone ────────────────────────────────────────────────────────────────────
if (sections.includes('phone')) {
  const { page, close } = await session({ ...devices['Pixel 7'] });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.click('[data-task=templates]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'phone-gallery.png') });
  await page.click('.tpl-dlg [data-tpl=countdown]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'phone-form.png') });
  check('gallery and form fit a phone', await wide() <= 0 && await page.evaluate(() => { const b = document.querySelector('.dialog').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1; }));
  await page.click('.dialog .btn.primary');
  await page.waitForFunction(() => D());
  await page.evaluate(() => videoStudio.app.showSidebar('trans'));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'phone-trans.png') });
  check('transitions can be reached on a phone', await page.locator('[data-trans]').first().isVisible() && await wide() <= 0);
  await close('phone');
}

await browser.close();
console.log(`${passed} passed, ${failed} failed (${engine})`);
process.exit(failed ? 1 : 0);
