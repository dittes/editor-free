// sidebar.js
// Left sidebar: Tracks (mute, solo, volume, pan, add/remove), Markers (jump,
// rename, delete) and File info (format, sample rate, channels, duration, peak).

import { state, emit, on } from './store.js';
import { el, showMenu } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { fmtTime, TRACK_COLORS } from './doc.js';
import { analyzeMix } from './engine.js';
import { fmtDb } from './viewer.js';
import { formatBytes } from './ui.js';

export class Sidebar {
  constructor({ rail, panel, player, actions }) {
    this.rail = rail; this.panel = panel; this.player = player; this.actions = actions;
    this.tab = localStorage.getItem('audiostudio.sidetab') || 'tracks';
    if (!['tracks', 'markers', 'info'].includes(this.tab)) this.tab = 'tracks';
    this.doc = null;
    const tabs = [['tracks', 'tracks', 'Tracks'], ['markers', 'marker', 'Markers'], ['info', 'info', 'File info']];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { tracks: el('div.side-view.tracks-view'), markers: el('div.side-view.markers-view'), info: el('div.side-view.info-view') };
    this.headers = {
      tracks: this.header('Tracks', [['addTrack', 'Add track', () => emit('trackcmd', { cmd: 'add' })]]),
      markers: this.header('Markers', [['plus', 'Add marker at playhead', () => this.actions.addMarker()]]),
      info: this.header('File info'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    on('trackfocus', () => this.tab === 'tracks' && this.renderTracks());
    on('playhead', () => this.tab === 'markers' && this.markCurrentMarker());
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
    localStorage.setItem('audiostudio.sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.refresh();
    emit('layout');
  }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    if (!doc) return;
    this.onChange = e => { if (e.detail?.reason !== 'live') this.refresh(); };
    doc.addEventListener('change', this.onChange);
    this.refresh();
  }

  refresh() {
    if (!this.doc) return;
    if (this.tab === 'tracks') this.renderTracks();
    if (this.tab === 'markers') this.renderMarkers();
    if (this.tab === 'info') this.renderInfo();
  }

  // ─── Tracks ────────────────────────────────────────────────────────────────

  renderTracks() {
    const doc = this.doc;
    const focusKeep = document.activeElement?.closest?.('.tracks-view') ? document.activeElement.dataset.key : null;
    const live = (label, apply) => {
      let before = null;
      return {
        input: v => { before ??= doc.snapshot(); apply(v); doc.live(); },
        commit: () => { if (before) doc.commitFrom(label, before); before = null; },
      };
    };
    const cards = doc.tracks.map((tr, i) => {
      const vol = live('Track volume', v => { doc.track(tr.id).gain = v; volOut.textContent = fmtDb(v); });
      const pan = live('Pan', v => { doc.track(tr.id).pan = v / 100; panOut.textContent = panLabel(v / 100); });
      const volOut = el('span.slider-val', fmtDb(tr.gain));
      const panOut = el('span.slider-val', panLabel(tr.pan));
      const volIn = el('input.slider', { type: 'range', min: -36, max: 12, step: 0.5, value: tr.gain, 'aria-label': t('Volume'), dataset: { key: `v${tr.id}` } });
      volIn.addEventListener('input', () => vol.input(+volIn.value));
      volIn.addEventListener('change', vol.commit);
      volIn.addEventListener('dblclick', () => { volIn.value = 0; vol.input(0); vol.commit(); });
      const panIn = el('input.slider', { type: 'range', min: -100, max: 100, step: 1, value: Math.round(tr.pan * 100), 'aria-label': t('Pan'), dataset: { key: `p${tr.id}` } });
      panIn.addEventListener('input', () => pan.input(+panIn.value));
      panIn.addEventListener('change', pan.commit);
      panIn.addEventListener('dblclick', () => { panIn.value = 0; pan.input(0); pan.commit(); });
      const name = el('input.input.tc-name', { value: tr.name, 'aria-label': t('Track name'), dataset: { key: `n${tr.id}` } });
      name.addEventListener('change', () => { const v = name.value.trim(); if (v && v !== tr.name) doc.change('Rename track', () => { doc.track(tr.id).name = v; }); });
      name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
      const dot = el('button.tc-color', { style: { '--c': tr.color }, 'data-tip': 'Colour', 'data-menu-trigger': '', onclick: e => {
        const r = e.currentTarget.getBoundingClientRect();
        const names = ['Amber', 'Blue', 'Green', 'Pink', 'Violet', 'Cyan', 'Lime', 'Red'];
        const m = showMenu(TRACK_COLORS.map((c, k) => ({ label: names[k], checked: c === tr.color, action: () => doc.change('Track colour', () => { doc.track(tr.id).color = c; }) })), r.left, r.bottom + 4, { minWidth: 150 });
        m.querySelectorAll('.mi-icon').forEach((n, k) => n.append(el('span.menu-sw', { style: { '--c': TRACK_COLORS[k] } })));
      } });
      const chip = (label, tip, pressed, cmd, cls) => el(`button.th-btn${cls}`, { 'aria-pressed': String(pressed), 'data-tip': tip, onclick: () => emit('trackcmd', { id: tr.id, cmd }) }, label);
      const card = el('div.track-card', { dataset: { id: tr.id } },
        el('div.row', dot, name,
          chip('M', 'Mute', tr.muted, 'mute', '.mute'), chip('S', 'Solo', tr.solo, 'solo', '.solo'),
          el('button.icon-btn.xs', { 'data-tip': 'More', html: icon('more', 14), 'data-menu-trigger': '', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); emit('trackmenu', { id: tr.id, x: r.left, y: r.bottom + 4 }); } })),
        el('div.tc-row', el('span.tc-label', t('Volume')), el('div.slider-row', volIn, volOut)),
        el('div.tc-row', el('span.tc-label', t('Pan')), el('div.slider-row', panIn, panOut)),
        el('div.tc-meta', ((n) => n === 1 ? t('1 clip') : t('{n} clips', { n }))(doc.clips.filter(c => c.trackId === tr.id).length)));
      if (state.trackId === tr.id) card.classList.add('on');
      card.addEventListener('pointerdown', () => { if (state.trackId !== tr.id) { state.trackId = tr.id; emit('trackfocus', tr.id); } });
      void i;
      return card;
    });
    this.views.tracks.replaceChildren(el('div.track-list', ...cards,
      el('button.btn.block.add-track-btn', { onclick: () => emit('trackcmd', { cmd: 'add' }) }, el('span', { html: icon('plus', 16) }), t('Add track'))));
    if (focusKeep) this.views.tracks.querySelector(`[data-key="${focusKeep}"]`)?.focus();
  }

  // ─── Markers ───────────────────────────────────────────────────────────────

  renderMarkers() {
    const doc = this.doc;
    const list = [...doc.markers].sort((a, b) => a.timeSec - b.timeSec);
    if (!list.length) {
      this.views.markers.replaceChildren(el('div.side-empty', el('span', { html: icon('marker', 28) }),
        el('p', t('No markers yet. Press M while listening to mark a moment, then click it to jump back.')),
        el('button.btn.sm', { onclick: () => this.actions.addMarker() }, t('Add marker at playhead'))));
      return;
    }
    this.views.markers.replaceChildren(el('div.marker-list', ...list.map((m, i) => {
      const label = el('input.input.mk-label', { value: m.label, placeholder: t('Marker {n}', { n: i + 1 }), 'aria-label': t('Marker name') });
      label.addEventListener('change', () => doc.change('Rename marker', () => { const mm = doc.markers.find(x => x.id === m.id); if (mm) mm.label = label.value.trim(); }));
      label.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') label.blur(); });
      const row = el('div.mk-row', { dataset: { id: m.id, t: m.timeSec } },
        el('button.mk-time', { 'data-tip': 'Jump here', onclick: () => this.actions.jumpTo(m.timeSec) }, el('span', { html: icon('play', 12) }), fmtTime(m.timeSec)),
        label,
        el('button.icon-btn.xs', { 'data-tip': 'Delete marker', html: icon('trash', 14), onclick: () => this.actions.deleteMarker(m.id) }));
      return row;
    })));
    this.markCurrentMarker();
  }

  markCurrentMarker() {
    const tm = this.player.time();
    let cur = null;
    for (const r of this.views.markers.querySelectorAll('.mk-row')) { if (+r.dataset.t <= tm + 1e-3) cur = r; }
    this.views.markers.querySelectorAll('.mk-row').forEach(r => r.classList.toggle('current', r === cur));
  }

  // ─── File info ─────────────────────────────────────────────────────────────

  renderInfo() {
    const doc = this.doc;
    const peakDd = el('dd', '…'), rmsDd = el('dd', '…');
    const sources = [...doc.sources.values()];
    const fmtName = { wav: 'WAV', mp3: 'MP3', flac: 'FLAC', ogg: 'Ogg', mp4: 'MP4 / M4A', webm: 'WebM', aac: 'AAC', aiff: 'AIFF' }[doc.format] || t('New project');
    const ch = n => (n === 1 ? t('Mono') : n === 2 ? t('Stereo') : t('{n} channels', { n }));
    this.views.info.replaceChildren(el('div.pad',
      el('dl.info',
        el('dt', t('Name')), el('dd', { title: doc.name }, doc.name),
        el('dt', t('Format')), el('dd', fmtName),
        el('dt', t('Sample rate')), el('dd', `${doc.sampleRate.toLocaleString(LANG)} Hz`),
        el('dt', t('Channels')), el('dd', ch(doc.channels)),
        el('dt', t('Duration')), el('dd', fmtTime(doc.duration)),
        el('dt', t('Peak')), peakDd,
        el('dt', t('Loudness (RMS)')), rmsDd,
        el('dt', t('Tracks')), el('dd', String(doc.tracks.length)),
        el('dt', t('Clips')), el('dd', String(doc.clips.length)),
        el('dt', t('Markers')), el('dd', String(doc.markers.length))),
      sources.length ? el('h4.info-h', t('Audio sources')) : null,
      ...sources.map(s => el('div.src-row',
        el('span.src-ico', { html: icon('audioFile', 16) }),
        el('div.src-text', el('div.src-name', { title: s.name }, s.name),
          el('div.src-meta', [fmtTime(s.buffer.duration), `${(s.buffer.sampleRate / 1000).toLocaleString(LANG)} kHz`, ch(s.buffer.numberOfChannels), s.size ? formatBytes(s.size) : ''].filter(Boolean).join(' · '))))),
      el('button.btn.sm.info-btn', { onclick: () => this.actions.run('properties') }, el('span', { html: icon('info', 14) }), t('Title, artist and other tags…')),
    ));
    analyzeMix(doc).then(a => {
      peakDd.textContent = isFinite(a.peakDb) ? `${fmtDb(a.peakDb)}${a.peak > 1 ? ` · ${t('clipping')}` : ''}` : '—';
      peakDd.classList.toggle('warn-text', a.peak > 1);
      rmsDd.textContent = isFinite(a.rmsDb) ? fmtDb(a.rmsDb) : '—';
    }).catch(() => { peakDd.textContent = '—'; rmsDd.textContent = '—'; });
  }
}

function panLabel(p) {
  const v = Math.round(p * 100);
  return v === 0 ? t('C') : v < 0 ? `${t('L')} ${-v}` : `${t('R')} ${v}`;
}
