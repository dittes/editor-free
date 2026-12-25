// timeline.js
// The arrangement: track heads on the left, clips on one canvas on the right. The canvas
// sits inside a real scroll container, so scrolling feels native on every device.

import { state, emit, on, prefs } from './store.js';
import { tint } from './lib.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { clamp, mod, chordName } from './theory.js';
import { LANES } from './doc.js';
import { stretchOf, peaks } from './process.js';
import { instrumentById } from './instruments.js';
import { audible } from './engine.js';

const SEC = 21, BAR = 27, TOP = SEC + BAR, TRACK = 66, LANE = 48, HEAD = 17;
const TRACK_ICONS = ['piano', 'guitar', 'bassClef', 'synth', 'pad', 'horn', 'bell'];
export const trackIcon = tr => (tr.kind === 'audio' ? 'mic' : tr.kind === 'drums' ? 'drum' : tr.inst === 'sampler' ? 'wave' : TRACK_ICONS[instrumentById(tr.inst).group] || 'piano');
const alpha = (hex, a) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

export class Timeline {
  constructor(host, player, actions) {
    this.player = player; this.actions = actions; this.song = null; this.zoom = prefs('zoom') || 22; this.levels = {}; this.ghost = null; this.live = null;
    this.canvas = el('canvas', { tabindex: 0, 'aria-label': t('Arrangement') });
    this.space = el('div.tl-space'); this.scroller = el('div.tl-scroll', this.canvas, this.space);
    this.heads = el('div.tl-heads-in'); this.line = el('div.tl-line', { 'aria-hidden': 'true' });
    this.corner = el('div.tl-corner', el('button.btn.sm', { id: 'addTrack', 'data-menu-trigger': '', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(actions.addTrackMenu(), r.left, r.bottom + 4); } }, el('span', { html: icon('plus', 14) }), t('Add track')));
    this.view = el('div.tl-view', this.scroller, this.line);
    host.replaceChildren(el('div.tl-heads', this.corner, el('div.tl-heads-clip', this.heads)), this.view);
    this.g = this.canvas.getContext('2d');
    this.scroller.addEventListener('scroll', () => { this.heads.style.transform = `translateY(${-this.scroller.scrollTop}px)`; this.draw(); this.moveLine(); });
    this.heads.addEventListener('wheel', e => { this.scroller.scrollTop += e.deltaY; }, { passive: true });
    new ResizeObserver(() => this.resize()).observe(this.view);
    this.bindPointer(); this.bindWheel();
    on('playhead', b => this.follow(b)); on('meters', l => this.meters(l)); on('theme', () => this.draw()); on('layout', () => this.resize());
  }

  setSong(song) {
    if (this.song) this.song._scroll = [this.scroller.scrollLeft, this.scroller.scrollTop, this.zoom];
    this.song = song; this.live = null; if (!song) return;
    if (song._scroll) this.zoom = song._scroll[2];
    this.update(); this.resize();
    if (song._scroll) { this.scroller.scrollLeft = song._scroll[0]; this.scroller.scrollTop = song._scroll[1]; } else this.fit();
  }

  // ─── Geometry ──────────────────────────────────────────────────────────────

  get X() { return this.scroller.scrollLeft; }
  get Y() { return this.scroller.scrollTop; }
  x(beat) { return beat * this.zoom - this.X; }
  beat(x) { return (x + this.X) / this.zoom; }
  rows() { let y = 0; return this.song.tracks.map(tr => { const h = TRACK + (tr.lane ? LANE : 0), r = { tr, y, h }; y += h; return r; }); }
  rowAt(y) { y += this.Y - TOP; return this.rows().find(r => y >= r.y && y < r.y + r.h) || null; }
  resize() {
    if (!this.song) return;
    const w = this.scroller.clientWidth, h = this.scroller.clientHeight, d = devicePixelRatio || 1; if (!w || !h) return;
    this.w = w; this.h = h; this.canvas.width = Math.round(w * d); this.canvas.height = Math.round(h * d); this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`; this.dpr = d;
    this.measure(); this.draw(); this.moveLine();
  }
  measure() {
    const s = this.song, rows = this.rows(), last = rows.at(-1), beats = Math.max(s.end, this.live?.end || 0) + s.beatsPerBar * 16;
    this.space.style.width = `${Math.max(this.w || 0, beats * this.zoom)}px`; this.space.style.height = `${TOP + (last ? last.y + last.h : 0) + 90}px`;
  }
  /** The grid clips snap to: finer when zoomed in, or what the user chose. */
  get grid() { const g = this.song.grid; if (g === 'off') return 0; if (g !== 'auto') return +g; const bar = this.song.beatsPerBar; return this.zoom * bar < 40 ? bar : this.zoom < 34 ? 1 : this.zoom < 90 ? .5 : .25; }
  snap(b, e) { const g = e?.altKey && e.shiftKey ? 0 : this.grid; return g ? Math.round(b / g) * g : b; }
  setZoom(z, at = this.w / 2) {
    const b = this.beat(at); this.zoom = clamp(z, 1, 320); prefs('zoom', this.zoom); this.measure(); this.scroller.scrollLeft = b * this.zoom - at; this.draw(); this.moveLine(); emit('zoom');
  }
  zoomStep(d) { this.setZoom(this.zoom * (d > 0 ? 1.3 : 1 / 1.3), clamp(this.x(this.player.beat()), 0, this.w)); }
  fit() { if (!this.w || !this.song) return; const beats = Math.max(this.song.end, this.song.beatsPerBar * 8); this.zoom = clamp((this.w - 30) / beats, 1, 60); this.scroller.scrollLeft = 0; this.measure(); this.draw(); this.moveLine(); emit('zoom'); }
  show(beat, trackId) {
    const x = this.x(beat); if (x < 0 || x > this.w - 60) this.scroller.scrollLeft = Math.max(0, beat * this.zoom - this.w * .25);
    const r = trackId && this.rows().find(q => q.tr.id === trackId); if (r) { const y = r.y - this.Y; if (y < 0) this.scroller.scrollTop = r.y; else if (y + r.h > this.h - TOP) this.scroller.scrollTop = r.y + r.h - this.h + TOP + 8; }
  }

  // ─── Playhead and meters ───────────────────────────────────────────────────

  follow(b) {
    if (!this.song) return;
    if (this.player.playing && !this.held) { const x = this.x(b); if (x > this.w * .92 || x < 0) this.scroller.scrollLeft = Math.max(0, b * this.zoom - this.w * .08); }
    this.moveLine(b); if (this.live) { this.live.end = b; this.measure(); this.draw(); }
  }
  moveLine(b = this.player.beat()) { const x = this.x(b); this.line.style.transform = `translateX(${x}px)`; this.line.style.visibility = x < -1 || x > this.w ? 'hidden' : 'visible'; }
  meters(l) { for (const n of this.heads.querySelectorAll('.th-meter i')) { const v = l?.tracks[n.dataset.id] || 0; n.style.transform = `scaleX(${v > .0015 ? clamp(1 + 20 * Math.log10(v) / 54, 0, 1) : 0})`; } }

  // ─── Track heads ───────────────────────────────────────────────────────────

  update() {
    if (!this.song) return;
    this.measure();
    // While a slider or name is in use its row must stay the same element
    if (this.headDrag || this.heads.contains(document.activeElement) && document.activeElement.matches('input[type=text]')) { this.draw(); return; }
    this.heads.replaceChildren(...this.rows().map(({ tr, h }) => this.head(tr, h)));
    this.draw(); this.moveLine();
  }
  head(tr, h) {
    const s = this.song, a = this.actions, btn = (cls, label, tip, on, fn) => el(`button.th-btn.${cls}${on ? '.on' : ''}`, { 'data-tip': tip, 'aria-pressed': String(!!on), 'aria-label': t(tip), onclick: e => { e.stopPropagation(); fn(e); } }, label);
    const vol = tint(el('input.slider', { type: 'range', min: 0, max: 1, step: .005, value: volPos(tr.vol), 'aria-label': t('Volume'), 'data-tip': `${tr.vol > -60 ? tr.vol.toFixed(1) : '−∞'} dB` }));
    let before = null;
    vol.addEventListener('pointerdown', () => { this.headDrag = true; });
    vol.addEventListener('input', () => { before ||= s.snapshot(); s.trackById(tr.id).vol = posVol(+vol.value); s.live(); });
    vol.addEventListener('change', () => { this.headDrag = false; if (before) s.commit('Change volume', before); before = null; });
    vol.addEventListener('pointerup', () => { this.headDrag = false; });
    vol.addEventListener('dblclick', () => s.change('Change volume', () => { s.trackById(tr.id).vol = 0; }));
    const node = el(`div.th${tr.id === s.trackId ? '.on' : ''}`, { style: { height: `${h}px`, '--c': tr.color }, dataset: { id: tr.id } },
      el('div.th-main',
        el('button.th-icon', { 'data-tip': tr.kind === 'audio' ? 'Audio track' : 'Change the sound', html: icon(trackIcon(tr), 18), onclick: e => { e.stopPropagation(); s.selectTrack(tr.id); a.pickSound(tr, e.currentTarget); } }),
        el('div.th-mid', el('div.th-name', { title: tr.name }, tr.name || t('Track')), el('div.th-vol', vol)),
        el('div.th-btns',
          el('div', btn('mute', 'M', 'Mute', tr.mute, () => a.toggleTrack(tr.id, 'mute')), btn('solo', 'S', 'Solo', tr.solo, e => a.toggleTrack(tr.id, 'solo', e.altKey))),
          el('div', btn('auto', '', 'Automation', tr.lane, e => a.laneMenu(tr, e.currentTarget)), btn('more', '', 'More', false, e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(a.trackMenu(tr), r.left, r.bottom + 4); })))),
      el('div.th-meter', el('i', { dataset: { id: tr.id } })),
      tr.lane ? el('div.th-lane', el('span', t(LANES[tr.lane].name)), el('button.icon-btn.xs', { 'data-tip': 'Hide', html: icon('close', 12), onclick: e => { e.stopPropagation(); a.setLane(tr.id, null); } })) : null);
    node.querySelector('.auto').innerHTML = icon('automation', 13); node.querySelector('.more').innerHTML = icon('more', 13);
    node.addEventListener('pointerdown', e => { if (e.button) return; if (tr.id !== s.trackId) { s.trackId = tr.id; for (const n of this.heads.children) n.classList.toggle('on', n === node); queueMicrotask(() => s.touch('select')); } if (!e.target.closest('button, input')) this.dragHead(e, node, tr); });
    node.querySelector('.th-name').addEventListener('dblclick', () => this.rename(tr));
    node.addEventListener('contextmenu', e => { e.preventDefault(); s.selectTrack(tr.id); showMenu(a.trackMenu(tr), e.clientX, e.clientY); });
    return node;
  }
  rename(tr) {
    const n = this.heads.querySelector(`[data-id="${tr.id}"] .th-name`); if (!n) return;
    const inp = el('input.th-rename', { type: 'text', value: tr.name, maxlength: 40 }); n.replaceChildren(inp); inp.focus(); inp.select();
    const done = ok => { inp.onblur = null; const v = inp.value.trim(); inp.blur(); if (ok && v && v !== tr.name) this.song.change('Rename track', () => { this.song.trackById(tr.id).name = v; }); else this.update(); };
    inp.onblur = () => done(true); inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }); inp.addEventListener('pointerdown', e => e.stopPropagation());
  }
  /** Reorder by dragging a head up or down. */
  dragHead(e, node, tr) {
    if (e.pointerType === 'touch') return;
    const y0 = e.clientY; let to = null;
    const mv = ev => {
      if (Math.abs(ev.clientY - y0) < 6 && to === null) return;
      node.classList.add('dragging'); const r = this.heads.getBoundingClientRect(), y = ev.clientY - r.top, rows = this.rows(); to = rows.findIndex(q => y < q.y + q.h / 2); if (to < 0) to = rows.length;
      let mark = this.heads.querySelector('.th-drop'); if (!mark) { mark = el('div.th-drop'); this.heads.append(mark); } mark.style.top = `${to < rows.length ? rows[to].y : rows.at(-1).y + rows.at(-1).h}px`;
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); node.classList.remove('dragging'); this.heads.querySelector('.th-drop')?.remove();
      const s = this.song, i = s.tracks.findIndex(q => q.id === tr.id); if (to === null || to === i || to === i + 1) return;
      s.change('Move track', () => { const [x] = s.tracks.splice(i, 1); s.tracks.splice(to > i ? to - 1 : to, 0, x); });
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  // ─── Drawing ───────────────────────────────────────────────────────────────

  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; if (this.song && this.w) this.paint(); }); } }
  paint() {
    const { g, song: s, w, h } = this, css = getComputedStyle(document.documentElement), C = k => css.getPropertyValue(k).trim(), dark = document.documentElement.dataset.theme === 'dark';
    const col = this.col = { bg: C('--surface'), bg2: C('--surface-2'), line: dark ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.05)', bar: dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.11)', text: C('--text'), text2: C('--text-2'), text3: C('--text-3'), accent: C('--accent'), chrome: C('--chrome'), border: C('--border'), dark, font: C('--font') };
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.fillStyle = C('--canvas'); g.fillRect(0, 0, w, h);
    const bar = s.beatsPerBar, b0 = Math.floor(this.beat(0) / bar), b1 = Math.ceil(this.beat(w) / bar), rows = this.rows(), zb = this.zoom * bar;
    g.save(); g.beginPath(); g.rect(0, TOP, w, h - TOP); g.clip(); g.translate(0, TOP - this.Y);
    const every = zb < 12 ? 8 : zb < 24 ? 4 : zb < 46 ? 2 : 1, unit = 4 / s.sig[1];
    for (const r of rows) {
      g.fillStyle = r.tr.id === s.trackId ? (dark ? '#2b2932' : '#fdfbff') : col.bg; g.fillRect(0, r.y, w, r.h - 1);
      if (r.tr.lane) { g.fillStyle = dark ? 'rgba(0,0,0,.18)' : 'rgba(0,0,0,.025)'; g.fillRect(0, r.y + TRACK, w, LANE - 1); }
    }
    const H = rows.length ? rows.at(-1).y + rows.at(-1).h : 0;
    for (let b = b0; b <= b1; b++) {
      const x = Math.round(this.x(b * bar)) + .5;
      if (b % 8 >= 4) { g.fillStyle = dark ? 'rgba(255,255,255,.016)' : 'rgba(0,0,0,.014)'; g.fillRect(x, 0, zb, H); }
      if (b % every === 0) { g.strokeStyle = b % 4 === 0 ? col.bar : col.line; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
      if (this.zoom * unit > 13) { g.strokeStyle = col.line; g.beginPath(); for (let k = 1; k < s.sig[0]; k++) { const q = Math.round(this.x(b * bar + k * unit)) + .5; g.moveTo(q, 0); g.lineTo(q, H); } g.stroke(); }
    }
    if (s.loop.e > s.loop.s && s.loop.on) { g.fillStyle = alpha(col.accent, .055); g.fillRect(this.x(s.loop.s), 0, (s.loop.e - s.loop.s) * this.zoom, H); }
    const sel = new Set(s.sel);
    for (const r of rows) {
      const on = audible(s, r.tr);
      for (const c of s.clips) if (c.trackId === r.tr.id) this.clip(c, r, sel.has(c.id), on);
      if (this.live?.trackId === r.tr.id) this.liveClip(r);
      if (r.tr.lane) this.lane(r);
    }
    if (this.ghost) { const r = rows.find(q => q.tr.id === this.ghost.trackId), y = r ? r.y : H, x = this.x(this.ghost.start), wd = Math.max(30, this.ghost.len * this.zoom); g.fillStyle = alpha(col.accent, .22); g.strokeStyle = col.accent; g.lineWidth = 1.5; round(g, x + 1, y + 3, wd - 2, TRACK - 7, 6); g.fill(); g.stroke(); g.lineWidth = 1; }
    if (this.band) { const { x0, y0, x1, y1 } = this.band; g.fillStyle = alpha(col.accent, .12); g.strokeStyle = col.accent; g.beginPath(); g.rect(Math.min(x0, x1) - this.X, Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); g.fill(); g.stroke(); }
    if (!s.clips.length && !this.live && rows.length) { g.fillStyle = col.text3; g.font = `13px ${col.font}`; g.textAlign = 'center'; g.fillText(t('Drag in a loop from the left, or double-click here to start a part.'), w / 2, Math.max(rows[0].h / 2, H / 2) + 4, w - 40); g.textAlign = 'left'; }
    g.restore(); this.ruler(b0, b1, bar, zb, every);
  }

  ruler(b0, b1, bar, zb, every) {
    const { g, song: s, w, col } = this;
    g.fillStyle = col.bg2; g.fillRect(0, 0, w, TOP); g.font = `600 11px ${col.font}`; g.textBaseline = 'middle';
    for (const sec of s.sections) {
      const x = this.x(sec.start), wd = sec.len * this.zoom; if (x > w || x + wd < 0) continue;
      const c = sectionColor(sec.name); g.fillStyle = alpha(c, col.dark ? .34 : .2); round(g, x + 1, 3, wd - 2, SEC - 5, 4); g.fill();
      g.save(); g.beginPath(); g.rect(Math.max(0, x), 0, Math.min(wd - 5, w), SEC); g.clip(); g.fillStyle = col.dark ? '#fff' : c; g.globalAlpha = .95; g.fillText(sec.name, Math.max(x, 0) + 8, SEC / 2 + .5); g.restore();
    }
    if (this.hover?.type === 'addSection') { g.fillStyle = col.text3; g.font = `11px ${col.font}`; g.fillText(`+ ${t('Section')}`, this.x(this.hover.beat) + 6, SEC / 2 + .5); }
    const y = SEC, l = s.loop;
    if (l.e > l.s) { const x = this.x(l.s), wd = (l.e - l.s) * this.zoom; g.fillStyle = l.on ? alpha(col.accent, .85) : alpha(col.text3, .32); round(g, x, y + 1, wd, 5, 2.5); g.fill(); }
    g.strokeStyle = col.border; g.beginPath(); g.moveTo(0, TOP - .5); g.lineTo(w, TOP - .5); g.stroke();
    for (let b = b0; b <= b1; b++) {
      if (b % every) continue; const x = Math.round(this.x(b * bar)) + .5, strong = b % 4 === 0;
      g.strokeStyle = col.bar; g.beginPath(); g.moveTo(x, strong ? y + 9 : y + 17); g.lineTo(x, TOP); g.stroke();
      if (!strong && zb < 34) continue;
      g.font = `600 11px ${col.font}`; g.fillStyle = col.text2; g.fillText(b + 1, x + 4, y + 16);
      if (zb > 54) { g.font = `10.5px ${col.font}`; g.fillStyle = col.text3; g.fillText(chordName(s.key, s.chords[mod(b, s.chords.length)]), x + 8 + String(b + 1).length * 7, y + 16); }
    }
  }

  clip(c, r, selected, on) {
    const { g, zoom, w, col } = this, x = this.x(c.start), wd = c.len * zoom; if (x > w || x + wd < 0) return;
    const y = r.y + 3, h = TRACK - 7, color = c.mute || !on ? (col.dark ? '#5b5b66' : '#a8a8b3') : r.tr.color;
    g.save(); round(g, x + .5, y + .5, Math.max(3, wd - 1), h - 1, 6); g.fillStyle = col.bg; g.fill(); g.fillStyle = alpha(color, col.dark ? .3 : .17); g.fill(); g.save(); g.clip();
    g.fillStyle = alpha(color, col.dark ? .85 : .92); g.fillRect(x, y, wd, HEAD);
    const px = Math.max(x, 0), name = c.name || (c.type === 'notes' ? r.tr.name : '');
    g.font = `600 10.5px ${col.font}`; g.textBaseline = 'middle'; g.fillStyle = '#fff'; if (wd > 26) g.fillText(name, px + 7, y + HEAD / 2 + .5, Math.max(1, x + wd - px - 12));
    const by = y + HEAD + 2, bh = h - HEAD - 4;
    if (c.type === 'notes') this.notes(c, x, by, bh, color, r.tr); else this.wave(c, x, by, bh, color);
    // Marks where the loop begins again
    if (c.loop && c.size < c.off + c.len - .01) for (let b = c.size - mod(c.off, c.size); b < c.len - .01; b += c.size) { const q = x + b * zoom; g.fillStyle = 'rgba(255,255,255,.9)'; g.beginPath(); g.moveTo(q - 4, y); g.lineTo(q + 4, y); g.lineTo(q, y + 5); g.fill(); g.strokeStyle = alpha(color, .5); g.beginPath(); g.moveTo(q + .5, y + HEAD); g.lineTo(q + .5, y + h); g.stroke(); }
    if (c.type === 'audio') {
      const spb = this.song.spb, fi = c.fadeIn / spb * zoom, fo = c.fadeOut / spb * zoom; g.fillStyle = col.dark ? 'rgba(0,0,0,.42)' : 'rgba(255,255,255,.62)';
      if (fi > 1) { g.beginPath(); g.moveTo(x, y + HEAD); g.lineTo(x + fi, y + HEAD); g.lineTo(x, y + h); g.fill(); } if (fo > 1) { g.beginPath(); g.moveTo(x + wd, y + HEAD); g.lineTo(x + wd - fo, y + HEAD); g.lineTo(x + wd, y + h); g.fill(); }
      if (selected && wd > 40) for (const q of [x + fi, x + wd - fo]) { g.fillStyle = '#fff'; g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath(); g.arc(clamp(q, x + 6, x + wd - 6), y + HEAD + 5, 4, 0, 7); g.fill(); g.stroke(); g.lineWidth = 1; }
    }
    g.restore(); round(g, x + .75, y + .75, Math.max(3, wd - 1.5), h - 1.5, 6); g.lineWidth = selected ? 2 : 1; g.strokeStyle = selected ? (col.dark ? '#fff' : '#1c1c21') : alpha(color, .8); g.stroke(); g.restore();
  }
  notes(c, x, y, h, color, tr) {
    const { g, zoom, w } = this; if (!c.notes.length) return;
    let lo = 127, hi = 0; for (const n of c.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); } if (hi - lo < 10) { const m = (hi + lo) / 2; lo = m - 5; hi = m + 5; }
    const keys = tr.kind === 'drums' ? [...new Set(c.notes.map(n => n.p))].sort((a, b) => a - b) : null, rows = keys ? Math.max(3, keys.length) : hi - lo + 1, rh = h / rows, reps = c.loop ? Math.ceil((c.off + c.len) / c.size) : 1;
    g.fillStyle = color; g.globalAlpha = .95;
    for (let k = 0; k < reps; k++) { const base = x + (k * c.size - c.off) * zoom; if (base > w || base + c.size * zoom < 0) continue; for (const n of c.notes) { if (n.b >= c.size && c.loop) continue; const q = base + n.b * zoom, ry = keys ? keys.indexOf(n.p) : n.p - lo; g.fillRect(q, y + h - (ry + 1) * rh + .5, keys ? Math.max(1.5, Math.min(3.5, zoom * .16)) : Math.max(1.5, n.d * zoom - .7), Math.max(1.5, Math.min(rh - .6, 5))); } }
    g.globalAlpha = 1;
  }
  wave(c, x, y, h, color) {
    const { g, zoom, w } = this, src = this.song.sources.get(c.sourceId); if (!src) return;
    const p = peaks(src), sr = src.buffer.sampleRate, ratio = stretchOf(this.song, c), perBeat = this.song.spb / ratio * sr / 256, mid = y + h / 2, n = p.length, k = 10 ** (c.gain / 20), from = Math.max(0, Math.floor(-x)), to = Math.min(c.len * zoom, w - x);
    g.fillStyle = color; g.beginPath(); g.moveTo(x + from, mid); const top = [], step = 1;
    for (let i = from; i <= to; i += step) { let b = c.off + i / zoom, e = c.off + (i + step) / zoom; if (c.loop) { const f = Math.floor(b / c.size) * c.size; b -= f; e -= f; } let a = Math.floor(b * perBeat), z = Math.max(a + 1, Math.ceil(e * perBeat)); if (c.reverse) { const t0 = n - z; z = n - a; a = t0; } let v = 0; for (let j = Math.max(0, a); j < z && j < n; j++) if (p[j] > v) v = p[j]; const q = Math.max(.6, Math.min(1, v * k) * h / 2); top.push(q); g.lineTo(x + i, mid - q); }
    for (let i = top.length - 1; i >= 0; i--) g.lineTo(x + from + i * step, mid + top[i]); g.fill();
  }
  liveClip(r) {
    const { g, zoom } = this, l = this.live, x = this.x(l.start), wd = Math.max(2, (l.end - l.start) * zoom), y = r.y + 3, h = TRACK - 7; g.fillStyle = 'rgba(224,49,49,.2)'; round(g, x, y, wd, h, 6); g.fill(); g.strokeStyle = '#e03131'; g.stroke(); g.fillStyle = '#e03131';
    if (l.peaks) for (let i = 0; i < l.peaks.length; i++) { const q = x + l.peaks[i][0] * zoom, v = Math.max(1, Math.min(1, l.peaks[i][1]) * (h - 8)); if (q < -2 || q > this.w) continue; g.fillRect(q, y + h / 2 - v / 2, 1.5, v); }
    for (const n of l.notes || []) g.fillRect(x + n.b * zoom, y + h - 6 - (n.p % 24) * 2, Math.max(2, n.d * zoom), 3);
  }
  laneY(r, v) { const L = LANES[r.tr.lane]; return r.y + TRACK + 6 + (1 - (v - L.min) / (L.max - L.min)) * (LANE - 13); }
  lane(r) {
    const { g, w, col } = this, L = LANES[r.tr.lane], pts = r.tr.auto[r.tr.lane]; g.strokeStyle = r.tr.color; g.lineWidth = 1.6; g.beginPath();
    if (!pts.length) { g.setLineDash([4, 4]); g.moveTo(0, this.laneY(r, L.def)); g.lineTo(w, this.laneY(r, L.def)); g.stroke(); g.setLineDash([]); } else {
      g.moveTo(0, this.laneY(r, pts[0].v)); for (const p of pts) g.lineTo(this.x(p.b), this.laneY(r, p.v)); g.lineTo(w, this.laneY(r, pts.at(-1).v)); g.stroke();
      for (const p of pts) { g.beginPath(); g.arc(this.x(p.b), this.laneY(r, p.v), 4, 0, 7); g.fillStyle = col.bg; g.fill(); g.stroke(); }
    }
    g.lineWidth = 1;
  }

  // ─── Pointer ───────────────────────────────────────────────────────────────

  hit(px, py) {
    const s = this.song, beat = this.beat(px);
    if (py < SEC) { const sec = s.sections.find(q => beat >= q.start && beat < q.start + q.len); return sec ? { type: 'section', sec, beat } : { type: 'addSection', beat: Math.floor(beat / s.beatsPerBar) * s.beatsPerBar }; }
    if (py < TOP) { if (s.loop.e > s.loop.s && py < SEC + 12) { if (Math.abs(this.x(s.loop.e) - px) < 6) return { type: 'loopE', beat }; if (Math.abs(this.x(s.loop.s) - px) < 6) return { type: 'loopS', beat }; } return { type: 'ruler', beat }; }
    const r = this.rowAt(py); if (!r) return { type: 'none', beat };
    const y = py + this.Y - TOP - r.y;
    if (y >= TRACK) { const pts = r.tr.auto[r.tr.lane], p = pts.find(q => Math.abs(this.x(q.b) - px) < 8 && Math.abs(this.laneY(r, q.v) - (py + this.Y - TOP)) < 9); return { type: 'lane', r, p, beat }; }
    const c = s.clips.filter(q => q.trackId === r.tr.id && beat >= q.start - 3 / this.zoom && beat <= q.start + q.len + 3 / this.zoom).sort((a, b) => Math.abs(a.start + a.len / 2 - beat) - Math.abs(b.start + b.len / 2 - beat))[0];
    if (!c) return { type: 'empty', r, beat };
    const x = this.x(c.start), wd = c.len * this.zoom, edge = Math.min(8, wd / 4);
    if (c.type === 'audio' && s.sel.includes(c.id) && wd > 40 && Math.abs(y - 3 - HEAD - 5) < 8) { const k = this.zoom / s.spb; if (Math.abs(clamp(x + c.fadeIn * k, x + 6, x + wd - 6) - px) < 8) return { type: 'fadeIn', r, c, beat }; if (Math.abs(clamp(x + wd - c.fadeOut * k, x + 6, x + wd - 6) - px) < 8) return { type: 'fadeOut', r, c, beat }; }
    if (px > x + wd - edge) return { type: 'right', r, c, beat }; if (px < x + edge) return { type: 'left', r, c, beat };
    return { type: 'clip', r, c, beat };
  }
  cursor(h) { if (state.tool === 'cut' && ['clip', 'left', 'right'].includes(h.type)) return 'col-resize'; return { left: 'w-resize', right: 'e-resize', loopE: 'ew-resize', loopS: 'ew-resize', clip: 'grab', section: 'pointer', addSection: 'pointer', fadeIn: 'pointer', fadeOut: 'pointer', lane: h.p ? 'move' : 'copy', ruler: 'text' }[h.type] || 'default'; }

  bindPointer() {
    const cv = this.canvas, pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointermove', e => { if (this.drag || !this.song) return; const h = this.hit(...pos(e)); cv.style.cursor = this.cursor(h); const was = this.hover?.type === 'addSection'; this.hover = h; if (h.type === 'addSection' || was) this.draw(); });
    cv.addEventListener('pointerleave', () => { if (this.hover) { this.hover = null; this.draw(); } });
    // On a touch screen a finger scrolls, unless it is on something that is already selected
    cv.addEventListener('touchstart', e => { if (!this.song || e.touches.length > 1) return; const q = e.touches[0], h = this.hit(...pos(q)); if ((h.c && this.song.sel.includes(h.c.id)) || ['ruler', 'loopE', 'loopS'].includes(h.type) || h.p) e.preventDefault(); }, { passive: false });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); const h = this.hit(...pos(e)), s = this.song; if (h.c) { if (!s.sel.includes(h.c.id)) s.select([h.c.id]); showMenu(this.actions.clipMenu(h.c, h.beat), e.clientX, e.clientY); } else if (h.type === 'section') showMenu(this.actions.sectionMenu(h.sec), e.clientX, e.clientY); else if (h.r) { s.selectTrack(h.r.tr.id); showMenu(this.actions.emptyMenu(h.r.tr, this.snapDown(h.beat)), e.clientX, e.clientY); } });
    cv.addEventListener('dblclick', e => {
      const h = this.hit(...pos(e)), s = this.song; if (state.tool === 'cut') return;
      if (h.c) emit('opendock', 'edit'); else if (h.type === 'empty') { if (h.r.tr.kind === 'audio') this.actions.importAudio(h.r.tr.id, this.snapDown(h.beat)); else this.actions.newClip(h.r.tr.id, this.snapDown(h.beat)); } else if (h.type === 'section') this.actions.renameSection(h.sec); else if (h.p) s.change('Remove automation point', () => { const tr = s.trackById(h.r.tr.id), L = tr.auto[tr.lane]; L.splice(L.findIndex(q => Math.abs(q.b - h.p.b) < 1e-6), 1); });
    });
    cv.addEventListener('pointerdown', e => { if (e.button || !this.song) return; cv.focus({ preventScroll: true }); this.down(e, pos); });
  }
  snapDown(b) { const g = this.song.beatsPerBar; return Math.max(0, Math.floor(b / g + 1e-6) * g); }

  /** Follows a drag until it ends. move(event, dx, dy) runs once the pointer has moved a little. */
  track(e, move, end, { slop = 4 } = {}) {
    const x0 = e.clientX, y0 = e.clientY, id = e.pointerId; let moved = false; this.drag = true; this.held = true;
    try { this.canvas.setPointerCapture(id); } catch { /* synthetic */ }
    const mv = ev => { if (ev.pointerId !== id) return; if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < slop) return; moved = true; const r = this.canvas.getBoundingClientRect(); if (ev.clientX > r.right - 24) this.scroller.scrollLeft += 9; else if (ev.clientX < r.left + 14 && this.X > 0) this.scroller.scrollLeft -= 9; move(ev); };
    const up = ev => { if (ev.pointerId !== id) return; for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', cancel]]) this.canvas.removeEventListener(n, f); this.drag = this.held = false; end?.(ev, moved, false); };
    const cancel = ev => { if (ev.pointerId !== id) return; for (const [n, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', cancel]]) this.canvas.removeEventListener(n, f); this.drag = this.held = false; end?.(ev, moved, true); };
    this.canvas.addEventListener('pointermove', mv); this.canvas.addEventListener('pointerup', up); this.canvas.addEventListener('pointercancel', cancel);
  }

  down(e, pos) {
    const s = this.song, [px, py] = pos(e), h = this.hit(px, py), touch = e.pointerType === 'touch', bar = s.beatsPerBar;
    if (h.type === 'section' || h.type === 'addSection') { this.track(e, () => {}, (ev, moved, off) => { if (moved || off) return; if (h.type === 'section') showMenu(this.actions.sectionMenu(h.sec), e.clientX, e.clientY + 8); else this.actions.addSection(h.beat); }, { slop: 6 }); return; }
    if (h.type === 'ruler') {
      // Click: jump there. Drag: loop that range.
      const a = Math.floor(h.beat / bar) * bar; let before = null;
      this.track(e, ev => { before ||= s.snapshot(); const b = this.beat(pos(ev)[0]), lo = Math.min(a, Math.floor(b / bar) * bar), hi = Math.max(a + bar, Math.ceil(b / bar) * bar); s.loop = { on: true, s: Math.max(0, lo), e: hi }; this.draw(); }, (ev, moved, off) => { if (off) return; if (!moved) this.player.seek(Math.max(0, this.snap(h.beat, e))); else { s.commit('Set loop', before); this.player.refresh({ notes: false }); emit('loopchange'); } }, { slop: 7 }); return;
    }
    if (h.type === 'loopE' || h.type === 'loopS') { const before = s.snapshot(); this.track(e, ev => { const b = Math.max(0, this.snap(this.beat(pos(ev)[0]), ev)), g = this.grid || .25; if (h.type === 'loopE') s.loop.e = Math.max(s.loop.s + g, b); else s.loop.s = Math.min(s.loop.e - g, b); this.draw(); }, () => { s.commit('Set loop', before); this.player.refresh({ notes: false }); }); return; }
    if (h.type === 'lane') return this.laneDrag(e, h, pos);
    if (h.type === 'none') { if (!e.shiftKey) s.select([]); return; }
    if (h.type === 'empty') {
      if (touch) { this.track(e, () => {}, (ev, moved, off) => { if (!moved && !off) { s.sel = []; s.trackId = h.r.tr.id; s.touch('select'); } }); return; }
      const keep = e.shiftKey ? [...s.sel] : [], y0 = py + this.Y - TOP; if (!e.shiftKey) s.sel = []; s.trackId = h.r.tr.id; s.touch('select');
      this.band = null; const x0 = px + this.X;
      this.track(e, ev => {
        const [x, y] = pos(ev); this.band = { x0, y0, x1: x + this.X, y1: y + this.Y - TOP }; const { x1, y1 } = this.band, b0 = Math.min(x0, x1) / this.zoom, b1 = Math.max(x0, x1) / this.zoom, rows = this.rows().filter(r => r.y < Math.max(y0, y1) && r.y + TRACK > Math.min(y0, y1)).map(r => r.tr.id);
        s.sel = [...new Set([...keep, ...s.clips.filter(c => rows.includes(c.trackId) && c.start < b1 && c.start + c.len > b0).map(c => c.id)])]; this.draw();
      }, () => { if (this.band) { this.band = null; s.touch('select'); } }); return;
    }
    // On a clip
    const c = h.c; if (touch && !s.sel.includes(c.id)) { this.track(e, () => {}, (ev, moved, off) => { if (!moved && !off) { if (state.tool === 'cut') this.actions.cutAt([c.id], this.snap(h.beat, e)); else s.select([c.id]); } }); return; }
    if (state.tool === 'cut') { this.actions.cutAt([c.id], this.snap(h.beat, e)); return; }
    const was = s.sel.includes(c.id); if (e.shiftKey || (e.metaKey || e.ctrlKey)) { s.sel = was ? s.sel.filter(i => i !== c.id) : [...s.sel, c.id]; s.trackId = c.trackId; s.touch('select'); if (was) return; } else if (!was) s.select([c.id]); else if (s.trackId !== c.trackId) s.selectTrack(c.trackId);
    if (h.type === 'fadeIn' || h.type === 'fadeOut') { const before = s.snapshot(); this.track(e, ev => { const q = s.clipById(c.id), b = this.beat(pos(ev)[0]), total = q.len * s.spb; if (h.type === 'fadeIn') q.fadeIn = clamp((b - q.start) * s.spb, 0, total - q.fadeOut); else q.fadeOut = clamp((q.start + q.len - b) * s.spb, 0, total - q.fadeIn); s.live(); }, () => s.commit('Change fade', before), { slop: 2 }); return; }
    if (h.type === 'left' || h.type === 'right') return this.trim(e, h, pos);
    this.move(e, h, pos, was);
  }

  move(e, h, pos, was) {
    const s = this.song; let before = null, ids = null, base = null; const copy = e.altKey, main = h.c.start;
    this.track(e, ev => {
      if (!before) { before = s.snapshot(); let list = s.selected; if (copy) { list = list.map(c => s.copyClip(c)); s.clips.push(...list); s.sel = list.map(c => c.id); } ids = list.map(c => c.id); base = list.map(c => ({ id: c.id, start: c.start, tr: s.tracks.findIndex(q => q.id === c.trackId) })); this.canvas.style.cursor = 'grabbing'; }
      const [x, y] = pos(ev), first = Math.min(...base.map(b => b.start)); let d = this.beat(x) - h.beat; const to = this.snap(main + d, ev); d = Math.max(-first, to - main);
      const row = this.rowAt(clamp(y, TOP + 1, 1e5)), from = s.tracks.findIndex(q => q.id === h.r.tr.id); let k = row ? s.tracks.indexOf(s.trackById(row.tr.id)) - from : 0;
      // Clips only go onto tracks of the same kind
      if (k && !base.every(b => { const a = s.tracks[b.tr], z = s.tracks[b.tr + k]; return z && a.kind === z.kind; })) k = this.lastK || 0; this.lastK = k;
      for (const b of base) { const c = s.clipById(b.id); c.start = b.start + d; c.trackId = s.tracks[b.tr + k].id; }
      s.trackId = s.clipById(ids[0]).trackId; s.live();
    }, (ev, moved) => {
      this.lastK = 0;
      if (!moved) { if (was && s.sel.length > 1 && !e.shiftKey && !e.metaKey && !e.ctrlKey) s.select([h.c.id]); return; }
      s.makeRoom(ids); s.commit(copy ? 'Duplicate clips' : 'Move clips', before);
    });
  }

  trim(e, h, pos) {
    const s = this.song, before = s.snapshot(), base = s.selected.map(c => ({ id: c.id, start: c.start, len: c.len, off: c.off })), g = this.grid || .05, edge = h.type === 'right' ? h.c.start + h.c.len : h.c.start;
    this.track(e, ev => {
      const b = this.snap(this.beat(pos(ev)[0]), ev), d = b - edge;
      for (const o of base) {
        const c = s.clipById(o.id), max = c.loop ? Infinity : c.size - o.off, min = Math.min(g, o.len);
        if (h.type === 'right') c.len = clamp(o.len + d, min, Math.max(min, max)); else { let k = clamp(d, -o.start, o.len - min); if (!c.loop) k = Math.max(k, -o.off); c.start = o.start + k; c.len = o.len - k; c.off = c.loop ? mod(o.off + k, c.size) : o.off + k; }
      }
      s.live();
    }, (ev, moved) => { if (moved) { s.makeRoom(base.map(b => b.id)); s.commit('Change length', before); } }, { slop: 2 });
  }

  laneDrag(e, h, pos) {
    const s = this.song, tr = h.r.tr, key = tr.lane, L = LANES[key], before = s.snapshot(), val = py => { const y = py + this.Y - TOP - h.r.y - TRACK - 6; let v = L.max - y / (LANE - 13) * (L.max - L.min); if (key === 'pan' && Math.abs(v) < .06) v = 0; return clamp(v, L.min, L.max); };
    if (s.trackId !== tr.id) s.selectTrack(tr.id);
    let p = h.p; if (e.altKey && p) { s.change('Remove automation point', () => { tr.auto[key] = tr.auto[key].filter(q => q !== p); }); return; }
    if (!p) { p = { b: Math.max(0, this.snap(h.beat, e)), v: val(pos(e)[1]) }; tr.auto[key].push(p); tr.auto[key].sort((a, b) => a.b - b.b); s.live(); }
    this.track(e, ev => { const [x, y] = pos(ev), i = tr.auto[key].indexOf(p), lo = tr.auto[key][i - 1]?.b ?? 0, hi = tr.auto[key][i + 1]?.b ?? Infinity; p.b = clamp(this.snap(this.beat(x), ev), lo, hi); p.v = val(y); s.live(); }, () => s.commit('Change automation', before), { slop: 2 });
  }

  bindWheel() {
    this.scroller.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); const r = this.canvas.getBoundingClientRect(); this.setZoom(this.zoom * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0045)), e.clientX - r.left); }, { passive: false });
    let two = null; const dist = e => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    this.scroller.addEventListener('touchstart', e => { if (e.touches.length === 2) two = { d: dist(e), z: this.zoom }; }, { passive: true });
    this.scroller.addEventListener('touchmove', e => { if (two && e.touches.length === 2) { e.preventDefault(); const r = this.canvas.getBoundingClientRect(); this.setZoom(two.z * dist(e) / two.d, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left); } }, { passive: false });
    this.scroller.addEventListener('touchend', () => { two = null; });
  }

  // ─── Dropping loops and files ──────────────────────────────────────────────

  /** Where something dropped at this place of the window would land. fits(track) says whether it may go on a track. */
  target(cx, cy, len, fits) {
    const r = this.canvas.getBoundingClientRect(); if (cx < r.left - 40 || cx > r.right || cy < r.top || cy > r.bottom || !this.song) return null;
    const row = this.rowAt(Math.max(TOP + 1, cy - r.top)), bar = this.song.beatsPerBar, start = Math.max(0, Math.round((this.beat(cx - r.left) - Math.min(1, len / 4)) / bar) * bar);
    return { trackId: row && fits(row.tr) ? row.tr.id : null, start, len };
  }
  setGhost(g) { this.ghost = g; this.draw(); }

  /** A small picture of the arrangement, for the start screen. */
  thumb(w = 260, h = 130) {
    const s = this.song, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), end = Math.max(s.end, s.beatsPerBar), rh = Math.min(20, (h - 12) / Math.max(1, s.tracks.length)); g.fillStyle = '#faf5ff'; g.fillRect(0, 0, w, h);
    s.tracks.forEach((tr, i) => { for (const q of s.clips) if (q.trackId === tr.id) { g.fillStyle = tr.color; g.globalAlpha = q.mute ? .3 : .9; round(g, 6 + q.start / end * (w - 12), 6 + i * rh, Math.max(2, q.len / end * (w - 12) - 1), rh - 3, 3); g.fill(); } });
    return c.toDataURL('image/png');
  }
}

/** The volume slider: most of its way covers −30 to +6 dB. */
export const volPos = db => (db <= -60 ? 0 : clamp(((db + 60) / 66) ** 2.2, 0, 1));
export const posVol = p => (p <= .001 ? -60 : Math.round((p ** (1 / 2.2) * 66 - 60) * 10) / 10);

const SEC_COLORS = ['#7c3aed', '#db2777', '#0284c7', '#059669', '#d97706', '#dc2626', '#4f46e5', '#0d9488'];
/** Sections with the same name have the same colour. */
export function sectionColor(name) { let n = 0; for (const ch of name.replace(/\s*\d+$/, '')) n = (n * 31 + ch.charCodeAt(0)) >>> 0; return SEC_COLORS[n % SEC_COLORS.length]; }

export function round(g, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); g.beginPath(); g.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, r)); }
