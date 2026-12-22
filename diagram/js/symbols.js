// symbols.js
// The icon library: a Phosphor subset for diagrams (fill weight, MIT) on a 256 × 256 grid.

import { symbols } from './lib.js';

export async function allSymbols() {
  try { return await symbols(); } catch (err) { console.warn('Icon library', err); return []; }
}
export async function symbolsByName(names) {
  const map = new Map((await allSymbols()).map(s => [s.n, s]));
  return Object.fromEntries(names.map(n => [n, map.get(n)]));
}
export function searchSymbols(list, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.map(s => {
    let score = 0;
    for (const w of words) { const q = s.n === w ? 10 : s.n.startsWith(w) ? 6 : s.n.includes(w) ? 4 : s.k.includes(w) ? 2 : 0; if (!q) return null; score += q; }
    return { s, score };
  }).filter(Boolean).sort((a, b) => b.score - a.score).map(x => x.s);
}
