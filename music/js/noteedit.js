// noteedit.js
// The editor for note clips: a piano roll for instruments and a step grid for drums.
// Both show one pass of the clip; a clip that loops repeats what is here.

import { state, on, prefs } from './store.js';
import { el, showMenu } from './ui.js';
import { t } from './i18n.js';
import { clamp, inKey, isBlack, noteName, mod, chordTones } from './theory.js';
import { PADS } from './kits.js';
import { instrumentById } from './instruments.js';
import { uid } from './doc.js';
import { round } from './timeline.js';

const KEYS = 62, PADW = 118, VEL = 52, RUL = 18;
const alpha = (hex, a) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

export class NoteEditor {
  constructor(player, actions) {
    this.player = player; this.actions = actions; this.sel = new Set(); this.last = 1; this.rowH = 15; this.top = 0; this.left = 0; this.lit = new Set();
    this.canvas = el('canvas', { tabindex: 0, 'aria-label': t('Notes') }); this.g = this.canvas.getContext('2d'); this.line = el('div.tl-line', { 'aria-hidden': 'true' });
    this.node = el('div.ne', this.canvas, this.line);
    new ResizeObserver(() => this.resize()).observe(this.node); this.bind(); on('playhead', b => this.moveLine(b)); on('theme', () => this.draw());
  }
  get grid() { return prefs('noteGrid') || .25; }
  get drums() { return this.tr?.kind === 'drums'; }
  get keyW() { return this.drums ? PADW : KEYS; }
  get rows() { return this.drums ? PADS.length : 88; }
  get gridH() { return this.h - RUL - VEL; }

  set(song, clip) {
    const other = clip?.id !== this.clipId; this.song = song; this.clipId = clip?.id || null; this.tr = clip ? song.trackById(clip.trackId) : null;
    if (!clip) return; if (other) { this.sel.clear(); this.left = 0; this.zoom = 0; this.resize(); this.center(); } const ids = new Set(clip.notes.map(n => n.id)); for (const i of this.sel) if (!ids.has(i)) this.sel.delete(i); this.fitZoom(); this.draw(); this.moveLine();
  }
  get clip() { return this.song?.clipById(this.clipId); }
  resize() { const w = this.node.clientWidth, h = this.node.clientHeight, d = devicePixelRatio || 1; if (!w || !h) return; const first = !this.h; this.w = w; this.h = h; this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h * d); this.dpr = d; if (this.clip) { this.fitZoom(); if (first) this.center(); this.clampTop(); this.draw(); this.moveLine(); } }
  fitZoom() { const c = this.clip; if (!c || !this.w) return; const min = (this.w - this.keyW - 8) / c.size; if (!this.zoom || this.zoom < min) this.zoom = Math.max(min, this.drums ? 34 : 26); this.minZoom = min; this.left = clamp(this.left, 0, Math.max(0, c.size * this.zoom - (this.w - this.keyW - 8))); }
  center() { const c = this.clip; if (!c || !this.h) return; if (this.drums) { this.top = 0; return; } const ps = c.notes.map(n => n.p), mid = ps.length ? (Math.min(...ps) + Math.max(...ps)) / 2 : instrumentById(this.tr.inst).group === 2 ? 38 : 64; this.top = (108 - mid) * this.rowH - this.gridH / 2; this.clampTop(); }
  clampTop() { this.rowHeight(); this.top = clamp(this.top, 0, Math.max(0, this.rows * this.rh - this.gridH)); }
  rowHeight() { this.rh = this.drums ? Math.max(15, this.gridH / PADS.length) : this.rowH; }
  x(b) { return this.keyW + b * this.zoom - this.left; }
  beat(x) { return (x - this.keyW + this.left) / this.zoom; }
  y(p) { return RUL + (this.drums ? PADS.findIndex(q => q.key === p) : 108 - p) * this.rh - this.top; }
  pitch(y) { const r = Math.floor((y - RUL + this.top) / this.rh); return this.drums ? PADS[clamp(r, 0, PADS.length - 1)].key : clamp(108 - r, 21, 108); }
  snap(b, mode = 'round') { const g = this.grid; return Math[mode](b / g + (mode === 'floor' ? 1e-6 : 0)) * g; }

  moveLine(b = this.player.beat()) {
    const c = this.clip; if (!c || !this.w || !this.node.isConnected) return; let at = b - c.start; if (at < 0 || at > c.len) { this.line.style.visibility = 'hidden'; return; }
    at += c.off; if (c.loop) at = mod(at, c.size); const x = this.x(at); this.line.style.visibility = x < this.keyW || x > this.w ? 'hidden' : 'visible'; this.line.style.transform = `translateX(${x}px)`;
  }
  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; if (this.clip && this.w && this.node.isConnected) this.paint(); }); } }

  paint() {
    const { g, w, h, clip: c, tr, song: s } = this, css = getComputedStyle(document.documentElement), C = k => css.getPropertyValue(k).trim(), dark = document.documentElement.dataset.theme === 'dark', font = C('--font'), gh = this.gridH; this.rowHeight(); this.clampTop(); const rh = this.rh;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.fillStyle = C('--surface'); g.fillRect(0, 0, w, h);
    g.save(); g.beginPath(); g.rect(0, RUL, w, gh); g.clip();
    for (let r = Math.max(0, Math.floor(this.top / rh)); r < this.rows && r * rh - this.top < gh; r++) {
      const y = RUL + r * rh - this.top, p = this.drums ? PADS[r].key : 108 - r;
      if (this.drums) { g.fillStyle = r % 2 ? 'transparent' : (dark ? 'rgba(255,255,255,.025)' : 'rgba(0,0,0,.018)'); g.fillRect(this.keyW, y, w, rh); } else { g.fillStyle = !inKey(p, s.key) ? (dark ? 'rgba(0,0,0,.28)' : 'rgba(0,0,0,.055)') : mod(p - s.key.root, 12) === 0 ? alpha(tr.color, .13) : 'transparent'; g.fillRect(this.keyW, y, w, rh); }
      g.strokeStyle = dark ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.05)'; g.beginPath(); g.moveTo(this.keyW, y + rh - .5); g.lineTo(w, y + rh - .5); g.stroke();
    }
    const bar = s.beatsPerBar, unit = 4 / s.sig[1], end = this.x(c.size), gs = this.grid * this.zoom >= 7 ? this.grid : unit;
    for (let b = 0; b <= c.size + 1e-6; b += gs) { const x = Math.round(this.x(b)) + .5; if (x < this.keyW) continue; const isBar = Math.abs(b / bar - Math.round(b / bar)) < 1e-6, isBeat = Math.abs(b / unit - Math.round(b / unit)) < 1e-6; g.strokeStyle = isBar ? (dark ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.27)') : isBeat ? (dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.12)') : (dark ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)'); g.beginPath(); g.moveTo(x, RUL); g.lineTo(x, RUL + gh); g.stroke(); }
    if (end < w) { g.fillStyle = dark ? 'rgba(0,0,0,.35)' : 'rgba(0,0,0,.07)'; g.fillRect(end + 1, RUL, w, gh); }
    // Which notes belong to the chord of each bar
    if (!this.drums) for (let k = 0; k * bar < c.size; k++) { const deg = s.chords[mod(Math.round((c.start - c.off) / bar) + k, s.chords.length)], cls = chordTones(s.key, deg).map(q => mod(q + s.key.root, 12)), x = this.x(k * bar); g.fillStyle = alpha(tr.color, dark ? .4 : .3); for (let p = 108; p >= 21; p--) if (cls.includes(p % 12)) { const y = this.y(p); if (y > RUL - rh && y < RUL + gh) g.fillRect(x + 1, y + 2, 3, rh - 4); } }
    g.beginPath(); g.rect(this.keyW, RUL, w, gh); g.save(); g.clip();
    for (const n of c.notes) {
      const x = this.x(n.b), y = this.y(n.p), sel = this.sel.has(n.id), v = n.v / 127; if (x > w || y > RUL + gh || y + rh < RUL) continue; const wd = this.drums ? Math.max(8, Math.min(.25, this.grid) * this.zoom - 3) : Math.max(4, n.d * this.zoom - 1);
      round(g, x + 1, y + (this.drums ? 2.5 : 1), wd, rh - (this.drums ? 5 : 2), this.drums ? 5 : 3.5); g.fillStyle = tr.color; g.globalAlpha = .38 + v * .62; g.fill(); g.globalAlpha = 1; g.strokeStyle = sel ? (dark ? '#fff' : '#17171b') : alpha(tr.color, 1); g.lineWidth = sel ? 2 : 1; g.stroke(); g.lineWidth = 1;
      if (!this.drums && wd > 26 && rh > 11) { g.fillStyle = '#fff'; g.font = `600 9.5px ${font}`; g.textBaseline = 'middle'; g.fillText(noteName(n.p), x + 5, y + rh / 2 + .5); }
    }
    g.restore();
    if (this.band) { const q = this.band; g.fillStyle = alpha(C('--accent'), .14); g.strokeStyle = C('--accent'); g.beginPath(); g.rect(Math.min(q.x0, q.x1), Math.min(q.y0, q.y1), Math.abs(q.x1 - q.x0), Math.abs(q.y1 - q.y0)); g.fill(); g.stroke(); }
    // Keys or drum names
    g.fillStyle = C('--surface-2'); g.fillRect(0, RUL, this.keyW, gh); g.textBaseline = 'middle';
    for (let r = Math.max(0, Math.floor(this.top / rh)); r < this.rows && r * rh - this.top < gh; r++) {
      const y = RUL + r * rh - this.top;
      if (this.drums) { const p = PADS[r], own = tr.pads[p.key]; if (this.lit.has(p.key)) { g.fillStyle = alpha(tr.color, .35); g.fillRect(0, y, this.keyW, rh); } g.fillStyle = own ? C('--accent-text') : C('--text'); g.font = `${own ? 600 : 500} 11.5px ${font}`; g.fillText(own ? own.name : t(p.name), 10, y + rh / 2, this.keyW - 14); } else {
        const p = 108 - r, b = isBlack(p); g.fillStyle = this.lit.has(p) ? tr.color : b ? '#2a2a30' : '#fff'; g.fillRect(0, y, b ? this.keyW * .62 : this.keyW, rh - (b ? 0 : .6)); if (mod(p, 12) === 0 || (mod(p, 12) === mod(s.key.root, 12))) { g.fillStyle = b ? '#fff' : '#66666f'; g.font = `600 9.5px ${font}`; g.fillText(noteName(p), b ? 6 : this.keyW - 26, y + rh / 2 + .5); }
      }
    }
    g.restore(); g.strokeStyle = C('--border'); g.beginPath(); g.moveTo(this.keyW + .5, 0); g.lineTo(this.keyW + .5, h); g.stroke();
    // Ruler
    g.fillStyle = C('--surface-2'); g.fillRect(0, 0, w, RUL); g.fillStyle = C('--text-2'); g.font = `600 10.5px ${font}`; for (let b = 0; b * bar < c.size; b++) { const x = this.x(b * bar); if (x > this.keyW - 4) g.fillText(b + 1, x + 4, RUL / 2 + .5); }
    // Velocity
    const vy = RUL + gh; g.fillStyle = C('--surface-2'); g.fillRect(0, vy, w, VEL); g.fillStyle = C('--text-3'); g.font = `11px ${font}`; g.fillText(t('Loudness'), 10, vy + VEL / 2, this.keyW - 14); g.save(); g.beginPath(); g.rect(this.keyW, vy, w, VEL); g.clip();
    for (const n of c.notes) { const x = this.x(n.b) + 1, y = vy + VEL - 4 - n.v / 127 * (VEL - 10), sel = this.sel.has(n.id); g.fillStyle = sel ? (dark ? '#fff' : '#17171b') : tr.color; g.fillRect(x, y, 3, vy + VEL - 3 - y); g.beginPath(); g.arc(x + 1.5, y, 3.2, 0, 7); g.fill(); }
    g.restore(); g.strokeStyle = C('--border'); for (const y of [RUL - .5, vy + .5]) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  }

  hit(px, py) {
    if (py > RUL + this.gridH) return { type: 'vel' }; if (py < RUL) return { type: 'ruler' }; if (px < this.keyW) return { type: 'key', p: this.pitch(py) };
    const b = this.beat(px), p = this.pitch(py), c = this.clip;
    for (let i = c.notes.length - 1; i >= 0; i--) { const n = c.notes[i], w = this.drums ? Math.min(.25, this.grid) : n.d; if (n.p === p && b >= n.b - 1 / this.zoom && b <= n.b + Math.max(w, 5 / this.zoom)) return { type: !this.drums && px > this.x(n.b + n.d) - Math.min(7, n.d * this.zoom / 3) ? 'edge' : 'note', n, b, p }; }
    return { type: 'empty', b, p };
  }
  play(p, v = 96) { this.player.blip(this.tr, p, v); this.lit.add(p); this.draw(); setTimeout(() => { this.lit.delete(p); this.draw(); }, 160); }
  /** Changes to the notes make a library loop the user's own. */
  edit(label, fn) { this.song.change(label, () => { const c = this.clip; fn(c); c.lib = null; }); }

  bind() {
    const cv = this.canvas, pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('wheel', e => { e.preventDefault(); if (!this.clip) return; const k = e.deltaMode ? 24 : 1; if (e.ctrlKey || e.metaKey) { const x = pos(e)[0], b = this.beat(x); this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * .0045 * k), this.minZoom, 400); this.left = b * this.zoom - x + this.keyW; this.fitZoom(); } else if (e.shiftKey) this.left += (e.deltaY || e.deltaX) * k; else { this.top += e.deltaY * k; this.left += e.deltaX * k; } this.fitZoom(); this.clampTop(); this.draw(); this.moveLine(); }, { passive: false });
    cv.addEventListener('pointermove', e => { if (this.busy || !this.clip) return; const h = this.hit(...pos(e)); cv.style.cursor = { edge: 'ew-resize', note: 'grab', key: 'pointer', vel: 'ns-resize', empty: state.noteTool === 'draw' ? 'crosshair' : 'default' }[h.type] || 'default'; });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); if (!this.clip) return; const h = this.hit(...pos(e)); if (h.n) { if (!this.sel.has(h.n.id)) this.sel = new Set([h.n.id]); this.draw(); } if (h.type === 'key' && this.drums) { showMenu(this.actions.padMenu(this.tr, h.p), e.clientX, e.clientY); return; } showMenu(this.actions.noteMenu(this), e.clientX, e.clientY); });
    cv.addEventListener('dblclick', e => { const h = this.hit(...pos(e)); if (h.n && !this.drums && !this.fresh) this.remove([h.n.id]); });
    cv.addEventListener('pointerdown', e => { if (e.button || !this.clip) return; cv.focus({ preventScroll: true }); this.down(e, pos); });
  }
  follow(e, move, end) {
    const cv = this.canvas, id = e.pointerId; this.busy = true; let moved = false; const x0 = e.clientX, y0 = e.clientY; try { cv.setPointerCapture(id); } catch { /* synthetic */ }
    const mv = ev => { if (ev.pointerId !== id) return; if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; moved = true; move(ev); }, up = ev => { if (ev.pointerId !== id) return; cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); this.busy = false; end?.(moved, ev); };
    cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
  down(e, pos) {
    const [px, py] = pos(e), h = this.hit(px, py), s = this.song, before = s.snapshot(), id = this.clipId, C = () => s.clipById(id), own = () => { C().lib = null; }; this.fresh = false;
    if (h.type === 'key') { let p = h.p; this.play(p); this.follow(e, ev => { const q = this.pitch(pos(ev)[1]); if (q !== p) { p = q; this.play(p); } }); return; }
    if (h.type === 'ruler') { const x0 = e.clientX, l0 = this.left; this.follow(e, ev => { this.left = l0 - (ev.clientX - x0); this.fitZoom(); this.draw(); }, moved => { if (!moved) { const c = C(), b = clamp(this.snap(this.beat(px)), 0, c.size); this.player.seek(c.start + mod(b - c.off, c.size)); } }); return; }
    if (h.type === 'vel') {
      const set = ev => { const [x, y] = pos(ev), v = clamp(Math.round((RUL + this.gridH + VEL - 4 - y) / (VEL - 10) * 127), 1, 127), c = C(), near = c.notes.filter(n => Math.abs(this.x(n.b) + 2 - x) < 6), list = near.some(n => this.sel.has(n.id)) ? near.filter(n => this.sel.has(n.id)) : near; if (!list.length) return; for (const n of list) n.v = v; s.live(); }; set(e); this.follow(e, set, () => s.commit('Change loudness of notes', before)); return;
    }
    if (this.drums && !e.shiftKey && state.noteTool === 'draw') {
      // Click or drag over cells: fill them, or clear them when the first one was filled
      const fill = !h.n, done = new Set(), cell = ev => { const [x, y] = pos(ev), b = this.snap(this.beat(x), 'floor'), p = this.pitch(y), c = C(); if (b < 0 || b >= c.size - 1e-6 || x < this.keyW || y > RUL + this.gridH) return; const k = `${p}:${b.toFixed(3)}`; if (done.has(k)) return; done.add(k); own(); const at = c.notes.filter(n => n.p === p && n.b >= b - 1e-6 && n.b < b + this.grid - 1e-6); if (fill && !at.length) { c.notes.push({ id: uid('n'), b, d: .25, p, v: 100 }); if (!this.player.playing) this.play(p, 100); } else if (!fill) c.notes = c.notes.filter(n => !at.includes(n)); s.live(); };
      cell(e); this.follow(e, cell, () => s.commit(fill ? 'Add drum hits' : 'Remove drum hits', before)); return;
    }
    if (h.n) {
      if (e.shiftKey) { if (this.sel.has(h.n.id)) this.sel.delete(h.n.id); else this.sel.add(h.n.id); this.draw(); return; }
      if (!this.sel.has(h.n.id)) this.sel = new Set([h.n.id]); this.play(h.n.p, h.n.v);
      const copy = e.altKey && h.type === 'note'; let base = null, dp0 = 0;
      this.follow(e, ev => {
        const c = C(); if (!base) { own(); let list = c.notes.filter(n => this.sel.has(n.id)); if (copy) { list = list.map(n => ({ ...n, id: uid('n') })); c.notes.push(...list); this.sel = new Set(list.map(n => n.id)); } base = list.map(n => ({ n, b: n.b, p: n.p, d: n.d })); }
        const [x, y] = pos(ev), db = this.beat(x) - h.b;
        if (h.type === 'edge') { const d0 = base.find(q => q.n.id === h.n.id).d, d = Math.max(h.n.b + Math.min(d0, this.grid), this.snap(h.n.b + d0 + db)) - h.n.b - d0; for (const q of base) q.n.d = clamp(q.d + d, .06, c.size - q.n.b); this.last = base[0].n.d; } else {
          const main = base.find(q => q.n.id === h.n.id)?.b ?? h.n.b, move = clamp(this.snap(main + db) - main, -Math.min(...base.map(q => q.b)), c.size - .06 - Math.max(...base.map(q => q.b)));
          let dp = this.drums ? PADS.findIndex(q => q.key === this.pitch(y)) - PADS.findIndex(q => q.key === h.p) : this.pitch(y) - h.p; if (!this.drums) dp = clamp(dp, 21 - Math.min(...base.map(q => q.p)), 108 - Math.max(...base.map(q => q.p)));
          for (const q of base) { q.n.b = q.b + move; if (this.drums) { const i = PADS.findIndex(z => z.key === q.p) + dp; q.n.p = PADS[clamp(i, 0, PADS.length - 1)].key; } else q.n.p = q.p + dp; }
          if (dp !== dp0) { dp0 = dp; this.play(h.p + (this.drums ? 0 : dp), h.n.v); }
        }
        s.live();
      }, moved => { if (moved) s.commit(copy ? 'Duplicate notes' : h.type === 'edge' ? 'Change note length' : 'Move notes', before); else if (this.sel.size > 1) { this.sel = new Set([h.n.id]); this.draw(); } }); return;
    }
    if (state.noteTool === 'draw' && !e.shiftKey) {
      const c = C(), b = this.snap(h.b, 'floor'); if (b < 0 || b >= c.size - 1e-6) { this.sel.clear(); this.draw(); return; }
      own(); const n = { id: uid('n'), b, d: Math.min(this.last, c.size - b), p: h.p, v: 96 }; c.notes.push(n); this.sel = new Set([n.id]); this.fresh = true; this.play(n.p); s.live();
      this.follow(e, ev => { const [x, y] = pos(ev), q = C().notes.find(z => z.id === n.id); q.d = clamp(Math.max(this.grid, this.snap(this.beat(x) - b + this.grid / 2)), .06, C().size - b); const p = this.pitch(y); if (Math.abs(p - q.p) > 1) { q.p = p; this.play(p); } this.last = q.d; s.live(); }, () => s.commit('Add note', before)); return;
    }
    const keep = e.shiftKey ? new Set(this.sel) : new Set(); this.sel = new Set(keep); this.draw();
    this.follow(e, ev => { const [x1, y1] = pos(ev); this.band = { x0: px, y0: py, x1, y1 }; const a = this.beat(Math.min(px, x1)), z = this.beat(Math.max(px, x1)), top = Math.min(py, y1), bot = Math.max(py, y1); this.sel = new Set([...keep, ...C().notes.filter(n => n.b < z && n.b + (this.drums ? .2 : n.d) > a && this.y(n.p) < bot && this.y(n.p) + this.rh > top).map(n => n.id)]); this.draw(); }, () => { this.band = null; this.draw(); });
  }

  // ─── Commands ──────────────────────────────────────────────────────────────

  get target() { const c = this.clip; return this.sel.size ? c.notes.filter(n => this.sel.has(n.id)) : c.notes; }
  remove(ids = [...this.sel]) { if (!ids.length) return false; const s = new Set(ids); this.edit(ids.length > 1 ? 'Delete notes' : 'Delete note', c => { c.notes = c.notes.filter(n => !s.has(n.id)); }); return true; }
  selectAll() { this.sel = new Set(this.clip.notes.map(n => n.id)); this.draw(); }
  quantize(strength = 1) { const g = this.grid; this.edit('Straighten timing', c => { for (const n of this.target) n.b = clamp(n.b + (Math.round(n.b / g) * g - n.b) * strength, 0, c.size - .05); }); }
  humanize() { this.edit('Make it human', c => { for (const n of this.target) { n.b = clamp(n.b + (Math.random() - .5) * .035, 0, c.size - .05); n.v = clamp(Math.round(n.v + (Math.random() - .5) * 18), 20, 125); } }); }
  transpose(d) { if (this.drums) return; this.edit('Transpose', () => { for (const n of this.target) n.p = clamp(n.p + d, 21, 108); }); }
  toKey() { if (this.drums) return; this.edit('Move notes into the key', () => { for (const n of this.target) if (!inKey(n.p, this.song.key)) n.p += inKey(n.p - 1, this.song.key) ? -1 : 1; }); }
  nudge(db, dp) { if (!this.sel.size) return false; this.edit('Move notes', c => { for (const n of this.target) { n.b = clamp(n.b + db, 0, c.size - .05); if (!this.drums) n.p = clamp(n.p + dp, 21, 108); } }); const n = this.target[0]; if (dp && n) this.play(n.p, n.v); return true; }
  duplicate() { if (!this.sel.size) return false; this.edit('Duplicate notes', c => { const list = c.notes.filter(n => this.sel.has(n.id)), a = Math.min(...list.map(n => n.b)), z = Math.max(...list.map(n => n.b + n.d)), by = Math.max(1, Math.ceil(z - a - .01)), add = list.map(n => ({ ...n, id: uid('n'), b: n.b + by })).filter(n => n.b < c.size - 1e-6); c.notes.push(...add); if (add.length) this.sel = new Set(add.map(n => n.id)); }); return true; }
  copy() { if (!this.sel.size) return null; const a = Math.min(...this.target.map(n => n.b)); return this.target.map(n => ({ ...n, b: n.b - a })); }
  paste(notes) { const c0 = this.clip; let at = this.player.beat() - c0.start + c0.off; at = at >= 0 && at < c0.size ? this.snap(at) : 0; this.edit('Paste notes', c => { const add = notes.map(n => ({ ...n, id: uid('n'), b: n.b + at })).filter(n => n.b < c.size - 1e-6); c.notes.push(...add); this.sel = new Set(add.map(n => n.id)); }); }
  /** Longer or shorter content. Longer keeps the notes; "double" repeats them. */
  resizeClip(bars) { this.edit('Change length', c => { const old = c.size, size = bars * this.song.beatsPerBar; const whole = Math.abs(c.len - old) < 1e-6 || !c.loop; c.size = size; if (whole && c.len < size) c.len = size; c.off = mod(c.off, size); }); }
  double() { this.edit('Double', c => { const old = c.size; c.notes.push(...c.notes.filter(n => n.b < old).map(n => ({ ...n, id: uid('n'), b: n.b + old }))); c.size = old * 2; if (c.len < c.size) c.len = c.size; }); }
}
export const gridChoices = [[1, '1/4'], [.5, '1/8'], [1 / 3, '1/8 triplet'], [.25, '1/16'], [1 / 6, '1/16 triplet'], [.125, '1/32']];
