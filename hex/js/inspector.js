// inspector.js
// Right panel: the Data Inspector. Shows the bytes at the cursor as numbers,
// floats, characters and a timestamp, in little or big endian. Every value is
// editable: type a new one and press Enter to write its bytes back (undoable).

import { state, emit, on, saveToolOpts } from './store.js';
import { el, segmented, formatBytes } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { hex2, parseOffset } from './ops.js';

const FIELDS = [
  ['bin', 'Binary (8-bit)', 1],
  ['i8', 'Int8', 1], ['u8', 'UInt8', 1],
  ['i16', 'Int16', 2], ['u16', 'UInt16', 2],
  ['i32', 'Int32', 4], ['u32', 'UInt32', 4],
  ['i64', 'Int64', 8], ['u64', 'UInt64', 8],
  ['f32', 'Float32', 4], ['f64', 'Float64', 8],
  ['utf8', 'UTF-8 character', 1], ['utf16', 'UTF-16 character', 2],
  ['unix', 'Unix timestamp (32-bit)', 4],
];

export class Inspector {
  constructor(root, viewer, actions) {
    this.root = root; this.viewer = viewer; this.actions = actions;
    this.doc = null;
    this.inputs = new Map();
    on('cursor', () => this.update());
    on('cursor-move', () => this.update());
    on('focusdoc', d => this.setDoc(d));
  }

  get le() { return state.opts.view.endian !== 'be'; }

  setDoc(doc) {
    this.doc?.removeEventListener('change', this.onChange);
    this.doc = doc;
    this.onChange = () => this.update();
    doc?.addEventListener('change', this.onChange);
    this.render();
  }

  section(title, ...children) { return el('section.insp-sec', title ? el('h3', t(title)) : null, ...children); }

  render() {
    const doc = this.doc;
    this.inputs.clear();
    if (!doc) { this.root.replaceChildren(); return; }

    const endian = segmented([['le', 'Little endian'], ['be', 'Big endian']], this.le ? 'le' : 'be', v => {
      state.opts.view.endian = v; saveToolOpts(); this.update(); emit('status', v === 'le' ? t('Little endian') : t('Big endian'));
    });
    const rows = FIELDS.map(([key, label]) => {
      const input = el('input.input.di-val', { type: 'text', spellcheck: false, autocomplete: 'off', 'aria-label': t(label), dataset: { key } });
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); this.commit(key, input); }
        if (e.key === 'Escape') { e.preventDefault(); input.classList.remove('bad'); this.update(true); this.viewer.refocus(); }
      });
      input.addEventListener('focus', () => input.select());
      input.addEventListener('blur', () => { input.classList.remove('bad'); this.update(); });
      this.inputs.set(key, input);
      return el('div.di-row', el('span.di-label', t(label)), input);
    });

    // Cursor and selection (editable: handy on phones without a keyboard)
    this.offIn = el('input.input.num', { type: 'text', 'aria-label': t('Offset') });
    this.selStart = el('input.input.num', { type: 'text', 'aria-label': t('Selection start') });
    this.selLen = el('input.input.num', { type: 'text', 'aria-label': t('Selection length') });
    const applySel = () => {
      const base = state.opts.view.offsetBase;
      const s = parseOffset(this.selStart.value, { base, size: doc.size });
      const n = parseOffset(this.selLen.value, { base, size: doc.size });
      if (s === null || n === null) return;
      const end = Math.min(doc.size, s + n);
      this.viewer.reveal(s, end);
    };
    this.offIn.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const o = parseOffset(this.offIn.value, { base: state.opts.view.offsetBase, size: doc.size, current: doc.cursor });
      if (o === null) { this.offIn.classList.add('bad'); return; }
      this.offIn.classList.remove('bad');
      this.viewer.reveal(o, o); this.viewer.refocus();
    });
    for (const i of [this.selStart, this.selLen]) i.addEventListener('keydown', e => { if (e.key === 'Enter') applySel(); });
    this.info = el('dl.info.small');

    // Hex keypad for touch screens
    const keypad = el('div.keypad', ...'0123456789ABCDEF'.split('').map(ch => el('button.btn.key', { type: 'button', onclick: () => { this.viewer.typeText(ch); } }, ch)),
      el('button.btn.key.wide', { type: 'button', 'data-tip': 'Delete', html: icon('backspace', 18), onclick: () => this.viewer.deleteKey(true) }),
      el('button.btn.key.wide', { type: 'button', onclick: () => this.actions.toggleMode() }, el('span.mode-lbl')));

    this.root.replaceChildren(
      el('div.insp-title', el('span', { html: icon('inspect', 18) }), t('Data inspector')),
      this.section(null, endian, el('div.di-grid', ...rows)),
      this.section('Hex keypad', keypad),
      this.section('Position',
        el('div.di-grid',
          el('div.di-row', el('span.di-label', t('Offset')), this.offIn),
          el('div.di-row', el('span.di-label', t('Selection start')), this.selStart),
          el('div.di-row', el('span.di-label', t('Selection length')), this.selLen))),
      this.section('File', this.info),
    );
    keypad.parentElement.classList.add('m-only-sec');
    this.update(true);
  }

  /** Refresh the values (keeps whatever the user is typing in a focused field). */
  update(force) {
    const doc = this.doc;
    if (!doc || !this.inputs.size) return;
    const off = doc.cursor;
    const { bytes, missing } = doc.peek(off, 8);
    if (missing) { doc.ensure(off, 8).then(() => this.update()); }
    const vals = decodeAll(bytes, this.le);
    for (const [key, , n] of FIELDS) {
      const input = this.inputs.get(key);
      if (document.activeElement === input && !force) continue;
      input.value = bytes.length >= n ? vals[key] : '';
      input.placeholder = bytes.length >= n ? '' : '—';
      input.disabled = bytes.length < n && key !== 'utf8' ? false : false;
      input.classList.remove('bad');
    }
    const base = state.opts.view.offsetBase;
    const fmt = n => (base === 'dec' ? String(n) : `0x${n.toString(16).toUpperCase()}`);
    const sel = doc.sel;
    if (document.activeElement !== this.offIn) this.offIn.value = fmt(off);
    if (document.activeElement !== this.selStart) this.selStart.value = sel ? fmt(sel.start) : '';
    if (document.activeElement !== this.selLen) this.selLen.value = sel ? fmt(sel.end - sel.start) : '';
    this.selStart.placeholder = fmt(off);
    this.selLen.placeholder = '0';
    const modified = doc.modifiedRanges.reduce((n, r) => n + r.end - r.start, 0);
    this.info.replaceChildren(
      el('dt', t('Size')), el('dd', `${formatBytes(doc.size)} (${doc.size.toLocaleString()} ${t('bytes')})`),
      el('dt', t('Type')), el('dd', t(doc.formatName || 'Unknown format')),
      el('dt', t('Changed')), el('dd', modified ? (modified === 1 ? t('1 byte') : t('{n} bytes', { n: modified.toLocaleString() })) : t('None')),
      el('dt', t('Mode')), el('dd', doc.mode === 'insert' ? t('Insert') : t('Overwrite')),
    );
    const ml = this.root.querySelector('.mode-lbl');
    if (ml) ml.textContent = doc.mode === 'insert' ? t('INS') : t('OVR');
  }

  commit(key, input) {
    const doc = this.doc;
    const n = FIELDS.find(f => f[0] === key)[2];
    let bytes;
    try { bytes = encodeValue(key, input.value.trim(), this.le); } catch { bytes = null; }
    if (!bytes) {
      input.classList.add('bad');
      emit('status', t('"{v}" is not a valid {type} value.', { v: input.value, type: t(FIELDS.find(f => f[0] === key)[1]) }));
      return;
    }
    input.classList.remove('bad');
    const off = doc.cursor;
    const write = key === 'utf8' ? bytes : bytes.subarray(0, n);
    doc.change('Edit value', () => { doc.overwrite(off, write); doc.setCursor(off); });
    this.update(true);
    emit('cursor');
    emit('status', t('Wrote {n} bytes at {off}', { n: write.length, off: `0x${off.toString(16).toUpperCase()}` }));
  }

  focusField(key) { this.inputs.get(key)?.focus(); }
}

/** All inspector values for up to 8 bytes. */
export function decodeAll(bytes, le) {
  const buf = new Uint8Array(8); buf.set(bytes.subarray(0, 8));
  const dv = new DataView(buf.buffer);
  const n = bytes.length;
  const v = {};
  v.bin = n >= 1 ? bytes[0].toString(2).padStart(8, '0') : '';
  v.i8 = String(dv.getInt8(0)); v.u8 = String(dv.getUint8(0));
  v.i16 = String(dv.getInt16(0, le)); v.u16 = String(dv.getUint16(0, le));
  v.i32 = String(dv.getInt32(0, le)); v.u32 = String(dv.getUint32(0, le));
  v.i64 = String(dv.getBigInt64(0, le)); v.u64 = String(dv.getBigUint64(0, le));
  v.f32 = fmtFloat(dv.getFloat32(0, le), 9); v.f64 = fmtFloat(dv.getFloat64(0, le), 17);
  v.utf8 = utf8Char(bytes);
  const u = dv.getUint16(0, le);
  v.utf16 = u >= 0x20 && !(u >= 0xD800 && u < 0xE000) && u !== 0x7F ? `${String.fromCharCode(u)}  (U+${hex2(u >> 8)}${hex2(u & 255)})` : `U+${hex2(u >> 8)}${hex2(u & 255)}`;
  const ts = dv.getUint32(0, le);
  v.unix = new Date(ts * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
  return v;
}

function fmtFloat(x, digits) {
  if (Number.isNaN(x)) return 'NaN';
  if (!Number.isFinite(x)) return x > 0 ? 'Infinity' : '-Infinity';
  return String(Number(x.toPrecision(digits)));
}

function utf8Char(b) {
  const lead = b[0];
  if (lead === undefined) return '';
  const len = lead < 0x80 ? 1 : lead >= 0xC2 && lead < 0xE0 ? 2 : lead >= 0xE0 && lead < 0xF0 ? 3 : lead >= 0xF0 && lead < 0xF5 ? 4 : 0;
  if (!len || b.length < len) return t('(invalid)');
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, len));
    const cp = s.codePointAt(0);
    const name = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    return cp < 0x20 || cp === 0x7F ? name : `${s}  (${name})`;
  } catch { return t('(invalid)'); }
}

const RANGES = { i8: [-128n, 127n], u8: [0n, 255n], i16: [-32768n, 32767n], u16: [0n, 65535n], i32: [-(2n ** 31n), 2n ** 31n - 1n], u32: [0n, 2n ** 32n - 1n], i64: [-(2n ** 63n), 2n ** 63n - 1n], u64: [0n, 2n ** 64n - 1n] };

/** Bytes for a typed value; null when the text is not valid for that type. */
export function encodeValue(key, text, le) {
  const buf = new Uint8Array(8), dv = new DataView(buf.buffer);
  if (key === 'bin') {
    if (!/^[01]{1,8}$/.test(text.replace(/\s/g, ''))) return null;
    return new Uint8Array([parseInt(text.replace(/\s/g, ''), 2)]);
  }
  if (RANGES[key]) {
    let v;
    const s = text.replace(/[\s_]/g, '');
    if (/^-?0x[0-9a-f]+$/i.test(s)) v = s[0] === '-' ? -BigInt(s.slice(1)) : BigInt(s);
    else if (/^-?\d+$/.test(s)) v = BigInt(s);
    else return null;
    const [lo, hi] = RANGES[key];
    if (v < lo || v > hi) return null;
    const bits = { i8: 8, u8: 8, i16: 16, u16: 16, i32: 32, u32: 32, i64: 64, u64: 64 }[key];
    dv.setBigUint64(0, BigInt.asUintN(64, v), le);
    // setBigUint64 wrote the 64-bit value; take the right end for narrower types
    const n = bits / 8;
    return le ? buf.slice(0, n) : buf.slice(8 - n);
  }
  if (key === 'f32' || key === 'f64') {
    const s = text.trim();
    const x = /^[-+]?inf(inity)?$/i.test(s) ? (s[0] === '-' ? -Infinity : Infinity) : /^nan$/i.test(s) ? NaN : Number(s);
    if (s === '' || (Number.isNaN(x) && !/^nan$/i.test(s))) return null;
    if (key === 'f32') { dv.setFloat32(0, x, le); return buf.slice(0, 4); }
    dv.setFloat64(0, x, le); return buf.slice(0, 8);
  }
  if (key === 'utf8') {
    const m = text.match(/^U\+([0-9a-f]{1,6})$/i);
    const ch = m ? String.fromCodePoint(parseInt(m[1], 16)) : [...text.replace(/\s+\(U\+[0-9A-F]+\)$/i, '')][0];
    if (!ch) return null;
    return new TextEncoder().encode(ch);
  }
  if (key === 'utf16') {
    const m = text.match(/^U\+([0-9a-f]{1,4})$/i);
    const s = text.replace(/\s+\(U\+[0-9A-F]+\)$/i, '');
    const u = m ? parseInt(m[1], 16) : s.length ? s.charCodeAt(0) : NaN;
    if (Number.isNaN(u)) return null;
    dv.setUint16(0, u, le); return buf.slice(0, 2);
  }
  if (key === 'unix') {
    let secs;
    if (/^\d+$/.test(text)) secs = Number(text);
    else {
      const d = Date.parse(text.replace(' UTC', 'Z').replace(' ', 'T'));
      if (Number.isNaN(d)) return null;
      secs = Math.floor(d / 1000);
    }
    if (secs < 0 || secs > 0xFFFFFFFF) return null;
    dv.setUint32(0, secs, le); return buf.slice(0, 4);
  }
  return null;
}
