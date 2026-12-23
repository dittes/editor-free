// transitions.js
// Transitions between two clips that touch on a video track. A transition belongs to
// the second clip (clip.transition = {type, dur, dir}) and plays during its first
// seconds, while the first clip runs on underneath: with its unused footage if there
// is some, otherwise with its last picture held. The video keeps its length, so music
// and subtitles stay in place.
//
// compose() mixes two full-frame pictures; preview, export and the sample cards in the
// sidebar all use it.

const inOut = p => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const smooth = p => p * p * (3 - 2 * p);
const VEC = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

export const TRANSITIONS = [
  { id: 'fade', label: 'Crossfade' },
  { id: 'black', label: 'Dip to black' },
  { id: 'white', label: 'Dip to white' },
  { id: 'push', label: 'Push', dir: true },
  { id: 'cover', label: 'Slide over', dir: true },
  { id: 'wipe', label: 'Wipe', dir: true },
  { id: 'zoom', label: 'Zoom through' },
  { id: 'blur', label: 'Blur' },
  { id: 'circle', label: 'Circle' },
  { id: 'blinds', label: 'Blinds' },
  { id: 'spin', label: 'Spin' },
  { id: 'glitch', label: 'Glitch' },
];
export const DIRECTIONS = [['left', 'To the left'], ['right', 'To the right'], ['up', 'Upwards'], ['down', 'Downwards']];
export const DEFAULT_TRANSITION = { type: 'fade', dur: 0.6, dir: 'left' };

export function makeLayer(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Soft focus without ctx.filter (Safari has none): draw small, then large again. */
function drawSoft(ctx, img, W, H, amount, alpha) {
  if (alpha <= 0) return;
  ctx.globalAlpha = alpha;
  if (amount < 0.02) { ctx.drawImage(img, 0, 0, W, H); return; }
  const f = 1 / (1 + amount * Math.min(W, H) / 22);
  let w = Math.max(6, Math.round(W * f)), h = Math.max(6, Math.round(H * f));
  const small = makeLayer(w, h), s = small.getContext('2d');
  s.imageSmoothingQuality = 'high';
  s.drawImage(img, 0, 0, w, h);
  // Two gentle steps up hide the blocks a single step would show
  const mid = makeLayer(Math.max(w, Math.round(W * Math.sqrt(f))), Math.max(h, Math.round(H * Math.sqrt(f))));
  const m = mid.getContext('2d');
  m.imageSmoothingQuality = 'high';
  m.drawImage(small, 0, 0, mid.width, mid.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mid, 0, 0, W, H);
}

/** Draw the state p (0…1) of a transition from picture a to picture b, both W × H. */
export function compose(ctx, { type, dir = 'left' }, a, b, p, W, H) {
  const [vx, vy] = VEC[dir] || VEC.left;
  const e = inOut(p);
  ctx.save();
  switch (type) {
    case 'black': case 'white': {
      const first = p < 0.5;
      ctx.drawImage(first ? a : b, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = smooth(first ? p * 2 : 2 - p * 2);
      ctx.fillStyle = type === 'black' ? '#000' : '#fff';
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'push':
      ctx.drawImage(a, vx * W * e, vy * H * e);
      ctx.drawImage(b, vx * W * (e - 1), vy * H * (e - 1));
      break;
    case 'cover': {
      const x = vx * W * (e - 1), y = vy * H * (e - 1);
      ctx.drawImage(a, vx * W * e * 0.25, vy * H * e * 0.25);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.globalAlpha = 0.4 * e; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.rect(x, y, W, H); ctx.clip(); ctx.clearRect(x, y, W, H);
      ctx.drawImage(b, x, y);
      break;
    }
    case 'wipe': {
      ctx.drawImage(a, 0, 0);
      const x = vx < 0 ? W * (1 - e) : 0, y = vy < 0 ? H * (1 - e) : 0;
      const w = vx ? W * e : W, h = vy ? H * e : H;
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.clearRect(x, y, w, h);
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'zoom': {
      const sa = 1 + e * 1.6, sb = 0.55 + 0.45 * e, k = smooth(Math.max(0, Math.min(1, (p - 0.25) / 0.5)));
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(a, (W - W * sa) / 2, (H - H * sa) / 2, W * sa, H * sa);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = k;
      ctx.drawImage(b, (W - W * sb) / 2, (H - H * sb) / 2, W * sb, H * sb);
      break;
    }
    case 'blur': {
      const amt = Math.sin(Math.PI * p), k = smooth(Math.max(0, Math.min(1, (p - 0.3) / 0.4)));
      drawSoft(ctx, a, W, H, amt, 1 - k);
      ctx.globalCompositeOperation = 'lighter';
      drawSoft(ctx, b, W, H, amt, k);
      break;
    }
    case 'circle': {
      ctx.drawImage(a, 0, 0);
      ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * e, 0, Math.PI * 2); ctx.clip();
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'blinds': {
      const n = W >= H ? 10 : 6, bw = W / n;
      ctx.drawImage(a, 0, 0);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const q = inOut(Math.max(0, Math.min(1, p * 1.6 - 0.6 * i / (n - 1))));
        if (q > 0) ctx.rect(i * bw - 0.5, 0, bw * q + (q === 1 ? 1 : 0), H);
      }
      ctx.clip(); ctx.clearRect(0, 0, W, H);
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'spin': {
      const first = p < 0.5, q = first ? p * 2 : 2 - p * 2, s = 1 - 0.75 * q * q;
      ctx.translate(W / 2, H / 2);
      ctx.rotate((first ? 1 : -1) * q * q * Math.PI);
      ctx.scale(s, s);
      ctx.globalAlpha = 1 - 0.6 * q * q;
      ctx.drawImage(first ? a : b, -W / 2, -H / 2);
      break;
    }
    case 'glitch': {
      const img = p < 0.5 ? a : b, amt = Math.sin(Math.PI * p), tick = Math.floor(p * 14), rnd = i => { const v = Math.sin((i + 1) * 91.7 + tick * 47.3) * 43758.5; return v - Math.floor(v); };
      ctx.drawImage(img, 0, 0);
      const n = 14, sh = Math.ceil(H / n);
      for (let i = 0; i < n; i++) {
        if (rnd(i) > 0.35 + amt * 0.6) continue;
        const dx = (rnd(i + 50) - 0.5) * W * 0.3 * amt, y = i * sh;
        ctx.save(); ctx.beginPath(); ctx.rect(0, y, W, sh); ctx.clip();
        ctx.drawImage(rnd(i + 90) < 0.5 ? a : b, dx, 0);
        ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = 0.22 * amt;
        ctx.fillStyle = i % 2 ? '#0ff' : '#f0f'; ctx.fillRect(0, y, W, sh);
        ctx.restore();
      }
      break;
    }
    default:
      ctx.globalAlpha = 1 - smooth(p); ctx.drawImage(a, 0, 0);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = smooth(p);
      ctx.drawImage(b, 0, 0);
  }
  ctx.restore();
}
