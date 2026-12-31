// viewer.js
// The stage (live picture or finished recording), the camera box on it, the bar below with the
// record or play controls, and the strip for trimming, cuts and zooms.

import { emit, on, SETTINGS, setSetting } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { drawFrame, frameSize, layers, sceneOf, zoomLayer, zoomRect } from './compose.js';
import { can } from './capture.js';
import { clock } from './doc.js';
import { Player } from './player.js';

const SNAP = 0.025;

export class Viewer {
  constructor(root, actions) {
    this.root = root;
    this.actions = actions;
    root.classList.add('rec');
    this.canvas = el('canvas.rec-canvas');
    this.camBox = el('div.rec-cam', { tabindex: 0, role: 'group', 'data-tip': 'Drag to move the camera, use the corner to resize it' }, el('span.rec-cam-size'));
    this.count = el('div.rec-count', { 'aria-live': 'assertive' });
    this.zoomBox = el('div.rec-zoom', { hidden: true, tabindex: 0, role: 'group', 'data-tip': 'Drag to choose what is enlarged, use the corner to change the zoom' }, el('span.rec-cam-size'));
    this.frame = el('div.rec-frame', this.canvas, this.zoomBox, this.camBox, this.count);
    this.empty = el('div.rec-empty');
    this.stage = el('div.rec-stage', this.frame, this.empty);
    this.bar = el('div.rec-bar');
    this.strip = el('div.rec-strip');
    root.append(this.stage, this.bar, this.strip);
    this.player = new Player(this.canvas);
    this.doc = null;
    this.sel = null;         // the selected cut or zoom: { kind: 'cuts' | 'zooms', id }
    this.initCamBox();
    this.initZoomBox();
    this.initStrip();
    new ResizeObserver(() => this.layout()).observe(this.stage);
    on('time', () => this.updateTime());
    on('playstate', p => { this.placeZoomBox(); if (this.playBtn) { this.playBtn.innerHTML = icon(p ? 'pause' : 'play', 20); this.playBtn.dataset.tip = p ? 'Pause' : 'Play'; } });
    on('settings', () => { if (this.doc?.live) this.renderBar(); });
    this.stage.addEventListener('contextmenu', e => { e.preventDefault(); if (this.doc) emit('stagemenu', { x: e.clientX, y: e.clientY }); });
    this.canvas.addEventListener('click', () => { if (this.doc?.phase === 'ready') this.player.toggle(); });
  }

  setDoc(doc) {
    cancelAnimationFrame(this.raf);
    this.player.setDoc(null);
    this.doc = doc;
    this.sel = null;
    if (!doc) return;
    this.refresh();
    if (doc.phase === 'ready') this.player.setDoc(doc);
    else this.loop();
  }

  /** Rebuild everything that depends on the phase, the sources or the look. */
  refresh() {
    if (!this.doc) return;
    this.root.dataset.phase = this.doc.phase;
    this.renderEmpty();
    this.layout();
    this.renderBar();
    this.renderStrip();
    if (this.doc.phase === 'ready') { this.player.applyVolume(); this.player.draw(); }
  }

  get dims() { return this.doc.live ? this.doc.session?.dims || {} : this.doc.tracks; }

  layout() {
    const doc = this.doc;
    if (!doc) return;
    const size = frameSize(doc.look, this.dims);
    const r = this.stage.getBoundingClientRect();
    const pad = document.body.classList.contains('mobile') ? 8 : 24;
    const s = Math.min((r.width - 2 * pad) / size.width, (r.height - 2 * pad) / size.height);
    if (!(s > 0)) return;
    const w = Math.round(size.width * s), h = Math.round(size.height * s);
    this.frame.style.width = `${w}px`; this.frame.style.height = `${h}px`;
    const k = Math.min(size.width, Math.round(w * Math.min(2, devicePixelRatio || 1)));
    const cw = k, ch = Math.round(k * size.height / size.width);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    this.placeCamBox();
    this.placeZoomBox();
    if (doc.phase === 'ready') this.player.draw(); else this.drawLive();
  }

  // ─── Live picture ───────────────────────────────────────────────────────────

  loop() {
    let last = 0;
    const step = now => {
      const doc = this.doc;
      if (!doc?.live) return;
      this.raf = requestAnimationFrame(step);
      this.updateMeters();
      // While recording, the preview takes a back seat
      if (now - last < (doc.capturing ? 66 : 30)) return;
      last = now;
      this.drawLive();
    };
    this.raf = requestAnimationFrame(step);
  }
  drawLive() {
    const doc = this.doc, s = doc.session;
    if (!doc.live || !s) return;
    const level = s.level('mic') || s.level('screen');
    (this.levels ||= []).push(level);
    if (this.levels.length > 200) this.levels.shift();
    drawFrame(this.canvas.getContext('2d'), doc.look, s.dims, s.frames, this.canvas.width, this.canvas.height,
      { wave: { perSecond: 20, data: this.levels, time: (this.levels.length - 1) / 20 } });
  }

  renderEmpty() {
    const doc = this.doc;
    const s = doc.session;
    // Before a source is there, the stage explains what to do instead of showing a black picture
    const missing = doc.phase === 'setup' && (doc.want.screen ? !s?.streams.screen : doc.want.camera ? !s?.streams.camera : !s?.streams.mic);
    this.root.classList.toggle('rec-waiting', !!missing);
    this.empty.replaceChildren();
    if (doc.phase === 'processing') {
      this.root.classList.add('rec-waiting');
      this.empty.append(el('div.spinner'), el('strong', t('Preparing your recording…')));
      return;
    }
    if (!missing) return;
    const kind = doc.want.screen ? 'screen' : doc.want.camera ? 'camera' : 'mic';
    const text = {
      screen: ['screen', 'Choose what to record', 'Your browser asks which screen, window or tab to share. Nothing is recorded until you press Record.', 'Choose screen…', () => this.actions.pickScreen()],
      camera: ['webcam', 'Allow your camera', 'Your browser asks for permission. The picture stays on this device.', 'Turn camera on', () => this.actions.toggleSource('camera', true)],
      mic: ['mic', 'Allow your microphone', 'Your browser asks for permission. The sound stays on this device.', 'Turn microphone on', () => this.actions.toggleSource('mic', true)],
    }[kind];
    this.empty.append(el('div', { html: icon(text[0], 40) }), el('strong', t(text[1])), el('p', t(text[2])),
      el('button.btn.primary.lg', { onclick: text[4], id: 'chooseSource' }, t(text[3])));
  }

  // ─── Camera box ─────────────────────────────────────────────────────────────

  camLayer(W, H) { return layers(this.doc.look, this.dims, W, H).find(l => l.kind === 'camera'); }

  placeCamBox() {
    const show = sceneOf(this.doc.look, this.dims) === 'bubble' && this.doc.phase !== 'processing';
    this.camBox.hidden = !show;
    if (!show) return;
    const W = this.frame.clientWidth, H = this.frame.clientHeight;
    const l = this.camLayer(W, H);
    Object.assign(this.camBox.style, { left: `${l.x}px`, top: `${l.y}px`, width: `${l.w}px`, height: `${l.h}px`, borderRadius: `${l.radius}px` });
  }

  initCamBox() {
    const box = this.camBox;
    box.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      box.focus({ preventScroll: true });
      box.setPointerCapture(e.pointerId);
      const doc = this.doc, before = doc.snapshot();
      const W = this.frame.clientWidth, H = this.frame.clientHeight, m = Math.min(W, H);
      const l = this.camLayer(W, H), cam = doc.look.cam;
      const cx = l.x + l.w / 2, cy = l.y + l.h / 2, sx = e.clientX, sy = e.clientY;
      const resize = e.target.classList.contains('rec-cam-size');
      const start = cam.size;
      const move = ev => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (resize) cam.size = Math.max(0.12, Math.min(0.8, start + Math.max(dx * l.h / l.w, dy) * 2 / m));
        else {
          // Snap to the edge distance the corners use, and to the middle
          const edge = m * 0.04;
          const snap = (v, half, full) => { for (const p of [half + edge, full - half - edge, full / 2]) if (Math.abs(v - p) < full * SNAP) return p; return Math.max(half, Math.min(full - half, v)); };
          cam.x = snap(cx + dx, l.w / 2, W) / W;
          cam.y = snap(cy + dy, l.h / 2, H) / H;
        }
        this.placeCamBox();
        if (doc.phase === 'ready') this.player.draw(); else this.drawLive();
      };
      const up = () => {
        box.removeEventListener('pointermove', move);
        box.removeEventListener('pointerup', up);
        box.removeEventListener('pointercancel', up);
        doc.commitFrom(resize ? 'Resize camera' : 'Move camera', before);
      };
      box.addEventListener('pointermove', move);
      box.addEventListener('pointerup', up);
      box.addEventListener('pointercancel', up);
    });
    box.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const step = e.shiftKey ? 0.05 : 0.01;
      const W = this.frame.clientWidth, H = this.frame.clientHeight, l = this.camLayer(W, H);
      this.doc.change('Move camera', ed => { ed.look.cam.x = (l.x + l.w / 2) / W + d[0] * step; ed.look.cam.y = (l.y + l.h / 2) / H + d[1] * step; });
    });
  }

  // ─── Zoom box ───────────────────────────────────────────────────────────────

  get zoom() { return this.sel?.kind === 'zooms' ? this.doc?.edit.zooms.find(z => z.id === this.sel.id) || null : null; }

  /** While a zoom is selected and nothing plays, the whole picture is shown with the enlarged part marked. */
  placeZoomBox() {
    const z = this.zoom, p = this.player, doc = this.doc;
    const show = !!z && doc.phase === 'ready' && !p.playing && doc.hasPicture && p.time >= z.start && p.time <= z.end;
    if (p.whole !== show) { p.whole = show; if (!p.playing) p.draw(); }
    this.zoomBox.hidden = !show;
    if (!show) return;
    const l = zoomLayer(layers(doc.look, this.dims, this.frame.clientWidth, this.frame.clientHeight)), r = zoomRect(z);
    Object.assign(this.zoomBox.style, { left: `${l.x + r.x * l.w}px`, top: `${l.y + r.y * l.h}px`, width: `${r.w * l.w}px`, height: `${r.h * l.h}px` });
  }

  initZoomBox() {
    const box = this.zoomBox;
    box.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      box.focus({ preventScroll: true });
      box.setPointerCapture(e.pointerId);
      const doc = this.doc, z = this.zoom, before = doc.snapshot(), sx = e.clientX, sy = e.clientY;
      const l = zoomLayer(layers(doc.look, this.dims, this.frame.clientWidth, this.frame.clientHeight)), r = zoomRect(z);
      const resize = e.target.classList.contains('rec-cam-size'), half = r.w / 2, cx = r.x + half, cy = r.y + half;
      const move = ev => {
        const dx = (ev.clientX - sx) / l.w, dy = (ev.clientY - sy) / l.h;
        if (resize) z.scale = Math.max(1.2, Math.min(4, 1 / Math.max(0.2, r.w + Math.max(dx, dy) * 2)));
        else { z.x = Math.max(half, Math.min(1 - half, cx + dx)); z.y = Math.max(half, Math.min(1 - half, cy + dy)); }
        this.placeZoomBox();
      };
      const up = () => {
        box.removeEventListener('pointermove', move);
        box.removeEventListener('pointerup', up);
        box.removeEventListener('pointercancel', up);
        doc.commitFrom(resize ? 'Change zoom' : 'Move zoom', before);
      };
      box.addEventListener('pointermove', move);
      box.addEventListener('pointerup', up);
      box.addEventListener('pointercancel', up);
    });
    box.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      const step = e.shiftKey ? 0.05 : 0.01, r = zoomRect(this.zoom), id = this.sel.id;
      this.doc.change('Move zoom', ed => { const z = ed.zooms.find(q => q.id === id); z.x = Math.max(r.w / 2, Math.min(1 - r.w / 2, r.x + r.w / 2 + d[0] * step)); z.y = Math.max(r.h / 2, Math.min(1 - r.h / 2, r.y + r.h / 2 + d[1] * step)); });
    });
  }

  // ─── Bar ────────────────────────────────────────────────────────────────────

  renderBar() {
    const doc = this.doc, s = doc.session;
    this.levelEls = {};
    this.playBtn = this.timeEl = null;
    if (doc.phase === 'ready') return this.renderPlayBar();
    if (doc.phase === 'processing') { this.bar.replaceChildren(); return; }
    if (doc.phase !== 'setup') return this.renderRecordBar();
    const chip = (kind, ic, label, on_, detail, fn, menu) => {
      const lvl = el('i');
      this.levelEls[kind] = lvl;
      return el('div.src', { dataset: { src: kind }, class: `src${on_ ? ' on' : ''}` },
        el('button.src-btn', { onclick: fn, 'aria-pressed': String(on_), 'data-tip': on_ ? 'Turn off' : 'Turn on' },
          el('span', { html: icon(on_ ? ic : `${ic}Off`, 20) }),
          el('span.src-text', el('strong', t(label)), el('span', detail)), el('span.src-level', lvl)),
        menu ? el('button.src-more', { 'data-tip': 'Choose another', 'aria-label': t('Choose another'), 'data-menu-trigger': '', html: icon('chevronDown', 12), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); menu(r); } }) : null);
    };
    const name = k => s.streams[k]?.[k === 'mic' ? 'getAudioTracks' : 'getVideoTracks']()[0]?.label || '';
    const surface = { monitor: 'Entire screen', window: 'Window', browser: 'Browser tab' }[s.streams.screen?.getVideoTracks()[0]?.getSettings?.().displaySurface];
    const deviceMenu = (kind, r) => this.actions.deviceMenu(kind, r);
    this.bar.replaceChildren(
      el('div.src-row',
        can.screen ? chip('screen', 'screen', 'Screen', !!s.streams.screen, s.streams.screen ? t(surface || 'Shared') + (s.hasSystemAudio ? ` · ${t('with sound')}` : '') : t('Off'),
          () => (s.streams.screen ? this.actions.toggleSource('screen', false) : this.actions.pickScreen()), s.streams.screen ? () => this.actions.pickScreen() : null) : null,
        chip('camera', 'webcam', 'Camera', !!s.streams.camera, s.streams.camera ? name('camera') : t('Off'), () => this.actions.toggleSource('camera', !s.streams.camera), r => deviceMenu('camera', r)),
        chip('mic', 'mic', 'Microphone', !!s.streams.mic, s.streams.mic ? name('mic') : t('Off'), () => this.actions.toggleSource('mic', !s.streams.mic), r => deviceMenu('mic', r))),
      el('div.rec-go',
        el('button.rec-count-btn', { 'data-tip': 'Countdown before the recording starts', 'data-menu-trigger': '', onclick: e => {
          const r = e.currentTarget.getBoundingClientRect();
          showMenu([0, 3, 5, 10].map(n => ({ label: n ? t('{n} seconds', { n }) : t('No countdown'), raw: true, checked: SETTINGS.countdown === n, action: () => setSetting('countdown', n) })), r.left, r.top - 140);
        } }, SETTINGS.countdown ? `${SETTINGS.countdown} s` : t('Now')),
        el('button.rec-btn', { id: 'recordBtn', disabled: !s.any, onclick: () => this.actions.startRecording(), 'data-key': 'R', 'data-tip': 'Start recording' }, el('span.rec-dot'), el('span', t('Record')))));
  }

  renderRecordBar() {
    const doc = this.doc;
    const paused = doc.phase === 'paused', counting = doc.phase === 'countdown';
    const lvl = el('i');
    this.levelEls.any = lvl;
    this.timeEl = el('span.rec-time', { role: 'timer' }, clock(doc.session.seconds));
    this.bar.replaceChildren(el('div.rec-run', { class: `rec-run${paused ? ' paused' : ''}` },
      el('span.rec-dot'), this.timeEl, el('span.rec-level', lvl),
      el('span.rec-state', t(counting ? 'Get ready…' : paused ? 'Paused' : 'Recording')),
      el('button.btn.lg', { onclick: () => this.actions.discardRecording(), 'data-tip': 'Throw this recording away' }, t(counting ? 'Cancel' : 'Discard')),
      counting ? null : el('button.btn.lg', { id: 'pauseBtn', onclick: () => this.actions.togglePause(), 'data-key': 'P' }, el('span', { html: icon(paused ? 'recordDot' : 'pause', 16) }), t(paused ? 'Resume' : 'Pause')),
      counting ? null : el('button.rec-btn', { id: 'stopBtn', onclick: () => this.actions.stopRecording(), 'data-key': 'R' }, el('span', { html: icon('stopSquare', 18) }), el('span', t('Stop')))));
  }

  renderPlayBar() {
    const p = this.player;
    this.playBtn = el('button.icon-btn.tp-play', { id: 'playBtn', 'data-tip': p.playing ? 'Pause' : 'Play', 'data-key': 'Space', html: icon(p.playing ? 'pause' : 'play', 20), 'aria-label': t('Play / pause'), onclick: () => p.toggle() });
    this.timeEl = el('span.tp-time');
    this.bar.replaceChildren(
      el('div.tp-left', this.timeEl),
      el('div.tp-mid',
        el('button.icon-btn', { 'data-tip': 'To the start', 'data-key': 'Home', html: icon('skipStart', 18), onclick: () => p.seek(this.doc.trimStart) }),
        this.playBtn,
        el('button.icon-btn', { 'data-tip': 'To the end', 'data-key': 'End', html: icon('skipEnd', 18), onclick: () => p.seek(this.doc.trimEnd) })),
      el('div.tp-right',
        el('button.icon-btn', { id: 'cutBtn', 'data-tip': 'Cut out a part in the middle', 'aria-label': t('Cut out a part in the middle'), 'data-key': 'X', html: icon('scissors', 18), onclick: () => this.actions.addCut() }),
        this.doc.hasPicture ? el('button.icon-btn', { id: 'zoomBtn', 'data-tip': 'Zoom in here', 'aria-label': t('Zoom in here'), 'data-key': 'Z', html: icon('zoomIn', 18), onclick: () => this.actions.addZoom() }) : null,
        el('button.btn', { 'data-tip': 'Start here: cut everything before the playhead', 'data-key': 'I', onclick: () => this.actions.setTrim('start') }, t('Start here')),
        el('button.btn', { 'data-tip': 'End here: cut everything after the playhead', 'data-key': 'O', onclick: () => this.actions.setTrim('end') }, t('End here'))));
    this.updateTime();
  }

  updateMeters() {
    const doc = this.doc, s = doc.session;
    if (!s) return;
    const set = (n, v) => { if (n) n.style.transform = `scaleX(${Math.min(1, Math.sqrt(v)).toFixed(3)})`; };
    set(this.levelEls.mic, s.level('mic'));
    set(this.levelEls.screen, s.level('screen'));
    set(this.levelEls.any, Math.max(s.level('mic'), s.level('screen')));
    if (doc.phase === 'recording' && this.timeEl) this.timeEl.textContent = clock(s.seconds);
  }

  updateTime() {
    const doc = this.doc;
    if (doc?.phase !== 'ready') return;
    const p = this.player;
    if (this.timeEl) this.timeEl.replaceChildren(el('b', clock(doc.toOut(p.time), true)), ` / ${clock(doc.length, true)}`);
    if (this.head) this.head.style.left = `${p.time / doc.duration * 100}%`;
    this.placeZoomBox();
  }

  // ─── Trim strip ─────────────────────────────────────────────────────────────

  initStrip() {
    this.stripCanvas = el('canvas');
    this.shadeL = el('div.st-shade.l'); this.shadeR = el('div.st-shade.r');
    const handle = (side, label) => {
      const h = el(`button.st-handle.is-${side}`, { type: 'button', role: 'slider', 'aria-label': t(label), 'data-tip': label });
      h.addEventListener('keydown', e => {
        const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!d) return;
        e.preventDefault(); e.stopPropagation();
        this.trimTo(side, (side === 'start' ? this.doc.trimStart : this.doc.trimEnd) + d * (e.shiftKey ? 1 : 0.1), true);
      });
      return h;
    };
    this.hStart = handle('start', 'Start of the recording');
    this.hEnd = handle('end', 'End of the recording');
    this.head = el('div.st-head');
    this.cutsEl = el('div.st-regions');
    this.lane = el('div.st-lane', { hidden: true });
    this.track = el('div.st-track', this.stripCanvas, this.cutsEl, this.shadeL, this.shadeR, this.hStart, this.hEnd, this.head);
    this.strip.append(this.track, this.lane);
    this.lane.addEventListener('pointerdown', e => { if (!e.button) this.regionDown(e); });
    this.track.addEventListener('pointerdown', e => {
      if (e.button) return;
      if (e.target.closest('.st-x') || (e.target.closest('.st-edge') && this.regionDown(e))) return;
      e.preventDefault();
      const cut = e.target.closest('.st-region');
      this.select(cut ? { kind: 'cuts', id: cut.dataset.id } : null);
      const side = e.target === this.hStart ? 'start' : e.target === this.hEnd ? 'end' : null;
      if (side) e.target.focus({ preventScroll: true });
      this.track.setPointerCapture(e.pointerId);
      const doc = this.doc, before = doc.snapshot();
      const at = ev => { const r = this.track.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * doc.duration; };
      this.player.pause();
      const move = ev => { if (side) this.trimTo(side, at(ev)); else this.player.seek(at(ev)); };
      if (!side) move(e);
      const up = () => {
        this.track.removeEventListener('pointermove', move);
        this.track.removeEventListener('pointerup', up);
        this.track.removeEventListener('pointercancel', up);
        if (side) doc.commitFrom('Trim', before);
      };
      this.track.addEventListener('pointermove', move);
      this.track.addEventListener('pointerup', up);
      this.track.addEventListener('pointercancel', up);
    });
  }

  // ─── Cuts and zooms on the strip ────────────────────────────────────────────

  select(sel) {
    if (this.sel?.id === sel?.id) return;
    this.sel = sel;
    for (const n of this.strip.querySelectorAll('.st-region')) n.classList.toggle('is-on', n.dataset.id === sel?.id);
    this.placeZoomBox();
    emit('regionselect', sel);
  }

  renderRegions() {
    const { cuts, zooms } = this.doc.edit;
    if (this.sel && !this.doc.edit[this.sel.kind].some(r => r.id === this.sel.id)) this.sel = null;
    const focused = document.activeElement?.closest?.('.st-region')?.dataset.id;
    const make = (kind, r, label, remove, inner) => {
      const n = el('div.st-region', { class: `st-region is-${kind}${this.sel?.id === r.id ? ' is-on' : ''}`, tabindex: 0, role: 'group', 'aria-label': `${t(label)} ${clock(r.start, true)} – ${clock(r.end, true)}`, dataset: { id: r.id, kind } },
        inner, el('span.st-edge.is-l', { dataset: { side: 'start' } }), el('span.st-edge.is-r', { dataset: { side: 'end' } }),
        el('button.st-x', { 'data-tip': remove, 'aria-label': t(remove), html: icon('close', 10), onclick: () => this.actions.removeRegion(kind, r.id) }));
      n.addEventListener('focus', () => this.select({ kind, id: r.id }));
      n.addEventListener('keydown', e => {
        const d = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key];
        if (!d || e.target !== n) return;
        e.preventDefault(); e.stopPropagation();
        const before = this.doc.snapshot(), len = r.end - r.start, cur = this.doc.edit[kind].find(q => q.id === r.id);
        this.setRegion(kind, cur, e.shiftKey ? cur.start : cur.start + d, e.shiftKey ? cur.end + d : cur.start + d + len, e.shiftKey ? 'end' : 'move');
        this.doc.commitFrom(kind === 'cuts' ? 'Move cut' : 'Move zoom', before);
      });
      this.placeRegion(n, r);
      return n;
    };
    this.cutsEl.replaceChildren(...cuts.map(c => make('cuts', c, 'Cut out', 'Put this part back', null)));
    this.lane.hidden = !zooms.length;
    this.lane.replaceChildren(...zooms.map(z => make('zooms', z, 'Zoom', 'Remove zoom', el('span.st-label', `${z.scale.toFixed(1)}×`))));
    if (focused) this.strip.querySelector(`.st-region[data-id="${focused}"]`)?.focus({ preventScroll: true });
  }
  placeRegion(n, r) {
    const d = this.doc.duration;
    n.style.left = `${r.start / d * 100}%`; n.style.width = `${(r.end - r.start) / d * 100}%`;
  }

  /** Moves a cut or zoom, or one of its ends, without touching its neighbours. mode: start | end | move */
  setRegion(kind, r, start, end, mode) {
    const doc = this.doc, min = kind === 'cuts' ? 0.1 : 0.6, others = doc.edit[kind].filter(q => q !== r);
    const lo = Math.max(0, ...others.filter(q => q.end <= r.start + 0.001).map(q => q.end)), hi = Math.min(doc.duration, ...others.filter(q => q.start >= r.end - 0.001).map(q => q.start));
    if (mode === 'move') { const len = r.end - r.start; r.start = Math.max(lo, Math.min(hi - len, start)); r.end = r.start + len; }
    else if (mode === 'start') r.start = Math.max(lo, Math.min(r.end - min, start));
    else r.end = Math.min(hi, Math.max(r.start + min, end));
  }

  /** Dragging the ends of a cut, or a zoom as a whole. Returns true when it took the press. */
  regionDown(e) {
    const n = e.target.closest('.st-region');
    if (!n || e.target.closest('.st-x')) { if (!n) this.select(null); return false; }
    e.preventDefault();
    const doc = this.doc, { kind, id } = n.dataset, r = doc.edit[kind].find(q => q.id === id), before = doc.snapshot();
    const mode = e.target.closest('.st-edge')?.dataset.side || 'move', rect = this.track.getBoundingClientRect(), s = r.start, en = r.end, sx = e.clientX;
    n.focus({ preventScroll: true });
    this.select({ kind, id });
    this.player.pause();
    n.setPointerCapture(e.pointerId);
    let moved = false;
    const move = ev => {
      if (!moved && Math.abs(ev.clientX - sx) < 3) return;
      moved = true;
      const d = (ev.clientX - sx) / rect.width * doc.duration;
      this.setRegion(kind, r, s + d, en + d, mode);
      this.placeRegion(n, r);
      this.player.seek(mode === 'end' ? r.end - (kind === 'zooms' ? 0.05 : 0) : kind === 'zooms' ? r.start + 0.05 : r.start);
    };
    const up = () => {
      n.removeEventListener('pointermove', move);
      n.removeEventListener('pointerup', up);
      n.removeEventListener('pointercancel', up);
      if (moved) doc.commitFrom(kind === 'cuts' ? 'Move cut' : 'Move zoom', before);
      else if (kind === 'zooms' && (this.player.time < r.start || this.player.time > r.end)) this.player.seek((r.start + r.end) / 2);
    };
    n.addEventListener('pointermove', move);
    n.addEventListener('pointerup', up);
    n.addEventListener('pointercancel', up);
    return true;
  }

  trimTo(side, time, commit = false) {
    const doc = this.doc, before = doc.snapshot(), tr = doc.edit.trim;
    if (side === 'start') tr.start = Math.max(0, Math.min(time, doc.trimEnd - 0.2));
    else { const v = Math.min(doc.duration, Math.max(time, doc.trimStart + 0.2)); tr.end = v >= doc.duration - 0.02 ? null : v; }
    if (commit) doc.commitFrom('Trim', before);
    this.player.seek(side === 'start' ? doc.trimStart : doc.trimEnd);
    this.placeTrim();
  }

  placeTrim() {
    const doc = this.doc;
    const a = doc.trimStart / doc.duration * 100, b = doc.trimEnd / doc.duration * 100;
    this.shadeL.style.width = `${a}%`;
    this.shadeR.style.width = `${100 - b}%`;
    this.hStart.style.left = `${a}%`;
    this.hEnd.style.left = `${b}%`;
    for (const [h, v] of [[this.hStart, doc.trimStart], [this.hEnd, doc.trimEnd]]) { h.setAttribute('aria-valuenow', v.toFixed(1)); h.setAttribute('aria-valuemin', 0); h.setAttribute('aria-valuemax', doc.duration.toFixed(1)); h.setAttribute('aria-valuetext', clock(v, true)); }
    this.updateTime();
  }

  renderStrip() {
    const doc = this.doc;
    this.strip.hidden = doc.phase !== 'ready';
    if (this.strip.hidden) return;
    this.placeTrim();
    this.renderRegions();
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.max(1, Math.round(this.track.clientWidth * dpr)), H = Math.max(1, Math.round(this.track.clientHeight * dpr));
    const c = this.stripCanvas;
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const css = getComputedStyle(document.documentElement);
    g.fillStyle = css.getPropertyValue('--surface'); g.fillRect(0, 0, W, H);
    const thumbs = doc.thumbs, picH = thumbs.length ? Math.round(H * (doc.wave ? 0.62 : 1)) : 0;
    if (thumbs.length) {
      const tw = picH * thumbs[0].width / thumbs[0].height, n = Math.max(1, Math.ceil(W / tw));
      for (let i = 0; i < n; i++) g.drawImage(thumbs[Math.min(thumbs.length - 1, Math.floor((i + 0.5) / n * thumbs.length))], i * tw, 0, tw, picH);
    }
    if (doc.wave) {
      const { data } = doc.wave, h = H - picH, mid = picH + h / 2;
      g.fillStyle = css.getPropertyValue('--accent');
      const step = Math.max(2, Math.round(2 * dpr));
      for (let x = 0; x < W; x += step) {
        let v = 0;
        const a = Math.floor(x / W * data.length), b = Math.max(a + 1, Math.floor((x + step) / W * data.length));
        for (let i = a; i < b; i++) v = Math.max(v, data[i] || 0);
        const bar = Math.max(1, Math.sqrt(v) * h * 0.9);
        g.fillRect(x, mid - bar / 2, step - 1, bar);
      }
    }
  }
}
