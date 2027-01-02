// timeline.js
// The strip under the list: waveform, subtitles as blocks to drag, and the playhead. One canvas, redrawn when needed.

import { el } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { plain, stamp } from './markup.js';
import { state, prefs } from './store.js';

const RULER = 22, BAR = 12, EDGE = 7;
const STEPS = [100, 200, 500, 1000, 2000, 5000, 10000, 30000, 60000, 300000, 600000, 1800000];

export class Timeline {
  constructor(root, player, actions) {
    Object.assign(this, { root, player, actions, doc: null, zoom: 0.09, left: 0, bad: new Map(), hover: null, drags: 0 });   // zoom: px per ms
    const b = (ic, tip, run) => el('button.icon-btn.sm', { type: 'button', 'data-tip': tip, 'aria-label': t(tip), html: icon(ic, 16), onclick: run });
    this.canvas = el('canvas', { role: 'img', 'aria-label': t('Timeline') });
    this.snapBtn = b('magnet', 'Snap to neighbours', () => { prefs('snap', !this.snap); this.mark(); });
    root.replaceChildren(el('div.tl-side', b('zoomIn', 'Zoom in', () => this.zoomBy(1.5)), b('zoomOut', 'Zoom out', () => this.zoomBy(1 / 1.5)), b('zoomFit', 'Show everything', () => this.fitAll()), this.snapBtn), el('div.tl-box', this.canvas));
    this.ctx = this.canvas.getContext('2d');
    new ResizeObserver(() => this.draw()).observe(this.canvas.parentElement);
    this.canvas.addEventListener('pointerdown', e => this.down(e));
    this.canvas.addEventListener('pointermove', e => { if (!this.drag) this.look(e); });
    this.canvas.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
    this.canvas.addEventListener('dblclick', e => { const p = this.at(e); if (p.y > RULER && p.y < this.h - BAR && !this.hit(p)) this.actions.addAt(p.ms); else if (this.hit(p)) this.actions.editText(); });
    this.canvas.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-e.deltaY / 300), this.at(e).x); else this.scrollTo(this.left + (e.deltaX || e.deltaY) / this.zoom); }, { passive: false });
    this.canvas.addEventListener('contextmenu', e => { const p = this.at(e), h = this.hit(p); e.preventDefault(); if (h && !this.doc.sel.has(h.c.id)) this.doc.select(h.c.id); this.actions.cueMenu(e.clientX, e.clientY); });
    this.onChange = () => this.draw();
    this.mark();
  }
  get snap() { return prefs('snap') !== false; }
  mark() { this.snapBtn.classList.toggle('on', this.snap); this.snapBtn.setAttribute('aria-pressed', String(this.snap)); }
  get w() { return this.canvas.clientWidth; }
  get h() { return this.canvas.clientHeight; }
  get span() { return this.w / this.zoom; }

  setDoc(doc) {
    for (const ev of ['change', 'select']) { this.doc?.removeEventListener(ev, this.onChange); doc?.addEventListener(ev, this.onChange); }
    this.doc = doc; this.left = 0;
    if (doc) requestAnimationFrame(() => { if (this.w) { this.zoom = this.w / Math.min(doc.length, 30000); this.draw(); } });
  }
  limit() { const min = this.w / (this.doc.length * 1.02 || 1); this.zoom = Math.min(1, Math.max(min, this.zoom)); this.left = Math.max(0, Math.min(this.left, this.doc.length * 1.02 - this.span)); }
  zoomBy(k, x = null) {
    if (!this.doc) return;
    x ??= Math.min(this.w, Math.max(0, (this.player.time - this.left) * this.zoom));
    const ms = this.left + x / this.zoom;
    this.zoom *= k; this.limit(); this.left = ms - x / this.zoom; this.draw();
  }
  fitAll() { if (this.doc) { this.zoom = 0; this.left = 0; this.draw(); } }
  scrollTo(ms) { this.left = ms; this.draw(); }
  /** Keep the playhead (or a subtitle) in view. */
  follow(ms, still = false) {
    if (!this.doc || this.drag || !this.w) return;
    if (ms < this.left || ms > this.left + this.span * (still ? 0.98 : 0.92)) this.left = ms - this.span * (still ? 0.3 : 0.08);
    this.draw();
  }

  at(e) { const r = this.canvas.getBoundingClientRect(), x = e.clientX - r.left; return { x, y: e.clientY - r.top, ms: Math.max(0, this.left + x / this.zoom), touch: e.pointerType === 'touch' }; }
  lanes() { return { top: this.h - BAR - Math.min(54, (this.h - RULER - BAR) * 0.55), bottom: this.h - BAR - 4 }; }
  hit(p) {
    const { top, bottom } = this.lanes();
    if (!this.doc || p.y < top || p.y > bottom) return null;
    const edge = (p.touch ? 14 : EDGE) / this.zoom;
    let best = null;
    for (const c of this.doc.cues) {
      if (c.start > p.ms + edge) { if (c.start > p.ms + edge * 4) break; continue; }
      if (c.end < p.ms - edge) continue;
      const wide = (c.end - c.start) * this.zoom > EDGE * 3, a = Math.abs(p.ms - c.start), z = Math.abs(p.ms - c.end), inside = p.ms >= c.start && p.ms <= c.end;
      const part = z < edge && (wide || z <= a) ? 'end' : a < edge && wide ? 'start' : inside ? 'body' : null;
      if (part && (!best || inside || c.id === this.doc.cur)) { best = { c, part }; if (c.id === this.doc.cur) break; }
    }
    return best;
  }
  look(e) {
    const p = this.at(e), h = this.hit(p);
    this.canvas.style.cursor = h ? (h.part === 'body' ? 'grab' : 'ew-resize') : p.y < RULER ? 'col-resize' : 'default';
    if (h?.c.id !== this.hover) { this.hover = h?.c.id || null; this.draw(); }
  }

  down(e) {
    if (!this.doc || e.button) return;
    const p = this.at(e), h = this.hit(p), d = this.doc, follow = (move, up) => {
      this.canvas.setPointerCapture(e.pointerId); this.drag = true;
      const mv = ev => move(this.at(ev), ev), end = ev => { for (const [k, f] of [['pointermove', mv], ['pointerup', end], ['pointercancel', end]]) this.canvas.removeEventListener(k, f); this.drag = false; up?.(ev); this.draw(); };
      for (const [k, f] of [['pointermove', mv], ['pointerup', end], ['pointercancel', end]]) this.canvas.addEventListener(k, f);
    };
    if (p.y > this.h - BAR) { const go = q => this.scrollTo(q.x / this.w * d.length * 1.02 - this.span / 2); go(p); follow(go); return; }
    if (!h) {
      if (p.touch && p.y > RULER) { const from = this.left, x = p.x; let moved = false; follow(q => { if (Math.abs(q.x - x) > 4) moved = true; if (moved) this.scrollTo(from - (q.x - x) / this.zoom); }, () => { if (!moved) this.player.seek(p.ms); }); return; }
      this.player.seek(p.ms); follow(q => { this.player.seek(q.ms); this.nudgeView(q); }); return;
    }
    const keep = d.sel.has(h.c.id) && !e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (!keep) d.select(h.c.id, { add: e.ctrlKey || e.metaKey, range: e.shiftKey });
    const before = d.cues, ids = h.part === 'body' && d.sel.size > 1 ? new Set(d.sel) : new Set([h.c.id]), key = `drag${++this.drags}`, group = before.filter(c => ids.has(c.id)), first = Math.min(...group.map(c => c.start));
    let moved = false;
    follow((q, ev) => {
      if (!moved && Math.abs(q.x - p.x) < 3) return;
      moved = true;
      this.canvas.style.cursor = h.part === 'body' ? 'grabbing' : 'ew-resize';
      this.nudgeView(q);
      const free = ev.altKey || !this.snap;
      let by = this.at(ev).ms - p.ms;
      if (h.part === 'body') { by = Math.max(-first, by); if (!free) by += this.pull([h.c.start + by, h.c.end + by], ids); }
      else if (!free) by += this.pull([h.c[h.part] + by], ids);
      by = Math.round(by);
      d.change(h.part === 'body' ? 'Move subtitle' : 'Change length', x => {
        x.cues = before;
        if (h.part === 'body') x.retime(ms => ms + by, ids);
        else { const c = h.c; x.set(c.id, h.part === 'start' ? { start: Math.max(0, Math.min(c.end - 100, c.start + by)) } : { end: Math.max(c.start + 100, c.end + by) }); x.sort(); }
      }, { merge: key });
    }, () => { if (moved) return; if (keep && d.sel.size > 1) { d.sel = new Set(); d.select(h.c.id); } this.player.seek(p.ms); });
  }
  nudgeView(q) { if (q.x < 24 && this.left > 0) this.left = Math.max(0, this.left - 12 / this.zoom); if (q.x > this.w - 24) this.left += 12 / this.zoom; }
  /** How far the nearest edge is away, if it is close. */
  pull(times, ids) {
    const near = 7 / this.zoom, gap = this.doc.limits.gap, marks = [this.player.time];
    for (const c of this.doc.cues) if (!ids.has(c.id)) marks.push(c.start, c.end, c.start - gap, c.end + gap);
    let best = 0, dist = near;
    for (const m of marks) for (const x of times) { const v = Math.abs(m - x); if (v < dist) { dist = v; best = m - x; } }
    return best;
  }

  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.paint(); }); } }
  paint() {
    const { w, h, doc, ctx } = this;
    if (!doc || !w || !h) return;
    this.limit();
    const r = Math.min(3, devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * r) || this.canvas.height !== Math.round(h * r)) { this.canvas.width = Math.round(w * r); this.canvas.height = Math.round(h * r); }
    const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
    const X = ms => (ms - this.left) * this.zoom, font = getComputedStyle(document.body).fontFamily, { top, bottom } = this.lanes(), until = this.left + this.span;
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.fillStyle = col('--surface-2'); ctx.fillRect(0, 0, w, h);
    // Ruler
    const step = STEPS.find(s => s * this.zoom > 76) || 3600000, small = step / 5;
    ctx.fillStyle = col('--text-3'); ctx.font = `11px ${font}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    for (let ms = Math.floor(this.left / small) * small; ms < until; ms += small) {
      const big = Math.round(ms) % step === 0, x = Math.round(X(ms)) + 0.5;
      ctx.globalAlpha = big ? 0.9 : 0.35; ctx.fillRect(x, big ? 12 : 17, 1, RULER - (big ? 12 : 17));
      if (big) { ctx.globalAlpha = 1; ctx.fillText(stamp(ms, { digits: step < 1000 ? 1 : 0, hours: ms >= 3600000, hourDigits: 1 }), x + 4, 11); }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = col('--border'); ctx.fillRect(0, RULER, w, 1);
    // Sound
    const p = doc.media?.peaks, mid = RULER + (top - RULER) / 2 + 1, high = (top - RULER) / 2 - 4;
    if (p) {
      ctx.fillStyle = col('--text-3'); ctx.globalAlpha = 0.75;
      for (let x = 0; x < w; x++) {
        const a = Math.floor((this.left + x / this.zoom) / 10), b = Math.max(a + 1, Math.floor((this.left + (x + 1) / this.zoom) / 10));
        let v = 0; for (let i = a; i < b && i < p.length; i++) if (p[i] > v) v = p[i];
        const y = Math.max(0.5, Math.min(1, v * doc.media.gain) * high); ctx.fillRect(x, mid - y, 1, y * 2);
      }
      ctx.globalAlpha = 1;
    } else if (this.h > 110) { ctx.fillStyle = col('--text-3'); ctx.textAlign = 'center'; ctx.fillText(t(doc.media ? (doc.media.peaks === null ? 'Without sound' : 'Reading the sound…') : 'Add the video or sound to see its waveform'), w / 2, mid); ctx.textAlign = 'left'; }
    // Subtitles
    const accent = col('--accent'), soft = col('--surface'), warn = col('--warn') || '#b45309';
    let last = -Infinity, low = false;
    for (const c of doc.cues) {
      const over = c.start < last; low = over ? !low : false; last = Math.max(last, c.end);
      if (c.end < this.left || c.start > until) continue;
      const x = X(c.start), W = Math.max(3, (c.end - c.start) * this.zoom - 1), on = doc.sel.has(c.id), y = top + (low ? 9 : 0), H = bottom - top - 9;
      ctx.beginPath(); ctx.roundRect(x, y, W, H, Math.min(6, W / 2));
      ctx.fillStyle = on ? accent : soft; ctx.fill();
      ctx.lineWidth = c.id === doc.cur ? 2 : 1; ctx.strokeStyle = on ? accent : this.hover === c.id ? col('--text-2') : col('--border'); ctx.stroke();
      const bad = this.bad.get(c.id);
      if (bad && W > 8) { ctx.fillStyle = on ? '#fff' : warn; ctx.fillRect(x + 4, y + H - 4, W - 8, 2); }
      if (W > 26) {
        ctx.save(); ctx.beginPath(); ctx.rect(x + 7, y, W - 12, H); ctx.clip();
        ctx.fillStyle = on ? '#fff' : col('--text'); ctx.font = `12px ${font}`;
        const lines = plain(c.text).split('\n').slice(0, H > 36 ? 2 : 1); lines.forEach((l, i) => ctx.fillText(l, x + 7, y + H / 2 + (i - (lines.length - 1) / 2) * 15 - 1));
        ctx.restore();
      }
    }
    // Everything at a glance
    const all = doc.length * 1.02;
    ctx.fillStyle = col('--border-soft'); ctx.fillRect(0, h - BAR, w, BAR);
    ctx.fillStyle = col('--text-3'); ctx.globalAlpha = 0.6;
    for (const c of doc.cues) ctx.fillRect(c.start / all * w, h - BAR + 4, Math.max(1, (c.end - c.start) / all * w - 0.5), BAR - 8);
    ctx.globalAlpha = 1;
    if (this.span < all * 0.99) { ctx.fillStyle = col('--accent-soft'); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(this.left / all * w + 1, h - BAR + 1, Math.max(8, this.span / all * w - 2), BAR - 2, 4); ctx.fill(); ctx.stroke(); }
    // Playhead
    const px = X(this.player.time), red = state.tap ? accent : '#e5484d';
    ctx.fillStyle = red; ctx.fillRect(px - 0.75, 8, 1.5, h - BAR - 8);
    ctx.beginPath(); ctx.moveTo(px - 5.5, 3); ctx.lineTo(px + 5.5, 3); ctx.lineTo(px + 5.5, 9); ctx.lineTo(px, 15); ctx.lineTo(px - 5.5, 9); ctx.fill();
    ctx.fillRect(this.player.time / all * w - 0.5, h - BAR, 1.5, BAR);
  }
}
