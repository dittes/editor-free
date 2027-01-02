// fonts.js
// The bundled fonts, fonts added by the user, and reading them with opentype.js. Text is always drawn as glyph
// outlines, so the screen, pictures, SVG and PDF show exactly the same letters.

import { opentype, fontUrl } from './lib.js';
import { emit } from './store.js';

// family: [group, weights ('i' = italic)]. Files come from tests/get_fonts.py and cover all six languages.
const LIST = {
  'Inter': ['sans', '400 400i 600 800'], 'Poppins': ['sans', '400 400i 600 800'], 'Montserrat': ['sans', '400 600 900'], 'Outfit': ['sans', '300 500 800'],
  'Work Sans': ['sans', '400 400i 700'], 'Nunito': ['sans', '400 700 900'], 'Josefin Sans': ['sans', '300 600'], 'Space Grotesk': ['sans', '400 700'], 'Syne': ['sans', '500 800'],
  'Anton': ['display', '400'], 'Bebas Neue': ['display', '400'], 'Oswald': ['display', '400 700'], 'Archivo Black': ['display', '400'], 'Unbounded': ['display', '400 800'], 'Bungee': ['display', '400'],
  'Righteous': ['display', '400'], 'Limelight': ['display', '400'], 'Monoton': ['display', '400'], 'Shrikhand': ['display', '400'], 'Baloo 2': ['display', '500 800'], 'Grandstander': ['display', '800'],
  'Playfair Display': ['serif', '400 400i 700 900'], 'DM Serif Display': ['serif', '400 400i'], 'Cormorant Garamond': ['serif', '400 400i 600'], 'Fraunces': ['serif', '400 400i 700 900'], 'Lora': ['serif', '400 400i 700'],
  'Cinzel': ['serif', '400 700'], 'Yeseva One': ['serif', '400'], 'Abril Fatface': ['serif', '400'], 'Alfa Slab One': ['serif', '400'],
  'Great Vibes': ['script', '400'], 'Allura': ['script', '400'], 'Parisienne': ['script', '400'], 'Dancing Script': ['script', '700'], 'Pacifico': ['script', '400'], 'Kaushan Script': ['script', '400'],
  'Caveat': ['script', '400 700'], 'Patrick Hand': ['script', '400'], 'Amatic SC': ['script', '700'], 'Space Mono': ['mono', '400 700'],
};
export const GROUPS = [['sans', 'Clean'], ['display', 'Loud'], ['serif', 'Classic'], ['script', 'Handwriting'], ['mono', 'Typewriter']];
export const FAMILIES = Object.entries(LIST).map(([name, [group, styles]]) => ({
  name, group, styles: styles.split(' ').map(s => ({ wt: parseInt(s), it: s.endsWith('i'), url: fontUrl(`${name.replace(/ /g, '')}-${s}.ttf`) })),
}));
export const WEIGHTS = { 300: 'Thin', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Heavy' };
const own = new Map();          // family → { name, group: 'own', styles: [{ wt, it, bytes }] }

export const family = name => FAMILIES.find(f => f.name === name) || own.get(name) || FAMILIES[0];
export const ownFonts = () => [...own.values()];
/** The closest cut of a family. */
export function style(name, wt = 400, it = false) {
  const f = family(name);
  return f.styles.reduce((best, s) => { const d = q => Math.abs(q.wt - wt) + (q.it === !!it ? 0 : 1000); return d(s) < d(best) ? s : best; }, f.styles[0]);
}
const keyOf = (name, s) => `${family(name).name}|${s.wt}${s.it ? 'i' : ''}`;
export const cssName = (name, wt, it) => `ds ${keyOf(name, style(name, wt, it)).replace('|', ' ')}`;

const loaded = new Map(), pending = new Map();
export let version = 0;         // rises with every font that arrives, so cached outlines are rebuilt
let timer = 0;

export function load(name, wt, it) {
  const s = style(name, wt, it), key = keyOf(name, s);
  if (loaded.has(key)) return Promise.resolve(loaded.get(key));
  if (!pending.has(key)) pending.set(key, (async () => {
    const [ot, buf] = await Promise.all([opentype(), s.bytes ? s.bytes.slice().buffer : fetch(s.url).then(r => { if (!r.ok) throw new Error(`Font ${key}`); return r.arrayBuffer(); })]);
    const font = ot.parse(buf);
    loaded.set(key, font);
    version++;
    new FontFace(cssName(name, wt, it), buf.slice(0)).load().then(f => document.fonts.add(f)).catch(() => {});    // for typing and the font list
    clearTimeout(timer);
    timer = setTimeout(() => emit('fonts'), 0);
    return font;
  })().catch(err => { pending.delete(key); throw err; }));
  return pending.get(key);
}
/** The parsed font, or null while it is still loading (an event 'fonts' follows). */
export function get(name, wt, it) {
  const f = loaded.get(keyOf(name, style(name, wt, it)));
  if (!f) load(name, wt, it).catch(err => console.info('font', err));
  return f || null;
}
export const loadFor = objects => Promise.all(objects.filter(o => o.font).map(o => load(o.font, o.wt, o.it).catch(() => null)));

/** Adds a font file of the user. Returns its family name. */
export async function addOwn(bytes) {
  const font = (await opentype()).parse(bytes.slice().buffer), n = font.names, pick = k => { const v = n[k] || n.windows?.[k] || n.macintosh?.[k]; return v?.en || Object.values(v || {})[0]; };
  let name = pick('preferredFamily') || pick('fontFamily') || 'My font';
  if (LIST[name]) name = `${name} 2`;
  const sub = `${pick('preferredSubfamily') || pick('fontSubfamily') || ''}`, wt = font.tables.os2?.usWeightClass || 400, it = /italic|oblique/i.test(sub);
  const f = own.get(name) || { name, group: 'own', styles: [] };
  f.styles = [...f.styles.filter(s => s.wt !== wt || s.it !== it), { wt, it, bytes }];
  own.set(name, f);
  for (const m of [loaded, pending]) m.delete(`${name}|${wt}${it ? 'i' : ''}`);
  version++;
  await load(name, wt, it);
  return name;
}

// Characters a font does not have (emoji, Greek, Arabic …) are drawn with the computer's own fonts
const measure = document.createElement('canvas').getContext('2d');
export function systemWidth(text, size, wt, it) { measure.font = systemFont(100, wt, it); return measure.measureText(text).width * size / 100; }
export const systemFont = (size, wt = 400, it = false) => `${it ? 'italic ' : ''}${wt} ${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
