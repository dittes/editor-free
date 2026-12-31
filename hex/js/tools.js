// tools.js
// Dialogs for whole-file and range operations. Each one shows what it will do,
// then changes the document through doc.change() (undoable) or saves a file.

import { state, emit, saveToolOpts } from './store.js';
import { el, dialog, field, selectEl, segmented, checkboxEl, toast, formatBytes, download, progress } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import * as ops from './ops.js';
import { runWorker } from './lib.js';

let app;
export function initTools(a) { app = a; }

const hexOff = n => `0x${n.toString(16).toUpperCase()}`;
const stem = name => name.replace(/\.[^.]+$/, '') || name;
export { stem };

function scopeControl(doc, value, onChange) {
  const hasSel = !!doc.sel;
  const node = segmented([['selection', 'Selection'], ['file', 'Whole file']], hasSel ? value : 'file', onChange);
  if (!hasSel) node.querySelector('[role=radio]').disabled = true;
  return node;
}

function rangeFor(doc, scope) {
  return scope === 'selection' && doc.sel ? { ...doc.sel } : { start: 0, end: doc.size };
}

// ─── New file ─────────────────────────────────────────────────────────────────

export async function newFileDialog() {
  const size = el('input.input.num', { type: 'number', min: 0, value: 256, step: 1 });
  const unit = selectEl([['1', 'bytes'], ['1024', 'KB'], ['1048576', 'MB']], '1');
  const fill = el('input.input', { type: 'text', value: '00', spellcheck: false });
  let kind = 'byte';
  const fillField = field('Fill with (hex)', fill, 'One byte like 00 or FF, or a pattern like DE AD BE EF.');
  const name = el('input.input', { type: 'text', value: t('Untitled.bin') });
  const body = el('div.stack',
    field('File name', name),
    el('div.row', field('Size', size), field('Unit', unit)),
    segmented([['byte', 'Pattern'], ['random', 'Random bytes']], kind, v => { kind = v; fillField.style.display = v === 'byte' ? '' : 'none'; }),
    fillField);
  const ok = await dialog({
    title: 'New file', body, width: 420,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    validate: () => {
      const n = Math.floor(+size.value * +unit.value);
      if (!(n >= 0) || n > 512 * 1024 * 1024) { toast(t('Choose a size between 0 bytes and 512 MB.'), { kind: 'warn' }); return false; }
      if (kind === 'byte' && n && !ops.parseHex(fill.value)) { fill.classList.add('bad'); return false; }
      return true;
    },
  });
  if (!ok) return;
  const n = Math.floor(+size.value * +unit.value);
  const bytes = ops.fillBytes(n, kind === 'random' ? 'random' : ops.parseHex(fill.value) || new Uint8Array([0]));
  const doc = app.openBlob(new Blob([bytes]), name.value.trim() || t('Untitled.bin'));
  doc.isNew = true;
  return doc;
}

// ─── Go to offset ─────────────────────────────────────────────────────────────

export async function gotoDialog() {
  const doc = app.doc;
  if (!doc) return;
  let base = state.opts.view.offsetBase;
  const input = el('input.input', { type: 'text', placeholder: base === 'dec' ? '1024' : '0x400', spellcheck: false, autocomplete: 'off' });
  const extend = checkboxEl('Select from the cursor to there', false);
  const err = el('p.error-text', { hidden: true });
  const body = el('div.stack',
    field('Offset', input, 'Examples: 0x1F40, 8000, +0x10 or -16 (relative to the cursor).'),
    segmented([['hex', 'Hexadecimal'], ['dec', 'Decimal']], base, v => { base = v; input.placeholder = v === 'dec' ? '1024' : '0x400'; }),
    extend, err,
    el('p.field-hint', t('File size: {n} bytes ({h})', { n: doc.size.toLocaleString(), h: hexOff(doc.size) })));
  let target = null;
  const ok = await dialog({
    title: 'Go to offset', body, width: 400,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Go', value: true, primary: true }],
    validate: () => {
      target = ops.parseOffset(input.value, { base, current: doc.cursor, size: doc.size });
      if (target === null) { err.hidden = false; err.textContent = t('Enter an offset between 0 and {max}.', { max: base === 'dec' ? doc.size : hexOff(doc.size) }); input.classList.add('bad'); return false; }
      return true;
    },
  });
  if (!ok) return;
  if (extend.input.checked) {
    const a = Math.min(doc.cursor, target), b = Math.max(doc.cursor, target);
    app.viewer.reveal(a, b);
  } else app.viewer.reveal(target, target);
  app.viewer.refocus();
}

// ─── Compare ──────────────────────────────────────────────────────────────────

export async function compareDialog() {
  const doc = app.doc;
  const others = state.docs.filter(d => d !== doc);
  let choice = others.length ? others[0].id : 'file';
  const list = el('div.choice-list',
    ...others.map(d => el('label.choice', el('input', { type: 'radio', name: 'cmp', value: d.id, checked: d.id === choice, onchange: () => { choice = d.id; } }),
      el('div', el('strong', d.name), el('span', `${d.size.toLocaleString()} ${t('bytes')}`)))),
    el('label.choice', el('input', { type: 'radio', name: 'cmp', value: 'file', checked: choice === 'file', onchange: () => { choice = 'file'; } }),
      el('div', el('strong', t('Another file…')), el('span', t('Pick a file from this computer')))));
  const body = el('div.stack', doc ? el('p.dlg-text', t('Compare "{name}" byte by byte with:', { name: doc.name })) : el('p.dlg-text', t('Pick two files to compare byte by byte.')), doc ? list : null);
  if (doc) {
    const ok = await dialog({ title: 'Compare files', body, width: 460, buttons: [{ label: 'Cancel', value: null }, { label: 'Compare', value: true, primary: true }] });
    if (!ok) return;
    let other = state.docs.find(d => d.id === choice);
    if (!other) {
      const files = await app.pickFiles({});
      if (!files.length) return;
      other = await app.openFile(files[0], { background: true });
    }
    if (other) app.actions.startCompare(doc, other);
    return;
  }
  // From the start screen: pick two files
  const files = await app.pickFiles({ multiple: true });
  if (!files.length) return;
  const a = await app.openFile(files[0]);
  let b;
  if (files[1]) b = await app.openFile(files[1], { background: true });
  else {
    toast(t('Now pick the second file.'));
    const more = await app.pickFiles({});
    if (!more.length) return;
    b = await app.openFile(more[0], { background: true });
  }
  if (a && b) app.actions.startCompare(a, b);
}

// ─── Export code snippet ──────────────────────────────────────────────────────

const SNIPPET_LIMIT = 4 * 1024 * 1024;

export async function snippetDialog(kind0) {
  const doc = app.doc;
  if (!doc) return;
  const o = state.opts.snippet ||= { kind: 'c', perLine: 16, name: 'data', upper: true };
  if (kind0) o.kind = kind0;
  let scope = doc.sel ? 'selection' : 'file';
  const out = el('textarea.input.code-out', { readonly: true, spellcheck: false, rows: 12, 'aria-label': t('Export code snippet') });
  const note = el('p.field-hint');
  const name = el('input.input', { type: 'text', value: o.name, spellcheck: false });
  const per = el('input.input.num', { type: 'number', min: 1, max: 64, value: o.perLine });
  const nameField = field('Variable name', name);
  let bytes = null;
  const refresh = async () => {
    const r = rangeFor(doc, scope);
    const len = r.end - r.start;
    nameField.style.display = ['c', 'js', 'python'].includes(o.kind) ? '' : 'none';
    if (len > SNIPPET_LIMIT) { out.value = ''; note.textContent = t('That is {size}. Snippets are limited to 4 MB; select a smaller range.', { size: formatBytes(len) }); bytes = null; return; }
    bytes = await doc.read(r.start, len);
    o.name = name.value.replace(/[^\w$]/g, '_') || 'data';
    o.perLine = Math.max(1, Math.min(64, +per.value || 16));
    saveToolOpts();
    const text = ops.snippet(bytes, o.kind, { name: o.name, perLine: o.perLine, upper: state.opts.view.upper, offset: r.start });
    out.value = text.length > 400000 ? text.slice(0, 400000) + '\n…' : text;
    out.fullText = text;
    note.textContent = t('{n} bytes from {off}', { n: len.toLocaleString(), off: hexOff(r.start) });
  };
  name.addEventListener('input', refresh);
  per.addEventListener('input', refresh);
  const body = el('div.stack',
    el('div.row', field('Format', selectEl(ops.SNIPPETS, o.kind, v => { o.kind = v; refresh(); })), field('Bytes per line', per)),
    scopeControl(doc, scope, v => { scope = v; refresh(); }),
    nameField, out, note);
  refresh();
  const ext = { c: 'h', js: 'js', python: 'py', base64: 'txt', hex: 'txt', dump: 'txt' };
  const res = await dialog({
    title: 'Export code snippet', body, width: 620,
    buttons: [{ label: 'Save as file…', value: 'save' }, { spacer: true }, { label: 'Close', value: null }, { label: 'Copy', value: 'copy', primary: true }],
  });
  if (!res || !bytes) return;
  const text = out.fullText || out.value;
  if (res === 'copy') app.actions.copyText(text);
  else download(new Blob([text], { type: 'text/plain' }), `${stem(doc.name)}.${ext[o.kind]}`);
}

// ─── Bitwise & fill ───────────────────────────────────────────────────────────

export async function bitwiseDialog(op0) {
  const doc = app.doc;
  if (!doc) return;
  if (!doc.size) { toast(t('The file is empty.'), { kind: 'warn' }); return; }
  let op = op0 || 'xor', scope = doc.sel ? 'selection' : 'file';
  const operand = el('input.input', { type: 'text', value: 'FF', spellcheck: false });
  const bits = el('input.input.num', { type: 'number', min: 1, max: 7, value: 1 });
  const opField = field('Operand (hex)', operand, 'Repeated over the range, e.g. FF or 12 34.');
  const bitField = field('Bits', bits);
  const before = el('code.preview-hex'), after = el('code.preview-hex');
  const note = el('p.field-hint');
  const needs = () => ({ pattern: ['xor', 'and', 'or', 'add', 'sub'].includes(op), bits: ['shl', 'shr', 'rol', 'ror'].includes(op) });
  const operandValue = () => (needs().pattern ? ops.parseHex(operand.value) : needs().bits ? Math.max(1, Math.min(7, +bits.value || 1)) : null);
  const refresh = async () => {
    const n = needs();
    opField.style.display = n.pattern ? '' : 'none';
    bitField.style.display = n.bits ? '' : 'none';
    const r = rangeFor(doc, scope);
    const sample = await doc.read(r.start, Math.min(16, r.end - r.start));
    const v = operandValue();
    operand.classList.toggle('bad', n.pattern && !v);
    before.textContent = ops.toHexString(sample);
    after.textContent = n.pattern && !v ? '—' : ops.toHexString(ops.bitwise(sample, op, v));
    note.textContent = t('{n} bytes from {off}', { n: (r.end - r.start).toLocaleString(), off: hexOff(r.start) });
  };
  operand.addEventListener('input', refresh);
  bits.addEventListener('input', refresh);
  const body = el('div.stack',
    field('Operation', selectEl(ops.BIT_OPS, op, v => { op = v; refresh(); })),
    opField, bitField,
    scopeControl(doc, scope, v => { scope = v; refresh(); }),
    el('div.preview-box', el('div', el('span.muted', t('Before')), before), el('div', el('span.muted', t('After')), after)),
    note);
  refresh();
  const ok = await dialog({
    title: 'Bitwise operation', body, width: 460,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    validate: () => !(needs().pattern && !operandValue()),
  });
  if (!ok) return;
  const r = rangeFor(doc, scope);
  if (r.end - r.start > 256 * 1024 * 1024) { toast(t('Bitwise operations work on up to 256 MB at a time.'), { kind: 'warn' }); return; }
  const p = progress('Applying…');
  try {
    const data = await doc.read(r.start, r.end - r.start);
    const res = ops.bitwise(data, op, operandValue());
    const label = ops.BIT_OPS.find(x => x[0] === op)[1];
    doc.change(label, () => { doc.overwrite(r.start, res); doc.setCursor(r.start, r.end - r.start > 1 ? r : null); });
    toast(t('{op} applied to {n} bytes', { op: t(label), n: res.length.toLocaleString() }), { kind: 'success', action: { label: t('Undo'), run: () => app.actions.undo() } });
  } finally { p.done(); }
  emit('cursor');
}

export async function fillDialog() {
  const doc = app.doc;
  if (!doc) return;
  let mode = doc.sel ? 'fill' : 'insert', kind = 'pattern';
  const pattern = el('input.input', { type: 'text', value: '00', spellcheck: false });
  const text = el('input.input', { type: 'text', value: '' });
  const count = el('input.input.num', { type: 'number', min: 1, value: 16 });
  const patField = field('Pattern (hex)', pattern, 'One or more bytes, repeated: 00, FF, DE AD BE EF…');
  const textField = field('Text (UTF-8)', text);
  const countField = field('Number of bytes', count);
  const note = el('p.field-hint');
  const refresh = () => {
    patField.style.display = kind === 'pattern' ? '' : 'none';
    textField.style.display = kind === 'text' ? '' : 'none';
    countField.style.display = mode === 'insert' || mode === 'append' ? '' : 'none';
    note.textContent = mode === 'fill'
      ? (doc.sel ? t('Fills the {n} selected bytes from {off}.', { n: (doc.sel.end - doc.sel.start).toLocaleString(), off: hexOff(doc.sel.start) }) : t('Select a range first to fill it.'))
      : mode === 'insert' ? t('Inserts new bytes at the cursor ({off}); the file grows.', { off: hexOff(doc.cursor) }) : t('Adds bytes at the end of the file.');
  };
  const modeCtl = segmented([['fill', 'Fill selection'], ['insert', 'Insert at cursor'], ['append', 'Append']], mode, v => { mode = v; refresh(); });
  if (!doc.sel) modeCtl.querySelector('[role=radio]').disabled = true;
  const body = el('div.stack', modeCtl,
    segmented([['pattern', 'Pattern'], ['text', 'Text'], ['random', 'Random bytes']], kind, v => { kind = v; refresh(); }),
    patField, textField, countField, note);
  refresh();
  const ok = await dialog({
    title: 'Fill & insert bytes', body, width: 500,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: true, primary: true }],
    validate: () => {
      if (mode === 'fill' && !doc.sel) return false;
      if (kind === 'pattern' && !ops.parseHex(pattern.value)) { pattern.classList.add('bad'); return false; }
      if (kind === 'text' && !text.value) { text.classList.add('bad'); return false; }
      if (mode !== 'fill' && !(+count.value >= 1 && +count.value <= 256 * 1024 * 1024)) { count.classList.add('bad'); return false; }
      return true;
    },
  });
  if (!ok) return;
  const pat = kind === 'random' ? 'random' : kind === 'text' ? new TextEncoder().encode(text.value) : ops.parseHex(pattern.value);
  if (mode === 'fill') {
    const { start, end } = doc.sel;
    const bytes = ops.fillBytes(end - start, pat);
    doc.change('Fill', () => { doc.overwrite(start, bytes); doc.setCursor(start, { start, end }); });
  } else {
    const n = Math.floor(+count.value);
    const at = mode === 'append' ? doc.size : doc.cursor;
    const bytes = ops.fillBytes(n, pat);
    doc.change(mode === 'append' ? 'Append bytes' : 'Insert bytes', () => { doc.insert(at, bytes); doc.setCursor(at, { start: at, end: at + n }); });
    app.viewer.ensureVisible(at, true);
  }
  emit('cursor');
}

// ─── Intel HEX / S-Record ─────────────────────────────────────────────────────

export async function exportRecordsDialog(format0 = 'ihex') {
  const doc = app.doc;
  if (!doc) return;
  let format = format0, scope = doc.sel ? 'selection' : 'file';
  const base = el('input.input', { type: 'text', value: '0x0000', spellcheck: false });
  const per = selectEl([['16', '16'], ['32', '32'], ['8', '8']], '16');
  const note = el('p.field-hint');
  const refresh = () => {
    const r = rangeFor(doc, scope);
    note.textContent = t('{n} bytes from {off}', { n: (r.end - r.start).toLocaleString(), off: hexOff(r.start) });
  };
  const body = el('div.stack',
    segmented([['ihex', 'Intel HEX (.hex)'], ['srec', 'Motorola S-Record (.srec)']], format, v => { format = v; }),
    el('div.row', field('Start address', base), field('Bytes per record', per)),
    scopeControl(doc, scope, v => { scope = v; refresh(); }), note);
  refresh();
  let addr = 0;
  const ok = await dialog({
    title: 'Export Intel HEX / S-Record', body, width: 460,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: true, primary: true }],
    validate: () => { addr = ops.parseOffset(base.value, { base: 'hex' }); if (addr === null || addr > 0xFFFFFFFF) { base.classList.add('bad'); return false; } return true; },
  });
  if (!ok) return;
  const r = rangeFor(doc, scope);
  if (r.end - r.start > 64 * 1024 * 1024) { toast(t('Intel HEX and S-Record exports are limited to 64 MB.'), { kind: 'warn' }); return; }
  const bytes = await doc.read(r.start, r.end - r.start);
  const text = format === 'ihex' ? ops.toIntelHex(bytes, { base: addr, perLine: +per.value }) : ops.toSRecord(bytes, { base: addr, perLine: +per.value, header: stem(doc.name).slice(0, 40) });
  const name = `${stem(doc.name)}.${format === 'ihex' ? 'hex' : 'srec'}`;
  await app.saveBytesAs(new TextEncoder().encode(text), name, 'text/plain');
}

export async function importRecordsDialog(file) {
  if (!file) {
    const files = await app.pickFiles({ accept: '.hex,.ihex,.ihx,.srec,.s19,.s28,.s37,.mot,.txt' });
    if (!files.length) return;
    file = files[0];
  }
  const text = await file.text();
  const isS = /^\s*S[0-9]/.test(text);
  try {
    const res = isS ? ops.fromSRecord(text) : ops.fromIntelHex(text);
    const doc = app.openBlob(new Blob([res.bytes]), `${stem(file.name)}.bin`);
    doc.isNew = true;
    doc.dirty = true;
    app.renderChrome();
    toast(t('Decoded {n} bytes starting at address {addr}', { n: res.bytes.length.toLocaleString(), addr: hexOff(res.base) }), { kind: 'success', timeout: 5000 });
    return doc;
  } catch (err) {
    toast(t('"{name}" is not a valid {fmt} file. {msg}', { name: file.name, fmt: isS ? 'S-Record' : 'Intel HEX', msg: t(err.message, { n: err.line }) }), { kind: 'error', timeout: 7000 });
    return null;
  }
}

/** Import Base64 or hex text into a new file. */
export async function importTextDialog() {
  const input = el('textarea.input.code-out', { rows: 10, spellcheck: false, placeholder: '4D 5A 90 00 …  /  TVqQAA…' });
  let kind = 'hex';
  const err = el('p.error-text', { hidden: true });
  const body = el('div.stack', segmented([['hex', 'Hex text'], ['base64', 'Base64']], kind, v => { kind = v; }), input, err);
  let bytes = null;
  const ok = await dialog({
    title: 'New file from hex or Base64', body, width: 560,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Create', value: true, primary: true }],
    validate: () => {
      try { bytes = kind === 'hex' ? ops.parseHex(input.value) : ops.fromBase64(input.value); } catch { bytes = null; }
      if (!bytes) { err.hidden = false; err.textContent = kind === 'hex' ? t('This is not valid hex text.') : t('This is not valid Base64.'); return false; }
      return true;
    },
  });
  if (!ok) return;
  const doc = app.openBlob(new Blob([bytes]), t('Untitled.bin'));
  doc.isNew = true; doc.dirty = true; app.renderChrome();
}

// ─── Statistics ───────────────────────────────────────────────────────────────

export async function statsDialog() {
  const doc = app.doc;
  if (!doc) return;
  const p = progress('Analysing…');
  let res;
  try { res = await runWorker('stats', { blob: doc.toBlob(), blocks: 300 }, f => p.set(f)); } catch (err) { toast(err.message, { kind: 'error' }); return; } finally { p.done(); }
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue('--accent').trim(), text3 = css.getPropertyValue('--text-3').trim();
  const W = 560, H = 120;
  const hist = el('canvas.chart', { width: W * 2, height: H * 2, style: { width: `${W}px`, height: `${H}px` } });
  const ent = el('canvas.chart', { width: W * 2, height: H * 2, style: { width: `${W}px`, height: `${H}px` } });
  const g = hist.getContext('2d'); g.scale(2, 2);
  const max = Math.max(1, ...res.hist);
  g.fillStyle = accent;
  res.hist.forEach((c, i) => { const h = (c / max) * (H - 14); g.fillRect(i * (W / 256), H - 14 - h, Math.max(1, W / 256 - 0.4), h); });
  g.fillStyle = text3; g.font = '10px system-ui';
  for (const v of [0, 64, 128, 192, 255]) g.fillText(ops.hex2(v), v * (W / 256), H - 2);
  const e = ent.getContext('2d'); e.scale(2, 2);
  e.strokeStyle = accent; e.lineWidth = 1.5; e.beginPath();
  res.blocks.forEach((v, i) => { const x = (i / Math.max(1, res.blocks.length - 1)) * W, y = H - 14 - (v / 8) * (H - 20); i ? e.lineTo(x, y) : e.moveTo(x, y); });
  e.stroke();
  e.fillStyle = text3; e.font = '10px system-ui'; e.fillText('8', 2, 10); e.fillText('0', 2, H - 16);
  ent.style.cursor = 'pointer';
  ent.addEventListener('click', ev => {
    const r = ent.getBoundingClientRect();
    const i = Math.floor(((ev.clientX - r.left) / r.width) * res.blocks.length);
    app.viewer.reveal(i * res.blockSize, Math.min(doc.size, (i + 1) * res.blockSize));
  });
  const top = res.hist.map((c, i) => [i, c]).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const body = el('div.stack',
    el('dl.info',
      el('dt', t('Size')), el('dd', `${doc.size.toLocaleString()} ${t('bytes')}`),
      el('dt', t('Entropy')), el('dd', t('{e} bits per byte', { e: res.entropy.toFixed(3) }) + ' · ' + t(res.entropy > 7.5 ? 'looks compressed or encrypted' : res.entropy > 5 ? 'mixed content' : 'low: text or structured data')),
      el('dt', t('Most common')), el('dd', top.map(([v, c]) => `${ops.hex2(v)} (${((c / Math.max(1, doc.size)) * 100).toFixed(1)}%)`).join(', ')),
      el('dt', t('Zero bytes')), el('dd', res.hist[0].toLocaleString())),
    el('div.side-sub', t('Byte histogram')), hist,
    el('div.side-sub', t('Entropy across the file (click to jump)')), ent);
  await dialog({ title: 'Statistics', body, width: 620, buttons: [{ label: 'Close', value: true, primary: true }] });
}

/** Readable text in the file, as a list to filter, jump to and save. */
export async function stringsDialog() {
  const doc = app.doc;
  if (!doc) return;
  const LIMIT = 500;
  let min = 5, res = null, shown = [], job = null, close = null;
  const info = el('p.field-hint', { 'aria-live': 'polite' }), list = el('div.str-list');
  const filter = el('input.input', { type: 'search', placeholder: t('Filter'), 'aria-label': t('Filter') });
  const draw = () => {
    const q = filter.value.toLowerCase();
    shown = res.found.filter(s => !q || s.text.toLowerCase().includes(q));
    const n = shown.length.toLocaleString();
    info.textContent = !shown.length ? t('No readable text found.') : shown.length > LIMIT ? t('{n} found, the first {m} are shown.', { n: n + (res.full && !q ? '+' : ''), m: LIMIT }) : t('{n} found', { n });
    list.replaceChildren(...shown.slice(0, LIMIT).map(s => el('button', { type: 'button', onclick: () => { close(); app.viewer.reveal(s.at, s.at + s.n); } },
      el('code', hexOff(s.at)), el('span', s.text), s.wide ? el('small', 'UTF-16') : null)));
  };
  const scan = async () => {
    job?.cancel();
    const mine = job = runWorker('strings', { blob: doc.toBlob(), min }, f => { if (job === mine) info.textContent = t('Searching… {p}%', { p: Math.round(f * 100) }); });
    try { const r = await mine; if (job === mine) { res = r; job = null; draw(); } } catch (err) { if (!err.cancelled) toast(t('Search failed: {msg}', { msg: err.message }), { kind: 'error' }); }
  };
  filter.addEventListener('input', () => res && draw());
  const size = selectEl([3, 4, 5, 6, 8, 12, 20].map(n => [n, String(n)]), min, v => { min = +v; scan(); });
  scan();
  const done = await dialog({
    title: 'Readable text', width: 640, onOpen: () => { close = () => list.closest('.dialog').querySelector('.dlg-x').click(); },
    body: el('div.stack', el('div.row', field('Filter', filter), field('Shortest text', size)), list, info),
    buttons: [{ label: 'Save as text…', value: 'save' }, { spacer: true }, { label: 'Close', value: null, primary: true }],
  });
  job?.cancel();
  if (done === 'save' && shown.length) await app.saveBytesAs(new TextEncoder().encode(shown.map(s => `${hexOff(s.at)}\t${s.text}\n`).join('')), `${stem(doc.name)}-text.txt`, 'text/plain');
}

export { icon };
