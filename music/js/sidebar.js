// sidebar.js
// Left panel: the loop library, the instruments, and the song itself (generator, key,
// chords, swing and sections).

import { on, prefs } from './store.js';
import { el, showMenu, selectEl, segmented } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { STYLES, KINDS, LOOPS, loopNotes } from './loops.js';
import { INSTRUMENTS, GROUPS } from './instruments.js';
import { KITS } from './kits.js';
import { previewClip } from './engine.js';
import { uid, mergeFx } from './doc.js';
import { NOTE_NAMES, pitchClass, chordName, PROGRESSIONS, progressionName, sameChords } from './theory.js';
import { sectionColor } from './timeline.js';

const TABS = [['loops', 'loop', 'Loops'], ['sounds', 'piano', 'Instruments'], ['song', 'sliders', 'Song']];
const KIND_ICONS = { drums: 'drum', bass: 'bassClef', chords: 'chord', melody: 'wave' };
const GROUP_ICONS = ['piano', 'guitar', 'bassClef', 'synth', 'pad', 'horn', 'bell'];

export class Sidebar {
  constructor({ rail, panel, timeline, player, actions }) {
    Object.assign(this, { rail, panel, timeline, player, actions }); this.tab = prefs('side') || 'loops'; this.style = prefs('loopStyle') || 'all'; this.kind = 'all'; this.query = ''; this.playing = null;
    rail.replaceChildren(...TABS.map(([id, ic, label]) => el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { id }, html: icon(ic, 20), onclick: () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id) })));
    if (prefs('sideOpen') === false) document.body.classList.add('side-collapsed');
    on('transport', () => { if (this.player.playing) this.stop(); });
  }
  setSong(song) { this.stop(); this.song = song; if (song) this.render(); }
  show(id) { document.body.classList.toggle('side-collapsed', !id); prefs('sideOpen', !!id); if (id) { this.tab = id; prefs('side', id); } this.render(); }
  mark() { const open = !document.body.classList.contains('side-collapsed'); for (const b of this.rail.children) { const o = open && b.dataset.id === this.tab; b.classList.toggle('on', o); b.setAttribute('aria-selected', String(o)); } }
  /** Called after every edit; only the Song tab shows song data. */
  update() { if (this.tab === 'song' && !this.panel.contains(document.activeElement?.closest?.('input[type=range]'))) this.render(); else if (this.tab === 'loops') this.key !== this.keyNow() && this.render(); }
  keyNow() { const s = this.song; return s ? `${s.key.root}${s.key.mode}` : ''; }
  render() {
    this.mark(); if (!this.song || document.body.classList.contains('side-collapsed')) return; this.key = this.keyNow(); const scroll = this.panel.querySelector('.side-view')?.scrollTop || 0, same = this.shown === this.tab;
    this.panel.replaceChildren(...{ loops: () => this.loops(), sounds: () => this.sounds(), song: () => this.songTab() }[this.tab]()); this.shown = this.tab; if (same) this.panel.querySelector('.side-view').scrollTop = scroll;
  }

  // ─── Loops ─────────────────────────────────────────────────────────────────

  loops() {
    const chips = (list, value, pick) => el('div.chips', list.map(([id, name]) => el('button.chip', { 'aria-pressed': String(id === value), onclick: () => pick(id) }, t(name))));
    const search = el('input.input', { type: 'search', placeholder: t('Search loops'), value: this.query, 'aria-label': t('Search loops') });
    search.addEventListener('input', () => { this.query = search.value; this.fill(); }); search.addEventListener('keydown', e => e.stopPropagation());
    this.list = el('div.loop-list'); this.fill();
    const styles = selectEl([['all', 'All styles'], ...STYLES.map(s => [s.id, s.name])], this.style, v => { this.style = v; prefs('loopStyle', v); this.fill(); });
    styles.setAttribute('aria-label', t('Style'));
    return [el('div.side-head', t('Loops')), el('div.side-tools', search, styles,
      chips([['all', 'All'], ...KINDS], this.kind, id => { this.kind = id; this.render(); })),
    el('div.side-view', this.list, el('p.side-note', t('Every loop follows the key, chords and tempo of your song. Click to listen, drag into the song to use it.')))];
  }
  fill() {
    const q = this.query.trim().toLowerCase(), list = LOOPS.filter(l => (this.style === 'all' || l.style === this.style) && (this.kind === 'all' || l.kind === this.kind) && (!q || `${t(l.name)} ${l.name} ${t(STYLES.find(s => s.id === l.style).name)}`.toLowerCase().includes(q)));
    this.list.replaceChildren(...(list.length ? list.map(l => this.loopRow(l)) : [el('p.side-note', t('No loop matches.'))]));
  }
  loopRow(l) {
    const st = STYLES.find(s => s.id === l.style), row = el(`div.loop-row.k-${l.kind}`, { dataset: { id: l.id }, role: 'button', tabindex: 0, 'aria-label': t(l.name) },
      el('span.loop-ic', { html: icon(KIND_ICONS[l.kind], 16) }), el('span.loop-tx', el('b', t(l.name)), el('span', t(st.name))), el('span.loop-pre', { 'aria-hidden': 'true' }), el('button.icon-btn.sm.loop-add', { 'data-tip': 'Add at the playhead', html: icon('plus', 15), onclick: e => { e.stopPropagation(); this.actions.addLoop(l.id); } }));
    row.querySelector('.loop-pre').append(this.sketch(l)); if (this.playing?.id === l.id) row.classList.add('playing');
    row.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.actions.addLoop(l.id); } });
    this.dragSource(row, { len: () => loopNotes(l.id, this.song).size, fits: tr => tr.kind === (l.kind === 'drums' ? 'drums' : 'inst'), click: () => this.preview(l), drop: (id, start) => this.actions.addLoop(l.id, id, start) });
    return row;
  }
  /** A tiny picture of the notes. */
  sketch(l) {
    const { notes, size } = loopNotes(l.id, this.song), c = document.createElement('canvas'), d = devicePixelRatio || 1; c.width = 64 * d; c.height = 22 * d; const g = c.getContext('2d'); g.scale(d, d); g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--text-3'); const ps = [...new Set(notes.map(n => n.p))].sort((a, b) => a - b), lo = ps[0], hi = ps.at(-1), span = Math.min(size, l.kind === 'drums' ? 8 : size);
    for (const n of notes) if (n.b < span) { const y = l.kind === 'drums' ? ps.indexOf(n.p) / Math.max(1, ps.length - 1) : (n.p - lo) / Math.max(1, hi - lo); g.fillRect(n.b / span * 64, 19 - y * 17, l.kind === 'drums' ? 1.6 : Math.max(1.4, n.d / span * 64 - .5), 2); } return c;
  }
  async preview(l) {
    if (this.playing?.id === l.id) { this.stop(); return; } this.stop(); if (this.player.playing) this.player.pause(); const me = this.playing = { id: l.id, stop: null }; this.markPlaying();
    const s = this.song, { notes, size } = loopNotes(l.id, s), drums = l.kind === 'drums', style = STYLES.find(q => q.id === l.style), tr = { id: 'preview', kind: drums ? 'drums' : 'inst', inst: l.inst, kit: style.kit, pads: {}, sound: { tone: 0, attack: 0, release: 0, octave: 0 }, vol: drums ? -3 : l.kind === 'chords' ? -9 : -6, pan: 0, mute: false, solo: false, fx: mergeFx(drums ? {} : { reverb: { room: 'plate', mix: .12 } }), auto: { vol: [], pan: [], filter: [] } };
    const stop = await previewClip(s, tr, { id: uid('c'), type: 'notes', len: size, off: 0, size, loop: true, mute: false, notes }); if (this.playing !== me) stop(); else me.stop = stop;
  }
  stop() { if (this.playing) { this.playing.stop?.(); this.playing = null; this.markPlaying(); } }
  markPlaying() { for (const r of this.panel.querySelectorAll('.loop-row')) r.classList.toggle('playing', r.dataset.id === this.playing?.id); }

  /** Click or drag with the mouse; on a touch screen a tap plays and the plus button adds. */
  dragSource(node, { len, fits, click, drop }) {
    node.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('button')) return; const x0 = e.clientX, y0 = e.clientY, touch = e.pointerType === 'touch'; let ghost = null, at = null;
      const mv = ev => {
        if (touch) return; if (!ghost) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; ghost = el('div.drag-ghost', node.querySelector('b')?.textContent || ''); document.body.append(ghost); document.body.classList.add('dragging-loop'); }
        ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`; at = this.timeline.target(ev.clientX, ev.clientY, len(), fits); this.timeline.setGhost(at);
      };
      const end = ev => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); ghost?.remove(); document.body.classList.remove('dragging-loop'); this.timeline.setGhost(null); return ev; };
      const up = ev => { end(); if (ghost) { if (at) drop(at.trackId, at.start); } else if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 8) click(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', end);
    });
  }

  // ─── Instruments ───────────────────────────────────────────────────────────

  sounds() {
    const row = (name, desc, ic, play, add) => { const n = el('div.sound-row', { role: 'button', tabindex: 0, 'aria-label': t(name) }, el('span.loop-ic', { html: icon(ic, 16) }), el('span.loop-tx', el('b', t(name)), desc ? el('span', t(desc)) : null), el('button.icon-btn.sm.loop-add', { 'data-tip': 'Add as a new track', html: icon('plus', 15), onclick: e => { e.stopPropagation(); add(); } })); n.addEventListener('click', play); n.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); } }); return n; };
    const a = this.actions;
    return [el('div.side-head', t('Instruments')), el('div.side-view',
      el('div.side-group', t('Drums')), ...KITS.map(k => row(k.name, k.desc, 'drum', () => a.tryKit(k.id), () => a.addTrack('drums', { kit: k.id }))),
      ...GROUPS.flatMap((g, i) => [el('div.side-group', t(g)), ...INSTRUMENTS.filter(x => x.group === i && !x.sampler).map(x => row(x.name, null, GROUP_ICONS[i], () => a.tryInst(x.id), () => a.addTrack('inst', { inst: x.id })))]),
      el('div.side-group', t('Your own')), row('Your own sound', 'Play any recording on the keys', 'wave', () => a.addSampler(), () => a.addSampler()), row('Voice or instrument', 'Record with a microphone or cable', 'mic', () => a.addTrack('audio'), () => a.addTrack('audio')),
      el('p.side-note', t('Click to listen. The plus button adds a new track.')))];
  }

  // ─── Song ──────────────────────────────────────────────────────────────────

  songTab() {
    const s = this.song, a = this.actions, key = s.key, flats = NOTE_NAMES.map((_, i) => [i, pitchClass(i, { root: i, mode: key.mode })]), changeChords = (label, fn) => s.change(label, () => { fn(); s.refreshLoops(); });
    const chordBtn = (deg, i) => el('button.chord-btn', { 'data-menu-trigger': '', 'data-tip': 'Change this chord', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu([...[0, 1, 2, 3, 4, 5, 6].map(d => ({ label: chordName(key, d), raw: true, checked: () => d === deg, action: () => { changeChords('Change chord', () => { s.chords[i] = d; }); a.hearChord(d); } })), '-', { label: 'Remove chord', disabled: s.chords.length < 2, action: () => changeChords('Remove chord', () => s.chords.splice(i, 1)) }], r.left, r.bottom + 4); } }, el('b', chordName(key, deg)), el('span', `${i + 1}`));
    const names = PROGRESSIONS[key.mode], cur = names.findIndex(p => sameChords(p, s.chords));
    return [el('div.side-head', t('Song')), el('div.side-view.song-tab',
      el('div.make-card', el('b', t('Make me a song')), el('span', t('Pick a style and a mood and get a complete song you can change.')), el('button.btn.primary.block', { onclick: () => a.makeSong() }, el('span', { html: icon('dice', 16) }), t('Make a song…')), s.made ? el('button.btn.block', { onclick: () => a.remake(), 'data-tip': 'Same style and mood, new music' }, el('span', { html: icon('dice', 16) }), t('Another one')) : null),
      el('div.insp-sec', el('h3', t('Key')), el('div.row', selectEl(flats, key.root, v => s.change('Change key', () => s.setKey(+v, key.mode))), segmented([['major', 'Major'], ['minor', 'Minor']], key.mode, v => s.change('Change key', () => s.setKey(key.root, v)))),
        el('p.hint', t(key.mode === 'major' ? 'Major sounds bright and happy.' : 'Minor sounds serious or sad.'))),
      el('div.insp-sec', el('h3', t('Chords')), el('div.chord-row', s.chords.map(chordBtn), s.chords.length < 8 ? el('button.chord-btn.add', { 'data-tip': 'Add a chord', html: icon('plus', 15), onclick: () => changeChords('Add chord', () => s.chords.push(0)) }) : null),
        selectEl([...(cur < 0 ? [['', 'Your own chords']] : []), ...names.map((p, i) => [i, progressionName(key, p)])], cur < 0 ? '' : cur, v => { if (v !== '') changeChords('Change chords', () => { s.chords = [...names[+v]]; }); }), el('p.hint', t('One chord per bar. All loops play them.'))),
      el('div.insp-sec', el('h3', t('Swing')), this.swing()),
      el('div.insp-sec', el('h3', t('Sections')), ...[...s.sections].sort((x, y) => x.start - y.start).map(sec => el('div.sec-row', { style: { '--c': sectionColor(sec.name) } }, el('button.sec-go', { onclick: () => { this.player.seek(sec.start); this.timeline.show(sec.start); }, 'data-tip': 'Go there' }, el('i'), el('span', sec.name), el('em', t(s.barsOf(sec.len) === 1 ? '1 bar' : '{n} bars', { n: s.barsOf(sec.len) }))), el('button.icon-btn.xs', { 'data-tip': 'More', 'data-menu-trigger': '', html: icon('more', 14), onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(a.sectionMenu(sec), r.left, r.bottom + 4); } }))),
        el('button.btn.sm', { onclick: () => a.addSection() }, el('span', { html: icon('plus', 14) }), t('Add section'))))];
  }
  swing() {
    const s = this.song, out = el('span.slider-val', `${s.swing} %`), inp = el('input.slider', { type: 'range', min: 0, max: 100, step: 1, value: s.swing, 'aria-label': t('Swing') }); let before = null;
    inp.addEventListener('input', () => { before ||= s.snapshot(); s.swing = +inp.value; out.textContent = `${s.swing} %`; }); inp.addEventListener('change', () => { if (before) s.commit('Change swing', before); before = null; }); return el('div.slider-row', inp, out);
  }
}
