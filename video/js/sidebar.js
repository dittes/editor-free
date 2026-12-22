// sidebar.js
// Left sidebar: the media bin (imported files, drag them onto the timeline),
// text presets, the subtitle cue editor and export presets.

import { state, emit, on, select, prefs } from './store.js';
import { el, showMenu, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { GROUPS, TEMPLATES, LOWER_THIRDS } from './templates.js';
import { templateCard } from './gallery.js';
import { renderTransitions } from './transition-panel.js';
import { timecode, parseTime, clipEnd } from './doc.js';

export const TEXT_PRESETS = [
  { id: 'title', label: 'Title', text: 'Your title', style: { font: 'sans', size: 0.11, color: '#ffffff', bg: null, bold: true, italic: false, align: 'center', outline: false }, y: 0.5 },
  { id: 'subtitle', label: 'Subtitle line', text: 'A short subtitle', style: { font: 'sans', size: 0.055, color: '#ffffff', bg: '#000000', bold: false, italic: false, align: 'center', outline: false }, y: 0.86 },
  { id: 'lower', label: 'Lower third', text: 'Name Surname\nRole or place', style: { font: 'sans', size: 0.05, color: '#ffffff', bg: '#7c3aed', bold: true, italic: false, align: 'left', outline: false }, y: 0.8, x: 0.32, w: 0.5 },
  { id: 'caption', label: 'Bold caption', text: 'WAIT FOR IT', style: { font: 'impact', size: 0.09, color: '#ffffff', bg: null, bold: false, italic: false, align: 'center', outline: true }, y: 0.25 },
  { id: 'quote', label: 'Quote', text: '“Less, but better.”', style: { font: 'serif', size: 0.07, color: '#ffffff', bg: null, bold: false, italic: true, align: 'center', outline: false }, y: 0.5 },
  { id: 'label', label: 'Label', text: 'NEW', style: { font: 'rounded', size: 0.05, color: '#111111', bg: '#ffd43b', bold: true, italic: false, align: 'center', outline: false }, y: 0.12, x: 0.85, w: 0.2 },
];

export const EXPORT_PRESETS = [
  { id: 'yt1080', label: 'YouTube 1080p', desc: 'MP4 · H.264 · 1920×1080', icon: 'video', format: 'mp4', short: 1080, aspect: null },
  { id: 'yt4k', label: '4K Ultra HD', desc: 'MP4 · H.264 · 3840×2160', icon: 'video', format: 'mp4', short: 2160, aspect: null },
  { id: 'hd720', label: 'HD 720p', desc: 'MP4 · smaller file', icon: 'video', format: 'mp4', short: 720, aspect: null },
  { id: 'reels', label: 'Reels, Shorts, TikTok', desc: '9:16 · 1080×1920 · MP4', icon: 'aspect', format: 'mp4', short: 1080, aspect: '9:16' },
  { id: 'square', label: 'Square post', desc: '1:1 · 1080×1080 · MP4', icon: 'aspect', format: 'mp4', short: 1080, aspect: '1:1' },
  { id: 'feed', label: 'Portrait feed post', desc: '4:5 · 1080×1350 · MP4', icon: 'aspect', format: 'mp4', short: 1080, aspect: '4:5' },
  { id: 'mail', label: 'E-mail and chat (8 MB)', desc: 'MP4 · fits an 8 MB limit', icon: 'compress', format: 'mp4', short: 720, target: 8 },
  { id: 'discord', label: 'Up to 25 MB', desc: 'MP4 · fits a 25 MB limit', icon: 'compress', format: 'mp4', short: 1080, target: 25 },
  { id: 'webm', label: 'Web video (WebM)', desc: 'WebM · VP9 · Opus', icon: 'globe', format: 'webm', short: 1080 },
  { id: 'gif', label: 'Animated GIF', desc: '480 px wide · 12 fps', icon: 'gif', format: 'gif', gifWidth: 480, gifFps: 12 },
  { id: 'mp3', label: 'Audio only (MP3)', desc: 'MP3 · 192 kbit/s', icon: 'music', format: 'mp3' },
  { id: 'wav', label: 'Audio only (WAV)', desc: 'WAV · uncompressed', icon: 'music', format: 'wav' },
];

export class Sidebar {
  constructor({ rail, panel, actions, player }) {
    this.rail = rail; this.panel = panel; this.actions = actions; this.player = player;
    this.tab = prefs('sidetab') || 'media';
    this.doc = null;
    const tabs = [
      ['media', 'film', 'Media'],
      ['templates', 'template', 'Templates'],
      ['text', 'title', 'Text'],
      ['trans', 'transition', 'Transitions'],
      ['subs', 'subtitles', 'Subtitles'],
      ['export', 'export', 'Export presets'],
    ];
    for (const [id, ic, label] of tabs) {
      const b = el('button.rail-btn', { role: 'tab', 'data-tip': label, dataset: { tab: id }, html: icon(ic, 20) });
      b.addEventListener('click', () => this.show(id === this.tab && !document.body.classList.contains('side-collapsed') ? null : id));
      rail.append(b);
    }
    this.views = { media: el('div.side-view.media-view'), templates: el('div.side-view.tpl-view'), text: el('div.side-view.text-view'), trans: el('div.side-view.trans-view'), subs: el('div.side-view.subs-view'), export: el('div.side-view.export-view') };
    this.headers = {
      media: this.header('Media', [['plus', 'Import media', () => this.actions.importDialog()]]),
      templates: this.header('Templates'),
      text: this.header('Text'),
      trans: this.header('Transitions'),
      subs: this.header('Subtitles', [['open', 'Import SRT or VTT', () => this.actions.importSubtitles()], ['more', 'More', ev => this.subsMenu(ev.currentTarget)]]),
      export: this.header('Export presets'),
    };
    for (const id of Object.keys(this.views)) panel.append(el('div.side-pane', { dataset: { pane: id } }, this.headers[id], this.views[id]));
    on('time', () => this.markCue());
    on('selection', () => { if (this.tab === 'subs') this.markCue(); if (this.tab === 'trans') this.render(); });
    this.show(this.tab);
  }

  header(title, buttons = []) {
    return el('div.side-head', el('span', t(title)), el('div.grow'),
      ...buttons.map(([ic, tip, fn]) => el('button.icon-btn.sm', { 'data-tip': tip, html: icon(ic, 16), onclick: fn, 'data-menu-trigger': ic === 'more' ? '' : null })));
  }

  show(tab) {
    if (!tab) { document.body.classList.add('side-collapsed'); this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.remove('on')); emit('layout'); return; }
    document.body.classList.remove('side-collapsed');
    this.tab = tab;
    prefs('sidetab', tab);
    this.rail.querySelectorAll('.rail-btn').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    this.panel.querySelectorAll('.side-pane').forEach(p => p.classList.toggle('on', p.dataset.pane === tab));
    this.render();
    emit('layout');
  }

  setDoc(doc) { this.doc = doc; this.render(); }

  render() {
    if (!this.doc) return;
    if (this.tab === 'media') this.renderMedia();
    if (this.tab === 'templates') this.renderTemplates();
    if (this.tab === 'text') this.renderText();
    if (this.tab === 'trans') renderTransitions(this.views.trans, this);
    if (this.tab === 'subs') this.renderSubs();
    if (this.tab === 'export') this.renderExport();
  }

  // ─── Media bin ─────────────────────────────────────────────────────────────

  renderMedia() {
    const doc = this.doc;
    const list = doc.sources.filter(s => !s.removed || doc.usesSource(s.id));
    const drop = el('button.bin-import', { onclick: () => this.actions.importDialog() },
      el('span', { html: icon('plus', 20) }), el('span', t('Import video, audio or images')), el('span.muted', t('or drop files here')));
    const items = list.map(s => {
      const thumb = s.thumbs?.[Math.floor((s.thumbs.length - 1) / 3)] || s.thumbs?.[0];
      const used = doc.usesSource(s.id);
      const item = el('div.bin-item', { draggable: 'true', title: s.name, dataset: { src: s.id } },
        el('div.bin-thumb', thumb ? el('img', { src: thumb.url, alt: '' }) : el('span', { html: icon(s.kind === 'audio' ? 'music' : s.kind === 'image' ? 'image' : 'film', 26) }),
          s.kind !== 'image' ? el('span.bin-dur', timecode(s.duration, 0)) : null,
          used ? el('span.bin-used', { 'data-tip': 'Used on the timeline', html: icon('check', 11) }) : null,
          s.playable === false ? el('span.bin-warn', { 'data-tip': 'The preview cannot play this file. Convert it to edit it.' }, '!') : null),
        el('div.bin-name', s.name),
        el('div.bin-meta', [s.kind === 'video' ? `${s.width}×${s.height}` : s.kind === 'image' ? `${s.width}×${s.height}` : t('Audio'), formatBytes(s.size)].join(' · ')),
        el('button.icon-btn.xs.bin-add', { 'data-tip': 'Add to timeline', html: icon('plus', 14), onclick: e => { e.stopPropagation(); this.actions.appendSource(s.id); } }));
      item.addEventListener('dragstart', e => {
        e.dataTransfer.setData('application/x-vs-source', s.id);
        e.dataTransfer.effectAllowed = 'copy';
      });
      item.addEventListener('dblclick', () => this.actions.appendSource(s.id));
      item.addEventListener('contextmenu', e => { e.preventDefault(); this.sourceMenu(s, e.clientX, e.clientY); });
      // Touch: tap the + button (drag and drop needs a mouse)
      return item;
    });
    this.views.media.replaceChildren(el('div.bin', drop, el('div.bin-grid', ...items)),
      list.length ? el('p.side-hint', t('Drag clips onto the timeline, or double-click to add them at the end.')) : null);
  }

  sourceMenu(s, x, y) {
    showMenu([
      { label: 'Add to timeline', icon: 'plus', action: () => this.actions.appendSource(s.id) },
      { label: 'Add at playhead', icon: 'marker', action: () => this.actions.addSourceAt(s.id, this.player.time, null) },
      s.hasAudio ? { label: 'Use as background music', icon: 'music', action: () => this.actions.addAsMusic(s.id) } : null,
      s.playable === false || s.decodable === false ? { label: 'Convert for editing…', icon: 'wrench', action: () => this.actions.convertSource(s.id) } : null,
      '-',
      { label: 'Remove from project', icon: 'trash', action: () => this.actions.removeSource(s.id) },
    ], x, y);
  }

  // ─── Templates ─────────────────────────────────────────────────────────────

  renderTemplates() {
    if (this.views.templates.childElementCount) return;    // the same for every project
    this.views.templates.replaceChildren(...GROUPS.filter(([g]) => g !== 'lower').flatMap(([g, label]) => [
      el('h3.side-h', t(label)),
      el(`div.tpl-grid.small${g === 'reel' ? '.tall' : ''}`, ...TEMPLATES.filter(x => x.group === g).map(x => templateCard(x, v => this.actions.useTemplate(v)))),
    ]));
  }

  // ─── Text presets ──────────────────────────────────────────────────────────

  renderText() {
    const cards = TEXT_PRESETS.map(p => {
      const preview = el('div.tp-prev', el('span', {
        style: {
          fontFamily: { sans: 'Arial, sans-serif', serif: 'Georgia, serif', impact: 'Impact, "Arial Black", sans-serif', rounded: '"Arial Rounded MT Bold", "Trebuchet MS", sans-serif' }[p.style.font] || 'inherit',
          fontWeight: p.style.bold ? 700 : 400, fontStyle: p.style.italic ? 'italic' : 'normal', color: p.style.color,
          background: p.style.bg || 'transparent', padding: p.style.bg ? '1px 6px' : 0, borderRadius: '3px',
          WebkitTextStroke: p.style.outline ? '0.6px #000' : null, fontSize: `${Math.max(11, Math.min(22, p.style.size * 200))}px`,
        },
      }, t(p.text).split('\n')[0]));
      const card = el('button.text-card', { onclick: () => this.actions.addText({ preset: p }), 'data-tip': 'Add at playhead' }, preview, el('span', t(p.label)));
      return card;
    });
    if (this.views.text.childElementCount) return;
    this.views.text.replaceChildren(el('div.text-grid', ...cards),
      el('h3.side-h', t('Lower thirds')),
      el('div.tpl-grid.small', ...LOWER_THIRDS.map(x => templateCard(x, v => this.actions.addText({ preset: v })))),
      el('p.side-hint', t('Tip: press T and click on the video to type text right there. Double-click text to edit it.')));
  }

  // ─── Subtitles ─────────────────────────────────────────────────────────────

  cues() {
    const tr = this.doc?.subtitleTrack();
    return tr ? this.doc.clipsOn(tr.id) : [];
  }

  subsMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const has = this.cues().length > 0;
    showMenu([
      { label: 'Create automatically…', icon: 'speech', action: () => this.actions.autoSubtitles() },
      { label: 'Add subtitle at playhead', icon: 'plus', action: () => this.actions.addCue() },
      { label: 'Import SRT or VTT…', icon: 'open', action: () => this.actions.importSubtitles() },
      '-',
      { label: 'Export as SRT', icon: 'download', action: () => this.actions.exportSubtitles('srt'), disabled: !has },
      { label: 'Export as WebVTT', icon: 'download', action: () => this.actions.exportSubtitles('vtt'), disabled: !has },
      '-',
      { label: 'Subtitle style…', icon: 'palette', action: () => this.actions.subtitleStyle(), disabled: !has },
      { label: 'Delete all subtitles', icon: 'trash', action: () => this.actions.clearSubtitles(), disabled: !has },
    ], r.left, r.bottom + 4);
  }

  renderSubs() {
    const doc = this.doc;
    const cues = this.cues();
    const fps = doc.settings.fps;
    const rows = cues.map((c, i) => {
      const startIn = el('input.input.cue-time', { value: timecode(c.timelineStart, fps), 'aria-label': t('Start') });
      const endIn = el('input.input.cue-time', { value: timecode(clipEnd(c), fps), 'aria-label': t('End') });
      const text = el('textarea.input.cue-text', { rows: 2, 'aria-label': t('Subtitle text') });
      text.value = c.text;
      const commitTime = () => {
        const s = parseTime(startIn.value, fps), e = parseTime(endIn.value, fps);
        if (!(s >= 0) || !(e > s)) { startIn.value = timecode(c.timelineStart, fps); endIn.value = timecode(clipEnd(c), fps); return; }
        doc.change('Edit subtitle', () => { c.timelineStart = s; c.inSec = 0; c.outSec = e - s; doc.resolveOverlaps(c); });
      };
      startIn.addEventListener('change', commitTime);
      endIn.addEventListener('change', commitTime);
      let before = null;
      text.addEventListener('focus', () => { before = doc.snapshot(); select(c.id); this.player.seek(c.timelineStart + 0.01); });
      text.addEventListener('input', () => { c.text = text.value; this.player.render(); emit('clipedit', c.id); });
      text.addEventListener('change', () => { if (before) doc.commitFrom('Edit subtitle', before); before = null; });
      text.addEventListener('keydown', e => e.stopPropagation());
      const row = el('div.cue', { dataset: { clip: c.id } },
        el('div.cue-head', el('span.cue-n', String(i + 1)), startIn, el('span.muted', '→'), endIn, el('div.grow'),
          el('button.icon-btn.xs', { 'data-tip': 'Delete subtitle', html: icon('trash', 13), onclick: () => doc.change('Delete subtitle', () => doc.removeClip(c)) })),
        text);
      row.addEventListener('pointerdown', e => { if (!e.target.closest('input, textarea, button')) { select(c.id); this.player.seek(c.timelineStart + 0.01); } });
      return row;
    });
    this.views.subs.replaceChildren(...[
      el('div.subs-actions.auto', el('button.btn.primary', { onclick: () => this.actions.autoSubtitles() }, el('span', { html: icon('speech', 15) }), t('Create automatically…'))),
      el('div.subs-actions',
        el('button.btn.sm', { onclick: () => this.actions.addCue() }, el('span', { html: icon('plus', 14) }), t('Add at playhead')),
        el('button.btn.sm', { onclick: () => this.actions.importSubtitles() }, el('span', { html: icon('open', 14) }), t('Import…'))),
      cues.length ? el('div.cues', ...rows) : el('div.empty-note', el('div', { html: icon('subtitles', 30) }), el('p', t('No subtitles yet.')), el('p.muted', t('Let them be written from the speech in the video, import an SRT or VTT file, or type them. They are burned into the exported video.'))),
      cues.length ? el('div.subs-actions', el('button.btn.sm', { onclick: () => this.actions.exportSubtitles('srt') }, t('Export SRT')), el('button.btn.sm', { onclick: () => this.actions.exportSubtitles('vtt') }, t('Export VTT'))) : null,
    ].filter(Boolean));
    this.markCue();
  }

  markCue() {
    if (this.tab !== 'subs' || !this.doc) return;
    const tt = this.player.time;
    for (const row of this.views.subs.querySelectorAll('.cue')) {
      const c = this.doc.clip(row.dataset.clip);
      const on = c && tt >= c.timelineStart && tt < clipEnd(c);
      row.classList.toggle('on', !!on);
      row.classList.toggle('sel', row.dataset.clip === state.selection);
    }
  }

  // ─── Export presets ────────────────────────────────────────────────────────

  renderExport() {
    const cards = EXPORT_PRESETS.map(p => el('button.preset', { onclick: () => this.actions.exportPreset(p), dataset: { preset: p.id } },
      el('span.preset-icon', { html: icon(p.icon, 20) }),
      el('span.preset-text', el('strong', t(p.label)), el('span', t(p.desc)))));
    this.views.export.replaceChildren(el('div.presets', ...cards), el('p.side-hint', t('Presets with a different shape change the project format first. You can undo that.')));
  }
}
