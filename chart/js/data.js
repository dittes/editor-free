// data.js
// From a pasted table or a file to typed columns. No DOM, no network.
//   parseText(text)          -> grid of cells
//   cleanGrid(grid)          -> { title, source, columns, rows } (headings found, empty edges and notes removed)
//   profile(table, lang)     -> columns with type, role, unit and parsed values
// A cell is a string or a number; numbers come from spreadsheets, where the type is known.

export const LANGS = ['en', 'de', 'fr', 'es', 'cs', 'pl'];
// Written as loops: Math.max(...list) fails on tables with more than about 100,000 rows.
export const maxOf = l => { let m = -Infinity; for (const v of l) if (v > m) m = v; return m; };
export const minOf = l => { let m = Infinity; for (const v of l) if (v < m) m = v; return m; };
export const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();

const MISSING = /^(|-+|–|—|\.{1,3}|n\/?a|nan|null|none|nil|k\.? ?a\.?|#n\/a|#nv|#ref!|#value!|#wert!|#div\/0!|\?|unknown|unbekannt|s\/d)$/i;
export const isMissing = v => v === null || v === undefined || (typeof v === 'number' ? !Number.isFinite(v) : MISSING.test(v.trim()));

// ─── Text to grid ─────────────────────────────────────────────────────────────

function split(text, sep, maxRows = Infinity) {
  const rows = [];
  let row = [], cell = '', quoted = false, was = false;
  const end = () => { row.push(was ? cell : cell.trim()); cell = ''; was = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; was = true; cell = ''; } else if (c === sep) end();
    else if (c === '\n') { end(); rows.push(row); row = []; if (rows.length >= maxRows) return rows; } else cell += c;
  }
  if (cell || row.length || was) { end(); rows.push(row); }
  return rows;
}

/** The separator that cuts the first lines into the most even table. */
function separator(text) {
  let best = null;
  for (const sep of ['\t', ';', ',', '|']) {
    const rows = split(text.slice(0, 60000), sep, 60).filter(r => r.some(c => c !== ''));
    if (!rows.length) continue;
    const counts = new Map();
    for (const r of rows) counts.set(r.length, (counts.get(r.length) || 0) + 1);
    const [width, n] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
    if (width < 2) continue;
    const score = n / rows.length + Math.min(width, 12) / 100 + (sep === '\t' ? 0.3 : sep === ';' ? 0.15 : 0);
    if (!best || score > best.score) best = { sep, score };
  }
  return best && best.score > 0.45 ? best.sep : null;
}

export function parseText(text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = text.trimStart()[0];
  if (first === '[' || first === '{') { try { return fromJSON(JSON.parse(text)); } catch { /* not JSON */ } }
  const lines = text.split('\n').filter(l => l.trim());
  const hint = /^sep=(.)$/i.exec(lines[0] || '');
  if (hint) return split(text.slice(text.indexOf('\n') + 1), hint[1]);
  // Markdown table: | a | b |
  if (lines.length > 2 && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[1]) && lines[1].includes('-')) {
    return lines.filter((_, i) => i !== 1).map(l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
  }
  const sep = separator(text);
  if (sep) return split(text, sep);
  // Lines such as "Apples 12": the last run of spaces separates the value.
  const pairs = lines.map(l => /^(.*?\S)[\s:=]+([-−+(]?[€$£]?\s?\d[\d.,' ]*\s?[%€$£]?\)?)$/.exec(l.trim()));
  if (lines.length > 1 && pairs.filter(Boolean).length >= lines.length * 0.7) return lines.map((l, i) => (pairs[i] ? [pairs[i][1], pairs[i][2]] : l.trim().split(/\s{2,}|\s(?=\S+$)/)));
  return lines.map(l => l.trim().split(/\s{2,}/));
}

/** JSON: a list of objects, a list of lists, { name: value } or an object that holds one of these. */
export function fromJSON(data) {
  const cell = v => (v === null || v === undefined ? '' : typeof v === 'number' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v));
  if (!Array.isArray(data) && data && typeof data === 'object') {
    const lists = Object.values(data).filter(v => Array.isArray(v) && v.length && typeof v[0] === 'object');
    if (lists.length) return fromJSON(lists.sort((a, b) => b.length - a.length)[0]);
    const cols = Object.entries(data).filter(([, v]) => Array.isArray(v));
    if (cols.length > 1) return [cols.map(c => c[0]), ...Array.from({ length: maxOf(cols.map(c => c[1].length)) }, (_, i) => cols.map(c => cell(c[1][i])))];
    return [['Name', 'Value'], ...Object.entries(data).map(([k, v]) => [k, cell(v)])];
  }
  if (!Array.isArray(data)) return [];
  if (Array.isArray(data[0])) return data.map(r => (Array.isArray(r) ? r : [r]).map(cell));
  if (typeof data[0] !== 'object') return [['Value'], ...data.map(v => [cell(v)])];
  const flat = o => Object.fromEntries(Object.entries(o || {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).map(([k2, v2]) => [`${k}.${k2}`, v2]) : [[k, v]])));
  const rows = data.map(flat), keys = [...new Set(rows.slice(0, 500).flatMap(Object.keys))];
  return [keys, ...rows.map(r => keys.map(k => cell(r[k])))];
}

// ─── Numbers ──────────────────────────────────────────────────────────────────

const CURRENCIES = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY', '₹': 'INR', eur: 'EUR', usd: 'USD', gbp: 'GBP', chf: 'CHF', czk: 'CZK', pln: 'PLN', kč: 'CZK', zł: 'PLN', jpy: 'JPY', 'us$': 'USD', sek: 'SEK', nok: 'NOK', dkk: 'DKK', huf: 'HUF', euro: 'EUR' };
const SCALE = { k: 1e3, K: 1e3, tsd: 1e3, 'tsd.': 1e3, tis: 1e3, 'tis.': 1e3, tys: 1e3, 'tys.': 1e3, M: 1e6, Mio: 1e6, 'Mio.': 1e6, mio: 1e6, mln: 1e6, mil: 1e6, 'mil.': 1e6, mill: 1e6, million: 1e6, millions: 1e6, B: 1e9, bn: 1e9, Mrd: 1e9, 'Mrd.': 1e9, mrd: 1e9, 'mrd.': 1e9, mld: 1e9, 'mld.': 1e9, billion: 1e9, T: 1e12 };
const CUR = '€|\\$|£|¥|₹|US\\$|EUR|USD|GBP|CHF|CZK|PLN|JPY|SEK|NOK|DKK|HUF|Kč|zł|Euro';
const NUM = new RegExp(`^(\\()?\\s*([+\\-−–])?\\s*(${CUR})?\\s*([+\\-−])?\\s*(\\d[\\d.,'’\\u00a0\\u202f\\u2009 ]*(?:e[+-]?\\d+)?|[.,]\\d+)\\s*([^\\d\\s()][^\\d()]*|(?:[a-zA-Z°µ/%]+[²³2])?)?\\s*(\\))?$`, 'i');

/** Splits "−1.234,5 €" into its parts, before anyone knows which mark is the decimal one. */
function numberParts(v) {
  const m = NUM.exec(v.trim());
  if (!m) return null;
  let digits = m[5].replace(/['’\u00a0\u202f\u2009]/g, ' ').trim();
  if (/ /.test(digits)) { if (!/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(digits)) return null; digits = digits.replace(/ /g, ''); }
  let tail = (m[6] || '').trim(), cur = m[3], scale = 1, unit = '';
  if (tail) {
    const words = tail.split(/\s+/);
    if (words.length > 3) return null;
    for (const w of words) {
      if (SCALE[w]) scale *= SCALE[w];
      else if (CURRENCIES[w.toLowerCase()]) cur = w;
      else if (w.length <= 8 && !unit) unit = w; else return null;
    }
  }
  return { digits, neg: !!m[1] || /[-−–]/.test(`${m[2] || ''}${m[4] || ''}`), currency: cur ? CURRENCIES[cur.toLowerCase()] || cur : '', scale, unit };
}

/** '.' or ',' when the digits prove it, '?' when both readings are possible, '' without a mark. */
function decimalHint(d) {
  const dot = d.lastIndexOf('.'), com = d.lastIndexOf(',');
  if (dot < 0 && com < 0) return '';
  if (dot >= 0 && com >= 0) return dot > com ? '.' : ',';
  const mark = dot >= 0 ? '.' : ',', parts = d.split(mark);
  if (parts.length > 2) return mark === '.' ? ',' : '.';
  return parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0' && parts[0] !== '' ? '?' : mark;
}

function toNumber(p, dec) {
  const other = dec === '.' ? ',' : '.';
  let d = p.digits;
  if (d.includes(other)) { if (!/^\d{1,3}([.,]\d{3})+([.,]\d+)?$/.test(d)) return null; d = d.replaceAll(other, ''); }
  if (dec === ',') d = d.replace(',', '.');
  const n = Number(d);
  if (!Number.isFinite(n)) return null;
  return +((p.neg ? -1 : 1) * n * p.scale).toPrecision(15);
}

// ─── Dates ────────────────────────────────────────────────────────────────────

let words = null;
/** Month and weekday names in all six languages, from the browser itself. */
function dateWords() {
  if (words) return words;
  const month = new Map(), day = new Map();
  for (const l of LANGS) {
    // Making a formatter is slow, so each is made once and used for all months
    const format = o => new Intl.DateTimeFormat(l, { ...o, timeZone: 'UTC' });
    const months = [{ month: 'long' }, { month: 'short' }, { day: 'numeric', month: 'long' }, { day: 'numeric', month: 'short' }].map(format), days = [{ weekday: 'long' }, { weekday: 'short' }].map(format);
    for (let m = 0; m < 12; m++) {
      const d = Date.UTC(2023, m, 15);
      for (const f of months) {
        const w = norm(f.format(d)).replace(/\b\d+\b/g, '').replace(/\bde\b/g, '').trim();
        if (/^\p{L}{3,}$/u.test(w) && !month.has(w)) month.set(w, m);
      }
    }
    for (let k = 0; k < 7; k++) for (const f of days) { const x = norm(f.format(Date.UTC(2023, 0, 2 + k))); if (!day.has(x)) day.set(x, k); }
  }
  for (const [w, m] of [['mrz', 2], ['sept', 8], ['marz', 2], ['jan', 0], ['okt', 9], ['dez', 11]]) month.set(w, m);
  return (words = { month, day });
}
const year4 = y => (y.length === 4 ? +y : +y < 70 ? 2000 + +y : 1900 + +y);
const utc = (y, m, d = 1, h = 0, mi = 0, s = 0) => {
  if (m < 0 || m > 11 || d < 1 || d > 31 || y < 1000 || y > 2999 || h > 24 || mi > 59) return null;
  const t = new Date(Date.UTC(y, m, d, h, mi, s));
  return t.getUTCMonth() === m || h === 24 ? t.getTime() : null;
};
const week1 = (y, w) => { const d = new Date(Date.UTC(y, 0, 4)); return w < 1 || w > 53 ? null : d.getTime() + ((w - 1) * 7 - (d.getUTCDay() + 6) % 7) * 864e5; };
const TIME = '(?:[ T,]+(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:[.,]\\d+)?)?\\s*(am|pm)?\\s*(?:Z|UTC|[+-]\\d{2}:?\\d{2})?)?';
const R_ISO = new RegExp(`^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})${TIME}$`, 'i'), R_DMY = new RegExp(`^(\\d{1,2})([./-])\\s?(\\d{1,2})\\2\\s?(\\d{4}|\\d{2})${TIME}$`, 'i');

/** { t, g } with the time in UTC and the grain, or null. order: 'dmy' or 'mdy' for 03/04/2024. */
export function parseDate(v, order = 'dmy') {
  const s = String(v).trim();
  if (s.length < 4 || s.length > 40 || !/\d/.test(s)) return null;
  const clock = (h, mi, sec, ap) => (h === undefined ? null : [(ap ? +h % 12 + (/pm/i.test(ap) ? 12 : 0) : +h), +mi, +(sec || 0)]);
  const make = (y, m, d, c) => { const t = c ? utc(y, m, d, ...c) : utc(y, m, d); return t === null ? null : { t, g: c && (c[0] || c[1] || c[2]) ? 'time' : 'day' }; };
  let m;
  if ((m = R_ISO.exec(s))) return make(+m[1], m[2] - 1, +m[3], clock(m[4], m[5], m[6], m[7]));
  if ((m = R_DMY.exec(s))) { const us = m[2] === '/' && order === 'mdy' || m[2] === '-' && order === 'mdy'; return make(year4(m[4]), (us ? m[1] : m[3]) - 1, +(us ? m[3] : m[1]), clock(m[5], m[6], m[7], m[8])); }
  if ((m = /^(\d{4})[-/.](\d{1,2})$/.exec(s))) { const t = utc(+m[1], m[2] - 1); return t === null ? null : { t, g: 'month' }; }
  if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) { const t = utc(+m[2], m[1] - 1); return t === null ? null : { t, g: 'month' }; }
  if ((m = /^(?:Q|T|K)\s?([1-4])[\s./-]*(\d{4}|\d{2})$/i.exec(s))) return { t: utc(year4(m[2]), (m[1] - 1) * 3), g: 'quarter' };
  if ((m = /^(\d{4})[\s./-]*(?:Q|T|K)\s?([1-4])$/i.exec(s))) return { t: utc(+m[1], (m[2] - 1) * 3), g: 'quarter' };
  if ((m = /^([1-4])\.?\s*(?:quartal|quarter|trimestre|čtvrtletí|kwartał)\s*(\d{4})$/i.exec(s))) return { t: utc(+m[2], (m[1] - 1) * 3), g: 'quarter' };
  if ((m = /^(\d{4})[\s./-]*(?:W|KW|CW)\s?(\d{1,2})$/i.exec(s)) || (m = /^(?:W|KW|CW|week|woche)\s?(\d{1,2})[\s./-]*(\d{4})$/i.exec(s))) {
    const [y, w] = m[1].length === 4 ? [m[1], m[2]] : [m[2], m[1]], t = week1(+y, +w);
    return t === null ? null : { t, g: 'week' };
  }
  const w = norm(s).replace(/\b(de|del|of|the)\b/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  if (w.length === 2 || w.length === 3) {
    const k = w.findIndex(x => dateWords().month.has(x));
    if (k < 0) return null;
    const mon = dateWords().month.get(w[k]), nums = w.filter((_, i) => i !== k).map(x => x.replace(/(st|nd|rd|th|er)$/, ''));
    if (nums.some(x => !/^\d{1,4}$/.test(x))) return null;
    if (nums.length === 1) { if (nums[0].length !== 4 && nums[0].length !== 2) return null; const t = utc(year4(nums[0]), mon); return t === null ? null : { t, g: 'month' }; }
    const [d, y] = nums[0].length === 4 ? [nums[1], nums[0]] : nums;
    return make(year4(y), mon, +d);
  }
  return null;
}

/** Position of "March", "Tue", "Q2", "08:00" or "XL" in its natural order, or null. */
const SIZES = ['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', '3xl', '4xl'];
const ORDINALS = {
  month: v => dateWords().month.get(norm(v)) ?? null,
  weekday: v => dateWords().day.get(norm(v)) ?? null,
  quarter: v => { const m = /^(?:Q|T|K)\s?([1-4])$|^([1-4])\. ?(?:quartal|quarter|trimestre|čtvrtletí|kwartał)$/i.exec(v.trim()); return m ? +(m[1] || m[2]) : null; },
  hour: v => { const m = /^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s?(am|pm))?(?:\s?[-–]\s?\d{1,2}:\d{2})?$|^(\d{1,2})\s?(?:h|uhr)$/i.exec(v.trim()); if (!m) return null; const h = +(m[1] ?? m[4]); return (m[3] ? h % 12 + (/pm/i.test(m[3]) ? 12 : 0) : h) * 60 + +(m[2] || 0); },
  size: v => { const i = SIZES.indexOf(norm(v)); return i < 0 ? null : i; },
  range: v => { const s = v.trim(), m = /^(?:<|under|unter|bis|up to|moins de|menos de|do|poniżej|pod)\s*(\d+)/i.exec(s); if (m) return -1; const r = /^(?:>|≥|over|über|ab|plus de|más de|ponad|nad)?\s*(\d+)\s*(?:(?:-|–|to|bis|à|a|až|do)\s*\d+|\+)?(?:\s*\p{L}+)?$/iu.exec(s); return r && /\D/.test(s) ? +r[1] : null; },
};

// ─── Cleaning the grid ────────────────────────────────────────────────────────

const looksNumber = v => typeof v === 'number' || (!!v && !!numberParts(v) && !/^0\d/.test(v.trim()));
const isYear = v => /^(18|19|20|21)\d{2}$/.test(String(v).trim());
const TOTAL = /^(grand )?(total|totals|sum|summe|gesamt|gesamtsumme|insgesamt|somme|total general|suma|suma total|celkem|soucet|razem|lacznie|ogolem|total general|overall)( \p{L}+)?$/u;
const SOURCE = /^(source|quelle|sources|quellen|fuente|zdroj|zrodlo|stand|note|hinweis|anmerkung)\b/;

/** Finds title, headings and notes in a raw grid. meta: what a spreadsheet knows about each column ({ percent, currency }). */
export function cleanGrid(grid, meta = []) {
  let g = grid.map(r => r.map(c => (typeof c === 'number' ? c : String(c ?? '').trim()))), title = '', source = '';
  const filled = r => r.reduce((n, c) => n + (c !== ''), 0);
  g = g.filter(filled);
  if (!g.length) return { title, source, columns: [], rows: [] };
  let width = maxOf(g.map(r => r.length));
  const used = Array.from({ length: width }, (_, i) => g.some(r => r[i] !== undefined && r[i] !== ''));
  g = g.map(r => used.flatMap((u, i) => (u ? [r[i] ?? ''] : [])));
  width = used.filter(Boolean).length;
  meta = used.flatMap((u, i) => (u ? [meta[i] || {}] : []));
  if (width > 1) {
    const typical = g.map(filled).sort((a, b) => a - b)[g.length >> 1];
    // A title above the table and notes below it.
    while (g.length > 2 && filled(g[0]) < Math.min(2, typical) + (typical > 3 ? 1 : 0) && filled(g[0]) < typical) { const text = String(g[0].find(c => c !== '')); title ||= text; g.shift(); }
    while (g.length > 2 && filled(g.at(-1)) === 1 && typical > 1 && g.at(-1)[0] !== '') { const text = String(g.at(-1)[0]); if (SOURCE.test(norm(text))) source = text.replace(/^[^:]{0,14}:\s*/, ''); else if (text.length < 25) break; g.pop(); }
  }
  // Is the first row a heading?
  const head = g[0], body = g.slice(1, 60);
  let score = 0;
  head.forEach((h, i) => {
    const below = body.map(r => r[i]).filter(v => v !== '' && !isMissing(v));
    const numeric = below.length > 0 && below.filter(looksNumber).length > below.length * 0.7;
    const dated = below.length > 0 && below.filter(v => parseDate(v)).length > below.length * 0.7;
    if (h === '') score += i ? 0 : 0.5;
    else if (looksNumber(h) && !isYear(h)) score -= numeric ? 1 : 0;
    else if (isYear(h)) score += numeric && !below.every(isYear) ? 1 : -1;
    else if (parseDate(h) && dated) score -= 1;
    else score += numeric || dated ? 1 : below.some(v => String(v) === String(h)) ? -0.5 : 0.2;
  });
  const hasHead = g.length > 1 && score > 0;
  const names = hasHead ? head.map(h => String(h).replace(/\s+/g, ' ')) : head.map(() => '');
  const seen = new Map();
  const columns = names.map((n, i) => { const k = seen.get(n) || 0; seen.set(n, k + 1); return { name: n && k ? `${n} ${k + 1}` : n, ...meta[i] }; });
  const rows = (hasHead ? g.slice(1) : g).map(c => ({ c }));
  // A closing total would be drawn as one more bar.
  const last = rows.at(-1);
  if (rows.length > 3 && last.c.some(c => typeof c === 'string' && TOTAL.test(norm(c)))) last.off = 1;
  return { title, source, columns, rows };
}

// ─── Column types ─────────────────────────────────────────────────────────────

const RX = {
  year: /\b(year|jahr|annee|ano|rok|an)\b/, id: /(^|\b)(id|nr|no|nummer|number|numero|code|kod|key|index|#|zip|plz|postcode|psc|sku|ean|isbn|phone|telefon|tel)$/,
  code: /\b(zip|plz|postleitzahl|postcode|postal|psc|sku|ean|isbn|phone|telefon|tel)\b/,
  lat: /^(lat|latitude|breite|breitengrad|latitud|zemepisna sirka|szerokosc)( .*)?$/, lon: /^(lon|lng|long|longitude|lange|langengrad|longitud|zemepisna delka|dlugosc)( .*)?$/,
  mean: /(average|\bavg|mean\b|durchschnitt|mittel|moyenne|promedio|prumer|srednia|price|preis|prix|precio|cena|temp|rate\b|quote\b|score|punkte|\bpoints|puntos|\bbody\b|punkty|rating|result|ergebnis|grade\b|\bnote\b|\bage\b|alter\b|\bedad|\bvek\b|\bwiek\b|percent|prozent|%|share|anteil|index\b|ratio|height|grosse|\bsize|weight|gewicht|speed|geschwindigkeit|humidity|feuchte|pressure|density|dichte|per |pro |\blevel|floor area|wohnflache|surface habitable|superficie util|podlahova plocha|powierzchnia mieszk|stand\b|bmi|\brent\b|miete|loyer|alquiler|najem|czynsz|salary|gehalt|\blohn|salaire|salario|\bplat\b|pensja|duration|dauer|hours per)/,
  share: /(share|anteil|percent|prozent|pourcent|porcent|procent|podil|udzial|%)/,
};
export const guessAgg = c => (c.additive ? 'sum' : 'mean');

function numeric(vals, name, tableDec, lang) {
  const parts = vals.map(v => (isMissing(v) ? null : typeof v === 'number' ? v : numberParts(v)));
  const n = vals.filter(v => !isMissing(v)).length, ok = parts.filter(p => p !== null).length;
  if (!n || ok < n * 0.85) return null;
  const nn = norm(name), strings = parts.filter(p => p && typeof p === 'object');
  if (RX.code.test(nn) || strings.filter(p => /^0\d/.test(p.digits)).length > ok * 0.1) return null;
  // Units must agree, or "3 apples, 4 pears" would become numbers.
  const units = new Map();
  for (const p of strings) if (p.unit) units.set(p.unit, (units.get(p.unit) || 0) + 1);
  if (units.size > 1) return null;
  const hints = strings.map(p => decimalHint(p.digits)), count = h => hints.filter(x => x === h).length;
  let dec = count('.') > count(',') ? '.' : count(',') ? ',' : null;
  if (!dec) {
    const open = strings.find((p, i) => hints[i] === '?');
    // Only values like 1,234: a table that writes decimals with a comma elsewhere decides, else it groups thousands.
    if (open) { const mark = open.digits.includes('.') ? '.' : ','; dec = tableDec === mark ? mark : mark === '.' ? ',' : '.'; } else dec = tableDec || (lang === 'en' ? '.' : ',');
  }
  const values = parts.map(p => (p === null ? null : typeof p === 'number' ? p : toNumber(p, dec)));
  if (values.filter(v => v !== null).length < n * 0.85) return null;
  const cur = strings.find(p => p.currency)?.currency || '';
  let unit = [...units.keys()][0] || '';
  // Units in the heading: "Weight (kg)", "Revenue in €", "Umsatz [EUR]".
  const h = /[([]\s*([^)\]]{1,12})\s*[)\]]\s*$/.exec(name) || /\bin\s+(€|\$|£|%|EUR|USD|CHF|PLN|CZK|Kč|zł|kg|km|°C|cm|mm|m|t|l|h|min|kWh|MWh|TWh)$/i.exec(name);
  let currency = cur;
  if (h && !unit && !cur) { const c = CURRENCIES[h[1].toLowerCase()]; if (c) currency = c; else if (/^(%|°[CF]|[a-zµ]{1,4}[²³]?|[kMGT]Wh|[a-z]+\/[a-z]+²?)$/i.test(h[1]) && !/^\d/.test(h[1])) unit = h[1]; }
  if (/\b[€$£]/.test(name) && !currency && !unit) currency = CURRENCIES[/[€$£]/.exec(name)[0]];
  if (!unit && !currency && /%$/.test(name.trim())) unit = '%';
  return { values, unit, currency, dec };
}

function dated(vals, name, lang) {
  const text = vals.map(v => (isMissing(v) ? null : String(v).trim()));
  const n = text.filter(v => v !== null).length;
  if (!n) return null;
  if (text.every(v => v === null || isYear(v))) {
    const u = new Set(text), ys = text.filter(Boolean).map(Number);
    if (RX.year.test(norm(name)) || (u.size > 1 && maxOf(ys) - minOf(ys) < 200 && ys.every((y, i) => !i || y >= ys[i - 1]) && maxOf(ys) <= new Date().getUTCFullYear() + 80 && u.size >= Math.min(3, n))) return { values: text.map(v => (v === null ? null : Date.UTC(+v, 0, 1))), grain: 'year' };
    return null;
  }
  // 13/04 proves day first, 04/13 month first; otherwise the reading that runs in order, then the language.
  let order = lang === 'en' ? 'mdy' : 'dmy';
  const slashes = text.map(v => v && /^(\d{1,2})[/-](\d{1,2})[/-]\d{2,4}/.exec(v)).filter(Boolean);
  if (slashes.some(m => +m[1] > 12)) order = 'dmy'; else if (slashes.some(m => +m[2] > 12)) order = 'mdy';
  else if (slashes.length > 2) {
    const run = o => { let last = -Infinity, up = 0; for (const v of text) { const d = v && parseDate(v, o); if (d) { up += d.t >= last; last = d.t; } } return up; };
    const a = run('dmy'), b = run('mdy');
    if (a !== b) order = a > b ? 'dmy' : 'mdy';
  }
  const parsed = text.map(v => (v === null ? null : parseDate(v, order)));
  if (parsed.filter(Boolean).length < n * 0.85) return null;
  const grains = parsed.filter(Boolean).map(p => p.g), order2 = ['year', 'quarter', 'month', 'week', 'day', 'time'];
  let grain = order2[maxOf(grains.map(g => order2.indexOf(g)))];
  const values = parsed.map(p => p && p.t);
  // Daily dates that always name the first of a month are months.
  if (grain === 'day' && n > 2) {
    const ds = values.filter(v => v !== null).map(v => new Date(v));
    if (ds.every(d => d.getUTCDate() === 1)) grain = new Set(ds.map(d => d.getUTCMonth())).size === 1 ? 'year' : 'month';
  }
  return { values, grain };
}

function ordinal(uniq) {
  if (uniq.length < 2 || uniq.length > 100) return null;
  for (const [kind, fn] of Object.entries(ORDINALS)) {
    const pos = uniq.map(fn);
    if (pos.every(p => p !== null) && (kind !== 'size' || uniq.length > 2) && (kind !== 'range' || new Set(pos).size === uniq.length)) return { kind, order: new Map(uniq.map((u, i) => [u, pos[i]])) };
  }
  return null;
}

/**
 * Types and parsed values for every column. A column with its own .type ('number', 'date', 'text') keeps it.
 * Rows marked .off are left out of the statistics and of every chart.
 */
export function profile(table, lang = 'en') {
  const rows = table.rows, keep = [];
  rows.forEach((r, i) => { if (!r.off) keep.push(i); });
  const raw = table.columns.map((_, i) => rows.map(r => r.c[i] ?? ''));
  // One table is written in one style, so clear cases decide for the unclear ones.
  let dots = 0, commas = 0;
  for (const col of raw) for (const v of col.slice(0, 400)) { const p = typeof v === 'string' && v && numberParts(v); if (p) { const h = decimalHint(p.digits); if (h === '.') dots++; else if (h === ',') commas++; } }
  const tableDec = dots === commas ? null : dots > commas ? '.' : ',';
  const cols = table.columns.map((def, i) => {
    const vals = raw[i], c = { i, name: def.name, forced: def.type || null, type: 'text', role: 'category', unit: '', currency: '', additive: false };
    const want = def.type;
    let r = null;
    const active = keep.map(k => vals[k]);
    if ((!want || want === 'date') && (r = dated(active, def.name, lang))) {
      const all = active.length === vals.length ? r.values : null;
      c.type = 'date'; c.grain = r.grain; c.values = all || spread(r.values, keep, vals.length); c.role = 'date';
    } else if ((!want || want === 'number') && (r = numeric(active, def.name, tableDec, lang))) {
      c.type = 'number'; c.values = active.length === vals.length ? r.values : spread(r.values, keep, vals.length);
      c.unit = r.unit || (def.percent ? '%' : ''); c.currency = r.currency || def.currency || '';
    } else if (want === 'number') { c.type = 'number'; const f = vals.map(v => (typeof v === 'number' ? v : (p => (p ? toNumber(p, tableDec || '.') : null))(isMissing(v) ? null : numberParts(v)))); c.values = f; } else if (want === 'date') { c.type = 'date'; c.grain = 'day'; c.role = 'date'; c.values = vals.map(v => parseDate(v)?.t ?? null); } else c.values = vals.map(v => (isMissing(v) ? null : String(v)));
    const live = keep.map(k => c.values[k]).filter(v => v !== null);
    c.count = live.length; c.missing = keep.length - live.length;
    const uniq = [...new Set(live)];
    c.distinct = uniq.length;
    if (c.type === 'number') {
      c.min = Infinity; c.max = -Infinity; c.sum = 0; c.int = true;
      for (const v of live) { if (v < c.min) c.min = v; if (v > c.max) c.max = v; c.sum += v; if (!Number.isInteger(v)) c.int = false; }
      const nn = norm(def.name);
      c.role = 'amount';
      c.additive = !RX.mean.test(nn) && c.unit !== '%' && !/^°|^km\/h$|^%/.test(c.unit);
      const step = c.int && c.distinct === c.count && c.count > 4 && live.every((v, k) => !k || v === live[k - 1] + 1);
      if (RX.lat.test(nn) && c.min >= -90 && c.max <= 90) { c.role = 'lat'; c.additive = false; }
      else if (RX.lon.test(nn) && c.min >= -180 && c.max <= 180) { c.role = 'lon'; c.additive = false; }
      else if (step && (RX.id.test(nn) || i === 0 && live[0] <= 1) || RX.id.test(nn) && c.int && c.distinct === c.count && c.count > 4) { c.role = 'id'; c.additive = false; }
      else if ((c.unit === '%' || RX.share.test(nn)) && c.min >= 0 && c.count > 1) {
        c.role = 'share';
        if (!c.unit && c.max <= 1 && Math.abs(c.sum - 1) < 0.03) c.fraction = true;
        c.whole = Math.abs(c.sum - 100) < 2.5 || !!c.fraction;
      }
      if (c.role === 'amount' && c.int && c.distinct <= 7 && c.count > 30 && c.min >= 0 && c.max <= 10) c.scale = true;       // 1 to 5 stars
    } else if (c.type === 'date') {
      c.min = live.length ? live.reduce((a, b) => Math.min(a, b), Infinity) : null; c.max = live.length ? live.reduce((a, b) => Math.max(a, b), -Infinity) : null;
      c.sorted = live.every((v, k) => !k || v >= live[k - 1]);
    } else {
      const o = ordinal(uniq);
      if (o) c.ordinal = o;
      const len = live.reduce((s, v) => s + v.length, 0) / (live.length || 1);
      c.role = !live.length ? 'empty' : len > 45 && c.distinct > 8 ? 'text' : c.distinct === c.count && c.count > 1 ? 'label' : 'category';
      if (c.distinct > 60 && c.distinct > c.count * 0.9 && !o) c.role = c.distinct > 400 ? 'text' : 'label';
    }
    return c;
  });
  return { cols, keep, n: keep.length, rows };
}
function spread(values, keep, n) { const out = new Array(n).fill(null); keep.forEach((k, i) => { out[k] = values[i]; }); return out; }
