// inspector.js
// Right-hand panel: the archive, or the selected files with a small preview.

import { state, on } from './store.js';
import { el } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import * as ops from './ops.js';
import { METHODS, ENCODINGS } from './ops.js';
import { formatSize, formatDate, files, items } from './viewer.js';
import { typeLabel, iconOf, kindOf } from './types.js';
import { show } from './preview.js';
import { cancel } from './codec.js';
import { dirOf, isLink } from './doc.js';

const sec = (title, ...kids) => el('div.insp-sec', title ? el('h3', t(title)) : null, ...kids);
const btn = (label, ic, run, extra = {}) => el('button.btn.sm', { type: 'button', onclick: run, ...extra }, ic ? el('span', { html: icon(ic, 14) }) : null, t(label));
const dl = (...rows) => el('dl.info', ...rows.filter(Boolean).flatMap(([k, v]) => [el('dt', t(k)), el('dd', { title: v }, v)]));
const num = n => n.toLocaleString(LANG);
const PROTECT = { aes: 'AES-256', zc: 'ZipCrypto', other: '?' };

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions; this.doc = null;
    this.onChange = () => this.later();
    on('sel', () => this.later()); on('unlocked', () => this.later());
  }
  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange); this.doc?.removeEventListener('saved', this.onChange);
    this.doc = doc;
    doc?.addEventListener('change', this.onChange); doc?.addEventListener('saved', this.onChange);
    this.later();
  }
  later() { clearTimeout(this.timer); this.timer = setTimeout(() => this.render(), 30); }

  render() {
    const { doc, root } = this;
    this.clean?.(); this.clean = null;
    if (this.group) cancel(this.group);
    if (!doc) { root.replaceChildren(); return; }
    if (root.contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA') return;
    const sel = this.viewer.selected, one = sel.length === 1 ? sel[0] : null;
    const [title, ic, body] = one && !one.dir ? ['File', iconOf(one.path), this.forFile(one)] : one ? ['Folder', 'folder', this.forFolder(one)] : sel.length ? ['Selection', 'selectAll', this.forMany(sel)] : ['Archive', 'zip', this.forArchive()];
    root.replaceChildren(el('div.insp-title', el('span', { html: icon(ic, 16) }), el('span', t(title))), ...body.filter(Boolean));
  }

  forFile(n) {
    const { actions } = this, e = n.entry, c = e.content, box = el('div.insp-preview'), locked = c.locked;
    if (locked) box.append(el('div.pv-note', el('div', { html: icon('lock', 36) }), btn('Enter password…', null, () => actions.unlock(c))));
    else if (c.readable) {
      box.append(el('div.pv-note', el('div', { html: icon(iconOf(e.path), 40) })));
      const group = this.group = {};
      // Wait a moment, so that arrowing through a list does not unpack every file.
      this.timer2 = setTimeout(() => {
        if (this.group !== group) return;
        show(box, e, { small: true, group }).then(r => { if (this.group === group) { this.clean = r.clean; if (r.meta) meta.textContent = r.meta; } else r.clean(); }, err => { if (this.group === group && err.code !== 'cancelled') box.replaceChildren(el('div.pv-note.bad', el('div', { html: icon('warn', 36) }), el('p', actions.explain(err)))); });
      }, 120);
    } else box.append(el('div.pv-note', el('div', { html: icon('warn', 36) }), el('p', t('Compressed with {method}, which this app cannot unpack. The file stays as it is when you save.', { method: METHODS[c.method] || c.method }))));
    const meta = el('span.insp-meta'), text = kindOf(e.path) === 'text';
    return [box, sec('', el('div.insp-name', el('strong', el('bdi', n.name)), meta),
      dl(['Type', isLink(e) ? t('Link') : t(typeLabel(e.path))], ['Size', formatSize(c.size)], c.packed && !this.doc.solid ? ['Packed', c.size ? `${formatSize(c.csize)} · ${Math.round(100 * c.csize / c.size)} %` : formatSize(c.csize)] : null, c.packed && !/^v\d|^m\d/.test(c.method) ? ['Method', METHODS[c.method] || String(c.method).replace(/[: ].*/, '')] : null,
        ['Modified', formatDate(e.mtime)], ['Folder', dirOf(e.path) || '/'], e.lock ? ['Protection', PROTECT[e.lock.type]] : null, c.crc != null && c.packed && !(c.enc?.type === 'aes' && !c.crc) ? ['CRC-32', c.crc.toString(16).padStart(8, '0').toUpperCase()] : null, e.comment ? ['Comment', e.comment] : null)),
    sec('', el('div.quick', this.quick('Extract', 'download', () => actions.extract([e])), this.quick(text ? 'Edit' : 'Show', text ? 'editText' : 'eye', () => actions.openRow(n)), this.quick('Rename', 'rename', () => actions.rename(n)), this.quick('Replace…', 'swap', () => actions.replaceFile(e))))];
  }
  quick(label, ic, run) { return el('button.quick-btn', { type: 'button', onclick: run }, el('span', { html: icon(ic, 20) }), t(label)); }

  forFolder(n) {
    const { actions } = this;
    return [el('div.insp-preview', el('div.pv-note.folder', el('div', { html: icon('folder', 52) }))), sec('', el('div.insp-name', el('strong', el('bdi', n.name))), dl(['Files', num(n.count)], ['Size', formatSize(n.size)], this.doc.isZip && !this.doc.solid ? ['Packed', formatSize(n.csize)] : null, ['Modified', formatDate(n.mtime)])),
      sec('', el('div.quick', this.quick('Extract', 'download', () => actions.extractSelected()), this.quick('Open', 'folderOpen', () => actions.openRow(n)), this.quick('Rename', 'rename', () => actions.rename(n)), this.quick('Delete', 'trash', () => actions.deleteSelected())))];
  }
  forMany(list) {
    const { actions } = this, sum = k => list.reduce((s, n) => s + n[k], 0);
    return [sec('', el('div.insp-name', el('strong', items(list.length))), dl(['Files', num(sum('count'))], ['Size', formatSize(sum('size'))], this.doc.isZip && !this.doc.solid ? ['Packed', formatSize(sum('csize'))] : null)),
      sec('', el('div.quick', this.quick('Extract', 'download', () => actions.extractSelected()), this.quick('Move to…', 'folderMove', () => actions.moveDialog()), this.quick('New ZIP', 'zip', () => actions.toNewArchive()), this.quick('Delete', 'trash', () => actions.deleteSelected())))];
  }

  forArchive() {
    const { doc, actions } = this, r = doc.root, fresh = doc.entries.some(e => e.content && !e.content.packed && !isLink(e)), counts = (doc.isZip || doc.format === '7z') && !fresh && !doc.origin?.startsWith('TAR'), packedAll = doc.packedSize && !doc.dirty ? doc.packedSize : r.csize, saved = r.size ? Math.max(0, 1 - packedAll / r.size) : 0, locks = doc.entries.filter(e => e.lock), type = doc.lock && locks.length ? doc.lock.type : locks[0]?.lock.type;
    const folders = doc.dirs.size - 1, odd = doc.entries.some(e => e.rawName);
    const kind = doc.origin || { zip: 'ZIP', tar: 'TAR', tgz: 'TAR.GZ', '7z': '7z' }[doc.format], target = doc.origin && ops.archiveName(doc.name, doc.format);
    const note = el('textarea.input', { rows: 4, placeholder: t('Add a comment that is stored in the archive'), 'aria-label': t('Comment') });
    note.value = doc.comment;
    note.addEventListener('change', () => doc.change('Change comment', d => { d.comment = note.value; }));
    const pick = el('select.input', { 'aria-label': t('File name alphabet') }, ...ENCODINGS.map(([v, l]) => el('option', { value: v, selected: (doc.encoding || 'auto') === v }, t(l))));
    pick.addEventListener('change', () => actions.setEncoding(pick.value));
    return [
      sec('', el('div.insp-name', el('strong', el('bdi', doc.name))), dl(['Format', kind], ['Files', num(r.count)], ['Folders', num(folders)], ['Size', formatSize(r.size)], counts ? ['Packed', formatSize(packedAll)] : null),
        counts && saved > 0.005 ? el('div.save-bar', el('div.bar', el('i', { style: { width: `${Math.round((1 - saved) * 100)}%` } })), el('span', t('{n} % smaller than unpacked', { n: Math.round(saved * 100) }))) : null,
        doc.origin ? el('p.insp-note', t('Opened from a {kind} file, which stays as it is. Changes are saved as “{name}”.', { kind, name: target })) : null,
        fresh && !doc.origin && doc.canLock ? el('p.insp-note', t('New files are compressed when you save.')) : null),
      sec('', el('div.quick', this.quick('Extract all', 'download', () => actions.extractAll()), this.quick('Add files…', 'filePlus', () => actions.addFiles()), this.quick('Add a folder…', 'folderPlus', () => actions.addFolder()), this.quick(locks.length ? 'Password' : 'Set password', 'lock', () => actions.password()))),
      locks.length ? sec('Protection', el('p.insp-note', el('span.lock-line', { html: icon('lock', 14) }), t('Protected with {type}: {what}', { what: files(locks.length), type: PROTECT[type] })), locks.some(e => e.content.locked) ? btn('Enter password…', 'unlock', () => actions.unlock(locks.find(e => e.content.locked).content)) : btn('Remove password', 'unlock', () => actions.removePassword())) : null,
      odd ? sec('File names', el('p.insp-note', t('Some names were stored without their alphabet. If they look wrong, pick another one.')), pick) : null,
      doc.isZip ? sec('Comment', note) : null,
    ];
  }
}
