// tools.js
// Dialogs: new animation, size, crop, video to frames, pictures to animation, and export with a live result.

import { state } from './store.js';
import { el, dialog, toast, selectEl, slider, checkboxEl, segmented, field, formatBytes, progress } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { AnimDoc } from './doc.js';
import { makeCanvas, snapshot } from './render.js';
import { FORMATS, TARGETS, render, renderToSize, sheetSize } from './exporters.js';
import { stem, openVideo, docFromFrames, framesLayer, pictureCanvas, MAX_PIXELS } from './formats.js';
import { canEncodeWebp } from '../../shared/anim/index.js';
import { drag } from './timeline.js';
import * as ops from './ops.js';

let app;
export function initTools(a) { app = a; }

// ─── New ──────────────────────────────────────────────────────────────────────

export const SIZES = [['Square', 1080, 1080], ['Portrait', 1080, 1350], ['Story', 1080, 1920], ['Video', 1920, 1080], ['GIF', 480, 360], ['Sticker', 512, 512], ['Emoji', 128, 128], ['Web banner', 970, 250]];
const num = (value, opts = {}) => el('input.input.num', { type: 'number', value: String(value), min: String(opts.min ?? 1), max: String(opts.max ?? 8192), step: String(opts.step ?? 1), 'aria-label': opts.label ? t(opts.label) : null });

export function newDialog() {
  const w = num(1080, { label: 'Width' }), h = num(1080, { label: 'Height' }), dur = num(3, { min: 0.1, max: 600, step: 0.5, label: 'Length' });
  let clear = false;
  const cards = el('div.size-grid', ...SIZES.map(([name, a, b]) => { const k = 30 / Math.max(a, b); return el('button.size-card', { type: 'button', 'aria-pressed': String(name === 'Square'), onclick: e => { w.value = a; h.value = b; trans.input.checked = clear = /Sticker|Emoji/.test(name); cards.querySelectorAll('.size-card').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget))); } }, el('span.sz-pic', el('i', { style: { width: `${a * k}px`, height: `${b * k}px` } })), el('span', el('strong', t(name)), el('small', `${a} × ${b}`))); }));
  const trans = checkboxEl('Transparent background', false, v => { clear = v; });
  return dialog({
    title: 'New animation', width: 560,
    body: el('div.stack', cards, el('div.row.size-row', field('Width', w), el('span.x', '×'), field('Height', h), field('Length in seconds', dur)), trans),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: 'ok', primary: true }],
  }).then(ok => {
    if (!ok) return null;
    const lim = (i, lo, hi, d) => Math.min(hi, Math.max(lo, parseFloat(i.value) || d));
    return app.newDoc({ w: Math.round(lim(w, 1, 4096, 1080)), h: Math.round(lim(h, 1, 4096, 1080)), dur: lim(dur, 0.1, 600, 3) * 1000, bg: clear ? null : '#ffffff' });
  });
}

// ─── Size and crop ────────────────────────────────────────────────────────────

export async function sizeTool() {
  const doc = state.active, { w: W, h: H } = doc.s, w = num(W, { label: 'Width' }), h = num(H, { label: 'Height' });
  let lock = true, mode = 'scale';
  w.addEventListener('input', () => { if (lock) h.value = Math.max(1, Math.round(+w.value * H / W)); }); h.addEventListener('input', () => { if (lock) w.value = Math.max(1, Math.round(+h.value * W / H)); });
  const presets = el('div.chips', ...SIZES.map(([name, a, b]) => el('button.chip', { type: 'button', onclick: () => { keep.input.checked = lock = false; w.value = a; h.value = b; } }, `${t(name)} ${a} × ${b}`)));
  const keep = checkboxEl('Keep proportions', true, v => { lock = v; });
  const how = selectEl([['scale', 'Fit everything in'], ['fill', 'Fill the area'], ['canvas', 'Leave the content as it is']], mode, v => { mode = v; });
  const ok = await dialog({ title: 'Change size', width: 480, body: el('div.stack', el('div.row.size-row', field('Width', w), el('span.x', '×'), field('Height', h)), keep, presets, field('Content', how)), buttons: [{ label: 'Cancel', value: null }, { label: 'Change size', value: 'ok', primary: true }] });
  const a = Math.round(+w.value), b = Math.round(+h.value);
  if (!ok || !(a > 0 && b > 0) || (a === W && b === H)) return;
  ops.setSize(doc, Math.min(4096, a), Math.min(4096, b), mode);
  app.viewer.fit();
}

export async function cropTool() {
  const doc = state.active, { w: W, h: H } = doc.s, k = Math.min(1.5, 460 / W, 380 / H), pic = snapshot(doc, doc.t, k), info = el('span.muted');
  let r = { x: 0, y: 0, w: W, h: H }, ratio = 0;
  const box = el('div.cr-box', ...['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'].map(h => el(`i.cr-h.${h}`, { dataset: { h } }))), stage = el(`div.cr-stage${doc.s.bg ? '' : '.clear'}`, { style: { width: `${pic.width}px`, height: `${pic.height}px` } }, pic, box);
  const show = () => { Object.assign(box.style, { left: `${r.x * k}px`, top: `${r.y * k}px`, width: `${r.w * k}px`, height: `${r.h * k}px` }); info.textContent = `${Math.round(r.w)} × ${Math.round(r.h)} px`; };
  box.addEventListener('pointerdown', e => {
    e.preventDefault();
    const h = e.target.dataset.h, from = { ...r }, sx = e.clientX, sy = e.clientY, z = stage.getBoundingClientRect().width / W;
    drag(ev => {
      const dx = (ev.clientX - sx) / z, dy = (ev.clientY - sy) / z;
      if (!h) { r = { ...from, x: Math.max(0, Math.min(W - from.w, from.x + dx)), y: Math.max(0, Math.min(H - from.h, from.y + dy)) }; show(); return; }
      let x0 = from.x, y0 = from.y, x1 = from.x + from.w, y1 = from.y + from.h;
      if (h.includes('w')) x0 = Math.max(0, Math.min(x1 - 8, x0 + dx)); if (h.includes('e')) x1 = Math.min(W, Math.max(x0 + 8, x1 + dx));
      if (h.includes('n')) y0 = Math.max(0, Math.min(y1 - 8, y0 + dy)); if (h.includes('s')) y1 = Math.min(H, Math.max(y0 + 8, y1 + dy));
      if (ratio) {
        let w = x1 - x0, g = y1 - y0;
        if (h === 'n' || h === 's') w = g * ratio; else g = w / ratio;
        const mw = h.includes('w') ? x1 : W - x0, mh = h.includes('n') ? y1 : H - y0, q = Math.min(1, mw / w, mh / g); w *= q; g *= q;
        if (h.includes('w')) x0 = x1 - w; else x1 = x0 + w; if (h.includes('n')) y0 = y1 - g; else y1 = y0 + g;
      }
      r = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; show();
    });
  });
  const shape = segmented([['0', 'Free'], ['1', '1:1'], [String(4 / 3), '4:3'], [String(16 / 9), '16:9'], [String(9 / 16), '9:16']], '0', v => { ratio = +v; if (ratio) { const w = Math.min(W, H * ratio), h = w / ratio; r = { x: (W - w) / 2, y: (H - h) / 2, w, h }; } show(); });
  show();
  const ok = await dialog({ title: 'Crop', width: 540, body: el('div.stack.mid', stage, el('div.row.spread', shape, info)), buttons: [{ label: 'Cancel', value: null }, { label: 'Crop', value: 'ok', primary: true }] });
  if (ok && (r.w < W - 0.5 || r.h < H - 0.5)) { ops.crop(doc, r); app.viewer.fit(); }
}

// ─── Movement helpers ─────────────────────────────────────────────────────────

export async function staggerTool() {
  const doc = state.active, gap = num(0.2, { min: 0, max: 60, step: 0.1, label: 'Seconds between layers' });
  const ok = await dialog({ title: 'Start one after the other', width: 360, body: el('div.stack', field('Seconds between layers', gap), el('p.dlg-text', t('The lowest layer starts first.'))), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }] });
  if (!ok) return;
  const step = Math.max(0, parseFloat(gap.value) || 0) * 1000;
  doc.change('Start one after the other', s => { const list = s.layers.filter(l => doc.sel.includes(l.id)), from = Math.min(...list.map(l => l.start)); list.forEach((l, i) => { const to = Math.min(from + i * step, l.end - 100), by = to - l.start; l.start = to; for (const k of Object.values(l.keys)) for (const f of k) f.t -= by; }); });
}

export async function delayTool() {
  const doc = state.active, list = ops.picked(doc), i = num(+(list[0].delay / 1000).toFixed(3), { min: 0.01, max: 600, step: 0.01, label: 'Seconds per frame' });
  const all = checkboxEl('Apply to all frames', list.length === 1 || list.length === doc.strip.frames.length);
  const ok = await dialog({ title: 'Frame duration', width: 360, body: el('div.stack', field('Seconds per frame', i), all), buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }] });
  if (ok && +i.value > 0) ops.setDelay(doc, +i.value * 1000, all.input.checked);
}

// ─── Video → frames ───────────────────────────────────────────────────────────

/** Choose a part of a video. Opens it as a new animation or adds it to the open one. */
export async function videoTool(file, { into = null } = {}) {
  const p = progress('Opening…');
  let v;
  try { v = await openVideo(file); } catch (err) { console.info(err); toast(t('This video could not be read. Your browser may not support its format.'), { kind: 'error', timeout: 7000 }); return null; } finally { p.done(); }
  const url = URL.createObjectURL(file), D = v.duration, sec = x => `${x.toFixed(1)} s`;
  let from = 0, to = Math.min(D, 5);
  const player = el('video.vd-video', { src: url, muted: true, playsInline: true, preload: 'auto' });
  const widths = [240, 320, 480, 640, 800, 1080].filter(x => x < v.width).concat(Math.min(v.width, 1920));
  const size = selectEl([...new Set(widths)].map(x => [x, `${x} × ${Math.round(x * v.height / v.width)}`]), widths.includes(480) ? 480 : widths.at(-1), () => info()), fps = selectEl([[5, '5'], [8, '8'], [10, '10'], [12, '12'], [15, '15'], [20, '20'], [25, '25'], [30, '30']], 12, () => info());
  const a = slider(0, D, 0.05, 0, x => { from = Math.min(x, D - 0.05); if (to <= from) to = Math.min(D, from + 1); b.children[0].value = to; b.children[1].textContent = sec(to); player.pause(); player.currentTime = from; info(); }, sec), b = slider(0, D, 0.05, to, x => { to = Math.max(0.05, x); if (from >= to) { from = Math.max(0, to - 1); a.children[0].value = from; a.children[1].textContent = sec(from); } player.pause(); player.currentTime = to; info(); }, sec);
  const note = el('p.dlg-text');
  const plan = () => { const w = +size.value, h = Math.max(1, Math.round(w * v.height / v.width)), n = Math.max(1, Math.round((to - from) * +fps.value)); return { w, h, n, fps: +fps.value }; };
  const info = () => { const q = plan(), big = q.w * q.h * q.n > MAX_PIXELS; note.textContent = big ? t('{n} frames are too many at this size. Choose a shorter part, a smaller size or fewer pictures per second.', { n: q.n }) : t('{n} frames, {s} seconds', { n: q.n, s: +(to - from).toFixed(1) }); note.classList.toggle('error-text', big); return !big; };
  info();
  const play = el('button.btn.sm', { type: 'button', onclick: () => { if (player.paused) { player.currentTime = from; void player.play(); } else player.pause(); } }, el('span', { html: icon('play', 14) }), t('Play this part'));
  player.addEventListener('timeupdate', () => { if (!player.paused && player.currentTime >= to) player.currentTime = from; });
  const ok = await dialog({ title: 'Choose a part of the video', width: 560, body: el('div.stack', el('div.vd-stage', player), field('Start', a), field('End', b), el('div.row', play, el('div.grow')), el('div.row.three', field('Size', size), field('Pictures per second', fps)), note), buttons: [{ label: 'Cancel', value: null }, { label: into ? 'Add' : 'Create animation', value: 'ok', primary: true }], validate: () => info() });
  player.pause(); player.removeAttribute('src'); URL.revokeObjectURL(url);
  if (!ok) { v.close(); return null; }
  const q = plan(), bar = progress('Reading the video…');
  try {
    const frames = await v.frames({ from, to, fps: q.fps, w: q.w, h: q.h, onProgress: f => bar.set(f) });
    if (!frames.length) throw new Error('empty');
    if (into) return ops.addFrames(into, { width: q.w, height: q.h, frames }, stem(file.name));
    const doc = docFromFrames(stem(file.name), { width: q.w, height: q.h, frames }, stem(file.name));
    doc.s.bg = '#ffffff'; doc.s.fps = q.fps; doc.savedStep = null;
    return app.addDoc(doc);
  } catch (err) { console.info(err); toast(t('This video could not be read. Your browser may not support its format.'), { kind: 'error', timeout: 7000 }); return null; } finally { bar.done(); v.close(); }
}

// ─── Pictures → animation ─────────────────────────────────────────────────────

export async function picturesTool(files) {
  const list = [...files].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })), p = progress('Opening…'), pics = [];
  try { for (const f of list) { try { pics.push({ name: f.name, canvas: await pictureCanvas(f) }); } catch (err) { console.info(f.name, err.message); } p.set(pics.length / list.length); } } finally { p.done(); }
  if (!pics.length) { toast(t('This picture could not be read.'), { kind: 'error' }); return null; }
  const first = pics[0].canvas, k0 = Math.min(1, 1080 / Math.max(first.width, first.height));
  const each = num(0.5, { min: 0.02, max: 60, step: 0.1, label: 'Seconds per picture' }), w = num(Math.round(first.width * k0), { max: 4096, label: 'Width' }), h = num(Math.round(first.height * k0), { max: 4096, label: 'Height' });
  let fit = 'contain', move = 'cut';
  const strip = el('div.pc-strip'), draw = () => strip.replaceChildren(...pics.map((q, i) => { const k = 64 / q.canvas.height, c = makeCanvas(Math.max(24, q.canvas.width * k), 64); c.getContext('2d').drawImage(q.canvas, 0, 0, c.width, c.height); return el('div.pc', c, el('div.pc-b', el('button.icon-btn.xs', { type: 'button', 'aria-label': t('Move left'), html: icon('chevronLeft', 12), disabled: !i, onclick: () => { [pics[i - 1], pics[i]] = [pics[i], pics[i - 1]]; draw(); } }), el('span', i + 1), el('button.icon-btn.xs', { type: 'button', 'aria-label': t('Remove'), html: icon('close', 12), disabled: pics.length < 2, onclick: () => { pics.splice(i, 1); draw(); } }))); }));
  draw();
  const ok = await dialog({ title: 'Pictures to animation', width: 560, body: el('div.stack', strip, el('div.row.size-row', field('Seconds per picture', each), field('Width', w), el('span.x', '×'), field('Height', h)),
    el('div.row.three', field('Pictures with another shape', selectEl([['contain', 'Show the whole picture'], ['cover', 'Fill the area']], fit, v => { fit = v; })), field('Change', selectEl([['cut', 'Straight'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom']], move, v => { move = v; })))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create animation', value: 'ok', primary: true }] });
  if (!ok) return null;
  const W = Math.max(1, Math.min(4096, Math.round(+w.value) || 640)), H = Math.max(1, Math.min(4096, Math.round(+h.value) || 480)), ms = Math.max(20, (+each.value || 0.5) * 1000);
  const place = c => { const o = makeCanvas(W, H), x = o.getContext('2d'), k = (fit === 'cover' ? Math.max : Math.min)(W / c.width, H / c.height); x.imageSmoothingQuality = 'high'; x.drawImage(c, (W - c.width * k) / 2, (H - c.height * k) / 2, c.width * k, c.height * k); return o; };
  const name = stem(pics[0].name);
  let doc;
  if (move === 'cut') { doc = docFromFrames(name, { width: W, height: H, frames: pics.map(q => ({ canvas: place(q.canvas), delay: ms })) }, t('Pictures')); }
  else {
    const turn = Math.min(600, ms * 0.6);
    doc = new AnimDoc({ name, w: W, h: H, fps: 20, dur: ms * pics.length, bg: '#ffffff' });
    pics.forEach((q, i) => {
      const last = i === pics.length - 1, l = framesLayer(doc.s, c => doc.addAsset(c), [{ canvas: place(q.canvas), delay: ms }], W, H, {});
      Object.assign(l, { type: 'image', asset: l.frames[0].asset, name: stem(q.name), start: ms * i, end: last ? ms * (i + 1) : Math.min(doc.s.dur, ms * (i + 1) + turn) });
      delete l.frames; delete l.once;
      if (i) l.anim.in = { id: { fade: 'fade', slide: 'flyRight', zoom: 'zoom' }[move], dur: turn };
      doc.s.layers.push(l);
    });
  }
  doc.savedStep = null;
  return app.addDoc(doc);
}

// ─── Export ───────────────────────────────────────────────────────────────────

const LAST = { format: 'gif' };
const even = v => Math.max(2, Math.round(v / 2) * 2);

export async function exportTool(start = null) {
  const doc = state.active;
  if (!doc) return;
  app.viewer.stop(); app.viewer.stopEdit();
  const { s } = doc, webpOk = await canEncodeWebp();
  const o = { format: LAST.format, scale: 1, fps: Math.min(s.fps, 50), own: !doc.smooth, colors: 256, dither: 'smooth', tolerance: 0, palette: 'shared', quality: 0.8, loop: s.loop, clear: !s.bg, repeat: 1, kb: 0, target: null };
  // A GIF of a full HD project would be huge: start at a sensible width
  const big = Math.max(s.w, s.h);
  if (big > 800) o.gifScale = 640 / big;
  if (start === 'sticker') { o.target = 'whatsapp'; if (!webpOk) o.target = 'discord'; o.format = 'sticker'; } else if (start) o.format = start;
  if (o.format === 'webp' && !webpOk) o.format = 'gif';   // Safari cannot write WebP
  const scaleOf = () => (['gif', 'webp', 'apng', 'sheet'].includes(o.format) ? o.pick ?? o.gifScale ?? 1 : o.pick ?? 1);
  let run = null, result = null, url = null, timer = 0, alive = true, stopped = false;

  const stage = el('div.ex-stage'), stat = el('div.ex-stat'), side = el('div.ex-side.stack'), bar = el('div.ex-bar', el('i'));
  const opts = () => {
    if (o.format === 'sticker') { const g = TARGETS[o.target], max = g.maxDur || Infinity; return { format: g.format, w: g.w, h: g.h, fit: true, fps: g.maxFrames ? Math.min(o.fps, Math.max(2, Math.floor(g.maxFrames * 1000 / s.dur))) : Math.min(o.fps, g.fps || 50), to: Math.min(s.dur, max), loop: 0, bg: o.clear ? null : s.bg || '#ffffff' }; }
    const k = scaleOf(), video = o.format === 'mp4' || o.format === 'webm', r = video ? even : v => Math.max(1, Math.round(v));
    return { format: o.format, w: r(s.w * k), h: r(s.h * k), fps: video ? (doc.smooth || !o.own ? o.fps : null) : o.own ? null : o.fps, colors: o.colors, dither: o.dither, tolerance: o.tolerance, palette: o.palette, quality: o.quality, loop: o.loop, repeat: o.repeat, bg: o.clear && o.format !== 'mp4' ? null : s.bg || '#ffffff' };
  };
  const say = (...nodes) => stat.replaceChildren(...nodes.filter(Boolean));
  const setBar = f => { bar.firstChild.style.width = `${Math.round(f * 100)}%`; bar.classList.toggle('on', f > 0 && f < 1); };

  async function make() {
    run?.abort(); clearTimeout(timer);
    const me = run = new AbortController(), q = opts();
    result = null; stopped = false; go(false);
    stage.classList.add('busy');
    say(el('span', t('Creating the file…')), el('button.link-btn', { type: 'button', onclick: () => { stopped = true; me.abort(); setBar(0); stage.classList.remove('busy'); say(el('span', t('Stopped')), again()); } }, t('Stop')));
    try {
      const limit = o.format === 'sticker' ? TARGETS[o.target].kb : ['gif', 'webp', 'apng', 'mp4', 'webm'].includes(o.format) ? o.kb : 0;
      const hooks = { signal: me.signal, onProgress: f => { if (run === me) setBar(f * 0.98); } };
      const r = limit ? await renderToSize(doc, q, limit, { ...hooks, keepSize: o.format === 'sticker', onStep: (i, n) => { if (run === me && i > 1) stat.firstChild.textContent = t('Making it smaller, try {i} of {n}…', { i, n }); } }) : { ...await render(doc, q, hooks), used: q, ok: true };
      if (run !== me || !alive) return;
      result = r; setBar(0); stage.classList.remove('busy');
      show(r, limit);
      go(true);
    } catch (err) {
      if (run !== me || !alive || stopped) return;
      if (err.name === 'AbortError') return;
      console.info(err); setBar(0); stage.classList.remove('busy');
      say(el('span.error-text', err.name === 'NotSupportedError' ? t('Your browser cannot create this format. Try another format or a Chromium-based browser.') : err instanceof RangeError ? t('This picture would be too large. Choose a smaller size or fewer pictures per second.') : t('The file could not be created: {msg}', { msg: err.message })));
    }
  }
  const again = () => el('button.link-btn', { type: 'button', onclick: make }, t('Create again'));
  function show(r, limit) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(r.blob);
    const f = FORMATS[r.used.format], clear = !r.used.bg;
    const node = ['mp4', 'webm'].includes(r.used.format) ? el('video', { src: url, autoplay: true, loop: true, muted: true, playsInline: true }) : o.format === 'zip' ? el('div.ex-zip', { html: icon('zip', 48) }) : el('img', { src: url, alt: t('Preview') });
    stage.replaceChildren(node, bar); stage.classList.toggle('clear', clear);
    const n = r.frames, dims = o.format === 'sheet' ? (() => { const c = sheetSize(n, r.used.w, r.used.h); return `${c.cols * r.used.w} × ${c.rows * r.used.h} px · ${c.cols} × ${c.rows}`; })() : `${r.used.w} × ${r.used.h} px`;
    say(el('strong', formatBytes(r.blob.size)), el('span', `${f.name} · ${dims} · ${t('{n} frames', { n })}`),
      limit && !r.ok ? el('span.error-text', t('This is as small as it gets. Make the animation shorter or simpler to stay below {kb} KB.', { kb: limit })) : null,
      o.format === 'sticker' && TARGETS[o.target].maxDur < s.dur ? el('span.warn-text', t('Only the first {s} seconds fit.', { s: TARGETS[o.target].maxDur / 1000 })) : null);
  }
  const later = () => { run?.abort(); go(false); clearTimeout(timer); stage.classList.add('busy'); timer = setTimeout(make, 450); };
  let go = () => {};

  function build() {
    const set = (k, v) => { o[k] = v; later(); }, chips = [['gif', 'GIF'], ['webp', 'WebP'], ['apng', 'APNG'], ['mp4', 'MP4'], ['webm', 'WebM'], ['sticker', t('Sticker')], ['zip', t('Frames')], ['sheet', t('Sprite sheet')]];
    const tabs = el('div.ex-tabs', { role: 'radiogroup', 'aria-label': t('Format') }, ...chips.map(([id, label]) => el('button.chip', { type: 'button', role: 'radio', 'aria-checked': String(o.format === id), 'aria-pressed': String(o.format === id), dataset: { format: id }, disabled: id === 'webp' && !webpOk, onclick: () => { o.format = id; o.pick = undefined; o.kb = 0; if (id === 'sticker') { o.target ||= webpOk ? 'whatsapp' : 'discord'; o.clear = !s.bg; } else LAST.format = id; build(); later(); } }, label)));
    const rows = [tabs, el('p.dlg-text', t({ gif: 'Works everywhere: chats, e-mail, web pages. Up to 256 colours.', webp: 'Much smaller than GIF with all colours. For web pages and modern apps.', apng: 'Every colour and soft transparent edges. Larger files.', mp4: 'A video for social media and presentations. Smallest file.', webm: 'A video that can have a transparent background.', sticker: 'Sets size, format and file size for the app you choose.', zip: 'Every frame as a PNG picture in a ZIP file.', sheet: 'All frames side by side in one PNG, for games and web pages.' }[o.format]))];
    const k = scaleOf();
    if (o.format === 'sticker') {
      rows.push(el('div.choice-list', ...Object.entries(TARGETS).filter(([, g]) => g.format !== 'webp' || webpOk).map(([id, g]) => { const i = el('input', { type: 'radio', name: 'target', checked: o.target === id }); i.addEventListener('change', () => set('target', id)); return el('label.choice', i, el('div', el('strong', t(g.name)), el('span', t(g.note)))); })));
      if (s.bg) rows.push(checkboxEl('Remove the background colour', o.clear, v => set('clear', v)));
      if (s.w !== s.h) rows.push(el('p.insp-note', t('Your animation is not square. It is centred with empty space around it.')));
    } else {
      const list = [...new Set([128, 240, 320, 480, 640, 800, 1080, 1920].filter(v => v < s.w).concat(s.w, Math.round(s.w * k)))].sort((a, b) => a - b).map(v => [v / s.w, `${v} × ${Math.round(v * s.h / s.w)}`]);
      if (s.w <= 1080) list.push([2, `${s.w * 2} × ${s.h * 2}`]);
      const at = list.reduce((b, c) => (Math.abs(c[0] - k) < Math.abs(b[0] - k) ? c : b))[0];
      const pair = [field('Size', selectEl(list, at, v => set('pick', +v)))];
      if (doc.smooth || !o.own) pair.push(field('Pictures per second', selectEl([...new Set([5, 8, 10, 12, 15, 20, 25, 30, 50, 60, o.fps])].filter(v => o.format !== 'gif' || v <= 50).sort((a, b) => a - b).map(v => [v, String(v)]), o.fps, v => set('fps', +v))));
      rows.push(el('div.row.three', ...pair));
      if (!doc.smooth) rows.push(checkboxEl('Keep the timing of every frame', o.own, v => { o.own = v; build(); later(); }));
      if (o.format === 'gif' || o.format === 'apng') {
        rows.push(el('div.row.three', field('Colours', selectEl([...(o.format === 'apng' ? [[0, 'All']] : []), [256, '256'], [128, '128'], [64, '64'], [32, '32'], [16, '16'], [8, '8']], o.format === 'apng' && o.colors === 256 && !o.touched ? (o.colors = 0) : o.format === 'gif' && !o.colors ? (o.colors = 256) : o.colors, v => { o.touched = true; set('colors', +v); })), field('Colour transitions', selectEl([['smooth', 'Smooth'], ['pattern', 'Pattern, smaller file'], ['none', 'None, smallest file']].filter(q => o.format === 'gif' || q[0] !== 'pattern'), o.dither, v => set('dither', v)))));
        if (o.format === 'gif') rows.push(field('Ignore small changes between frames', slider(0, 30, 1, o.tolerance, (v, end) => { if (end) set('tolerance', v); }, v => (v ? String(v) : t('Off')))), checkboxEl('Own colours for every frame (larger file)', o.palette === 'frame', v => set('palette', v ? 'frame' : 'shared')));
      }
      if (['webp', 'mp4', 'webm'].includes(o.format)) rows.push(field('Quality', slider(0.1, 1, 0.05, o.quality, (v, end) => { if (end) set('quality', v); }, v => `${Math.round(v * 100)} %`)));
      const last = [];
      if (['gif', 'webp', 'apng'].includes(o.format)) last.push(field('Repeat', selectEl([[0, 'Forever'], [1, 'Once'], [2, '2 times'], [3, '3 times'], [5, '5 times']], o.loop, v => set('loop', +v))));
      if (o.format === 'mp4' || o.format === 'webm') last.push(field('Repeat', selectEl([[1, 'Once'], [2, '2 times'], [3, '3 times'], [5, '5 times'], [10, '10 times']], o.repeat, v => set('repeat', +v))));
      if (!['zip', 'sheet'].includes(o.format)) last.push(field('Largest file size', selectEl([[0, 'Any'], [100, '100 KB'], [250, '250 KB'], [500, '500 KB'], [1024, '1 MB'], [2048, '2 MB'], [5120, '5 MB'], [10240, '10 MB']], o.kb, v => set('kb', +v))));
      if (last.length) rows.push(el('div.row.three', ...last));
      if (s.bg && o.format !== 'mp4') rows.push(checkboxEl('Remove the background colour', o.clear, v => set('clear', v)));
      if (!s.bg && o.format === 'mp4') rows.push(el('p.insp-note', t('MP4 cannot be transparent. The background becomes white.')));
    }
    side.replaceChildren(...rows);
  }
  build();
  stage.append(bar);
  const wait = dialog({
    title: 'Export', width: 880, className: 'export-dlg',
    body: el('div.export-body', el('div.ex-left', stage, stat), side),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Save file', value: 'save', primary: true }],
    validate: async () => {
      if (!result) return false;
      const f = FORMATS[result.used.format], saved = await app.saveFile(result.blob, `${stem(doc.name)}${o.format === 'sheet' ? `-${t('sprite sheet')}` : o.format === 'zip' ? `-${t('frames')}` : ''}.${f.ext}`, f.mime);
      if (saved === null) toast(t('File saved'), { kind: 'success' });
      return saved !== false;
    },
    onOpen: box => { const b = box.querySelector('.dlg-footer .primary'); go = on => { b.disabled = !on; }; go(false); box.querySelector('.ex-tabs [aria-checked=true]')?.focus(); void make(); },
  });
  await wait;
  alive = false; run?.abort(); clearTimeout(timer);
  if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The whole animation without asking, to hand it to another editor. */
export async function quickRender(format) {
  const doc = state.active, { s } = doc;
  app.viewer.stop(); app.viewer.stopEdit();
  const k = format === 'gif' ? Math.min(1, 640 / Math.max(s.w, s.h)) : 1, r = format === 'gif' ? v => Math.max(1, Math.round(v)) : even;
  const p = progress('Creating the file…');
  try {
    const { blob } = await render(doc, { format, w: r(s.w * k), h: r(s.h * k), fps: doc.smooth ? Math.min(s.fps, 50) : null, quality: 0.8, repeat: 1, loop: s.loop, bg: format === 'mp4' ? s.bg || '#ffffff' : s.bg || null }, { onProgress: f => p.set(f) });
    return { blob, name: `${stem(doc.name)}.${format}` };
  } finally { p.done(); }
}

/** The picture at the playhead as a PNG. */
export async function saveStill() {
  const doc = state.active, c = snapshot(doc, Math.min(doc.t, doc.s.dur - 0.1)), blob = await new Promise(r => c.toBlob(r, 'image/png'));
  await app.saveFile(blob, `${stem(doc.name)}.png`, 'image/png');
}
