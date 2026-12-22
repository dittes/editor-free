// preview.js
// The real thing: builds the font in memory, loads it into the page and sets text in it,
// with the browser's own shaping (kerning, ligatures, features, variation axes).

import { options, on, emit } from './store.js';
import { el } from './ui.js';
import { t } from './i18n.js';
import { buildSfnt } from './otf/build.js';
import { pangram, paragraph, ALPHABET } from './samples.js';

let seq = 0;

export class Preview {
  constructor(root) {
    this.page = el('div.pv-page');
    this.note = el('div.pv-note', { role: 'status' });
    this.root = el('div.pv', this.note, this.page);
    root.append(this.root);
    this.features = {}; this.axes = {};
    this.own = '';
    on('options', k => { if (k === 'preview') this.style(); });
  }
  setDoc(doc) {
    this.doc = doc; this.features = {}; this.built = null;
    this.axes = Object.fromEntries((doc?.source?.variable?.axes || []).map(a => [a.tag, a.def]));
    this.own = '';
    if (doc && this.visible) this.build();
  }
  show(on_) { this.visible = on_; if (on_) { this.render(); this.build(); } }
  changed() { this.built = null; if (!this.visible) return; clearTimeout(this.timer); this.timer = setTimeout(() => this.build(), 250); }

  async build() {
    const { doc } = this;
    if (!doc || this.built === doc.version) return;
    const id = ++seq, ver = doc.version;
    try {
      const bytes = await buildSfnt(doc);
      if (id !== seq || doc !== this.doc) return;
      const face = new FontFace(`fs-preview-${id}`, bytes);
      await face.load();
      if (id !== seq) return;
      document.fonts.add(face);
      if (this.face) document.fonts.delete(this.face);
      this.face = face; this.built = ver;
      this.note.textContent = '';
      this.style();
      emit('built');
    } catch (err) {
      console.info('preview', err);
      if (id === seq) this.note.textContent = t('The browser cannot show this font yet: {msg}', { msg: err.message });
    }
  }
  style() {
    const o = options.preview, st = this.page.style;
    if (o.sample !== this.shown) this.render();
    st.fontFamily = this.face ? `"${this.face.family}"` : 'inherit';
    st.fontSize = `${o.size}px`; st.lineHeight = o.line; st.textAlign = o.align;
    const f = Object.entries(this.features).map(([k, v]) => `"${k}" ${v ? 1 : 0}`);
    st.fontFeatureSettings = f.length ? f.join(', ') : 'normal';
    const ax = Object.entries(this.axes);
    st.fontVariationSettings = ax.length ? ax.map(([k, v]) => `"${k}" ${v}`).join(', ') : 'normal';
    this.root.classList.toggle('invert', !!o.invert);
  }
  render() {
    const kind = options.preview.sample;
    this.shown = kind;
    const edit = text => {
      const n = el('div.pv-text', { contenteditable: 'plaintext-only', spellcheck: 'false', role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('Preview text') }, text);
      if (n.contentEditable !== 'plaintext-only') n.contentEditable = 'true';
      n.addEventListener('input', () => { this.own = n.textContent; });
      return n;
    };
    if (kind === 'waterfall') {
      const line = this.own || pangram;
      this.page.replaceChildren(...[96, 72, 56, 44, 36, 28, 22, 18, 15, 12].map(px => el('div.pv-row', el('span.pv-size', String(px)), el('span.pv-line', { style: { fontSize: `${px}px` } }, line))));
    } else this.page.replaceChildren(edit(this.own || (kind === 'paragraph' ? paragraph : kind === 'alphabet' ? ALPHABET : pangram)));
    this.page.dataset.kind = kind;
  }
}
