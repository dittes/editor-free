// printers.js
// Build plates of common printers in mm: [id, name, width, depth, height, kind]. Checked against the makers' data sheets in January 2027.
export const PRINTERS = [
  ['bambu-a1', 'Bambu Lab A1, P1S, P2S, X1C', 256, 256, 256], ['bambu-mini', 'Bambu Lab A1 mini', 180, 180, 180], ['bambu-h2d', 'Bambu Lab H2D', 350, 320, 325], ['bambu-h2s', 'Bambu Lab H2S', 340, 320, 340],
  ['prusa-mk4', 'Prusa MK4S, MK3', 250, 210, 220], ['prusa-core', 'Prusa CORE One', 250, 220, 270], ['prusa-mini', 'Prusa MINI+', 180, 180, 180], ['prusa-xl', 'Prusa XL', 360, 360, 360],
  ['ender3', 'Creality Ender-3 V3', 220, 220, 250], ['creality-hi', 'Creality Hi', 260, 260, 300], ['creality-k2', 'Creality K2 Plus', 350, 350, 350],
  ['neptune4', 'Elegoo Neptune 4', 225, 225, 265], ['centauri', 'Elegoo Centauri Carbon', 256, 256, 256], ['kobra-s1', 'Anycubic Kobra S1', 250, 250, 250],
  ['mars5', 'Elegoo Mars 5 Ultra', 153, 77, 165, 'resin'], ['saturn4', 'Elegoo Saturn 4 Ultra', 212, 118, 220, 'resin'],
];
export const DEFAULT_PRINTER = 'bambu-a1';
export function plateOf(p) {
  if (p?.id === 'own') return { id: 'own', w: +p.w || 200, d: +p.d || 200, h: +p.h || 200 };
  const f = PRINTERS.find(x => x[0] === p?.id) || PRINTERS[0];
  return { id: f[0], w: f[2], d: f[3], h: f[4], resin: f[5] === 'resin' };
}
/** Materials: [id, name, g/cm³]. */
export const MATERIALS = [['pla', 'PLA', 1.24], ['petg', 'PETG', 1.27], ['abs', 'ABS, ASA', 1.05], ['tpu', 'TPU', 1.21], ['resin', 'Resin', 1.15]];
/** About how much plastic a part takes: a shell of two lines plus the filling. */
export function plastic(volume, area, infill) { const shell = Math.min(volume, area * 0.9); return shell + (volume - shell) * infill / 100; }
