// viewer.js
// The piano roll: one high-DPI canvas with the piano keys (drum names on
// channel 10), a bar/beat ruler, the note grid and a velocity / controller lane.
// Tools: select (move, resize, marquee), draw, erase and hand. Notes of the
// other tracks show as faint ghosts; clicking one switches to its track.

import { state, emit, on } from './store.js';
import { t } from './i18n.js';
import * as ops from './ops.js';

const RULER_H = 26;
const SB = 10;               // scrollbar thickness

export const CC_NAMES = { 1: 'Modulation', 7: 'Volume', 10: 'Pan', 11: 'Expression', 64: 'Sustain pedal' };

export class PianoRoll {
  constructor(root, player) {
    this.root = root;
    this.player = player;
    this.doc = null;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'pr-canvas';
    this.canvas.setAttribute('aria-label', t('Piano roll'));
    root.append(this.canvas);
    this.hint = document.createElement('div');
    this.hint.className = 'pr-hint';
    root.append(this.hint);
    this.ctx = this.canvas.getContext('2d');
    this.W = 0; this.H = 0;
    this.pxPerTick = 0.2;     // 96 px per quarter at 480 ppq
    this.rowH = 14;
    this.scrollX = 0;         // ticks at the left edge
    this.scrollY = 0;         // pixels from the top of pitch 127
    this.laneH = 84;
    this.showLane = true;
    this.lit = new Set();     // pitches held on the keyboard
    this.marquee = null;
    this.pointers = new Map();
    this.op = null;
    this.hover = null;
    this.colors = {};
    this.dirty = true;
    this.followPlayhead = true;

    new ResizeObserver(() => this.resize()).observe(root);
    this.canvas.addEventListener('pointerdown', e => this.down(e));
    this.canvas.addEventListener('pointermove', e => this.move(e));
    this.canvas.addEventListener('pointerup', e => this.up(e));
    this.canvas.addEventListener('pointercancel', e => this.up(e, true));
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; this.setHint(''); });
    this.canvas.addEventListener('wheel', e => this.wheel(e), { passive: false });
    this.canvas.addEventListener('dblclick', e => this.dbl(e));
    this.canvas.addEventListener('contextmenu', e => this.context(e));
    on('tool', tool => { root.dataset.tool = tool; this.invalidate(); });
    on('playhead', sec => this.onPlayhead(sec));
    on('theme', () => { this.colors = {}; this.invalidate(); });
    root.dataset.tool = state.tool;
    const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ─── Geometry ──────────────────────────────────────────────────────────────

  get mobile() { return document.body.classList.contains('mobile'); }
  get drums() { return ops.isDrumTrack(this.doc?.activeTrack); }
  get keysW() { return this.drums ? (this.mobile ? 96 : 140) : (this.mobile ? 40 : 60); }
  get laneHeight() { return this.showLane ? (this.mobile ? 64 : this.laneH) : 0; }
  get gridTop() { return RULER_H; }
  get gridBottom() { return this.H - this.laneHeight - SB; }
  get gridW() { return this.W - this.keysW - SB; }
  x(tick) { return this.keysW + (tick - this.scrollX) * this.pxPerTick; }
  tickAt(x) { return this.scrollX + (x - this.keysW) / this.pxPerTick; }
  y(pitch) { return this.gridTop + (127 - pitch) * this.rowH - this.scrollY; }
  pitchAt(y) { return Math.max(0, Math.min(127, 127 - Math.floor((y - this.gridTop + this.scrollY) / this.rowH))); }
  get maxScrollY() { return Math.max(0, 128 * this.rowH - (this.gridBottom - this.gridTop)); }
  get contentTicks() { const d = this.doc; return d ? Math.max(d.endTick + d.ticksPerBar() * 4, d.ticksPerBar() * 16, this.tickAt(this.W) - this.scrollX) : 1; }

  local(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  region(p) {
    if (p.y < RULER_H) return p.x < this.keysW ? 'corner' : 'ruler';
    if (this.showLane && p.y >= this.H - this.laneHeight) return p.x < this.keysW ? 'laneHead' : 'lane';
    if (p.y >= this.gridBottom) return p.x < this.keysW ? 'corner' : 'hscroll';
    if (p.x >= this.W - SB) return 'vscroll';
    return p.x < this.keysW ? 'keys' : 'grid';
  }

  resize() {
    const r = this.root.getBoundingClientRect();
    const dpr = Math.min(3, devicePixelRatio || 1);
    this.W = Math.max(50, Math.floor(r.width)); this.H = Math.max(50, Math.floor(r.height));
    this.dpr = dpr;
    this.canvas.width = this.W * dpr; this.canvas.height = this.H * dpr;
    this.canvas.style.width = `${this.W}px`; this.canvas.style.height = `${this.H}px`;
    if (this.needFit && this.W > 120 && this.H > 120) { this.needFit = false; this.fit(true); }
    this.clampScroll();
    this.invalidate();
  }

  invalidate() { this.dirty = true; }

  setDoc(doc) {
    this.doc = doc;
    this.op = null;
    if (doc) {
      if (doc._view) Object.assign(this, doc._view);
      else if (this.W > 120 && this.H > 120) this.fit(true);
      else this.needFit = true;
    }
    this.invalidate();
  }

  saveView() { if (this.doc) this.doc._view = { pxPerTick: this.pxPerTick, rowH: this.rowH, scrollX: this.scrollX, scrollY: this.scrollY }; }

  clampScroll() {
    this.scrollY = Math.max(0, Math.min(this.maxScrollY, this.scrollY));
    this.scrollX = Math.max(0, Math.min(this.scrollX, Math.max(0, this.contentTicks - (this.gridW / this.pxPerTick) * 0.5)));
    this.saveView();
  }

  /** Fit the song horizontally and centre its pitch range vertically. */
  fit(initial = false) {
    const doc = this.doc;
    if (!doc || this.W <= 120 || this.H <= 120) { this.needFit = true; this.invalidate(); return; }
    const end = Math.max(doc.endTick, doc.ticksPerBar() * 4);
    const bar = doc.ticksPerBar();
    const span = Math.ceil(end / bar) * bar;
    this.pxPerTick = Math.max(0.005, Math.min(2, (this.gridW - 8) / span));
    if (initial && this.pxPerTick > 0.25) this.pxPerTick = 0.25;
    this.scrollX = 0;
    this.centerPitch();
    emit('zoom');
    this.clampScroll();
    this.invalidate();
  }

  centerPitch() {
    const tr = this.doc?.activeTrack;
    const notes = tr?.notes.length ? tr.notes : this.doc?.tracks.flatMap(x => x.notes) || [];
    let lo = 48, hi = 84;
    if (ops.isDrumTrack(tr)) { lo = 35; hi = 57; }
    if (notes.length) { lo = Math.min(...notes.map(n => n.pitch)); hi = Math.max(...notes.map(n => n.pitch)); }
    const mid = (lo + hi) / 2;
    const h = this.gridBottom - this.gridTop;
    if ((hi - lo + 4) * this.rowH > h && h > 0) this.rowH = Math.max(6, Math.min(this.rowH, Math.floor(h / (hi - lo + 4))));
    this.scrollY = (127 - mid) * this.rowH - h / 2;
    this.clampScroll();
  }

  get zoomPercent() { return Math.round((this.pxPerTick / (96 / (this.doc?.ppq || 480))) * 100); }

  zoomX(factor, anchorX = this.keysW + this.gridW / 2) {
    const tk = this.tickAt(anchorX);
    this.pxPerTick = Math.max(0.004, Math.min(3, this.pxPerTick * factor));
    this.scrollX = tk - (anchorX - this.keysW) / this.pxPerTick;
    this.clampScroll();
    emit('zoom');
    this.invalidate();
  }

  zoomY(factor, anchorY = (this.gridTop + this.gridBottom) / 2) {
    const p = (anchorY - this.gridTop + this.scrollY) / this.rowH;
    this.rowH = Math.max(6, Math.min(36, this.rowH * factor));
    this.scrollY = p * this.rowH - (anchorY - this.gridTop);
    this.clampScroll();
    this.invalidate();
  }

  zoomStep(dir) { this.zoomX(dir > 0 ? 1.4 : 1 / 1.4); }

  scrollToTick(tick) {
    const x = this.x(tick);
    if (x < this.keysW + 20 || x > this.W - SB - 40) { this.scrollX = Math.max(0, tick - (this.gridW * 0.15) / this.pxPerTick); this.clampScroll(); }
    this.invalidate();
  }

  scrollToNote(n) {
    this.scrollToTick(n.startTick);
    const y = this.y(n.pitch);
    if (y < this.gridTop + 10 || y > this.gridBottom - 20) { this.scrollY = (127 - n.pitch) * this.rowH - (this.gridBottom - this.gridTop) / 2; this.clampScroll(); }
    this.invalidate();
  }

  onPlayhead(sec) {
    if (!this.doc) return;
    if (this.player.playing && this.followPlayhead && !this.op) {
      const tk = this.doc.secToTick(sec);
      const x = this.x(tk);
      if (x > this.W - SB - 30 || x < this.keysW) { this.scrollX = Math.max(0, tk - 20 / this.pxPerTick); this.clampScroll(); }
    }
    this.invalidate();
  }

  // ─── Colours ───────────────────────────────────────────────────────────────

  col(name) {
    if (!this.colors[name]) {
      const cs = getComputedStyle(document.documentElement);
      const dark = document.documentElement.dataset.theme === 'dark';
      Object.assign(this.colors, {
        bg: dark ? '#1b1b1f' : '#fbfbfc', black: dark ? '#161619' : '#f0f0f3', outScale: dark ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.055)',
        root: dark ? 'rgba(217,70,239,.09)' : 'rgba(192,38,211,.06)',
        line: dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)', beat: dark ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.09)', bar: dark ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.2)',
        oct: dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.12)',
        chrome: cs.getPropertyValue('--surface-2').trim() || (dark ? '#26262b' : '#f3f3f5'),
        border: cs.getPropertyValue('--border').trim() || '#ddd', text: cs.getPropertyValue('--text-2').trim() || '#555', text3: cs.getPropertyValue('--text-3').trim() || '#888',
        accent: cs.getPropertyValue('--accent').trim() || '#c026d3',
        keyW: dark ? '#e9e9ee' : '#ffffff', keyB: dark ? '#0d0d10' : '#26262b', keyLine: dark ? '#55555f' : '#d4d4da',
        laneBg: dark ? '#1f1f23' : '#f6f6f8', loop: dark ? 'rgba(217,70,239,.16)' : 'rgba(192,38,211,.11)',
        scroll: dark ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.22)',
        dark,
      });
    }
    return this.colors[name];
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  draw() {
    const g = this.ctx, W = this.W, H = this.H;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const doc = this.doc;
    if (!doc) return;
    const kw = this.keysW, top = this.gridTop, bottom = this.gridBottom, right = W - SB;
    const tr = doc.activeTrack;
    const drums = this.drums;
    const scale = state.opts.scale;

    // Rows
    g.save();
    g.beginPath(); g.rect(kw, top, right - kw, bottom - top); g.clip();
    g.fillStyle = this.col('bg'); g.fillRect(kw, top, right - kw, bottom - top);
    const pTop = this.pitchAt(top), pBot = this.pitchAt(bottom - 1);
    for (let p = pBot; p <= pTop; p++) {
      const y = this.y(p);
      if (drums) { if (ops.GM_DRUMS[p] && p % 2) { g.fillStyle = this.col('black'); g.fillRect(kw, y, right - kw, this.rowH); } }
      else if (ops.isBlack(p)) { g.fillStyle = this.col('black'); g.fillRect(kw, y, right - kw, this.rowH); }
      if (!drums && scale.name !== 'off') {
        if (!ops.inScale(p, scale.root, scale.name)) { g.fillStyle = this.col('outScale'); g.fillRect(kw, y, right - kw, this.rowH); }
        else if ((((p - scale.root) % 12) + 12) % 12 === 0) { g.fillStyle = this.col('root'); g.fillRect(kw, y, right - kw, this.rowH); }
      }
      if (!drums && p % 12 === 0) { g.fillStyle = this.col('oct'); g.fillRect(kw, y + this.rowH - 1, right - kw, 1); }
      else if (!drums && (p % 12 === 5)) { g.fillStyle = this.col('line'); g.fillRect(kw, y + this.rowH - 1, right - kw, 1); }
      else if (drums) { g.fillStyle = this.col('line'); g.fillRect(kw, y + this.rowH - 1, right - kw, 1); }
    }

    // Loop region
    const loop = doc.loop;
    if (loop.enabled && loop.endTick > loop.startTick) {
      g.fillStyle = this.col('loop');
      g.fillRect(this.x(loop.startTick), top, (loop.endTick - loop.startTick) * this.pxPerTick, bottom - top);
    }

    // Vertical lines
    this.drawVLines(g, top, bottom);

    // Ghost notes of the other tracks
    const t0 = this.tickAt(kw) - 1, t1 = this.tickAt(right) + 1;
    for (const other of doc.tracks) {
      if (other === tr || other.muted) continue;
      if (ops.isDrumTrack(other) !== drums) continue;
      g.fillStyle = other.color; g.globalAlpha = 0.22;
      for (const n of other.notes) {
        if (n.startTick > t1 || n.startTick + n.durationTick < t0) continue;
        const y = this.y(n.pitch);
        if (y < top - this.rowH || y > bottom) continue;
        g.fillRect(this.x(n.startTick), y + 1, Math.max(2, n.durationTick * this.pxPerTick), this.rowH - 2);
      }
      g.globalAlpha = 1;
    }

    // Notes of the active track
    if (tr) {
      const sel = new Set(doc.selectedNoteIds);
      g.font = `${Math.min(11, this.rowH - 3)}px system-ui, sans-serif`;
      g.textBaseline = 'middle';
      for (const n of tr.notes) {
        if (n.startTick > t1 || n.startTick + n.durationTick < t0) continue;
        const y = this.y(n.pitch);
        if (y < top - this.rowH || y > bottom) continue;
        const x = this.x(n.startTick), w = Math.max(3, n.durationTick * this.pxPerTick);
        const on = sel.has(n.id);
        g.globalAlpha = on ? 1 : 0.5 + 0.5 * (n.velocity / 127);
        g.fillStyle = on ? (this.col('dark') ? '#fdf4ff' : '#4a044e') : tr.color;
        roundRect(g, x + 0.5, y + 1, w - 1, this.rowH - 2, Math.min(3, this.rowH / 4));
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = on ? this.col('accent') : 'rgba(0,0,0,.28)';
        g.lineWidth = on ? 1.5 : 1;
        g.stroke();
        if (w > 30 && this.rowH >= 11) {
          g.fillStyle = on && this.col('dark') ? '#4a044e' : 'rgba(255,255,255,.92)';
          g.fillText(drums ? '' : ops.noteName(n.pitch), x + 4, y + this.rowH / 2 + 0.5);
        }
      }
    }

    // Marquee
    if (this.marquee) {
      const m = this.marquee;
      g.fillStyle = 'rgba(192,38,211,.12)'; g.strokeStyle = this.col('accent'); g.lineWidth = 1;
      g.fillRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
      g.strokeRect(Math.min(m.x0, m.x1) + 0.5, Math.min(m.y0, m.y1) + 0.5, Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0));
    }
    g.restore();

    this.drawKeys(g);
    this.drawRuler(g);
    if (this.showLane) this.drawLane(g);
    this.drawScrollbars(g);

    // Playhead
    const ph = doc.secToTick(this.player.time());
    const px = this.x(ph);
    if (px >= kw && px <= right) {
      g.fillStyle = state.recording ? '#dc2626' : this.col('accent');
      g.fillRect(Math.round(px), top - 6, 1.5, H - top + 6 - SB);
      g.beginPath(); g.moveTo(px - 5, top - 9); g.lineTo(px + 6, top - 9); g.lineTo(px + 0.5, top - 2); g.closePath(); g.fill();
    }
  }

  drawVLines(g, top, bottom) {
    const doc = this.doc;
    const t0 = this.tickAt(this.keysW), t1 = this.tickAt(this.W);
    const grid = doc.grid || doc.ppq / 4;
    for (const b of ops.bars(doc.timeSignatures, doc.ppq, t1 + doc.ticksPerBar())) {
      if (b.tick + b.ticksPerBar < t0) continue;
      if (b.tick > t1) break;
      const sub = grid * this.pxPerTick >= 7 ? grid : b.ticksPerBeat * this.pxPerTick >= 7 ? b.ticksPerBeat : 0;
      if (sub) for (let tk = b.tick + sub; tk < b.tick + b.ticksPerBar - 1; tk += sub) {
        const onBeat = Math.abs(((tk - b.tick) / b.ticksPerBeat) - Math.round((tk - b.tick) / b.ticksPerBeat)) < 1e-6;
        g.fillStyle = this.col(onBeat ? 'beat' : 'line');
        g.fillRect(Math.round(this.x(tk)), top, 1, bottom - top);
      }
      g.fillStyle = this.col('bar');
      g.fillRect(Math.round(this.x(b.tick)), top, 1, bottom - top);
    }
  }

  drawKeys(g) {
    const kw = this.keysW, top = this.gridTop, bottom = this.gridBottom;
    const doc = this.doc;
    const tr = doc.activeTrack;
    g.save();
    g.beginPath(); g.rect(0, top, kw, bottom - top); g.clip();
    g.fillStyle = this.col('keyW'); g.fillRect(0, top, kw, bottom - top);
    // Keys that sound right now
    const lit = new Set(this.lit);
    if (this.player.playing && tr) {
      const tk = doc.secToTick(this.player.time());
      for (const n of tr.notes) if (n.startTick <= tk && n.startTick + n.durationTick > tk) lit.add(n.pitch);
    }
    const pTop = this.pitchAt(top), pBot = this.pitchAt(bottom - 1);
    g.textBaseline = 'middle';
    if (this.drums) {
      g.font = `${Math.min(11.5, this.rowH - 2)}px system-ui, sans-serif`;
      for (let p = pBot; p <= pTop; p++) {
        const y = this.y(p);
        g.fillStyle = lit.has(p) ? this.col('accent') : ops.GM_DRUMS[p] ? (p % 2 ? this.col('chrome') : this.col('keyW')) : this.col('black');
        g.fillRect(0, y, kw, this.rowH);
        g.fillStyle = this.col('keyLine'); g.fillRect(0, y + this.rowH - 1, kw, 1);
        if (this.rowH >= 9) {
          g.fillStyle = lit.has(p) ? '#fff' : ops.GM_DRUMS[p] ? this.col('text') : this.col('text3');
          g.fillText(ops.GM_DRUMS[p] || ops.noteName(p), 6, y + this.rowH / 2, kw - 10);
        }
      }
    } else {
      // White keys first (as rows), then black keys narrower on top
      for (let p = pBot; p <= pTop; p++) {
        if (ops.isBlack(p)) continue;
        const y = this.y(p);
        g.fillStyle = lit.has(p) ? this.col('accent') : this.col('keyW');
        g.fillRect(0, y - (ops.isBlack(p + 1) ? this.rowH / 2 : 0), kw, this.rowH * (1 + (ops.isBlack(p + 1) ? 0.5 : 0) + (ops.isBlack(p - 1) ? 0.5 : 0)));
        // Lines between E–F and B–C, and in the middle of black keys
        g.fillStyle = this.col('keyLine');
        const yb = y + this.rowH + (ops.isBlack(p - 1) ? this.rowH / 2 : 0);
        g.fillRect(0, Math.round(yb) - 1, kw, 1);
      }
      for (let p = pBot; p <= pTop; p++) {
        if (!ops.isBlack(p)) continue;
        const y = this.y(p);
        g.fillStyle = lit.has(p) ? this.col('accent') : this.col('keyB');
        roundRect(g, 0, y + 1, kw * 0.6, this.rowH - 2, 2); g.fill();
      }
      g.font = `${Math.min(10.5, this.rowH - 2)}px system-ui, sans-serif`;
      for (let p = pBot; p <= pTop; p++) {
        if (p % 12 !== 0 && !(lit.has(p) && !ops.isBlack(p)) && !(this.rowH >= 16 && !ops.isBlack(p))) continue;
        if (this.rowH < 8) continue;
        g.fillStyle = lit.has(p) ? '#fff' : this.col('text3');
        g.textAlign = 'right';
        g.fillText(ops.noteName(p), kw - 4, this.y(p) + this.rowH / 2);
        g.textAlign = 'left';
      }
    }
    g.restore();
    g.fillStyle = this.col('border'); g.fillRect(kw - 1, top, 1, bottom - top);
  }

  drawRuler(g) {
    const doc = this.doc, kw = this.keysW, W = this.W;
    g.fillStyle = this.col('chrome'); g.fillRect(0, 0, W, RULER_H);
    g.fillStyle = this.col('border'); g.fillRect(0, RULER_H - 1, W, 1);
    g.save();
    g.beginPath(); g.rect(kw, 0, W - kw, RULER_H); g.clip();
    const loop = doc.loop;
    if (loop.endTick > loop.startTick) {
      g.fillStyle = loop.enabled ? this.col('accent') : this.col('scroll');
      g.globalAlpha = loop.enabled ? 0.85 : 0.5;
      g.fillRect(this.x(loop.startTick), 0, (loop.endTick - loop.startTick) * this.pxPerTick, 5);
      g.globalAlpha = 1;
    }
    const t0 = this.tickAt(kw), t1 = this.tickAt(W);
    const list = ops.bars(doc.timeSignatures, doc.ppq, t1 + doc.ticksPerBar());
    const barPx = list[0] ? list[0].ticksPerBar * this.pxPerTick : 100;
    const every = barPx >= 44 ? 1 : barPx >= 22 ? 2 : barPx >= 11 ? 4 : barPx >= 5 ? 8 : 16;
    g.font = '11px system-ui, sans-serif'; g.textBaseline = 'middle';
    let prevSig = null;
    for (const b of list) {
      if (b.tick + b.ticksPerBar < t0) { prevSig = `${b.num}/${b.den}`; continue; }
      if (b.tick > t1) break;
      const x = Math.round(this.x(b.tick));
      const sig = `${b.num}/${b.den}`;
      if ((b.bar - 1) % every === 0) {
        g.fillStyle = this.col('text3'); g.fillRect(x, 8, 1, RULER_H - 8);
        g.fillStyle = this.col('text'); g.fillText(String(b.bar), x + 4, 15);
      } else { g.fillStyle = this.col('text3'); g.fillRect(x, RULER_H - 6, 1, 6); }
      if (sig !== prevSig && prevSig !== null) { g.fillStyle = this.col('accent'); g.fillText(sig, x + 4 + g.measureText(String(b.bar)).width + 6, 15); }
      prevSig = sig;
      if (b.ticksPerBeat * this.pxPerTick >= 12) for (let k = 1; k < b.num; k++) { g.fillStyle = this.col('text3'); g.fillRect(Math.round(this.x(b.tick + k * b.ticksPerBeat)), RULER_H - 4, 1, 4); }
    }
    // Tempo changes
    for (const tm of doc.tempoMap) if (tm.tick > 0) { const x = this.x(tm.tick); g.fillStyle = this.col('accent'); g.fillText(`♩=${Math.round(tm.bpm)}`, x + 3, RULER_H - 8); }
    g.restore();
  }

  laneValueY(v) { const top = this.H - this.laneHeight, h = this.laneHeight; return top + h - 4 - (v / 127) * (h - 10); }
  laneValueAt(y) { const top = this.H - this.laneHeight, h = this.laneHeight; return Math.max(0, Math.min(127, Math.round(((top + h - 4 - y) / (h - 10)) * 127))); }

  drawLane(g) {
    const doc = this.doc, kw = this.keysW, W = this.W, H = this.H, top = H - this.laneHeight;
    const tr = doc.activeTrack;
    g.fillStyle = this.col('laneBg'); g.fillRect(0, top, W, this.laneHeight);
    g.fillStyle = this.col('border'); g.fillRect(0, top, W, 1); g.fillRect(kw - 1, top, 1, this.laneHeight);
    // Header: which lane
    const label = state.lane === 'velocity' ? t('Velocity') : `${t(CC_NAMES[state.lane] || 'Controller')} (CC ${state.lane})`;
    g.fillStyle = this.col('text'); g.font = '600 11px system-ui, sans-serif'; g.textBaseline = 'top';
    wrapText(g, label, 6, top + 7, kw - 18, 13);
    g.fillStyle = this.col('text3'); g.fillText('▾', kw - 14, top + 7);
    g.save();
    g.beginPath(); g.rect(kw, top + 1, W - kw - SB, this.laneHeight - 1); g.clip();
    this.drawVLines(g, top + 1, H);
    if (!tr) { g.restore(); return; }
    const t0 = this.tickAt(kw) - 1, t1 = this.tickAt(W) + 1;
    if (state.lane === 'velocity') {
      const sel = new Set(doc.selectedNoteIds);
      for (const n of tr.notes) {
        if (n.startTick > t1 || n.startTick < t0 - doc.ppq * 8) continue;
        const x = Math.round(this.x(n.startTick)), y = this.laneValueY(n.velocity);
        g.fillStyle = sel.has(n.id) ? this.col('accent') : tr.color;
        g.globalAlpha = sel.size && !sel.has(n.id) ? 0.4 : 0.9;
        g.fillRect(x, y, 2, H - 4 - y);
        g.beginPath(); g.arc(x + 1, y, 3, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    } else {
      const cc = +state.lane;
      const pts = tr.cc.filter(c => c.controller === cc).sort((a, b) => a.tick - b.tick);
      g.strokeStyle = tr.color; g.fillStyle = tr.color; g.lineWidth = 1.5;
      g.beginPath();
      let prevY = null;
      for (const c of pts) {
        const x = this.x(c.tick), y = this.laneValueY(c.value);
        if (prevY === null) g.moveTo(x, y); else { g.lineTo(x, prevY); g.lineTo(x, y); }
        prevY = y;
      }
      if (prevY !== null) g.lineTo(W, prevY);
      g.stroke();
      g.globalAlpha = 0.18; g.lineTo(W, H); if (pts[0]) g.lineTo(this.x(pts[0].tick), H); g.closePath(); g.fill(); g.globalAlpha = 1;
      for (const c of pts) { if (c.tick < t0 || c.tick > t1) continue; g.beginPath(); g.arc(this.x(c.tick), this.laneValueY(c.value), 2.5, 0, Math.PI * 2); g.fill(); }
      if (!pts.length) { g.fillStyle = this.col('text3'); g.font = '11.5px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(t('Draw here to add controller values.'), kw + 12, top + this.laneHeight / 2); }
    }
    g.restore();
  }

  drawScrollbars(g) {
    const kw = this.keysW, W = this.W, bottom = this.gridBottom;
    g.fillStyle = this.col('chrome');
    g.fillRect(kw, bottom, W - kw, SB); g.fillRect(W - SB, RULER_H, SB, bottom - RULER_H);
    const hb = this.hThumb(), vb = this.vThumb();
    g.fillStyle = this.col('scroll');
    roundRect(g, hb.x, bottom + 2, hb.w, SB - 4, 3); g.fill();
    roundRect(g, W - SB + 2, vb.y, SB - 4, vb.h, 3); g.fill();
  }

  hThumb() {
    const track = this.W - this.keysW - SB, total = Math.max(this.contentTicks, this.scrollX + this.gridW / this.pxPerTick);
    const vis = this.gridW / this.pxPerTick;
    const w = Math.max(24, track * Math.min(1, vis / total));
    return { x: this.keysW + (track - w) * (this.scrollX / Math.max(1, total - vis)), w, track, total, vis };
  }

  vThumb() {
    const track = this.gridBottom - RULER_H, total = 128 * this.rowH, vis = this.gridBottom - this.gridTop;
    const h = Math.max(24, track * Math.min(1, vis / total));
    return { y: RULER_H + (track - h) * (this.scrollY / Math.max(1, this.maxScrollY)), h, track };
  }

  // ─── Hit testing ───────────────────────────────────────────────────────────

  noteAt(p, tr = this.doc?.activeTrack) {
    if (!tr) return null;
    const pitch = this.pitchAt(p.y), tk = this.tickAt(p.x);
    let best = null;
    for (const n of tr.notes) {
      if (n.pitch !== pitch) continue;
      const x0 = this.x(n.startTick), x1 = x0 + Math.max(3, n.durationTick * this.pxPerTick);
      if (p.x >= x0 - 1 && p.x <= x1 + 1) { if (!best || n.startTick > best.startTick) best = n; }
    }
    void tk;
    return best;
  }

  ghostAt(p) {
    const doc = this.doc;
    for (const tr of doc.tracks) {
      if (tr === doc.activeTrack || tr.muted || ops.isDrumTrack(tr) !== this.drums) continue;
      const n = this.noteAt(p, tr);
      if (n) return { tr, n };
    }
    return null;
  }

  isEdge(n, p) {
    const x1 = this.x(n.startTick + n.durationTick);
    const w = n.durationTick * this.pxPerTick;
    return p.x >= x1 - Math.min(this.mobile ? 14 : 7, Math.max(3, w / 3));
  }

  setHint(text) { if (this.hint.textContent !== text) { this.hint.textContent = text; this.hint.classList.toggle('show', !!text); } }

  // ─── Pointer handling ──────────────────────────────────────────────────────

  down(e) {
    if (!this.doc) return;
    this.canvas.focus?.();
    this.pointers.set(e.pointerId, this.local(e));
    // Two fingers: pinch to zoom and pan; cancel what the first finger started
    if (this.pointers.size === 2) {
      if (this.op?.before) { this.doc.restore(this.op.before); this.doc.live(); }
      this.marquee = null;
      const [a, b] = [...this.pointers.values()];
      this.op = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), dy0: Math.abs(a.y - b.y), dx0: Math.abs(a.x - b.x), c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, px0: this.pxPerTick, rh0: this.rowH, sx0: this.scrollX, sy0: this.scrollY };
      this.player.allNotesOff(); this.lit.clear();
      return;
    }
    if (this.pointers.size > 2) return;
    if (e.button === 2) return;
    const p = this.local(e);
    const reg = this.region(p);
    const doc = this.doc;
    this.canvas.setPointerCapture(e.pointerId);
    const pan = e.button === 1 || state.tool === 'hand' || window.__midiSpaceDown;
    if (pan && (reg === 'grid' || reg === 'lane' || reg === 'keys')) { this.op = { kind: 'pan', p0: p, sx: this.scrollX, sy: this.scrollY }; return; }

    if (reg === 'hscroll') { const hb = this.hThumb(); this.op = { kind: 'hbar', p0: p, sx: this.scrollX, hb }; if (p.x < hb.x || p.x > hb.x + hb.w) { this.scrollX = Math.max(0, this.scrollX + Math.sign(p.x - hb.x) * hb.vis * 0.8); this.clampScroll(); this.invalidate(); } return; }
    if (reg === 'vscroll') { const vb = this.vThumb(); this.op = { kind: 'vbar', p0: p, sy: this.scrollY, vb }; return; }
    if (reg === 'laneHead') { const r = this.canvas.getBoundingClientRect(); emit('lanemenu', { x: r.left + 4, y: r.top + this.H - this.laneHeight }); return; }

    if (reg === 'keys') {
      const pitch = this.pitchAt(p.y);
      this.op = { kind: 'keys', pitch };
      this.keyOn(pitch);
      return;
    }

    if (reg === 'ruler') {
      const tk = Math.max(0, this.tickAt(p.x));
      if (e.shiftKey) {
        const s = doc.snap(tk) || 0;
        this.op = { kind: 'loop', start: s, before: doc.snapshot() };
        doc.loop = { enabled: true, startTick: s, endTick: s };
        doc.live();
      } else {
        this.op = { kind: 'seek' };
        this.seekTo(e.altKey ? tk : doc.snap(tk));
      }
      return;
    }

    const tr = doc.activeTrack;
    if (!tr) return;

    if (reg === 'lane') { this.laneDown(p, e); return; }

    // Grid
    if (state.tool === 'erase') {
      this.op = { kind: 'erase', before: doc.snapshot() };
      this.eraseAt(p);
      return;
    }
    let hit = this.noteAt(p);
    if (!hit && state.tool !== 'draw') {
      const gh = this.ghostAt(p);
      if (gh) { emit('activetrack', gh.tr.id); hit = gh.n; }
    }
    if (hit) {
      const selected = doc.selectedNoteIds.includes(hit.id);
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        if (selected) { doc.select(doc.selectedNoteIds.filter(id => id !== hit.id)); return; }
        doc.select([hit.id], { add: true });
      } else if (!selected) doc.select([hit.id]);
      const ids = doc.selectedNoteIds;
      const before = doc.snapshot();
      const orig = new Map(doc.selectedNotes.map(n => [n.id, { ...n }]));
      const kind = this.isEdge(hit, p) ? 'resize' : 'move';
      this.op = { kind, p0: p, before, orig, anchor: { ...hit }, ids, lastPitch: hit.pitch, moved: false, copy: e.altKey && kind === 'move' };
      if (kind === 'move') this.player.preview(tr, hit.pitch, hit.velocity, 0.25);
      return;
    }
    // Empty grid
    if (state.tool === 'draw') { this.drawNote(p); return; }
    if (e.pointerType === 'touch') { this.op = { kind: 'pan', p0: p, sx: this.scrollX, sy: this.scrollY, tapSelectNone: true }; return; }
    this.op = { kind: 'marquee', add: e.shiftKey || e.metaKey || e.ctrlKey, base: e.shiftKey || e.metaKey || e.ctrlKey ? [...doc.selectedNoteIds] : [] };
    this.marquee = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    if (!this.op.add) doc.select([]);
  }

  /** Create a note at p and keep dragging its length. */
  drawNote(p) {
    const doc = this.doc, tr = doc.activeTrack;
    const grid = doc.grid;
    const start = Math.max(0, doc.snapDown(this.tickAt(p.x)));
    const pitch = this.pitchAt(p.y);
    const len = state.opts.newNote.length || (ops.isDrumTrack(tr) ? (grid || doc.ppq / 4) : grid ? Math.max(grid, doc.ppq / 4) : doc.ppq / 2);
    const before = doc.snapshot();
    const n = doc.addNote(tr.id, { pitch, startTick: start, durationTick: len, velocity: state.opts.newNote.velocity });
    doc.sortNotes();
    doc.selectedNoteIds = [n.id];
    doc.live();
    this.player.preview(tr, pitch, n.velocity, 0.3);
    this.op = { kind: 'resize', p0: p, before, orig: new Map([[n.id, { ...n }]]), anchor: { ...n }, ids: [n.id], drawn: true, label: 'Draw note' };
    return before;
  }

  eraseAt(p) {
    const doc = this.doc;
    const n = this.noteAt(p);
    if (n) { doc.removeNotes([n.id]); doc.live(); }
  }

  laneDown(p, e) {
    const doc = this.doc, tr = doc.activeTrack;
    const before = doc.snapshot();
    if (state.lane === 'velocity') {
      // Dragging a stem of a selected note changes all selected notes together
      const near = this.stemAt(p);
      if (near && doc.selectedNoteIds.includes(near.id) && doc.selectedNoteIds.length > 1) {
        this.op = { kind: 'velGroup', before, orig: new Map(doc.selectedNotes.map(n => [n.id, n.velocity])), anchor: near.velocity, y0: p.y };
      } else {
        this.op = { kind: 'velPaint', before, last: p };
        this.paintVel(p, p);
      }
      return;
    }
    this.op = { kind: 'ccPaint', before, last: p, erase: state.tool === 'erase' || e.altKey };
    this.paintCC(p, p);
    void tr;
  }

  stemAt(p) {
    const tr = this.doc.activeTrack;
    let best = null, bd = 6;
    for (const n of tr.notes) { const d = Math.abs(this.x(n.startTick) - p.x); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  paintVel(a, b) {
    const tr = this.doc.activeTrack;
    const x0 = Math.min(a.x, b.x) - 3, x1 = Math.max(a.x, b.x) + 3;
    const sel = new Set(this.doc.selectedNoteIds);
    for (const n of tr.notes) {
      const x = this.x(n.startTick);
      if (x < x0 || x > x1) continue;
      if (sel.size && !sel.has(n.id) && this.doc.selectedNoteIds.length > 1) continue;
      const k = x1 - x0 > 6 ? (x - a.x) / ((b.x - a.x) || 1) : 1;
      const y = a.x === b.x ? b.y : a.y + (b.y - a.y) * Math.max(0, Math.min(1, k));
      n.velocity = Math.max(1, this.laneValueAt(y));
    }
    this.doc.live();
  }

  paintCC(a, b, erase = this.op?.erase) {
    const doc = this.doc, tr = doc.activeTrack, cc = +state.lane;
    const step = doc.grid || doc.ppq / 8;
    const ta = doc.snapDown(this.tickAt(Math.min(a.x, b.x)), step), tb = doc.snapDown(this.tickAt(Math.max(a.x, b.x)), step);
    tr.cc = tr.cc.filter(c => c.controller !== cc || c.tick < ta || c.tick > tb);
    if (!erase) {
      for (let tk = Math.max(0, ta); tk <= tb; tk += step) {
        const x = this.x(tk);
        const k = b.x === a.x ? 1 : (x - a.x) / (b.x - a.x);
        const y = a.y + (b.y - a.y) * Math.max(0, Math.min(1, k));
        tr.cc.push({ tick: Math.round(tk), controller: cc, value: this.laneValueAt(y) });
      }
    }
    tr.cc.sort((x, y) => x.tick - y.tick);
    doc.live();
  }

  keyOn(pitch) {
    const tr = this.doc.activeTrack;
    if (!tr) return;
    this.lit.add(pitch);
    this.player.noteOn(`roll${pitch}`, tr, pitch, 100);
    emit('pianokey', { pitch, on: true });
    this.invalidate();
  }

  keyOff(pitch) {
    this.lit.delete(pitch);
    this.player.noteOff(`roll${pitch}`);
    emit('pianokey', { pitch, on: false });
    this.invalidate();
  }

  seekTo(tick) {
    this.player.seek(this.doc.tickToSec(Math.max(0, tick)));
    this.invalidate();
  }

  move(e) {
    if (!this.doc) return;
    const p = this.local(e);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    const op = this.op;
    const doc = this.doc;
    if (!op) { this.hoverAt(p); return; }
    if (op.kind === 'pinch') {
      if (this.pointers.size < 2) return;
      const [a, b] = [...this.pointers.values()];
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const fx = op.dx0 > 30 ? Math.abs(a.x - b.x) / op.dx0 : 1;
      const fy = op.dy0 > 30 ? Math.abs(a.y - b.y) / op.dy0 : 1;
      const tk = op.sx0 + (op.c0.x - this.keysW) / op.px0;
      this.pxPerTick = Math.max(0.004, Math.min(3, op.px0 * fx));
      this.scrollX = tk - (c.x - this.keysW) / this.pxPerTick;
      const pr = (op.c0.y - this.gridTop + op.sy0) / op.rh0;
      this.rowH = Math.max(6, Math.min(36, op.rh0 * fy));
      this.scrollY = pr * this.rowH - (c.y - this.gridTop);
      this.clampScroll(); emit('zoom'); this.invalidate();
      return;
    }
    if (op.kind === 'pan') {
      if (Math.hypot(p.x - op.p0.x, p.y - op.p0.y) > 4) op.tapSelectNone = false;
      this.scrollX = op.sx - (p.x - op.p0.x) / this.pxPerTick;
      this.scrollY = op.sy - (p.y - op.p0.y);
      this.clampScroll(); this.invalidate();
      return;
    }
    if (op.kind === 'hbar') { const hb = op.hb; this.scrollX = op.sx + ((p.x - op.p0.x) / Math.max(1, hb.track - hb.w)) * Math.max(1, hb.total - hb.vis); this.clampScroll(); this.invalidate(); return; }
    if (op.kind === 'vbar') { const vb = op.vb; this.scrollY = op.sy + ((p.y - op.p0.y) / Math.max(1, vb.track - vb.h)) * this.maxScrollY; this.clampScroll(); this.invalidate(); return; }
    if (op.kind === 'keys') {
      const pitch = this.pitchAt(p.y);
      if (pitch !== op.pitch) { this.keyOff(op.pitch); op.pitch = pitch; this.keyOn(pitch); }
      return;
    }
    if (op.kind === 'seek') { const tk = Math.max(0, this.tickAt(p.x)); this.seekTo(e.altKey ? tk : doc.snap(tk)); return; }
    if (op.kind === 'loop') {
      const tk = Math.max(0, doc.snap(this.tickAt(p.x)));
      doc.loop = { enabled: true, startTick: Math.min(op.start, tk), endTick: Math.max(op.start, tk) };
      doc.live();
      return;
    }
    if (op.kind === 'erase') { this.eraseAt(p); return; }
    if (op.kind === 'velPaint') { this.paintVel(op.last, p); op.last = p; return; }
    if (op.kind === 'velGroup') {
      const d = this.laneValueAt(p.y) - this.laneValueAt(op.y0);
      for (const n of doc.selectedNotes) n.velocity = Math.max(1, Math.min(127, op.orig.get(n.id) + d));
      doc.live();
      return;
    }
    if (op.kind === 'ccPaint') { this.paintCC(op.last, p); op.last = p; return; }
    if (op.kind === 'marquee') {
      this.marquee.x1 = p.x; this.marquee.y1 = p.y;
      const m = this.marquee;
      const ta = this.tickAt(Math.min(m.x0, m.x1)), tb = this.tickAt(Math.max(m.x0, m.x1));
      const pa = this.pitchAt(Math.max(m.y0, m.y1)), pb = this.pitchAt(Math.min(m.y0, m.y1));
      const ids = doc.activeTrack.notes.filter(n => n.startTick < tb && n.startTick + n.durationTick > ta && n.pitch >= pa && n.pitch <= pb).map(n => n.id);
      doc.selectedNoteIds = [...new Set([...op.base, ...ids])];
      doc.live();
      this.autoScroll(p);
      return;
    }
    if (op.kind === 'move' || op.kind === 'resize') {
      const grid = e.altKey && !op.copy ? 0 : doc.grid;
      if (Math.hypot(p.x - op.p0.x, p.y - op.p0.y) < 3 && !op.moved) return;
      op.moved = true;
      const a = op.anchor;
      if (op.kind === 'move') {
        // Snap the grabbed note's start to the grid; move the rest by the same amount
        const rawStart = a.startTick + (p.x - op.p0.x) / this.pxPerTick;
        const newStart = grid ? Math.round(rawStart / grid) * grid : Math.round(rawStart);
        let dt = newStart - a.startTick;
        const minStart = Math.min(...[...op.orig.values()].map(n => n.startTick));
        dt = Math.max(dt, -minStart);
        let dp = this.pitchAt(p.y) - this.pitchAt(op.p0.y);
        const ps = [...op.orig.values()].map(n => n.pitch);
        dp = Math.max(-Math.min(...ps), Math.min(127 - Math.max(...ps), dp));
        if (op.copy && !op.copied) {
          // Alt-drag: leave copies behind and move the originals
          op.copied = true;
          const tr = doc.activeTrack;
          for (const n of op.orig.values()) tr.notes.push({ ...n, id: `${n.id}c${Date.now().toString(36)}` });
        }
        for (const n of doc.selectedNotes) { const o = op.orig.get(n.id); if (!o) continue; n.startTick = o.startTick + dt; n.pitch = o.pitch + dp; }
        if (a.pitch + dp !== op.lastPitch) { op.lastPitch = a.pitch + dp; this.player.preview(doc.activeTrack, op.lastPitch, a.velocity, 0.2); }
        this.setHint(`${doc.bbt(a.startTick + dt)} · ${ops.noteName(a.pitch + dp)}`);
      } else {
        // A freshly drawn note ends where the pointer is; an existing one grows by the drag distance
        const rawEnd = op.drawn ? this.tickAt(p.x) : a.startTick + a.durationTick + (p.x - op.p0.x) / this.pxPerTick;
        const end = grid ? Math.round(rawEnd / grid) * grid : Math.round(rawEnd);
        const minLen = grid || Math.max(1, doc.ppq / 32);
        const dl = Math.max(end - a.startTick, minLen) - a.durationTick;
        for (const n of doc.selectedNotes) { const o = op.orig.get(n.id); if (!o) continue; n.durationTick = Math.max(minLen, o.durationTick + dl); }
        this.setHint(`${t('Length')}: ${lenLabel(a.durationTick + dl, doc.ppq)}`);
      }
      doc.live();
      this.autoScroll(p);
    }
  }

  autoScroll(p) {
    if (p.x > this.W - SB - 10) { this.scrollX += 12 / this.pxPerTick; this.clampScroll(); }
    if (p.x < this.keysW + 4 && this.scrollX > 0) { this.scrollX -= 12 / this.pxPerTick; this.clampScroll(); }
  }

  hoverAt(p) {
    const reg = this.region(p);
    let cursor = '';
    if (reg === 'grid' && state.tool !== 'hand' && state.tool !== 'erase') {
      const n = this.noteAt(p);
      if (n) cursor = this.isEdge(n, p) ? 'ew-resize' : 'move';
      else if (state.tool === 'draw') cursor = 'copy';
      if (n) this.setHint(`${this.drums ? (ops.GM_DRUMS[n.pitch] || ops.noteName(n.pitch)) : ops.noteName(n.pitch)} · ${this.doc.bbt(n.startTick)} · ${t('Velocity')} ${n.velocity}`);
      else this.setHint('');
    } else if (reg === 'ruler') { cursor = 'text'; this.setHint(''); }
    else if (reg === 'laneHead') cursor = 'pointer';
    else this.setHint('');
    this.canvas.style.cursor = cursor;
  }

  up(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    const op = this.op;
    if (!op) return;
    if (op.kind === 'pinch') { if (this.pointers.size === 0) this.op = null; return; }
    this.op = null;
    this.setHint('');
    const doc = this.doc;
    if (!doc) return;
    if (cancelled && op.before) { doc.restore(op.before); doc.live(); return; }
    if (op.kind === 'keys') { this.keyOff(op.pitch); return; }
    if (op.kind === 'pan' && op.tapSelectNone) { if (state.tool === 'select' && doc.selectedNoteIds.length) doc.select([]); return; }
    if (op.kind === 'marquee') { this.marquee = null; doc.touch('select'); this.invalidate(); return; }
    if (op.kind === 'loop') {
      if (doc.loop.endTick - doc.loop.startTick < (doc.grid || 1)) { const bar = doc.ticksPerBar(op.start); const s = Math.floor(op.start / bar) * bar; doc.loop = { enabled: true, startTick: s, endTick: s + bar }; }
      doc.commitFrom('Set loop', op.before);
      return;
    }
    if (op.kind === 'erase') { doc.commitFrom('Erase notes', op.before); return; }
    if (op.kind === 'velPaint' || op.kind === 'velGroup') { doc.commitFrom('Change velocity', op.before); return; }
    if (op.kind === 'ccPaint') { doc.commitFrom(op.erase ? 'Erase controller' : 'Draw controller', op.before); return; }
    if (op.kind === 'move' || op.kind === 'resize') {
      doc.sortNotes();
      if (op.drawn) {
        doc.commitFrom('Draw note', op.before);
        return;
      }
      if (!op.moved) { doc.touch('select'); return; }
      doc.commitFrom(op.copy ? 'Copy notes' : op.kind === 'move' ? 'Move notes' : 'Resize notes', op.before);
    }
  }

  dbl(e) {
    if (!this.doc || state.tool !== 'select') return;
    const p = this.local(e);
    const reg = this.region(p);
    if (reg === 'grid') {
      const n = this.noteAt(p);
      if (n) { const doc = this.doc; doc.change('Delete note', () => doc.removeNotes([n.id])); return; }
      const before = this.drawNote(p);
      this.op = null;
      this.doc.commitFrom('Draw note', before);
    }
    if (reg === 'ruler') emit('toggleloop');
  }

  context(e) {
    e.preventDefault();
    if (!this.doc) return;
    const p = this.local(e);
    const reg = this.region(p);
    const tick = Math.max(0, this.tickAt(p.x));
    if (reg === 'grid') {
      const n = this.noteAt(p);
      if (n && !this.doc.selectedNoteIds.includes(n.id)) this.doc.select([n.id]);
      emit('gridmenu', { x: e.clientX, y: e.clientY, tick, pitch: this.pitchAt(p.y), note: n });
    } else if (reg === 'ruler') emit('rulermenu', { x: e.clientX, y: e.clientY, tick });
    else if (reg === 'lane' || reg === 'laneHead') emit('lanemenu', { x: e.clientX, y: e.clientY });
  }

  wheel(e) {
    if (!this.doc) return;
    e.preventDefault();
    const p = this.local(e);
    const k = e.deltaMode === 1 ? 16 : 1;
    if (e.ctrlKey || e.metaKey) { this.zoomX(Math.exp(-e.deltaY * k * 0.0025), Math.max(this.keysW, p.x)); return; }
    if (e.altKey) { this.zoomY(Math.exp(-e.deltaY * k * 0.0025), p.y); return; }
    const dx = e.shiftKey ? e.deltaY : e.deltaX, dy = e.shiftKey ? 0 : e.deltaY;
    this.scrollX += (dx * k) / this.pxPerTick;
    this.scrollY += dy * k;
    this.clampScroll();
    this.invalidate();
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
  else g.rect(x, y, w, h);
}

function wrapText(g, text, x, y, maxW, lead) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (g.measureText(test).width > maxW && line) { g.fillText(line, x, y); y += lead; line = w; } else line = test;
  }
  if (line) g.fillText(line, x, y, maxW);
}

/** A note length as a musical value when it is one (1/4, 1/8., 1/16T), else ticks. */
export function lenLabel(ticks, ppq) {
  for (const d of [1, 2, 4, 8, 16, 32, 64]) {
    const v = (ppq * 4) / d;
    if (Math.abs(ticks - v) < 0.5) return `1/${d}`;
    if (Math.abs(ticks - v * 1.5) < 0.5) return `1/${d}.`;
    if (Math.abs(ticks - (v * 2) / 3) < 0.5) return `1/${d}T`;
  }
  if (ticks % ((ppq * 4)) === 0) return `${ticks / (ppq * 4)} × 1/1`;
  return t('{n} ticks', { n: Math.round(ticks) });
}
