// timeline.js
// The area below the canvas: transport buttons, the layer timeline with keyframes, and the frame strip.

import { state, on, emit, prefs, afterRelease, DRAW_TOOLS } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { PROPS, EASINGS, roundTime } from './anim.js';
import { frameAt, totalOf, isOn } from './render.js';
import * as ops from './ops.js';

const LOGOS = { text: 'textT', shape: 'shapes', image: 'image', frames: 'film' };
export const clock = ms => { const s = Math.max(0, ms) / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };

export class Dock {
  constructor(root, viewer, actions) {
    Object.assign(this, { root, viewer, actions, doc: null, open: new Set(), zoom: 1 });
    this.head = el('div.dk-head'); this.body = el('div.dk-body');
    this.grip = el('div.dk-grip', { 'aria-hidden': 'true' });
    root.append(this.grip, this.head, this.body);
    const h = prefs('dockHeight');
    if (h) root.style.setProperty('--dock-h', `${h}px`);
    this.grip.addEventListener('pointerdown', e => {
      e.preventDefault();
      const y = e.clientY, start = root.getBoundingClientRect().height;
      drag(ev => { root.style.setProperty('--dock-h', `${Math.max(110, Math.min(innerHeight * 0.6, start + y - ev.clientY))}px`); }, () => prefs('dockHeight', Math.round(root.getBoundingClientRect().height)));
    });
    new ResizeObserver(() => { if (this.doc && state.dock === 'timeline') this.layoutTimeline(); }).observe(this.body);
    on('play', () => this.renderHead());
    on('dock', () => this.render());
    on('onion', () => this.renderHead());
    on('record', () => this.renderHead());
  }

  setDoc(doc) {
    if (this.doc) { this.doc.removeEventListener('change', this.onDoc); this.doc.removeEventListener('time', this.onTime); }
    this.doc = doc; this.zoom = 1; this.sig = '';
    this.root.hidden = !doc;
    if (!doc) return;
    this.onDoc = e => { if (e.detail?.text) return; this.frame ||= requestAnimationFrame(() => { this.frame = 0; afterRelease(this.root, () => { if (this.doc) this.renderBody(); }); }); };
    this.onTime = () => this.time();
    doc.addEventListener('change', this.onDoc); doc.addEventListener('time', this.onTime);
    this.show(doc.strip && doc.s.layers.length === 1 ? 'frames' : 'timeline');
  }
  show(kind) { state.dock = kind; this.sig = ''; this.render(); }
  render() { if (!this.doc) return; this.renderHead(); this.renderBody(); }

  // ─── Transport ───
  renderHead() {
    const { doc, viewer, actions } = this;
    if (!doc) return;
    const b = (ic, tip, key, run, cls = '') => el(`button.icon-btn.sm${cls}`, { 'data-tip': tip, 'data-key': key, 'aria-label': t(tip), html: icon(ic, 16), onclick: run });
    const tab = (id, label) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(state.dock === id), class: state.dock === id ? 'on' : '', onclick: () => this.show(id) }, t(label));
    this.clockEl = el('span.dk-time');
    this.head.replaceChildren(
      el('div.tabs-seg.dk-tabs', { role: 'tablist' }, tab('timeline', 'Timeline'), tab('frames', 'Frames')),
      el('div.dk-play',
        b('skipStart', 'To the start', 'Home', () => { viewer.stop(); doc.seek(0); }),
        b('stepBack', 'Previous frame', ',', () => actions.stepFrame(-1)),
        el('button.dk-go', { 'data-tip': state.playing ? 'Pause' : 'Play', 'data-key': 'Space', 'aria-label': t(state.playing ? 'Pause' : 'Play'), html: icon(state.playing ? 'pause' : 'play', 18), onclick: () => viewer.toggle() }),
        b('stepFwd', 'Next frame', '.', () => actions.stepFrame(1)),
        b('skipEnd', 'To the end', 'End', () => { viewer.stop(); doc.seek(doc.s.dur); })),
      this.clockEl,
      ...(state.dock === 'timeline' ? [
        el(`button.btn.sm.dk-rec${state.record ? '.on' : ''}`, { 'data-tip': 'While this is on, every move, size or colour change is stored at the playhead', 'aria-pressed': String(state.record), onclick: () => { state.record = !state.record; emit('record'); } }, el('span', { html: icon('diamondFill', 13) }), el('span.dk-l', t('Record movement'))),
        el('div.grow'),
        el('div.dk-zoom', b('zoomOut', 'Zoom out of the timeline', null, () => this.setZoom(this.zoom / 1.5)), b('zoomIn', 'Zoom into the timeline', null, () => this.setZoom(this.zoom * 1.5))),
      ] : this.frameTools(b)));
    this.time();
  }

  frameTools(b) {
    const { doc, actions } = this, has = !!doc.strip, off = n => { n.disabled = !has; return n; };
    const more = el('button.btn.sm', { 'data-menu-trigger': '', disabled: !has, onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(actions.frameItems(), r.right, r.top - 330, { align: 'right' }); } }, t('More'), el('span', { html: icon('chevronDown', 12) }));
    return [
      el('div.tb-sep'),
      off(b('framePlus', 'New empty frame', 'N', () => ops.addFrame(doc))), off(b('duplicate', 'Duplicate frame', 'Mod+D', () => ops.addFrame(doc, { copy: true }))),
      off(b('image', 'Add pictures as frames', null, () => actions.framePictures())), off(b('trash', 'Delete frames', 'Delete', () => ops.deleteFrames(doc))),
      el('div.tb-sep'),
      off(b('timer', 'Frame duration', null, () => actions.frameDelay())), off(b('reverse', 'Reverse', null, () => ops.reverseFrames(doc))), off(b('boomerang', 'Boomerang: play forwards and back', null, () => ops.boomerang(doc))),
      off(b('onion', 'Show the frames before and after while drawing', 'O', () => { state.onion = !state.onion; prefs('onion', state.onion); emit('onion'); this.viewer.draw(); }, state.onion ? '.on' : '')),
      more, el('div.grow'),
    ];
  }

  time() {
    const { doc } = this;
    if (!doc) return;
    if (this.clockEl) this.clockEl.textContent = `${clock(doc.t)} / ${clock(doc.s.dur)}`;
    if (this.playhead && state.dock === 'timeline') { this.playhead.style.transform = `translateX(${this.x(doc.t)}px)`; if (state.playing) this.follow(); }
    if (state.dock === 'frames') this.markFrame();
  }

  renderBody() { if (state.dock === 'frames') this.renderFrames(); else this.renderTimeline(); this.time(); }

  // ─── Timeline ───
  get nameW() { return document.body.classList.contains('mobile') ? 104 : 190; }
  x(ms) { return ms * this.scale; }
  layoutTimeline() { const w = this.body.clientWidth; if (w && Math.abs(w - (this.lastW || 0)) > 1) this.renderTimeline(); }
  setZoom(z) { this.zoom = Math.max(1, Math.min(60, z)); this.renderTimeline(); this.time(); this.follow(true); }
  follow(center = false) {
    const s = this.scroller, w = s?.clientWidth - this.nameW;
    if (!s || this.zoom <= 1) return;
    const x = this.x(this.doc.t);
    if (center || x < s.scrollLeft || x > s.scrollLeft + w - 20) s.scrollLeft = Math.max(0, x - (center ? w / 2 : 30));
  }

  renderTimeline() {
    const { doc, body } = this, { s } = doc, old = this.scroller;
    this.lastW = body.clientWidth;
    this.scale = Math.max(0.0001, (body.clientWidth - this.nameW - 26) / s.dur * this.zoom);
    const W = this.x(s.dur), rows = [];
    for (const l of [...s.layers].reverse()) {
      rows.push(this.layerRow(l, W));
      const keyed = PROPS.filter(([k]) => l.keys[k]?.length);
      if (keyed.length && (doc.sel.includes(l.id) || this.open.has(l.id))) for (const [k, name] of keyed) rows.push(this.keyRow(l, k, name, W));
    }
    this.playhead = el('div.tl-head', el('div.tl-knob'));
    const inner = el('div.tl-inner', { style: { width: `${this.nameW + W + 26}px`, '--name-w': `${this.nameW}px` } }, this.ruler(W), ...rows, s.layers.length ? null : el('div.tl-empty', t('Add text, a shape, a picture or a drawing from the panel on the left.')), el('div.tl-over', { style: { left: `${this.nameW}px` } }, this.playhead));
    const scroller = el('div.tl', inner);
    if (old) scroller.scrollLeft = old.scrollLeft;
    const pos = old && [old.scrollLeft, old.scrollTop];
    this.scroller = scroller;
    body.replaceChildren(scroller);
    if (pos) { scroller.scrollLeft = pos[0]; scroller.scrollTop = pos[1]; }
    scroller.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.005)); }, { passive: false });
    scroller.addEventListener('pointerdown', e => { if (e.target === scroller || e.target === inner) doc.select([]); });
    this.playhead.style.transform = `translateX(${this.x(doc.t)}px)`;
    this.playhead.firstChild.addEventListener('pointerdown', e => this.scrub(e));
  }

  ruler(W) {
    const step = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 30000, 60000, 300000].find(v => v * this.scale > 52) || 6e5, ticks = [];
    for (let v = 0; v <= this.doc.s.dur + 1; v += step) ticks.push(el('span.tl-tick', { style: { left: `${this.x(v)}px` } }, v >= 60000 ? clock(v).replace(/\.00$/, '') : `${+(v / 1000).toFixed(2)} s`));
    const r = el('div.tl-ruler', { style: { width: `${W + 26}px` } }, ...ticks);
    r.addEventListener('pointerdown', e => this.scrub(e));
    return el('div.tl-row.tl-top', el('div.tl-name', el('span', t('Layers'))), r);
  }
  scrub(e) {
    if (e.button) return;
    e.preventDefault();
    const { doc, viewer } = this, left = () => this.scroller.getBoundingClientRect().left + this.nameW - this.scroller.scrollLeft;
    viewer.stop();
    const set = ev => doc.seek(this.snapTime((ev.clientX - left()) / this.scale, ev, null));
    set(e); drag(set);
  }
  /** Times that things snap to: frames, the playhead, and the ends of other layers. */
  snapTime(ms, e, skip) {
    const { doc } = this, reach = 6 / this.scale;
    if (e.ctrlKey || e.metaKey) return ms;
    const marks = [0, doc.s.dur, ...(skip ? [doc.t] : []), ...doc.s.layers.filter(l => l.id !== skip).flatMap(l => [l.start, l.end]), ...(!skip ? doc.selected.flatMap(l => Object.values(l.keys).flat().map(k => l.start + k.t)) : [])];
    const near = marks.reduce((b, m) => (Math.abs(m - ms) < Math.abs(b - ms) ? m : b), Infinity);
    if (Math.abs(near - ms) < reach) return near;
    const f = 1000 / doc.s.fps;
    return Math.round(ms / f) * f;
  }

  layerRow(l, W) {
    const { doc } = this, sel = doc.sel.includes(l.id), flip = (key, label) => e => { e.stopPropagation(); doc.change(label, s => { const q = s.layers.find(x => x.id === l.id); q[key] = !q[key]; }); };
    const name = el(`div.tl-name${sel ? '.chosen' : ''}${l.visible ? '' : '.off'}`,
      el('button.tl-tog', { 'data-tip': l.visible ? 'Hide' : 'Show', 'aria-label': t(l.visible ? 'Hide' : 'Show'), html: icon(l.visible ? 'eye' : 'eyeOff', 14), onclick: flip('visible', 'Show or hide') }),
      el('span.tl-ic', { html: icon(LOGOS[l.type], 14) }), el('span.tl-t', ops.layerName(l)),
      el(`button.tl-tog.lock${l.locked ? '.on' : ''}`, { 'data-tip': l.locked ? 'Unlock' : 'Lock', 'aria-label': t(l.locked ? 'Unlock' : 'Lock'), html: icon(l.locked ? 'lock' : 'unlock', 13), onclick: flip('locked', 'Lock or unlock') }));
    const pick = e => { if (e.shiftKey || e.ctrlKey || e.metaKey) doc.select(sel ? doc.sel.filter(i => i !== l.id) : [...doc.sel, l.id]); else if (!sel || doc.sel.length > 1) doc.select(l.id); };
    name.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button')) return; pick(e); this.dragOrder(e, l); });
    name.addEventListener('dblclick', e => { if (!e.target.closest('button')) void this.actions.rename(l); });
    const x = this.x(l.start), w = Math.max(4, this.x(l.end) - x), a = l.anim;
    const bar = el(`div.tl-bar.k-${l.type}${sel ? '.chosen' : ''}${l.locked ? '.locked' : ''}${l.visible ? '' : '.off'}`, { style: { left: `${x}px`, width: `${w}px` } },
      a.in ? el('i.tl-in', { style: { width: `${Math.min(w, this.x(a.in.dur))}px` } }) : null, a.out ? el('i.tl-out', { style: { width: `${Math.min(w, this.x(a.out.dur))}px` } }) : null,
      a.loop && this.x(roundTime(l)) > 5 ? el('i.tl-loop', { style: { backgroundSize: `${this.x(roundTime(l))}px 100%` } }) : null,
      l.type === 'frames' && this.x(totalOf(l)) / l.frames.length > 4 ? this.frameTicks(l, w) : null,
      el('span.tl-label', ops.layerName(l)), el('b.tl-edge.l'), el('b.tl-edge.r'));
    bar.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.stopPropagation(); pick(e);
      if (l.locked) return;
      const side = e.target.classList.contains('tl-edge') ? (e.target.classList.contains('l') ? 'start' : 'end') : null, sx = e.clientX, from = doc.selected.map(q => ({ id: q.id, start: q.start, end: q.end })), me = { start: l.start, end: l.end };
      let moved = false;
      drag(ev => {
        const d = (ev.clientX - sx) / this.scale;
        if (!moved && Math.abs(ev.clientX - sx) < 3) return;
        if (!moved) { moved = true; doc.begin(); }
        const { dur } = doc.s, min = 1000 / doc.s.fps;
        if (side) {
          const q = doc.layer(l.id), v = this.snapTime(me[side] + d, ev, l.id);
          if (side === 'start') { const to = Math.max(0, Math.min(q.end - min, v)), by = to - q.start; q.start = to; for (const k of Object.values(q.keys)) for (const f of k) f.t -= by; } else q.end = Math.max(q.start + min, Math.min(dur, v));
        } else {
          let by = this.snapTime(me.start + d, ev, l.id) - me.start;
          const end = this.snapTime(me.end + d, ev, l.id) - me.end;
          if (Math.abs(me.start + by) > 1 && Math.abs(end - d) < Math.abs(by - d)) by = end;
          by = Math.max(-Math.min(...from.map(f => f.start)), Math.min(by, dur - Math.max(...from.map(f => f.end))));
          for (const f of from) { const q = doc.layer(f.id); if (q && !q.locked) { q.start = f.start + by; q.end = f.end + by; } }
        }
        doc.changed({ live: true });
      }, () => { if (moved) doc.commit(side ? 'Trim layer' : 'Move in time'); });
    });
    const open = e => { e.preventDefault(); if (!doc.sel.includes(l.id)) doc.select(l.id); showMenu(this.actions.layerItems(), e.clientX, e.clientY); };
    bar.addEventListener('contextmenu', open); name.addEventListener('contextmenu', open);
    bar.addEventListener('dblclick', () => { if (l.type === 'frames') this.show('frames'); else if (l.type === 'text') this.viewer.editText(doc.layer(l.id)); });
    const track = el('div.tl-track', { style: { width: `${W + 26}px` } }, bar);
    track.addEventListener('pointerdown', e => { if (e.target === track) { doc.select([]); this.scrub(e); } });
    return el('div.tl-row', { dataset: { layer: l.id } }, name, track);
  }
  frameTicks(l, w) { const c = document.createElement('canvas'); c.width = Math.min(4000, Math.round(w)); c.height = 1; c.className = 'tl-frames'; const x = c.getContext('2d'), k = c.width / w; x.fillStyle = 'rgba(255,255,255,.55)'; for (let at = 0; at < l.end - l.start; at += Math.max(20, totalOf(l))) { let n = at; for (const f of l.frames) { n += f.delay; x.fillRect(this.x(n) * k, 0, 1, 1); } if (l.once) break; } return c; }

  dragOrder(e, l) {
    const { doc } = this, y = e.clientY;
    let to = null, mark = null;
    drag(ev => {
      if (!mark && Math.abs(ev.clientY - y) < 5) return;
      mark ||= this.scroller.firstChild.appendChild(el('div.tl-mark'));
      const rows = [...this.scroller.querySelectorAll('.tl-row[data-layer]')], r = rows.find(n => ev.clientY < n.getBoundingClientRect().bottom) || rows.at(-1), b = r.getBoundingClientRect(), low = ev.clientY > b.top + b.height / 2;
      to = { id: r.dataset.layer, low };
      mark.style.top = `${(low ? b.bottom : b.top) - this.scroller.firstChild.getBoundingClientRect().top - 1}px`;
    }, () => {
      mark?.remove();
      if (!to || to.id === l.id) return;
      doc.change('Change order', s => { const a = s.layers, [q] = a.splice(a.findIndex(x => x.id === l.id), 1), i = a.findIndex(x => x.id === to.id); a.splice(to.low ? i : i + 1, 0, q); });
    });
  }

  keyRow(l, prop, name, W) {
    const { doc } = this, track = el('div.tl-track', { style: { width: `${W + 26}px` } }), list = l.keys[prop];
    list.forEach((k, i) => {
      const x = this.x(l.start + k.t), next = list[i + 1];
      if (next) track.append(el('i.tl-seg', { style: { left: `${x}px`, width: `${this.x(next.t - k.t)}px` } }));
      const on_ = doc.key && doc.key.layer === l.id && doc.key.prop === prop && Math.abs(doc.key.t - k.t) < 1;
      const d = el(`button.tl-key${on_ ? '.on' : ''}`, { style: { left: `${x}px` }, 'aria-label': `${t(name)} ${clock(l.start + k.t)}`, title: `${t(name)} · ${clock(l.start + k.t)} · ${t(EASINGS.find(q => q[0] === k.e)?.[1] || 'Smooth')}` });
      d.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.stopPropagation(); e.preventDefault();
        this.viewer.stop(); doc.key = { layer: l.id, prop, t: k.t }; doc.seek(l.start + k.t); doc.changed({ select: true });
        const sx = e.clientX, from = k.t, others = list.filter(q => q !== k).map(q => q.t);
        let moved = false;
        drag(ev => {
          if (!moved && Math.abs(ev.clientX - sx) < 3) return;
          if (!moved) { moved = true; doc.begin(); }
          const v = Math.max(0, Math.min(l.end - l.start, this.snapTime(l.start + from + (ev.clientX - sx) / this.scale, ev, l.id) - l.start)), ks = doc.layer(l.id).keys[prop], q = ks.find(f => Math.abs(f.t - doc.key.t) < 0.5);
          if (!q || others.some(o => Math.abs(o - v) < 1)) return;
          q.t = v; doc.key.t = v; ks.sort((a, b) => a.t - b.t); doc.t = l.start + v; doc.changed({ live: true });
        }, () => { if (moved) doc.commit('Move keyframe'); });
      });
      d.addEventListener('contextmenu', e => { e.preventDefault(); doc.key = { layer: l.id, prop, t: k.t }; doc.changed({ select: true }); showMenu(this.actions.keyItems(), e.clientX, e.clientY); });
      track.append(d);
    });
    track.addEventListener('dblclick', e => { if (e.target !== track) return; doc.seek(this.snapTime((e.clientX - track.getBoundingClientRect().left) / this.scale, e, null)); this.actions.toggleKey(l, prop); });
    return el('div.tl-row.tl-keys', el('div.tl-name.sub', el('span.tl-t', t(name)), el('button.tl-tog.on', { 'data-tip': 'Remove these keyframes', 'aria-label': t('Remove these keyframes'), html: icon('close', 12), onclick: () => this.actions.clearKeys(l, prop) })), track);
  }

  // ─── Frames ───
  renderFrames() {
    const { doc, body } = this, l = doc.strip;
    if (!l) {
      this.sig = '';
      const many = doc.s.layers.filter(x => x.type === 'frames');
      body.replaceChildren(el('div.fr-empty', el('p', t(many.length ? 'Select a layer with frames to see its pictures here.' : 'Frames are single pictures played one after the other, like a GIF or a flip book.')),
        el('div.row', ...(many.length ? many.slice(0, 4).map(x => el('button.btn.sm', { onclick: () => { doc.select(x.id); this.render(); } }, ops.layerName(x))) : [el('button.btn.sm', { onclick: () => this.actions.drawTask() }, t('Draw frame by frame')), el('button.btn.sm', { onclick: () => this.actions.importFile() }, t('Add a GIF or video…'))]))));
      if (this.hadStrip !== false) { this.hadStrip = false; this.renderHead(); }
      return;
    }
    if (this.hadStrip !== true) { this.hadStrip = true; this.renderHead(); }
    const sig = `${l.id}|${l.frames.map(f => `${f.id}${f.asset}${Math.round(f.delay)}`).join()}`;
    if (sig !== this.sig || !this.strip?.isConnected) {
      this.sig = sig;
      const h = 74, w = Math.max(28, Math.min(150, h * l.w / l.h)), left = this.strip?.scrollLeft || 0;
      this.watch?.disconnect();
      this.watch = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { this.watch.unobserve(e.target); this.thumb(e.target, l, w, h); } }, { root: body, rootMargin: '300px' });
      this.strip = el('div.fr-strip', { role: 'listbox', 'aria-label': t('Frames'), 'aria-multiselectable': 'true' }, ...l.frames.map((f, i) => {
        const n = el('div.fr', { role: 'option', dataset: { id: f.id, i }, style: { width: `${w + 8}px` } }, el('div.fr-pic', { style: { height: `${h}px` } }), el('div.fr-cap', el('b', i + 1), el('span', { 'data-tip': 'Double-click to change how long this frame shows' }, `${+(f.delay / 1000).toFixed(2)} s`)));
        n.addEventListener('pointerdown', e => this.frameDown(e, i));
        n.lastChild.lastChild.addEventListener('dblclick', e => { e.stopPropagation(); void this.actions.frameDelay(); });
        n.addEventListener('contextmenu', e => { e.preventDefault(); if (!this.picks().has(f.id)) this.pickFrame(i, e); showMenu(this.actions.frameItems(), e.clientX, e.clientY); });
        return n;
      }), el('button.fr-add', { 'data-tip': 'New empty frame', 'aria-label': t('New empty frame'), html: icon('plus', 20), style: { height: `${h}px` }, onclick: () => { ops.choose(doc, [doc.strip.frames.at(-1).id]); ops.addFrame(doc); } }));
      body.replaceChildren(this.strip);
      this.strip.scrollLeft = left;
      this.strip.addEventListener('wheel', e => { if (!e.deltaX && !e.ctrlKey) { this.strip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
      this.strip.querySelectorAll('.fr').forEach(n => this.watch.observe(n));
      this.at = -1;
    }
    this.markFrame();
  }
  thumb(n, l, w, h) { const f = l.frames[+n.dataset.i], src = f?.asset && this.doc?.asset(f.asset), c = document.createElement('canvas'), d = Math.min(2, devicePixelRatio || 1); c.width = w * d; c.height = Math.min(h, w * l.h / l.w) * d; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; if (src) x.drawImage(src, 0, 0, c.width, c.height); n.querySelector('.fr-pic').replaceChildren(c); }
  picks() { const { doc } = this, l = doc.strip; return doc.pick?.layer === l?.id ? doc.pick.ids : new Set(); }
  markFrame() {
    const { doc } = this, l = doc.strip;
    if (!l || !this.strip) return;
    const i = isOn(l, doc.t, doc.s.dur) ? frameAt(l, Math.min(doc.t, l.end - 0.1) - l.start) : -1, ids = this.picks();
    this.strip.querySelectorAll('.fr').forEach((n, k) => { n.classList.toggle('now', k === i); const s = ids.has(n.dataset.id); n.classList.toggle('chosen', s); n.setAttribute('aria-selected', String(s)); });
    if (i !== this.at && i >= 0) { this.at = i; const n = this.strip.children[i], s = this.strip; if (n && (n.offsetLeft < s.scrollLeft || n.offsetLeft + n.offsetWidth > s.scrollLeft + s.clientWidth)) s.scrollLeft = n.offsetLeft - (state.playing ? 20 : s.clientWidth / 2); }
  }
  pickFrame(i, e) {
    const { doc } = this, l = doc.strip, id = l.frames[i].id, cur = this.picks();
    if (e.shiftKey && doc.pick?.anchor) { const a = l.frames.findIndex(f => f.id === doc.pick.anchor); ops.choose(doc, l.frames.slice(Math.min(a, i), Math.max(a, i) + 1).map(f => f.id), doc.pick.anchor); }
    else if (e.ctrlKey || e.metaKey) { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); ops.choose(doc, n, id); } else ops.choose(doc, [id]);
    if (doc.active !== l && !DRAW_TOOLS.includes(state.tool)) doc.select(l.id);
    ops.toFrame(doc, i);
  }
  frameDown(e, i) {
    if (e.button) return;
    this.viewer.stop();
    const { doc } = this, id = doc.strip.frames[i].id, kept = this.picks().has(id) && !e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (!kept) this.pickFrame(i, e);
    if (e.pointerType === 'touch') return;
    const sx = e.clientX;
    let to = null, mark = null;
    drag(ev => {
      if (!mark && Math.abs(ev.clientX - sx) < 6) return;
      mark ||= this.strip.appendChild(el('div.fr-mark'));
      const list = [...this.strip.querySelectorAll('.fr')], k = list.findIndex(n => { const r = n.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      to = k < 0 ? list.length : k;
      const n = list[Math.min(to, list.length - 1)];
      mark.style.left = `${to === list.length ? n.offsetLeft + n.offsetWidth + 1 : n.offsetLeft - 4}px`;
    }, () => { mark?.remove(); if (to != null) ops.moveFrames(doc, to); else if (kept) this.pickFrame(i, e); });
  }
}

/** Follow the pointer until it is released, wherever it goes. */
export function drag(move, done) {
  const mv = e => move(e), up = e => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); done?.(e); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
