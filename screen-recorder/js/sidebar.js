// sidebar.js
// Left panel: the recordings kept in this browser, and the speaker notes.

import { state, on, SETTINGS, setSetting } from './store.js';
import { el, showMenu, formatBytes, $ } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { clock } from './doc.js';
import * as library from './library.js';

const TABS = [['recordings', 'video', 'Recordings'], ['notes', 'teleprompter', 'Speaker notes']];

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
    on('library', () => this.renderList());
    this.show('recordings');
  }

  show(tab) {
    document.body.classList.toggle('side-collapsed', !tab);
    if (tab) this.tab = tab;
    for (const b of this.rail.children) { const sel = !!tab && b.dataset.tab === tab; b.classList.toggle('on', sel); b.setAttribute('aria-selected', String(sel)); }
    for (const [id, { pane }] of Object.entries(this.panes)) pane.classList.toggle('on', id === this.tab);
    if (tab === 'recordings') this.renderList();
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

  renderNotes() {
    const ta = el('textarea.input.notes-input', { placeholder: t('What do you want to say?'), 'aria-label': t('Speaker notes'), spellcheck: true });
    ta.value = SETTINGS.notes;
    ta.addEventListener('input', () => setSetting('notes', ta.value));
    this.panes.notes.view.append(el('div.notes-pane', ta,
      el('p.insp-help', t('The notes appear in the floating controls while you record (Chrome and Edge). If you share the entire screen, that small window is recorded too, so share a window or tab instead.'))));
  }
  focusNotes() { this.show('notes'); $('.notes-input', this.panel)?.focus(); }
}
