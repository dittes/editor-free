// effects.js
// Colour looks and the green screen, calculated by the graphics card (WebGL). Used by render.js for
// the preview and every export. It also does the plain colour settings in browsers whose canvas has
// no filter (Safari).
//
//   clip.fx  = { look, amount, warmth, vignette }       amount and vignette 0…1, warmth −1…1
//   clip.key = { color: '#00b140', range, soft }        this colour becomes transparent

const LOOK_LIST = [
  // sat, con: factors; low, high: colour added to the dark and to the light parts; fade: lifts black; mono: 0…1
  { id: 'vivid', label: 'Vivid', sat: 1.35, con: 1.1 },
  { id: 'warm', label: 'Warm', sat: 1.08, con: 1.02, low: [0.02, 0, -0.03], high: [0.07, 0.025, -0.07] },
  { id: 'cool', label: 'Cool', sat: 0.95, con: 1.04, low: [-0.03, 0, 0.05], high: [-0.05, 0.005, 0.05] },
  { id: 'cinema', label: 'Cinema', sat: 1.05, con: 1.14, low: [-0.06, 0.015, 0.06], high: [0.08, 0.02, -0.07] },
  { id: 'film', label: 'Film', sat: 0.86, con: 0.94, low: [0, 0.02, 0.015], high: [0.03, 0.015, -0.03], fade: 0.07 },
  { id: 'vintage', label: 'Vintage', sat: 0.68, con: 0.92, low: [0.06, 0.02, 0.03], high: [0.06, 0.02, -0.1], fade: 0.09 },
  { id: 'mono', label: 'Black and white', con: 1.12, mono: 1 },
  { id: 'sepia', label: 'Sepia', con: 1, mono: 1, low: [0.05, 0.01, -0.04], high: [0.08, 0.01, -0.12], fade: 0.03 },
];
export const LOOKS = [{ id: '', label: 'Original' }, ...LOOK_LIST];
export const NO_FX = { look: '', amount: 1, warmth: 0, vignette: 0 };
export const DEFAULT_KEY = { color: '#00b140', range: 0.35, soft: 0.25 };

export const hasFx = c => !!c.fx && !!((c.fx.look && c.fx.amount > 0) || c.fx.warmth || c.fx.vignette);

const VERTEX = 'attribute vec2 p; varying vec2 uv; void main() { uv = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }';
const FRAGMENT = `precision highp float;
varying vec2 uv;
uniform sampler2D img;
uniform vec2 px;                       // size of one pixel
uniform vec3 basic;                    // brightness, contrast, saturation
uniform float warmth, vignette, amount, sat, con, fade, mono;
uniform vec3 low, high;
uniform bool keyed;
uniform vec3 key;
uniform vec2 range;                    // where transparency ends, where the picture is solid
const vec3 L = vec3(.2126, .7152, .0722);
vec2 chroma(vec3 c) { return vec2(dot(c, vec3(-.1146, -.3854, .5)), dot(c, vec3(.5, -.4542, -.0458))); }
void main() {
  vec4 t = texture2D(img, uv);
  vec3 c = t.a > 0. ? t.rgb / t.a : t.rgb;
  float a = t.a;
  if (keyed) {
    // Video stores colour more coarsely than brightness: averaging over neighbours gives calmer edges
    vec2 m = chroma(c) * 2.;
    m += chroma(texture2D(img, uv + vec2(px.x, 0.)).rgb) + chroma(texture2D(img, uv - vec2(px.x, 0.)).rgb);
    m += chroma(texture2D(img, uv + vec2(0., px.y)).rgb) + chroma(texture2D(img, uv - vec2(0., px.y)).rgb);
    vec2 k = chroma(key);
    // Shadows on the cloth have the same hue but less colour: distance across the hue counts more than along it
    vec2 dir = k / max(length(k), .001), q = m / 6.;
    float along = dot(q, dir), across = abs(dot(q, vec2(-dir.y, dir.x))), strong = length(k);
    float d = length(vec2(max(0., strong - along) * .62, across * 1.25));
    a *= smoothstep(range.x, range.y, d);
    // Light reflected by the cloth: no more of its colour than of the other two
    if (key.g >= key.r && key.g >= key.b) c.g = min(c.g, max(c.r, c.b) * .92 + min(c.r, c.b) * .08);
    else if (key.b >= key.r) c.b = min(c.b, max(c.r, c.g));
    else c.r = min(c.r, max(c.g, c.b));
  }
  c = clamp(c * basic.x, 0., 1.);
  c = clamp((c - .5) * basic.y + .5, 0., 1.);
  c = clamp(mix(vec3(dot(c, L)), c, basic.z), 0., 1.);
  c *= vec3(1. + warmth * .16, 1. + warmth * .02, 1. - warmth * .2);
  float l = dot(clamp(c, 0., 1.), L);
  vec3 g = mix(mix(vec3(l), c, sat), vec3(l), mono);
  g = (g - .5) * con + .5;
  g += low * (1. - l) * min(1., l * 4. + .25) + high * l;
  g = g * (1. - fade) + fade;
  c = mix(c, g, amount);
  vec2 v = (uv - .5) * 1.25;
  c *= 1. - vignette * smoothstep(.22, .95, dot(v, v) * 1.5);
  gl_FragColor = vec4(clamp(c, 0., 1.) * a, a);
}`;

const NAMES = ['px', 'basic', 'warmth', 'vignette', 'amount', 'sat', 'con', 'fade', 'mono', 'low', 'high', 'keyed', 'key', 'range'];
const make = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

let gpu;      // undefined: not tried, null: not available
function start() {
  const canvas = make(2, 2), gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('effects', gl.getProgramInfoLog(prog)); return null; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const plain = make(2, 2);
  return { canvas, gl, at: Object.fromEntries(NAMES.map(n => [n, gl.getUniformLocation(prog, n)])), plain, ctx: plain.getContext('2d'), max: Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)) };
}

const rgb = hex => { const n = parseInt(hex.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

/**
 * A part of a picture (sx, sy, sw, sh) with the colours of clip c, about w × h pixels large.
 * Returns a canvas that is only valid until the next call, or null without WebGL.
 */
export function applyEffects(img, sx, sy, sw, sh, w, h, c) {
  if (gpu?.gl.isContextLost()) gpu = undefined;
  if (gpu === undefined) { try { gpu = start(); } catch { gpu = null; } }
  if (!gpu) return null;
  const { gl, at, canvas, plain, ctx, max } = gpu;
  const k = Math.min(1, max / Math.max(w, h), Math.max(sw / w, sh / h));   // never larger than the picture itself
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k));
  if (plain.width !== w || plain.height !== h) { plain.width = canvas.width = w; plain.height = canvas.height = h; gl.viewport(0, 0, w, h); }
  else ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plain);
  const col = c.color || {}, fx = { ...NO_FX, ...c.fx }, look = LOOK_LIST.find(l => l.id === fx.look);
  gl.uniform2f(at.px, 1 / w, 1 / h);
  gl.uniform3f(at.basic, col.brightness ?? 1, col.contrast ?? 1, col.saturation ?? 1);
  gl.uniform1f(at.warmth, fx.warmth); gl.uniform1f(at.vignette, fx.vignette);
  gl.uniform1f(at.amount, look ? fx.amount : 0);
  gl.uniform1f(at.sat, look?.sat ?? 1); gl.uniform1f(at.con, look?.con ?? 1); gl.uniform1f(at.fade, look?.fade ?? 0); gl.uniform1f(at.mono, look?.mono ?? 0);
  gl.uniform3fv(at.low, look?.low || [0, 0, 0]); gl.uniform3fv(at.high, look?.high || [0, 0, 0]);
  gl.uniform1i(at.keyed, c.key ? 1 : 0);
  if (c.key) {
    const r = 0.02 + c.key.range * 0.36;
    gl.uniform3fv(at.key, rgb(c.key.color)); gl.uniform2f(at.range, r, r + 0.012 + c.key.soft * 0.2);
  }
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return canvas;
}

/** The colour of the cloth behind a person: the strongest colour along the edges of the picture. */
export function findKeyColor(img, w, h) {
  const W = 64, H = 40, c = make(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x > 6 && x < W - 7 && y > 5) continue;
    const i = (y * W + x) * 4, [r, gr, b] = [d[i], d[i + 1], d[i + 2]], hi = Math.max(r, gr, b), lo = Math.min(r, gr, b), s = hi - lo;
    if (s < 40 || s < hi * 0.3) continue;
    const hue = (hi === r ? (gr - b) / s + 6 : hi === gr ? (b - r) / s + 2 : (r - gr) / s + 4) % 6, bin = bins[Math.floor(hue * 4) % 24];
    bin[0] += r * s; bin[1] += gr * s; bin[2] += b * s; bin[3] += s;
  }
  // Cloths are green (90–180°) or blue (195–255°): a wall of another colour only counts where there is much of it
  const weigh = b => b[3] * ([6, 7, 8, 9, 10, 11, 13, 14, 15, 16].includes(bins.indexOf(b)) ? 4 : 1);
  const best = bins.reduce((a, b) => (weigh(b) > weigh(a) ? b : a));
  return best[3] > 2000 ? toHex(best.slice(0, 3).map(v => v / best[3])) : null;
}
export const toHex = p => '#' + [...p].slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
