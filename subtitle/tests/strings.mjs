// Every English text of this app, read out of the sources. Used by i18n.mjs, and on its own to print what a language lacks:
// node tests/strings.mjs [lang]
import fs from 'node:fs';
const js = new URL('../js/', import.meta.url), read = f => fs.readFileSync(new URL(f, js), 'utf8');
const Q = `(?:'((?:[^'\\\\\\n]|\\\\.)+)'|"((?:[^"\\\\\\n]|\\\\.)+)")`;
/** Texts that are the same in every language. */
const SAME = /^(SRT|MP4|WebM|[a-z-]+|[\d.×:]+|#|UTF-8|\{.*\}|\W+)$/;
/** Words in the sources that nobody sees: keys, fonts, names of fields and errors. */
const NOT = /^(Mod\+|Name, Fontname, |Alt\+|Arrow|Key[A-Z]|Bracket|(Abort|Ctrl|Shift|Insert|Enter|Escape|Esc|Space|Backspace|Layer|Name|Effect|Default|Margin[LRV]|VideoEncoder|Translator|Arial|AbortError|XML|LibreCaslon|SpaceMono|BebasNeue|PermanentMarker|SpecialElite|PressStart2P|ComicNeue|Subtitle Studio|Inter|Poppins|Anton|Bebas Neue|Comic Neue|Bangers|Permanent Marker|Libre Caslon|Righteous|Special Elite|Space Mono|Press Start 2P|chevronLeft|chevronRight)$)|serif|monospace|cursive|žłš/;

export function strings() {
  const out = new Set(), add = s => { s = s?.replace(/\\(.)/g, '$1'); if (s && /[A-Za-z]/.test(s) && !SAME.test(s) && !NOT.test(s)) out.add(s); };
  for (const f of fs.readdirSync(js)) {
    if (!f.endsWith('.js') || /^(i18n|samples-|icons|ui|recent)/.test(f)) continue;
    const src = read(f);
    for (const re of [`\\bt\\(${Q}`, `\\bt\\([^'"()]*\\? ${Q} : ${Q}`, `\\.change\\(${Q}`, `\\b(?:label|desc|title|tip|hint|text|note|placeholder):\\s*${Q}`, `'(?:data-tip|aria-label)':\\s*${Q}`, `\\b(?:field|section|toggle|work|num|check|row|btn|OK|ib|tb|act|head)\\(${Q}`, `new Error\\(${Q}`, `\\bwarn(?:ings\\.push|ings\\.add|)\\(${Q}`])
      for (const m of src.matchAll(new RegExp(re, 'g'))) m.slice(1).forEach(add);
    // Any other text that starts like a sentence
    for (const m of src.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '').matchAll(/'((?:[^'\\\n]|\\.)+)'/g)) if (/^[A-Z][a-z]/.test(m[1])) add(m[1]);
    // Lists of [key, 'Label', …]
    for (const m of src.matchAll(new RegExp(`\\[(?:'[^']*'|\\d+|[a-z.]+), ${Q}`, 'g'))) m.slice(1).filter(s => /^[A-Z]/.test(s || '')).forEach(add);
  }
  // The shared parts that speak with this editor's table
  for (const f of ['ui', 'unsaved', 'speech']) for (const m of read(`../../shared/${f}.js`).matchAll(new RegExp(`(?:\\bt\\(|'data-tip': )${Q}`, 'g'))) m.slice(1).forEach(add);
  return out;
}
if (process.argv[1]?.endsWith('strings.mjs')) {
  const all = [...strings()], lang = process.argv[2];
  if (!lang) console.log(all.join('\n'));
  else { const own = (await import(new URL(`i18n-${lang}.js`, js))).default, shared = (await import(new URL(`../../shared/i18n-${lang}.js`, js)).catch(() => ({ default: {} }))).default; console.log(all.filter(s => !(s in own) && !(s in shared)).join('\n')); }
}
