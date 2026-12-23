// backdrops.js
// Coloured backgrounds for titles, intros and empty template slots. They are drawn,
// not loaded, so their colours stay editable. Most of them drift slowly.

export const BACKDROPS = [
  { id: 'plain', label: 'Plain colour' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'glow', label: 'Glow' },
  { id: 'rays', label: 'Rays' },
  { id: 'stripes', label: 'Stripes' },
  { id: 'dots', label: 'Dots' },
  { id: 'rings', label: 'Rings' },
  { id: 'spotlight', label: 'Spotlight' },
];

/** Paint a backdrop of size W × H at t seconds after its start. */
export function drawBackdrop(ctx, { look = 'plain', colors = ['#7c3aed', '#1e1b4b'] }, W, H, t = 0) {
  const [a, b = a] = colors, R = Math.hypot(W, H) / 2, m = Math.min(W, H);
  ctx.save();
  ctx.fillStyle = look === 'plain' ? a : b;
  ctx.fillRect(0, 0, W, H);
  const soft = (x, y, r, col, alpha) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(col, alpha)); g.addColorStop(0.5, rgba(col, alpha * 0.45)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  };
  if (look === 'gradient') {
    const ang = -0.9 + Math.sin(t * 0.25) * 0.5, dx = Math.cos(ang) * R, dy = Math.sin(ang) * R;
    const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    g.addColorStop(0, b); g.addColorStop(1, a);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else if (look === 'glow') {
    soft(W * (0.24 + 0.08 * Math.sin(t * 0.5)), H * (0.3 + 0.1 * Math.cos(t * 0.4)), R * 1.05, a, 0.95);
    soft(W * (0.85 + 0.06 * Math.cos(t * 0.45)), H * (0.85 + 0.08 * Math.sin(t * 0.55)), R * 0.9, mix(a, '#ffffff', 0.25), 0.6);
  } else if (look === 'rays') {
    const n = 14, spin = t * 0.06;
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = a;
    for (let i = 0; i < n; i++) {
      const p = spin + i * 2 * Math.PI / n;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(p) * R * 1.2, Math.sin(p) * R * 1.2);
      ctx.lineTo(Math.cos(p + Math.PI / n) * R * 1.2, Math.sin(p + Math.PI / n) * R * 1.2);
      ctx.fill();
    }
  } else if (look === 'stripes') {
    const w = m * 0.13, off = (t * m * 0.05) % (w * 2);
    ctx.translate(W / 2, H / 2); ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = a;
    for (let x = -R - w * 2 + off; x < R + w * 2; x += w * 2) ctx.fillRect(x, -R - 4, w, R * 2 + 8);
  } else if (look === 'dots') {
    const s = m * 0.075, off = (t * s * 0.35) % s;
    ctx.fillStyle = a;
    ctx.beginPath();
    for (let y = -s + off, r = 0; y < H + s; y += s, r++) for (let x = -s + off; x < W + s; x += s) { ctx.moveTo(x + s * 0.13, y); ctx.arc(x, y, s * 0.13, 0, 7); }
    ctx.fill();
  } else if (look === 'rings') {
    const s = m * 0.15, off = (t * s * 0.3) % (s * 2);
    ctx.strokeStyle = a; ctx.lineWidth = s;
    for (let r = off; r < R * 1.2 + s; r += s * 2) { ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, Math.max(0.1, r), 0, 7); ctx.stroke(); }
  } else if (look === 'spotlight') {
    soft(W / 2, H * 0.42, R * 1.15, a, 1);
  }
  ctx.restore();
}

function rgb(hex) { const n = parseInt(String(hex).replace('#', ''), 16) || 0; return [n >> 16, (n >> 8) & 255, n & 255]; }
export function rgba(hex, a) { return `rgba(${rgb(hex).join(',')},${a})`; }
export function mix(a, b, k) { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; }
/** Black or white, whichever reads better on the colour. */
export function inkOn(hex) { const [r, g, b] = rgb(hex); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111111' : '#ffffff'; }
