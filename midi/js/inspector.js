// inspector.js
// Right-hand properties panel: the selected note(s) — pitch, start as
// Bar:Beat:Tick, length, velocity, channel — plus quick transforms (quantize,
// humanize, transpose) and scale highlighting. With nothing selected the
// transforms act on the whole track and the tool's help is shown.

import { state, emit, on, saveToolOpts } from './store.js';
import { el, segmented, selectEl, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { lenLabel } from './viewer.js';

const TOOL_HELP = {
  select: 'Click a note to select it, drag to move it, drag its right edge to change its length. Drag on empty space to select several. Double-click to add or remove a note.',
  draw: 'Click to add a note on the grid, drag to set its length. Click a note to move or resize it.',
  erase: 'Click or drag over notes to delete them.',
  hand: 'Drag to scroll. Pinch with two fingers or hold Ctrl and scroll to zoom.',
};
const TOOL_ICON = { select: 'select', draw: 'pencil', erase: 'eraser', hand: 'hand' };
const TOOL_NAME = { select: 'Select', draw: 'Draw', erase: 'Erase', hand: 'Hand' };

export class Inspector {
  constructor(root, roll, actions) {
    this.root = root; this.roll = roll; this.actions = actions;
    this.doc = null;
    on('tool', () => this.render());
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (!doc) { this.root.replaceChildren(); return; }
    this.onChange = e => { if (e.detail?.reason !== 'live') this.render(); else this.updateLive(); };
    doc.addEventListener('change', this.onChange);
    this.render();
  }

  /** During drags only refresh the numbers, not the whole panel. */
  updateLive() {
    const notes = this.doc.selectedNotes;
    if (!notes.length || !this.fields) return;
    const n = notes[0];
    const f = this.fields;
    if (document.activeElement?.closest?.('.inspector')) return;
    if (f.pitch) f.pitch.value = notes.length > 1 && notes.some(x => x.pitch !== n.pitch) ? '' : ops.noteName(n.pitch);
    if (f.start) f.start.value = this.doc.bbt(Math.min(...notes.map(x => x.startTick)));
    if (f.len) f.len.value = notes.some(x => x.durationTick !== n.durationTick) ? '' : lenLabel(n.durationTick, this.doc.ppq);
    if (f.vel) { const same = notes.every(x => x.velocity === n.velocity); f.vel.value = same ? n.velocity : ''; f.velSlider.value = n.velocity; }
  }

  numIn(value, key, label, attrs = {}) {
    const i = el('input.input', { value, 'aria-label': t(label), dataset: { key }, spellcheck: false, ...attrs });
    i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = value; i.blur(); } });
    i.addEventListener('focus', () => i.select());
    return i;
  }

  render() {
    const doc = this.doc;
    if (!doc) return;
    const keep = document.activeElement?.closest?.('.inspector') ? document.activeElement.dataset.key : null;
    const notes = doc.selectedNotes;
    const tr = doc.activeTrack;
    const drums = ops.isDrumTrack(tr);
    const secs = [];
    this.fields = null;

    // Title
    const title = notes.length ? [icon('piano', 18), notes.length === 1 ? t('1 note') : t('{n} notes', { n: notes.length })]
      : [icon(TOOL_ICON[state.tool] || 'sliders', 18), t(TOOL_NAME[state.tool] || 'Properties')];
    secs.push(el('div.insp-title', el('span', { html: title[0] }), el('span', title[1])));
    if (!notes.length) secs.push(el('p.insp-help', t(TOOL_HELP[state.tool] || TOOL_HELP.select)));

    // Selected notes
    if (notes.length) {
      const n = notes[0];
      const same = k => notes.every(x => x[k] === n[k]);
      const minStart = Math.min(...notes.map(x => x.startTick));
      const minPitch = Math.min(...notes.map(x => x.pitch));
      const pitch = this.numIn(same('pitch') ? (drums ? n.pitch : ops.noteName(n.pitch)) : '', 'pitch', 'Pitch', { placeholder: t('Mixed') });
      pitch.addEventListener('change', () => {
        const p = ops.parseNote(pitch.value);
        if (isNaN(p)) { pitch.classList.add('bad'); return; }
        pitch.classList.remove('bad');
        const d = p - (same('pitch') ? n.pitch : minPitch);
        doc.change('Change pitch', () => { for (const x of doc.selectedNotes) x.pitch = Math.max(0, Math.min(127, x.pitch + d)); });
      });
      const start = this.numIn(doc.bbt(minStart), 'start', 'Start');
      start.addEventListener('change', () => {
        const tk = doc.parseBBT(start.value);
        if (isNaN(tk)) { start.classList.add('bad'); return; }
        const d = tk - minStart;
        doc.change('Move notes', () => { for (const x of doc.selectedNotes) x.startTick = Math.max(0, x.startTick + d); doc.sortNotes(); });
      });
      const len = this.numIn(same('durationTick') ? lenLabel(n.durationTick, doc.ppq) : '', 'len', 'Length', { placeholder: t('Mixed'), list: 'lenList' });
      const lenList = el('datalist', { id: 'lenList' }, ...['1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/4.', '1/8.', '1/8T', '1/16T'].map(v => el('option', { value: v })));
      len.addEventListener('change', () => {
        const v = ops.parseLength(len.value.replace(/\s*ticks?$/i, ''), doc.ppq);
        if (!(v > 0)) { len.classList.add('bad'); return; }
        doc.change('Change length', () => { for (const x of doc.selectedNotes) x.durationTick = Math.round(v); });
      });
      const vel = this.numIn(same('velocity') ? n.velocity : '', 'vel', 'Velocity', { type: 'number', min: 1, max: 127, inputmode: 'numeric', placeholder: t('Mixed') });
      let before = null;
      const velSlider = el('input.slider', { type: 'range', min: 1, max: 127, value: n.velocity, 'aria-label': t('Velocity'), dataset: { key: 'velS' } });
      velSlider.addEventListener('input', () => { before ??= doc.snapshot(); for (const x of doc.selectedNotes) x.velocity = +velSlider.value; vel.value = velSlider.value; doc.live(); });
      velSlider.addEventListener('change', () => { if (before) doc.commitFrom('Change velocity', before); before = null; });
      vel.addEventListener('change', () => {
        const v = Math.round(+vel.value);
        if (!(v >= 1 && v <= 127)) { vel.classList.add('bad'); return; }
        doc.change('Change velocity', () => { for (const x of doc.selectedNotes) x.velocity = v; });
      });
      const ownTrack = doc.trackOfNote(n.id);
      const chan = el('select.input', { 'aria-label': t('Channel'), dataset: { key: 'chan' } },
        ...Array.from({ length: 16 }, (_, c) => el('option', { value: c, selected: ownTrack?.channel === c }, c === ops.DRUM_CH ? `${c + 1} · ${t('Drums')}` : String(c + 1))));
      chan.addEventListener('change', () => doc.change('Change channel', () => { const x = doc.track(ownTrack.id); if (x) x.channel = +chan.value; }));
      this.fields = { pitch, start, len, vel, velSlider };
      secs.push(el('div.insp-sec', el('h3', t('Note')),
        el('div.tgrid',
          el('label.tfield', el('span', t(drums ? 'Key' : 'Pitch')), pitch),
          el('label.tfield', el('span', t('Start (bar:beat:tick)')), start),
          el('label.tfield', el('span', t('Length')), len, lenList),
          el('label.tfield', el('span', t('Velocity')), vel)),
        el('div.slider-row', velSlider),
        drums && same('pitch') && ops.GM_DRUMS[n.pitch] ? el('p.scope', ops.GM_DRUMS[n.pitch]) : null,
        el('label.tfield', el('span', t('Channel (whole track)')), chan),
        el('div.row.wrap.btn-row',
          el('button.btn.sm', { onclick: () => this.actions.duplicate() }, el('span', { html: icon('duplicate', 14) }), t('Duplicate')),
          el('button.btn.sm', { onclick: () => this.actions.loopSelection() }, el('span', { html: icon('loop', 14) }), t('Loop')),
          el('button.btn.sm', { onclick: () => this.actions.deleteNotes() }, el('span', { html: icon('trash', 14) }), t('Delete')))));
    }

    // Grid
    const grid = selectEl([['1/4', '1/4'], ['1/8', '1/8'], ['1/16', '1/16'], ['1/32', '1/32'], ['1/8T', '1/8 triplet'], ['1/16T', '1/16 triplet'], ['off', 'Off']], doc.gridSnap, v => { doc.gridSnap = v; state.opts.quantize.grid = v === 'off' ? state.opts.quantize.grid : v; saveToolOpts(); doc.touch('select'); emit('grid'); });
    grid.dataset.key = 'grid';
    grid.setAttribute('aria-label', t('Snap to grid'));

    // Quick transforms
    const target = notes.length ? 'Applies to the selected notes' : 'Applies to the whole track';
    const q = state.opts.quantize, h = state.opts.humanize;
    const strength = el('input.slider', { type: 'range', min: 10, max: 100, step: 5, value: q.strength, 'aria-label': t('Strength'), dataset: { key: 'qstr' } });
    const strengthOut = el('span.slider-val', `${q.strength} %`);
    strength.addEventListener('input', () => { strengthOut.textContent = `${strength.value} %`; q.strength = +strength.value; });
    strength.addEventListener('change', saveToolOpts);
    secs.push(el('div.insp-sec', el('h3', t('Quick transforms')),
      el('p.scope', el('span', { html: icon(notes.length ? 'piano' : 'tracks', 13) }), t(target)),
      el('label.tfield', el('span', t('Snap to grid')), grid),
      el('div.prop', el('span.prop-label', t('Quantize strength')), el('div.slider-row', strength, strengthOut)),
      el('div.row.wrap.btn-row',
        el('button.btn.sm', { onclick: () => this.actions.quantize(), 'data-tip': 'Quantize to grid', 'data-key': 'Q' }, el('span', { html: icon('quantize', 14) }), t('Quantize')),
        el('button.btn.sm', { onclick: () => this.actions.humanize(), 'data-tip': 'Humanize' }, el('span', { html: icon('humanize', 14) }), t('Humanize'))),
      el('div.prop', el('span.prop-label', t('Transpose')),
        el('div.row.btn-row.transpose-row',
          ...[[-12, '−12'], [-1, '−1'], [1, '+1'], [12, '+12']].map(([d, l]) => el('button.btn.sm', { dataset: { tr: d }, 'data-tip': Math.abs(d) === 12 ? (d > 0 ? 'Octave up' : 'Octave down') : (d > 0 ? 'Semitone up' : 'Semitone down'), onclick: () => this.actions.transpose(d) }, l)))),
      el('p.scope.muted', t('Humanize moves notes by up to ±{t} ticks and velocity by ±{v}.', { t: h.timing, v: h.velocity }))));

    // Scale highlighting
    const sc = state.opts.scale;
    const root = selectEl(ops.PITCH_CLASSES.map((n2, i) => [i, n2]), sc.root, v => { sc.root = +v; saveToolOpts(); this.roll.invalidate(); });
    root.dataset.key = 'sroot';
    root.setAttribute('aria-label', t('Key'));
    const scale = selectEl([['off', 'Off'], ['major', 'Major'], ['minor', 'Minor'], ['pentatonic', 'Pentatonic (major)'], ['minorPentatonic', 'Pentatonic (minor)']], sc.name, v => { sc.name = v; saveToolOpts(); this.roll.invalidate(); this.render(); });
    scale.dataset.key = 'sname';
    scale.setAttribute('aria-label', t('Scale'));
    secs.push(el('div.insp-sec', el('h3', t('Scale highlighting')),
      el('div.tgrid', el('label.tfield', el('span', t('Key')), root), el('label.tfield', el('span', t('Scale')), scale)),
      el('p.scope', t('Rows outside the scale are shaded so wrong notes stand out.')),
      sc.name !== 'off' ? el('button.btn.sm.block', { onclick: () => this.actions.snapToScale() }, t('Move notes into the scale')) : null));

    // Track summary
    if (tr && !notes.length) {
      secs.push(el('div.insp-sec', el('h3', t('Track')),
        el('div.track-sum', el('span.tc-color', { style: { '--c': tr.color } }), el('strong', tr.name)),
        el('p.scope', `${drums ? t('Drum kit (channel 10)') : `${tr.program + 1}. ${ops.GM_PROGRAMS[tr.program]}`} · ${t('Channel')} ${tr.channel + 1} · ${t('{n} notes', { n: tr.notes.length })}`),
        el('button.btn.sm.block', { onclick: () => this.actions.selectAll() }, t('Select all notes'))));
    }

    this.root.replaceChildren(...secs);
    if (keep) this.root.querySelector(`[data-key="${keep}"]`)?.focus();
  }
}

export { toast, segmented };
