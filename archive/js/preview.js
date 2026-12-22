// preview.js
// Looks into files without extracting them: pictures, sound, video, text and raw bytes.
// Text can be changed and goes straight back into the archive.
// Content is untrusted: HTML and SVG source is shown as text, pictures only through <img>.

import { el, dialog, toast } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { kindOf, mimeOf, iconOf } from './types.js';
import { Content, baseOf, extOf } from './doc.js';
import { formatSize } from './viewer.js';

const EDIT_LIMIT = 4 << 20, IMAGE_LIMIT = 80 << 20;

/** Text with its encoding, or null when the bytes are not text. */
export function decodeText(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b), encoding: 'UTF-16' };
  if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(b), encoding: 'UTF-16' };
  const probe = b.subarray(0, 8192);
  if (probe.includes(0)) return null;
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: 'UTF-8', bom: b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf }; } catch { /* an older encoding */ }
  let odd = 0;
  for (const x of probe) if (x < 32 && ![9, 10, 12, 13, 27].includes(x)) odd++;
  return odd > probe.length / 100 ? null : { text: new TextDecoder('windows-1252').decode(b), encoding: 'Windows-1252' };
}
function hexDump(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 16) {
    const r = b.subarray(i, i + 16);
    s += `${i.toString(16).padStart(6, '0')}  ${[...r].map(x => x.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${[...r].map(x => (x > 31 && x < 127 ? String.fromCharCode(x) : '·')).join('')}\n`;
  }
  return s;
}

/** Fills `box` with a view of the entry. Returns { clean, text?: { area, info } }. */
export async function show(box, entry, { small = false, group } = {}) {
  const kind = kindOf(entry.path), size = entry.content.size, urls = [];
  const url = blob => { const u = URL.createObjectURL(blob); urls.push(u); return u; }, clean = () => urls.forEach(u => URL.revokeObjectURL(u));
  const note = (ic, ...lines) => box.replaceChildren(el('div.pv-note', el('div', { html: icon(ic, small ? 40 : 52) }), ...lines.map(x => el('p', x))));
  if (small && size > 30 << 20) { note(iconOf(entry.path)); return { clean }; }
  const blob = await entry.content.data({ group });
  if (kind === 'image' && size <= IMAGE_LIMIT) {
    const img = el('img.pv-img', { alt: baseOf(entry.path), src: url(new Blob([blob], { type: mimeOf(entry.path) })) });
    const ok = await img.decode().then(() => true, () => false);
    if (ok) { box.replaceChildren(img); return { clean, meta: img.naturalWidth ? `${img.naturalWidth} × ${img.naturalHeight}` : '' }; }
  }
  if (kind === 'audio' || kind === 'video') {
    const m = el(kind, { controls: true, preload: 'metadata', src: url(new Blob([blob], { type: mimeOf(entry.path) })) });
    m.addEventListener('error', () => note(iconOf(entry.path), t('This browser cannot play this file.')));
    box.replaceChildren(m);
    return { clean };
  }
  const head = new Uint8Array(await blob.slice(0, small ? 3000 : EDIT_LIMIT).arrayBuffer());
  let d = decodeText(head);
  if (!d && head.length < blob.size) d = null;
  if (d && kind !== 'picture') {
    if (small) { box.replaceChildren(el('pre.pv-snip', d.text.slice(0, 1500))); return { clean }; }
    const whole = blob.size <= EDIT_LIMIT, area = el('textarea.pv-text', { spellcheck: 'false', readOnly: !whole, wrap: /^(csv|tsv|log)$/.test(extOf(entry.path)) ? 'off' : 'soft', 'aria-label': baseOf(entry.path) });
    area.value = d.text;
    box.replaceChildren(area);
    if (!whole) box.prepend(el('p.pv-hint', t('This file is large. Only the first {size} are shown.', { size: formatSize(EDIT_LIMIT) })));
    return { clean, meta: d.encoding, text: whole ? { area, ...d } : null };
  }
  if (small) { note(iconOf(entry.path)); return { clean }; }
  box.replaceChildren(el('p.pv-hint', t('There is no preview for this type of file. These are its first bytes.')), el('pre.pv-hex', hexDump(head.subarray(0, 4096))));
  return { clean };
}

/** The large viewer. `list` are the files to step through. */
export function openViewer(doc, list, entry, { extract, explain }) {
  let at = Math.max(0, list.findIndex(e => e.id === entry.id)), now = null, turn = 0, busy = false;
  const box = el('div.pv-box'), title = el('span.pv-name'), meta = el('span.pv-meta'), save = el('button.btn.primary', { type: 'button' }, t('Save to archive')), prev = el('button.icon-btn', { type: 'button', 'data-tip': 'Previous file', 'aria-label': t('Previous file'), html: icon('chevronLeft', 20) }), next = el('button.icon-btn', { type: 'button', 'data-tip': 'Next file', 'aria-label': t('Next file'), html: icon('chevronRight', 20) });
  const changed = () => !!now?.text && now.text.area.value !== now.start;
  const sync = () => { save.hidden = !now?.text; save.disabled = !changed(); };
  const load = async () => {
    const id = ++turn, e = doc.byId(list[at].id);
    now?.clean(); now = null;
    title.textContent = baseOf(e.path); meta.textContent = formatSize(e.content.size);
    prev.disabled = at === 0; next.disabled = at === list.length - 1; sync();
    box.replaceChildren(el('div.pv-note', el('div.spinner')));
    try {
      const r = await show(box, e);
      if (id !== turn) { r.clean(); return; }
      now = r;
      if (r.meta) meta.textContent = `${formatSize(e.content.size)} · ${r.meta}`;
      if (r.text) { now.start = r.text.area.value; r.text.area.addEventListener('input', sync); r.text.area.focus({ preventScroll: true }); r.text.area.setSelectionRange(0, 0); }
    } catch (err) { if (id === turn) box.replaceChildren(el('div.pv-note', el('div', { html: icon(err.code === 'cancelled' ? 'lock' : 'warn', 44) }), el('p', err.code === 'cancelled' ? t('This file needs a password.') : explain(err)))); }
    sync();
  };
  const store = () => {
    if (!changed()) return true;
    const e = doc.byId(list[at].id), { area, text, bom, encoding } = now.text;
    let v = area.value;
    if (/\r\n/.test(text) && !/[^\r]\n/.test(text)) v = v.replace(/\n/g, '\r\n'); // keep Windows line ends
    doc.change('Edit file', d => d.replace(e, { content: Content.plain(new Blob([bom ? '\ufeff' : '', v])), mtime: Date.now() }));
    if (encoding !== 'UTF-8') toast(t('Saved as UTF-8 instead of {encoding}.', { encoding }), { kind: 'info' });
    now.start = area.value; now.text.text = v; sync();
    return true;
  };
  const step = async d => { if (busy || at + d < 0 || at + d >= list.length) return; busy = true; if (await settle()) { at += d; await load(); } busy = false; };
  const settle = async () => {
    if (!changed()) return true;
    const r = await dialog({ title: 'Keep your changes?', width: 420, body: el('p.dlg-text', t('You changed “{name}”.', { name: title.textContent })), buttons: [{ label: 'Discard', value: 'no' }, { spacer: true }, { label: 'Cancel', value: null }, { label: 'Save to archive', value: 'yes', primary: true }] });
    if (r === 'yes') store();
    return !!r;
  };
  save.addEventListener('click', () => store());
  prev.addEventListener('click', () => step(-1)); next.addEventListener('click', () => step(1));
  return new Promise(done => {
    const close = async () => { if (!(await settle())) return; turn++; now?.clean(); document.removeEventListener('keydown', key, true); shell.remove(); done(); };
    const key = e => {
      if ([...document.querySelectorAll('.backdrop.show')].at(-1) !== shell) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); store(); } else if (/^Arrow(Left|Right)$/.test(e.key) && !/^(TEXTAREA|AUDIO|VIDEO|INPUT)$/.test(e.target.tagName)) { e.preventDefault(); step(e.key === 'ArrowLeft' ? -1 : 1); }
    };
    const shell = el('div.backdrop.show.pv-shell', el('div.dialog.pv-dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': t('File viewer') },
      el('div.pv-head', prev, next, title, meta, el('div.grow'), save, el('button.btn', { type: 'button', 'aria-label': t('Extract'), onclick: () => extract([doc.byId(list[at].id)]) }, el('span', { html: icon('download', 15) }), el('span.pv-label', t('Extract'))), el('button.icon-btn', { type: 'button', 'aria-label': t('Close'), html: icon('close', 18), onclick: close })), box));
    shell.addEventListener('pointerdown', e => { if (e.target === shell) close(); });
    document.addEventListener('keydown', key, true);
    document.body.append(shell);
    shell.querySelector('.pv-dialog').tabIndex = -1; shell.querySelector('.pv-dialog').focus();
    load();
  });
}
