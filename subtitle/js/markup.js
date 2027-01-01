// markup.js
// Formatting inside a subtitle. The text is kept as the file has it: <i>, <b>, <u>, <font color> (SRT),
// <v Name>, <c.class> and time stamps (WebVTT) and {\i1}, {\an8} … (ASS). Nothing is lost by opening a file;
// each format gets what it understands when it is written. No DOM access.

const TAG = /<\/?(?:i|b|u|s|em|strong|font|c|v|lang|ruby|rt)(?:[\s.][^<>]*)?>|<(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}>|\{\\[^{}]*\}/gi;
const COLOURS = { white: 'ffffff', black: '000000', red: 'ff0000', green: '008000', lime: '00ff00', blue: '0000ff', yellow: 'ffff00', cyan: '00ffff', aqua: '00ffff', magenta: 'ff00ff', fuchsia: 'ff00ff', orange: 'ffa500', gray: '808080', grey: '808080', pink: 'ffc0cb' };

/** '01:02:03.5', '2:03,500' → milliseconds, NaN when it is no time. */
export function parseTime(s) {
  const m = /^\s*(?:(\d+):)?(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?\s*$/.exec(s);
  if (!m) return NaN;
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +(m[4] || '0').padEnd(3, '0');
}
const two = n => String(n).padStart(2, '0');
/** Milliseconds → '00:01:02,345'. digits: of the fraction; hours: false leaves them out while they are zero. */
export function stamp(ms, { sep = '.', digits = 3, hours = true, hourDigits = 2 } = {}) {
  const unit = 10 ** (3 - digits), v = Math.round(Math.max(0, ms) / unit) * unit;
  const h = Math.floor(v / 3600000), m = Math.floor(v / 60000) % 60, s = Math.floor(v / 1000) % 60, f = String(Math.floor(v % 1000 / unit)).padStart(digits, '0');
  return `${hours || h ? `${String(h).padStart(hourDigits, '0')}:` : ''}${two(m)}:${two(s)}${digits ? sep + f : ''}`;
}

/** The text split into { text } and { tag } pieces. */
export function pieces(s) {
  const out = []; let at = 0;
  for (const m of s.matchAll(TAG)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push({ tag: m[0] }); at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out;
}
const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&nbsp;/g, '\u00a0').replace(/&(?:lrm|rlm);/g, '');

/** Only the words. */
export const plain = s => unescape(s.replace(TAG, '').replace(/\\N/g, '\n'));
export const hasTags = s => { TAG.lastIndex = 0; return TAG.test(s); };
/** The name in front of a line, from <v Name>. */
export const voice = s => /<v[. ]([^>]*)>/i.exec(s)?.[1].trim() || '';

/** What an ASS block such as {\i1\an8} says: [['i', '1'], ['an', '8']]. */
const overrides = tag => [...tag.slice(1, -1).matchAll(/\\(an|[ibus](?=\d)|1?c(?=&)|k[fo]?(?=\d)|pos|[a-z]+)\(?([^\\)]*)\)?/gi)].map(m => [m[1].toLowerCase(), m[2]]);
const cssColour = v => { const s = String(v || '').replace(/["'\s]/g, '').toLowerCase(), h = COLOURS[s] || s.replace('#', ''); return /^[0-9a-f]{6}$/.test(h) ? `#${h}` : /^[0-9a-f]{3}$/.test(h) ? `#${[...h].map(c => c + c).join('')}` : ''; };
const assColour = v => { const m = /&H([0-9a-f]{1,8})&?/i.exec(v); if (!m) return ''; const h = m[1].padStart(6, '0').slice(-6); return `#${h.slice(4)}${h.slice(2, 4)}${h.slice(0, 2)}`.toLowerCase(); };

/** Styled runs for drawing: [{ text, i, b, u, colour, at }]; at = the word's own time in ms, when the file has one. */
export function runs(s, start = 0) {
  const out = [], on = { i: 0, b: 0, u: 0 }, colours = [];
  let colour = '', at = null, k = 0;
  for (const p of pieces(s.replace(/\\N/g, '\n'))) {
    if (p.text != null) { out.push({ text: unescape(p.text), i: on.i > 0, b: on.b > 0, u: on.u > 0, colour: colours.at(-1) || colour, at }); continue; }
    if (p.tag[0] === '{') {
      for (const [n, v] of overrides(p.tag)) {
        if (n === 'i' || n === 'b' || n === 'u') on[n] = v === '0' ? 0 : 1;
        else if (n === 'c' || n === '1c') colour = assColour(v);
        else if (n === 'r') { on.i = on.b = on.u = 0; colour = ''; }
        else if (/^k[fo]?$/.test(n)) { at = start + k; k += +v * 10; }
      }
      continue;
    }
    const m = /^<(\/?)([a-z]+|[\d:.,]+)([^>]*)>$/i.exec(p.tag), name = m[2].toLowerCase(), d = m[1] ? -1 : 1;
    if (/^\d/.test(name)) at = parseTime(name);
    else if (name === 'i' || name === 'em') on.i = Math.max(0, on.i + d);
    else if (name === 'b' || name === 'strong') on.b = Math.max(0, on.b + d);
    else if (name === 'u') on.u = Math.max(0, on.u + d);
    else if (name === 'font') { if (d > 0) colours.push(cssColour(/color\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(m[3])?.[1])); else colours.pop(); }
  }
  return out;
}

/** The nine places like on a number pad: 2 = bottom centre, 8 = top centre. */
export function anchorOf(cue) {
  const m = /\{[^{}]*\\an([1-9])/.exec(cue.text);
  if (m) return +m[1];
  const line = /(?:^|\s)line:(-?[\d.]+)(%?)/.exec(cue.set || '')?.slice(1);
  const col = { start: 1, left: 1, end: 3, right: 3 }[/(?:^|\s)align:(\w+)/.exec(cue.set || '')?.[1]] || 2;
  const row = !line ? 0 : line[1] ? (line[0] < 34 ? 6 : line[0] < 67 ? 3 : 0) : +line[0] >= 0 && +line[0] < 6 ? 6 : 0;
  return row + col;
}
export function setAnchor(cue, n) {
  let text = cue.text.replace(/\\an[1-9]/g, '').replace(/\{\}/g, '');
  const set = (cue.set || '').split(/\s+/).filter(x => x && !/^(line|align|position):/.test(x)).join(' ');
  if (n !== 2) text = `{\\an${n}}${text}`;
  return { ...cue, text, set };
}

/** Put <tag> around the whole text, or take it away when it is there already. */
export function toggleTag(text, tag) {
  const lead = /^(?:\{\\an[1-9]\})?/.exec(text)[0], body = text.slice(lead.length);
  const open = `<${tag}>`, close = `</${tag}>`;
  if (isOn(text, tag)) return lead + body.replace(new RegExp(`</?${tag}>`, 'gi'), '').replace(new RegExp(`\\{\\\\${tag}[01]\\}`, 'g'), '');
  return `${lead}${open}${body.replace(new RegExp(`</?${tag}>`, 'gi'), '')}${close}`;
}
/** Every word carries the format. */
export const isOn = (text, tag) => { const r = runs(text).filter(x => x.text.trim()); return r.length > 0 && r.every(x => x[tag]); };

/** The same text in the markup of another format: 'srt' | 'vtt' | 'ass' | 'html' (TTML) | 'plain'. */
export function convert(s, to) {
  if (to === 'plain') return plain(s);
  const open = [];          // tags that ASS switched on and that still need closing
  const sw = (tag, on) => { if (on) { open.push(tag); return to === 'ass' ? `{\\${tag}1}` : `<${tag}>`; } if (to === 'ass') return `{\\${tag}0}`; const i = open.lastIndexOf(tag); if (i < 0) return ''; open.splice(i, 1); return `</${tag}>`; };
  let out = pieces(s.replace(/\\N/g, '\n')).map(p => {
    if (p.text != null) return to === 'vtt' ? p.text.replace(/&(?!(?:amp|lt|gt|nbsp|lrm|rlm|#\d+);)/g, '&amp;').replace(/<(?=[a-z/])/gi, '&lt;') : to === 'html' ? p.text : unescape(p.text);
    const tag = p.tag;
    if (tag[0] === '{') {
      if (to === 'ass') return tag;
      return overrides(tag).map(([n, v]) => (/^[ibu]$/.test(n) ? sw(n, v !== '0') : n === 'an' && to === 'srt' && v !== '2' ? `{\\an${v}}` : '')).join('');
    }
    const m = /^<(\/?)([a-z]+|[\d:.,]+)/i.exec(tag), name = { em: 'i', strong: 'b' }[m[2].toLowerCase()] || m[2].toLowerCase();
    if (/^[ibu]$/.test(name)) return to === 'ass' ? `{\\${name}${m[1] ? 0 : 1}}` : `<${m[1]}${name}>`;
    if (name === 'font') {
      if (to === 'srt') return tag;
      if (to !== 'ass') return '';
      const c = cssColour(/color\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(tag)?.[1]);
      return m[1] ? '{\\c}' : c ? `{\\c&H${c.slice(5)}${c.slice(3, 5)}${c.slice(1, 3)}&}`.toUpperCase().replace('\\C', '\\c') : '';
    }
    return to === 'vtt' ? tag : '';
  }).join('');
  if (to !== 'ass') while (open.length) out += `</${open.pop()}>`;
  return to === 'ass' ? out.replace(/\n/g, '\\N') : out;
}

/** Time stamps inside the text move with the subtitle. */
export const moveStamps = (text, fn) => (/<\d/.test(text) ? text.replace(/<((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})>/g, (_, x) => `<${stamp(fn(parseTime(x)))}>`) : text);
