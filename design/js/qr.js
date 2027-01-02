// qr.js
// QR codes as outlines, made on this computer.

import { qrcodegen } from './lib.js';
import { emit } from './store.js';

let Q = null;
export const isReady = () => !!Q;
export async function ready() { Q ||= await qrcodegen(); emit('fonts'); return Q; }
const memo = new Map();
function grid(text) {
  if (!memo.has(text)) {
    let g = null;
    try { const q = Q.QrCode.encodeText(text || ' ', Q.QrCode.Ecc.MEDIUM); g = { n: q.size, on: (x, y) => q.getModule(x, y) }; } catch { /* too long */ }
    memo.set(text, g);
  }
  return memo.get(text);
}
const r3 = n => Math.round(n * 1000) / 1000;
export function qrPath(o) {
  const g = Q && grid(o.data), box = [0, 0, o.w, o.h], kids = o.bg ? [{ k: 'p', d: `M0 0H${o.w}V${o.h}H0Z`, fill: o.bg, box }] : [];
  if (!Q) ready();
  if (!g) return kids;
  const quiet = o.bg ? 2 : 0, c = o.w / (g.n + 2 * quiet), finder = (x, y) => (x < 7 && y < 7) || (x >= g.n - 7 && y < 7) || (x < 7 && y >= g.n - 7);
  let d = '';
  for (let y = 0; y < g.n; y++) for (let x = 0; x < g.n; x++) {
    if (!g.on(x, y)) continue;
    const X = (x + quiet) * c, Y = (y + quiet) * c;
    if (o.dots && !finder(x, y)) { const r = c * 0.45; d += `M${r3(X + c / 2 - r)} ${r3(Y + c / 2)}a${r3(r)} ${r3(r)} 0 1 1 ${r3(2 * r)} 0a${r3(r)} ${r3(r)} 0 1 1 ${r3(-2 * r)} 0Z`; continue; }
    let e = x; while (e + 1 < g.n && g.on(e + 1, y) && (!o.dots || finder(e + 1, y))) e++;       // whole runs, so no hairlines show
    d += `M${r3(X)} ${r3(Y)}h${r3((e - x + 1) * c)}v${r3(c)}h${r3(-(e - x + 1) * c)}Z`;
    x = e;
  }
  return [...kids, { k: 'p', d, fill: o.fill || '#000000', box }];
}
