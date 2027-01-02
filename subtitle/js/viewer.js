// viewer.js
// The middle of the window: the list of subtitles and the picture with the subtitles on it.

import { el, selectEl } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state, prefs, on } from './store.js';
import { runs, plain, stamp, parseTime } from './markup.js';
import { KINDS, problems, speed } from './checks.js';
import { drawCues } from './render.js';
import { drawBackdrop } from './media.js';
import { loadFont } from './styles.js';
import { ASPECTS } from './doc.js';
import { Player } from './player.js';
import { Timeline } from './timeline.js';

export const clock = (ms, d = 3) => stamp(ms, { digits: d, hours: ms >= 3600000, hourDigits: 1 });
/** The text with its formatting, as nodes. */
function rich(text) {
  return runs(text).flatMap(r => r.text.split('\n').flatMap((p, i) => [i ? el('br') : null, p ? el('span', { style: { fontWeight: r.b ? 700 : null, fontStyle: r.i ? 'italic' : null, textDecoration: r.u ? 'underline' : null } }, p) : null])).filter(Boolean);
}
const grow = n => { n.style.height = 'auto'; n.style.height = `${n.scrollHeight + 2}px`; };
export const langName = (code, fallback) => { if (!code) return t(fallback); try { return new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(code); } catch { return code; } };

export class Viewer {
  constructor(root, strip, actions) {
    Object.assign(this, { root, strip, actions, doc: null, rows: new Map(), bad: new Map(), boxes: [] });
    this.player = new Player();
    this.timeline = new Timeline(strip, this.player, actions);
    this.build();
    this.onChange = () => this.update();
    this.onSelect = () => this.select();
    this.player.addEventListener('time', () => this.tick());
    this.player.addEventListener('state', () => this.controls());
    on('view', () => { this.head(); this.update(true); });
    on('layout', () => { this.size(); this.timeline.draw(); });
    on('media', () => { this.player.load(); this.size(); this.controls(); this.timeline.draw(); });
  }

  build() {
    this.list = el('div.cues', { role: 'list', 'aria-label': t('Subtitles') });
    this.headRow = el('div.cue-head');
    this.empty = el('div.cues-empty', { hidden: true });
    this.canvas = el('canvas');
    this.box = el('div.stage-box', this.player.video, this.canvas);
    this.area = el('div.stage-area', this.box);
    const b = (ic, tip, run, key) => el('button.icon-btn', { type: 'button', 'data-tip': tip, 'data-key': key || null, 'aria-label': t(tip), html: icon(ic, 18), onclick: run });
    this.playBtn = b('play', 'Play', () => this.player.toggle(), 'Space'); this.playBtn.classList.add('play');
    this.loopBtn = b('loop', 'Play only this subtitle', () => this.actions.playCue());
    this.timeIn = el('input.stage-time', { type: 'text', 'aria-label': t('Time'), spellcheck: 'false' });
    this.timeIn.addEventListener('change', () => { const v = parseTime(this.timeIn.value); if (v != null) this.player.seek(v); this.timeIn.blur(); this.tick(); });
    this.total = el('span.stage-total');
    this.rate = selectEl([0.5, 0.75, 1, 1.25, 1.5, 2].map(r => [r, `${r}×`]), 1, v => this.player.setRate(+v)); this.rate.setAttribute('aria-label', t('Speed')); this.rate.dataset.tip = 'Speed';
    this.muteBtn = b('volume', 'Sound on or off', () => { const v = this.player.video; v.muted = !v.muted; this.controls(); });
    this.addBtn = el('button.btn.sm', { type: 'button', onclick: () => this.actions.openMedia() }, el('span', { html: icon('film', 14) }), el('span.lbl', t('Add video or sound'))); this.addBtn.setAttribute('aria-label', t('Add video or sound')); this.addBtn.dataset.tip = 'Add video or sound';
    this.aspect = selectEl(Object.keys(ASPECTS).map(a => [a, a]), '16:9', v => this.doc.change('Picture format', d => d.setup_({ aspect: v }))); this.aspect.setAttribute('aria-label', t('Picture format')); this.aspect.dataset.tip = 'Picture format';
    this.tapBar = el('div.tap-bar');
    this.stage = el('div.stage', this.area, this.tapBar,
      el('div.stage-ctl', b('skipStart', 'Previous subtitle', () => this.actions.step(-1)), this.playBtn, b('skipEnd', 'Next subtitle', () => this.actions.step(1)), this.loopBtn, this.timeIn, this.total, el('div.grow'), this.addBtn, this.aspect, this.rate, this.muteBtn));
    this.split = el('div.stage-split');
    this.root.replaceChildren(el('div.list-side', this.headRow, el('div.list-scroll', this.list, this.empty)), this.split, this.stage);
    this.scroll = this.root.querySelector('.list-scroll');
    // A new width of the picture is a new width of the list, so its text field needs a new height
    new ResizeObserver(() => { this.size(); this.root.querySelectorAll('.cue textarea').forEach(grow); }).observe(this.area);
    this.canvas.addEventListener('click', e => {
      const r = this.canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * this.canvas.width, y = (e.clientY - r.top) / r.height * this.canvas.height;
      const hit = this.boxes.find(o => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h);
      if (hit) this.doc.select(hit.id); else this.player.toggle();
    });
    this.list.addEventListener('pointerdown', e => this.down(e));
    this.list.addEventListener('dblclick', e => { if (e.target.closest('.c-n, .c-time, .c-stat')) this.actions.playCue(); });
    this.list.addEventListener('contextmenu', e => { const row = e.target.closest('.cue'); if (!row || e.target.closest('textarea, input')) return; e.preventDefault(); if (!this.doc.sel.has(row.dataset.id)) this.doc.select(row.dataset.id); this.actions.cueMenu(e.clientX, e.clientY); });
    const saved = prefs('stageWidth'); if (saved) this.root.style.setProperty('--stage-w', `${saved}%`);
    this.split.addEventListener('pointerdown', e => {
      e.preventDefault(); this.split.setPointerCapture(e.pointerId);
      const mv = ev => { const r = this.root.getBoundingClientRect(), v = Math.max(22, Math.min(68, (r.right - ev.clientX) / r.width * 100)); this.root.style.setProperty('--stage-w', `${v}%`); prefs('stageWidth', v); };
      const up = () => { this.split.removeEventListener('pointermove', mv); this.split.removeEventListener('pointerup', up); };
      this.split.addEventListener('pointermove', mv); this.split.addEventListener('pointerup', up);
    });
  }

  setDoc(doc) {
    for (const [ev, fn] of [['change', this.onChange], ['select', this.onSelect]]) { this.doc?.removeEventListener(ev, fn); doc?.addEventListener(ev, fn); }
    this.doc = doc;
    this.rows.clear(); this.list.replaceChildren();
    this.player.setDoc(doc); this.timeline.setDoc(doc);
    if (!doc) return;
    this.head(); this.update(true); this.size(); this.controls();
    this.scroll.scrollTop = 0;
  }

  // ─── The list ──────────────────────────────────────────────────────────────

  head() {
    const d = this.doc; this.root.dataset.view = state.view; document.body.dataset.view = state.view;
    if (!d) return;
    const tr = state.view === 'translate';
    this.headRow.replaceChildren(el('span.c-n', '#'), el('span.c-time', t('Time')), el('span.c-text', tr ? this.actions.languageSelect('lang') : t('Text')), ...(tr ? [el('span.c-tr', this.actions.languageSelect('trLang'), el('button.btn.sm.primary', { type: 'button', 'aria-label': t('Translate…'), onclick: () => this.actions.translate() }, el('span', { html: icon('translate', 14) }), el('span.lbl', t('Translate…'))))] : []), el('span.c-stat', { 'data-tip': 'Letters per second' }, t('Speed')));
  }

  update(all = false) {
    const d = this.doc;
    if (!d) return;
    this.bad = this.timeline.bad = problems(d.cues, d.limits);
    const seen = new Set();
    let prev = null;
    d.cues.forEach((c, i) => {
      seen.add(c.id);
      let row = this.rows.get(c.id);
      if (!row) { row = this.newRow(c.id); this.rows.set(c.id, row); }
      const bad = this.bad.get(c.id)?.join() || '', cur = c.id === d.cur;
      if (all || row.cue !== c || row.i !== i || row.bad !== bad || row.cur !== cur) this.fill(row, c, i, bad, cur);
      row.node.classList.toggle('picked', d.sel.has(c.id));
      const want = prev ? prev.nextSibling : this.list.firstChild;
      if (want !== row.node) this.list.insertBefore(row.node, want);
      prev = row.node;
    });
    for (const [id, r] of this.rows) if (!seen.has(id)) { r.node.remove(); this.rows.delete(id); }
    this.empty.hidden = d.cues.length > 0;
    if (!d.cues.length) this.empty.replaceChildren(el('div', { html: icon('subtitles', 34) }), el('p', t('No subtitles yet')), el('div.row.wrap.center', el('button.btn.primary', { type: 'button', onclick: () => this.actions.addCue() }, t('Write the first one')), el('button.btn', { type: 'button', onclick: () => this.actions.fromText() }, t('Paste a text…')), el('button.btn', { type: 'button', onclick: () => this.actions.speech() }, t('From the sound…'))));
    this.aspect.value = d.setup.aspect;
    this.total.textContent = `/ ${clock(d.length, 0)}`;
    this.size(); this.active = null; this.tick();
  }

  newRow(id) {
    const row = { cue: null, i: -1, bad: null, cur: null };
    row.n = el('span.c-n'); row.time = el('span.c-time'); row.text = el('div.c-text'); row.tr = el('div.c-tr'); row.stat = el('span.c-stat');
    row.node = el('div.cue', { role: 'listitem', dataset: { id } }, row.n, row.time, row.text, row.tr, row.stat);
    return row;
  }
  fill(row, c, i, bad, cur) {
    const d = this.doc, tr = state.view === 'translate', turned = row.cur !== cur || row.tv !== tr;
    Object.assign(row, { cue: c, i, bad, cur, tv: tr });
    row.node.classList.toggle('cur', cur);
    row.n.textContent = i + 1;
    const cps = speed(c), dur = (c.end - c.start) / 1000;
    row.stat.replaceChildren(el(cps > d.limits.cps + 0.5 ? 'b.hot' : 'b', Number.isFinite(cps) ? Math.round(cps) : '–'), bad ? el('i.c-bad', { 'data-tip': bad.split(',').map(k => t(KINDS[k][0])).join(' · '), html: icon('warn', 14) }) : '');
    if (cur) {
      if (turned || !row.inputs) {
        row.inputs = ['start', 'end'].map(k => { const n = el('input.time-in', { type: 'text', spellcheck: 'false', 'aria-label': t(k === 'start' ? 'Start' : 'End') }); n.addEventListener('change', () => { const v = parseTime(n.value); if (v != null) this.actions.setTime(k, v); n.value = clock(row.cue[k]); }); n.addEventListener('keydown', e => { if (/^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); this.actions.setTime(k, row.cue[k] + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 1000 : 100), true); n.value = clock(row.cue[k]); } }); return n; });
        row.time.replaceChildren(...row.inputs, row.dur = el('small'));
        row.edit = this.editor(row, 'text'); row.text.replaceChildren(row.edit);
        row.editTr = tr ? this.editor(row, 'tr') : null; row.tr.replaceChildren(...(tr ? [row.editTr] : []));
        requestAnimationFrame(() => { for (const n of [row.edit, row.editTr]) if (n?.isConnected) grow(n); });
      }
      row.inputs.forEach((n, k) => { if (document.activeElement !== n) n.value = clock(k ? c.end : c.start); });
      row.dur.textContent = `${dur.toFixed(2)} s`;
      for (const [n, v] of [[row.edit, c.text], [row.editTr, c.tr]]) if (n && n.value !== v) { const at = n.selectionStart; n.value = v; if (document.activeElement === n) n.setSelectionRange(at, at); grow(n); }
    } else {
      row.inputs = row.edit = row.editTr = null;
      row.time.replaceChildren(el('span', clock(c.start)), el('span', clock(c.end)));
      row.text.replaceChildren(...rich(c.text));
      if (!plain(c.text).trim()) row.text.replaceChildren(el('em', t('Without text')));
      row.tr.replaceChildren(...(tr ? (c.tr.trim() ? rich(c.tr) : [el('em', t('Not translated yet'))]) : []));
    }
  }
  editor(row, k) {
    const n = el('textarea', { rows: 1, spellcheck: 'true', lang: this.doc.setup[k === 'tr' ? 'trLang' : 'lang'] || null, dataset: { k }, placeholder: t(k === 'tr' ? 'Translation' : 'Text'), 'aria-label': t(k === 'tr' ? 'Translation' : 'Text') });
    n.value = row.cue[k];
    n.addEventListener('input', () => { grow(n); this.actions.type(row.cue.id, k, n.value); });
    n.addEventListener('keydown', e => this.actions.editorKey(e, n, k));
    return n;
  }
  down(e) {
    const row = e.target.closest('.cue');
    if (!row || e.button || !this.doc) return;
    const id = row.dataset.id, was = this.doc.cur === id, inText = e.target.closest('.c-text, .c-tr');
    if (e.target.closest('textarea, input') && !e.shiftKey && !e.ctrlKey && !e.metaKey) { if (this.doc.sel.size > 1) { this.doc.sel = new Set(); this.doc.select(id); } return; }
    const add = e.ctrlKey || e.metaKey;
    if (add || e.shiftKey) e.preventDefault();
    if (!add && !e.shiftKey && was && this.doc.sel.size > 1) this.doc.sel = new Set();
    this.doc.select(id, { add, range: e.shiftKey });
    if (add || e.shiftKey) return;
    if (!this.player.playing) this.player.seek(this.doc.current.start);
    // With a finger the keyboard only comes up on the second tap
    if (inText && (e.pointerType !== 'touch' || was)) { e.preventDefault(); this.focus(inText.classList.contains('c-tr') ? 'tr' : 'text'); }
  }
  focus(k = 'text', at = null) {
    const row = this.rows.get(this.doc?.cur), n = k === 'tr' ? row?.editTr : row?.edit;
    if (!n) return;
    n.focus({ preventScroll: true });
    const p = at ?? n.value.length; n.setSelectionRange(p, p);
  }
  select() {
    const d = this.doc;
    for (const r of this.rows.values()) {
      const cur = r.cue.id === d.cur;
      if (r.cur !== cur) this.fill(r, r.cue, r.i, r.bad, cur);
      r.node.classList.toggle('picked', d.sel.has(r.cue.id));
    }
    this.reveal(d.cur);
    if (d.current) this.timeline.follow(d.current.start, true);
  }
  reveal(id) {
    const n = this.rows.get(id)?.node;
    if (!n) return;
    const a = this.scroll.getBoundingClientRect(), b = n.getBoundingClientRect();
    if (b.top < a.top + 8 || b.bottom > a.bottom - 8) this.scroll.scrollTop += b.top - a.top - a.height * 0.35;
  }

  // ─── The picture ───────────────────────────────────────────────────────────

  size() {
    if (!this.doc) return;
    const [w, h] = this.doc.size, W = this.area.clientWidth - 24, H = this.area.clientHeight - 24;
    if (W < 20 || H < 20) return;
    const k = Math.min(W / w, H / h), cw = Math.round(w * k), ch = Math.round(h * k), r = Math.min(2, devicePixelRatio || 1);
    this.box.style.width = `${cw}px`; this.box.style.height = `${ch}px`;
    if (this.canvas.width !== Math.round(cw * r) || this.canvas.height !== Math.round(ch * r)) { this.canvas.width = Math.round(cw * r); this.canvas.height = Math.round(ch * r); }
    this.paint();
  }
  controls() {
    const m = this.doc?.media, play = this.player.playing;
    this.playBtn.innerHTML = icon(play ? 'pause' : 'play', 18); this.playBtn.dataset.tip = play ? 'Pause' : 'Play'; this.playBtn.setAttribute('aria-label', t(play ? 'Pause' : 'Play'));
    this.addBtn.hidden = !!m; this.aspect.hidden = m?.kind === 'video'; this.muteBtn.hidden = !m;
    this.muteBtn.innerHTML = icon(this.player.video.muted ? 'volumeOff' : 'volume', 18);
    this.total.textContent = this.doc ? `/ ${clock(this.doc.length, 0)}` : '';
  }
  tick() {
    const d = this.doc;
    if (!d) return;
    const ms = this.player.time;
    if (document.activeElement !== this.timeIn) this.timeIn.value = clock(ms, 1);
    // Mark the spoken row; while playing the list scrolls along
    const now = d.cues.filter(c => c.start <= ms && ms < c.end).map(c => c.id), key = now.join();
    if (key !== this.active) {
      for (const id of (this.active || '').split(',')) this.rows.get(id)?.node.classList.remove('live');
      for (const id of now) this.rows.get(id)?.node.classList.add('live');
      this.active = key;
      if (this.player.playing && now.length && !this.list.contains(document.activeElement)) this.reveal(now[0]);
    }
    if (this.player.playing) this.timeline.follow(ms); else this.timeline.draw();
    this.actions.onTime?.(ms);
    this.paint();
  }
  /** What is shown: the original, the translation or both. */
  get which() { return state.view === 'translate' || (this.doc?.translated && prefs('show') === 'tr') ? 'tr' : prefs('show') === 'both' && this.doc?.translated ? 'both' : 'text'; }
  paint() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.paintNow(); }); } }
  paintNow() {
    const d = this.doc;
    if (!d || !this.canvas.width) return;
    const ctx = this.canvas.getContext('2d'), { width: W, height: H } = this.canvas, film = d.media?.kind === 'video';
    this.player.video.hidden = !film;
    ctx.clearRect(0, 0, W, H);
    if (!film) { ctx.save(); drawBackdrop(ctx, d.setup.back, W, H, this.player.time / 1000); ctx.restore(); }
    if (this.font !== d.style.font) { this.font = d.style.font; loadFont(this.font).then(() => this.paint()); }
    let ms = this.player.time, cues = d.at(ms);
    // While a style is being set, the selected subtitle is always there to be looked at
    if (!cues.length && state.view === 'look' && !this.player.playing && d.current) { cues = [d.current]; ms = Math.round((d.current.start + d.current.end) / 2); }
    this.boxes = drawCues(ctx, W, H, cues, d.style, ms, { which: this.which });
  }
}
