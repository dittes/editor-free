// gallery.js
// The template gallery: animated cards to choose from, then a form with a live
// preview where texts, colours, format and the visitor's own files go in.

import { el, dialog, field, segmented, slider, colorRow, pickFiles, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { ASPECTS, VideoDoc } from './doc.js';
import { drawFrame } from './render.js';
import { stillBitmap, makeThumbs } from './media.js';
import { GROUPS, TEMPLATES, LOWER_THIRDS, buildTemplate } from './templates.js';

/** Like field(), but not a <label>: a click beside the buttons must not press the first one. */
const plainField = (label, control, hint) => el('div.field', el('span.field-label', t(label)), control, hint ? el('span.field-hint', hint) : null);   // the hint comes translated

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays a project on a small canvas in a loop. doc() is read again after every restart. */
export class MiniPlayer {
  constructor(canvas, doc, { getFrame = () => null, still = null, auto = false } = {}) {
    Object.assign(this, { canvas, doc, getFrame, still, auto, raf: 0 });
    this.ctx = canvas.getContext('2d');
    if (auto && !calm()) this.play(); else this.rest();
  }
  draw(tt) { drawFrame(this.ctx, this.doc, tt, this.canvas.width, this.canvas.height, this.getFrame, { hints: true }); }
  rest() { cancelAnimationFrame(this.raf); this.raf = 0; this.draw(this.still ?? Math.min(1.6, this.doc.duration * 0.45)); }
  play() {
    if (this.raf) return;
    const t0 = performance.now();
    const loop = now => {
      if (!this.canvas.isConnected && now - t0 > 500) { this.raf = 0; return; }
      this.draw(((now - t0) / 1000) % Math.max(0.1, this.doc.duration));
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}

/** A project that shows one lower third over a neutral picture. */
export function lowerSample(p, size = [1920, 1080]) {
  const doc = new VideoDoc('');
  Object.assign(doc.settings, { width: size[0], height: size[1] });
  doc.clips.push(doc.makeColor({ look: 'gradient', colors: ['#7389a6', '#2b3648'], dur: 4 }));
  const c = doc.makeText(t(p.text), { ...p.style, size: 0.105 }, { start: 0.3, dur: 3.5, y: 0.7 });
  Object.assign(c.transform, { w: p.w });
  c.anim = { ...p.anim };
  doc.clips.push(c);
  return doc;
}

const cards = new Map();   // sample projects, built once
function sampleOf(tpl) {
  if (!cards.has(tpl.id)) cards.set(tpl.id, tpl.group === 'lower' ? lowerSample(tpl) : buildTemplate(tpl, { size: ASPECTS[tpl.aspect] }));
  return cards.get(tpl.id);
}
const STILLS = { bold: 3.6, countdown: 0.6, ending: 2.5, cuts: 1.2, before: 3.75, tips: 4.2, offer: 3, quote: 3, gallery: 4.6, memories: 2.4, lively: 1.6, mono: 2.4, cinema: 3, clean: 2.2, logo: 2.2 };

export function templateCard(tpl, onPick) {
  const [w, h] = ASPECTS[tpl.aspect || '16:9'], tall = h > w, k = (tall ? 200 : 280) / w;
  const canvas = el('canvas', { width: Math.round(w * k), height: Math.round(h * k) });
  const card = el(`button.tpl${tall ? '.tall' : ''}`, { dataset: { tpl: tpl.id }, onclick: () => onPick(tpl) },
    el('span.tpl-pic', canvas), el('strong', t(tpl.label)), tpl.desc ? el('span.tpl-desc', t(tpl.desc)) : null);
  let mini = null;
  const start = () => { (mini ||= new MiniPlayer(canvas, sampleOf(tpl), { still: STILLS[tpl.id] ?? 2 })).play(); };
  requestAnimationFrame(() => { mini ||= new MiniPlayer(canvas, sampleOf(tpl), { still: STILLS[tpl.id] ?? 2 }); });
  if (!calm()) {
    card.addEventListener('pointerenter', start);
    card.addEventListener('focus', start);
    card.addEventListener('pointerleave', () => mini?.rest());
    card.addEventListener('blur', () => mini?.rest());
  }
  return card;
}

/** The gallery. Resolves to a template (or lower third), or null. */
export async function chooseTemplate(group = 'intro') {
  let done;
  const grid = el('div.tpl-grid'), tabs = el('div');
  const show = g => {
    group = g;
    tabs.replaceChildren(segmented(GROUPS, group, show));
    const list = g === 'lower' ? LOWER_THIRDS : TEMPLATES.filter(x => x.group === g);
    grid.classList.toggle('tall', g === 'reel');
    grid.replaceChildren(...list.map(x => templateCard(x, v => done(v))));
  };
  show(group);
  const res = await dialog({
    title: 'Templates', width: 860, className: 'tpl-dlg', buttons: [{ label: 'Cancel', value: null }],
    body: el('div.stack', tabs, grid), onOpen: (_box, close) => { done = close; },
  });
  return res || null;
}

/**
 * Fill in a template. host: {doc (open project or null), importFile(file) → source}
 * Resolves to {project: VideoDoc, where: 'new'|'start'|'end'}, or null.
 */
export async function setUpTemplate(tpl, host) {
  const open = host.doc?.clips.length ? host.doc : null;
  const st = {
    aspect: tpl.aspect, texts: Object.fromEntries(tpl.fields.map(f => [f.key, t(f.value)])), colors: [...tpl.colors],
    media: [], pace: tpl.pace || 4, music: null, where: open && tpl.group === 'intro' ? (tpl.atEnd ? 'end' : 'start') : 'new',
  };
  const stills = new Map();
  const format = () => (st.where === 'new' ? { size: ASPECTS[st.aspect], aspect: st.aspect } : { size: [open.settings.width, open.settings.height], aspect: open.settings.aspect, fps: open.settings.fps });
  const make = () => buildTemplate(tpl, { ...st, ...format() });
  const canvas = el('canvas'), form = el('div.stack.tpl-form');
  let mini = null;
  const refresh = () => {
    const doc = make(), { width: W, height: H } = doc.settings, k = Math.min(400 / W, 400 / H);
    canvas.width = Math.round(W * k * 1.5); canvas.height = Math.round(H * k * 1.5);
    canvas.style.width = `${Math.round(W * k)}px`;
    if (mini) { mini.doc = doc; if (!mini.raf) mini.rest(); }
    else mini = new MiniPlayer(canvas, doc, { auto: true, still: STILLS[tpl.id], getFrame: c => stills.get(c.sourceId) || null });
  };
  const add = async files => {
    for (const f of files) {
      const src = await host.importFile(f).catch(() => null);
      if (!src || src.kind === 'audio') { toast(t('"{name}" is not a video, audio or image file.', { name: f.name }), { kind: 'warn' }); continue; }
      st.media.push(src);
      if (src.kind === 'image') stills.set(src.id, await stillBitmap(src.file, 900));
      else {
        src.thumbs = src.thumbs?.length ? src.thumbs : await makeThumbs(src);
        const th = src.thumbs[Math.floor(src.thumbs.length / 3)];
        if (th) { const img = new Image(); img.src = th.url; await img.decode().catch(() => {}); stills.set(src.id, { img, w: th.w, h: th.h }); }
      }
      render(); refresh();
    }
  };
  const max = Array.isArray(tpl.slots) ? tpl.slots[2] : tpl.slots || 0;
  const mediaField = () => {
    const move = (i, d) => { const [m] = st.media.splice(i, 1); st.media.splice(i + d, 0, m); render(); refresh(); };
    const items = st.media.map((s, i) => {
      const f = stills.get(s.id), cv = el('canvas', { width: 128, height: 80 }), img = f?.img || f;
      if (img) { const iw = f.w || img.width, ih = f.h || img.height, k = Math.max(128 / iw, 80 / ih); cv.getContext('2d').drawImage(img, (128 - iw * k) / 2, (80 - ih * k) / 2, iw * k, ih * k); }
      return el('div.tpl-item', { title: s.name }, cv, el('span.tpl-n', String(i + 1)),
        el('span.tpl-item-acts',
          el('button.icon-btn.xs', { 'data-tip': 'Move forward', disabled: i === 0, html: icon('chevronLeft', 12), onclick: () => move(i, -1) }),
          el('button.icon-btn.xs', { 'data-tip': 'Remove', html: icon('close', 12), onclick: () => { st.media.splice(i, 1); render(); refresh(); } }),
          el('button.icon-btn.xs', { 'data-tip': 'Move back', disabled: i === st.media.length - 1, html: icon('chevronRight', 12), onclick: () => move(i, 1) })));
    });
    const fixed = !Array.isArray(tpl.slots), left = max - st.media.length;
    return plainField(tpl.slotName || 'Your pictures and videos', el('div.stack',
      items.length ? el('div.tpl-items', ...items) : null,
      left > 0 ? el('button.btn.tpl-add', { onclick: async () => add((await pickFiles({ accept: 'image/*,video/*', multiple: max > 1 })).slice(0, left)) }, el('span', { html: icon('plus', 14) }), t('Choose files…')) : null),
    fixed ? (max > 1 ? t('Room for {n}. You can also add them later on the timeline.', { n: max }) : t('You can also add it later on the timeline.')) : t('As many as you like. You can also add them later.'));
  };
  const render = () => {
    const long = Array.isArray(tpl.slots) && tpl.pace;
    form.replaceChildren(...[
      open ? field('Where', segmented([['new', 'New project'], ['start', 'At the start'], ['end', 'At the end']], st.where, v => { st.where = v; render(); refresh(); }), st.where === 'new' ? null : 'It is added to the open project and takes its format.') : null,
      st.where === 'new' ? field('Format', segmented([['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5']], st.aspect, v => { st.aspect = v; refresh(); })) : null,
      max ? mediaField() : null,
      ...tpl.fields.map(f => {
        const input = el(f.long ? 'textarea.input' : 'input.input', { rows: f.long ? 3 : null, dataset: { key: f.key } });
        input.value = st.texts[f.key];
        input.addEventListener('input', () => { st.texts[f.key] = input.value; refresh(); });
        return field(f.label, input);
      }),
      plainField('Colours', el('div.stack', ...st.colors.map((c, i) => colorRow(c, v => { st.colors[i] = v || c; refresh(); })))),
      long ? field('Seconds per picture', slider(1, 10, 0.5, st.pace, v => { st.pace = v; refresh(); }, v => `${v} s`)) : null,
      tpl.group !== 'intro' ? field('Music', el('div.row',
        el('button.btn', { onclick: async () => { const [f] = await pickFiles({ accept: 'audio/*' }); if (!f) return; const s = await host.importFile(f).catch(() => null); if (s?.hasAudio) { st.music = s; render(); } } }, el('span', { html: icon('music', 14) }), st.music ? st.music.name : t('Choose a file…')),
        st.music ? el('button.icon-btn.sm', { 'data-tip': 'Remove', html: icon('close', 14), onclick: () => { st.music = null; render(); } }) : null)) : null,
    ].filter(Boolean));
  };
  render();
  const drop = e => { const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return; e.preventDefault(); e.stopPropagation(); if (max) add(files.slice(0, max - st.media.length)); };
  const body = el('div.tpl-setup', el('div.tpl-stage', canvas), form);
  body.addEventListener('drop', drop);
  const ok = await dialog({ title: tpl.label, width: 860, className: 'tpl-dlg', body, onOpen: () => refresh(), buttons: [{ label: 'Back', value: 'back' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Use template', value: 'use', primary: true }] });
  cancelAnimationFrame(mini?.raf);
  for (const f of stills.values()) f.close?.();
  if (ok === 'back') return 'back';
  if (ok !== 'use') return null;
  return { project: make(), where: st.where };
}
