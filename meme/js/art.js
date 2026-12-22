// art.js
// Every picture in Meme Studio is original work made for this app: a small cast of cartoon
// characters built from vector parts, placed into scenes. Nothing here copies an existing meme.
// scene(id) returns an SVG string; sticker(id) returns one with a transparent background.

const K = '#1f1a24';                       // outline
const W = 8;                               // outline width
const st = (w = W) => `stroke="${K}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const p = (d, fill = 'none', w = W, more = '') => `<path d="${d}" fill="${fill}" ${w ? st(w) : ''} ${more}/>`;
const c = (x, y, r, fill = 'none', w = W) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${w ? st(w) : ''}/>`;
const e = (x, y, rx, ry, fill = 'none', w = W, more = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}" ${w ? st(w) : ''} ${more}/>`;
const r = (x, y, w, h, fill = 'none', rx = 0, sw = W, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${sw ? st(sw) : ''} ${more}/>`;
const g = (x, y, s, body, rot = 0, sx = 1) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s * sx} ${s})">${body}</g>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const bg = (w, h, a, b, id = 'bg') => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#${id})"/>`;
const rays = (cx, cy, R, n, col, op = 1) => Array.from({ length: n }, (_, i) => {
  const a = i / n * Math.PI * 2, b = a + Math.PI / n;
  return `<path d="M${cx} ${cy}L${(cx + Math.cos(a) * R).toFixed(1)} ${(cy + Math.sin(a) * R).toFixed(1)}L${(cx + Math.cos(b) * R).toFixed(1)} ${(cy + Math.sin(b) * R).toFixed(1)}z" fill="${col}" opacity="${op}"/>`;
}).join('');
const drop = (x, y, s = 1, col = '#6cc7f5', rot = 0) => g(x, y, s, p('M0-24C10-8 16 2 16 10A16 16 0 0 1-16 10C-16 2-10-8 0-24z', col, 6), rot);

// ─── Faces ────────────────────────────────────────────────────────────────────

/** Two eyes, dx apart from the middle. kind: dot wide half shut happy cry side angry glasses */
function eyes(dx, y, R, kind = 'dot', lx = 0, ly = 0) {
  const both = f => f(-dx, -1) + f(dx, 1);
  switch (kind) {
    case 'wide': return both(x => c(x, y, R * 1.7, '#fff') + c(x + lx * R * 0.7, y + ly * R * 0.7, R * 0.62, K, 0));
    case 'side': return both(x => e(x, y, R * 1.6, R * 1.15, '#fff') + c(x + lx * R * 0.75, y + ly * R * 0.4, R * 0.75, K, 0) + p(`M${x - R * 1.75} ${y - R * 0.55}Q${x} ${y - R * 1.1} ${x + R * 1.75} ${y - R * 0.55}`, 'none', 9));
    case 'half': return both(x => c(x, y, R * 1.35, '#fff') + p(`M${x - R * 1.35} ${y}A${R * 1.35} ${R * 1.35} 0 0 1 ${x + R * 1.35} ${y}z`, eyes.lid) + c(x + lx * R * 0.5, y + R * 0.5, R * 0.55, K, 0));
    case 'shut': return both(x => p(`M${x - R} ${y}Q${x} ${y + R * 0.9} ${x + R} ${y}`));
    case 'happy': return both(x => p(`M${x - R} ${y + R * 0.4}Q${x} ${y - R * 1.1} ${x + R} ${y + R * 0.4}`));
    case 'cry': return both((x, s) => c(x, y, R * 1.4, '#fff') + c(x, y + R * 0.3, R * 0.7, K, 0) + c(x - R * 0.25, y, R * 0.25, '#fff', 0) + p(`M${x + s * R * 1.7} ${y - R * 1.3}L${x - s * R * 1.3} ${y - R * 2.1}`, 'none', 7)
      + p(`M${x - R * 0.8} ${y + R * 1.2}L${x - R * 0.9} ${y + R * 5}Q${x} ${y + R * 6} ${x + R * 0.9} ${y + R * 5}L${x + R * 0.8} ${y + R * 1.2}z`, '#7dd3fc', 5));
    case 'angry': return both((x, s) => c(x, y, R * 1.3, '#fff') + c(x - s * R * 0.35, y + R * 0.15, R * 0.65, K, 0) + p(`M${x - s * R * 1.8} ${y - R * 0.5}L${x + s * R * 1.5} ${y - R * 2}`, 'none', 11));
    case 'glasses': return p(`M${-dx - R * 2.6} ${y - R}L${dx + R * 2.6} ${y - R}L${dx + R * 2.3} ${y + R * 0.6}Q${dx} ${y + R * 2.4} ${dx - R * 2} ${y + R * 0.6}L${dx - R * 2.3} ${y - R * 0.2}L${-dx + R * 2.3} ${y - R * 0.2}L${-dx + R * 2} ${y + R * 0.6}Q${-dx} ${y + R * 2.4} ${-dx - R * 2.3} ${y + R * 0.6}z`, '#17141c')
      + p(`M${-dx - R * 1.4} ${y + R * 0.6}L${-dx - R * 0.3} ${y - R * 0.5}M${dx - R * 0.6} ${y + R * 0.6}L${dx + R * 0.5} ${y - R * 0.5}`, 'none', 0, 'stroke="#fff" stroke-width="6" opacity=".7" stroke-linecap="round"');
    default: return both(x => c(x + lx * 4, y + ly * 4, R * 0.75, K, 0) + c(x + lx * 4 - R * 0.22, y + ly * 4 - R * 0.28, R * 0.24, '#fff', 0));
  }
}
eyes.lid = '#e9a15b';
const withLid = (col, ...a) => { eyes.lid = col; return eyes(...a); };

const MOUTH = {
  flat: (x, y, s) => p(`M${x - 22 * s} ${y}L${x + 22 * s} ${y}`),
  smile: (x, y, s) => p(`M${x - 26 * s} ${y - 4 * s}Q${x} ${y + 24 * s} ${x + 26 * s} ${y - 4 * s}`),
  cat: (x, y, s) => p(`M${x - 28 * s} ${y}Q${x - 14 * s} ${y + 18 * s} ${x} ${y}Q${x + 14 * s} ${y + 18 * s} ${x + 28 * s} ${y}`),
  frown: (x, y, s) => p(`M${x - 24 * s} ${y + 12 * s}Q${x} ${y - 14 * s} ${x + 24 * s} ${y + 12 * s}`),
  wavy: (x, y, s) => p(`M${x - 32 * s} ${y + 4 * s}q${8 * s} ${-14 * s} ${16 * s} 0t${16 * s} 0t${16 * s} 0t${16 * s} 0`),
  open: (x, y, s) => p(`M${x - 24 * s} ${y - 8 * s}Q${x} ${y - 16 * s} ${x + 24 * s} ${y - 8 * s}Q${x + 26 * s} ${y + 34 * s} ${x} ${y + 36 * s}Q${x - 26 * s} ${y + 34 * s} ${x - 24 * s} ${y - 8 * s}z`, '#7a1f33') + `<path d="M${x - 13 * s} ${y + 26 * s}Q${x} ${y + 10 * s} ${x + 13 * s} ${y + 26 * s}Q${x} ${y + 36 * s} ${x - 13 * s} ${y + 26 * s}z" fill="#ff8a9a"/>`,
  o: (x, y, s) => e(x, y + 6 * s, 13 * s, 17 * s, '#7a1f33'),
  grin: (x, y, s) => p(`M${x - 34 * s} ${y - 8 * s}Q${x} ${y + 4 * s} ${x + 34 * s} ${y - 8 * s}Q${x + 28 * s} ${y + 26 * s} ${x} ${y + 27 * s}Q${x - 28 * s} ${y + 26 * s} ${x - 34 * s} ${y - 8 * s}z`, '#fff') + p(`M${x - 16 * s} ${y}V${y + 21 * s}M${x} ${y + 1}V${y + 25 * s}M${x + 16 * s} ${y}V${y + 21 * s}`, 'none', 4),
  smirk: (x, y, s) => p(`M${x - 20 * s} ${y + 4 * s}Q${x + 8 * s} ${y + 14 * s} ${x + 28 * s} ${y - 10 * s}`),
};
const mouth = (kind, x, y, s = 1) => (MOUTH[kind] || MOUTH.flat)(x, y, s);

// ─── The cast. Heads are centred on 0,0 and about 200 wide. ───────────────────

const cat = ({ eye = 'dot', m = 'cat', lx = 0, ly = 0, col = '#f3a855', dark = '#d9843a' } = {}) =>
  p('M-96 14C-104-40-98-108-86-130C-68-124-48-106-36-92C-14-98 14-98 36-92C48-106 68-124 86-130C98-108 104-40 96 14C92 68 52 92 0 92C-52 92-92 68-96 14z', col)
  + p('M-80-104C-70-98-58-88-52-80C-62-74-74-62-80-52C-84-70-84-90-80-104zM80-104C70-98 58-88 52-80C62-74 74-62 80-52C84-70 84-90 80-104z', '#f7c6b4', 0)
  + p('M-18-92Q-16-74-16-60M0-95V-56M18-92Q16-74 16-60', 'none', 0, `stroke="${dark}" stroke-width="10" stroke-linecap="round"`)
  + e(-24, 46, 34, 26, '#fff3e2', 0) + e(24, 46, 34, 26, '#fff3e2', 0)
  + withLid(dark, 44, -10, 16, eye, lx, ly)
  + p('M-13 20Q0 14 13 20Q8 34 0 36Q-8 34-13 20z', '#f0788c', 6)
  + mouth(m, 0, 46, 0.85)
  + p('M-62 34L-118 24M-62 46L-120 50M62 34L118 24M62 46L120 50', 'none', 5);
const catBody = (col = '#f3a855', arms = '') => p('M-56 66C-96 120-116 210-108 300H108C116 210 96 120 56 66z', col) + e(0, 210, 54, 84, '#fff3e2', 0) + arms;

const raccoon = ({ eye = 'dot', m = 'smile', lx = 0, ly = 0 } = {}) =>
  c(-74, -82, 32, '#8d93a1') + c(74, -82, 32, '#8d93a1') + c(-74, -80, 15, '#3b3b48', 0) + c(74, -80, 15, '#3b3b48', 0)
  + p('M-100-4C-104-64-62-100 0-100C62-100 104-64 100-4C112 20 104 36 86 48C64 84 34 96 0 96C-34 96-64 84-86 48C-104 36-112 20-100-4z', '#a4aab8')
  + p('M0-96C10-60 16-40 14-18C40-46 84-44 98-14C104 14 86 40 58 40C36 40 20 26 12 8L0 0L-12 8C-20 26-36 40-58 40C-86 40-104 14-98-14C-84-44-40-46-14-18C-16-40-10-60 0-96z', '#3b3b48', 0)
  + p('M-98-14C-84-44-40-46-14-18C-6-30 6-30 14-18C40-46 84-44 98-14C80-30 40-32 18-6H-18C-40-32-80-30-98-14z', '#eef0f5', 0)
  + p('M0 2C30 6 46 34 40 62C30 92-30 92-40 62C-46 34-30 6 0 2z', '#f7f8fb', 6)
  + (eye === 'shut' || eye === 'happy' ? `<g class="lite">${eyes(52, 2, 17, eye).replaceAll(K, '#fff')}</g>` : eye === 'dot' ? eyes(50, 2, 9, 'wide', lx, ly) : withLid('#3b3b48', 50, 0, 15, eye, lx, ly))
  + e(0, 24, 17, 12, K, 0) + mouth(m, 0, 52, 0.72);
const raccoonBody = (arms = '') => p('M-58 70C-98 122-118 210-110 300H110C118 210 98 122 58 70z', '#a4aab8') + e(0, 210, 58, 86, '#d8dbe4', 0) + arms;

const capy = ({ eye = 'half', m = 'flat', lx = 0, ly = 0 } = {}) =>
  c(-70, -84, 20, '#8a5a35') + c(70, -84, 20, '#8a5a35')
  + p('M-82-66C-60-102 60-102 82-66C98-28 104 30 94 74C80 116-80 116-94 74C-104 30-98-28-82-66z', '#b57f4e')
  + p('M-60 0C-40-22 40-22 60 0C78 30 76 72 58 88C30 104-30 104-58 88C-76 72-78 30-60 0z', '#8a5a35', 0)
  + withLid('#8a5a35', 66, -34, 12, eye, lx, ly)
  + e(-24, 14, 9, 7, K, 0) + e(24, 14, 9, 7, K, 0) + p('M0 34V50', 'none', 6) + mouth(m, 0, 62, 0.95);
const capyBody = (arms = '') => p('M-70 76C-118 130-140 220-132 310H132C140 220 118 130 70 76z', '#b57f4e') + e(0, 226, 76, 92, '#cf9c69', 0) + arms;

/** A goose seen from the side, looking right. Feet at y = 210. */
const goose = ({ eye = 'dot', beak = 'shut', legs = true } = {}) =>
  (legs ? p('M-40 128V200M-40 200L-66 208M-40 200L-14 208M20 128V200M20 200L-6 208M20 200L46 208', 'none', 14, 'style="stroke:#e8842b"') : '')
  + p('M-190-6C-170 40-140 138-20 140C70 142 116 92 110 20C106-40 100-90 98-140C98-190 74-214 40-214C4-214-16-190-14-156C-12-100-8-50-40-34C-90-18-150-40-190-6z', '#fbfbf8')
  + p('M-120 26C-70 6-20 16 10 44C-10 92-70 106-110 78M-84 80C-60 84-40 80-24 70', '#ebeae4')
  + (beak === 'open'
    ? p('M88-184C120-196 158-198 176-188C160-174 126-166 94-164z', '#f2953a') + p('M92-158C120-156 150-144 160-126C134-124 106-132 90-144z', '#f2953a')
    : p('M88-184C122-190 156-176 172-160C150-150 116-146 92-150z', '#f2953a') + p('M100-166L150-162', 'none', 5))
  + (eye === 'angry' ? c(56, -174, 13, '#fff', 6) + c(60, -172, 7, K, 0) + p('M34-200L80-184', 'none', 11) : eye === 'shut' ? p('M42-176Q56-164 70-176') : eye === 'wide' ? c(54, -176, 19, '#fff') + c(60, -174, 7, K, 0) : c(56, -176, 10, K, 0) + c(53, -180, 3, '#fff', 0));

const duck = ({ eye = 'dot', lx = 0 } = {}) =>
  p('M-30-86Q-10-128 4-92Q20-122 26-86', '#ffd84d')
  + c(0, 0, 92, '#ffd84d') + (eye === 'half' ? withLid('#f0b92e', 40, -16, 15, 'half', lx) : eyes(40, -16, 15, eye, lx))
  + p('M-46 20C-30 2 30 2 46 20C56 34 44 46 0 48C-44 46-56 34-46 20z', '#f58a2c') + p('M-34 28Q0 38 34 28', 'none', 6);

const penguin = ({ eye = 'dot', m = '', lx = 0, ly = 0 } = {}) =>
  p('M-98 96C-112 0-92-108 0-108C92-108 112 0 98 96z', '#33384d')
  + p('M-78 96C-86 40-88-10-70-40C-52-66-14-56 0-28C14-56 52-66 70-40C88-10 86 40 78 96z', '#fdfdfd', 0)
  + eyes(36, -14, 16, eye, lx, ly)
  + (m === 'open' ? p('M-24 14Q0 0 24 14L0 32z', '#f7a531') + p('M-20 24Q0 72 20 24L0 34z', '#d9782a') : p('M-26 18Q0 0 26 18L0 42z', '#f7a531'));

const potato = ({ eye = 'dot', m = 'smile', lx = 0, ly = 0, col = '#d8a566' } = {}) =>
  p('M-70-92C-20-124 58-112 84-58C108-10 96 66 50 94C6 120-60 112-84 66C-108 20-112-62-70-92z', col)
  + e(-58, -60, 9, 6, '#b27f42', 0) + e(62, 52, 11, 7, '#b27f42', 0) + e(-50, 72, 8, 6, '#b27f42', 0) + e(40, -84, 7, 5, '#b27f42', 0)
  + withLid('#b27f42', 34, -14, 16, eye, lx, ly) + mouth(m, 0, 32, 1);

const toast = ({ eye = 'cry', m = 'wavy' } = {}) =>
  p('M-100-60C-128-120-60-138 0-136C60-138 128-120 100-60V96Q100 112 84 112H-84Q-100 112-100 96z', '#b8702f')
  + p('M-82-62C-108-108-50-120 0-118C50-120 108-108 82-62V84Q82 94 72 94H-72Q-82 94-82 84z', '#f6cf8f', 0)
  + eyes(38, -22, 16, eye) + mouth(m, 0, 40, 1);

const hamster = ({ eye = 'happy', m = 'open', lx = 0 } = {}) =>
  c(-66, -72, 26, '#e8a765') + c(66, -72, 26, '#e8a765') + c(-66, -70, 12, '#f8c9bd', 0) + c(66, -70, 12, '#f8c9bd', 0)
  + p('M-108 24C-110-54-58-92 0-92C58-92 110-54 108 24C104 74 58 92 0 92C-58 92-104 74-108 24z', '#efb676')
  + p('M-100 40C-90 4-30 4 0 26C30 4 90 4 100 40C92 78 50 88 0 88C-50 88-92 78-100 40z', '#fff6e8', 0)
  + c(-70, 34, 17, '#fbb3a7', 0) + c(70, 34, 17, '#fbb3a7', 0)
  + eyes(42, -14, 15, eye, lx) + e(0, 14, 9, 7, '#d96a78', 5) + mouth(m, 0, 36, 0.8);

const lion = () => Array.from({ length: 16 }, (_, i) => { const a = i / 16 * Math.PI * 2; return c(Math.cos(a) * 118, Math.sin(a) * 118 - 6, 38, i % 2 ? '#c4682a' : '#d97a33'); }).join('') + c(0, -6, 124, '#d97a33', 0)
  + p('M-88 0C-90-62-50-88 0-88C50-88 90-62 88 0C84 58 48 88 0 88C-48 88-84 58-88 0z', '#f6c267')
  + eyes(38, -18, 13, 'dot') + p('M-60-46Q-38-58-20-44M60-46Q38-58 20-44', 'none', 8)
  + e(-22, 42, 32, 24, '#fff1d6', 0) + e(22, 42, 32, 24, '#fff1d6', 0) + p('M-20 12Q0 4 20 12Q12 30 0 34Q-12 30-20 12z', '#7b3b22', 6) + mouth('cat', 0, 42, 0.8);

const scruff = () => p('M-98 20L-112 4L-94-10C-98-50-104-96-94-124L-52-88L-40-104L-26-90L-4-108L10-90L34-104L44-86L88-128C100-96 98-46 94-8L114 6L96 22L104 44L84 46C70 84 40 92 0 92C-44 92-74 82-86 48L-106 44z', '#c9b8a2')
  + c(-44, -8, 27, '#fff') + c(46, -12, 19, '#fff') + c(-36, -12, 9, K, 0) + c(40, -4, 7, K, 0) + p('M-12 24L12 24L0 36z', '#f0788c', 6)
  + p('M-28 52Q-12 62 0 50Q14 62 30 48') + p('M4 56Q22 58 20 74Q10 86 2 74z', '#ff8a9a', 6) + p('M-60 34L-120 20M-60 46L-116 64M64 36L118 18M62 48L112 62', 'none', 5);

const snail = ({ eye = 'half' } = {}) =>
  p('M-150 96C-130 70-90 80-40 78H70C96 60 92 10 104-26C116-50 160-46 166-14C174 40 150 98 96 104H-140z', '#d9c47e')
  + p('M118-40L108-96M148-38L158-94', 'none', 12) + g(133, -106, 1, withLid('#b9a35b', 26, 0, 14, eye, 0.4))
  + c(-24, 8, 88, '#c8764a') + p('M-24 8C-24-14 10-12 8 14C6 44-50 44-56 8C-60-36-8-58 28-34C66-8 58 56 10 74', 'none', 9) + p('M122 20Q138 32 152 18', 'none', 7);

const skull = () => p('M-90-10C-94-70-50-104 0-104C50-104 94-70 90-10C88 20 74 34 58 42V74Q58 90 42 90H-42Q-58 90-58 74V42C-74 34-88 20-90-10z', '#f6f3ea')
  + e(-38, -10, 25, 28, K, 0) + e(38, -10, 25, 28, K, 0) + p('M-10 34L0 14L10 34z', K, 4) + p('M-24 62V88M0 60V88M24 62V88M-46 60H46', 'none', 6);

const fish = (col, dark, s = 1, m = 'open') => p('M-110 0C-90-66 30-90 96-20L150-62C142-20 142 20 150 62L96 20C30 90-90 66-110 0z', col) + p('M-10-66C6-100 40-104 60-92L46-50', dark) + p('M10 6C30-8 54 0 60 18C44 34 18 30 10 6z', dark, 6)
  + c(-58, -20, 17, '#fff', 7) + c(-63, -20, 8, K, 0) + (m === 'open' ? p('M-110 0L-64 14L-94 34C-104 22-108 12-110 0z', '#7a1f33', 7) : p('M-104 18Q-84 26-70 16', 'none', 7));
const jaws = () => p('M-240 10C-220-120 40-170 200-40L330-140C300-50 300 60 330 150L200 60C80 170-150 170-220 90L-120 40z', '#5d7fa3') + p('M-222 88C-150 170 80 170 200 60C100 90-20 100-120 42z', '#dbe6f0', 0)
  + p('M-240 10L-120 40L-220 90', 'none') + p('M-222 16L-212 34L-196 24L-184 42L-166 32L-154 48L-138 38M-206 82L-196 68L-184 72L-174 58L-162 62L-152 50', '#fff', 6) + c(-120, -40, 24, '#fff') + c(-130, -36, 11, K, 0) + p('M-156-72L-96-58', 'none', 12) + p('M20-118C40-190 100-200 130-190L120-92', '#4b6a8b') + p('M30 30C70 10 120 30 130 70C90 90 50 80 30 30z', '#4b6a8b');

const paw = (x, y, rot = 0, col = '#a4aab8', s = 1) => g(x, y, s, p('M-26-22C-30-46 30-46 28-20C34 0 28 24 0 26C-28 24-34 0-26-22z', col) + p('M-9-32V-16M9-32V-16', 'none', 5), rot);
const arm = (d, col) => `<path d="${d}" fill="none" stroke="${K}" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>`;
const cloud = (x, y, s = 1, col = '#fff', w = W) => g(x, y, s, p('M-90 30C-130 30-130-22-88-22C-84-66-20-74-4-40C20-70 74-52 70-14C112-18 112 30 76 30z', col, w));
const bolt = (x, y, s = 1) => g(x, y, s, p('M10-70L-34 10H-4L-18 70L36-16H4L24-70z', '#ffd84d'));
const crown = '<path d="M-60 26L-72-34L-34-8L0-52L34-8L72-34L60 26z" fill="#ffd23f" stroke="#1f1a24" stroke-width="8" stroke-linejoin="round"/><circle cx="0" cy="10" r="7" fill="#e5484d"/><circle cx="-34" cy="12" r="6" fill="#3b82f6"/><circle cx="34" cy="12" r="6" fill="#3b82f6"/>';
const bubble = (x, y, w, h, tx, ty, col = '#fff') => p(`M${x + 40} ${y}H${x + w - 40}Q${x + w} ${y} ${x + w} ${y + 40}V${y + h - 40}Q${x + w} ${y + h} ${x + w - 40} ${y + h}H${x + w * 0.42}L${tx} ${ty}L${x + w * 0.24} ${y + h}H${x + 40}Q${x} ${y + h} ${x} ${y + h - 40}V${y + 40}Q${x} ${y} ${x + 40} ${y}z`, col);

// ─── Scenes ───────────────────────────────────────────────────────────────────

const flipchart = (x, y, w, h) => p(`M${x + 40} ${y + h - 10}L${x - 10} ${y + h + 260}M${x + w - 40} ${y + h - 10}L${x + w + 10} ${y + h + 260}`, 'none', 16) + r(x, y, w, h, '#fff', 10, 10) + r(x - 14, y - 22, w + 28, 34, '#6b7280', 10);

const SCENES = {
  // Reactions
  sideeye: () => svg(1000, 760, bg(1000, 760, '#ffd9e6', '#ff9fc0') + rays(500, 420, 900, 14, '#fff', 0.22) + g(500, 480, 3.1, cat({ eye: 'side', lx: 1, m: 'flat' }))),
  capyzen: () => svg(1000, 1000, bg(1000, 1000, '#3b2140', '#e2593f')
    + `<circle cx="780" cy="190" r="86" fill="#ffd9a0" opacity=".9"/>`
    + g(240, 230, 1.25, p('M-20 30L-120-90L10-20L-70-150L50-30L20-130L90 0z', '#ffb03a') + c(40, 30, 46, '#7a4a3a') + e(26, 20, 10, 7, '#54302a', 0) + e(56, 44, 12, 8, '#54302a', 0), 12)
    + g(560, 150, 0.7, p('M-20 30L-120-90L10-20L-70-150L50-30L20-130L90 0z', '#ffb03a') + c(40, 30, 46, '#7a4a3a'), 5)
    + p('M-20 640L90 520L150 560L220 430L330 560L420 500L520 600L640 470L720 550L830 420L930 540L1020 500V1010H-20z', '#5a2a3c', 0)
    + [[70, 560], [330, 590], [640, 560], [900, 560]].map(([x, y], i) => g(x, y, 1 + (i % 2) * 0.3, p('M0 40C-50 30-46-20-20-40C-22-20-6-14 0-60C26-40 50-6 36 20C30 34 16 40 0 40z', '#ff8a2a') + p('M0 34C-20 28-18 4 0-14C18 4 20 28 0 34z', '#ffe066', 0))).join('')
    + g(500, 690, 1.75, capy({ eye: 'shut', m: 'smile' }))
    + g(500, 478, 1.2, c(0, 0, 44, '#ff9a2e') + p('M0-42Q4-60 20-64M0-44Q-26-64-42-46Q-22-30 0-44', '#4fae54', 7))
    + p('M-20 800Q80 770 180 800T380 800T580 800T780 800T1020 795V1010H-20z', '#5cc6d8') + p('M120 868Q170 850 220 868M640 900Q700 880 760 900M340 940Q400 922 460 940M800 850Q840 836 880 850', 'none', 0, 'stroke="#fff" stroke-width="9" stroke-linecap="round" opacity=".7"')),
  goose: () => svg(1000, 820, bg(1000, 820, '#bfe6ff', '#e9f7ff') + r(-20, 690, 1040, 160, '#8ccf6e') + p('M60 700q10-34 20 0M180 720q10-34 20 0M860 710q10-34 20 0M700 740q10-34 20 0', 'none', 7)
    + bubble(430, 50, 520, 300, 505, 402) + g(260, 570, 1.12, goose({ eye: 'angry', beak: 'open' }))),
  toast: () => svg(1000, 820, bg(1000, 820, '#5b6b8c', '#93a5c4') + cloud(260, 120, 1.5, '#7d8dac') + cloud(720, 150, 1.8, '#7d8dac')
    + Array.from({ length: 34 }, (_, i) => { const x = (i * 137) % 1000, y = 190 + (i * 211) % 560; return `<path d="M${x} ${y}l-12 40" stroke="#dbe8ff" stroke-width="7" stroke-linecap="round" opacity=".8"/>`; }).join('')
    + r(-20, 720, 1040, 120, '#64748b') + e(500, 748, 250, 26, '#8fb8e8') + g(500, 540, 1.7, toast())
    + p('M400 700L380 760M600 700L620 760', 'none', 16)),
  waiting: () => svg(1000, 900, bg(1000, 900, '#fbe7c6', '#f4c98a') + c(820, 170, 74, '#fff3d6') + r(-20, 730, 1040, 200, '#a98b62')
    + r(150, 520, 700, 40, '#8d5a33', 8) + r(150, 600, 700, 46, '#8d5a33', 8) + p('M200 560V600M800 560V600M210 646V790M790 646V790', 'none', 18)
    + p('M860 520C900 440 960 400 1000 380M850 520L1000 500M880 470L920 510M920 430L970 500', 'none', 0, 'stroke="#fff" stroke-width="5" opacity=".9"')
    + g(480, 330, 1.15, skull())
    + p('M480 440V610M400 470H560M412 505H548M424 540H536M436 575H524', 'none', 17, 'style="stroke:#f6f3ea"').replace('stroke-width="17"', 'stroke-width="20"')
    + p('M400 470L350 560L420 600M560 470L612 560L560 602', 'none', 18, 'style="stroke:#f6f3ea"') + p('M440 616H520L640 640L640 780M440 616L560 650L560 790M640 780H680M560 790H600', 'none', 18, 'style="stroke:#f6f3ea"')
    + r(415, 575, 70, 46, '#2b2f3a', 8) + g(655, 252, 0.6, c(0, 0, 26, K, 0) + p('M-20-10L-50-30M-22 6L-54 6M-18 18L-44 38M20-10L50-30M22 6L54 6M18 18L44 38', 'none', 7)) + p('M655 0V238', 'none', 4)),
  boat: () => svg(1000, 860, bg(1000, 860, '#27324a', '#5b6f94') + cloud(200, 130, 1.7, '#46536f') + cloud(620, 100, 2, '#3d4963') + cloud(900, 170, 1.4, '#46536f') + bolt(390, 260, 1.4) + bolt(820, 310, 1.1)
    + p('M-20 600Q60 520 140 590T320 580T500 600T700 580T860 590T1020 570V880H-20z', '#33689a')
    + g(520, 420, 1.5, duck({ eye: 'half', lx: 0.2 })) + p('M370 560C390 520 640 520 680 560L690 650H360z', '#ffd84d')
    + p('M250 590H800C790 700 740 760 690 760H350C300 760 262 690 250 590z', '#a5683a') + p('M262 640H790M285 700H760', 'none', 6) + g(420, 690, 1, p('M-6-16L18-20L26 4L8 22L-20 10z', '#1d3c5c')) + p('M430 676C500 640 520 560 560 520', 'none', 0)
    + p('M412 672C380 610 360 560 330 545M424 668C410 600 410 560 396 530', 'none', 0, 'stroke="#8fd0f5" stroke-width="14" stroke-linecap="round"') + drop(318, 520, 0.8) + drop(400, 500, 0.8)
    + p('M720 520L860 760', 'none', 20) + p('M840 720C880 720 910 790 900 820C870 830 830 790 826 760z', '#a5683a')
    + p('M-20 740Q80 680 180 735T400 730T620 740T820 725T1020 735V880H-20z', '#2a5a88')),
  champion: () => svg(1000, 860, bg(1000, 860, '#ffe27a', '#ffb02e') + rays(500, 420, 900, 16, '#fff', 0.35)
    + r(330, 640, 340, 240, '#f4f4f6', 8) + `<text x="500" y="775" font-family="Arial, sans-serif" font-weight="900" font-size="120" text-anchor="middle" fill="${K}">1</text>` + r(80, 740, 250, 140, '#dcdde3', 8) + r(670, 770, 250, 110, '#dcdde3', 8)
    + arm('M430 520C360 470 340 400 350 330', '#efb676') + arm('M570 520C640 470 660 400 650 330', '#efb676')
    + p('M400 500C370 560 380 640 400 650H600C620 640 630 560 600 500z', '#efb676') + e(500, 580, 66, 62, '#fff6e8', 0)
    + g(500, 420, 1.25, hamster())
    + g(500, 175, 1.05, p('M-60-70H60C62 0 40 40 12 48V78H40V100H-40V78H-12V48C-40 40-62 0-60-70z', '#ffd23f') + p('M-60-54C-104-60-100 6-46 10M60-54C104-60 100 6 46 10', 'none', 12) + p('M-30-50V-20', 'none', 0, 'stroke="#fff" stroke-width="12" stroke-linecap="round"'))
    + p('M350 330C340 270 380 240 430 235M650 330C660 270 620 240 570 235', 'none', 0) + arm('M350 330C350 280 390 262 440 262', '#efb676') + arm('M650 330C650 280 610 262 560 262', '#efb676')
    + [[90, 120, '#e5484d', 20], [180, 330, '#3b82f6', -30], [860, 130, '#22a06b', 40], [900, 380, '#e5484d', 10], [120, 560, '#22a06b', 60], [830, 600, '#3b82f6', 15], [280, 80, '#a855f7', 0], [740, 60, '#f97316', 70]].map(([x, y, col, a]) => `<rect x="${x}" y="${y}" width="34" height="16" fill="${col}" transform="rotate(${a} ${x} ${y})"/>`).join('')),
  monday: () => svg(1000, 780, bg(1000, 780, '#c9d3e3', '#eef1f6') + r(50, 50, 220, 230, '#fff', 8) + `<rect x="50" y="50" width="220" height="56" fill="#e5484d"/>` + r(50, 50, 220, 230, 'none', 8) + `<text x="160" y="240" font-family="Arial, sans-serif" font-weight="900" font-size="130" text-anchor="middle" fill="${K}">1</text>`
    + r(560, 230, 340, 230, '#4b5563', 14) + r(584, 252, 292, 186, '#93c5fd', 6, 5) + p('M610 290H760M610 322H820M610 354H720', 'none', 0, 'stroke="#fff" stroke-width="12" stroke-linecap="round"') + r(700, 460, 60, 40, '#4b5563')
    + g(400, 520, 1.4, cat({ eye: 'half', m: 'flat' }), -12)
    + r(-20, 610, 1040, 200, '#b98252') + e(330, 640, 260, 34, '#f3a855') + p('M180 640Q190 620 220 622M480 640Q470 620 440 622', 'none', 6)
    + r(600, 500, 260, 34, '#374151', 8) + g(860, 580, 1, r(-60, -80, 110, 120, '#fff', 14) + p('M50-56C96-60 96 14 50 10', 'none', 12) + p('M-30-104q-14-20 0-40t0-40M10-104q-14-20 0-40t0-40', 'none', 7))),
  conspiracy: () => svg(1000, 900, bg(1000, 900, '#4a4038', '#6b5a4b') + r(250, 60, 700, 560, '#c89a63', 6, 20)
    + r(300, 110, 150, 120, '#fff', 4, 6) + r(520, 100, 170, 130, '#fff', 4, 6) + r(760, 120, 140, 160, '#fff7b8', 4, 6) + r(330, 330, 160, 130, '#fff7b8', 4, 6) + r(580, 330, 160, 140, '#fff', 4, 6) + r(790, 380, 120, 140, '#fff', 4, 6) + r(560, 510, 130, 80, '#ffd1dc', 4, 6)
    + g(375, 170, 0.34, potato()) + g(605, 168, 0.36, goose({ legs: false })) + g(660, 400, 0.42, duck()) + g(850, 450, 0.32, toast({ eye: 'dot', m: 'flat' })) + `<text x="830" y="225" font-family="Arial, sans-serif" font-weight="900" font-size="90" text-anchor="middle" fill="${K}">?</text>` + p('M350 370H470M350 400H450M350 430H468M580 540H670M580 566H640', 'none', 7)
    + p('M375 120L605 110L830 130L850 390L660 340L605 110M410 340L375 120M410 340L660 340L625 520L850 390', 'none', 0, 'stroke="#e5313d" stroke-width="7"') + [[375, 120], [605, 110], [830, 130], [850, 390], [660, 340], [410, 340], [625, 520]].map(([x, y]) => c(x, y, 11, '#e5313d', 5)).join('')
    + g(220, 600, 1.5, raccoonBody()) + arm('M320 760C400 720 430 640 440 560', '#a4aab8') + paw(446, 540, 10) + arm('M110 740C50 690 40 600 70 520', '#a4aab8') + paw(70, 505, -10)
    + g(210, 560, 1.45, raccoon({ eye: 'wide', m: 'grin', lx: 0.4 })) + p('M130 400L110 360M210 390V346M290 400L312 362', 'none', 8)),
  shocked: () => svg(1000, 820, bg(1000, 820, '#ffef9e', '#ffd23f') + rays(500, 430, 1000, 28, '#fff', 0.6) + g(500, 480, 3, penguin({ eye: 'wide', m: 'open' })) + drop(220, 260, 1.8, '#6cc7f5', 30) + drop(790, 240, 1.8, '#6cc7f5', -30) + drop(170, 420, 1.3, '#6cc7f5', 60) + drop(840, 400, 1.3, '#6cc7f5', -60)),
  coolpotato: () => svg(1000, 860, bg(1000, 860, '#ff8fb3', '#7b5cff') + c(500, 430, 330, '#ffd84d', 0) + [0, 1, 2, 3, 4].map(i => `<rect x="150" y="${520 + i * 52}" width="700" height="${10 + i * 6}" fill="#b472e6" opacity=".9"/>`).join('')
    + arm('M350 620C270 640 260 720 330 740', '#d8a566') + g(500, 510, 2.3, potato({ eye: 'glasses', m: 'smirk' })) + arm('M690 600C770 580 800 520 790 450', '#d8a566') + g(790, 420, 1.1, p('M-34 34C-44 0-34-20-12-20L-8-70C-6-88 18-88 20-70L20-20C44-20 50 34 30 44H-20z', '#d8a566'))),
  sign: () => svg(1000, 1000, bg(1000, 1000, '#b9e4c9', '#e6f7ec') + g(500, 330, 1.7, cat({ eye: 'dot', m: 'cat' }))
    + p('M390 470C330 540 300 700 310 1010H690C700 700 670 540 610 470z', '#f3a855') + r(140, 540, 720, 330, '#fffdf5', 12, 12) + paw(250, 545, 0, '#f3a855', 1.5) + paw(750, 545, 0, '#f3a855', 1.5)),
  news: () => svg(1000, 640, bg(1000, 640, '#1d3b8b', '#0d1c4a') + `<g opacity=".35" stroke="#7fb0ff" stroke-width="4" fill="none"><circle cx="300" cy="250" r="210"/><ellipse cx="300" cy="250" rx="90" ry="210"/><path d="M90 250H510M120 150H480M120 350H480"/></g>`
    + r(580, 70, 340, 240, '#fff', 8) + g(750, 210, 0.95, toast({ eye: 'wide', m: 'o' })) + g(290, 330, 1.25, goose({ legs: false, eye: 'dot' }))
    + r(-20, 470, 1040, 190, '#c9ced9', 0)),
  // Choices
  noyes: () => svg(1000, 1000, `<rect width="1000" height="1000" fill="#fff"/><rect width="500" height="500" fill="#ffb4a8"/><rect y="500" width="500" height="500" fill="#b7ecc0"/>`
    + `<svg x="0" y="0" width="500" height="500" viewBox="0 0 500 500">` + g(270, 260, 1.25, raccoonBody()) + g(265, 225, 1.25, raccoon({ eye: 'shut', m: 'frown' }), 8) + arm('M160 440C100 400 90 330 100 260', '#a4aab8') + paw(98, 225, -8, '#a4aab8', 1.5) + '</svg>'
    + `<svg x="0" y="500" width="500" height="500" viewBox="0 0 500 500">` + g(230, 260, 1.25, raccoonBody()) + g(230, 225, 1.25, raccoon({ eye: 'happy', m: 'grin' }), -6) + arm('M340 440C400 420 420 360 416 290', '#a4aab8') + g(416, 262, 1.1, p('M-34 34C-44 0-34-20-12-20L-8-60C-6-78 18-78 20-60L20-20C44-20 50 34 30 44H-20z', '#a4aab8')) + '</svg>'
    + p('M500 0V1000M0 500H1000', 'none', 10) + r(5, 5, 990, 990, 'none', 0, 10)),
  doors: () => svg(1000, 1000, bg(1000, 1000, '#e8dcff', '#cdb8f5') + r(-20, 770, 1040, 260, '#a98cd8') + r(110, 190, 300, 590, '#3f9d6a', 8, 12) + r(590, 190, 300, 590, '#d9483b', 8, 12) + r(150, 440, 220, 300, 'none', 8, 7) + r(630, 440, 220, 300, 'none', 8, 7) + c(370, 520, 15, '#ffd84d') + c(630, 520, 15, '#ffd84d')
    + r(135, 220, 250, 170, '#fffdf5', 8) + r(615, 220, 250, 170, '#fffdf5', 8)
    + p('M430 850C400 900 390 960 392 1010H608C610 960 600 900 570 850z', '#f3a855') + g(500, 760, 1.35, cat({ eye: 'wide', m: 'wavy', lx: 0, ly: 0 })) + drop(350, 640, 1.1, '#6cc7f5', 20) + drop(650, 640, 1.1, '#6cc7f5', -20) + drop(320, 720, 0.8, '#6cc7f5', 40) + drop(684, 720, 0.8, '#6cc7f5', -40)),
  fork: () => svg(1000, 1000, bg(1000, 1000, '#a8dcff', '#e4f5ff') + cloud(180, 130, 1.1) + cloud(850, 90, 0.9) + r(-20, 430, 1040, 600, '#8ccf6e') + p('M330 1010C360 800 340 700 60 500L150 440C400 560 470 640 500 700C530 640 600 560 850 440L940 500C660 700 640 800 670 1010z', '#9aa1ad') + p('M500 1000V930M500 880V810M440 700L380 640M320 590L250 545M560 700L620 640M680 590L750 545', 'none', 0, 'stroke="#fff" stroke-width="12" stroke-linecap="round"')
    + r(484, 170, 32, 480, '#8d5a33', 6) + p('M470 120H130L60 215L130 310H470z', '#fff3cf', 11) + p('M530 230H870L940 325L870 420H530z', '#fff3cf', 11) + g(480, 850, 1.05, snail())),
  scale: () => svg(1000, 900, bg(1000, 900, '#ffe9c9', '#ffd19a') + r(470, 230, 60, 520, '#b98252', 8) + p('M330 830H670L620 740H380z', '#b98252') + g(500, 270, 1, p('M-330 130L330-130', 'none', 30) + p('M-330 130L330-130', 'none', 0, 'stroke="#d9a066" stroke-width="16" stroke-linecap="round"') + c(0, 0, 34, '#ffd23f'))
    + p('M170 400L70 600M170 400L270 600M830 140L730 330M830 140L930 330', 'none', 7) + p('M40 600H300C290 670 50 670 40 600z', '#c7ccd6') + p('M700 330H960C950 400 710 400 700 330z', '#c7ccd6') + g(170, 520, 0.95, potato({ eye: 'dot', m: 'smile' })) + g(830, 282, 0.42, potato({ eye: 'wide', m: 'o' }))),
  tug: () => svg(1000, 720, bg(1000, 720, '#bfe6ff', '#eefaff') + r(-20, 560, 1040, 190, '#8ccf6e') + e(500, 640, 130, 34, '#7a5230')
    + g(200, 430, 0.95, goose({ eye: 'angry' }), 0) + g(800, 430, 0.95, goose({ eye: 'angry' }), 0, -1) + p('M330 278H670', 'none', 24) + p('M330 278H670', 'none', 0, 'stroke="#e2b96b" stroke-width="12"') + p('M500 290V370', 'none', 0) + p('M486 262H514V300L530 372L500 350L470 372L486 300z', '#e5313d')),
  angels: () => svg(1000, 820, bg(1000, 820, '#d9d4ff', '#f6e6ff') + p('M370 540C270 600 220 700 210 840H790C780 700 730 600 630 540z', '#f3a855') + g(500, 420, 1.9, cat({ eye: 'side', m: 'wavy', lx: 0.7 }))
    + g(170, 470, 0.82, p('M-90 40C-170 0-180 70-130 100C-100 110-80 90-70 70zM90 40C170 0 180 70 130 100C100 110 80 90 70 70z', '#fff') + duck({ eye: 'happy' }) + e(0, -128, 58, 15, 'none', 12).replace(K, '#f0b400'))
    + g(830, 470, 0.82, p('M-90 40C-170-10-190 40-150 50C-170 70-150 100-120 90C-110 110-80 90-70 70zM90 40C170-10 190 40 150 50C170 70 150 100 120 90C110 110 80 90 70 70z', '#b3262e') + p('M-64-66L-84-130L-26-90zM64-66L84-130L26-90z', '#e5313d') + duck({ eye: 'angry' }).replaceAll('#ffd84d', '#ef6a5a'))),
  plan: () => { const one = (x, y, f, s) => `<svg x="${x}" y="${y}" width="500" height="430" viewBox="0 0 500 430">` + `<rect width="500" height="430" fill="${s}"/>` + r(-10, 370, 520, 80, '#8a94a8', 0, 6) + flipchart(215, 50, 250, 220) + g(105, 260, 0.72, capyBody()) + g(105, 245, 0.72, capy(f)) + arm('M165 330C190 320 205 300 212 285', '#b57f4e') + '</svg>';
    return svg(1000, 860, one(0, 0, { eye: 'dot', m: 'smile' }, '#dbeafe') + one(500, 0, { eye: 'happy', m: 'grin' }, '#dbeafe') + one(0, 430, { eye: 'dot', m: 'smile' }, '#dbeafe') + one(500, 430, { eye: 'wide', m: 'wavy' }, '#fecaca') + p('M500 0V860M0 430H1000', 'none', 10) + r(5, 5, 990, 850, 'none', 0, 10)); },
  board: () => svg(1000, 760, bg(1000, 760, '#e0ecff', '#c7dbfb') + r(-20, 650, 1040, 140, '#8a94a8') + flipchart(400, 80, 530, 400) + g(195, 470, 1.3, capyBody()) + g(195, 440, 1.3, capy({ eye: 'half', m: 'flat', lx: 0.6 })) + p('M320 560L430 400', 'none', 12) + arm('M250 620C290 610 310 590 322 562', '#b57f4e')),
  // Comparisons
  expect: () => svg(1000, 560, `<svg x="0" y="0" width="500" height="560" viewBox="0 0 500 560">` + bg(500, 560, '#ffd58a', '#ff9e57', 'b1') + c(250, 250, 210, '#fff2cf', 0) + p('M20 570C60 440 150 400 250 400C350 400 440 440 480 570z', '#d97a33') + g(250, 270, 1.25, lion()) + '</svg>'
    + `<svg x="500" y="0" width="500" height="560" viewBox="0 0 500 560">` + bg(500, 560, '#d7dce5', '#aab4c4', 'b2') + r(-10, 470, 520, 100, '#8893a5') + p('M160 560C150 450 190 390 250 390C310 390 350 450 340 560z', '#c9b8a2') + g(250, 300, 1.25, scruff(), 7) + '</svg>' + p('M500 0V560', 'none', 10)),
  levels: () => svg(1000, 1400, `<rect width="1000" height="1400" fill="#fff"/>` + ['#e7e5e4', '#bfdbfe', '#fde68a', '#1e1b4b'].map((col, i) => `<rect x="500" y="${i * 350}" width="500" height="350" fill="${col}"/>`).join('')
    + g(750, 185, 1.15, potato({ eye: 'dot', m: 'flat' }))
    + g(750, 555, 1.1, potato({ eye: 'glasses', m: 'smile' }))
    + `<svg x="500" y="700" width="500" height="350" viewBox="0 0 500 350">` + rays(250, 190, 500, 14, '#fff', 0.6) + g(250, 220, 1.05, potato({ eye: 'happy', m: 'grin' })) + g(255, 90, 0.95, crown, 4) + '</svg>'
    + `<svg x="500" y="1050" width="500" height="350" viewBox="0 0 500 350">` + rays(250, 180, 500, 18, '#7c3aed', 0.75) + [[50, 60], [120, 290], [420, 50], [460, 270], [330, 30], [40, 190], [470, 160]].map(([x, y]) => g(x, y, 0.5, p('M0-26L7-7L26 0L7 7L0 26L-7 7L-26 0L-7-7z', '#fff', 0))).join('') + `<circle cx="250" cy="185" r="150" fill="#fde047" opacity=".45"/><circle cx="250" cy="185" r="125" fill="#fff" opacity=".55"/>` + g(250, 185, 1.05, potato({ eye: 'wide', m: 'open', col: '#ffe08a' })) + '</svg>'
    + p('M500 0V1400M0 350H1000M0 700H1000M0 1050H1000', 'none', 10) + r(5, 5, 990, 1390, 'none', 0, 10)),
  fish: () => svg(1000, 640, bg(1000, 640, '#6fd0ea', '#1f6fa8') + p('M-20 600Q200 560 420 600T1020 590V660H-20z', '#e8cf94') + p('M80 600C60 540 110 520 90 460M130 606C120 560 150 540 140 500M920 600C900 540 950 520 930 450', 'none', 0, 'stroke="#2f8f5b" stroke-width="20" stroke-linecap="round"')
    + g(140, 300, 0.55, fish('#ffb347', '#f08a24', 1, 'shut')) + g(385, 300, 0.95, fish('#ff7d7d', '#d94f5c')) + g(780, 300, 0.92, jaws())
    + [[90, 160, 12], [110, 120, 18], [330, 150, 14], [350, 110, 9], [600, 90, 16]].map(([x, y, R]) => `<circle cx="${x}" cy="${y}" r="${R}" fill="none" stroke="#fff" stroke-width="5" opacity=".8"/>`).join('')),
  panic: () => svg(1000, 1000, `<svg x="0" y="0" width="500" height="500" viewBox="0 0 500 500">` + bg(500, 500, '#cfeafe', '#eef8ff', 'a1') + g(250, 340, 1.75, penguin({ eye: 'shut' })) + p('M40 440H460', 'none', 0) + '</svg>'
    + `<svg x="0" y="500" width="500" height="500" viewBox="0 0 500 500">` + bg(500, 500, '#ff9d6e', '#e5313d', 'a2') + rays(250, 300, 500, 18, '#ffd84d', 0.5) + g(250, 340, 1.75, penguin({ eye: 'wide', m: 'open' })) + drop(70, 180, 1.2, '#6cc7f5', 30) + drop(430, 180, 1.2, '#6cc7f5', -30) + drop(40, 290, 0.9, '#6cc7f5', 50) + drop(462, 290, 0.9, '#6cc7f5', -50) + '</svg>'
    + `<rect x="500" width="500" height="1000" fill="#fff"/>` + p('M500 0V1000M0 500H1000', 'none', 10) + r(5, 5, 990, 990, 'none', 0, 10)),
  versus: () => svg(1000, 860, bg(1000, 860, '#ffc9a3', '#ffe8d4') + r(-20, 720, 1040, 160, '#c98e62') + e(665, 742, 240, 26, '#a56f48', 0) + g(665, 420, 1.5, goose({ eye: 'angry' }), 0, -1) + e(170, 756, 74, 12, '#a56f48', 0) + p('M130 690C124 720 130 750 140 754H200C210 750 216 720 210 690z', '#efb676') + g(170, 650, 0.62, hamster({ eye: 'wide', m: 'o', lx: 0.7 }))),
  // Charts and signs
  iceberg: () => svg(1000, 1300, bg(1000, 1300, '#d9f1ff', '#bfe4fb') + `<defs><linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a9ad4"/><stop offset="1" stop-color="#071a33"/></linearGradient><linearGradient id="ice" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c8ecff"/><stop offset="1" stop-color="#3f7fb5"/></linearGradient></defs><rect y="300" width="1000" height="1000" fill="url(#sea)"/>`
    + p('M330 306L400 170L470 200L530 80L610 180L660 160L720 306z', '#fff', 9) + p('M530 80L510 200L560 306M400 170L420 306', 'none', 5) + p('M230 306H800L890 470L840 700L700 930L590 1180L500 1250L420 1120L300 900L170 690L140 480z', 'url(#ice)', 9)
    + p('M140 480L330 420L520 520L890 470M170 690L420 640L640 740L840 700M300 900L480 860L700 930', 'none', 0, 'stroke="#fff" stroke-width="5" opacity=".35"') + p('M-20 306Q60 286 140 306T300 306T460 306T620 306T780 306T1020 300', 'none', 0, 'stroke="#fff" stroke-width="12" opacity=".9"')),
  pie: () => svg(1000, 900, `<rect width="1000" height="900" fill="#fff"/>` + c(330, 520, 250, '#db2777', 9) + p('M330 520L330 270A250 250 0 0 1 482 322z', '#fbbf24', 9) + r(640, 380, 56, 56, '#fbbf24', 8, 7) + r(640, 580, 56, 56, '#db2777', 8, 7)),
  roadsign: () => svg(1000, 1000, bg(1000, 1000, '#9bd3f5', '#e2f4fe') + p('M-20 820Q300 760 520 800T1020 780V1020H-20z', '#7fbf63') + r(475, 640, 50, 380, '#9aa1ad', 0) + g(500, 420, 1, r(-270, -270, 540, 540, '#ffc928', 44, 12, 'transform="rotate(45)"') + r(-240, -240, 480, 480, 'none', 30, 10, 'transform="rotate(45)"'))),
};

export const SCENE_IDS = Object.keys(SCENES);
export const scene = id => SCENES[id]?.() || null;

// ─── Stickers (transparent background) ────────────────────────────────────────

const tearDrop = '#7dd3fc';
const STICKERS = {
  // Face props
  shades: [300, 100, () => p('M10 14H290V34H278V54H266V74H190V54H178V34H122V54H110V74H34V54H22V34H10z', '#17141c', 5) + '<path d="M46 34h16v14H46zM62 48h16v14H62zM202 34h16v14h-16zM218 48h16v14h-16z" fill="#fff"/>'],
  sunglasses: [320, 130, () => g(160, 50, 1, eyes(66, 8, 34, 'glasses'))],
  hearteyes: [300, 130, () => [75, 225].map(x => g(x, 62, 1.15, p('M0 40C-60 0-44-44-18-42C-6-42 0-32 0-26C0-32 6-42 18-42C44-44 60 0 0 40z', '#ff4d6d') + p('M-26-20q2-10 12-10', 'none', 0, 'stroke="#fff" stroke-width="7" stroke-linecap="round"'))).join('')],
  laser: [460, 130, () => [[90, 65], [220, 65]].map(([x, y]) => `<path d="M${x} ${y - 14}L455 ${y - 34}V${y + 34}L${x} ${y + 14}z" fill="#ff2020" opacity=".45"/><path d="M${x} ${y - 7}L455 ${y - 15}V${y + 15}L${x} ${y + 7}z" fill="#ff5a5a"/><path d="M${x} ${y - 3}L455 ${y - 6}V${y + 6}L${x} ${y + 3}z" fill="#fff"/>`).join('') + [[90, 65], [220, 65]].map(([x, y]) => rays(x, y, 62, 8, '#ff3030', 0.7) + `<circle cx="${x}" cy="${y}" r="27" fill="#ff4a4a"/><circle cx="${x}" cy="${y}" r="13" fill="#fff"/>`).join('')],
  tears: [260, 200, () => [60, 200].map(x => p(`M${x - 24} 14Q${x} 26 ${x + 24} 14L${x + 34} 150Q${x} 210 ${x - 34} 150z`, tearDrop) + p(`M${x - 8} 40L${x - 12} 130`, 'none', 0, 'stroke="#fff" stroke-width="9" stroke-linecap="round"')).join('')],
  sweat: [110, 160, () => g(55, 80, 2.4, drop(0, 0))],
  anger: [160, 160, () => p('M58 12C62 44 44 62 12 58M102 12C98 44 116 62 148 58M58 148C62 116 44 98 12 102M102 148C98 116 116 98 148 102', 'none', 26) + p('M58 12C62 44 44 62 12 58M102 12C98 44 116 62 148 58M58 148C62 116 44 98 12 102M102 148C98 116 116 98 148 102', 'none', 0, 'stroke="#f0313d" stroke-width="14" stroke-linecap="round"')],
  blush: [300, 80, () => [55, 245].map(x => `<ellipse cx="${x}" cy="40" rx="48" ry="30" fill="#ff7b93" opacity=".75"/>` + p(`M${x - 22} 50l10-22M${x - 4} 52l10-22M${x + 14} 50l10-22`, 'none', 5)).join('')],
  clown: [110, 110, () => c(55, 55, 46, '#f0313d') + `<circle cx="40" cy="38" r="11" fill="#fff" opacity=".85"/>`],
  moustache: [280, 100, () => p('M140 34C120 6 78 12 62 40C48 62 26 62 10 46C14 86 70 96 104 82C124 74 136 62 140 52C144 62 156 74 176 82C210 96 266 86 270 46C254 62 232 62 218 40C202 12 160 6 140 34z', '#3a2418')],
  googly: [230, 120, () => c(60, 60, 50, '#fff') + c(74, 74, 22, K, 0) + c(170, 60, 50, '#fff') + c(158, 48, 22, K, 0)],
  mouthopen: [190, 156, () => g(95, 48, 2.7, mouth('open', 0, 0, 1))],
  // Things to wear
  crown: [200, 130, () => g(100, 80, 1.2, crown)],
  partyhat: [170, 210, () => p('M85 30L158 196H12z', '#7c5cff') + p('M66 74L104 74M46 118L124 118M30 160L142 160', 'none', 0, 'stroke="#ffd84d" stroke-width="14"') + p('M85 30L158 196H12z', 'none') + c(85, 28, 20, '#ff5fa2')],
  santa: [260, 200, () => p('M30 150C40 40 150 0 220 60L240 120L200 100C214 120 220 140 220 150z', '#e5313d') + r(14, 136, 226, 50, '#fff', 25) + c(238, 126, 22, '#fff')],
  chef: [220, 210, () => p('M50 190V112C-6 104 8 34 62 46C76 0 146 0 160 46C214 34 226 104 170 112V190z', '#fff') + p('M50 160H170M90 118V144M130 118V144', 'none', 6)],
  halo: [240, 90, () => e(120, 45, 104, 30, 'none', 30) + `<ellipse cx="120" cy="45" rx="104" ry="30" fill="none" stroke="#ffd84d" stroke-width="16"/>`],
  horns: [280, 120, () => p('M14 14C10 70 40 108 86 108L100 74C70 74 40 50 14 14zM266 14C270 70 240 108 194 108L180 74C210 74 240 50 266 14z', '#e5313d')],
  chain: [260, 230, () => p('M20 14C30 120 90 160 130 160C170 160 230 120 240 14', 'none', 26) + p('M20 14C30 120 90 160 130 160C170 160 230 120 240 14', 'none', 0, 'stroke="#ffcf33" stroke-width="14" stroke-dasharray="16 7"') + g(130, 184, 0.85, p('M0-42L12-13L44-13L18 6L28 38L0 18L-28 38L-18 6L-44-13L-12-13z', '#ffcf33'))],
  // Point at it
  arrow: [280, 160, () => p('M14 58H160V14L266 80L160 146V102H14z', '#f0313d')],
  curvedarrow: [260, 220, () => p('M30 200C30 90 90 50 170 60', 'none', 34) + p('M30 200C30 90 90 50 170 60', 'none', 0, 'stroke="#f0313d" stroke-width="20" stroke-linecap="round"') + p('M160 12L250 72L150 118z', '#f0313d')],
  circle: [300, 220, () => p('M60 40C130-6 290 20 284 116C278 208 80 230 30 150C-4 90 60 26 170 26', 'none', 0, 'stroke="#f0313d" stroke-width="15" stroke-linecap="round"')],
  cross: [200, 200, () => p('M30 30L170 170M170 30L30 170', 'none', 46) + p('M30 30L170 170M170 30L30 170', 'none', 0, 'stroke="#f0313d" stroke-width="30" stroke-linecap="round"')],
  tick: [220, 190, () => p('M26 104L84 160L194 30', 'none', 46) + p('M26 104L84 160L194 30', 'none', 0, 'stroke="#22b35e" stroke-width="30" stroke-linecap="round" stroke-linejoin="round"')],
  question: [330, 200, () => [[60, 130, -14, 120], [165, 140, 0, 170], [272, 130, 14, 120]].map(([x, y, a, s]) => `<text x="${x}" y="${y + s * 0.2}" font-family="Impact, Arial Black, sans-serif" font-weight="900" font-size="${s}" fill="#fff" stroke="${K}" stroke-width="14" paint-order="stroke" stroke-linejoin="round" text-anchor="middle" transform="rotate(${a} ${x} ${y})">?</text>`).join('')],
  exclaim: [110, 230, () => p('M24 14H86L74 144H36z', '#f0313d') + c(55, 190, 26, '#f0313d')],
  up: [330, 260, () => g(8, 0, 1, p('M14 230L104 140L160 190L260 74', 'none', 40) + p('M14 230L104 140L160 190L260 74', 'none', 0, 'stroke="#22b35e" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"') + p('M204 50L308 18L290 126z', '#22b35e'))],
  down: [330, 260, () => g(8, 0, 1, p('M14 30L104 120L160 70L260 186', 'none', 40) + p('M14 30L104 120L160 70L260 186', 'none', 0, 'stroke="#f0313d" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"') + p('M204 210L308 242L290 134z', '#f0313d'))],
  // Speech and effects
  speech: [420, 300, () => bubble(12, 12, 396, 210, 70, 288)],
  thought: [420, 310, () => p('M100 210C20 220-6 140 50 116C20 50 100 10 150 44C190-6 290 0 306 50C380 30 432 100 384 140C420 200 350 240 300 214C260 250 150 246 100 210z', '#fff') + c(90, 256, 20, '#fff') + c(48, 288, 12, '#fff')],
  shout: [440, 330, () => p('M220 16L262 70L338 22L336 92L426 92L370 146L430 200L342 210L352 288L268 246L224 314L186 246L96 292L104 212L12 206L68 150L10 96L100 92L92 24L176 70z', '#fff')],
  boom: [360, 340, () => p('M180 10L218 82L300 34L282 124L352 146L284 194L322 282L228 252L186 332L144 254L46 290L82 200L8 158L82 128L56 40L144 80z', '#ff7a1a') + p('M180 74L206 122L254 100L240 154L286 170L240 196L256 240L204 224L184 268L160 222L108 240L128 196L82 168L130 150L116 96L160 122z', '#ffe14d', 6)],
  fire: [200, 270, () => p('M100 256C24 250 4 180 42 124C52 150 66 152 70 142C56 90 84 40 128 14C122 60 180 92 188 158C192 214 158 256 100 256z', '#ff7a1a') + p('M100 256C62 250 54 206 80 174C90 190 98 186 102 174C104 152 116 138 124 130C124 160 148 172 146 206C144 236 126 256 100 256z', '#ffe14d', 6)],
  heart: [200, 180, () => p('M100 168C-30 90 10 10 58 14C86 16 100 40 100 52C100 40 114 16 142 14C190 10 230 90 100 168z', '#ff4d6d') + p('M46 62q4-20 24-22', 'none', 0, 'stroke="#fff" stroke-width="12" stroke-linecap="round"')],
  sparkle: [220, 220, () => g(84, 120, 1, p('M0-84L18-18L84 0L18 18L0 84L-18 18L-84 0L-18-18z', '#ffe14d')) + g(180, 50, 0.44, p('M0-84L18-18L84 0L18 18L0 84L-18 18L-84 0L-18-18z', '#ffe14d', 14)) + g(184, 178, 0.32, p('M0-84L18-18L84 0L18 18L0 84L-18 18L-84 0L-18-18z', '#ffe14d', 18))],
  speed: [600, 600, () => Array.from({ length: 44 }, (_, i) => { const a = i / 44 * Math.PI * 2, d = 0.012 + (i * 7 % 5) * 0.006, R0 = 190 + (i * 53 % 60); return `<path d="M${(300 + Math.cos(a) * R0).toFixed(0)} ${(300 + Math.sin(a) * R0).toFixed(0)}L${(300 + Math.cos(a - d) * 430).toFixed(0)} ${(300 + Math.sin(a - d) * 430).toFixed(0)}L${(300 + Math.cos(a + d) * 430).toFixed(0)} ${(300 + Math.sin(a + d) * 430).toFixed(0)}z" fill="${K}"/>`; }).join('')],
  zzz: [220, 200, () => [[40, 176, 70], [96, 130, 96], [166, 86, 124]].map(([x, y, s]) => `<text x="${x}" y="${y}" font-family="Impact, Arial Black, sans-serif" font-weight="900" font-size="${s}" fill="#8fb8ff" stroke="${K}" stroke-width="12" paint-order="stroke" stroke-linejoin="round" text-anchor="middle">Z</text>`).join('')],
  confetti: [400, 300, () => Array.from({ length: 34 }, (_, i) => { const x = 14 + (i * 97) % 366, y = 12 + (i * 61) % 270; return `<rect x="${x}" y="${y}" width="22" height="11" rx="2" fill="${['#f0313d', '#3b82f6', '#22b35e', '#ffcf33', '#a855f7', '#ff7a1a'][i % 6]}" transform="rotate(${(i * 47) % 180} ${x + 11} ${y + 5})"/>`; }).join('')],
  // The cast, cut out
  cat: [250, 240, () => g(125, 136, 1, cat())],
  catside: [250, 240, () => g(125, 136, 1, cat({ eye: 'side', lx: 1, m: 'flat' }))],
  raccoon: [230, 230, () => g(115, 122, 1, raccoon({ eye: 'wide', m: 'grin' }))],
  capybara: [220, 230, () => g(110, 112, 1, capy())],
  duck: [210, 230, () => g(105, 130, 1, duck({ eye: 'half' }))],
  penguin: [230, 220, () => g(115, 114, 1, penguin({ eye: 'wide', m: 'open' }))],
  potato: [220, 230, () => g(112, 112, 1, potato({ eye: 'half', m: 'flat' }))],
  goose: [400, 440, () => g(204, 222, 1, goose({ eye: 'angry', beak: 'open' }))],
  hamster: [240, 210, () => g(120, 106, 1, hamster())],
  toast: [240, 270, () => g(120, 146, 1, toast())],
  skull: [210, 220, () => g(105, 112, 1, skull())],
  scruff: [260, 240, () => g(130, 140, 1, scruff())],
};
export const STICKER_GROUPS = [
  ['Face props', ['shades', 'sunglasses', 'laser', 'hearteyes', 'googly', 'tears', 'sweat', 'anger', 'blush', 'clown', 'moustache', 'mouthopen']],
  ['Hats and chains', ['crown', 'partyhat', 'santa', 'chef', 'halo', 'horns', 'chain']],
  ['Point it out', ['arrow', 'curvedarrow', 'circle', 'cross', 'tick', 'question', 'exclaim', 'up', 'down']],
  ['Bubbles and effects', ['speech', 'thought', 'shout', 'boom', 'fire', 'heart', 'sparkle', 'speed', 'zzz', 'confetti']],
  ['Characters', ['cat', 'catside', 'raccoon', 'capybara', 'duck', 'penguin', 'potato', 'goose', 'hamster', 'toast', 'skull', 'scruff']],
];
export const STICKER_IDS = Object.keys(STICKERS);
export const sticker = id => { const s = STICKERS[id]; return s ? svg(s[0], s[1], s[2]()) : null; };
export const stickerSize = id => { const s = STICKERS[id]; return s ? { w: s[0], h: s[1] } : { w: 100, h: 100 }; };
