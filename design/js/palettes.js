// palettes.js
// Colour sets and font pairs for the whole design, and fitting a design to them.

import { lum } from './paint.js';

export const PALETTES = [
  ['Sunset', ['#3a2d6b', '#e0567a', '#ff9e6d', '#fff3cf']], ['Forest', ['#1f3d2b', '#5c8a57', '#d9b25f', '#f4f1e3']], ['Ocean', ['#0b3954', '#087e8b', '#bfd7ea', '#ff5a5f']], ['Terracotta', ['#3d2b23', '#b65c3a', '#e9b384', '#f6ebdd']],
  ['Candy', ['#5f3dc4', '#f15bb5', '#fee440', '#ffffff']], ['Mint', ['#053b3a', '#00a896', '#9ff0d8', '#f7fff9']], ['Night', ['#0d1321', '#3e5c9a', '#f0b429', '#f5f3eb']], ['Berry', ['#2b1025', '#8e2a5b', '#e56b8a', '#fde8ec']],
  ['Black and white', ['#111111', '#5c5c62', '#c9c9cf', '#ffffff']], ['Traffic', ['#111111', '#e63946', '#ffd60a', '#ffffff']], ['Lavender', ['#3c3163', '#8d80c9', '#d8cdf2', '#fbf9ff']], ['Citrus', ['#26421b', '#7cb518', '#fbb13c', '#fffbe6']],
  ['Sky', ['#12355b', '#2f80ed', '#a8d4ff', '#ffffff']], ['Rose gold', ['#4a2c2a', '#b76e79', '#e8c4b8', '#fff8f4']], ['Retro', ['#2e282a', '#e4572e', '#17bebb', '#ffc914', '#f4efe6']], ['Gold', ['#14213d', '#7a6a3a', '#d4af37', '#faf6ea']],
  ['Neon', ['#12082b', '#7b2ff7', '#39ff88', '#ffffff']], ['Coffee', ['#2b1a12', '#7b4b2a', '#c99a6b', '#f6eadb']], ['Spring', ['#3d5245', '#84a98c', '#f7a8b8', '#fff7f0']], ['Brick', ['#33150f', '#a63a24', '#f08a4b', '#fbe9dc']],
];

export const PAIRS = [
  ['Poppins', 'Poppins'], ['Anton', 'Montserrat'], ['Playfair Display', 'Montserrat'], ['DM Serif Display', 'Outfit'], ['Syne', 'Outfit'], ['Archivo Black', 'Work Sans'], ['Great Vibes', 'Cormorant Garamond'], ['Bebas Neue', 'Space Grotesk'],
  ['Fraunces', 'Inter'], ['Baloo 2', 'Nunito'], ['Abril Fatface', 'Josefin Sans'], ['Unbounded', 'Space Grotesk'], ['Shrikhand', 'Outfit'], ['Oswald', 'Work Sans'], ['Pacifico', 'Nunito'], ['Cinzel', 'Lora'], ['Yeseva One', 'Josefin Sans'], ['Amatic SC', 'Patrick Hand'],
];

/** Old colour → new colour. Dark colours stay dark and light ones light, so text stays readable. */
export function fitPalette(old, next) {
  const from = [...new Set(old.map(c => c.toLowerCase()))].sort((a, b) => lum(a) - lum(b)), to = [...next].sort((a, b) => lum(a) - lum(b)), map = {};
  from.forEach((c, i) => { map[c] = to[from.length < 2 ? 0 : Math.round(i * (to.length - 1) / (from.length - 1))]; });
  return map;
}
/** The colours a design is made of: its palette, or the ones used most. */
export const mainColors = doc => { const used = new Set(doc.colors()), p = doc.palette.filter(c => used.has(c.toLowerCase())); return p.length > 1 ? p : doc.colors().slice(0, 5); };
