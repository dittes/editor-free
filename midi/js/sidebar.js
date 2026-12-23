// sidebar.js
// Left sidebar: Tracks (instrument, channel, mute/solo, volume, pan),
// Templates & Chords (starter projects, chord and progression helper) and
// Events (a searchable list of every MIDI event in the song).

import { state, emit, on, saveToolOpts } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { TEMPLATES, PROGRESSIONS, DRUM_PATTERNS } from './templates.js';
import { CC_NAMES } from './viewer.js';

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.panel = panel; this.actions = actions;
    this.tab = localStorage.getItem('midistudio.sidetab') || 'tracks';
    if (!['tracks', 'templates', 'events'].includes(this.tab)) this.tab = 'tracks';
    this.doc = null;
    this.query = '';
    const tabs = [['tracks', 'tracks', 'Tracks'], ['templates', 'chord', 'Templates & Chords'], ['events', 'events', 'Events']];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { tracks: el('div.side-view.tracks-view'), templates: el('div.side-view.tpl-view'), events: el('div.side-view.events-view') };
    this.headers = {
      tracks: this.header('Tracks', [['addTrack', 'Add track', () => emit('trackcmd', { cmd: 'add' })], ['drum', 'Add drum track', () => emit('trackcmd', { cmd: 'addDrums' })]]),
      templates: this.header('Templates & Chords'),
      events: this.header('Events'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    on('playhead', () => this.tab === 'events' && this.markCurrent());
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 16), onclick: fn })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    localStorage.setItem('midistudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.refresh();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = e => { if (e.detail?.reason !== 'live') this.refresh(e.detail?.reason); };
    doc?.addEventListener('change', this.onChange);
    this.refresh();
  }

  refresh(reason) {
    if (this.tab === 'tracks') this.renderTracks();
    if (this.tab === 'templates' && reason !== 'select') this.renderTemplates();
    if (this.tab === 'events') this.renderEvents();
  }

  // ─── Tracks ────────────────────────────────────────────────────────────────

  renderTracks() {
    const v = this.views.tracks;
    const doc = this.doc;
    if (!doc) { v.replaceChildren(el('div.side-empty', el('span', { html: icon('tracks', 28) }), el('p', t('Open or create a project to see its tracks.')))); return; }
    const keep = document.activeElement?.closest?.('.tracks-view') ? document.activeElement.dataset.key : null;
    const live = (label, apply) => {
      let before = null;
      return {
        input: val => { before ??= doc.snapshot(); apply(val); doc.live(); emit('mixer'); },
        commit: () => { if (before) doc.commitFrom(label, before); before = null; },
      };
    };
    const cards = doc.tracks.map((tr, i) => {
      const on = tr.id === doc.activeTrackId;
      const name = el('input.input.tc-name', { value: tr.name, 'aria-label': t('Track name'), dataset: { key: `name${i}` } });
      name.addEventListener('change', () => doc.change('Rename track', () => { doc.track(tr.id).name = name.value.trim() || tr.name; }));
      name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
      const mute = el('button.th-btn.mute', { 'aria-pressed': String(tr.muted), 'data-tip': 'Mute', onclick: () => emit('trackcmd', { id: tr.id, cmd: 'mute' }) }, 'M');
      const solo = el('button.th-btn.solo', { 'aria-pressed': String(tr.solo), 'data-tip': 'Solo', onclick: () => emit('trackcmd', { id: tr.id, cmd: 'solo' }) }, 'S');
      const more = el('button.icon-btn.sm', { 'data-tip': 'More', html: icon('more', 16), 'data-menu-trigger': '' });
      more.addEventListener('click', e => { const r = more.getBoundingClientRect(); emit('trackmenu', { id: tr.id, x: r.left, y: r.bottom + 2 }); e.stopPropagation(); });
      const inst = instrumentSelect(tr, v2 => doc.change('Change instrument', () => {
        const x = doc.track(tr.id);
        if (v2 === 'drums') { x.channel = ops.DRUM_CH; x.program = 0; }
        else { x.program = +v2; if (x.channel === ops.DRUM_CH) x.channel = freeChannel(doc, x.id); }
      }));
      inst.dataset.key = `inst${i}`;
      const chan = el('select.input.tc-ch', { 'aria-label': t('Channel'), dataset: { key: `ch${i}` } },
        ...Array.from({ length: 16 }, (_, c) => el('option', { value: c, selected: c === tr.channel }, c === ops.DRUM_CH ? `${c + 1} · ${t('Drums')}` : String(c + 1))));
      chan.addEventListener('change', () => doc.change('Change channel', () => { doc.track(tr.id).channel = +chan.value; }));
      const vol = live('Track volume', val => { doc.track(tr.id).volume = val; });
      const pan = live('Pan', val => { doc.track(tr.id).pan = val; });
      const volIn = el('input.slider', { type: 'range', min: 0, max: 127, value: tr.volume, 'aria-label': t('Volume'), dataset: { key: `vol${i}` } });
      const volOut = el('span.slider-val', String(tr.volume));
      volIn.addEventListener('input', () => { volOut.textContent = volIn.value; vol.input(+volIn.value); });
      volIn.addEventListener('change', vol.commit);
      const panIn = el('input.slider', { type: 'range', min: 0, max: 127, value: tr.pan, 'aria-label': t('Pan'), dataset: { key: `pan${i}` } });
      const panOut = el('span.slider-val', panLabel(tr.pan));
      panIn.addEventListener('input', () => { panOut.textContent = panLabel(+panIn.value); pan.input(+panIn.value); });
      panIn.addEventListener('change', pan.commit);
      panIn.addEventListener('dblclick', () => { panIn.value = 64; panOut.textContent = panLabel(64); pan.input(64); pan.commit(); });
      const card = el(`div.track-card${on ? '.on' : ''}`, { dataset: { id: tr.id } },
        el('div.row', el('span.tc-color', { style: { '--c': tr.color } }), name, mute, solo, more),
        el('div.tc-row', el('span.tc-label', t('Sound')), inst),
        el('div.tc-row', el('span.tc-label', t('Channel')), chan),
        el('div.tc-row', el('span.tc-label', t('Volume')), el('div.slider-row', volIn, volOut)),
        el('div.tc-row', el('span.tc-label', t('Pan')), el('div.slider-row', panIn, panOut)),
        el('div.tc-meta', t('{n} notes', { n: tr.notes.length.toLocaleString() })));
      card.addEventListener('pointerdown', e => { if (!e.target.closest('input,select,button')) emit('activetrack', tr.id); });
      card.addEventListener('focusin', () => { if (doc.activeTrackId !== tr.id) emit('activetrack', tr.id, { keepFocus: true }); });
      return card;
    });
    v.replaceChildren(el('div.track-list', ...cards,
      el('div.row.add-row', el('button.btn.sm', { onclick: () => emit('trackcmd', { cmd: 'add' }) }, el('span', { html: icon('addTrack', 14) }), t('Add track')),
        el('button.btn.sm', { onclick: () => emit('trackcmd', { cmd: 'addDrums' }) }, el('span', { html: icon('drum', 14) }), t('Add drum track')))));
    if (keep) v.querySelector(`[data-key="${keep}"]`)?.focus();
  }

  // ─── Templates & chords ────────────────────────────────────────────────────

  renderTemplates() {
    const v = this.views.templates;
    const c = state.opts.chord;
    const tpls = TEMPLATES.map(tp => el('button.tpl-card', { onclick: () => this.actions.newFromTemplate(tp.id), dataset: { tpl: tp.id } },
      el('span.tpl-ico', { html: icon(tp.icon, 20) }), el('span.tpl-text', el('strong', t(tp.name)), el('span', t(tp.desc)))));
    const rootSel = el('select.input', { 'aria-label': t('Root') }, ...ops.PITCH_CLASSES.map((n, i) => el('option', { value: i, selected: i === c.root }, n)));
    rootSel.addEventListener('change', () => { c.root = +rootSel.value; saveToolOpts(); });
    const octSel = el('select.input', { 'aria-label': t('Octave') }, ...[2, 3, 4, 5, 6].map(o => el('option', { value: o, selected: o === c.octave }, String(o))));
    octSel.addEventListener('change', () => { c.octave = +octSel.value; saveToolOpts(); });
    const lenSel = el('select.input', { 'aria-label': t('Length') }, ...[[1, '1 beat'], [2, '2 beats'], [4, '1 bar'], [8, '2 bars']].map(([b, l]) => el('option', { value: b, selected: b === c.length }, t(l))));
    lenSel.addEventListener('change', () => { c.length = +lenSel.value; saveToolOpts(); });
    const types = [['maj', 'Major'], ['min', 'Minor'], ['7', '7'], ['maj7', 'maj7'], ['m7', 'm7'], ['sus2', 'sus2'], ['sus4', 'sus4'], ['dim', 'dim'], ['aug', 'aug'], ['add9', 'add9']];
    const chordBtns = types.map(([k, l]) => el('button.btn.sm.chord-btn', { dataset: { chord: k }, onclick: () => { c.type = k; saveToolOpts(); this.actions.insertChord(c.root + (c.octave + 1) * 12, k, c.length); } }, t(l)));
    const progs = PROGRESSIONS.map(pg => el('button.btn.sm.block.prog-btn', { onclick: () => this.actions.insertProgression(pg, c.root + (c.octave + 1) * 12, c.length) }, pg.name));
    const bars = el('select.input', { 'aria-label': t('Length') }, ...[[1, '1 bar'], [2, '2 bars'], [4, '4 bars'], [8, '8 bars']].map(([b, l]) => el('option', { value: b, selected: b === (c.drumBars || 2) }, t(l))));
    bars.addEventListener('change', () => { c.drumBars = +bars.value; saveToolOpts(); });
    const beats = DRUM_PATTERNS.map(p => el('button.btn.sm.drum-btn', { dataset: { drums: p.id }, onclick: () => this.actions.insertDrums(p.id, +bars.value) }, t(p.name), el('span', `${p.bpm} BPM`)));
    v.replaceChildren(el('div.tpl-wrap',
      el('div.info-h', t('Starter projects')),
      el('div.tpl-list', ...tpls),
      el('div.info-h', t('Drum patterns')),
      el('p.scope', t('Adds the pattern to the drum track, from the bar with the playhead. The tempo next to it is a suggestion.')),
      el('label.tfield.drum-len', el('span', t('Length')), bars),
      el('div.drum-list', ...beats),
      el('div.info-h', t('Insert a chord')),
      el('p.scope', t('Adds the chord at the playhead on the selected track.')),
      el('div.chord-opts', el('label.tfield', el('span', t('Root')), rootSel), el('label.tfield', el('span', t('Octave')), octSel), el('label.tfield', el('span', t('Length')), lenSel)),
      el('div.chord-grid', ...chordBtns),
      el('div.info-h', t('Chord progressions')),
      el('p.scope', t('Four chords in the key of the root note, one after another.')),
      el('div.prog-list', ...progs)));
  }

  // ─── Events ────────────────────────────────────────────────────────────────

  renderEvents() {
    const v = this.views.events;
    const doc = this.doc;
    if (!doc) { v.replaceChildren(el('div.side-empty', el('span', { html: icon('events', 28) }), el('p', t('Open or create a project to see its events.')))); return; }
    const search = el('input.input.ev-search', { type: 'search', placeholder: t('Search events…'), value: this.query, 'aria-label': t('Search events…'), dataset: { key: 'evq' } });
    const list = el('div.ev-list');
    const count = el('div.ev-count');
    const render = () => {
      const all = eventRows(doc);
      const q = this.query.trim().toLowerCase();
      const rows = q ? all.filter(r => r.search.includes(q)) : all;
      const MAX = 1500;
      const sel = new Set(doc.selectedNoteIds);
      list.replaceChildren(...rows.slice(0, MAX).map(r => {
        const row = el(`button.ev-row${r.noteId && sel.has(r.noteId) ? '.on' : ''}`, { dataset: { tick: r.tick } },
          el('span.ev-pos', doc.bbt(r.tick)),
          el('span.ev-type', { style: { '--c': r.color || 'var(--text-3)' } }, t(r.type)),
          el('span.ev-ch', r.ch != null ? String(r.ch + 1) : ''),
          el('span.ev-data', r.data));
        row.addEventListener('click', () => this.actions.gotoEvent(r));
        return row;
      }));
      count.textContent = rows.length > MAX ? t('Showing {n} of {m} events', { n: MAX.toLocaleString(), m: rows.length.toLocaleString() }) : t('{n} events', { n: rows.length.toLocaleString() });
    };
    search.addEventListener('input', () => { this.query = search.value; render(); });
    search.addEventListener('keydown', e => e.stopPropagation());
    render();
    const keep = document.activeElement?.dataset?.key === 'evq';
    v.replaceChildren(el('div.ev-top', search, count), el('div.ev-head', el('span', t('Position')), el('span', t('Event')), el('span', t('Ch')), el('span', t('Value'))), list);
    if (keep) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
  }

  markCurrent() {}
}

/** Every event of the song as list rows (tempo, time signature, program, controllers, notes). */
export function eventRows(doc) {
  const rows = [];
  for (const tm of doc.tempoMap) rows.push({ tick: tm.tick, type: 'Tempo', data: `${tm.bpm} BPM`, order: 0 });
  for (const s of doc.timeSignatures) rows.push({ tick: s.tick, type: 'Time signature', data: `${s.num}/${s.den}`, order: 0 });
  for (const tr of doc.tracks) {
    rows.push({ tick: 0, type: 'Program', ch: tr.channel, data: tr.channel === ops.DRUM_CH ? 'GM Drum Kit' : `${tr.program + 1} ${ops.GM_PROGRAMS[tr.program]}`, color: tr.color, trackId: tr.id, order: 1 });
    for (const c of tr.cc) rows.push({ tick: c.tick, type: 'Controller', ch: tr.channel, data: `CC ${c.controller}${CC_NAMES[c.controller] ? ` ${CC_NAMES[c.controller]}` : ''} = ${c.value}`, color: tr.color, trackId: tr.id, order: 2 });
    const drums = ops.isDrumTrack(tr);
    for (const n of tr.notes) rows.push({ tick: n.startTick, type: 'Note', ch: tr.channel, data: `${drums ? ops.GM_DRUMS[n.pitch] || ops.noteName(n.pitch) : ops.noteName(n.pitch)} · v${n.velocity} · ${n.durationTick}`, color: tr.color, trackId: tr.id, noteId: n.id, order: 3 });
  }
  rows.sort((a, b) => a.tick - b.tick || a.order - b.order);
  for (const r of rows) r.search = `${doc.bbt(r.tick)} ${t(r.type)} ${r.type} ${r.data} ${r.ch != null ? `ch${r.ch + 1}` : ''}`.toLowerCase();
  return rows;
}

const panLabel = v => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`);

function freeChannel(doc, exceptId) {
  const used = new Set(doc.tracks.filter(t => t.id !== exceptId).map(t => t.channel));
  for (let c = 0; c < 16; c++) if (c !== ops.DRUM_CH && !used.has(c)) return c;
  return 0;
}

/** The General MIDI instrument list, grouped by family, plus the drum kit. */
export function instrumentSelect(tr, onChange) {
  const s = el('select.input.tc-inst', { 'aria-label': t('Instrument') });
  s.append(el('option', { value: 'drums', selected: tr.channel === ops.DRUM_CH }, `🥁 ${t('Drum kit')}`));
  ops.GM_FAMILIES.forEach((fam, f) => {
    const g = el('optgroup', { label: t(fam) });
    for (let i = f * 8; i < f * 8 + 8; i++) g.append(el('option', { value: i, selected: tr.channel !== ops.DRUM_CH && tr.program === i }, `${i + 1}. ${ops.GM_PROGRAMS[i]}`));
    s.append(g);
  });
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

export { showMenu };
