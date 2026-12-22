// viewer.js
// The middle of the window: one chapter at a time, to write, as code, or as a reading preview.

import { state, emit, on, prefs } from './store.js';
import { el } from './ui.js';
import { Writer } from './writer.js';
import { Preview } from './preview.js';
import { CodeView } from './code.js';

export class Viewer {
  constructor(root) {
    this.root = root;
    this.doc = null;
    this.zoom = prefs('zoom') || 1;
    this.hosts = { write: el('div.vw-host.vw-write'), code: el('div.vw-host.vw-code', { hidden: true }), preview: el('div.vw-host.vw-preview', { hidden: true }) };
    root.replaceChildren(...Object.values(this.hosts));
    this.writer = new Writer(this.hosts.write);
    this.code = new CodeView(this.hosts.code);
    this.preview = new Preview(this.hosts.preview);
    this.writer.zoom = this.zoom;
    this.onChange = e => this.changed(e.detail);
    on('open', o => this.open(o.id, o));
  }

  get chapter() { return this.doc?.chapter(state.chapterId) || null; }
  get ready() { return Promise.all([this.writer.ready, this.preview.ready]); }

  setDoc(doc) {
    this.flush();
    if (this.doc) { this.doc.lastChapter = state.chapterId; this.doc.removeEventListener('change', this.onChange); this.doc.viewState = null; }
    this.doc = doc;
    state.chapterId = null;
    if (!doc) return;
    doc.viewState = () => ({ id: state.chapterId, caret: this.writer.lastCaret });
    doc.addEventListener('change', this.onChange);
    const first = doc.chapter(doc.lastChapter) || doc.chapters.find(c => !['cover', 'toc', 'titlepage', 'copyright', 'dedication', 'epigraph'].includes(c.kind)) || doc.chapters[0];
    return this.open(first?.id);
  }

  /** Show a chapter. opts: frag, last (preview: last page), caret, match (search hit), force */
  async open(id, opts = {}) {
    const same = id === state.chapterId;
    if (!same || opts.force) this.flush();
    const ch = this.doc?.chapter(id);
    if (!ch) return;
    state.chapterId = id;
    if (!same) emit('chapter', ch);
    this.job = (async () => {
      if (state.mode === 'write') {
        if (!same || opts.force || this.writer.ch?.id !== id || this.writer.doc !== this.doc) await this.writer.show(this.doc, ch, { caret: opts.caret || null, top: !(same && opts.force) });
        if (opts.frag) this.writer.fd.getElementById(opts.frag)?.scrollIntoView({ block: 'start' });
        if (opts.match) this.writer.selectMatch(opts.match);
      } else if (state.mode === 'preview') await this.preview.show(this.doc, ch, opts);
      else this.code.show(this.doc, ch);
      emit('shown', ch);
    })();
    return this.job;
  }

  async setMode(mode) {
    if (mode === state.mode) return;
    this.flush();
    state.mode = mode;
    for (const [k, h] of Object.entries(this.hosts)) h.hidden = k !== mode;
    emit('mode', mode);
    if (this.doc) await this.open(state.chapterId, { force: true, caret: mode === 'write' ? this.writer.lastCaret : null });
  }

  flush() { if (state.mode === 'code') this.code.flush(); else this.writer.flush(); }

  changed({ source, undo, view } = {}) {
    const { doc } = this;
    if (undo && view?.id && doc.chapter(view.id) && view.id !== state.chapterId) { this.open(view.id, { force: true, caret: view.caret }); return; }
    let ch = this.chapter;
    if (!ch) { const near = doc.chapters[Math.min(this.lastIndex ?? 0, doc.chapters.length - 1)]; if (near) this.open(near.id, { force: true }); return; }
    this.lastIndex = doc.chapters.indexOf(ch);
    if (state.mode === 'code') { if (source !== 'code') this.code.sync(); return; }
    if (source === 'writer') return;
    if (state.mode === 'preview') { clearTimeout(this.pvTimer); this.pvTimer = setTimeout(() => { ch = this.chapter; if (ch) { const p = this.preview.page; this.preview.show(doc, ch).then(() => this.preview.go(p)); } }, 80); return; }
    const w = this.writer;
    if (ch.kind === 'cover' || ch.kind === 'toc' || ch.html !== w.lastHtml || w.ch?.kind !== ch.kind) w.show(doc, ch, { caret: undo ? view?.caret : null, top: !!undo && ch.html !== w.lastHtml && !!view?.caret });
    else { w.ch = ch; w.refreshCss(); }
  }

  zoomTo(z) { this.zoom = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100)); prefs('zoom', this.zoom); this.writer.setZoom(this.zoom); emit('zoom'); }
  zoomStep(d) { const s = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5]; this.zoomTo(d > 0 ? s.find(x => x > this.zoom + 0.01) || 2.5 : [...s].reverse().find(x => x < this.zoom - 0.01) || 0.5); }
}
