// geo-worker.js
// All heavy work on models: reading and writing files, building the ready-made models, repairing, combining and cutting.
// Gets { id, job, args }, answers { id, result } or { id, error: code }. Meshes are { pos: Float32Array, idx: Uint32Array }.

import * as F from './formats.js';
import { repair, analyze, split, overhang, bestSide, weld, joinMeshes } from './mesh.js';
import { bounds, placed, unit, cross, dot, add, scale } from './math.js';
import { makeKit } from './kit.js';
import { MODELS, settings, damage } from './models/index.js';

const V = new URL('../vendor/', import.meta.url).href;
class JobError extends Error { constructor(code) { super(code); this.code = code; } }

let kitP = null;
const kit = () => (kitP ||= (async () => {
  const [{ default: Module }, ot, qg] = await Promise.all([import(`${V}manifold/manifold.js`), import(`${V}opentype/opentype.module.js`), import(`${V}qrcodegen/qrcodegen.js`)]);
  const lib = await Module(), opentype = ot.default?.parse ? ot.default : ot, { QrCode } = qg.default || qg;
  lib.setup();
  return makeKit(lib, {
    loadFont: async f => opentype.parse(await (await fetch(`${V}fonts/${f}`)).arrayBuffer()),
    qr: text => { const q = QrCode.encodeText(text, QrCode.Ecc.MEDIUM); return { size: q.size, get: (x, y) => q.getModule(x, y) }; },
  });
})().catch(err => { kitP = null; throw err; }));

const plain = m => { const g = m.getMesh(); return { pos: new Float32Array(g.vertProperties), idx: new Uint32Array(g.triVerts) }; };
/** Moves a mesh to its own middle, so that it turns and grows around itself: { mesh, p } with p = where it was. */
function seat(mesh) {
  const b = bounds(mesh.pos);
  if (!b) return { mesh, p: [0, 0, 0] };
  const p = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]], pos = new Float32Array(mesh.pos);
  for (let i = 0; i < pos.length; i += 3) { pos[i] -= p[0]; pos[i + 1] -= p[1]; pos[i + 2] -= p[2]; }
  return { mesh: { pos, idx: mesh.idx }, p };
}
/** What the panels show about a mesh. lines = the open and doubtful edges, for drawing. */
function info(mesh) {
  const a = analyze(mesh);
  if (!a.ok) a.lines = badEdges(mesh);
  return a;
}
function badEdges({ pos, idx }) {
  const n = pos.length / 3, seen = new Map(), out = [];
  for (let i = 0; i < idx.length; i++) { const a = idx[i], b = idx[i % 3 === 2 ? i - 2 : i + 1], k = a < b ? a * n + b : b * n + a, s = seen.get(k); if (s) { s[a < b ? 0 : 1]++; } else seen.set(k, a < b ? [1, 0] : [0, 1]); }
  for (const [k, [f, g]] of seen) { if (f === 1 && g === 1) continue; if (out.length > 600000) break; const a = Math.floor(k / n), b = k % n; out.push(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2], pos[b * 3], pos[b * 3 + 1], pos[b * 3 + 2]); }
  return new Float32Array(out);
}
/** A mesh as a solid. Small faults are repaired on the way; what stays open cannot be combined. */
function solid(k, mesh) {
  const tidy = analyze(mesh).ok ? mesh : weld(mesh);
  try { const s = k.solid(tidy); if (!s.isEmpty() && s.volume() > 0) return s; } catch { /* repair below */ }
  const r = repair(mesh, { triangulate: k.triangulate });
  if (!r.after.ok) throw new JobError('open');
  try { return k.solid(r.mesh); } catch { throw new JobError('open'); }
}
const world = (k, part) => solid(k, placed(part.mesh, part.m, part.p));
function result(k, s) {
  if (s.isEmpty() || s.numTri() === 0) throw new JobError('nothing');
  const out = seat(plain(s));
  return { ...out, info: info(out.mesh) };
}

const JOBS = {
  parse({ buf, name }) {
    const r = F.read(new Uint8Array(buf), name);
    for (const p of r.parts) { p.mesh = weld(p.mesh); p.info = info(p.mesh); }      // STL stores every triangle on its own
    return r;
  },

  async build({ id, params }) {
    const k = await kit(), model = MODELS.get(id), p = settings(model, params), from = id === 'broken' ? MODELS.get(p.kind) : model, q = from === model ? p : settings(from);
    await k.useFont('archivo');
    if (q.font) await k.useFont(q.font);
    const bodies = from.build(k, q).filter(b => !b.m.isEmpty());
    if (!bodies.length) throw new JobError('nothing');
    let list = bodies.map(b => ({ mesh: plain(b.m), name: b.name || '', color: k.COLORS[b.color] || k.COLORS.orange, g: b.g ?? null }));
    if (from !== model) { const all = joinMeshes(list.slice(0, 1).map(b => b.mesh)); list = [{ ...list[0], mesh: damage(all), g: null }]; }
    return list.map(b => { const s = seat(b.mesh); return { ...b, mesh: s.mesh, p: s.p, info: info(s.mesh) }; });
  },

  info: ({ mesh }) => info(mesh),

  async repair({ mesh }) {
    const k = await kit(), r = repair(mesh, { triangulate: k.triangulate });
    // Skins that run through each other become one clean surface.
    if (r.after.ok && r.after.pieces > 1 && r.after.tris < 600000) try { const s = k.solid(r.mesh); const u = k.M.union(s.decompose()); if (!u.isEmpty() && u.volume() > 0 && Math.abs(u.volume()) <= r.after.volume * 1.0001) { const m = plain(u); if (m.idx.length !== r.mesh.idx.length) { r.mesh = m; r.count.merged = 1; } } } catch { /* stays as it is */ }
    return { mesh: r.mesh, count: r.count, before: r.before, info: info(r.mesh) };
  },

  /** union: all into one. subtract: the rest from the first. intersect: only what all share. */
  async combine({ parts, op }) {
    const k = await kit(), s = parts.map(p => world(k, p));
    if (op === 'union') return result(k, k.M.union(s));
    if (op === 'subtract') return result(k, s[0].subtract(s.length > 2 ? k.M.union(s.slice(1)) : s[1]));
    return result(k, s.slice(1).reduce((a, b) => a.intersect(b), s[0]));
  },

  /** Cuts every part at the plane normal · x = at. Gives [over, under, side]; side says where a part lies that the plane misses (1 over, -1 under). keep: both | over | under. pegs: holes in both halves and loose pins. */
  async cut({ parts, normal, at, keep, pegs, play = 0.2 }) {
    const k = await kit(), n = unit(normal), out = [], pins = [];
    for (const part of parts) {
      const s = world(k, part), b = s.boundingBox(), ends = [0, 1, 2, 3, 4, 5, 6, 7].map(i => dot(n, [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]));
      if (Math.min(...ends) >= at - 1e-4) { out.push([null, null, 1]); continue; }
      if (Math.max(...ends) <= at + 1e-4) { out.push([null, null, -1]); continue; }
      let over = s.trimByPlane(n, at), under = s.trimByPlane(n.map(v => -v), -at);
      if (over.isEmpty() || under.isEmpty()) { out.push([null, null, over.isEmpty() ? -1 : 1]); continue; }
      if (pegs && keep === 'both') {
        // Pegs sit where the cut face is widest: shrink it until little is left, and take the middle of what remains.
        const u = unit(Math.abs(n[2]) > 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 0, 1])), v = cross(n, u);
        const flat = s.transform([u[0], v[0], n[0], 0, u[1], v[1], n[1], 0, u[2], v[2], n[2], 0, 0, 0, 0, 1]), face = flat.slice(at);
        for (const piece of face.decompose()) {
          const spots = pegSpots(k, piece), r = Math.min(pegs, spots.room * 0.5);
          if (r < 1) continue;
          const depth = Math.min(r * 2.4, Math.min(at - Math.min(...ends), Math.max(...ends) - at) * 0.6);
          for (const [x, y] of spots.list) {
            const c = add(add(scale(u, x), scale(v, y)), scale(n, at)), hole = k.cyl(r + play / 2, depth * 2 + 0.6, undefined, 24).translate([0, 0, -depth - 0.3]).transform([u[0], u[1], u[2], 0, v[0], v[1], v[2], 0, n[0], n[1], n[2], 0, c[0], c[1], c[2], 1]);
            over = over.subtract(hole); under = under.subtract(hole);
            pins.push({ r, h: depth * 2 });
          }
        }
      }
      out.push([keep === 'under' ? null : result(k, over), keep === 'over' ? null : result(k, under), 0]);
    }
    const made = pins.map(({ r, h }) => result(k, k.bevelPin(r, h)));
    return { halves: out, pins: made };
  },

  async simplify({ mesh, tolerance }) {
    const k = await kit(), s = solid(k, mesh).simplify(tolerance);
    if (s.isEmpty()) throw new JobError('nothing');
    const m = plain(s);
    return { mesh: m, info: info(m) };
  },

  pieces({ mesh }) {
    const list = split(weld(mesh));
    if (list.length > 500) throw new JobError('many');
    return list.map(m => { const s = seat(m); return { ...s, info: info(s.mesh) }; });
  },

  join({ parts }) {
    const out = seat(joinMeshes(parts.map(p => placed(p.mesh, p.m, p.p))));
    return { ...out, info: info(out.mesh) };
  },

  /** The direction that should point down, and how much hangs over then and now. */
  async side({ parts }) {
    const k = await kit(), mesh = joinMeshes(parts.map(p => placed(p.mesh, p.m, [...p.p])));
    return { down: bestSide(mesh, plain(k.M.hull(pointList(mesh.pos)))) };
  },
  hang: ({ parts, deg }) => parts.map(p => { const m = placed(p.mesh, p.m, p.p); return overhang(m, deg, 0); }),

  /** Which pairs of groups run into each other. groups: lists of parts. */
  async overlaps({ groups }) {
    const k = await kit(), s = groups.map(g => { try { return k.M.union(g.map(p => world(k, p))); } catch { return null; } }), b = s.map(x => x?.boundingBox()), hits = [];
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if (s[i] && s[j] && [0, 1, 2].every(a => b[i].min[a] < b[j].max[a] - 0.01 && b[j].min[a] < b[i].max[a] - 0.01) && s[i].intersect(s[j]).volume() > 0.05) hits.push([i, j]);
    return hits;
  },

  /** Flat shapes from a drawing: [{ rings, color, rule, stroke }] in mm, later ones on top. */
  async svg({ shapes, height, step, base, round }) {
    const k = await kit(), by = new Map();
    let all = [];
    for (const s of shapes) {
      let c = null;
      if (s.stroke) c = k.join2(s.rings.filter(r => r.length > 1).map(r => k.stroke(r, Math.max(0.2, s.stroke), s.closed)));
      else { const rings = s.rings.filter(r => r.length > 2); if (rings.length) c = s.rule === 'evenodd' ? k.poly(...rings) : k.fillAll(rings); }
      if (!c || c.isEmpty()) continue;
      c = c.simplify(0.005);
      for (const [key, v] of by) by.set(key, v.subtract(c));          // what lies on top cuts into what lies below
      by.set(s.color, by.has(s.color) ? by.get(s.color).add(c) : c);
      all.push(c);
    }
    const flat = [...by].filter(([, c]) => !c.isEmpty() && c.area() > 0.01);
    if (!flat.length) throw new JobError('nothing');
    const out = [], put = (s, color, name) => { const r = result(k, s); out.push({ ...r, color, name }); };
    if (base > 0) put(k.ext(k.join2(all).offset(round, 'Round', 2, 64).intersect(k.fillAll(k.join2(all).offset(round, 'Round', 2, 64).toPolygons().filter(r => area(r) > 0))), base), '#f1f5f9', 'Base');
    flat.forEach(([color, c], i) => put(k.ext(c, height + step * i).translate([0, 0, base]), color, ''));
    return out;
  },

  write({ format, parts, options }) { const w = F.WRITERS[format]; return { data: w.write(parts, options), mime: w.mime, ext: format }; },
  /** files: name → parts. One file each, in a ZIP. */
  writeMany({ format, files, title }) { return { data: F.zipFiles(Object.fromEntries(Object.entries(files).map(([n, parts]) => [`${n}.${format}`, F.WRITERS[format].write(parts, { title })]))), mime: 'application/zip', ext: 'zip' }; },
};
const area = r => r.reduce((a, q, i) => { const n = r[(i + 1) % r.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) / 2;
function pointList(pos) { const a = []; for (let i = 0; i < pos.length; i += 3) a.push([pos[i], pos[i + 1], pos[i + 2]]); return a; }
/** Two places for pegs in a cut face, far apart, and how much room there is around them. */
function pegSpots(k, face) {
  const b = face.bounds(), w = Math.min(b.max[0] - b.min[0], b.max[1] - b.min[1]);
  let lo = 0, hi = w / 2;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (face.offset(-m, 'Round', 2, 16).isEmpty()) hi = m; else lo = m; }
  const room = lo * 0.6, pts = face.offset(-room, 'Round', 2, 16).toPolygons().flat();
  if (!pts.length) return { room: 0, list: [] };
  const mid = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]), far = (o) => pts.reduce((a, q) => (Math.hypot(q[0] - o[0], q[1] - o[1]) > Math.hypot(a[0] - o[0], a[1] - o[1]) ? q : a)), a = far(mid), c = far(a);
  return { room, list: Math.hypot(a[0] - c[0], a[1] - c[1]) > room * 2.5 ? [a, c] : [a] };
}

const buffers = (v, out = new Set()) => { if (ArrayBuffer.isView(v)) out.add(v.buffer); else if (Array.isArray(v)) { if (typeof v[0] === 'object') for (const x of v) buffers(x, out); } else if (v && typeof v === 'object') for (const x of Object.values(v)) buffers(x, out); return out; };
let chain = Promise.resolve();
self.onmessage = ({ data: { id, job, args } }) => {
  chain = chain.then(async () => {
    try {
      const result = await JOBS[job](args);
      self.postMessage({ id, result }, [...buffers(result)]);
    } catch (err) {
      const fatal = err instanceof WebAssembly.RuntimeError || /abort|memory|out of bounds/i.test(String(err?.message || err));
      if (!err?.code) console.warn(job, err);
      self.postMessage({ id, error: fatal ? 'memory' : err?.code && typeof err.code === 'string' ? err.code : 'failed', fatal });
    } finally { if (kitP) (await kitP.catch(() => null))?.free(); }
  });
};
