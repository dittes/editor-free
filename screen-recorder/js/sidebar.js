// sidebar.js
// Left panel: the recordings kept in this browser, the subtitles and the speaker notes.

import { state, on, SETTINGS, setSetting } from './store.js';
import { el, showMenu, formatBytes, $ } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { clock } from './doc.js';
import * as library from './library.js';

const TABS = [['recordings', 'video', 'Recordings'], ['subtitles', 'subtitles', 'Subtitles'], ['notes', 'teleprompter', 'Speaker notes']];

export const takeSize = r => Object.values(r.tracks).reduce((n, tr) => n + (tr.size || 0), 0);
export const takeIcon = r => (r.tracks.screen ? 'screen' : r.tracks.camera ? 'webcam' : 'mic');

export class Sidebar {
  constructor({ rail, panel, actions }) {
    this.rail = rail; this.panel = panel; this.actions = actions;
    this.tab = 'recordings';
    rail.append(...TABS.map(([id, ic, label]) => el('button.rail-btn', { role: 'tab', 'data-tip': label, 'aria-label': t(label), dataset: { tab: id }, html: icon(ic, 20), onclick: () => this.show(this.tab === id && !document.body.classList.contains('side-collapsed') && !document.body.classList.contains('mobile') ? null : id) })));
    this.panes = Object.fromEntries(TABS.map(([id, , label]) => {
      const view = el('div.side-view');
      const pane = el('div.side-pane', { dataset: { pane: id } }, el('div.side-head', el('span.grow', t(label))), view);
      panel.append(pane);
      return [id, { pane, view }];
    }));
    this.renderNotes();
    on('library', () => { this.renderList(); this.renderSubtitles(); });
    on('time', time => this.markCue(time));
    this.show('recordings');
  }

  show(tab) {
    document.body.classList.toggle('side-collapsed', !tab);
    if (tab) this.tab = tab;
    for (const b of this.rail.children) { const sel = !!tab && b.dataset.tab === tab; b.classList.toggle('on', sel); b.setAttribute('aria-selected', String(sel)); }
    for (const [id, { pane }] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (tab === 'recordings') this.renderList();
    if (tab === 'subtitles') this.renderSubtitles();
  }

  async renderList() {
    const list = await library.list();
    const space = await library.space();
    const total = list.reduce((n, r) => n + takeSize(r), 0);
    const { view } = this.panes.recordings;
    if (!list.length) {
      view.replaceChildren(el('div.empty-note', el('div', { html: icon('video', 28) }), el('p', t('Finished recordings appear here. They are kept in this browser, on this device.'))));
      return;
    }
    view.replaceChildren(
      el('div.take-list', ...list.map(r => el('div.take', { class: `take${state.active?.id === r.id ? ' on' : ''}` },
        el('button.take-main', { onclick: () => this.actions.openTake(r.id), title: r.name },
          el('span.take-thumb', r.thumb ? el('img', { src: r.thumb, alt: '' }) : el('span', { html: icon(takeIcon(r), 22) }), el('span.take-time', clock(r.duration))),
          el('span.take-text', el('strong', r.name), el('span', `${new Date(r.date).toLocaleDateString()} · ${formatBytes(takeSize(r))}`))),
        el('button.icon-btn.sm', { 'data-tip': 'More', 'aria-label': t('More'), 'data-menu-trigger': '', html: icon('more', 16), onclick: e => { const b = e.currentTarget.getBoundingClientRect(); this.menu(r, b.right, b.bottom + 2); } })))),
      el('p.take-foot', t('{size} used in this browser.', { size: formatBytes(total) }) + (space?.free ? ` ${t('{size} free.', { size: space.free > 1e9 ? `${(space.free / 1e9).toFixed(0)} GB` : formatBytes(space.free) })}` : ''),
        ' ', t('Clearing your browser data deletes them, so export the ones you want to keep.')));
  }

  menu(r, x, y) {
    showMenu([
      { label: 'Open', icon: 'open', action: () => this.actions.openTake(r.id) },
      { label: 'Rename…', icon: 'editText', action: () => this.actions.renameTake(r.id) },
      '-',
      { label: 'Delete recording…', icon: 'trash', action: () => this.actions.deleteTake(r.id) },
    ], x, y, { align: 'right' });
  }

  // ─── Subtitles ──────────────────────────────────────────────────────────────

  renderSubtitles() {
    const { view } = this.panes.subtitles, doc = state.active;
    if (this.tab !== 'subtitles' || view.contains(document.activeElement) && this.typing) return;
    if (doc?.phase !== 'ready') { view.replaceChildren(el('div.empty-note', el('div', { html: icon('subtitles', 28) }), el('p', t('Open a finished recording to give it subtitles.')))); return; }
    const { cues } = doc.edit.subs, sound = doc.voiceTrack || doc.systemTrack;
    const find = (e, id) => e.subs.cues.find(c => c.id === id);
    const rows = cues.map(c => {
      const ta = el('textarea.input', { rows: 2, spellcheck: true, 'aria-label': t('Subtitle text') });
      ta.value = c.text;
      ta.addEventListener('focus', () => { this.typing = true; });
      ta.addEventListener('blur', () => { this.typing = false; });
      ta.addEventListener('change', () => { if (ta.value !== c.text) doc.change('Change subtitle', e => { find(e, c.id).text = ta.value; }); });
      return el('div.cue', { dataset: { cue: c.id } },
        el('div.cue-top', el('button.cue-time', { 'data-tip': 'Go here', onclick: () => this.actions.seek(c.start) }, `${clock(doc.toOut(c.start), true)} – ${clock(doc.toOut(c.end), true)}`), el('div.grow'),
          el('button.icon-btn.sm', { 'data-tip': 'Starts at the playhead', 'aria-label': t('Starts at the playhead'), html: icon('skipStart', 13), onclick: () => this.actions.setCue(c.id, 'start') }),
          el('button.icon-btn.sm', { 'data-tip': 'Ends at the playhead', 'aria-label': t('Ends at the playhead'), html: icon('skipEnd', 13), onclick: () => this.actions.setCue(c.id, 'end') }),
          el('button.icon-btn.sm', { 'data-tip': 'Delete subtitle', 'aria-label': t('Delete subtitle'), html: icon('close', 12), onclick: () => doc.change('Delete subtitle', e => { e.subs.cues = e.subs.cues.filter(q => q.id !== c.id); }) })), ta);
    });
    view.replaceChildren(el('div.cues',
      el('div.cue-actions',
        sound ? el(`button.btn.sm${cues.length ? '' : '.primary'}`, { onclick: () => this.actions.autoSubtitles() }, el('span', { html: icon('subtitles', 14) }), t('Create automatically…')) : null,
        el('button.btn.sm', { onclick: () => this.actions.addCue() }, el('span', { html: icon('plus', 14) }), t('Add here')),
        cues.length ? el('button.btn.sm', { 'data-menu-trigger': '', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); showMenu(this.actions.subtitleItems(), r.left, r.bottom + 2); } }, el('span', { html: icon('download', 14) }), t('Save as file')) : null),
      ...rows,
      cues.length ? null : el('p.insp-help', t('Subtitles are written from the speech in the recording, on this device. You can also type them yourself.'))));
    this.markCue(this.actions.now());
  }
  markCue(time) {
    if (this.tab !== 'subtitles') return;
    const id = state.active?.phase === 'ready' ? state.active.cueAt(time)?.id : null;
    if (id === this.marked && this.panes.subtitles.view.querySelector('.cue.on')) return;
    this.marked = id;
    for (const n of this.panes.subtitles.view.querySelectorAll('.cue')) {
      const on_ = n.dataset.cue === id;
      n.classList.toggle('on', on_);
      if (on_ && !this.typing) n.scrollIntoView({ block: 'nearest' });
    }
  }
  focusCue(id) { this.show('subtitles'); this.panes.subtitles.view.querySelector(id ? `[data-cue="${id}"] textarea` : 'button')?.focus(); }

  renderNotes() {
    const ta = el('textarea.input.notes-input', { placeholder: t('What do you want to say?'), 'aria-label': t('Speaker notes'), spellcheck: true });
    ta.value = SETTINGS.notes;
    ta.addEventListener('input', () => setSetting('notes', ta.value));
    this.panes.notes.view.append(el('div.notes-pane', ta,
      el('p.insp-help', t('The notes appear in the floating controls while you record (Chrome and Edge). If you share the entire screen, that small window is recorded too, so share a window or tab instead.'))));
  }
  focusNotes() { this.show('notes'); $('.notes-input', this.panel)?.focus(); }
}
