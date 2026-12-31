// tools.js
// Dialogs and the longer jobs behind them: passwords, extracting, exporting, splitting.

import { state, emit, prefs } from './store.js';
import { el, dialog, toast, progress, download, field, selectEl, checkboxEl, pickFiles } from './ui.js';
import { icon } from './icons.js';
import { t, LANG } from './i18n.js';
import { makeLock, onLocked, baseOf, dirOf, isLink } from './doc.js';
import { cancel, ArchiveError } from './codec.js';
import { formatSize, files as fileCount, items } from './viewer.js';
import * as ops from './ops.js';

let app = null;
export const initTools = a => { app = a; };
const num = n => n.toLocaleString(LANG);

// ─── Messages ─────────────────────────────────────────────────────────────────

export function explain(err) {
  const name = err.path ? baseOf(err.path) : '';
  const text = {
    password: 'The password is wrong.', crc: 'The file is damaged: its checksum does not match.', data: 'The file is damaged or incomplete.',
    method: 'This file uses a compression or encryption this app cannot read.', read: 'The file on your computer was changed, moved or deleted. Open it again.', worker: 'This browser could not start the unpacker.', memory: 'This archive needs more memory than the browser allows.',
    split: 'A part of the archive is missing. Open all its parts together.',
  }[err.code];
  const msg = text ? t(text) : err.message || String(err);
  return name ? `${name}: ${msg}` : msg;
}
export function fail(err) {
  if (err.code === 'cancelled' || err.name === 'AbortError') { if (err.code) toast(t('Cancelled'), { timeout: 1800 }); return; }
  if (!(err instanceof ArchiveError)) console.warn(err);
  toast(explain(err), { kind: 'error', timeout: 8000 });
}

/** Shows progress with a Cancel button while fn({ onProgress, group }) runs. */
export async function busy(label, fn) {
  const p = progress(label), group = {}, box = [...document.querySelectorAll('.progress-box')].at(-1);
  let last = 0, stopped = false;
  box?.append(el('button.btn.sm', { type: 'button', onclick: () => { stopped = true; cancel(group); } }, t('Cancel')));
  const onProgress = f => { const now = performance.now(); if (now - last > 60) { last = now; p.set(f); } };
  try { const r = await fn({ onProgress, group }); if (stopped) throw new ArchiveError('cancelled'); return r; } finally { p.done(); }
}

// ─── Passwords ────────────────────────────────────────────────────────────────

function passwordInput({ value = '', name = 'password', fresh = false, label = 'Password' } = {}) {
  const input = el('input.input', { type: 'password', value, name, autocomplete: fresh ? 'new-password' : 'off', spellcheck: 'false', 'aria-label': t(label) });
  const eye = el('button.icon-btn', { type: 'button', 'data-tip': 'Show password', 'aria-label': t('Show password'), html: icon('eye', 17) });
  eye.addEventListener('click', () => { const on_ = input.type === 'password'; input.type = on_ ? 'text' : 'password'; eye.innerHTML = icon(on_ ? 'eyeOff' : 'eye', 17); input.dispatchEvent(new Event('peek')); });
  return { input, node: el('div.pw-row', input, eye) };
}

// Several files can hit the same locked archive at once: ask one after the other, and only if still needed.
let asking = Promise.resolve(), refused = 0;
onLocked((content, retry, tried, group) => {
  const since = performance.now(), turn = asking.then(async () => {
    if (refused > since) return false;
    const { lock } = content;
    if (lock.password !== null && lock.password !== tried) return true;
    const { input, node } = passwordInput();
    document.body.classList.add('asking');
    const ok = await dialog({
      title: 'Password needed', width: 420, className: 'pw-ask',
      body: el('div.stack', el('p.dlg-text', t(retry && tried !== null ? (lock.verified ? 'This file has a different password.' : 'That password is wrong. Try again.') : 'This archive is protected. Enter its password to open the files.')), field('Password', node)),
      buttons: [{ label: 'Cancel', value: null }, { label: 'Unlock', value: true, primary: true }],
      validate: () => { if (!input.value) input.focus(); return !!input.value; },
    });
    document.body.classList.remove('asking');
    if (!ok) { refused = performance.now(); if (group) cancel(group); return false; }
    if (lock.verified && retry) content.lock = makeLock(lock.type, input.value); else lock.password = input.value;
    return true;
  });
  asking = turn.catch(() => {});
  return turn;
});

/** Makes sure the password of a protected archive is known and right. */
export async function unlock(doc, content = null) {
  const locked = doc.entries.filter(e => e.content?.enc && e.content.enc.type !== 'other');
  if (!content) content = locked.filter(e => e.content.locked).sort((a, b) => a.content.size - b.content.size)[0]?.content;
  if (!content) return true;
  // The smallest file proves the password fastest.
  const probe = content.size > 5e6 ? locked.filter(e => e.content.lock === content.lock).reduce((a, b) => (b.content.size < a.content.size ? b : a)).content : content;
  try { await probe.test(); } catch (err) { if (err.code !== 'cancelled') fail(err); if (probe.lock.verified !== true) { probe.lock.password = null; return false; } }
  emit('unlocked');
  return true;
}

const TYPES = [['aes', 'AES-256: strong, for 7-Zip, WinZip, WinRAR and Keka'], ['zc', 'ZipCrypto: weak, but opens in Windows Explorer and everywhere else']];
const randomPassword = () => { const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', out = []; while (out.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 224 && out.length < 20) out.push(set[b % 56]); return out.join('').replace(/(.{5})(?=.)/g, '$1-'); };

/** Password fields shared by "Set password" and the export dialog. */
function passwordForm({ optional = false, seven = false, hide = false } = {}) {
  const a = passwordInput({ fresh: true }), b = passwordInput({ fresh: true, name: 'repeat', label: 'Repeat password' }), again = field('Repeat password', b.input), error = el('p.error-text', { role: 'alert' });
  a.input.addEventListener('peek', () => { again.hidden = a.input.type === 'text'; });
  const type = selectEl(TYPES, prefs('lockType') || 'aes'), names = checkboxEl('Hide the file names as well', hide), more = el('div.stack', again, seven ? names : field('Encryption', type), error);
  const suggest = el('button.link-btn', { type: 'button' }, t('Suggest a password'));
  suggest.addEventListener('click', () => { a.input.value = b.input.value = randomPassword(); if (a.input.type === 'password') a.node.querySelector('button').click(); a.input.dispatchEvent(new Event('input')); a.input.select(); });
  if (optional) { more.hidden = true; a.input.addEventListener('input', () => { more.hidden = !a.input.value; }); }
  return {
    node: el('div.stack', el('div', field(optional ? 'Password (optional)' : 'Password', a.node), suggest), more),
    get lock() { return a.input.value ? makeLock(seven ? 'aes' : type.value, a.input.value) : null; },
    get hideNames() { return names.input.checked; },
    valid() {
      error.textContent = '';
      if (!a.input.value) { if (!optional) a.input.focus(); return optional; }
      if (a.input.type !== 'text' && a.input.value !== b.input.value) { error.textContent = t('The two passwords are not the same.'); b.input.focus(); return false; }
      prefs('lockType', type.value);
      return true;
    },
  };
}
const canLock = doc => { if (doc.canLock) return true; toast(t('TAR archives cannot have a password. Save the archive as ZIP first.'), { kind: 'warn', timeout: 5000 }); return false; };

export async function setPassword(doc) {
  if (!canLock(doc) || !(await unlock(doc))) return;
  const seven = doc.format === '7z', form = passwordForm({ seven, hide: doc.hideNames }), has = doc.entries.some(e => e.lock);
  const ok = await dialog({
    title: has ? 'Change password' : 'Protect with a password', width: 480,
    body: el('div.stack', form.node, el('p.dlg-hint', t(seven ? 'A lost password cannot be recovered.' : 'The names of the files stay visible without the password. A lost password cannot be recovered.'))),
    buttons: [...(has ? [{ label: 'Remove password', value: 'off' }, { spacer: true }] : []), { label: 'Cancel', value: null }, { label: 'Protect', value: true, primary: true }],
    validate: v => v === 'off' || form.valid(),
  });
  if (!ok) return;
  if (ok === 'off') { removePassword(doc); return; }
  doc.hideNames = seven && form.hideNames;
  relock(doc, form.lock, has ? 'Change password' : 'Set password');
  toast(t('The password applies when you save.'), { kind: 'success', action: { label: t('Save'), run: () => app.save() }, timeout: 6000 });
}
function relock(doc, lock, label) { doc.change(label, d => { d.lock = lock; d.entries = d.entries.map(e => (e.dir || e.content.enc?.type === 'other' ? e : Object.freeze({ ...e, lock }))); }); }
export async function removePassword(doc) {
  if (!(await unlock(doc))) return;
  relock(doc, null, 'Remove password');
  toast(t('The password is removed when you save.'), { kind: 'success', action: { label: t('Save'), run: () => app.save() }, timeout: 6000 });
}

// ─── Adding ───────────────────────────────────────────────────────────────────

export async function clashDialog(n, where = 'archive') {
  let v = 'replace';
  const opt = (value, label, hint) => el('label.choice', el('input', { type: 'radio', name: 'clash', value, checked: value === v, onchange: () => { v = value; } }), el('div', el('strong', t(label)), el('span', t(hint))));
  const ok = await dialog({
    title: where === 'archive' ? 'Some files are already in the archive' : 'Some files already exist in this folder', width: 460,
    body: el('div.stack', el('p.dlg-text', t('Names already in use: {what}', { what: fileCount(n) })), el('div.choice-list', opt('replace', 'Replace', 'The new files take the place of the old ones'), opt('keep', 'Keep both', 'New files get a number after their name'), opt('skip', 'Skip', 'Leave the existing files as they are'))),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Continue', value: true, primary: true }],
  });
  return ok ? v : null;
}

export function moveDialog(doc, count, allowed) {
  const list = el('select.input.folder-list', { size: 10, 'aria-label': t('Folder') });
  void doc.root;
  for (const p of [...doc.dirs.keys()].sort((a, b) => a.localeCompare(b, LANG, { numeric: true }))) if (allowed(p)) list.append(el('option', { value: p }, p ? `${'\u2003'.repeat(p.split('/').length)}${baseOf(p)}` : doc.name));
  if (list.options.length) list.selectedIndex = 0;
  return dialog({ title: 'Move to a folder', width: 420, body: el('div.stack', el('p.dlg-text', items(count)), list), buttons: [{ label: 'Cancel', value: null }, { label: 'Move', value: true, primary: true }], onOpen: (box, close) => list.addEventListener('dblclick', () => close(true)) }).then(ok => (ok && list.selectedIndex >= 0 ? list.value : null));
}

// ─── Extracting ───────────────────────────────────────────────────────────────

/** Writes entries to the computer. `from`: folder whose content is taken without its path. */
export async function extract(doc, entries, from = '') {
  const files = entries.filter(e => !e.dir && !isLink(e)), size = files.reduce((s, e) => s + e.content.size, 0), packed = files.reduce((s, e) => s + e.content.csize, 0);
  if (!files.length && !entries.some(e => e.dir)) { toast(t('There is nothing to extract.'), { kind: 'warn' }); return; }
  // A tiny archive that unpacks to gigabytes is a known trick to fill up disks.
  if (size > 2 ** 30 && size > packed * 100 && !(await dialog({ title: 'Extract a very large archive?', body: el('p.dlg-text', t('The files take {packed} now and {size} after extracting. That is unusual and can fill up your disk.', { packed: formatSize(packed), size: formatSize(size) })), buttons: [{ label: 'Cancel', value: null }, { label: 'Extract anyway', value: true, danger: true }] }))) return;
  try {
    if (files.length === 1 && entries.length === 1 && dirOf(files[0].path) === from) {
      const e = files[0], data = await busy('Extracting…', o => e.content.data(o));
      await app.saveFile(data, baseOf(ops.safePath(e.path)));
      return;
    }
    if (!window.showDirectoryPicker) { await extractByDownload(files, from); return; }
    let dir;
    try { dir = await showDirectoryPicker({ mode: 'readwrite', id: 'extract' }); } catch (err) { if (err.name === 'AbortError') return; throw err; }
    await extractInto(dir, entries, from);
  } catch (err) { fail(err); }
}
export async function extractInto(dir, entries, from = '') {
  const there = await ops.countExisting(dir, entries, from), onClash = there ? await clashDialog(there, 'folder') : 'keep';
  if (!onClash) return null;
  const r = await busy('Extracting…', o => ops.extractTo(dir, entries, { from, onClash, ...o }));
  const parts = [t('Extracted to “{folder}”: {what}.', { what: fileCount(r.done), folder: dir.name })];
  if (r.skipped) parts.push(t('Skipped: {n}.', { n: num(r.skipped) }));
  if (r.links) parts.push(t('Links left out: {n}.', { n: num(r.links) }));
  toast(parts.join(' '), { kind: 'success', timeout: 5000 });
  if (r.failed.length) dialog({ title: 'Some files could not be extracted', width: 520, buttons: [{ label: 'Close', value: true, primary: true }], body: el('ul.fail-list', ...r.failed.slice(0, 200).map(f => el('li', el('strong', f.path), ' ', explain({ code: f.code, message: f.code })))) });
  return r;
}
/** Firefox and Safari cannot write into folders: a few files are downloaded one by one, more as one plain ZIP. */
async function extractByDownload(files, from) {
  if (files.length <= 8) {
    const data = await busy('Extracting…', async o => { const out = []; for (const e of files) out.push([baseOf(ops.safePath(e.path)), await e.content.data(o)]); return out; });
    for (const [name, blob] of data) { download(new Blob([blob], { type: 'application/octet-stream' }), name); await new Promise(r => setTimeout(r, 250)); }
    return;
  }
  const list = files.map(e => (from && e.path.startsWith(`${from}/`) ? { ...e, path: e.path.slice(from.length + 1) } : e));
  const r = await busy('Extracting…', o => ops.pack(list, { lock: null, ...o }));
  download(r.blob, `${from ? baseOf(from) : ops.archiveName(state.active.name, 'zip').replace(/\.zip$/, '')}.zip`);
  toast(t('This browser cannot save into folders, so the files come as one ZIP without a password. Double-click it to unpack.'), { timeout: 8000 });
}

// ─── Exporting ────────────────────────────────────────────────────────────────

const LEVELS = [['keep', 'Keep as it is'], ['1', 'Fast'], ['6', 'Normal'], ['9', 'Smallest file'], ['0', 'No compression']];

/** format: 'zip' or '7z' */
export async function exportZip(doc, format = 'zip') {
  const seven = format === '7z', form = passwordForm({ optional: true, seven }), level = selectEl(seven ? LEVELS.slice(1) : LEVELS, seven ? '6' : 'keep'), junkCount = doc.entries.filter(ops.isJunk).length, junk = checkboxEl(t('Leave out hidden system files (macOS, Windows): {n}', { n: num(junkCount) }), true), locked = doc.entries.some(e => e.lock);
  const ok = await dialog({
    title: seven ? 'Export as 7z' : 'Export as ZIP', width: 480,
    body: el('div.stack', field('Compression', level, seven ? 'Usually smaller than a ZIP, but opening it needs a program such as 7-Zip, WinRAR or Keka, or a recent Windows or macOS.' : 'Pictures, music and videos are packed already and are only stored.'), junkCount ? junk : null, form.node, locked ? el('p.dlg-hint', t('Without a new password here, the copy keeps the current one.')) : null),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }], validate: () => form.valid(),
  });
  if (!ok) return;
  const entries = junkCount && junk.input.checked ? doc.entries.filter(e => !ops.isJunk(e)) : doc.entries, keep = level.value === 'keep';
  try {
    const r = await busy('Packing…', o => ops.pack(entries, { format, lock: form.lock || undefined, hideNames: form.hideNames, level: keep ? 6 : +level.value, recompress: !keep, comment: doc.comment, ...o }));
    await app.saveFile(r.blob, ops.archiveName(doc.name, format), seven ? 'application/x-7z-compressed' : 'application/zip');
  } catch (err) { fail(err); }
}
export async function exportAs(doc, format, { lock } = {}) {
  try {
    if (format !== 'zip' && doc.entries.some(e => e.lock)) toast(t('TAR has no password protection: the files in this copy are readable by everyone.'), { kind: 'warn', timeout: 7000 });
    const r = await busy('Packing…', o => ops.pack(doc.entries, { format, lock, comment: doc.comment, name: ops.archiveName(doc.name, format), ...o }));
    await app.saveFile(r.blob, ops.archiveName(doc.name, format), { zip: 'application/zip', tar: 'application/x-tar', tgz: 'application/gzip' }[format]);
  } catch (err) { fail(err); }
}
export function exportList(doc) { return app.saveFile(new Blob([ops.listCSV(doc, ['Name', 'Size', 'Packed', 'Modified', 'CRC-32'].map(x => t(x)))], { type: 'text/csv' }), ops.archiveName(doc.name, 'zip').replace(/(\.zip)?$/, '.csv'), 'text/csv'); }

export async function splitTool(doc) {
  const size = selectEl([['10', '10 MB'], ['20', '20 MB'], ['25', '25 MB'], ['100', '100 MB'], ['700', '700 MB'], ['own', 'Other size…']], prefs('split') || '20', v => { own.hidden = v !== 'own'; }), own = el('div.row', el('input.input.num', { type: 'number', min: 1, step: 'any', value: 50, 'aria-label': t('Size in MB') }), el('span.unit', 'MB'));
  own.hidden = size.value !== 'own';
  const ok = await dialog({
    title: 'Split into several ZIPs', width: 460,
    body: el('div.stack', el('p.dlg-text', t('Makes smaller ZIPs, for example to send by email. Each one opens on its own; nobody has to join them.')), field('Largest size of each ZIP', size, 'Email services often allow 20 to 25 MB.'), own),
    buttons: [{ label: 'Cancel', value: null }, { label: 'Split', value: true, primary: true }],
    validate: () => size.value !== 'own' || +own.firstChild.value > 0,
  });
  if (!ok) return;
  prefs('split', size.value);
  try {
    const mb = size.value === 'own' ? +own.firstChild.value : +size.value, stem = ops.archiveName(doc.name, 'zip').replace(/\.[^.]+$/, '');
    let dir = null;
    if (window.showDirectoryPicker) { try { dir = await showDirectoryPicker({ mode: 'readwrite', id: 'extract' }); } catch (err) { if (err.name === 'AbortError') return; } }
    const parts = await busy('Packing…', o => ops.splitZip(doc, mb * 1024 * 1024, o)), over = parts.filter(p => p.over).length;
    const names = n => parts.map((_, i) => `${n}-${String(i + 1).padStart(String(parts.length).length, '0')}.zip`);
    let base = stem;
    const inUse = async list => { for (const x of list) if (await dir.getFileHandle(x).then(() => true, () => false)) return true; return false; };
    if (dir) for (let k = 2; await inUse(names(base)); k++) base = `${stem} (${k})`; // never overwrite
    for (let i = 0; i < parts.length; i++) {
      const name = names(base)[i];
      if (dir) { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(parts[i].blob); await w.close(); } else { download(parts[i].blob, name); await new Promise(r => setTimeout(r, 300)); }
    }
    toast(t('ZIPs created: {n}', { n: parts.length }), { kind: 'success' });
    if (over) toast(t('ZIPs above the limit, because a single file does not fit: {n}', { n: over }), { kind: 'warn', timeout: 7000 });
  } catch (err) { fail(err); }
}

export const pick = opts => pickFiles(opts);
/** Lets the user choose a folder. Returns the same list as a drop, or null. */
export async function pickFolder() {
  if (window.showDirectoryPicker) {
    try { return await ops.walkHandle(await showDirectoryPicker({ id: 'add' })); } catch (err) { if (err.name === 'AbortError') return null; }
  }
  return new Promise(done => {
    const input = el('input', { type: 'file', multiple: true });
    input.webkitdirectory = true;
    input.addEventListener('change', () => done(ops.fromFileList([...input.files]))); input.addEventListener('cancel', () => done(null));
    input.click();
  });
}
export { dirOf };
