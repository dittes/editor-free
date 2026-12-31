// format.js
// Excel-style number formats: "General", "#,##0.00", "0%", "\"$\"#,##0.00",
// "yyyy-mm-dd", "[Red]-0.0", sections separated by ";" and so on.

import { FErr, fromSerial, numToText, setFormatter } from './formula.js';
import { LOC, localDigits, localBool, localError } from './locale.js';

const LOCALE = document?.documentElement?.lang || 'en';
const monthNames = (style) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(LOCALE, { month: style, timeZone: 'UTC' }).format(Date.UTC(2021, i, 1)));
const dayNames = (style) => Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(LOCALE, { weekday: style, timeZone: 'UTC' }).format(Date.UTC(2021, 0, 3 + i)));
const MONTHS = monthNames('long'), MONTHS3 = monthNames('short'), DAYS = dayNames('long'), DAYS3 = dayNames('short');

const COLORS = { red: '#d92d20', green: '#12805c', blue: '#1c64f2', black: '#000000', white: '#ffffff', yellow: '#b8860b', magenta: '#c026d3', cyan: '#0e7490' };

/** The presets offered in the inspector, as [format, label]. */
export const FORMATS = [
  ['General', 'General'],
  ['0.00', 'Number'],
  ['#,##0', 'Whole number'],
  ['#,##0.00', 'Number with separators'],
  ['"$"#,##0.00', 'US dollar'],
  ['#,##0.00 [$€-x]', 'Euro'],
  ['"£"#,##0.00', 'Pound'],
  ['#,##0.00 [$Kč-x]', 'Czech koruna'],
  ['#,##0.00 [$zł-x]', 'Polish złoty'],
  ['0%', 'Percent'],
  ['0.00%', 'Percent (2 decimals)'],
  ['0.00E+00', 'Scientific'],
  ['yyyy-mm-dd', 'Date (ISO)'],
  ['dd.mm.yyyy', 'Date (day.month.year)'],
  ['dd/mm/yyyy', 'Date (day/month/year)'],
  ['m/d/yyyy', 'Date (US)'],
  ['mmmm d, yyyy', 'Long date'],
  ['hh:mm', 'Time'],
  ['yyyy-mm-dd hh:mm', 'Date and time'],
  ['@', 'Text'],
];

const cache = new Map();

/** Splits a format into sections and tokens once. */
function compile(fmt) {
  let c = cache.get(fmt);
  if (c) return c;
  const sections = [];
  let cur = '', q = false;
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '"') q = !q;
    if (ch === '\\' && i + 1 < fmt.length) { cur += ch + fmt[++i]; continue; }
    if (ch === ';' && !q) { sections.push(cur); cur = ''; continue; }
    cur += ch;
  }
  sections.push(cur);
  c = sections.map(compileSection);
  cache.set(fmt, c);
  return c;
}

function compileSection(src) {
  const sec = { color: null, cond: null, parts: [], date: false, text: false, pct: 0, src };
  let i = 0;
  const lit = s => { const last = sec.parts.at(-1); if (last?.t === 'lit') last.v += s; else sec.parts.push({ t: 'lit', v: s }); };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '[') {
      const end = src.indexOf(']', i);
      const inner = src.slice(i + 1, end < 0 ? src.length : end);
      i = end < 0 ? src.length : end + 1;
      if (/^\$/.test(inner)) { const sym = inner.slice(1).split('-')[0]; if (sym) lit(sym); continue; }
      if (COLORS[inner.toLowerCase()]) { sec.color = COLORS[inner.toLowerCase()]; continue; }
      const cm = /^(<=|>=|<>|<|>|=)(-?[\d.]+)$/.exec(inner);
      if (cm) { sec.cond = [cm[1], +cm[2]]; continue; }
      if (/^h+$|^m+$|^s+$/i.test(inner)) { sec.parts.push({ t: 'elapsed', v: inner.toLowerCase() }); sec.date = true; }
      continue;
    }
    if (ch === '"') { const end = src.indexOf('"', i + 1); lit(src.slice(i + 1, end < 0 ? src.length : end)); i = end < 0 ? src.length : end + 1; continue; }
    if (ch === '\\') { lit(src[i + 1] || ''); i += 2; continue; }
    if (ch === '_') { lit(' '); i += 2; continue; }
    if (ch === '*') { i += 2; continue; }
    if (ch === '@') { sec.parts.push({ t: 'text' }); sec.text = true; i++; continue; }
    const rest = src.slice(i);
    const dm = /^(yyyy|yy|e|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|AM\/PM|am\/pm|A\/P|a\/p)/i.exec(rest);
    if (dm && !/^e[+-]/i.test(rest)) {
      sec.parts.push({ t: 'date', v: dm[1] });
      sec.date = true;
      i += dm[1].length;
      if (/^\.0+/.test(src.slice(i)) && /^s/i.test(dm[1])) { const z = /^\.(0+)/.exec(src.slice(i)); sec.parts.push({ t: 'frac', v: z[1].length }); i += z[0].length; }
      continue;
    }
    const nm = /^[#0?,.]+(?:[eE][+-][0#]+)?[#0?,]*/.exec(rest);
    if (nm && /[#0?]/.test(nm[0])) { sec.parts.push({ t: 'num', v: nm[0] }); i += nm[0].length; continue; }
    if (ch === '%') { sec.pct++; lit('%'); i++; continue; }
    lit(ch); i++;
  }
  // "m" next to hours or seconds means minutes
  const dp = sec.parts.filter(p => p.t === 'date' || p.t === 'elapsed');
  dp.forEach((p, k) => {
    if (p.t !== 'date' || !/^mm?$/i.test(p.v)) return;
    const prev = dp[k - 1], next = dp[k + 1];
    if ((prev && /^h/i.test(prev.v)) || (prev?.t === 'elapsed' && prev.v.startsWith('h')) || (next && /^s/i.test(next.v))) p.min = true;
  });
  return sec;
}

function pickSection(secs, v) {
  if (typeof v === 'string') return secs.find(s => s.text) || (secs.length >= 4 ? secs[3] : null);
  const conds = secs.filter(s => s.cond);
  if (conds.length) {
    for (const s of secs) {
      if (!s.cond) return { sec: s, abs: false };
      const [op, n] = s.cond;
      if ({ '<': v < n, '>': v > n, '<=': v <= n, '>=': v >= n, '=': v === n, '<>': v !== n }[op]) return { sec: s, abs: op === '<' && n <= 0 };
    }
  }
  if (secs.length === 1 || (v > 0) || (v === 0 && secs.length < 3)) return { sec: secs[0], abs: false };
  if (v < 0) return { sec: secs[1], abs: true };
  return { sec: secs[2], abs: false };
}

function groupThousands(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

function renderNumber(n, pattern) {
  // Scientific
  const em = /^(.*?)[eE]([+-])(0+)$/.exec(pattern.replace(/%/g, ''));
  if (em) {
    const dec = (em[1].split('.')[1] || '').replace(/[^0#?]/g, '').length;
    let [mant, exp] = n.toExponential(dec).split('e');
    exp = +exp;
    return `${localDigits(mant)}E${exp < 0 ? '-' : em[2] === '+' ? '+' : ''}${String(Math.abs(exp)).padStart(em[3].length, '0')}`;
  }
  let p = pattern.replace(/%/g, '');
  // Trailing commas scale by 1000
  while (/,$/.test(p)) { n /= 1000; p = p.slice(0, -1); }
  const [ip, fp = ''] = p.split('.');
  const decMin = (fp.match(/0/g) || []).length, decMax = (fp.match(/[0#?]/g) || []).length;
  const grouped = ip.includes(',');
  let s = Math.abs(n).toFixed(decMax);
  let [int, frac = ''] = s.split('.');
  while (frac.length > decMin && frac.endsWith('0')) frac = frac.slice(0, -1);
  const minInt = (ip.match(/0/g) || []).length;
  if (int === '0' && minInt === 0) int = '';
  int = int.padStart(minInt, '0');
  if (grouped) int = groupThousands(int);
  return localDigits(int + (frac || fp.includes('.') && decMin ? `.${frac}` : (pattern.includes('.') && decMax && frac ? `.${frac}` : '')));
}

function renderDate(sec, v) {
  const d = fromSerial(v);
  const hasAmPm = sec.parts.some(p => p.t === 'date' && /^(am\/pm|a\/p)$/i.test(p.v));
  let out = '';
  for (const p of sec.parts) {
    if (p.t === 'lit') { out += p.v; continue; }
    if (p.t === 'frac') { const f = (v * 86400) % 1; out += localDigits(f.toFixed(p.v).slice(1)); continue; }
    if (p.t === 'elapsed') {
      const total = v * 86400;
      out += p.v[0] === 'h' ? String(Math.floor(total / 3600)).padStart(p.v.length, '0') : p.v[0] === 'm' ? String(Math.floor(total / 60)).padStart(p.v.length, '0') : String(Math.floor(total)).padStart(p.v.length, '0');
      continue;
    }
    if (p.t !== 'date') { out += ''; continue; }
    const t = p.v;
    const lo = t.toLowerCase();
    if (p.min) { out += lo === 'mm' ? String(d.mi).padStart(2, '0') : String(d.mi); continue; }
    switch (lo) {
      case 'yyyy': case 'e': out += d.y; break;
      case 'yy': out += String(d.y % 100).padStart(2, '0'); break;
      case 'mmmmm': out += MONTHS[d.m - 1][0]; break;
      case 'mmmm': out += MONTHS[d.m - 1]; break;
      case 'mmm': out += MONTHS3[d.m - 1]; break;
      case 'mm': out += String(d.m).padStart(2, '0'); break;
      case 'm': out += d.m; break;
      case 'dddd': out += DAYS[d.wd]; break;
      case 'ddd': out += DAYS3[d.wd]; break;
      case 'dd': out += String(d.d).padStart(2, '0'); break;
      case 'd': out += d.d; break;
      case 'hh': out += String(hasAmPm ? ((d.h + 11) % 12) + 1 : d.h).padStart(2, '0'); break;
      case 'h': out += hasAmPm ? ((d.h + 11) % 12) + 1 : d.h; break;
      case 'ss': out += String(d.s).padStart(2, '0'); break;
      case 's': out += d.s; break;
      case 'am/pm': out += d.h < 12 ? (t === 'AM/PM' ? 'AM' : 'am') : (t === 'AM/PM' ? 'PM' : 'pm'); break;
      case 'a/p': out += d.h < 12 ? 'a' : 'p'; break;
    }
  }
  return out;
}

function general(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e11) return String(v);
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-9 || a >= 1e11)) return v.toExponential(5).replace(/\.?0+e/, 'E').replace('E+', 'E+').replace(/e/, 'E');
  return String(+v.toPrecision(11));
}

/** Formats a value; returns {text, color}. Color comes from [Red]-style codes. */
export function render(v, fmt) {
  if (v === null || v === undefined) return { text: '' };
  if (v instanceof FErr) return { text: localError(v.code) };
  if (typeof v === 'boolean') return { text: localBool(v) };
  if (!fmt || fmt === 'General') return { text: typeof v === 'number' ? localDigits(general(v)) : String(v) };
  // Excel's own "short date" follows the country of the reader
  if (fmt === 'm/d/yy') fmt = LOC.short;
  const secs = compile(fmt);
  if (typeof v === 'string') {
    const sec = pickSection(secs, v);
    if (!sec) return { text: v };
    return { text: sec.parts.map(p => (p.t === 'text' ? v : p.t === 'lit' ? p.v : '')).join(''), color: sec.color };
  }
  if (!Number.isFinite(v)) return { text: '#NUM!' };
  const picked = pickSection(secs, v);
  const sec = picked.sec;
  if (sec.text && !sec.parts.some(p => p.t === 'num')) return { text: localDigits(numToText(v)), color: sec.color };
  if (sec.date) {
    if (v < 0) return { text: '#'.repeat(8) };
    return { text: renderDate(sec, v), color: sec.color };
  }
  let n = picked.abs ? Math.abs(v) : v;
  n *= 100 ** sec.pct;
  const numParts = sec.parts.filter(p => p.t === 'num');
  let out = '';
  if (!numParts.length) return { text: sec.parts.map(p => (p.t === 'lit' ? p.v : '')).join(''), color: sec.color };
  const rendered = renderNumber(n, numParts[0].v);
  const neg = n < 0 && !picked.abs && /[1-9]/.test(rendered.split('E')[0]);
  let placed = false;
  for (const p of sec.parts) {
    if (p.t === 'lit') out += p.v;
    else if (p.t === 'num' && !placed) { out += rendered; placed = true; }
  }
  if (neg) out = `-${out}`;
  return { text: out, color: sec.color };
}

export const formatValue = (v, fmt) => render(v, fmt).text;
setFormatter((v, fmt) => formatValue(v, fmt));

/** Is this a date/time format? */
export function isDateFormat(fmt) {
  if (!fmt || fmt === 'General') return false;
  return compile(fmt).some(s => s.date);
}

/** Adds or removes one decimal place in a format ("0.00" → "0.000"). */
export function adjustDecimals(fmt, delta) {
  if (!fmt || fmt === 'General' || fmt === '@') fmt = '0';
  if (isDateFormat(fmt)) return fmt;
  return fmt.split(';').map(sec => sec.replace(/([#0?,]*0)(\.0*)?(?![^"]*"(?:[^"]*"[^"]*")*[^"]*$)/, (m, int, dec) => {
    let n = dec ? dec.length - 1 : 0;
    n = Math.max(0, n + delta);
    return int + (n ? `.${'0'.repeat(n)}` : '');
  })).join(';');
}

/** Which preset a format belongs to (for the inspector's drop-down). */
export function formatKind(fmt) {
  if (!fmt || fmt === 'General') return 'General';
  const hit = FORMATS.find(f => f[0] === fmt);
  return hit ? hit[0] : 'custom';
}
