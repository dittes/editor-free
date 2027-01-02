// timeline.js
// The multi-track timeline: time ruler, track headers, clips with thumbnail
// strips and waveforms, the playhead, trimming, moving, snapping and razor cuts.
// Every edit ends in doc.commitFrom()/doc.change() so it can be undone.

import { state, emit, on, select, isSelected, toggleSelected, prefs } from './store.js';
import { el, showMenu, isMac } from './ui.js';
import { icon } from './icons.js';
import { TRANSITIONS } from './transitions.js';
import { t } from './i18n.js';
import { clipDur, clipEnd, timecode, trimClipStart, trimClipEnd, isPicture } from './doc.js';
import { hasPath } from './path.js';

const ROW_H = { video: 58, text: 34, audio: 48 };
const EDGE = () => (matchMedia('(pointer: coarse)').matches ? 16 : 7);

const imgCache = new Map();
function thumbImage(url) {
  let img = imgCache.get(url);
  if (!img) { img = new Image(); img.src = url; imgCache.set(url, img); img.onload = () => emit('thumbsready'); }
  return img;
}

export class Timeline {
  constructor(root, { player, actions }) {
    this.root = root;
    this.player = player;
    this.actions = actions;
    this.doc = null;
    this.pps = prefs('tlZoom') || 60;           // pixels per second
    this.snap = prefs('snap') ?? true;
    this.build();
    on('time', () => this.updatePlayhead());
    on('selection', () => this.renderClipsState());
    on('several', () => this.updateBar());
    on('tool', () => { this.root.dataset.tool = state.tool; });
    on('thumbsready', () => this.scheduleDecor());
    on('layout', () => this.render());
  }

  build() {
    this.bar = el('div.tl-bar');
    this.scroll = el('div.tl-scroll', { tabindex: -1 });
    this.content = el('div.tl-content');
    this.scroll.append(this.content);
    this.root.replaceChildren(this.bar, this.scroll);
    this.buildBar();
    this.scroll.addEventListener('scroll', () => this.scheduleDecor(), { passive: true });
    this.scroll.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    this.bindPinch();
    this.bindDrop();
    // The empty space below the tracks
    this.scroll.addEventListener('pointerdown', e => { if (this.doc && (e.target === this.content || e.target.closest('.tl-drop-row .tl-lane'))) this.laneDown(e); });
  }

  buildBar() {
    const btn = (ic, tip, fn, key, id) => el('button.icon-btn.sm', { 'data-tip': tip, 'data-key': key || null, html: icon(ic, 16), onclick: fn, dataset: { id: id || '' } });
    this.zoomSlider = el('input.slider.tl-zoom', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': t('Timeline zoom') });
    this.zoomSlider.addEventListener('input', () => this.setZoom(this.sliderToPps(+this.zoomSlider.value)));
    this.snapBtn = btn('magnet', 'Snapping', () => { this.snap = !this.snap; prefs('snap', this.snap); this.snapBtn.classList.toggle('on', this.snap); }, null, 'snap');
    this.snapBtn.classList.toggle('on', this.snap);
    this.bar.replaceChildren(
      btn('scissors', 'Split at playhead', () => this.actions.split(), 'S', 'split'),
      btn('trash', 'Delete', () => this.actions.deleteSelected(false), 'Delete', 'delete'),
      btn('rippleDelete', 'Ripple delete', () => this.actions.deleteSelected(true), 'Shift+Delete', 'ripple'),
      el('div.tb-sep'),
      this.snapBtn,
      btn('several', 'Select several clips', () => { state.several = !state.several; emit('several'); }, null, 'several'),
      btn('trackAdd', 'Add track', e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(this.addTrackItems(), r.left, r.bottom + 4); }, null, 'addTrack'),
      btn('mic', 'Record a voice-over', () => this.actions.recordVoice(), null, 'voice'),
      el('div.grow'),
      el('span.tl-time', { id: 'tlTime' }),
      el('div.grow'),
      btn('zoomOut', 'Zoom out timeline', () => this.zoomStep(-1), '-', 'tlZoomOut'),
      this.zoomSlider,
      btn('zoomIn', 'Zoom in timeline', () => this.zoomStep(1), '+', 'tlZoomIn'),
      btn('zoomFit', 'Fit timeline', () => this.fit(), 'Shift+Z', 'tlFit'),
    );
    this.bar.querySelector('[data-id="addTrack"]').dataset.menuTrigger = '';
    this.syncSlider();
  }

  addTrackItems() {
    return [
      { label: 'Video track', icon: 'video', action: () => this.actions.addTrack('video') },
      { label: 'Text track', icon: 'title', action: () => this.actions.addTrack('text') },
      { label: 'Audio track', icon: 'music', action: () => this.actions.addTrack('audio') },
    ];
  }

  // ─── Zoom ──────────────────────────────────────────────────────────────────

  sliderToPps(v) { return 2 * Math.pow(400, v / 1000); }         // 2 … 800 px/s
  ppsToSlider(p) { return Math.round(1000 * Math.log(p / 2) / Math.log(400)); }
  syncSlider() { this.zoomSlider.value = this.ppsToSlider(this.pps); }

  setZoom(pps, anchorX) {
    pps = Math.max(2, Math.min(800, pps));
    const ax = anchorX ?? (this.player.time * this.pps - this.scroll.scrollLeft);
    const tAt = (this.scroll.scrollLeft + ax - this.headW()) / this.pps;
    this.pps = pps;
    prefs('tlZoom', pps);
    this.render();
    this.scroll.scrollLeft = Math.max(0, tAt * pps + this.headW() - ax);
    this.syncSlider();
    this.scheduleDecor();
  }

  zoomStep(dir) { this.setZoom(this.pps * (dir > 0 ? 1.5 : 1 / 1.5)); }

  fit() {
    const d = Math.max(1, this.doc?.duration || 10);
    const avail = Math.max(100, this.scroll.clientWidth - this.headW() - 30);
    this.setZoom(avail / d, 0);
    this.scroll.scrollLeft = 0;
  }

  onWheel(e) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const r = this.scroll.getBoundingClientRect();
      this.setZoom(this.pps * Math.exp(-e.deltaY * 0.0025), e.clientX - r.left);
    }
  }

  bindPinch() {
    let d0 = 0, p0 = 0;
    const dist = ts => Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
    this.scroll.addEventListener('touchstart', e => { if (e.touches.length === 2) { d0 = dist(e.touches); p0 = this.pps; this.cancelDrag?.(); } }, { passive: true });
    this.scroll.addEventListener('touchmove', e => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      const r = this.scroll.getBoundingClientRect();
      const mid = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      this.setZoom(p0 * dist(e.touches) / d0, mid);
    }, { passive: false });
    this.scroll.addEventListener('touchend', e => { if (e.touches.length < 2) d0 = 0; });
  }

  headW() { return document.body.classList.contains('mobile') ? 56 : 150; }

  // ─── Rendering ─────────────────────────────────────────────────────────────

  setDoc(doc) {
    this.doc = doc;
    this.render();
    if (doc) requestAnimationFrame(() => { if (doc.duration > 0 && doc === this.doc) this.fit(); });
  }

  laneWidth() {
    const d = Math.max(this.doc?.duration || 0, this.player.time) + 20;
    return Math.max(this.scroll.clientWidth - this.headW(), d * this.pps);
  }

  x(tSec) { return tSec * this.pps; }

  render() {
    const doc = this.doc;
    this.root.dataset.tool = state.tool;
    if (!doc) { this.content.replaceChildren(); return; }
    this.root.style.setProperty('--head-w', `${this.headW()}px`);
    const W = this.laneWidth();
    this.content.style.width = `${W + this.headW()}px`;
    this.ruler = el('canvas.tl-ruler');
    this.rulerRow = el('div.tl-row.tl-ruler-row',
      el('div.tl-head.tl-corner', el('span.tl-corner-time', { id: 'tlCorner' })),
      el('div.tl-lane.tl-ruler-lane', { style: { width: `${W}px` } }, this.ruler));
    this.rulerRow.querySelector('.tl-ruler-lane').addEventListener('pointerdown', e => this.scrubStart(e));
    const rows = doc.tracks.map(tr => this.trackRow(tr, W));
    this.dropRow = el('div.tl-row.tl-drop-row', el('div.tl-head'), el('div.tl-lane', { style: { width: `${W}px` } }));
    this.playhead = el('div.tl-playhead', el('div.tl-ph-head'));
    this.snapLine = el('div.tl-snapline');
    this.content.replaceChildren(this.rulerRow, ...rows, this.dropRow, this.playhead, this.snapLine);
    this.playhead.querySelector('.tl-ph-head').addEventListener('pointerdown', e => this.scrubStart(e));
    this.renderClipsState();
    this.updatePlayhead();
    this.scheduleDecor();
    this.updateBar();
  }

  updateBar() {
    const sel = !!state.selection, many = this.bar.querySelector('[data-id="several"]');
    many?.classList.toggle('on', state.several);
    many?.setAttribute('aria-pressed', String(state.several));
    for (const id of ['delete', 'ripple']) { const b = this.bar.querySelector(`[data-id="${id}"]`); if (b) b.disabled = !sel; }
  }

  trackRow(tr, W) {
    const doc = this.doc;
    const kindIcon = tr.role === 'subs' ? 'subtitles' : tr.kind === 'video' ? 'video' : tr.kind === 'audio' ? 'music' : 'title';
    const toggle = (ic, icOff, prop, tip) => {
      const b = el('button.icon-btn.xs.tl-tog', { 'data-tip': tip, html: icon(tr[prop] ? icOff : ic, 14), 'aria-pressed': String(!!tr[prop]) });
      b.classList.toggle('off', !!tr[prop]);
      b.addEventListener('click', e => { e.stopPropagation(); doc.change(t(tip), () => { tr[prop] = !tr[prop]; }); });
      return b;
    };
    const head = el('div.tl-head', { dataset: { track: tr.id } },
      el('span.tl-kind', { html: icon(kindIcon, 15) }),
      el('span.tl-name', { title: t(tr.name) }, t(tr.name)),
      el('span.tl-togs',
        tr.kind !== 'audio' ? toggle('eye', 'eyeOff', 'hidden', 'Hide track') : null,
        tr.kind !== 'text' ? toggle('volume', 'volumeOff', 'muted', 'Mute track') : null,
        toggle('unlock', 'lock', 'locked', 'Lock track')));
    head.addEventListener('contextmenu', e => { e.preventDefault(); this.trackMenu(tr, e.clientX, e.clientY); });
    head.querySelector('.tl-name').addEventListener('dblclick', () => this.actions.renameTrack(tr));
    const lane = el('div.tl-lane', { style: { width: `${W}px` }, dataset: { track: tr.id, kind: tr.kind } });
    if (tr.locked) lane.classList.add('locked');
    lane.addEventListener('pointerdown', e => { if (e.target === lane) this.laneDown(e); });
    lane.addEventListener('contextmenu', e => { if (e.target === lane) { e.preventDefault(); this.trackMenu(tr, e.clientX, e.clientY); } });
    for (const c of doc.clipsOn(tr.id)) lane.append(this.clipEl(c, tr));
    if (tr.kind === 'video' && !tr.locked) lane.append(...this.cutButtons(tr));
    const row = el(`div.tl-row.k-${tr.kind}`, { style: { '--row-h': `${ROW_H[tr.kind]}px` }, dataset: { track: tr.id } }, head, lane);
    if (tr.hidden) row.classList.add('hidden');
    if (tr.muted) row.classList.add('muted');
    return row;
  }

  trackMenu(tr, x, y) {
    showMenu([
      { label: 'Rename track…', action: () => this.actions.renameTrack(tr) },
      '-',
      ...this.addTrackItems(),
      '-',
      { label: 'Delete track', icon: 'trash', action: () => this.actions.deleteTrack(tr), disabled: this.doc.tracks.filter(x => x.kind === tr.kind).length < 2 && !this.doc.clipsOn(tr.id).length },
    ], x, y);
  }

  clipEl(c, tr) {
    const src = this.doc.source(c.sourceId);
    const label = c.kind === 'text' ? (c.text || '').split('\n')[0] : c.kind === 'color' ? t(c.name) : (c.name || src?.name || '');
    const node = el(`div.tl-clip.c-${c.kind}`, { dataset: { clip: c.id }, style: { left: `${this.x(c.timelineStart)}px`, width: `${Math.max(2, this.x(clipDur(c)))}px` } },
      el('canvas.tl-decor'),
      el('div.tl-clip-label', c.kind !== 'text' ? el('span', { html: icon(c.kind === 'audio' ? 'music' : c.slot ? 'plus' : c.kind === 'image' ? 'image' : c.kind === 'color' ? 'palette' : 'video', 12) }) : null,
        el('span.tl-clip-name', label),
        hasPath(c) ? el('span.tl-badge', { html: icon('path', 11) }) : null,
        c.speed !== 1 ? el('span.tl-badge', `${+c.speed.toFixed(2)}×`) : null,
        c.muted && (c.kind === 'video' || c.kind === 'audio') ? el('span.tl-badge', { html: icon('volumeOff', 11) }) : null),
      c.fadeIn > 0 ? el('div.tl-fade.in', { style: { width: `${this.x(c.fadeIn)}px` } }) : null,
      c.fadeOut > 0 ? el('div.tl-fade.out', { style: { width: `${this.x(c.fadeOut)}px` } }) : null,
      el('div.tl-trim.l'), el('div.tl-trim.r'));
    if (tr.role === 'subs') node.classList.add('c-sub');
    if (c.slot) node.classList.add('slot');
    if (c.kind === 'color') node.style.background = c.colors[1] && c.look !== 'plain' ? `linear-gradient(120deg, ${c.colors.join(', ')})` : c.colors[0];
    node.addEventListener('pointerdown', e => this.clipDown(e, c));
    node.addEventListener('dblclick', () => this.actions.openClip?.(c));
    node.addEventListener('contextmenu', e => { e.preventDefault(); if (!isSelected(c.id)) select(c.id); emit('clipmenu', { x: e.clientX, y: e.clientY, id: c.id }); });
    return node;
  }

  /** A button on every cut: it shows the transition there, or offers to add one. */
  cutButtons(tr) {
    const doc = this.doc;
    return doc.cuts().filter(c => c.trackId === tr.id).map(c => {
      const into = doc.transitionInto(c);
      const x = this.x(c.timelineStart), w = into ? Math.max(22, this.x(into.dur)) : 22;
      const b = el(`button.tl-cut${into ? '.on' : ''}`, {
        dataset: { cut: c.id }, style: { left: `${into ? x : x - 11}px`, width: `${w}px` },
        'data-tip': into ? TRANSITIONS.find(k => k.id === into.type)?.label || 'Transition' : 'Add a transition',
        'aria-label': t(into ? 'Change the transition' : 'Add a transition'), html: icon('transition', 14),
      });
      b.addEventListener('pointerdown', e => e.stopPropagation());
      b.addEventListener('click', e => { e.stopPropagation(); this.actions.editCut(c.id); });
      b.addEventListener('contextmenu', e => {
        e.preventDefault(); e.stopPropagation();
        showMenu([
          { label: 'Change the transition', icon: 'transition', action: () => this.actions.editCut(c.id) },
          { label: 'Remove the transition', icon: 'trash', action: () => this.actions.setTransition(c.id, null), disabled: !into },
        ], e.clientX, e.clientY);
      });
      return b;
    });
  }

  /** Update one clip's box during a drag without rebuilding the timeline (keeps pointer capture). */
  placeNode(node, c) {
    node.style.left = `${this.x(c.timelineStart)}px`;
    node.style.width = `${Math.max(2, this.x(clipDur(c)))}px`;
    const lane = this.content.querySelector(`.tl-lane[data-track="${c.trackId}"]`);
    if (lane && node.parentNode !== lane) lane.append(node);
    this.scheduleDecor();
  }

  renderClipsState() {
    for (const n of this.content.querySelectorAll('.tl-clip')) n.classList.toggle('sel', isSelected(n.dataset.clip));
    this.updateBar();
  }

  // Thumbnails and waveforms are drawn only for the visible part of each clip
  scheduleDecor() {
    if (this.decorRaf) return;
    this.decorRaf = requestAnimationFrame(() => { this.decorRaf = 0; this.drawDecor(); this.drawRuler(); });
  }

  drawDecor() {
    const doc = this.doc;
    if (!doc) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const viewL = this.scroll.scrollLeft, viewR = viewL + this.scroll.clientWidth - this.headW();
    for (const node of this.content.querySelectorAll('.tl-clip')) {
      const c = doc.clip(node.dataset.clip);
      if (!c) continue;
      const cv = node.querySelector('.tl-decor');
      if (c.kind === 'text' || c.kind === 'color') { cv.style.display = 'none'; continue; }
      const src = doc.source(c.sourceId);
      const left = this.x(c.timelineStart), width = this.x(clipDur(c));
      const a = Math.max(0, viewL - left - 50), b = Math.min(width, viewR - left + 50);
      if (b <= a) { cv.style.display = 'none'; continue; }
      const h = node.clientHeight;
      cv.style.display = '';
      cv.style.left = `${a}px`;
      cv.style.width = `${b - a}px`;
      cv.style.height = `${h}px`;
      cv.width = Math.ceil((b - a) * dpr); cv.height = Math.ceil(h * dpr);
      const ctx = cv.getContext('2d');
      ctx.scale(dpr, dpr);
      const timeAt = px => c.inSec + ((a + px) / this.pps) * (c.speed || 1);
      // Thumbnail strip
      const thumbs = src?.thumbs || [];
      const showWave = c.kind === 'audio' || (c.kind === 'video' && src?.hasAudio);
      const thumbH = c.kind === 'audio' ? 0 : showWave ? Math.round(h * 0.62) : h;
      if (thumbs.length && thumbH > 0) {
        const tw = Math.max(8, thumbH * thumbs[0].w / thumbs[0].h);
        const start = Math.floor((a % tw === 0 ? a : a - (a % tw)) / tw) * tw - a;
        for (let x = start; x < b - a; x += tw) {
          const tt = timeAt(x + tw / 2);
          let best = thumbs[0];
          if (c.kind === 'video') for (const th of thumbs) if (Math.abs(th.t - tt) < Math.abs(best.t - tt)) best = th;
          const img = thumbImage(best.url);
          if (img.complete && img.naturalWidth) ctx.drawImage(img, x, 0, tw, thumbH);
        }
      }
      // Waveform
      if (showWave && src?.peaks) {
        const { perSecond, data } = src.peaks;
        const top = thumbH, wh = h - thumbH;
        const mid = top + wh / 2;
        ctx.fillStyle = c.kind === 'audio' ? 'rgba(255,255,255,.75)' : 'rgba(255,255,255,.6)';
        const vol = c.muted ? 0.05 : Math.min(2, c.volume ?? 1);
        for (let x = 0; x < b - a; x += 2) {
          const i0 = Math.floor(timeAt(x) * perSecond), i1 = Math.max(i0 + 1, Math.floor(timeAt(x + 2) * perSecond));
          let m = 0;
          for (let i = i0; i < i1 && i < data.length; i++) if (data[i] > m) m = data[i];
          const hh = Math.max(0.5, Math.min(1, m * vol) * (wh / 2 - 2));
          ctx.fillRect(x, mid - hh, 1.4, hh * 2);
        }
      }
    }
  }

  drawRuler() {
    if (!this.ruler || !this.doc) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const viewL = this.scroll.scrollLeft, w = this.scroll.clientWidth - this.headW();
    const cv = this.ruler, h = 24;
    cv.style.left = `${viewL}px`; cv.style.width = `${w}px`;
    cv.width = Math.ceil(w * dpr); cv.height = h * dpr;
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const cs = getComputedStyle(this.root);
    ctx.fillStyle = cs.getPropertyValue('--text-3') || '#888';
    ctx.strokeStyle = cs.getPropertyValue('--border') || '#ccc';
    ctx.font = '10.5px ' + (cs.getPropertyValue('--font') || 'sans-serif');
    // Pick a label step that leaves ~80 px between labels
    const steps = [1 / 30, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
    const step = steps.find(s => s * this.pps >= 80) || 3600;
    const minor = step / (step >= 1 ? (step === 2 || step === 120 ? 4 : 5) : 5);
    const t0 = Math.floor(viewL / this.pps / minor) * minor;
    ctx.beginPath();
    for (let tt = t0; tt * this.pps <= viewL + w; tt += minor) {
      const x = Math.round(tt * this.pps - viewL) + 0.5;
      const major = Math.abs(tt / step - Math.round(tt / step)) < 1e-6;
      ctx.moveTo(x, major ? 12 : 18); ctx.lineTo(x, h);
      if (major) ctx.fillText(this.rulerLabel(tt, step), x + 3, 10);
    }
    ctx.stroke();
  }

  rulerLabel(sec, step) {
    if (step < 1) return timecode(sec, this.doc.settings.fps, { frames: true });
    const m = Math.floor(sec / 60), s = Math.round(sec % 60);
    return sec >= 3600 ? timecode(sec, 0, { hours: true }).slice(0, 8) : `${m}:${String(s).padStart(2, '0')}`;
  }

  updatePlayhead() {
    if (!this.playhead || !this.doc) return;
    const x = this.headW() + this.x(this.player.time);
    this.playhead.style.transform = `translateX(${x}px)`;
    const tc = timecode(this.player.time, this.doc.settings.fps, { frames: true });
    const tl = this.root.querySelector('#tlTime');
    if (tl) tl.textContent = `${tc} / ${timecode(this.doc.duration, this.doc.settings.fps, { frames: true })}`;
    // Keep the playhead in view while playing
    if (this.player.playing) {
      const vx = this.x(this.player.time) - this.scroll.scrollLeft;
      const vw = this.scroll.clientWidth - this.headW();
      if (vx > vw - 30 || vx < 0) this.scroll.scrollLeft = Math.max(0, this.x(this.player.time) - 40);
    }
    // Grow the lanes when the playhead passes the end
    if (this.x(this.player.time) > parseFloat(this.content.style.width) - this.headW() - 40) this.render();
  }

  // ─── Pointer interaction ───────────────────────────────────────────────────

  timeAtClient(clientX) {
    const r = this.scroll.getBoundingClientRect();
    return Math.max(0, (clientX - r.left - this.headW() + this.scroll.scrollLeft) / this.pps);
  }

  scrubStart(e) {
    if (e.button !== 0 || !this.doc) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);
    const wasPlaying = this.player.playing;
    if (wasPlaying) this.player.pause();
    const move = ev => this.player.seek(this.snapTime(this.timeAtClient(ev.clientX), null, ev, true), { scrub: true });
    move(e);
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.snapLine.classList.remove('show');
      this.player.seek(this.player.time);
      if (wasPlaying) this.player.play();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  /**
   * On empty ground: a click moves the playhead, dragging with the mouse draws a frame that selects every
   * clip it touches. With a finger it moves the playhead, as on the ruler.
   */
  laneDown(e) {
    if (e.button !== 0 || !this.doc) return;
    const more = e.shiftKey || (isMac ? e.metaKey : e.ctrlKey), keep = more ? [...state.selected] : [];
    if (e.pointerType === 'touch') { if (!state.several) select(null); this.scrubStart(e); return; }
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, s0 = this.scroll.scrollLeft, t0 = this.scroll.scrollTop;
    let box = null;
    const nodes = [...this.content.querySelectorAll('.tl-clip')].filter(n => !n.closest('.locked'));
    const move = ev => {
      if (!box && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!box) this.content.append(box = el('div.tl-frame'));
      const r = this.scroll.getBoundingClientRect();
      if (ev.clientX > r.right - 24) this.scroll.scrollLeft += 12; else if (ev.clientX < r.left + this.headW() + 12) this.scroll.scrollLeft -= 12;
      const c = this.content.getBoundingClientRect(), ax = sx - (this.scroll.scrollLeft - s0), ay = sy - (this.scroll.scrollTop - t0);   // where the frame began, on the screen now
      const a = { l: Math.min(ax, ev.clientX), r: Math.max(ax, ev.clientX), t: Math.min(ay, ev.clientY), b: Math.max(ay, ev.clientY) };
      Object.assign(box.style, { left: `${a.l - c.left}px`, top: `${a.t - c.top}px`, width: `${a.r - a.l}px`, height: `${a.b - a.t}px` });
      const hit = nodes.filter(n => { const q = n.getBoundingClientRect(); return q.left < a.r && q.right > a.l && q.top < a.b && q.bottom > a.t; }).map(n => n.dataset.clip);
      const now = [...new Set([...keep, ...hit])];
      if (now.join() !== state.selected.join()) select(now);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      box?.remove();
      if (box) return;
      if (!more) select(null);
      this.player.seek(this.snapTime(this.timeAtClient(sx), null, e, true));
      this.snapLine.classList.remove('show');
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    if (!more) select(null);
  }

  /** Snap a time to clip edges, the playhead and 0, within 8 screen pixels. Clips in `skip` (an id or a set of ids) do not count. */
  snapTime(tt, skip, ev, forScrub = false) {
    this.snapLine.classList.remove('show');
    if (!this.snap || ev?.altKey) return tt;
    const pts = [0];
    if (!forScrub) pts.push(this.player.time);
    for (const c of this.doc.clips) if (c.id !== skip && !skip?.has?.(c.id)) pts.push(c.timelineStart, clipEnd(c));
    const tol = 8 / this.pps;
    let best = null;
    for (const p of pts) if (Math.abs(p - tt) < tol && (best === null || Math.abs(p - tt) < Math.abs(best - tt))) best = p;
    if (best === null) return tt;
    this.snapLine.style.transform = `translateX(${this.headW() + this.x(best)}px)`;
    this.snapLine.classList.add('show');
    return best;
  }

  clipDown(e, c) {
    if (e.button !== 0) return;
    const doc = this.doc;
    const tr = doc.track(c.trackId);
    e.stopPropagation();
    if (state.tool === 'razor') {
      if (tr.locked) return;
      const at = this.snapTime(this.timeAtClient(e.clientX), null, e);
      this.actions.splitClipAt(c.id, at);
      return;
    }
    // Shift, Ctrl/Cmd or the button "Select several clips" add to the selection. What a click on a clip that is
    // selected already means is only clear when the pointer goes up: it could be the start of a drag.
    const more = state.several || e.shiftKey || (isMac ? e.metaKey : e.ctrlKey), was = isSelected(c.id);
    const click = !was ? null : more ? () => toggleSelected(c.id) : state.selected.length > 1 ? () => select(c.id) : null;
    if (!was) { if (more) toggleSelected(c.id); else select(c.id); }
    if (tr.locked) { click?.(); return; }
    const node = e.currentTarget;
    const r = node.getBoundingClientRect();
    const edge = EDGE();
    const mode = more ? 'move' : e.clientX - r.left < edge ? 'start' : r.right - e.clientX < edge ? 'end' : 'move';
    const sx = e.clientX, sy = e.clientY;
    const before = doc.snapshot();
    // Everything that moves along: [clip, its place before, its box]
    const group = (mode === 'move' ? doc.clips.filter(o => o === c || (isSelected(o.id) && !doc.track(o.trackId).locked)) : [c])
      .map(o => ({ o, start: o.timelineStart, track: o.trackId, node: o === c ? node : this.content.querySelector(`.tl-clip[data-clip="${o.id}"]`) }));
    const ids = new Set(group.map(g => g.o.id)), first = Math.min(...group.map(g => g.start)), from = c.timelineStart;
    const edges = [0, clipDur(c), ...(group.length > 1 ? group.flatMap(g => [g.start - from, clipEnd(g.o) - from]) : [])];
    const src = doc.source(c.sourceId);
    const grabOffset = this.timeAtClient(e.clientX) - c.timelineStart;
    let moved = false;
    const onMove = ev => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      moved = true;
      this.root.classList.add('dragging');
      const tAt = this.timeAtClient(ev.clientX);
      if (mode === 'move') {
        let start = tAt - grabOffset;
        // Snap the start or the end of the clip, or of any clip that moves along
        for (const d of edges) { const s = this.snapTime(start + d, ids, ev); if (s !== start + d) { start = s - d; break; } }
        const by = Math.max(-first, start - from);
        for (const g of group) g.o.timelineStart = Math.max(0, g.start + by);
        // Moving onto another compatible track
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.tl-lane[data-track]');
        const target = lane && doc.track(lane.dataset.track);
        if (target && !target.locked && compatible(c, target)) this.toTrack(group, c, target);
      } else if (mode === 'start') {
        trimClipStart(c, src, this.snapTime(tAt, c.id, ev));
      } else {
        trimClipEnd(c, src, this.snapTime(tAt, c.id, ev));
      }
      for (const g of group) this.placeNode(g.node, g.o);
      this.player.render();
      if (mode !== 'move') this.player.seek(mode === 'start' ? c.timelineStart : Math.max(c.timelineStart, clipEnd(c) - doc.frame), { scrub: true });
      emit('clipedit', c.id);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      this.cancelDrag = null;
      this.root.classList.remove('dragging');
      this.snapLine.classList.remove('show');
      if (!moved) { click?.(); return; }
      for (const g of group) doc.resolveOverlaps(g.o, ids);
      doc.commitFrom(mode !== 'move' ? 'Trim clip' : group.length > 1 ? 'Move clips' : 'Move clip', before);
    };
    this.cancelDrag = () => { moved = false; onUp(); doc.restore(before); this.render(); };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  /** Clip c goes to another track; clips of the same kind move by as many tracks, if there are enough. */
  toTrack(group, c, target) {
    if (group.length === 1) { c.trackId = target.id; return; }
    const list = this.doc.tracks.filter(tr => tr.kind === target.kind && !!tr.role === !!target.role);
    const mine = group.filter(g => compatible(g.o, target) && list.some(tr => tr.id === g.track)), home = group.find(g => g.o === c).track;
    const d = list.indexOf(target) - list.findIndex(tr => tr.id === home);
    const to = mine.map(g => list[list.findIndex(tr => tr.id === g.track) + d]);
    if (to.every(tr => tr && !tr.locked)) mine.forEach((g, i) => { g.o.trackId = to[i].id; });
  }

  // ─── Drag from the media bin (and files from the desktop) ──────────────────

  /** The empty template slot under the pointer, if there is one. */
  slotAt(e) { return document.elementsFromPoint(e.clientX, e.clientY).find(n => n.matches?.('.tl-clip.slot'))?.dataset.clip || null; }

  bindDrop() {
    const laneAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.tl-lane');
    this.scroll.addEventListener('dragover', e => {
      const types = [...(e.dataTransfer?.types || [])];
      if (!types.includes('application/x-vs-source') && !types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      this.scroll.classList.add('drop-on');
      const lane = laneAt(e);
      this.content.querySelectorAll('.tl-lane.drop').forEach(n => n !== lane && n.classList.remove('drop'));
      lane?.classList.add('drop');
      const tt = this.snapTime(this.timeAtClient(e.clientX), null, e);
      this.snapLine.style.transform = `translateX(${this.headW() + this.x(tt)}px)`;
      this.snapLine.classList.add('show');
    });
    const clear = () => { this.scroll.classList.remove('drop-on'); this.content.querySelectorAll('.tl-lane.drop').forEach(n => n.classList.remove('drop')); this.snapLine.classList.remove('show'); };
    this.scroll.addEventListener('dragleave', e => { if (!this.scroll.contains(e.relatedTarget)) clear(); });
    this.scroll.addEventListener('drop', e => {
      const lane = laneAt(e);
      const at = this.snapTime(this.timeAtClient(e.clientX), null, e);
      clear();
      const id = e.dataTransfer.getData('application/x-vs-source');
      if (id) {
        e.preventDefault(); e.stopPropagation();
        const slot = this.slotAt(e);
        if (slot) this.actions.fillSlot(slot, id);
        else this.actions.addSourceAt(id, at, lane?.dataset.track || null);
        return;
      }
      if (e.dataTransfer.files?.length) {
        e.preventDefault(); e.stopPropagation();
        const slot = this.slotAt(e);
        if (slot) this.actions.fillSlots([...e.dataTransfer.files], slot);
        else this.actions.importFiles([...e.dataTransfer.files], { at, trackId: lane?.dataset.track || null });
      }
    });
  }
}

export function compatible(c, track) {
  if (track.kind === 'audio') return c.kind === 'audio';
  if (track.kind === 'text') return c.kind === 'text';
  return isPicture(c);
}

export { isMac };
