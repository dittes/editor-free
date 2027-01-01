// layout.js
// Turns a document into pages of positioned drawing elements, in points with the
// origin at the top left. The editor draws them as SVG and the PDF writer draws the
// very same elements, so the PDF looks exactly like the screen.
//
// Elements: text {x, y (baseline), text, fam, b, i, size, color, tracking, w, bind, ph, src, link}
//           rect {x, y, w, h, fill, r}   line {x1, y1, x2, y2, color, width}
//           image {x, y, w, h, src}      path {x, y, d, fill}
// Blocks (areas to click on screen): field, item, logo, add, area.

import { measure, pieces } from './fonts.js';
import { template } from './templates.js';
import { totals } from './calc.js';
import { textOf, taxNote, legalNotes, fieldType, MULTI } from './doc.js';
import { word, money, price, num, pct, dateText, unitName, countryName } from './labels.js';
import { giroCode, qrPath } from './giro.js';
import { t } from './i18n.js';

export const PAGE_SIZES = { A4: [595.28, 841.89], Letter: [612, 792] };
export const MM = 72 / 25.4;

const rgb = c => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const mix = (a, b, f) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join('')}`; };
const lum = c => { const [r, g, b] = rgb(c).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

const W = (s, st) => measure(s, st.fam, st.b, st.i, st.size, st.tracking || 0);

/** Greedy line breaking. Returns [{ text, src }]; src is the offset in the raw text. */
export function wrap(raw, width, st) {
  const out = [];
  let base = 0;
  for (const para of raw.split('\n')) {
    let line = '', start = base, pos = base;
    for (const part of para.split(/( +)/)) {
      if (!part) continue;
      if (part[0] !== ' ' && line.trim() && W(line + part, st) > width + 0.01) { out.push({ text: line.trimEnd(), src: start }); line = ''; start = pos; }
      if (part[0] === ' ' && !line) { pos += part.length; start = pos; continue; }
      if (part[0] !== ' ' && W(part, st) > width) {
        // A word longer than the line breaks between letters
        for (const ch of part) {
          if (line && W(line + ch, st) > width) { out.push({ text: line, src: start }); line = ''; start = pos; }
          line += ch; pos += ch.length;
        }
        continue;
      }
      line += part; pos += part.length;
    }
    out.push({ text: line.trimEnd(), src: start });
    base += para.length + 1;
  }
  return out;
}

/**
 * Lay out a document.
 * @param opts.edit   show hints for empty fields and room for the "add item" button
 * @param opts.style  replaces parts of the style (template thumbnails)
 * @param opts.logo   { src, w, h } of the logo
 */
export function layout(data, { edit = false, style = null, logo = null, maxPages = 200 } = {}) {
  const S = { ...data.style, ...(style || {}) };
  const tp = template(S.template), lang = data.lang, cur = data.currency;
  const [PW, PH] = PAGE_SIZES[S.pageSize] || PAGE_SIZES.A4;
  const sum = totals(data), isQuote = data.kind === 'quote', isCredit = data.kind === 'credit', isReminder = data.kind === 'reminder';
  const X = 25 * MM, R = PW - 20 * MM, CW = R - X;
  const LH = tp.tight ? 1.3 : 1.42;
  const accent = S.accent, ink = lum(accent) > 0.42 ? mix(accent, '#000000', 0.45) : accent, onAccent = lum(accent) > 0.42 ? '#111827' : '#ffffff';
  const C = { text: '#1f2328', muted: '#5c6370', faint: '#a3a9b4', rule: '#cfd4da' };
  const st = (o = {}) => ({ fam: S.font, b: false, i: false, size: S.size, color: C.text, tracking: 0, lh: LH, ...o });
  const small = { size: S.size * 0.84 };

  const pages = [];
  const page = i => { while (pages.length <= i) pages.push({ w: PW, h: PH, bg: [], els: [], blocks: [] }); return pages[i]; };
  let p = 0, y = 0;

  // ─── Drawing helpers ───────────────────────────────────────────────

  /** One line of text; returns its width. y is the top of the line. */
  const line = (text, x, top, s, { align = 'left', w = 0, bind = null, ph = false, src = 0, link = null, pg = p } = {}) => {
    const tw = W(text, s);
    let px = align === 'right' ? x + w - tw : align === 'center' ? x + (w - tw) / 2 : x;
    const base = top + s.size * (s.lh / 2 + 0.35);
    let off = src;
    for (const pc of pieces(text, s.fam, s.b, s.i)) {
      const pw = pc.w * s.size + (s.tracking || 0) * [...pc.text].length;
      page(pg).els.push({ t: 'text', x: px, y: base, text: pc.text, fam: pc.fam, b: s.b, i: s.i || ph, size: s.size, color: ph ? C.faint : s.color, tracking: s.tracking || 0, w: pw, bind, ph, src: off, link });
      px += pw; off += pc.text.length;
    }
    return tw;
  };
  const block = (bind, x, top, w, h, s, extra = {}, pg = p) => page(pg).blocks.push({ kind: 'field', bind, x, y: top, w, h, st: s, type: fieldType(bind), multi: MULTI.test(bind), ex: x, ew: w, align: 'left', ...extra });
  const rect = (x, top, w, h, fill, r = 0, pg = p) => page(pg).els.push({ t: 'rect', x, y: top, w, h, fill, r });
  const rule = (x1, x2, top, color = C.rule, width = 0.6, pg = p) => page(pg).els.push({ t: 'line', x1, y1: top, x2, y2: top, color, width });

  /** A one-line field that can be edited. Empty fields show a hint while editing. Returns the width used. */
  const field = (bind, text, x, top, w, s, { align = 'left', ph = '', pg = p, link = null } = {}) => {
    const hint = !text && edit && ph;
    if (!text && !hint) return 0;
    const shown = text || t(ph);
    const tw = line(shown, x, top, s, { align, w, bind, ph: !!hint, pg, link });
    const bw = Math.max(tw, 14), bx = align === 'right' ? x + w - bw : align === 'center' ? x + (w - bw) / 2 : x;
    block(bind, bx - 1, top, bw + 2, s.size * s.lh, s, { ex: align === 'left' ? x : bx, ew: Math.max(bw, w), align }, pg);
    return tw;
  };

  // ─── Frame: decoration, footer, page numbers ───────────────────────

  const seller = data.seller, buyer = data.buyer;
  const f = st({ size: S.size * 0.76, color: C.muted, lh: 1.38 });
  const zipCity = (a) => [a.zip, a.city].filter(Boolean).join(' ');
  const footCols = !S.footer ? [] : [
    [[seller.name, 'seller.name'], [seller.street, 'seller.street'], [seller.line2, 'seller.line2'], [zipCity(seller), 'seller.city'], [seller.country !== buyer.country ? countryName(seller.country, lang) : '', 'seller.country']],
    [[seller.phone && `${word(lang, 'phone')} ${seller.phone}`, 'seller.phone'], [seller.email, 'seller.email'], [seller.web, 'seller.web']],
    [[data.pay.bank, 'pay.bank'], [data.pay.iban && `IBAN ${ibanText(data.pay.iban)}`, 'pay.iban'], [data.pay.bic && `BIC ${data.pay.bic}`, 'pay.bic']],
    [[seller.vatId && `${word(lang, 'vatId')} ${seller.vatId}`, 'seller.vatId'], [seller.taxNo && `${word(lang, 'taxNo')} ${seller.taxNo}`, 'seller.taxNo'], [seller.regNo, 'seller.regNo'], [seller.court, 'seller.court'], [seller.ceo, 'seller.ceo']],
  ].map(c => c.filter(l => l[0])).filter(c => c.length);
  const footW = footCols.map(c => Math.max(...c.map(l => W(l[0], f))));
  // Columns are as wide as their text; the type shrinks a little when they do not fit
  const gap = 12, need = footW.reduce((a, b) => a + b, 0) + gap * Math.max(0, footCols.length - 1);
  const fk = Math.min(1, CW / Math.max(1, need));
  const fs = { ...f, size: Math.max(4.5, f.size * fk) };
  const footLines = Math.max(0, ...footCols.map(c => c.length));
  const footH = footLines * fs.size * fs.lh;
  const footTop = PH - 11 * MM - footH;
  const bottom = footTop - 5 * MM - (footLines ? 4 : 0);

  const frame = i => {
    const pg = page(i);
    const bg = (x, top, w, h) => pg.bg.push({ t: 'rect', x, y: top, w, h, fill: accent, r: 0 });
    if (tp.head === 'bar') bg(0, 0, PW, 5 * MM);
    if (tp.head === 'side') bg(0, 0, 6 * MM, PH);
    if (tp.head === 'block') bg(0, 0, PW, i ? 5 * MM : 36 * MM);
    if (S.foldMarks && S.pageSize === 'A4') for (const mm of [105, 148.5, 210]) pg.bg.push({ t: 'line', x1: 4 * MM, x2: (mm === 148.5 ? 10 : 8) * MM, y1: mm * MM, y2: mm * MM, color: C.faint, width: 0.4 });
    if (!footLines) return;
    pg.els.push({ t: 'line', x1: X, x2: R, y1: footTop - 5, y2: footTop - 5, color: tp.light ? C.rule : mix(ink, '#ffffff', 0.5), width: 0.5 });
    const free = footCols.length > 1 ? (CW - footW.reduce((a, b) => a + b, 0) * fk) / (footCols.length - 1) : 0;
    let x = X;
    footCols.forEach((c, k) => { c.forEach(([text, bind], n) => { const top = footTop + n * fs.size * fs.lh; line(text, x, top, fs, { pg: i }); pg.blocks.push({ kind: 'area', sec: bind.startsWith('pay') ? 'pay' : 'seller', bind, x: x - 1, y: top, w: W(text, fs) + 2, h: fs.size * fs.lh }); }); x += footW[k] * fk + free; });
  };
  const newPage = () => { p++; page(p); y = (tp.head === 'block' || tp.head === 'bar' ? 16 : 14) * MM; line(`${textOf(data, 'title')} ${isReminder ? data.meta.refNo : data.meta.number}`.trim(), X, y, st({ ...small, color: C.muted })); y += 10 * MM; };
  /** Go to the next page when h does not fit. */
  const need_ = h => { if (y + h > bottom && y > 30 * MM) { newPage(); return true; } return false; };

  page(0);

  // ─── Letterhead ────────────────────────────────────────────────────

  const white = tp.head === 'block';
  const top0 = (tp.head === 'bar' ? 11 : 9) * MM;
  const boxW = 62 * MM * Math.min(1.35, S.logoScale), boxH = 25 * MM * Math.min(1.2, S.logoScale);
  const side = tp.logo;
  if (logo) {
    const k = Math.min(boxW / logo.w, boxH / logo.h);
    const w = logo.w * k, h = logo.h * k, lx = side === 'right' ? R - w : side === 'center' ? X + (CW - w) / 2 : X;
    if (white) rect(lx - 7, top0 - 6, w + 14, h + 12, '#ffffff', 5);
    page(0).els.push({ t: 'image', x: lx, y: top0, w, h, src: logo.src });
    page(0).blocks.push({ kind: 'logo', x: lx, y: top0, w, h });
  } else {
    const ns = st({ size: S.size * 1.75, b: true, color: white ? onAccent : tp.light ? C.text : ink, tracking: tp.light ? 0.6 : 0 });
    const maxW = white ? CW * 0.5 : CW * 0.62;
    let size = ns.size;
    while (size > 9 && W(seller.name, { ...ns, size }) > maxW) size -= 0.5;
    const s2 = { ...ns, size };
    field('seller.name', seller.name, side === 'right' ? R - maxW : side === 'center' ? X + (CW - maxW) / 2 : X, top0 + 2, maxW, s2, { align: side, ph: 'Your company' });
    if (edit) {
      const w = 74, h = 20, bx = side === 'right' ? R - w : side === 'center' ? X + (CW - w) / 2 : X, by = top0 + 6 + size * LH;
      page(0).blocks.push({ kind: 'logo', empty: true, x: bx, y: by, w, h });
    }
  }
  const title = textOf(data, 'title');
  if (white) {
    const ts = st({ size: S.size * 2.7, b: true, color: onAccent, lh: 1.2 });
    let size = ts.size; while (size > 12 && W(title, { ...ts, size }) > CW * 0.5) size -= 0.5;
    field('text.title', title, X, 13 * MM, CW * 0.5, { ...ts, size });
  }

  // ─── Address window (DIN 5008 form B) ──────────────────────────────

  const ret = st({ size: 6.6, color: C.muted, lh: 1.3 });
  const retText = [seller.name, seller.street, zipCity(seller)].filter(Boolean).join(' · ');
  if (retText) {
    let size = ret.size; while (size > 4.5 && W(retText, { ...ret, size }) > 80 * MM) size -= 0.2;
    line(retText, X, 55.5 * MM, { ...ret, size });
    page(0).blocks.push({ kind: 'area', sec: 'seller', bind: 'seller.street', x: X, y: 55.5 * MM, w: W(retText, { ...ret, size }), h: 9 });
  }
  const as = st({ size: Math.max(9, S.size), lh: 1.32 });
  let ay = 61 * MM;
  const aw = 80 * MM, ah = as.size * as.lh;
  const addr = (bind, text, ph, s = as) => {
    if (!text && !(edit && ph)) return;
    const lines = text ? wrap(text, aw, s).slice(0, 2) : [{ text: '', src: 0 }];
    if (lines.length === 1) field(bind, text, X, ay, aw, s, { ph });
    else { lines.forEach((l, i) => line(l.text, X, ay + i * ah, s, { bind, src: l.src })); block(bind, X - 1, ay, aw, ah * lines.length, s, { ex: X, ew: aw, multi: true }); }
    ay += ah * lines.length;
  };
  addr('buyer.name', buyer.name, 'Customer', { ...as, b: true });
  addr('buyer.contact', buyer.contact, 'Contact person');
  addr('buyer.street', buyer.street, 'Street and number');
  addr('buyer.line2', buyer.line2, '');
  if (buyer.zip || buyer.city || edit) {
    const zw = field('buyer.zip', buyer.zip, X, ay, 60, as, { ph: 'Postcode' });
    field('buyer.city', buyer.city, X + (zw ? zw + W('\u00a0', as) + 1 : 0), ay, aw - zw - 6, as, { ph: 'City' });
    ay += ah;
  }
  const foreign = buyer.country && buyer.country !== seller.country;
  if (foreign || edit) {
    const cs = foreign ? as : { ...as, color: C.faint, i: true };
    const name = countryName(buyer.country, lang);
    line(name, X, ay, cs, { bind: 'buyer.country', ph: !foreign });
    block('buyer.country', X - 1, ay, W(name, cs) + 2, ah, cs);
    ay += ah;
  }

  // ─── Reference block on the right ──────────────────────────────────

  const m = data.meta, ix = 118 * MM, iw = R - ix, is = st({ size: S.size * 0.92, lh: 1.5 });
  let iy = 50 * MM;
  const info = (label, bind, value, { ph = '', bold = false } = {}) => {
    if (!value && !(edit && ph)) return;
    const s = { ...is, b: bold }, lw = W(label, is) + 6;
    line(label, ix, iy, { ...is, color: C.muted });
    const lines = value ? wrap(value, iw - lw, s) : [];
    if (lines.length < 2) { field(bind, value, ix + lw, iy, iw - lw, s, { align: 'right', ph }); iy += is.size * is.lh; return; }
    lines.forEach((l, i) => line(l.text, ix + lw, iy + i * s.size * s.lh, s, { align: 'right', w: iw - lw, bind, src: l.src }));
    block(bind, ix + lw, iy, iw - lw, s.size * s.lh * lines.length, s, { align: 'right' });
    iy += is.size * is.lh * lines.length;
  };
  if (!isReminder) info(word(lang, `number_${data.kind}`), 'meta.number', m.number, { ph: 'Number', bold: true });
  info(word(lang, 'date'), 'meta.date', dateText(m.date, lang), { ph: 'Date' });
  if (m.deliveryMode === 'period') {
    const both = [m.from, m.to].filter(Boolean).map(d => dateText(d, lang)).join(' – ');
    info(word(lang, 'period'), 'meta.from', both, { ph: 'Period' });
  } else if (m.deliveryMode === 'date') info(word(lang, 'delivery'), 'meta.delivery', dateText(m.delivery, lang), { ph: isQuote ? '' : 'Date' });
  if (isQuote) info(word(lang, 'valid'), 'meta.valid', dateText(m.valid, lang), { ph: 'Date' });
  else if (!isCredit) info(word(lang, isReminder ? 'payBy' : 'due'), 'meta.due', dateText(m.due, lang), { ph: 'Date' });
  if (m.refNo || isCredit || isReminder) info(word(lang, 'refNo'), 'meta.refNo', m.refNo, { ph: 'Invoice number' });
  info(word(lang, 'ksefNo'), 'meta.ksefNo', m.ksefNo);
  info(word(lang, 'customerNo'), 'buyer.customerNo', buyer.customerNo);
  info(word(lang, 'orderNo'), 'meta.orderNo', m.orderNo);
  info(word(lang, 'contractNo'), 'meta.contractNo', m.contractNo);
  info(word(lang, 'buyerRef'), 'meta.buyerRef', m.buyerRef);
  info(word(lang, 'buyerVat'), 'buyer.vatId', buyer.vatId);
  info(word(lang, 'contact'), 'seller.contact', seller.contact);

  // ─── Title and introduction ────────────────────────────────────────

  y = Math.max(97 * MM, ay + 6 * MM, iy + 6 * MM);

  /** A wrapped text field that may continue on the next page. */
  const para = (bind, text, s, { ph = '', x = X, w = CW, after = 0 } = {}) => {
    if (!text && !(edit && ph)) return;
    const h = s.size * s.lh, lines = text ? wrap(text, w, s) : [{ text: t(ph), src: 0, ph: true }];
    let from = y, pg = p;
    const close = () => { if (bind && y > from) block(bind, x - 1, from, w + 2, y - from, s, { ex: x, ew: w }, pg); };
    for (const l of lines) {
      if (y + h > bottom) { close(); newPage(); from = y; pg = p; }
      if (l.text) line(l.text, x, y, s, { bind, src: l.src, ph: !!l.ph });
      y += h;
    }
    close();
    y += after;
  };
  if (!white) {
    const ts = st({ size: S.size * (tp.light ? 1.9 : 1.75), b: !tp.light, color: tp.light ? C.text : ink, lh: 1.25, tracking: tp.id === 'minimal' ? 0.4 : 0 });
    para('text.title', title, ts, { after: S.size * 0.9 });
  }
  para('text.intro', data.text.intro, st(), { ph: 'Introduction', after: S.size });

  // ─── Items ─────────────────────────────────────────────────────────

  const showDisc = data.items.some(i => i.disc), showVat = data.taxMode === 'standard';
  const hs = st({ ...small, b: !tp.light, lh: 1.3, color: tp.table === 'filled' ? onAccent : tp.table === 'dark' ? '#ffffff' : tp.light ? C.muted : ink });
  const cs = st({ lh: tp.tight ? 1.28 : 1.38 }), ds = st({ ...small, color: C.muted, lh: 1.36 });
  const cells = data.items.map((it, i) => ({
    it, n: String(i + 1), qty: num(it.qty, lang), unit: unitName(it.unit, lang), price: price(it.price, cur, lang),
    disc: it.disc ? pct(it.disc, lang) : '', vat: pct(it.vat, lang), amount: money(sum.lines[i].net, cur, lang),
  }));
  const pad = 5;
  const col = (key, head, get, opts = {}) => ({ key, head, get, align: 'right', w: Math.max(W(head, hs), ...cells.map(c => W(get(c), cs)), opts.min || 0) + pad * 2, ...opts });
  const cols = [
    S.posCol ? col('pos', word(lang, 'pos'), c => c.n, { align: 'left' }) : null,
    { key: 'name', head: word(lang, 'item'), align: 'left' },
    ...(isReminder ? [col('price', word(lang, 'amount'), c => c.amount)] : [
    col('qty', word(lang, 'qty'), c => c.qty),
    col('unit', word(lang, 'unit'), c => c.unit, { align: 'left' }),
    col('price', word(lang, 'price'), c => c.price),
    showDisc ? col('disc', word(lang, 'disc'), c => c.disc) : null,
    showVat ? col('vat', word(lang, 'vat'), c => c.vat) : null,
    col('amount', word(lang, 'amount'), c => c.amount)]),
  ].filter(Boolean);
  const nameCol = cols.find(c => c.key === 'name');
  nameCol.w = Math.max(90, CW - cols.reduce((s, c) => s + (c.w || 0), 0));
  let cx = X; for (const c of cols) { c.x = cx; cx += c.w; }
  const flat = ['lines', 'plain'].includes(tp.table);   // text lines up with the page edge when rows have no fill
  const inner = c => { const l = flat && c === cols[0] ? 0 : pad, r = flat && c === cols[cols.length - 1] ? 0 : pad; return [c.x + l, c.w - l - r]; };

  const tableHead = () => {
    const h = hs.size * hs.lh + (flat ? 6 : 9);
    if (tp.table === 'filled') rect(X, y, CW, h, accent, 2);
    if (tp.table === 'dark') rect(X, y, CW, h, C.text, 0);
    if (tp.table === 'zebra') rule(X, R, y + h, ink, 1.2);
    if (flat) rule(X, R, y + h, tp.light ? C.text : ink, tp.light ? 0.5 : 0.9);
    for (const c of cols) { const [ix2, iw2] = inner(c); line(c.head, ix2, y + (h - hs.size * hs.lh) / 2, hs, { align: c.align, w: iw2 }); }
    y += h + (flat ? 2 : 0);
  };
  const vp = tp.tight ? 2.5 : tp.table === 'plain' ? 3.5 : 4.5;
  if (y + 60 > bottom) newPage();
  tableHead();
  cells.forEach((c, i) => {
    const { it } = c, [nx, nw] = inner(nameCol);
    const rows = [];
    const name = it.name ? wrap(it.name, nw, { ...cs, b: true }) : [];
    const desc = it.desc ? wrap(it.desc, nw, ds) : [];
    if (name.length) for (const l of name) rows.push({ ...l, s: { ...cs, b: true }, bind: 'name' });
    else rows.push({ text: edit ? t('Item or service') : '', src: 0, s: { ...cs, b: true }, bind: 'name', ph: true });
    if (desc.length) for (const l of desc) rows.push({ ...l, s: ds, bind: 'desc' });
    else if (edit && (it.name || i === 0)) rows.push({ text: t('Details (optional)'), src: 0, s: ds, bind: 'desc', ph: true });
    const full = rows.reduce((s, r) => s + r.s.size * r.s.lh, 0) + vp * 2;
    const room = bottom - y, body = bottom - 40 * MM;
    if (full > room && (full <= body || room < 60)) { newPage(); tableHead(); }
    let start = y;
    const spans = {};
    const paint = () => {
      const h = y - start;
      if (tp.table === 'zebra' && i % 2 === 0) page(p).els.splice(mark, 0, { t: 'rect', x: X, y: start, w: CW, h, fill: mix(accent, '#ffffff', 0.93), r: 0 });
      if (tp.table !== 'zebra' && tp.table !== 'plain') rule(X, R, y, C.rule, 0.5);
      page(p).blocks.push({ kind: 'item', item: it.id, x: X - 3, y: start, w: CW + 6, h });
      for (const [k, [a, b2, s]] of Object.entries(spans)) { block(`item.${it.id}.${k}`, nx - 1, a, nw + 2, b2 - a, s, { ex: nx, ew: nw }); delete spans[k]; }
    };
    let mark = page(p).els.length;   // where the row's drawing starts, for its background
    y += vp;
    for (const co of cols) {
      if (co === nameCol) {   // drawn here so that copied text keeps the order of the columns
        if (rows[0].text) line(rows[0].text, nx, y, rows[0].s, { bind: `item.${it.id}.${rows[0].bind}`, src: rows[0].src, ph: !!rows[0].ph });
        continue;
      }
      const [ix2, iw2] = inner(co), text = co.get(c), k = { pos: null, amount: null }[co.key] === null ? null : `item.${it.id}.${co.key}`;
      const gray = co.key === 'pos' || co.key === 'unit' || co.key === 'vat';
      const s = { ...cs, color: gray ? C.muted : C.text, b: co.key === 'amount' && !tp.light };
      if (k) { field(k, text, ix2, y, iw2, s, { align: co.align }); if (co.key === 'disc' && !text && edit) block(k, ix2, y, iw2, s.size * s.lh, s, { align: 'right' }); } else line(text, ix2, y, s, { align: co.align, w: iw2 });
    }
    rows.forEach((r, k) => {
      const h = r.s.size * r.s.lh;
      if (y + h > bottom) { y += 2; paint(); newPage(); tableHead(); start = y; y += vp; mark = page(p).els.length; }
      if (r.text && k) line(r.text, nx, y, r.s, { bind: `item.${it.id}.${r.bind}`, src: r.src, ph: !!r.ph });
      spans[r.bind] ||= [y, y, r.s];
      y += h;
      spans[r.bind][1] = y;
    });
    y += vp;
    paint();
  });
  if (edit) { page(p).blocks.push({ kind: 'add', x: X, y: y + 2, w: CW, h: 16 }); y += 20; }

  // ─── Totals ────────────────────────────────────────────────────────

  y += S.size * 0.7;
  const rowsT = [], M = c => money(c, cur, lang);
  if (sum.discount || sum.shipping) rowsT.push([word(lang, 'subtotal'), M(sum.lineSum)]);
  if (sum.discount) rowsT.push([word(lang, 'discount') + (data.discount.type === 'percent' ? ` ${pct(data.discount.value, lang)}` : ''), M(-sum.discount), 'tax']);
  if (sum.shipping) rowsT.push([word(lang, 'shipping'), M(sum.shipping), 'tax']);
  const taxed = data.taxMode === 'standard';
  if (taxed) {
    rowsT.push([word(lang, 'net'), M(sum.net)]);
    for (const g of sum.taxes) rowsT.push([word(lang, 'vatOn', { rate: num(g.rate, lang), basis: M(g.basis) }), M(g.tax), 'tax']);
  }
  rowsT.push([word(lang, isReminder ? 'openAmount' : taxed ? 'total' : 'totalNoVat'), M(sum.gross), 'total']);
  if (sum.paid) { rowsT.push([word(lang, 'paid'), M(-sum.paid), 'pay']); rowsT.push([word(lang, 'dueAmount'), M(sum.due), 'total']); }
  const ts = st({ lh: 1.55 }), bs = st({ size: S.size * 1.16, b: true, lh: 1.6 });
  const tw = Math.min(CW, Math.max(78 * MM, ...rowsT.map(r => W(r[0], r[2] === 'total' ? bs : ts) + W(r[1], r[2] === 'total' ? bs : ts) + 26)));
  const tx = R - tw, hOf = r => (r[2] === 'total' ? bs.size * bs.lh + 7 : ts.size * ts.lh);
  const tp2 = tp.totals === 'filled' ? 6 : flat ? 0 : pad;
  need_(rowsT.reduce((s, r) => s + hOf(r), 0) + 4);
  for (const r of rowsT) {
    const h = hOf(r), big = r[2] === 'total', last = r === rowsT[rowsT.length - 1];
    let s = big ? { ...bs } : { ...ts, color: C.muted };
    if (big && tp.totals === 'filled' && last) { rect(tx, y + 2, tw, h - 3, accent, 2); s.color = onAccent; }
    else if (big && tp.totals !== 'plain' && last) { rule(tx, R, y + 2, ink, 0.9); if (tp.totals === 'rule') rule(tx, R, y + h, ink, 0.9); s.color = ink; }
    else if (big) rule(tx, R, y + 2, C.rule, 0.6);
    const top = y + (h - s.size * s.lh) / 2 + (big ? 0.5 : 0);
    line(r[0], tx + tp2, top, s);
    line(r[1], tx, top, { ...s, color: big ? s.color : C.text }, { align: 'right', w: tw - tp2 });
    if (r[2] === 'tax' || r[2] === 'pay') page(p).blocks.push({ kind: 'area', sec: 'tax', x: tx, y, w: tw, h });
    y += h;
  }
  y += S.size * 1.5;

  // ─── Tax note, terms, payment ──────────────────────────────────────

  const note = taxNote(data);
  if (note) { para(null, note, st(), { after: S.size * 0.5 }); page(p).blocks.push({ kind: 'area', sec: 'tax', x: X, y: y - S.size * 2, w: CW, h: S.size * 1.5 }); }
  for (const s of legalNotes(data)) para(null, s, st(), { after: S.size * 0.5 });
  para('text.terms', textOf(data, 'terms'), st(), { ph: 'Payment terms', after: S.size * 0.8 });

  const bankRows = (data.kind === 'invoice' || isReminder) && data.pay.means === 'transfer' && sum.due > 0 && data.pay.iban ? [
    ['holder', data.pay.holder || seller.name], ['IBAN', ibanText(data.pay.iban)], data.pay.bic ? ['BIC', data.pay.bic] : null, data.pay.bank ? ['bankname', data.pay.bank] : null, payRef(data) ? ['reference', payRef(data)] : null,
  ].filter(Boolean) : [];
  if (bankRows.length) {
    const qr = data.pay.qr ? giroCode(data, sum) : null, q = qr ? 26 * MM : 0;
    const bs2 = st({ lh: 1.45 }), h = Math.max(q ? q + 9 : 0, (bankRows.length + 1) * bs2.size * bs2.lh);
    need_(h + 4);
    const x0 = qr ? X + q + 5 * MM : X;
    if (qr) {
      page(p).els.push({ t: 'path', x: X, y, d: qrPath(qr, q), fill: '#111111' });
      line(word(lang, 'scan'), X, y + q + 1.5, st({ size: Math.min(6.2, 6.2 * (q + 6) / Math.max(1, W(word(lang, 'scan'), st({ size: 6.2 })))), color: C.muted, lh: 1.3 }));
    }
    line(word(lang, 'bank'), x0, y, { ...bs2, b: true, color: tp.light ? C.text : ink });
    const lab = bankRows.map(([k]) => (k === 'IBAN' || k === 'BIC' ? k : word(lang, k))), lw = Math.max(...lab.map(l => W(l, bs2))) + 10;
    bankRows.forEach(([, v], i) => { const yy = y + (i + 1) * bs2.size * bs2.lh; line(lab[i], x0, yy, { ...bs2, color: C.muted }); line(v, x0 + lw, yy, bs2); });
    page(p).blocks.push({ kind: 'area', sec: 'pay', bind: 'pay.iban', x: X, y, w: CW * 0.8, h });
    y += h + S.size;
  }
  para('text.outro', data.text.outro, st(), { ph: 'Closing text' });

  if (isQuote && S.signature) {
    need_(24 * MM);
    y += 4 * MM;
    line(word(lang, 'accept'), X, y, st());
    y += 15 * MM;
    rule(X, X + 80 * MM, y, C.text, 0.5);
    line(word(lang, 'signature'), X, y + 2, st({ ...small, color: C.muted }));
  }

  // ─── Footers and page numbers, once the number of pages is known ───
  pages.length = Math.min(pages.length, maxPages);
  pages.forEach((pg, i) => {
    frame(i);
    if (pages.length > 1) line(word(lang, 'page', { n: i + 1, m: pages.length }), X, PH - 9.5 * MM, st({ size: S.size * 0.76, color: C.muted }), { align: 'right', w: CW, pg: i });
  });
  return { pages, sum };
}

/** What the customer writes on the transfer: the number of the invoice, also on a reminder. */
export const payRef = data => (data.kind === 'reminder' ? data.meta.refNo : data.meta.number);
export const ibanText = s => String(s || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
