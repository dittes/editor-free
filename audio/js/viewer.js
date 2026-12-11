// viewer.js
// The timeline: a zoomable time ruler, one lane per track with high-DPI canvas
// waveforms (stereo as L/R, mono as one), clips you drag, trim and fade right on
// the waveform, a time range selection, markers and the playhead. Drawing is
// virtual: the canvases only ever cover the visible area, so hour-long files
// stay smooth at any zoom.

import { state, emit, on, select, prefs } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { fmtTime } from './doc.js';
import { clipEnvelope, fadeShape } from './engine.js';
import { PEAK_BLOCK, PEAK_BLOCK2 } from './ops.js';

const RULER_H = 30;
const coarse = () => matchMedia('(pointer: coarse)').matches;

export class Timeline {
  constructor(root, player) {
    this.root = root;
    this.player = player;
    this.doc = null;
    this.pps = 100;            // pixels per second
    this.scrollX = 0;          // seconds at the left edge
    this.fitted = true;
    this.H = prefs('trackHeight') || 112;
    this.drag = null;
    this.hover = null;
    this.snapLine = null;
    this.rec = null;           // live recording preview
    this.pointers = new Map();
    this.colors = null;

    this.corner = el('div.tl-corner');
    this.ruler = el('canvas.tl-ruler');
    this.heads = el('div.tl-heads');
    this.lanesCanvas = el('canvas.tl-canvas');
    this.lanes = el('div.tl-lanes', this.lanesCanvas);
    this.hint = el('div.tl-hint');
    this.body = el('div.tl-body', el('div.tl-inner', this.heads, this.lanes));
    this.hspace = el('div.tl-hspace');
    this.hscroll = el('div.tl-hscroll', this.hspace);
    this.playhead = el('div.tl-playhead', el('div.tl-ph-cap'));
    this.main = el('div.tl-main',
      el('div.tl-top', this.corner, el('div.tl-ruler-wrap', this.ruler)),
      this.body, el('div.tl-bottom', el('div.tl-hcorner'), this.hscroll), this.playhead, this.hint);
    root.append(this.main);

    new ResizeObserver(() => { if (this.fitted) this.fit(true); else this.invalidate(); }).observe(this.lanes.parentElement.parentElement);
    this.body.addEventListener('scroll', () => this.invalidate());
    this.hscroll.addEventListener('scroll', () => {
      if (this.syncingScroll) return;
      this.scrollX = this.hscroll.scrollLeft / (this.pps * this.hk);
      this.fitted = false;
      this.invalidate(false);
    });
    this.bindPointer();
    this.bindRuler();
    root.addEventListener('wheel', e => this.onWheel(e), { passive: false });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.colors = null; this.invalidate(); });
    new MutationObserver(() => { this.colors = null; this.invalidate(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    on('playhead', tm => this.placePlayhead(tm, true));
    on('selection', () => this.invalidate());
    on('tool', () => { root.dataset.tool = state.tool; });
    root.dataset.tool = state.tool;
  }

  setDoc(doc) {
    this.doc = doc;
    this.drag = null;
    if (doc) {
      this.fitted = true;
      this.renderHeads();
      requestAnimationFrame(() => { this.fit(true); this.placePlayhead(this.player.time()); });
    }
  }

  // ─── Geometry ──────────────────────────────────────────────────────────────

  get viewW() { return this.lanes.clientWidth || 600; }
  get viewSec() { return this.viewW / this.pps; }
  get headW() { return this.heads.offsetWidth; }
  x(tm) { return (tm - this.scrollX) * this.pps; }
  tAt(x) { return this.scrollX + x / this.pps; }
  get contentSec() { return Math.max((this.doc?.duration || 0) * 1.08 + 2, this.viewSec); }
  minPps() { return Math.max(0.05, this.viewW / Math.max(10, (this.doc?.duration || 0) * 1.5)); }
  maxPps() { return (this.doc?.sampleRate || 48000) * 2; }

  /** Zoom so the whole project fits the view. */
  fit(keep) {
    if (!this.doc) return;
    const dur = Math.max(this.doc.duration, 5);
    this.pps = Math.max(this.minPps(), (this.viewW - 4) / dur);
    this.scrollX = 0;
    this.fitted = true;
    if (!keep) emit('zoom');
    this.invalidate();
    emit('zoom');
  }

  zoomTo(pps, anchorX = this.viewW / 2) {
    const ta = this.tAt(anchorX);
    this.pps = Math.max(this.minPps(), Math.min(this.maxPps(), pps));
    this.scrollX = Math.max(0, ta - anchorX / this.pps);
    this.fitted = false;
    this.clampScroll();
    this.invalidate();
    emit('zoom');
  }

  zoomStep(dir, anchorX) {
    let ax = anchorX;
    if (ax === undefined) {
      const ph = this.x(this.player.time());
      ax = ph >= 0 && ph <= this.viewW ? ph : this.viewW / 2;
    }
    this.zoomTo(this.pps * (dir > 0 ? 1.6 : 1 / 1.6), ax);
  }

  /** Zoom so a time range fills the view. */
  zoomToRange(s, e) {
    if (e - s < 1e-4) return;
    this.pps = Math.max(this.minPps(), Math.min(this.maxPps(), this.viewW / ((e - s) * 1.1)));
    this.scrollX = Math.max(0, s - (e - s) * 0.05);
    this.fitted = false;
    this.invalidate();
    emit('zoom');
  }

  get zoomPercent() {
    const fitPps = (this.viewW - 4) / Math.max(this.doc?.duration || 0, 5);
    return Math.round((this.pps / fitPps) * 100);
  }

  clampScroll() {
    this.scrollX = Math.max(0, Math.min(this.scrollX, Math.max(0, this.contentSec - this.viewSec)));
  }

  scrollIntoView(tm) {
    if (tm < this.scrollX || tm > this.scrollX + this.viewSec) {
      this.scrollX = Math.max(0, tm - this.viewSec * 0.1);
      this.fitted = false;
      this.invalidate();
    }
  }

  // ─── Track heads ───────────────────────────────────────────────────────────

  renderHeads() {
    const doc = this.doc;
    if (!doc) return;
    this.root.style.setProperty('--track-h', `${this.H}px`);
    const anySolo = doc.tracks.some(tr => tr.solo);
    this.heads.replaceChildren(...doc.tracks.map(tr => {
      const name = el('div.th-name', { title: tr.name }, tr.name);
      name.addEventListener('dblclick', () => this.renameTrack(tr, name));
      const btn = (label, tip, on_, fn, cls) => el(`button.th-btn${cls}`, { 'aria-pressed': String(on_), 'data-tip': tip, onclick: e => { e.stopPropagation(); fn(); } }, label);
      const vol = el('input.th-vol', { type: 'range', min: -36, max: 12, step: 0.5, value: tr.gain, 'aria-label': t('Volume'), 'data-tip': 'Volume' });
      let before = null;
      vol.addEventListener('pointerdown', e => e.stopPropagation());
      vol.addEventListener('input', () => { before ??= doc.snapshot(); doc.track(tr.id).gain = +vol.value; doc.live(); volOut.textContent = fmtDb(+vol.value); });
      vol.addEventListener('change', () => { if (before) doc.commitFrom('Track volume', before); before = null; });
      const volOut = el('span.th-db', fmtDb(tr.gain));
      const head = el('div.track-head', { dataset: { id: tr.id }, style: { '--c': tr.color } },
        el('div.th-color'),
        el('div.th-main',
          el('div.th-row', name,
            btn('M', 'Mute', tr.muted, () => emit('trackcmd', { id: tr.id, cmd: 'mute' }), '.mute'),
            btn('S', 'Solo', tr.solo, () => emit('trackcmd', { id: tr.id, cmd: 'solo' }), '.solo')),
          el('div.th-row.th-vol-row', el('span.th-ico', { html: icon('volume', 14) }), vol, volOut)));
      if (state.trackId === tr.id) head.classList.add('on');
      if (tr.muted || (anySolo && !tr.solo)) head.classList.add('silent');
      head.addEventListener('pointerdown', () => { state.trackId = tr.id; this.renderHeads(); emit('trackfocus', tr.id); });
      head.addEventListener('contextmenu', e => { e.preventDefault(); state.trackId = tr.id; emit('trackmenu', { id: tr.id, x: e.clientX, y: e.clientY }); });
      return head;
    }), el('button.th-add', { 'data-tip': 'Add track', onclick: () => emit('trackcmd', { cmd: 'add' }) },
      el('span', { html: icon('plus', 16) }), el('span', t('Add track'))));
  }

  renameTrack(tr, node) {
    const input = el('input.input.th-input', { value: tr.name });
    node.replaceWith(input);
    input.focus(); input.select();
    let done = false;
    const finish = ok => {
      if (done) return; done = true;
      const v = input.value.trim();
      if (ok && v && v !== tr.name) this.doc.change('Rename track', () => { this.doc.track(tr.id).name = v; });
      else this.renderHeads();
    };
    input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  invalidate(syncScrollbar = true) {
    if (syncScrollbar) this.needScrollSync = true;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  readColors() {
    const cs = getComputedStyle(document.documentElement);
    const v = n => cs.getPropertyValue(n).trim();
    this.colors = {
      dark: document.documentElement.dataset.theme === 'dark',
      text: v('--text'), text2: v('--text-2'), text3: v('--text-3'), border: v('--border'), borderSoft: v('--border-soft'),
      lane: v('--lane'), laneAlt: v('--lane-alt'), accent: v('--accent'), surface: v('--surface'), canvas: v('--canvas'),
    };
    return this.colors;
  }

  sizeCanvas(cv, w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`; cv.style.height = `${h}px`;
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  draw() {
    const doc = this.doc;
    if (!doc) return;
    const C = this.colors || this.readColors();
    const W = this.viewW, bodyH = this.body.clientHeight;
    const contentH = doc.tracks.length * this.H;
    this.lanes.style.height = `${Math.max(contentH + 44, bodyH)}px`;
    this.clampScroll();
    this.syncScrollbar();
    this.drawRuler(C, W);
    const top = this.body.scrollTop;
    const ctx = this.sizeCanvas(this.lanesCanvas, W, bodyH);
    this.lanesCanvas.style.top = '0px';
    ctx.clearRect(0, 0, W, bodyH);
    // Lanes
    doc.tracks.forEach((tr, i) => {
      const y = i * this.H - top;
      if (y > bodyH || y + this.H < 0) return;
      ctx.fillStyle = i % 2 ? C.laneAlt : C.lane;
      ctx.fillRect(0, y, W, this.H);
      if (state.trackId === tr.id) { ctx.fillStyle = C.dark ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.018)'; ctx.fillRect(0, y, W, this.H); }
      ctx.fillStyle = C.borderSoft;
      ctx.fillRect(0, y + this.H - 1, W, 1);
    });
    // Grid lines from the ruler
    ctx.save();
    ctx.globalAlpha = C.dark ? 0.35 : 0.5;
    for (const gx of this.gridX || []) { ctx.fillStyle = C.borderSoft; ctx.fillRect(Math.round(gx), 0, 1, Math.min(bodyH, contentH - top)); }
    ctx.restore();
    // Clips
    const anySolo = doc.tracks.some(tr => tr.solo);
    for (const c of doc.clips) {
      const ti = doc.trackIndex(c.trackId);
      if (ti < 0) continue;
      const y = ti * this.H - top;
      if (y > bodyH || y + this.H < 0) continue;
      const x0 = this.x(c.startSec), x1 = this.x(c.startSec + c.durationSec);
      if (x1 < -2 || x0 > W + 2) continue;
      const tr = doc.tracks[ti];
      this.drawClip(ctx, c, tr, x0, x1, y, C, tr.muted || (anySolo && !tr.solo));
    }
    if (this.rec) this.drawRecording(ctx, C, top);
    // Time selection
    const sel = doc.selection;
    if (sel && sel.endSec > sel.startSec) {
      const a = this.x(sel.startSec), b = this.x(sel.endSec);
      ctx.fillStyle = C.dark ? 'rgba(245,158,11,.16)' : 'rgba(217,119,6,.13)';
      ctx.fillRect(a, 0, b - a, Math.min(bodyH, contentH - top));
      ctx.fillStyle = C.accent;
      ctx.fillRect(Math.round(a), 0, 1, Math.min(bodyH, contentH - top));
      ctx.fillRect(Math.round(b), 0, 1, Math.min(bodyH, contentH - top));
    }
    // Markers
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = C.accent;
    ctx.globalAlpha = 0.7;
    for (const m of doc.markers) {
      const mx = Math.round(this.x(m.timeSec)) + 0.5;
      if (mx < 0 || mx > W) continue;
      ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, Math.min(bodyH, contentH - top)); ctx.stroke();
    }
    ctx.restore();
    if (this.snapLine != null) {
      ctx.fillStyle = '#0ea5e9';
      ctx.fillRect(Math.round(this.x(this.snapLine)), 0, 1, bodyH);
    }
    // Empty-state hint
    const empty = !doc.clips.length && !this.rec;
    this.hint.classList.toggle('show', empty);
    if (empty) this.hint.textContent = t('Drop audio or video files here, or press R to record.');
    this.placePlayhead(this.player.time());
  }

  syncScrollbar() {
    const contentPx = this.contentSec * this.pps;
    this.hk = Math.min(1, 8e6 / contentPx);
    if (!this.needScrollSync) return;
    this.needScrollSync = false;
    this.syncingScroll = true;
    this.hspace.style.width = `${Math.max(this.viewW, contentPx * this.hk)}px`;
    this.hscroll.scrollLeft = this.scrollX * this.pps * this.hk;
    requestAnimationFrame(() => { this.syncingScroll = false; });
  }

  rulerStep() {
    const minPx = 80;
    const steps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
    return steps.find(s => s * this.pps >= minPx) || 3600;
  }

  drawRuler(C, W) {
    const ctx = this.sizeCanvas(this.ruler, W, RULER_H);
    ctx.clearRect(0, 0, W, RULER_H);
    const step = this.rulerStep();
    const sub = step / (String(step).startsWith('2') ? 4 : 5);
    const t0 = Math.floor(this.scrollX / sub) * sub;
    ctx.font = `11px ${getComputedStyle(document.body).fontFamily}`;
    ctx.textBaseline = 'top';
    this.gridX = [];
    for (let tm = t0; tm <= this.scrollX + this.viewSec + sub; tm += sub) {
      const x = Math.round(this.x(tm)) + 0.5;
      const major = Math.abs(tm / step - Math.round(tm / step)) < 1e-6;
      ctx.fillStyle = major ? C.text3 : C.border;
      ctx.fillRect(x - 0.5, major ? 14 : 22, 1, major ? 16 : 8);
      if (major) {
        this.gridX.push(x - 0.5);
        ctx.fillStyle = C.text2;
        const label = step < 1 ? fmtTime(tm).replace(/0+$/, '').replace(/\.$/, '') : fmtTime(tm, { ms: false });
        ctx.fillText(label, x + 4, 3);
      }
    }
    // Selection band on the ruler
    const sel = this.doc.selection;
    if (sel && sel.endSec > sel.startSec) {
      ctx.fillStyle = C.dark ? 'rgba(245,158,11,.35)' : 'rgba(217,119,6,.28)';
      const a = this.x(sel.startSec), b = this.x(sel.endSec);
      ctx.fillRect(a, RULER_H - 6, b - a, 6);
    }
    // Loop region
    if (state.loop && sel && sel.endSec > sel.startSec) {
      ctx.fillStyle = C.accent;
      const a = this.x(sel.startSec), b = this.x(sel.endSec);
      ctx.fillRect(a, RULER_H - 3, b - a, 3);
    }
    // Markers
    this.markerHits = [];
    for (const m of this.doc.markers) {
      const x = Math.round(this.x(m.timeSec));
      if (x < -120 || x > W + 4) continue;
      ctx.fillStyle = C.accent;
      ctx.beginPath(); ctx.moveTo(x, 15); ctx.lineTo(x + 9, 15); ctx.lineTo(x + 9, 23); ctx.lineTo(x, 27); ctx.closePath(); ctx.fill();
      ctx.fillRect(x, 15, 1, RULER_H - 15);
      const label = m.label || '';
      ctx.fillStyle = C.text;
      if (label) { ctx.fillText(label.slice(0, 28), x + 12, 16); }
      this.markerHits.push({ m, x0: x - 4, x1: x + 12 + (label ? ctx.measureText(label.slice(0, 28)).width : 0) });
    }
  }

  drawClip(ctx, c, tr, x0, x1, y, C, silent) {
    const W = this.viewW;
    const selected = state.selection?.objId === c.id;
    const hdr = this.headerH;
    const top = y + 3, bot = y + this.H - 4;
    const cx0 = Math.max(x0, -4), cx1 = Math.min(x1, W + 4);
    ctx.save();
    ctx.globalAlpha = silent ? 0.45 : 1;
    // body
    roundRect(ctx, x0 + 0.5, top + 0.5, Math.max(1, x1 - x0 - 1), bot - top, 5);
    ctx.fillStyle = hexA(tr.color, C.dark ? 0.16 : 0.12);
    ctx.fill();
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeStyle = selected ? C.accent : hexA(tr.color, 0.55);
    ctx.stroke();
    ctx.save();
    roundRect(ctx, x0 + 0.5, top + 0.5, Math.max(1, x1 - x0 - 1), bot - top, 5);
    ctx.clip();
    // header strip
    ctx.fillStyle = hexA(tr.color, selected ? 0.55 : 0.32);
    ctx.fillRect(cx0, top, cx1 - cx0, hdr);
    if (x1 - x0 > 30) {
      ctx.fillStyle = C.dark ? '#fff' : '#1c1c21';
      ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
      ctx.textBaseline = 'middle';
      const extra = [c.speed !== 1 ? `${Math.round(c.speed * 100)} %` : '', c.gain ? fmtDb(c.gain) : ''].filter(Boolean).join(' · ');
      ctx.fillText(`${c.name || t('Clip')}${extra ? `  ·  ${extra}` : ''}`, Math.max(x0, 0) + 7, top + hdr / 2 + 0.5, Math.max(0, Math.min(x1, W) - Math.max(x0, 0) - 12));
    }
    // waveform
    const src = this.doc.source(c.sourceId);
    if (src) this.drawWave(ctx, c, src, x0, x1, top + hdr + 2, bot - 2, tr.color, C);
    // fades: shade and curve
    const drawFade = (a, b, rising) => {
      if (b - a < 1) return;
      ctx.beginPath();
      const steps = Math.max(8, Math.min(80, Math.round(b - a)));
      for (let i = 0; i <= steps; i++) {
        const xx = a + (b - a) * i / steps;
        const f = fadeShape(c.fadeCurve, rising ? i / steps : 1 - i / steps);
        const yy = bot - f * (bot - top - hdr);
        i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
      }
      ctx.strokeStyle = C.dark ? 'rgba(255,255,255,.75)' : 'rgba(0,0,0,.55)';
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.lineTo(rising ? a : b, top + hdr); ctx.lineTo(rising ? a : a, top + hdr);
      ctx.lineTo(a, top + hdr);
      ctx.closePath();
      ctx.fillStyle = C.dark ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.07)';
      ctx.fill();
    };
    if (c.fadeInSec > 0) drawFade(x0, this.x(c.startSec + c.fadeInSec), true);
    if (c.fadeOutSec > 0) drawFade(this.x(c.startSec + c.durationSec - c.fadeOutSec), x1, false);
    ctx.restore();
    // fade handles (shown on the selected or hovered clip)
    if ((selected || this.hover?.clip === c) && x1 - x0 > 24) {
      const r = coarse() ? 8 : 5;
      for (const [hx, kind] of [[this.x(c.startSec + c.fadeInSec), 'fadeIn'], [this.x(c.startSec + c.durationSec - c.fadeOutSec), 'fadeOut']]) {
        const on_ = this.hover?.zone === kind || this.drag?.zone === kind;
        ctx.beginPath();
        ctx.rect(hx - r, top + hdr - r + 1, r * 2, r * 2);
        ctx.fillStyle = on_ ? C.accent : C.surface;
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 1.5;
        ctx.fill(); ctx.stroke();
      }
      // trim grips
      if (coarse() && selected) {
        ctx.fillStyle = C.accent;
        for (const gx of [x0, x1]) roundRect(ctx, gx - 4, (top + bot) / 2 - 16, 8, 32, 4), ctx.fill();
      }
    }
    ctx.restore();
  }

  get headerH() { return coarse() ? 20 : 17; }

  drawWave(ctx, c, src, x0, x1, top, bot, color, C) {
    const buf = src.buffer, sr = buf.sampleRate;
    const nch = buf.numberOfChannels > 1 ? 2 : 1;
    const W = this.viewW;
    const px0 = Math.max(0, Math.floor(x0)), px1 = Math.min(W, Math.ceil(x1));
    if (px1 <= px0) return;
    const laneH = (bot - top) / nch;
    const spp = c.speed * sr / this.pps; // source samples per pixel
    const fill = C.dark ? mix(color, '#ffffff', 0.25) : mix(color, '#000000', 0.18);
    for (let ch = 0; ch < nch; ch++) {
      const mid = top + laneH * ch + laneH / 2, amp = laneH / 2 - 1;
      ctx.fillStyle = C.dark ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.08)';
      ctx.fillRect(px0, Math.round(mid), px1 - px0, 1);
      if (nch === 2 && ch === 0) { ctx.fillStyle = C.dark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.05)'; ctx.fillRect(px0, Math.round(top + laneH), px1 - px0, 1); }
      const data = buf.getChannelData(ch), pk = src.peaks[ch];
      ctx.fillStyle = fill;
      if (spp < 1.5) {
        // Sample level: draw a line through the samples
        ctx.beginPath();
        ctx.strokeStyle = fill;
        ctx.lineWidth = 1.2;
        const sA = Math.max(0, Math.floor(c.offsetSec * sr + (this.tAt(px0) - c.startSec) * c.speed * sr) - 1);
        const sB = Math.min(data.length - 1, Math.ceil(c.offsetSec * sr + (this.tAt(px1) - c.startSec) * c.speed * sr) + 1);
        const srcEnd = c.offsetSec * sr + c.durationSec * c.speed * sr;
        for (let s = Math.max(sA, Math.floor(c.offsetSec * sr)); s <= Math.min(sB, srcEnd); s++) {
          const u = (s / sr - c.offsetSec) / c.speed;
          const xx = this.x(c.startSec + u);
          const v = Math.max(-1, Math.min(1, data[s] * clipEnvelope(c, u)));
          const yy = mid - v * amp;
          s === sA || s === Math.max(sA, Math.floor(c.offsetSec * sr)) ? ctx.moveTo(xx, yy) : ctx.lineTo(xx, yy);
          if (spp < 0.12) ctx.fillRect(xx - 1.5, yy - 1.5, 3, 3);
        }
        ctx.stroke();
        continue;
      }
      const useL2 = spp >= PEAK_BLOCK2 * 2, useL1 = spp >= PEAK_BLOCK * 2;
      const blk = useL2 ? PEAK_BLOCK2 : PEAK_BLOCK;
      const mins = useL2 ? pk.min2 : pk.min, maxs = useL2 ? pk.max2 : pk.max;
      for (let px = px0; px < px1; px++) {
        const u0 = this.tAt(px) - c.startSec, u1 = u0 + 1 / this.pps;
        if (u1 <= 0 || u0 >= c.durationSec) continue;
        const s0 = (c.offsetSec + Math.max(0, u0) * c.speed) * sr, s1 = (c.offsetSec + Math.min(c.durationSec, u1) * c.speed) * sr;
        let lo = 1, hi = -1;
        if (useL1) {
          for (let b = Math.floor(s0 / blk), e = Math.min(mins.length, Math.ceil(s1 / blk)); b < e; b++) { if (mins[b] < lo) lo = mins[b]; if (maxs[b] > hi) hi = maxs[b]; }
        } else {
          for (let s = Math.floor(s0), e = Math.min(data.length, Math.ceil(s1)); s < e; s++) { const v = data[s]; if (v < lo) lo = v; if (v > hi) hi = v; }
        }
        if (hi < lo) continue;
        const g = clipEnvelope(c, Math.max(0, Math.min(c.durationSec, (u0 + u1) / 2)));
        lo = Math.max(-1, lo * g); hi = Math.min(1, hi * g);
        const ya = mid - hi * amp, yb = mid - lo * amp;
        ctx.fillRect(px, ya, 1, Math.max(1, yb - ya));
      }
    }
  }

  drawRecording(ctx, C, top) {
    const r = this.rec, ti = this.doc.trackIndex(r.trackId);
    if (ti < 0) return;
    const y = ti * this.H - top;
    const x0 = this.x(r.start), x1 = this.x(r.start + r.seconds);
    const tb = y + 3, bb = y + this.H - 4;
    roundRect(ctx, x0 + 0.5, tb + 0.5, Math.max(2, x1 - x0), bb - tb, 5);
    ctx.fillStyle = 'rgba(220,38,38,.12)'; ctx.fill();
    ctx.strokeStyle = 'rgba(220,38,38,.8)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = 'rgba(220,38,38,.45)';
    ctx.fillRect(Math.max(0, x0), tb, Math.max(0, x1 - Math.max(0, x0)), this.headerH);
    ctx.fillStyle = '#dc2626';
    const mid = (tb + this.headerH + bb) / 2, amp = (bb - tb - this.headerH) / 2 - 2;
    const n = r.peaks.length, dt = 1 / r.rate;
    for (let px = Math.max(0, Math.floor(x0)); px < Math.min(this.viewW, x1); px++) {
      const i0 = Math.floor((this.tAt(px) - r.start) / dt), i1 = Math.max(i0 + 1, Math.floor((this.tAt(px + 1) - r.start) / dt));
      let p = 0;
      for (let i = Math.max(0, i0); i < Math.min(n, i1); i++) p = Math.max(p, r.peaks[i]);
      ctx.fillRect(px, mid - p * amp, 1, Math.max(1, p * amp * 2));
    }
  }

  placePlayhead(tm, follow = false) {
    if (!this.doc) return;
    if (follow && this.player.playing && !this.drag) {
      const view = this.viewSec;
      if (tm > this.scrollX + view * 0.96 || tm < this.scrollX) { this.scrollX = Math.max(0, tm - view * 0.04); this.fitted = false; this.invalidate(); }
    }
    const x = this.x(tm);
    const visible = x >= -1 && x <= this.viewW + 1;
    this.playhead.style.display = visible ? '' : 'none';
    this.playhead.style.transform = `translateX(${Math.round(this.headW + x)}px)`;
  }

  // ─── Hit testing ───────────────────────────────────────────────────────────

  local(e) {
    const r = this.lanesCanvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top + this.body.scrollTop };
  }

  hitTest(x, y) {
    const doc = this.doc;
    const ti = Math.floor(y / this.H);
    const track = doc.tracks[ti];
    if (!track) return { zone: 'empty', track: null, ti };
    const tm = this.tAt(x);
    const edge = coarse() ? 14 : 6, hr = coarse() ? 12 : 7;
    const yIn = y - ti * this.H;
    const clips = doc.clips.filter(c => c.trackId === track.id);
    // Topmost first: the last drawn wins
    for (let i = clips.length - 1; i >= 0; i--) {
      const c = clips[i];
      const x0 = this.x(c.startSec), x1 = this.x(c.startSec + c.durationSec);
      if (x < x0 - edge || x > x1 + edge || yIn < 2 || yIn > this.H - 3) continue;
      const showHandles = state.selection?.objId === c.id || this.hover?.clip === c || coarse();
      if (showHandles && x1 - x0 > 24) {
        const fi = this.x(c.startSec + c.fadeInSec), fo = this.x(c.startSec + c.durationSec - c.fadeOutSec);
        const hy = 3 + this.headerH;
        if (Math.abs(x - fi) <= hr && Math.abs(yIn - hy) <= hr) return { zone: 'fadeIn', clip: c, track, ti };
        if (Math.abs(x - fo) <= hr && Math.abs(yIn - hy) <= hr) return { zone: 'fadeOut', clip: c, track, ti };
      }
      if (Math.abs(x - x0) <= edge && (x <= x0 + (x1 - x0) / 3)) return { zone: 'trimL', clip: c, track, ti };
      if (Math.abs(x - x1) <= edge && (x >= x1 - (x1 - x0) / 3)) return { zone: 'trimR', clip: c, track, ti };
      if (x < x0 || x > x1) continue;
      if (yIn <= 3 + this.headerH) return { zone: 'move', clip: c, track, ti };
      return { zone: 'body', clip: c, track, ti, tm };
    }
    return { zone: 'empty', track, ti, tm };
  }

  // ─── Snapping ──────────────────────────────────────────────────────────────

  snap(tm, exclude = null, e = null) {
    if (!state.opts.snap.on || e?.altKey) { this.snapLine = null; return tm; }
    const doc = this.doc;
    const cands = [0, this.player.time(), ...doc.markers.map(m => m.timeSec)];
    if (doc.selection) cands.push(doc.selection.startSec, doc.selection.endSec);
    for (const c of doc.clips) if (c !== exclude) cands.push(c.startSec, c.startSec + c.durationSec);
    const thr = 8 / this.pps;
    let best = null, bd = thr;
    for (const v of cands) { const d = Math.abs(v - tm); if (d < bd) { bd = d; best = v; } }
    this.snapLine = best;
    return best ?? tm;
  }

  // ─── Pointer ───────────────────────────────────────────────────────────────

  bindPointer() {
    const cv = this.lanesCanvas;
    cv.addEventListener('pointermove', e => {
      if (this.drag || !this.doc || this.pointers.size) return;
      const p = this.local(e);
      const h = this.hitTest(p.x, p.y);
      const prev = this.hover;
      this.hover = h.clip ? h : null;
      const cursor = state.tool === 'hand' || this.spaceDown ? 'grab'
        : state.tool === 'split' ? (h.clip ? 'col-resize' : 'default')
        : { fadeIn: 'ew-resize', fadeOut: 'ew-resize', trimL: 'w-resize', trimR: 'e-resize', move: 'grab', body: 'text', empty: 'text' }[h.zone];
      cv.style.cursor = cursor || 'default';
      if (prev?.clip !== this.hover?.clip || prev?.zone !== this.hover?.zone) this.invalidate(false);
    });
    cv.addEventListener('pointerleave', () => { if (this.hover && !this.drag) { this.hover = null; this.invalidate(false); } });
    cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!this.doc) return;
      const p = this.local(e);
      const h = this.hitTest(p.x, p.y);
      if (h.clip) { select(h.track.id, h.clip.id); emit('clipmenu', { x: e.clientX, y: e.clientY, tm: this.tAt(p.x) }); }
      else emit('lanemenu', { x: e.clientX, y: e.clientY, tm: this.tAt(p.x), trackId: h.track?.id });
    });
    cv.addEventListener('dblclick', e => {
      const p = this.local(e);
      const h = this.hitTest(p.x, p.y);
      if (h.clip && state.tool === 'select') {
        this.doc.selection = { startSec: h.clip.startSec, endSec: h.clip.startSec + h.clip.durationSec };
        emit('selrange');
        this.invalidate();
      }
    });
    cv.addEventListener('pointerdown', e => this.onDown(e));
    cv.addEventListener('pointermove', e => this.onMove(e));
    cv.addEventListener('pointerup', e => this.onUp(e));
    cv.addEventListener('pointercancel', e => this.onUp(e, true));
  }

  onDown(e) {
    if (!this.doc) return;
    this.root.focus({ preventScroll: true });
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.lanesCanvas.setPointerCapture(e.pointerId);
    if (this.pointers.size === 2) {
      // Two fingers: pan and pinch-zoom; cancel what the first finger started
      if (this.drag?.before) { this.doc.restore(this.drag.before); this.doc.live(); }
      this.drag = { zone: 'pinch', start: [...this.pointers.values()].map(p => ({ ...p })), pps: this.pps, scrollX: this.scrollX, scrollTop: this.body.scrollTop };
      return;
    }
    if (this.pointers.size > 2) return;
    if (e.button === 2) return;
    const p = this.local(e);
    const h = this.hitTest(p.x, p.y);
    const doc = this.doc;
    if (h.track) { state.trackId = h.track.id; }
    if (e.button === 1 || state.tool === 'hand' || this.spaceDown || (e.pointerType === 'touch' && h.zone === 'empty' && state.tool !== 'split')) {
      this.drag = { zone: 'pan', x: e.clientX, y: e.clientY, scrollX: this.scrollX, scrollTop: this.body.scrollTop, moved: false, tap: e.pointerType === 'touch' ? p : null };
      return;
    }
    if (state.tool === 'split') {
      if (h.clip) {
        const tm = this.snap(this.tAt(p.x), null, e);
        doc.change('Split clip', () => doc.splitClip(doc.clip(h.clip.id), tm));
        this.snapLine = null;
      }
      return;
    }
    const before = doc.snapshot();
    const tm = this.tAt(p.x);
    switch (h.zone) {
      case 'fadeIn': case 'fadeOut': case 'trimL': case 'trimR':
        select(h.track.id, h.clip.id);
        this.drag = { zone: h.zone, clipId: h.clip.id, before, x0: p.x };
        break;
      case 'move':
        select(h.track.id, h.clip.id);
        this.drag = { zone: 'move', clipId: h.clip.id, before, grabOffset: tm - h.clip.startSec, ti: h.ti, x0: p.x, y0: p.y, moved: false };
        break;
      default: {
        // Range selection; a plain click sets the playhead and selects the clip under it
        const anchor = e.shiftKey && doc.selection ? (Math.abs(tm - doc.selection.startSec) < Math.abs(tm - doc.selection.endSec) ? doc.selection.endSec : doc.selection.startSec) : (e.shiftKey ? this.player.time() : tm);
        this.drag = { zone: 'range', anchor, x0: p.x, moved: e.shiftKey, clip: h.clip, track: h.track, shift: e.shiftKey };
        if (e.shiftKey) this.setRange(anchor, tm);
      }
    }
    this.invalidate(false);
  }

  setRange(a, b) {
    const s = Math.max(0, Math.min(a, b)), e = Math.max(0, Math.max(a, b));
    this.doc.selection = e - s > 0 ? { startSec: this.doc.q(s), endSec: this.doc.q(e) } : null;
    emit('selrange');
  }

  onMove(e) {
    if (!this.drag || !this.doc) return;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = this.drag, doc = this.doc;
    if (d.zone === 'pinch') {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const [a0, b0] = d.start;
      const dist0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1, dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const r = this.lanesCanvas.getBoundingClientRect();
      const mid0 = (a0.x + b0.x) / 2 - r.left, mid = (a.x + b.x) / 2 - r.left;
      const tAnchor = d.scrollX + mid0 / d.pps;
      this.pps = Math.max(this.minPps(), Math.min(this.maxPps(), d.pps * dist / dist0));
      this.scrollX = Math.max(0, tAnchor - mid / this.pps);
      this.body.scrollTop = d.scrollTop - ((a.y + b.y) / 2 - (a0.y + b0.y) / 2);
      this.fitted = false;
      this.invalidate();
      emit('zoom');
      return;
    }
    const p = this.local(e);
    if (d.zone === 'pan') {
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
      this.scrollX = Math.max(0, d.scrollX - dx / this.pps);
      this.body.scrollTop = d.scrollTop - dy;
      this.fitted = false;
      this.invalidate();
      return;
    }
    const c = d.clipId && doc.clip(d.clipId);
    if (d.zone === 'range') {
      if (Math.abs(p.x - d.x0) > 3) d.moved = true;
      if (!d.moved) return;
      this.setRange(d.anchor, this.tAt(p.x));
      this.autoScroll(p.x);
      this.invalidate(false);
      return;
    }
    if (!c) return;
    const tm = this.tAt(p.x);
    if (d.zone === 'fadeIn') { c.fadeInSec = Math.max(0, Math.min(c.durationSec - c.fadeOutSec, tm - c.startSec)); }
    else if (d.zone === 'fadeOut') { c.fadeOutSec = Math.max(0, Math.min(c.durationSec - c.fadeInSec, c.startSec + c.durationSec - tm)); }
    else if (d.zone === 'trimL') doc.trimStart(c, this.snap(tm, c, e));
    else if (d.zone === 'trimR') doc.trimEnd(c, this.snap(tm, c, e));
    else if (d.zone === 'move') {
      if (!d.moved && Math.hypot(p.x - d.x0, p.y - d.y0) < 4) return;
      d.moved = true;
      let start = Math.max(0, tm - d.grabOffset);
      const s1 = this.snap(start, c, e);
      if (this.snapLine != null) start = s1;
      else {
        const s2 = this.snap(start + c.durationSec, c, e);
        if (this.snapLine != null) start = s2 - c.durationSec;
      }
      c.startSec = doc.q(Math.max(0, start));
      const ti = Math.max(0, Math.min(doc.tracks.length - 1, Math.floor(p.y / this.H)));
      c.trackId = doc.tracks[ti].id;
      this.autoScroll(p.x);
    }
    doc.live();
    this.invalidate(false);
  }

  autoScroll(x) {
    const edge = 30;
    if (x > this.viewW - edge) this.scrollX += (x - (this.viewW - edge)) / this.pps * 0.3;
    else if (x < edge && this.scrollX > 0) this.scrollX = Math.max(0, this.scrollX - (edge - x) / this.pps * 0.3);
    else return;
    this.fitted = false;
    this.invalidate();
  }

  onUp(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    const d = this.drag;
    if (!d || !this.doc) { if (!this.pointers.size) this.drag = null; return; }
    if (d.zone === 'pinch') { if (!this.pointers.size) this.drag = null; return; }
    this.drag = null;
    this.snapLine = null;
    const doc = this.doc;
    if (cancelled) { if (d.before) { doc.restore(d.before); doc.live(); } this.invalidate(); return; }
    const p = this.local(e);
    if (d.zone === 'pan') {
      if (!d.moved && d.tap) this.click(this.hitTest(d.tap.x, d.tap.y), this.tAt(d.tap.x), e);
      return;
    }
    if (d.zone === 'range') {
      if (!d.moved) this.click(this.hitTest(p.x, p.y), this.tAt(p.x), e);
      this.invalidate();
      return;
    }
    const labels = { fadeIn: 'Fade in', fadeOut: 'Fade out', trimL: 'Trim clip', trimR: 'Trim clip', move: 'Move clip' };
    if (d.zone === 'move' && !d.moved) { this.player.seek(this.tAt(p.x)); this.invalidate(); return; }
    doc.commitFrom(labels[d.zone], d.before);
    this.invalidate();
  }

  click(h, tm, e) {
    const doc = this.doc;
    if (!e.shiftKey) { doc.selection = null; emit('selrange'); }
    if (h.clip) select(h.track.id, h.clip.id); else select(h.track?.id || state.trackId, null);
    this.player.seek(Math.max(0, tm));
    this.renderHeads();
    this.invalidate();
  }

  // ─── Ruler: scrub and markers ──────────────────────────────────────────────

  bindRuler() {
    const cv = this.ruler;
    let drag = null;
    const xOf = e => e.clientX - cv.getBoundingClientRect().left;
    const markerAt = x => (this.markerHits || []).find(h => x >= h.x0 && x <= h.x1);
    cv.addEventListener('pointerdown', e => {
      if (!this.doc || e.button === 2) return;
      cv.setPointerCapture(e.pointerId);
      const x = xOf(e);
      const hit = markerAt(x);
      if (hit) { drag = { marker: hit.m.id, before: this.doc.snapshot(), x0: x, moved: false }; return; }
      drag = { scrub: true };
      this.player.seek(this.snap(this.tAt(x), null, e));
      this.snapLine = null;
    });
    cv.addEventListener('pointermove', e => {
      const x = xOf(e);
      if (!drag) { cv.style.cursor = markerAt(x) ? 'ew-resize' : 'default'; return; }
      if (drag.scrub) { this.player.seek(Math.max(0, this.tAt(x))); return; }
      if (Math.abs(x - drag.x0) > 3) drag.moved = true;
      if (!drag.moved) return;
      const m = this.doc.markers.find(mm => mm.id === drag.marker);
      if (m) { m.timeSec = this.doc.q(Math.max(0, this.tAt(x))); this.invalidate(false); }
    });
    cv.addEventListener('pointerup', () => {
      if (drag?.marker) {
        if (drag.moved) this.doc.commitFrom('Move marker', drag.before);
        else { const m = this.doc.markers.find(mm => mm.id === drag.marker); if (m) this.player.seek(m.timeSec); }
      }
      drag = null;
      this.snapLine = null;
      this.invalidate(false);
    });
    cv.addEventListener('dblclick', e => {
      const hit = markerAt(xOf(e));
      if (hit) emit('editmarker', hit.m.id);
    });
    cv.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (!this.doc) return;
      const x = xOf(e);
      const hit = markerAt(x);
      emit('rulermenu', { x: e.clientX, y: e.clientY, tm: this.tAt(x), marker: hit?.m.id });
    });
  }

  onWheel(e) {
    if (!this.doc) return;
    if (e.target.closest('.tl-heads') && !e.ctrlKey && !e.metaKey) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const r = this.lanesCanvas.getBoundingClientRect();
      const k = Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025));
      this.zoomTo(this.pps * k, Math.max(0, e.clientX - r.left));
      return;
    }
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (Math.abs(dx) > Math.abs(e.deltaY) || (e.shiftKey && dx)) {
      e.preventDefault();
      this.scrollX = Math.max(0, this.scrollX + dx / this.pps);
      this.fitted = false;
      this.invalidate();
    }
  }

  setTrackHeight(h) {
    this.H = Math.max(56, Math.min(240, h));
    prefs('trackHeight', this.H);
    this.renderHeads();
    this.invalidate();
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function fmtDb(db) {
  if (!isFinite(db)) return '−∞ dB';
  const v = Math.round(db * 10) / 10;
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function mix(hex, hex2, k) {
  const a = parseInt(hex.slice(1), 16), b = parseInt(hex2.slice(1), 16);
  const ch = s => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
