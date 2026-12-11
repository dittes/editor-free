// symbols.js
// The symbol library: geometric marks drawn here plus the bundled Phosphor
// icon set (fill weight, MIT). All symbols use a 256 × 256 grid.

import { symbols as loadPhosphor } from './lib.js';

const r = n => Math.round(n * 100) / 100;
const poly = (pts, reverse = false) => { const p = reverse ? [...pts].reverse() : pts; return p.map((q, i) => `${i ? 'L' : 'M'}${r(q[0])} ${r(q[1])}`).join('') + 'Z'; };
const ngon = (n, rad, rot = -90, cx = 128, cy = 128) => Array.from({ length: n }, (_, i) => {
  const a = ((rot + (i * 360) / n) * Math.PI) / 180;
  return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
});
const starPts = (n, ro, ri, rot = -90) => Array.from({ length: n * 2 }, (_, i) => {
  const a = ((rot + (i * 180) / n) * Math.PI) / 180, rr = i % 2 ? ri : ro;
  return [128 + rr * Math.cos(a), 128 + rr * Math.sin(a)];
});
const circle = (cx, cy, rad, ccw = false) => `M${r(cx - rad)} ${r(cy)}A${r(rad)} ${r(rad)} 0 1 ${ccw ? 0 : 1} ${r(cx + rad)} ${r(cy)}A${r(rad)} ${r(rad)} 0 1 ${ccw ? 0 : 1} ${r(cx - rad)} ${r(cy)}Z`;

// Geometric marks. e = even-odd fill (rings and outlines).
const GEO = [
  ['ring', 'circle outline round', circle(128, 128, 112) + circle(128, 128, 82, true)],
  ['ring-thin', 'circle outline round line', circle(128, 128, 112) + circle(128, 128, 98, true)],
  ['double-ring', 'circle outline concentric', circle(128, 128, 116) + circle(128, 128, 104, true) + circle(128, 128, 92) + circle(128, 128, 80, true)],
  ['target-rings', 'circle concentric bullseye', circle(128, 128, 116) + circle(128, 128, 92, true) + circle(128, 128, 68) + circle(128, 128, 44, true) + circle(128, 128, 22)],
  ['half-circle', 'semicircle bauhaus', 'M16 160A112 112 0 0 1 240 160Z'],
  ['quarter-circle', 'bauhaus corner', 'M24 232V24A208 208 0 0 1 232 232Z'],
  ['arch', 'door rainbow bauhaus', 'M40 232V128A88 88 0 0 1 216 128V232Z'],
  ['leaf-shape', 'lens eye vesica', 'M128 16C200 72 200 184 128 240C56 184 56 72 128 16Z'],
  ['drop-shape', 'water teardrop', 'M128 16C128 16 216 112 216 160A88 88 0 0 1 40 160C40 112 128 16 128 16Z'],
  ['triangle', 'delta pyramid', poly([[128, 20], [240, 220], [16, 220]])],
  ['triangle-outline', 'delta pyramid outline', poly([[128, 20], [240, 220], [16, 220]]) + poly([[128, 76], [194, 194], [62, 194]], true)],
  ['diamond', 'rhombus gem', poly([[128, 12], [244, 128], [128, 244], [12, 128]])],
  ['diamond-outline', 'rhombus outline', poly([[128, 12], [244, 128], [128, 244], [12, 128]]) + poly([[128, 52], [204, 128], [128, 204], [52, 128]], true)],
  ['hexagon', 'six sides honeycomb', poly(ngon(6, 120))],
  ['hexagon-outline', 'six sides honeycomb outline', poly(ngon(6, 120)) + poly(ngon(6, 92), true)],
  ['octagon', 'eight sides', poly(ngon(8, 120, -67.5))],
  ['pentagon', 'five sides', poly(ngon(5, 122))],
  ['shield-shape', 'badge crest security', 'M128 12L224 44V120C224 180 184 224 128 244C72 224 32 180 32 120V44Z'],
  ['shield-outline', 'badge crest outline', 'M128 12L224 44V120C224 180 184 224 128 244C72 224 32 180 32 120V44Z' + 'M128 42L60 64V120C60 164 88 198 128 214C168 198 196 164 196 120V64Z'],
  ['burst', 'sunburst seal badge sticker', poly(starPts(20, 124, 104))],
  ['seal', 'rosette badge award', poly(starPts(12, 122, 100))],
  ['star-4', 'sparkle twinkle', poly(starPts(4, 124, 40))],
  ['star-6', 'hexagram', poly(starPts(6, 122, 72))],
  ['star-8', 'compass rose', poly(starPts(8, 124, 56))],
  ['chevron-up', 'arrow up rank', poly([[128, 40], [232, 144], [192, 184], [128, 120], [64, 184], [24, 144]])],
  ['double-chevron', 'arrows up rank speed', poly([[128, 16], [224, 112], [192, 144], [128, 80], [64, 144], [32, 112]]) + poly([[128, 112], [224, 208], [192, 240], [128, 176], [64, 240], [32, 208]])],
  ['play-shape', 'triangle right media', poly([[56, 24], [224, 128], [56, 232]])],
  ['plus-shape', 'cross add health', poly([[96, 24], [160, 24], [160, 96], [232, 96], [232, 160], [160, 160], [160, 232], [96, 232], [96, 160], [24, 160], [24, 96], [96, 96]])],
  ['wave-lines', 'water ocean waves stripes', [0, 1, 2].map(i => { const y = 72 + i * 56; return `M16 ${y}C48 ${y - 28} 80 ${y - 28} 112 ${y}S176 ${y + 28} 240 ${y}V${y + 24}C208 ${y + 52} 176 ${y + 52} 144 ${y + 24}S80 ${y - 4} 16 ${y + 24}Z`; }).join('')],
  ['stripes-circle', 'sunset retro bars', circle(128, 128, 112).replace(/Z$/, 'Z') ],
  ['pinwheel', 'windmill rotate', [0, 90, 180, 270].map(a => { const c = Math.cos(a * Math.PI / 180), s = Math.sin(a * Math.PI / 180); const t = ([x, y]) => [128 + (x - 128) * c - (y - 128) * s, 128 + (x - 128) * s + (y - 128) * c]; return poly([[128, 128], [128, 16], [228, 116]].map(t)); }).join('')],
  ['quad-dots', 'four circles dots', circle(76, 76, 44) + circle(180, 76, 44) + circle(76, 180, 44) + circle(180, 180, 44)],
  ['three-bars', 'menu equal lines stack', poly([[24, 40], [232, 40], [232, 84], [24, 84]]) + poly([[24, 106], [232, 106], [232, 150], [24, 150]]) + poly([[24, 172], [232, 172], [232, 216], [24, 216]])],
  ['infinity-loop', 'infinite loop eternity', 'M68 72C100 72 116 104 128 120C140 104 156 72 188 72C222 72 248 98 248 128S222 184 188 184C156 184 140 152 128 136C116 152 100 184 68 184C34 184 8 158 8 128S34 72 68 72ZM68 104C54 104 42 114 42 128S54 152 68 152C86 152 100 136 110 128C100 120 86 104 68 104ZM188 104C170 104 156 120 146 128C156 136 170 152 188 152C202 152 214 142 214 128S202 104 188 104Z'],
  ['speech-bubble', 'chat message talk', 'M40 32H216A24 24 0 0 1 240 56V168A24 24 0 0 1 216 192H112L56 236V192H40A24 24 0 0 1 16 168V56A24 24 0 0 1 40 32Z'],
  ['heart-shape', 'love like', 'M128 228C128 228 16 160 16 88A56 56 0 0 1 128 64A56 56 0 0 1 240 88C240 160 128 228 128 228Z'],
  ['cross-x', 'close multiply x', poly([[56, 24], [128, 96], [200, 24], [232, 56], [160, 128], [232, 200], [200, 232], [128, 160], [56, 232], [24, 200], [96, 128], [24, 56]])],
];

// A circle cut into retro sunset stripes
GEO.find(g => g[0] === 'stripes-circle')[2] = (() => {
  let d = '';
  const R = 112;
  const bands = [[16, 92], [104, 140], [152, 180], [192, 212], [222, 236]];
  for (const [y0, y1] of bands) {
    const yy0 = y0, yy1 = Math.min(y1, 240);
    const hw = y => Math.sqrt(Math.max(0, R * R - (y - 128) ** 2));
    const w0 = hw(yy0), w1 = hw(yy1);
    d += `M${r(128 - w0)} ${yy0}L${r(128 + w0)} ${yy0}A${R} ${R} 0 0 1 ${r(128 + w1)} ${yy1}L${r(128 - w1)} ${yy1}A${R} ${R} 0 0 1 ${r(128 - w0)} ${yy0}Z`;
  }
  return d;
})();

export const GEOMETRIC = GEO.map(([n, k, d]) => ({ n, k, d, geo: true, rule: 'evenodd' }));

let all = null;
/** Every symbol: geometric first, then Phosphor. */
export async function allSymbols() {
  if (all) return all;
  let ph = [];
  try { ph = await loadPhosphor(); } catch (err) { console.warn('Symbol library', err); }
  all = [...GEOMETRIC, ...ph];
  return all;
}

export async function symbolByName(name) {
  return (await allSymbols()).find(s => s.n === name) || null;
}

export function searchSymbols(list, query) {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/);
  return list
    .map(s => {
      const hay = `${s.n.replace(/-/g, ' ')} ${s.k}`;
      let score = 0;
      for (const w of words) {
        if (s.n === w) score += 10;
        else if (s.n.startsWith(w)) score += 6;
        else if (s.n.includes(w)) score += 4;
        else if (hay.includes(w)) score += 2;
        else return null;
      }
      return { s, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .map(x => x.s);
}
