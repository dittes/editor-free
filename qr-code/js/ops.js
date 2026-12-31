// ops.js
// Pure operations: payload formatting and parsing, QR matrix encoding, the vector
// scene (modules, finder eyes, gradient, logo, frame) and the exports built from it
// (SVG, PNG/WebP, vector PDF, batch ZIP). Nothing here touches the DOM except the
// rasteriser, which needs a canvas.

import * as lib from './lib.js';
import { formatPayment, validatePayment, parsePayment } from './payment.js';

// ─── Payloads ────────────────────────────────────────────────────────────────

const escWifi = s => String(s ?? '').replace(/([\\;,:"])/g, '\\$1');
const escV = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const unescV = s => String(s ?? '').replace(/\\n/gi, '\n').replace(/\\([,;\\:])/g, '$1');
const clean = s => String(s ?? '').trim();

/** "2026-12-24T18:30" → "20261224T183000"; "2026-12-24" → "20261224". */
function icsDate(v, allDay) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(v || '');
  if (!m) return '';
  return allDay ? `${m[1]}${m[2]}${m[3]}` : `${m[1]}${m[2]}${m[3]}T${m[4] || '00'}${m[5] || '00'}00`;
}
function fromIcs(v) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(v || '');
  if (!m) return '';
  return m[4] ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}` : `${m[1]}-${m[2]}-${m[3]}`;
}

/** Adds https:// to a web address without a scheme. */
export function normalizeUrl(u) {
  const s = clean(u);
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  return `https://${s}`;
}

/** wa.me wants the number with country code, digits only: no plus, no 00. */
const waNumber = s => clean(s).replace(/\(0\)/, '').replace(/\D/g, '').replace(/^00/, '');

/** The text a QR code encodes for a payload type and its fields. Empty string when there is nothing to encode. */
export function formatPayload(type, f = {}) {
  switch (type) {
    case 'url': return normalizeUrl(f.url);
    case 'wifi': {
      if (!clean(f.ssid)) return '';
      const enc = f.encryption === 'nopass' ? 'nopass' : (f.encryption || 'WPA');
      let s = `WIFI:T:${enc};S:${escWifi(f.ssid)};`;
      if (enc !== 'nopass') s += `P:${escWifi(f.password)};`;
      if (f.hidden) s += 'H:true;';
      return `${s};`;
    }
    case 'vcard': {
      const first = clean(f.firstName), last = clean(f.lastName);
      if (!first && !last && !clean(f.org) && !clean(f.phone) && !clean(f.email)) return '';
      const L = ['BEGIN:VCARD', 'VERSION:3.0', `N:${escV(last)};${escV(first)};;;`, `FN:${escV([first, last].filter(Boolean).join(' ') || clean(f.org))}`];
      if (clean(f.org)) L.push(`ORG:${escV(clean(f.org))}`);
      if (clean(f.title)) L.push(`TITLE:${escV(clean(f.title))}`);
      if (clean(f.phone)) L.push(`TEL;TYPE=CELL:${clean(f.phone)}`);
      if (clean(f.email)) L.push(`EMAIL:${clean(f.email)}`);
      if (clean(f.url)) L.push(`URL:${normalizeUrl(f.url)}`);
      if (clean(f.address)) L.push(`ADR;TYPE=WORK:;;${escV(clean(f.address).replace(/\s*\n\s*/g, ', '))};;;;`);
      L.push('END:VCARD');
      return L.join('\r\n');
    }
    case 'email': {
      const to = clean(f.to);
      if (!to && !clean(f.subject) && !clean(f.body)) return '';
      const q = [];
      if (clean(f.subject)) q.push(`subject=${encodeURIComponent(clean(f.subject))}`);
      if (String(f.body || '').trim()) q.push(`body=${encodeURIComponent(String(f.body).trim())}`);
      return `mailto:${to}${q.length ? `?${q.join('&')}` : ''}`;
    }
    case 'sms': {
      const p = clean(f.phone).replace(/[^\d+*#]/g, '');
      if (!p && !clean(f.message)) return '';
      return `SMSTO:${p}:${String(f.message || '').trim()}`;
    }
    case 'whatsapp': {
      const p = waNumber(f.phone);
      if (!p && !clean(f.message)) return '';
      return `https://wa.me/${p}${clean(f.message) ? `?text=${encodeURIComponent(String(f.message).trim())}` : ''}`;
    }
    case 'pay': return formatPayment(f);
    case 'phone': {
      const p = clean(f.phone).replace(/[^\d+*#]/g, '');
      return p ? `tel:${p}` : '';
    }
    case 'geo': {
      const lat = parseFloat(String(f.lat).replace(',', '.')), lng = parseFloat(String(f.lng).replace(',', '.'));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
      const r = n => String(Math.round(n * 1e6) / 1e6);
      return `geo:${r(lat)},${r(lng)}${clean(f.label) ? `?q=${encodeURIComponent(clean(f.label))}` : ''}`;
    }
    case 'event': {
      if (!clean(f.title) && !f.start) return '';
      const L = ['BEGIN:VEVENT', `SUMMARY:${escV(clean(f.title))}`];
      const s = icsDate(f.start, f.allDay), e = icsDate(f.end, f.allDay);
      if (s) L.push(f.allDay ? `DTSTART;VALUE=DATE:${s}` : `DTSTART:${s}`);
      if (e) L.push(f.allDay ? `DTEND;VALUE=DATE:${e}` : `DTEND:${e}`);
      if (clean(f.location)) L.push(`LOCATION:${escV(clean(f.location))}`);
      if (clean(f.description)) L.push(`DESCRIPTION:${escV(String(f.description).trim())}`);
      L.push('END:VEVENT');
      return L.join('\r\n');
    }
    default: return String(f.text ?? '');
  }
}

/** Problems with the fields that would make a code that does not work. Returns [{field, msg}]. */
export function validate(type, f = {}) {
  const out = [];
  if (type === 'url' && clean(f.url)) {
    try { const u = new URL(normalizeUrl(f.url)); if (/^https?:$/.test(u.protocol) && !u.hostname.includes('.') && u.hostname !== 'localhost') out.push({ field: 'url', msg: 'This does not look like a web address.' }); }
    catch { out.push({ field: 'url', msg: 'This does not look like a web address.' }); }
  }
  if (type === 'wifi' && f.encryption !== 'nopass' && clean(f.ssid) && !f.password) out.push({ field: 'password', msg: 'Enter the password, or choose "No password".' });
  if (type === 'wifi' && f.encryption === 'WPA' && f.password && f.password.length < 8) out.push({ field: 'password', msg: 'WPA passwords have at least 8 characters.' });
  if ((type === 'email' || type === 'vcard') && clean(type === 'email' ? f.to : f.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(type === 'email' ? f.to : f.email))) out.push({ field: type === 'email' ? 'to' : 'email', msg: 'This does not look like an e-mail address.' });
  if (type === 'geo') {
    const lat = parseFloat(String(f.lat).replace(',', '.')), lng = parseFloat(String(f.lng).replace(',', '.'));
    if (String(f.lat).trim() && !(Math.abs(lat) <= 90)) out.push({ field: 'lat', msg: 'Latitude is between -90 and 90.' });
    if (String(f.lng).trim() && !(Math.abs(lng) <= 180)) out.push({ field: 'lng', msg: 'Longitude is between -180 and 180.' });
  }
  if (type === 'whatsapp' && clean(f.phone) && (/^0[^0]/.test(clean(f.phone).replace(/\D/g, '')) || waNumber(f.phone).length < 7)) out.push({ field: 'phone', msg: 'Start with the country code, for example +49 or +1.' });
  if (type === 'pay') out.push(...validatePayment(f));
  if (type === 'event' && f.start && f.end && f.end < f.start) out.push({ field: 'end', msg: 'The end is before the start.' });
  return out;
}

function splitEsc(s, sep) {
  const out = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) { cur += s[i + 1]; i++; continue; }
    if (s[i] === sep) { out.push(cur); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** Recognises the payload type of decoded QR text and fills the fields, so a scanned code can be edited. */
export function parsePayload(text) {
  const s = String(text ?? '');
  const pay = parsePayment(s);
  if (pay) return { type: 'pay', fields: pay };
  const wa = s.trim().match(/^https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=)(\d*)\/?(?:[?&](.*))?$/i);
  if (wa) return { type: 'whatsapp', fields: { phone: wa[1] ? `+${wa[1]}` : '', message: new URLSearchParams(wa[2] || '').get('text') || '' } };
  if (/^WIFI:/i.test(s)) {
    const f = { ssid: '', password: '', encryption: 'WPA', hidden: false };
    for (const part of splitEsc(s.slice(5), ';')) {
      const i = part.indexOf(':');
      if (i < 1) continue;
      const k = part.slice(0, i).toUpperCase(), v = part.slice(i + 1);
      if (k === 'S') f.ssid = v;
      if (k === 'P') f.password = v;
      if (k === 'T') f.encryption = /^wep$/i.test(v) ? 'WEP' : (!v || /^nopass$/i.test(v)) ? 'nopass' : 'WPA';
      if (k === 'H') f.hidden = /^true$/i.test(v);
    }
    if (!/;T:/i.test(`;${s.slice(5)}`)) f.encryption = f.password ? 'WPA' : 'nopass';
    return { type: 'wifi', fields: f };
  }
  if (/^BEGIN:VCARD/i.test(s)) {
    const f = { firstName: '', lastName: '', org: '', title: '', phone: '', email: '', url: '', address: '' };
    for (const line of s.replace(/\r\n[ \t]/g, '').split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      const key = line.slice(0, i).split(';')[0].toUpperCase(), v = line.slice(i + 1);
      if (key === 'N') { const p = splitEsc(v, ';'); f.lastName = p[0] || ''; f.firstName = p[1] || ''; }
      if (key === 'FN' && !f.firstName && !f.lastName) { const p = unescV(v).split(' '); f.firstName = p.shift() || ''; f.lastName = p.join(' '); }
      if (key === 'ORG') f.org = unescV(v).replace(/;+$/, '');
      if (key === 'TITLE') f.title = unescV(v);
      if (key === 'TEL' && !f.phone) f.phone = v;
      if (key === 'EMAIL' && !f.email) f.email = v;
      if (key === 'URL' && !f.url) f.url = v;
      if (key === 'ADR' && !f.address) f.address = splitEsc(v, ';').map(x => x.trim()).filter(Boolean).join(', ');
    }
    return { type: 'vcard', fields: f };
  }
  if (/^BEGIN:(VEVENT|VCALENDAR)/i.test(s)) {
    const f = { title: '', start: '', end: '', allDay: false, location: '', description: '' };
    for (const line of s.replace(/\r\n[ \t]/g, '').split(/\r?\n/)) {
      const i = line.indexOf(':');
      if (i < 1) continue;
      const head = line.slice(0, i).toUpperCase(), key = head.split(';')[0], v = line.slice(i + 1);
      if (key === 'SUMMARY') f.title = unescV(v);
      if (key === 'DTSTART') { f.start = fromIcs(v); f.allDay = /VALUE=DATE(?!-)/.test(head) || /^\d{8}$/.test(v); }
      if (key === 'DTEND') f.end = fromIcs(v);
      if (key === 'LOCATION') f.location = unescV(v);
      if (key === 'DESCRIPTION') f.description = unescV(v);
    }
    return { type: 'event', fields: f };
  }
  if (/^mailto:/i.test(s)) {
    const [addr, query = ''] = s.slice(7).split('?');
    const p = new URLSearchParams(query);
    return { type: 'email', fields: { to: decodeURIComponent(addr), subject: p.get('subject') || '', body: p.get('body') || '' } };
  }
  if (/^MATMSG:/i.test(s)) {
    const f = { to: '', subject: '', body: '' };
    for (const part of splitEsc(s.slice(7), ';')) { const i = part.indexOf(':'); const k = part.slice(0, i).toUpperCase(), v = part.slice(i + 1); if (k === 'TO') f.to = v; if (k === 'SUB') f.subject = v; if (k === 'BODY') f.body = v; }
    return { type: 'email', fields: f };
  }
  if (/^sms:[^?]*\?/i.test(s) && !/^smsto:/i.test(s)) {  // RFC 5724: sms:+123?body=… (before the legacy SMS:number:text form)
    const [num, query = ''] = s.slice(4).split('?');
    return { type: 'sms', fields: { phone: decodeURIComponent(num), message: new URLSearchParams(query).get('body') || '' } };
  }
  if (/^(SMSTO|SMS):/i.test(s)) {
    const rest = s.replace(/^(SMSTO|SMS):/i, '');
    const i = rest.indexOf(':');
    return { type: 'sms', fields: { phone: i < 0 ? rest : rest.slice(0, i), message: i < 0 ? '' : rest.slice(i + 1) } };
  }
  if (/^sms:/i.test(s)) {
    const [num, query = ''] = s.slice(4).split('?');
    return { type: 'sms', fields: { phone: num, message: new URLSearchParams(query).get('body') || '' } };
  }
  if (/^tel:/i.test(s)) return { type: 'phone', fields: { phone: s.slice(4) } };
  if (/^geo:/i.test(s)) {
    const [coords, query = ''] = s.slice(4).split('?');
    const [lat = '', lng = ''] = coords.split(',');
    return { type: 'geo', fields: { lat, lng: lng.split(';')[0], label: new URLSearchParams(query).get('q') || '' } };
  }
  if (/^https?:\/\/\S+$/i.test(s.trim())) return { type: 'url', fields: { url: s.trim() } };
  return { type: 'text', fields: { text: s } };
}

// ─── Encoding ────────────────────────────────────────────────────────────────

let Q = null;
/** Loads the encoder. Call once before using encode(). */
export async function ready() { Q ||= await lib.qrcodegen(); return Q; }

const ECC_NAME = { L: 'LOW', M: 'MEDIUM', Q: 'QUARTILE', H: 'HIGH' };
/** Share of the code that error correction can restore, per level. */
export const ECC_RECOVERY = { L: 0.07, M: 0.15, Q: 0.25, H: 0.30 };

/** Encode text into a QR matrix: { size, version, ecc, dark(x, y) }. Throws 'too-long' when it does not fit. */
export function encode(text, ecc = 'M') {
  if (!Q) throw new Error('Encoder not loaded');
  let qr;
  try { qr = Q.QrCode.encodeText(text, Q.QrCode.Ecc[ECC_NAME[ecc] || 'MEDIUM']); }
  catch (err) { const e = new Error('too-long'); e.cause = err; throw e; }
  const n = qr.size;
  const bits = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) bits[y * n + x] = qr.getModule(x, y) ? 1 : 0;
  return { size: n, version: qr.version, ecc, dark: (x, y) => x >= 0 && y >= 0 && x < n && y < n && bits[y * n + x] === 1 };
}

// ─── Geometry helpers ───────────────────────────────────────────────────────

const f2 = n => String(Math.round(n * 100) / 100);
function rrPath(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (!r) return `M${f2(x)} ${f2(y)}h${f2(w)}v${f2(h)}h${f2(-w)}z`;
  return `M${f2(x + r)} ${f2(y)}h${f2(w - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(r)}v${f2(h - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(r)}h${f2(-(w - 2 * r))}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(-r)}v${f2(-(h - 2 * r))}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(-r)}z`;
}
const circlePath = (cx, cy, r) => `M${f2(cx - r)} ${f2(cy)}a${f2(r)} ${f2(r)} 0 1 0 ${f2(2 * r)} 0a${f2(r)} ${f2(r)} 0 1 0 ${f2(-2 * r)} 0z`;
function shapePath(shape, x, y, s, roundK) {
  if (shape === 'circle') return circlePath(x + s / 2, y + s / 2, s / 2);
  return rrPath(x, y, s, s, shape === 'rounded' ? s * roundK : 0);
}

/** One module with only the given corners rounded (r = 0.5). */
function modulePath(x, y, tl, tr, br, bl) {
  const r = 0.5;
  let d = `M${x + (tl ? r : 0)} ${y}`;
  d += `H${x + 1 - (tr ? r : 0)}`;
  if (tr) d += `a${r} ${r} 0 0 1 ${r} ${r}`;
  d += `V${y + 1 - (br ? r : 0)}`;
  if (br) d += `a${r} ${r} 0 0 1 ${-r} ${r}`;
  d += `H${x + (bl ? r : 0)}`;
  if (bl) d += `a${r} ${r} 0 0 1 ${-r} ${-r}`;
  d += `V${y + (tl ? r : 0)}`;
  if (tl) d += `a${r} ${r} 0 0 1 ${r} ${-r}`;
  return `${d}z`;
}

/** Centres of the alignment patterns for a version (same rule as the encoder). */
export function alignmentCentres(version, n) {
  if (version === 1) return [];
  const num = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (num * 2 - 2)) * 2;
  const pos = [6];
  for (let p = n - 7; pos.length < num; p -= step) pos.splice(1, 0, p);
  const out = [];
  for (const y of pos) for (const x of pos) if (!((x === 6 && y === 6) || (x === 6 && y === n - 7) || (x === n - 7 && y === 6))) out.push([x, y]);
  return out;
}

const inFinder = (x, y, n) => (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);

/** WCAG relative luminance and contrast ratio of two #rrggbb colours. */
export function luminance(hex) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex || '#000000');
  const c = [1, 2, 3].map(i => parseInt(m[i], 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ─── Scene ──────────────────────────────────────────────────────────────────
// One description of the drawing in "module" units, turned into SVG or PDF.

export const FONT_STACK = "Inter, 'Segoe UI', system-ui, -apple-system, Roboto, Helvetica, Arial, sans-serif";

/**
 * spec = { text, ecc, style, logo, frame } (a QrDoc works too, with text passed separately).
 * Returns { W, H, N, n, version, scale, items, gradient, covered, coveredShare } or throws 'too-long' / 'empty'.
 */
export function buildScene(spec) {
  const { text, style, logo, frame } = spec;
  if (!text) throw new Error('empty');
  const hasLogo = !!logo?.dataUrl;
  const qr = encode(text, spec.ecc);
  const n = qr.size, q = Math.max(0, Math.min(8, Math.round(style.quietZone ?? 4))), N = n + 2 * q;
  const fStyle = frame?.style || 'none';
  const pad = fStyle === 'none' ? 0 : Math.max(1, N * 0.05);
  const band = N * 0.2;
  let W = N, H = N, ox = 0, oy = 0;
  if (fStyle === 'bottom-banner') { W = N + 2 * pad; H = N + pad + band; ox = pad; oy = pad; }
  if (fStyle === 'top-banner') { W = N + 2 * pad; H = N + pad + band; ox = pad; oy = band; }
  if (fStyle === 'card') { W = N + 2 * pad; H = N + pad + band; ox = pad; oy = pad; }
  if (fStyle === 'badge') { W = N; H = N + band * 1.15; }
  const items = [];
  const bg = style.transparentBg ? null : style.bgColor;

  // Frame and background
  const R = N * 0.07;
  if (fStyle === 'bottom-banner' || fStyle === 'top-banner') {
    const hole = rrPath(ox, oy, N, N, R * 0.45);
    items.push({ kind: 'path', d: rrPath(0, 0, W, H, R) + hole, fill: frame.frameColor, rule: 'evenodd' });
    if (bg) items.push({ kind: 'path', d: hole, fill: bg });
    const by = fStyle === 'bottom-banner' ? oy + N : 0, bh = fStyle === 'bottom-banner' ? H - oy - N : oy;
    items.push(label(frame.labelText, W / 2, by + bh / 2, W - 2 * pad, bh * 0.52, frame.labelColor));
  } else if (fStyle === 'card') {
    const sw = Math.max(0.6, N * 0.025);
    if (bg) items.push({ kind: 'path', d: rrPath(0, 0, W, H, R), fill: bg });
    items.push({ kind: 'path', d: rrPath(0, 0, W, H, R) + rrPath(sw, sw, W - 2 * sw, H - 2 * sw, Math.max(0, R - sw)), fill: frame.frameColor, rule: 'evenodd' });
    items.push(label(frame.labelText, W / 2, oy + N + (H - oy - N) / 2 - sw / 2, W - 2 * pad, band * 0.46, frame.frameColor));
  } else if (fStyle === 'badge') {
    if (bg) items.push({ kind: 'path', d: rrPath(0, 0, N, N, N * 0.04), fill: bg });
    const bw = N * 0.78, bh = band * 0.82, bx = (N - bw) / 2, by = N + band * 0.22;
    const tip = `M${f2(N / 2 - bh * 0.32)} ${f2(by + 0.02)}L${f2(N / 2)} ${f2(by - bh * 0.3)}L${f2(N / 2 + bh * 0.32)} ${f2(by + 0.02)}z`;
    items.push({ kind: 'path', d: rrPath(bx, by, bw, bh, bh / 2) + tip, fill: frame.frameColor });
    items.push(label(frame.labelText, N / 2, by + bh / 2, bw - bh * 0.6, bh * 0.5, frame.labelColor));
  } else if (bg) {
    items.push({ kind: 'path', d: rrPath(0, 0, N, N, 0), fill: bg });
  }

  // Logo area (in modules, relative to the code without quiet zone)
  const cx = ox + q + n / 2, cy = oy + q + n / 2;
  let box = null;
  if (hasLogo) {
    const s = Math.max(0.1, Math.min(0.28, logo.sizeRatio ?? 0.22)) * n;
    box = { x: cx - s / 2, y: cy - s / 2, s, p: Math.max(0, Math.min(3, logo.padding ?? 1)) };
  }
  const covered = (x, y) => {
    if (!box || !logo.excavate) return false;
    const mx = ox + q + x + 0.5, my = oy + q + y + 0.5;
    if (logo.shape === 'circle') return Math.hypot(mx - cx, my - cy) <= box.s / 2 + box.p;
    return mx > box.x - box.p && mx < box.x + box.s + box.p && my > box.y - box.p && my < box.y + box.s + box.p;
  };

  // Data modules
  const shape = style.moduleShape || 'square';
  // With dots, alignment patterns are drawn as solid rounded marks: scanners look for their ring.
  const align = shape === 'dots' ? alignmentCentres(qr.version, n) : [];
  const inAlign = (x, y) => align.some(([ax, ay]) => Math.abs(x - ax) <= 2 && Math.abs(y - ay) <= 2);
  const dark = (x, y) => qr.dark(x, y) && !inFinder(x, y, n) && !covered(x, y) && !inAlign(x, y);
  let d = '';
  let removed = 0, total = 0;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (inFinder(x, y, n)) continue;
      total++;
      if (qr.dark(x, y) && covered(x, y)) removed++;
      if (covered(x, y)) continue;
    }
  }
  const X = x => ox + q + x, Y = y => oy + q + y;
  if (shape === 'square') {
    for (let y = 0; y < n; y++) {
      let x = 0;
      while (x < n) {
        if (!dark(x, y)) { x++; continue; }
        let e = x;
        while (e < n && dark(e, y)) e++;
        d += `M${X(x)} ${Y(y)}h${e - x}v1h${x - e}z`;
        x = e;
      }
    }
  } else {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (!dark(x, y)) continue;
      if (shape === 'dots') { d += circlePath(X(x) + 0.5, Y(y) + 0.5, 0.45); continue; }
      const up = dark(x, y - 1), dn = dark(x, y + 1), lf = dark(x - 1, y), rt = dark(x + 1, y);
      if (shape === 'classy') d += modulePath(X(x), Y(y), !up && !lf, false, !dn && !rt, false);
      else d += modulePath(X(x), Y(y), !up && !lf, !up && !rt, !dn && !rt, !dn && !lf);
    }
  }
  items.push({ kind: 'path', d, fill: 'FG' });

  if (align.length) {
    let a = '';
    for (const [ax, ay] of align) {
      if (covered(ax, ay)) continue;
      a += rrPath(X(ax - 2), Y(ay - 2), 5, 5, 1.6) + rrPath(X(ax - 1), Y(ay - 1), 3, 3, 0.9) + circlePath(X(ax) + 0.5, Y(ay) + 0.5, 0.5);
    }
    items.push({ kind: 'path', d: a, fill: 'FG', rule: 'evenodd' });
  }

  // Finder eyes
  let eyes = '';
  for (const [fx, fy] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
    const x0 = X(fx), y0 = Y(fy);
    eyes += shapePath(style.finderOuter, x0, y0, 7, 0.3) + shapePath(style.finderOuter, x0 + 1, y0 + 1, 5, 0.24) + shapePath(style.finderInner, x0 + 2, y0 + 2, 3, 0.3);
  }
  items.push({ kind: 'path', d: eyes, fill: 'FG', rule: 'evenodd' });

  if (box) items.push({ kind: 'logo', x: box.x, y: box.y, w: box.s, h: box.s, shape: logo.shape, href: logo.dataUrl });

  // Gradient across the code area
  let gradient = null;
  if (style.fgGradient?.enabled) {
    const a = ((style.fgGradient.angle ?? 45) * Math.PI) / 180;
    const gx = ox + q + n / 2, gy = oy + q + n / 2, r = n / 2;
    gradient = { x1: gx - Math.cos(a) * r, y1: gy - Math.sin(a) * r, x2: gx + Math.cos(a) * r, y2: gy + Math.sin(a) * r, c1: style.fgColor, c2: style.fgGradient.color2 };
  }
  const sizePx = Math.max(64, Math.min(4096, Math.round(style.sizePx || 1024)));
  return { W, H, N, n, q, version: qr.version, scale: sizePx / N, items, gradient, fg: style.fgColor, coveredShare: total ? removed / total : 0, ox, oy };
}

function label(text, x, y, maxW, size, fill) {
  const s = String(text || '').trim();
  // average glyph width of a bold sans ≈ 0.62 em; shrink long labels to fit
  const fit = s ? Math.min(size, maxW / Math.max(1, s.length * 0.62)) : size;
  return { kind: 'text', text: s, x, y, size: fit, fill };
}

// ─── SVG ────────────────────────────────────────────────────────────────────

const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Scene → SVG text. opts: { width (px of the whole drawing), id prefix, meta (JSON to embed) } */
export function sceneToSVG(sc, { width, id = 'q', meta = null, title = null } = {}) {
  const k = width ? width / sc.W : sc.scale;
  const w = Math.round(sc.W * k), h = Math.round(sc.H * k);
  const defs = [];
  let fg = sc.fg;
  if (sc.gradient) {
    const g = sc.gradient;
    defs.push(`<linearGradient id="${id}g" gradientUnits="userSpaceOnUse" x1="${f2(g.x1)}" y1="${f2(g.y1)}" x2="${f2(g.x2)}" y2="${f2(g.y2)}"><stop offset="0" stop-color="${g.c1}"/><stop offset="1" stop-color="${g.c2}"/></linearGradient>`);
    fg = `url(#${id}g)`;
  }
  const body = [];
  for (const it of sc.items) {
    if (it.kind === 'path') {
      if (!it.d) continue;
      body.push(`<path d="${it.d}" fill="${it.fill === 'FG' ? fg : it.fill}"${it.rule ? ` fill-rule="${it.rule}"` : ''}/>`);
    } else if (it.kind === 'text') {
      if (!it.text) continue;
      body.push(`<text x="${f2(it.x)}" y="${f2(it.y)}" fill="${it.fill}" font-family="${escXml(FONT_STACK)}" font-weight="700" font-size="${f2(it.size)}" text-anchor="middle" dominant-baseline="central">${escXml(it.text)}</text>`);
    } else if (it.kind === 'logo') {
      const clip = it.shape === 'circle' ? circlePath(it.x + it.w / 2, it.y + it.h / 2, it.w / 2) : rrPath(it.x, it.y, it.w, it.h, it.shape === 'rounded' ? it.w * 0.18 : 0);
      defs.push(`<clipPath id="${id}c"><path d="${clip}"/></clipPath>`);
      body.push(`<image href="${escXml(it.href)}" x="${f2(it.x)}" y="${f2(it.y)}" width="${f2(it.w)}" height="${f2(it.h)}" preserveAspectRatio="xMidYMid ${it.shape === 'square' ? 'meet' : 'slice'}" clip-path="url(#${id}c)"/>`);
    }
  }
  const metaXml = meta ? `<metadata id="qrstudio">${escXml(JSON.stringify(meta))}</metadata>` : '';
  const titleXml = title ? `<title>${escXml(title)}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f2(sc.W)} ${f2(sc.H)}" width="${w}" height="${h}">${titleXml}${metaXml}${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}

/** Reads the editable document back out of a saved QR Studio SVG, or null. */
export function readNative(svgText) {
  const m = /<metadata id="qrstudio">([\s\S]*?)<\/metadata>/.exec(svgText || '');
  if (!m) return null;
  try {
    const json = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
    return json && json.app === 'qrstudio' ? json : null;
  } catch { return null; }
}

// ─── Raster ─────────────────────────────────────────────────────────────────

/** SVG text → canvas of width × height (white behind transparent parts when flatten is set). */
export async function svgToCanvas(svg, width, height, { flatten = null } = {}) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (flatten) { ctx.fillStyle = flatten; ctx.fillRect(0, 0, width, height); }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, width, height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

const canvasBlob = (c, type, q) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('encode'))), type, q));

/** Scene → PNG / WebP / JPEG blob, sized so the whole image (code, quiet zone and frame) is sizePx wide. */
export async function sceneToImage(sc, { type = 'image/png', quality = 0.95, sizePx } = {}) {
  const k = (sizePx || sc.scale * sc.N) / sc.W;
  const w = Math.round(sc.W * k), h = Math.round(sc.H * k);
  const svg = sceneToSVG(sc, { width: w });
  const c = await svgToCanvas(svg, w, h, { flatten: type === 'image/jpeg' ? '#ffffff' : null });
  return canvasBlob(c, type, quality);
}

/** Decode a QR code from ImageData-like { data, width, height }. Returns the text or null. */
export async function decodeImageData(img) {
  const jsQR = await lib.jsQR();
  const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return r ? r.data : null;
}

/** Decode a QR code from an image file or blob. Tries a few sizes, since jsQR likes 600–1200 px. */
export async function decodeImageFile(file) {
  const bmp = await createImageBitmap(file);
  try {
    for (const target of [1000, 600, 1600, 400]) {
      const k = Math.min(1, target / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const text = await decodeImageData(ctx.getImageData(0, 0, w, h));
      if (text != null) return text;
    }
    return null;
  } finally { bmp.close?.(); }
}

/** Rasterise the scene small and read it back with jsQR: the "Verified scannable" check. */
export async function verifyScene(sc, expected) {
  const w = 480, k = w / sc.W, h = Math.round(sc.H * k);
  const svg = sceneToSVG(sc, { width: w, id: 'v' });
  const c = await svgToCanvas(svg, w, h, { flatten: '#ffffff' });
  const text = await decodeImageData(c.getContext('2d').getImageData(0, 0, w, h));
  return { ok: text === expected, text };
}

// ─── PDF (vector) ───────────────────────────────────────────────────────────

let interBytes = null;
async function interBold() {
  interBytes ||= new Uint8Array(await (await fetch(new URL('../vendor/fonts/Inter-Bold.ttf', import.meta.url))).arrayBuffer());
  return interBytes;
}
let fontkitP = null;
function fontkit() {
  fontkitP ||= new Promise((resolve, reject) => {
    if (window.fontkit) return resolve(window.fontkit);
    const s = document.createElement('script');
    s.src = new URL('../../shared/vendor/pdf-lib/fontkit.umd.min.js?v=2', import.meta.url).href;
    s.onload = () => resolve(window.fontkit);
    s.onerror = () => { fontkitP = null; reject(new Error('fontkit')); };
    document.head.append(s);
  });
  return fontkitP;
}

const hexRgb = (PDFLib, hex) => {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(hex || '#000000');
  return PDFLib.rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
};

/** The logo, clipped to its shape, as PNG bytes (PDF has no clip paths in pdf-lib's API). */
async function logoPng(it, px) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d');
  const img = new Image();
  img.src = it.href;
  await img.decode();
  ctx.beginPath();
  if (it.shape === 'circle') ctx.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2);
  else ctx.roundRect(0, 0, px, px, it.shape === 'rounded' ? px * 0.18 : 0);
  ctx.clip();
  const iw = img.naturalWidth || px, ih = img.naturalHeight || px;
  const k = it.shape === 'square' ? Math.min(px / iw, px / ih) : Math.max(px / iw, px / ih);
  ctx.drawImage(img, (px - iw * k) / 2, (px - ih * k) / 2, iw * k, ih * k);
  return new Uint8Array(await (await canvasBlob(c, 'image/png')).arrayBuffer());
}

/**
 * Scene → vector PDF bytes. The code is widthMm wide (with quiet zone) on a page of the
 * drawing's size, or centred on A4 when a4 is set. Gradients use solid stripes of colour.
 */
export async function sceneToPDF(sc, { widthMm = 50, a4 = false, title = 'QR code' } = {}) {
  const PDFLib = await lib.pdfLib();
  const pdf = await PDFLib.PDFDocument.create();
  pdf.setTitle(title); pdf.setCreator('QR Studio · editor-free.com'); pdf.setProducer('QR Studio');
  const pt = (widthMm / 25.4) * 72 / sc.N;     // points per module
  const dw = sc.W * pt, dh = sc.H * pt;
  const [pw, ph] = a4 ? [595.28, 841.89] : [dw, dh];
  const page = pdf.addPage([pw, ph]);
  await drawScene(pdf, page, sc, (pw - dw) / 2, ph - (ph - dh) / 2, pt, {});
  return pdf.save();
}

/** A page (or several) of labels. plan: { lay, items: [{ sc, text }], skip, cut }, measured in mm. */
export async function sheetPDF({ lay, items, skip, cut }, place) {
  const PDFLib = await lib.pdfLib();
  const pdf = await PDFLib.PDFDocument.create();
  pdf.setTitle('QR codes'); pdf.setCreator('QR Studio · editor-free.com'); pdf.setProducer('QR Studio');
  const mm = 72 / 25.4, per = lay.cells.length, ph = lay.ph * mm, shared = {};
  let page = null, at = -1;
  for (let i = 0; i < items.length; i++) {
    const k = i + skip, c = lay.cells[k % per], { sc, text } = items[i];
    if (Math.floor(k / per) !== at) {
      at = Math.floor(k / per);
      page = pdf.addPage([lay.pw * mm, ph]);
      if (cut) {
        const line = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1 * mm, y: ph - y1 * mm }, end: { x: x2 * mm, y: ph - y2 * mm }, thickness: 0.4, color: PDFLib.rgb(0.6, 0.64, 0.7), dashArray: [4, 3] });
        const right = lay.left + lay.cols * lay.dx, bottom = lay.top + lay.rows * lay.dy;
        for (let q = 0; q <= lay.cols; q++) line(lay.left + q * lay.dx, lay.top, lay.left + q * lay.dx, bottom);
        for (let q = 0; q <= lay.rows; q++) line(lay.left, lay.top + q * lay.dy, right, lay.top + q * lay.dy);
      }
    }
    const p = place(c, sc, text);
    await drawScene(pdf, page, sc, p.x * mm, ph - p.y * mm, p.w * mm / sc.W, shared);
    if (text && p.text) {
      shared.font ||= await boldFont(pdf);
      let size = p.text.size * mm, s = text;
      const w = v => shared.font.widthOfTextAtSize(v, size), max = p.text.max * mm;
      if (w(s) > max) size = Math.max(size * 0.7, size * max / w(s));
      while (s.length > 1 && w(s.length < text.length ? `${s}…` : s) > max) s = s.slice(0, -1);
      if (s.length < text.length) s += '…';
      page.drawText(s, { x: p.text.x * mm - (p.text.left ? 0 : w(s) / 2), y: ph - p.text.y * mm - size * 0.35, size, font: shared.font, color: PDFLib.rgb(0.07, 0.07, 0.07) });
    }
    if (i % 12 === 11) await new Promise(r => setTimeout(r));
  }
  return pdf.save();
}

const boldFont = async pdf => { pdf.registerFontkit(await fontkit()); return pdf.embedFont(await interBold(), { subset: true }); };

/** Draws a scene with its top left corner at (x0, top). shared keeps the font and logos of the file. */
async function drawScene(pdf, page, sc, x0, top, pt, shared) {
  const PDFLib = await lib.pdfLib();
  const draw = (d, color, rule) => page.drawSvgPath(d, { x: x0, y: top, scale: pt, color, borderWidth: 0, ...(rule === 'evenodd' ? {} : {}) });
  for (const it of sc.items) {
    if (it.kind === 'path') {
      if (!it.d) continue;
      if (it.fill === 'FG' && sc.gradient) {
        // Clip-free gradient: draw the path once per colour band is not possible with pdf-lib,
        // so the modules get the colour of their position along the gradient (per module path).
        drawGradientPath(PDFLib, page, it, sc, x0, top, pt);
        continue;
      }
      const color = hexRgb(PDFLib, it.fill === 'FG' ? sc.fg : it.fill);
      if (it.rule === 'evenodd') drawEvenOdd(PDFLib, page, it.d, color, x0, top, pt);
      else draw(it.d, color);
    } else if (it.kind === 'text') {
      if (!it.text) continue;
      const font = shared.font ||= await boldFont(pdf);
      const size = it.size * pt;
      const w = font.widthOfTextAtSize(it.text, size);
      const capH = font.heightAtSize(size, { descender: false }) * 0.72;
      page.drawText(it.text, { x: x0 + it.x * pt - w / 2, y: top - it.y * pt - capH / 2, size, font, color: hexRgb(PDFLib, it.fill) });
    } else if (it.kind === 'logo') {
      const png = (shared.logos ||= new Map()).get(it.href) || await pdf.embedPng(await logoPng(it, 1024));
      shared.logos.set(it.href, png);
      page.drawImage(png, { x: x0 + it.x * pt, y: top - (it.y + it.h) * pt, width: it.w * pt, height: it.h * pt });
    }
  }
}

// pdf-lib fills paths with the non-zero rule. For eyes and frames (shape minus hole) split the path into
// sub-paths and paint holes in the colour behind them is wrong on transparent pages, so instead reverse
// the hole's direction: a hole drawn counter-clockwise inside a clockwise outline stays empty under non-zero.
function drawEvenOdd(PDFLib, page, d, color, x0, top, pt) {
  const subs = d.match(/M[^M]*/g) || [];
  // Nesting depth of each sub-path decides whether it is filled (even depth) or a hole (odd depth).
  const boxes = subs.map(bbox);
  const depth = boxes.map((b, i) => boxes.filter((o, j) => j !== i && contains(o, b)).length);
  const out = subs.map((s, i) => (depth[i] % 2 ? reversePath(s) : s)).join('');
  page.drawSvgPath(out, { x: x0, y: top, scale: pt, color, borderWidth: 0 });
}
function bbox(sub) {
  // absolute start point plus relative moves are enough for our own path shapes
  let x = 0, y = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const tok = sub.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let cmd = '', i = 0;
  const num = () => parseFloat(tok[i++]);
  const add = () => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    switch (cmd) {
      case 'M': case 'L': x = num(); y = num(); break;
      case 'm': case 'l': x += num(); y += num(); break;
      case 'h': x += num(); break; case 'H': x = num(); break;
      case 'v': y += num(); break; case 'V': y = num(); break;
      case 'a': i += 5; x += num(); y += num(); break;
      case 'A': i += 5; x = num(); y = num(); break;
      case 'z': case 'Z': break;
      default: i++;
    }
    add();
  }
  return { minX, minY, maxX, maxY };
}
const contains = (o, b) => o.minX <= b.minX + 1e-6 && o.minY <= b.minY + 1e-6 && o.maxX >= b.maxX - 1e-6 && o.maxY >= b.maxY - 1e-6 && (o.maxX - o.minX > b.maxX - b.minX + 1e-6 || o.maxY - o.minY > b.maxY - b.minY + 1e-6);

/** Reverse the direction of one closed sub-path made of our rrPath / circlePath commands. */
function reversePath(sub) {
  const tok = sub.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g);
  let i = 0, cmd = '', x = 0, y = 0;
  const num = () => parseFloat(tok[i++]);
  const segs = []; // {type:'L'|'A', from:[x,y], to:[x,y], arc}
  let sx = 0, sy = 0;
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    const from = [x, y];
    switch (cmd) {
      case 'M': x = sx = num(); y = sy = num(); continue;
      case 'h': x += num(); break; case 'H': x = num(); break;
      case 'v': y += num(); break; case 'V': y = num(); break;
      case 'l': x += num(); y += num(); break; case 'L': x = num(); y = num(); break;
      case 'a': case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num();
        if (cmd === 'a') { x += num(); y += num(); } else { x = num(); y = num(); }
        segs.push({ type: 'A', from, to: [x, y], arc: [rx, ry, rot, large, sweep] });
        continue;
      }
      case 'z': case 'Z': if (x !== sx || y !== sy) segs.push({ type: 'L', from: [x, y], to: [sx, sy] }); x = sx; y = sy; continue;
      default: i++; continue;
    }
    segs.push({ type: 'L', from, to: [x, y] });
  }
  if (!segs.length) return sub;
  let d = `M${f2(segs.at(-1).to[0])} ${f2(segs.at(-1).to[1])}`;
  for (let k = segs.length - 1; k >= 0; k--) {
    const s = segs[k];
    if (s.type === 'L') d += `L${f2(s.from[0])} ${f2(s.from[1])}`;
    else d += `A${s.arc[0]} ${s.arc[1]} ${s.arc[2]} ${s.arc[3]} ${s.arc[4] ? 0 : 1} ${f2(s.from[0])} ${f2(s.from[1])}`;
  }
  return `${d}z`;
}

/** Gradient in PDF: every sub-path gets the colour at its centre along the gradient line. */
function drawGradientPath(PDFLib, page, it, sc, x0, top, pt) {
  const g = sc.gradient;
  const c1 = hexRgb(PDFLib, g.c1), c2 = hexRgb(PDFLib, g.c2);
  const dx = g.x2 - g.x1, dy = g.y2 - g.y1, len2 = dx * dx + dy * dy || 1;
  const STEPS = 24;
  const buckets = Array.from({ length: STEPS }, () => []);
  const subs = it.d.match(/M[^M]*/g) || [];
  if (it.rule === 'evenodd') {
    // eyes: group each eye (outer, hole, inner) so holes stay holes
    for (let k = 0; k + 2 < subs.length; k += 3) {
      const b = bbox(subs[k]);
      const t = Math.max(0, Math.min(1, (((b.minX + b.maxX) / 2 - g.x1) * dx + ((b.minY + b.maxY) / 2 - g.y1) * dy) / len2));
      buckets[Math.min(STEPS - 1, Math.floor(t * STEPS))].push(subs[k] + reversePath(subs[k + 1]) + subs[k + 2]);
    }
  } else {
    for (const s of subs) {
      const b = bbox(s);
      const t = Math.max(0, Math.min(1, (((b.minX + b.maxX) / 2 - g.x1) * dx + ((b.minY + b.maxY) / 2 - g.y1) * dy) / len2));
      buckets[Math.min(STEPS - 1, Math.floor(t * STEPS))].push(s);
    }
  }
  buckets.forEach((list, k) => {
    if (!list.length) return;
    const t = (k + 0.5) / STEPS;
    const color = PDFLib.rgb(c1.red + (c2.red - c1.red) * t, c1.green + (c2.green - c1.green) * t, c1.blue + (c2.blue - c1.blue) * t);
    page.drawSvgPath(list.join(''), { x: x0, y: top, scale: pt, color, borderWidth: 0 });
  });
}

// ─── Batch ──────────────────────────────────────────────────────────────────

/**
 * Rows for the batch generator from pasted text or a CSV file: one code per line.
 * CSV: first column = content, optional second column = file name. A header row is skipped
 * when its first cell is a word such as "url", "content", "data" or "text".
 */
export function parseBatch(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
  const rows = [];
  // A CSV file: the first line has a separator (tab, semicolon or comma). Plain lists are kept whole.
  // A URL list stays whole unless every line ends in a comma-separated file name (no / ? = & in it).
  const isUri = l => /^[a-z][a-z0-9+.-]*:\S*$/i.test(l);
  const namedRows = lines.every(l => /,\s*[^,/?=&:]+$/.test(l));
  const csv = lines.length > 0 && /[\t;,]/.test(lines[0]) && (!isUri(lines[0]) || namedRows);
  for (const line of lines) {
    let cells = [line];
    if (csv || /\t/.test(line)) cells = splitCsv(line);
    const content = (cells[0] || '').trim();
    if (!content) continue;
    rows.push({ content, name: (cells[1] || '').trim() });
  }
  if (rows.length && /^(url|urls|link|links|content|data|text|payload|inhalt|contenu|contenido|obsah|treść|tresc)$/i.test(rows[0].content)) rows.shift();
  return rows;
}
function splitCsv(line) {
  const sep = line.includes('\t') ? '\t' : (line.split(';').length > line.split(',').length ? ';' : ',');
  const out = []; let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  // A URL with commas in it (no quotes): keep everything but a trailing name column together
  return out;
}

/** Web addresses in a list may come without https://. */
export const batchText = s => (/^www\.|^[a-z0-9-]+\.[a-z]{2,}(\/|$)/i.test(s) ? normalizeUrl(s) : s);

/** A safe, unique file name stem for a batch row. */
export function batchName(row, i, used) {
  let base = (row.name || row.content.replace(/^[a-z]+:\/\/(www\.)?/i, '').replace(/^(WIFI|MATMSG|SMSTO|BEGIN):/i, '')).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'qr';
  base = `${String(i + 1).padStart(3, '0')}-${base}`;
  let name = base, k = 2;
  while (used.has(name)) name = `${base}-${k++}`;
  used.add(name);
  return name;
}

/** Build the batch ZIP: { rows, look: {ecc, style, logo, frame}, formats: ['svg','png'], onProgress } → Uint8Array. */
export async function batchZip({ rows, look, formats, sizePx, onProgress }) {
  const { zipSync, strToU8 } = await lib.fflate();
  const files = {};
  const used = new Set();
  const report = ['row,file,content'];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const text = batchText(row.content);
    const name = batchName(row, i, used);
    let sc;
    try { sc = buildScene({ text, ...look }); } catch { report.push(`${i + 1},,"${row.content.replace(/"/g, '""')} (too long)"`); continue; }
    if (formats.includes('svg')) files[`${name}.svg`] = strToU8(sceneToSVG(sc, { id: `b${i}` }));
    if (formats.includes('png')) files[`${name}.png`] = [new Uint8Array(await (await sceneToImage(sc, { sizePx })).arrayBuffer()), { level: 0 }];
    report.push(`${i + 1},${name},"${text.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`);
    onProgress?.((i + 1) / rows.length);
    if (i % 8 === 7) await new Promise(r => setTimeout(r));
  }
  files['index.csv'] = strToU8(report.join('\n') + '\n');
  return zipSync(files, { level: 6 });
}
