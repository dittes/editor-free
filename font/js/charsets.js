// charsets.js
// Character sets for new fonts, categories for the overview, and names for characters.

const range = (a, b) => { const o = []; for (let c = a; c <= b; c++) o.push(c); return o; };
const cps = s => [...s].map(c => c.codePointAt(0));

export const MARKS = cps('\u0300\u0301\u0302\u0303\u0304\u0306\u0307\u0308\u030a\u030b\u030c\u0326\u0327\u0328');
const BASIC = range(0x20, 0x7e);
const TYPO = cps('\u00a0–—‘’‚“”„‹›«»•…€£¥§©®™°·¡¿');
const WEST = [...range(0xa1, 0xac), ...range(0xae, 0xff), ...cps('ŒœŸıſẞ')];
const CENTRAL = cps('ĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİĴĵĶķĸĹĺĻļĽľĿŀŁłŃńŅņŇňŉŊŋŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŹźŻżŽžȘșȚțȷ');
const LOGIC = cps('−×÷≠≤≥±≈∞√∂∑∏∫µπΩ◊⁄‰¹²³¼½¾†‡¶ˆ˜˘˙˚˛˝ˇ');
const ARROWS = cps('←↑→↓↔↕↖↗↘↙■□▪▲△▶▼◀○●★☆♠♣♥♦✓✗');

/** [id, label, code points] */
export const CHARSETS = [
  ['basic', 'Basic letters', BASIC, 'A–Z, a–z, digits and punctuation'],
  ['typo', 'Typographic punctuation', TYPO, 'Dashes, quotes, €, £, ©, …'],
  ['west', 'Western European', [...WEST, ...MARKS], 'ÄÖÜß, àéîñø and accents'],
  ['central', 'Central European', [...CENTRAL, ...MARKS], 'ąčęłńřšžů, őű, ğş and more'],
  ['greek', 'Greek', [...range(0x384, 0x38a), 0x38c, ...range(0x38e, 0x3a1), ...range(0x3a3, 0x3ce)], 'Α–Ω, α–ω'],
  ['cyrillic', 'Cyrillic', [...range(0x400, 0x45f), 0x490, 0x491], 'А–Я, а–я'],
  ['math', 'Math and symbols', LOGIC, '± ≤ ≥ ∞ √ ½ ‰'],
  ['shapes', 'Arrows and shapes', ARROWS, '← → ■ ● ★ ✓'],
];

export const SETS_FOR_SUBSET = {
  basic: [...BASIC, 0xa0],
  latin: [...new Set([...BASIC, ...range(0xa0, 0xff), 0x131, 0x152, 0x153, 0x178, 0x2c6, 0x2da, 0x2dc, ...range(0x2000, 0x206f), 0x20ac, 0x2122, 0x2212])],
  latinExt: [...new Set([...BASIC, ...range(0xa0, 0x24f), ...range(0x2b0, 0x2ff), ...range(0x300, 0x36f), ...range(0x1e00, 0x1eff), ...range(0x2000, 0x206f), ...range(0x20a0, 0x20cf), 0x2122, 0x2212, ...range(0xfb00, 0xfb06)])],
};

const has = (g, re) => g.unicodes.some(u => re.test(String.fromCodePoint(u)));
const accented = u => { const s = String.fromCodePoint(u); return /\p{L}/u.test(s) && s.normalize('NFD') !== s; };

/** Overview categories: [id, label, icon, test(glyph, doc)] */
export const CATEGORIES = [
  ['all', 'All characters', 'grid', () => true],
  ['upper', 'Uppercase', 'caseUpper', g => has(g, /\p{Lu}/u)],
  ['lower', 'Lowercase', 'caseLower', g => has(g, /\p{Ll}/u)],
  ['accents', 'Accented letters', 'accent', g => g.unicodes.some(accented)],
  ['digits', 'Digits and fractions', 'hash', g => has(g, /\p{N}/u)],
  ['punct', 'Punctuation', 'quote', g => has(g, /[\p{P}\p{Z}]/u)],
  ['symbols', 'Symbols and currency', 'symbolCat', g => has(g, /\p{S}/u)],
  ['marks', 'Accent marks', 'markCat', g => has(g, /[\p{M}\p{Lm}\p{Sk}]/u)],
  ['nocode', 'Without a code point', 'ligature', g => !g.unicodes.length],
];
export const STATUS = [
  ['empty', 'Still empty', 'emptyCat', (g, d) => d.isEmpty(g) && !g.unicodes.some(u => /[\p{Z}\p{Cc}\p{Cf}]/u.test(String.fromCodePoint(u)))],
  ['changed', 'Changed', 'editText', (g, d) => (d.source ? g !== d.source.glyphs[g.id] && (g.src === null || g.width !== d.source.advances[g.id] || g.unicodes !== d.source.glyphs[g.id]?.unicodes || g.name !== d.source.glyphs[g.id]?.name) : !d.isEmpty(g))],
];

// Unicode blocks that fonts commonly cover (names stay in English, as in the standard).
export const BLOCKS = [
  [0x0, 0x7f, 'Basic Latin'], [0x80, 0xff, 'Latin-1 Supplement'], [0x100, 0x17f, 'Latin Extended-A'], [0x180, 0x24f, 'Latin Extended-B'], [0x250, 0x2af, 'IPA Extensions'], [0x2b0, 0x2ff, 'Spacing Modifier Letters'], [0x300, 0x36f, 'Combining Diacritical Marks'], [0x370, 0x3ff, 'Greek and Coptic'], [0x400, 0x52f, 'Cyrillic'], [0x530, 0x58f, 'Armenian'], [0x590, 0x5ff, 'Hebrew'], [0x600, 0x6ff, 'Arabic'], [0x900, 0x97f, 'Devanagari'], [0xe00, 0xe7f, 'Thai'], [0x10a0, 0x10ff, 'Georgian'], [0x1e00, 0x1eff, 'Latin Extended Additional'], [0x1f00, 0x1fff, 'Greek Extended'], [0x2000, 0x206f, 'General Punctuation'], [0x2070, 0x209f, 'Superscripts and Subscripts'], [0x20a0, 0x20cf, 'Currency Symbols'], [0x2100, 0x214f, 'Letterlike Symbols'], [0x2150, 0x218f, 'Number Forms'], [0x2190, 0x21ff, 'Arrows'], [0x2200, 0x22ff, 'Mathematical Operators'], [0x2300, 0x23ff, 'Miscellaneous Technical'], [0x2460, 0x24ff, 'Enclosed Alphanumerics'], [0x2500, 0x257f, 'Box Drawing'], [0x2580, 0x259f, 'Block Elements'], [0x25a0, 0x25ff, 'Geometric Shapes'], [0x2600, 0x26ff, 'Miscellaneous Symbols'], [0x2700, 0x27bf, 'Dingbats'], [0x2800, 0x28ff, 'Braille Patterns'], [0x3040, 0x309f, 'Hiragana'], [0x30a0, 0x30ff, 'Katakana'], [0x4e00, 0x9fff, 'CJK Unified Ideographs'], [0xac00, 0xd7af, 'Hangul Syllables'], [0xe000, 0xf8ff, 'Private Use Area'], [0xfb00, 0xfb4f, 'Alphabetic Presentation Forms'], [0x1f300, 0x1faff, 'Emoji and Pictographs'],
];

export const hex = u => `U+${u.toString(16).toUpperCase().padStart(4, '0')}`;
/** Parse "A", "U+00E4", "0x41", "e4 e5" … into code points. */
export function parseCodes(text) {
  const out = [];
  for (const w of String(text).trim().split(/[\s,;]+/).filter(Boolean)) {
    const m = /^(?:U\+|0x|\\u)([0-9a-f]{1,6})$/i.exec(w) || (/^[0-9a-f]{4,6}$/i.test(w) ? [0, w] : null);
    if (m) { const v = parseInt(m[1], 16); if (v <= 0x10ffff) out.push(v); } else out.push(...cps(w));
  }
  return [...new Set(out)];
}
