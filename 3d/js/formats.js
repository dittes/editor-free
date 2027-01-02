// formats.js
// Reads and writes 3D files: STL, 3MF, OBJ, PLY and GLB. Lengths are millimetres, z points up.
// Reading gives { parts: [{ name, color, mesh, m, p, group }], scene?, unit?, notes: [] }. No DOM, so it runs in the worker.

import * as Z from '../vendor/fflate/fflate.js';
import { I3, mul, apply, add, det, inverse, placed } from './math.js';

const text = b => new TextDecoder().decode(b);
const bytes = s => new TextEncoder().encode(s);
export class FileError extends Error { constructor(code) { super(code); this.code = code; } }
const MAX_TRIS = 12e6;
const hex2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
export const rgbHex = (r, g, b) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
export const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const stem = n => n.replace(/^.*[\\/]/, '').replace(/\.[^.]{1,5}$/, '') || n;

/** Growing typed array: files with millions of numbers don't fit into plain arrays nicely. */
class Grow {
  constructor(T, n = 1024) { this.T = T; this.a = new T(n); this.n = 0; }
  push3(x, y, z) { if (this.n + 3 > this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; } const { a } = this; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  done() { return this.a.slice(0, this.n); }
}

// ─── STL ──────────────────────────────────────────────────────────────────────

function readSTL(buf, name) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), n = buf.length >= 84 ? v.getUint32(80, true) : 0;
  const head = text(buf.subarray(0, 400)), ascii = /^\s*solid/i.test(head) && /facet|endsolid/i.test(text(buf.subarray(0, 2000)));
  // Many binary files start with "solid" too: the size decides.
  if (buf.length >= 84 && (84 + n * 50 === buf.length || !ascii)) {
    const count = Math.min(n, Math.floor((buf.length - 84) / 50));
    if (!count) throw new FileError(n ? 'damaged' : 'empty');
    if (count > MAX_TRIS) throw new FileError('large');
    const pos = new Float32Array(count * 9), idx = new Uint32Array(count * 3), colors = new Map();
    for (let i = 0, o = 84; i < count; i++, o += 50) {
      for (let k = 0; k < 9; k++) pos[i * 9 + k] = v.getFloat32(o + 12 + k * 4, true);
      const c = v.getUint16(o + 48, true);
      if (c & 0x8000) colors.set(c, (colors.get(c) || 0) + 1);
    }
    for (let i = 0; i < idx.length; i++) idx[i] = i;
    const top = [...colors].sort((a, b) => b[1] - a[1])[0];
    const color = top && top[1] > count / 2 ? rgbHex(...[10, 5, 0].map(s => ((top[0] >> s) & 31) * 255 / 31)) : null;
    return { parts: [{ name: stem(name), color, mesh: { pos, idx } }], notes: count < n ? ['cut'] : [] };
  }
  const src = text(buf), parts = [];
  for (const block of src.split(/^\s*endsolid[^\n]*$/im)) {
    const pos = new Grow(Float32Array), re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
    for (let m; (m = re.exec(block));) pos.push3(+m[1], +m[2], +m[3]);
    const p = pos.done().slice(0, Math.floor(pos.n / 9) * 9);
    if (!p.length) continue;
    const title = /^\s*solid[ \t]+(\S[^\n]*)/i.exec(block)?.[1].trim();
    parts.push({ name: parts.length || !title || title.length > 60 ? title?.slice(0, 60) || stem(name) : title, color: null, mesh: { pos: p, idx: Uint32Array.from({ length: p.length / 3 }, (_, i) => i) } });
  }
  if (!parts.length) throw new FileError('empty');
  if (parts.length === 1) parts[0].name = stem(name);
  return { parts, notes: [] };
}

function writeSTL(parts) {
  const meshes = parts.map(p => placed(p.mesh, p.m, p.p)), n = meshes.reduce((s, m) => s + m.idx.length / 3, 0);
  const out = new Uint8Array(84 + n * 50), v = new DataView(out.buffer);
  out.set(bytes('Binary STL, millimetres, made with editor-free.com'));
  v.setUint32(80, n, true);
  let o = 84;
  for (const { pos, idx } of meshes) for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z) || 1;
    v.setFloat32(o, x / l, true); v.setFloat32(o + 4, y / l, true); v.setFloat32(o + 8, z / l, true);
    o += 12;
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++, o += 4) v.setFloat32(o, pos[q + k], true);
    o += 2;
  }
  return out;
}

// ─── 3MF ──────────────────────────────────────────────────────────────────────

const entities = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unxml = s => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : entities[n] ?? m));
const xml = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const attrs = s => { const o = {}; for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1].replace(/^(?!p:)\w+:/, '')] = unxml(m[2] ?? m[3]); return o; };
const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

/** 3MF writes points as rows: x' = x·m00 + y·m10 + z·m20 + m30. */
function matrix(s) {
  if (!s) return { m: I3.slice(), p: [0, 0, 0] };
  const v = s.trim().split(/\s+/).map(Number);
  if (v.length !== 12 || v.some(x => !Number.isFinite(x))) return { m: I3.slice(), p: [0, 0, 0] };
  return { m: [v[0], v[3], v[6], v[1], v[4], v[7], v[2], v[5], v[8]], p: [v[9], v[10], v[11]] };
}
const chain = (a, b) => ({ m: mul(a.m, b.m), p: add(apply(a.m, b.p), a.p) });   // first b, then a

/** One model file. Goes through the tags by hand, because these files reach hundreds of megabytes. */
function parseModel(src) {
  const model = { unit: 1, objects: new Map(), items: [], materials: new Map() };
  const re = /<(\/?)(?:\w+:)?(model|object|vertex|triangle|component|item|base|color|basematerials|colorgroup)\b([^>]*)>/g;
  let obj = null, group = null;
  for (let m; (m = re.exec(src));) {
    const [, close, tag, rest] = m;
    if (close) { if (tag === 'object') { obj.mesh = obj.pos.n ? { pos: obj.pos.done(), idx: obj.idx.done() } : null; delete obj.pos; delete obj.idx; obj = null; } continue; }
    if (tag === 'vertex') {
      if (!obj) continue;
      const x = /\bx\s*=\s*["']([^"']*)/.exec(rest), y = /\by\s*=\s*["']([^"']*)/.exec(rest), z = /\bz\s*=\s*["']([^"']*)/.exec(rest);
      obj.pos.push3(+x?.[1], +y?.[1], +z?.[1]);
    } else if (tag === 'triangle') {
      if (!obj) continue;
      const a = /\bv1\s*=\s*["'](\d+)/.exec(rest), b = /\bv2\s*=\s*["'](\d+)/.exec(rest), c = /\bv3\s*=\s*["'](\d+)/.exec(rest);
      if (a && b && c) obj.idx.push3(+a[1], +b[1], +c[1]);
      if (!obj.tint && rest.includes('pid')) { const t = attrs(rest); if (t.pid) obj.tint = [t.pid, +(t.p1 || 0)]; }
      if (obj.idx.n > MAX_TRIS * 3) throw new FileError('large');
    } else {
      const t = attrs(rest);
      if (tag === 'model') model.unit = UNITS[t.unit] || 1;
      else if (tag === 'object') { obj = { id: t.id, type: t.type || 'model', name: t.name || '', tint: t.pid ? [t.pid, +(t.pindex || 0)] : null, pos: new Grow(Float32Array), idx: new Grow(Uint32Array), components: [] }; model.objects.set(t.id, obj); if (/\/\s*$/.test(rest)) obj = null; } else if (tag === 'component') obj?.components.push({ id: t.objectid, path: t['p:path'] || '', at: matrix(t.transform) });
      else if (tag === 'item') { if (t.printable !== '0') model.items.push({ id: t.objectid, path: t['p:path'] || '', at: matrix(t.transform) }); } else if (tag === 'basematerials' || tag === 'colorgroup') model.materials.set(t.id, group = []);
      else if (tag === 'base') group?.push(t.displaycolor); else if (tag === 'color') group?.push(t.color);
    }
  }
  return model;
}

const OWN = 'Metadata/3d-studio.json';
function read3MF(buf, name) {
  let zip;
  try { zip = Z.unzipSync(buf, { filter: f => /\.(model|config|json|rels)$/i.test(f.name) && f.originalSize < 1.5e9 }); } catch { throw new FileError('damaged'); }
  const files = new Map(Object.entries(zip).map(([k, v]) => [k.replace(/^\//, '').toLowerCase(), v]));
  const rels = files.get('_rels/.rels'), target = rels && [...text(rels).matchAll(/<Relationship\b([^>]*)>/gi)].map(m => attrs(m[1])).find(r => /3dmodel$/i.test(r.Type || ''))?.Target;
  const root = (target || '3D/3dmodel.model').replace(/^\//, '').toLowerCase(), models = new Map();
  const load = path => {
    const k = (path || root).replace(/^\//, '').toLowerCase();
    if (!models.has(k)) { const f = files.get(k) || (k === root ? [...files].find(([n]) => n.endsWith('.model'))?.[1] : null); models.set(k, f ? parseModel(text(f)) : null); files.delete(k); }
    return models.get(k);
  };
  const main = load('');
  if (!main) throw new FileError('damaged');
  // Bambu Studio and OrcaSlicer keep names and filament colours in files of their own.
  const names = new Map(), filament = new Map(), settings = files.get('metadata/model_settings.config'), project = files.get('metadata/project_settings.config');
  let palette = [];
  try { palette = (JSON.parse(text(project)).filament_colour || []).map(c => String(c).slice(0, 7)); } catch { /* another program */ }
  if (settings) {
    const s = text(settings);
    for (const o of s.split(/<object\b/).slice(1)) {
      const oid = /^[^>]*\bid="(\d+)"/.exec(o)?.[1], [headPart, ...ps] = o.split(/<part\b/), meta = (t, k) => { const m = new RegExp(`<metadata key="${k}" value="([^"]*)"`).exec(t); return m ? unxml(m[1]) : ''; };
      names.set(oid, meta(headPart, 'name'));
      const ext = meta(headPart, 'extruder');
      for (const p of ps) { const pid = /^[^>]*\bid="(\d+)"/.exec(p)?.[1]; names.set(`${oid}/${pid}`, meta(p, 'name')); filament.set(`${oid}/${pid}`, meta(p, 'extruder') || ext); if (/subtype="(modifier_part|support_\w+|negative_part)"/.test(p.slice(0, 120))) filament.set(`${oid}/${pid}`, 'skip'); }
      filament.set(oid, ext);
    }
  }
  const good = c => (/^#[0-9a-f]{6}/i.test(c || '') ? c.slice(0, 7).toLowerCase() : null);
  const parts = [], out = [];
  let group = 0;
  const walk = (model, path, id, at, top, color, depth) => {
    const o = model?.objects.get(id);
    if (!o || depth > 12) return;
    const key = top === id && depth === 0 ? id : `${top}/${id}`, fil = filament.get(key);
    if (fil === 'skip') return;
    const own = o.tint && good(model.materials.get(o.tint[0])?.[o.tint[1]]), tint = own || good(palette[+fil - 1]) || color;
    if (o.mesh && o.type !== 'support' && o.type !== 'solidsupport') {
      const k = model.unit, bad = o.mesh.idx.some(v => v * 3 >= o.mesh.pos.length);
      if (bad) throw new FileError('damaged');
      parts.push({ oid: path ? undefined : id, name: o.name || names.get(key) || names.get(top) || '', color: tint, mesh: o.mesh, m: at.m.map(v => v * k), p: at.p.map(v => v * k), group });
    }
    for (const c of o.components) walk(c.path ? load(c.path) : model, c.path || path, c.id, chain(at, c.at), top, tint, depth + 1);
  };
  const items = main.items.length ? main.items : [...main.objects.keys()].map(id => ({ id, path: '', at: matrix('') }));
  for (const it of items) { group++; const from = parts.length; walk(it.path ? load(it.path) : main, it.path, it.id, it.at, it.id, null, 0); if (parts.length - from === 1) delete parts[from].group; }
  for (const p of parts) out.push({ ...p, name: p.name || stem(name) });
  if (!out.length) throw new FileError('empty');
  let scene = null;
  try { scene = JSON.parse(text(files.get(OWN.toLowerCase()))); } catch { /* from another program */ }
  // Mirrored parts are written as they look, because slicers dislike mirroring matrices. Our notes say how they were turned, so that they stay editable.
  for (const p of out) { const m = scene?.app === '3dstudio' && p.oid ? scene.parts?.[p.oid]?.m : null; if (Array.isArray(m) && m.length === 9 && m.every(Number.isFinite) && Math.abs(det(m)) > 1e-9) { p.mesh = placed(p.mesh, inverse(m), [0, 0, 0]); p.m = mul(p.m, m); } }
  return { parts: out, scene, notes: [] };
}

const num = v => { const s = String(Math.round(v * 1e5) / 1e5); return s === '-0' ? '0' : s; };
function write3MF(parts, { title = '', scene = null, thumb = null } = {}) {
  const colors = [...new Set(parts.map(p => p.color))], res = [], build = [];
  res.push(`<basematerials id="1">${colors.map(c => `<base name="${c}" displaycolor="${c.toUpperCase()}FF"/>`).join('')}</basematerials>`);
  // Parts of one group stay together: each part is an object, the group refers to them.
  let id = 2;
  const groups = new Map(), at = (m, p) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8], ...p].map(v => +v.toFixed(7)).join(' ');
  for (const part of parts) {
    const mirrored = det(part.m) < 0, mesh = mirrored ? placed(part.mesh, part.m, [0, 0, 0]) : part.mesh, m = mirrored ? I3 : part.m;
    const { pos, idx } = mesh, v = [], f = [];
    for (let i = 0; i < pos.length; i += 3) v.push(`<vertex x="${num(pos[i])}" y="${num(pos[i + 1])}" z="${num(pos[i + 2])}"/>`);
    for (let i = 0; i < idx.length; i += 3) f.push(`<triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}"/>`);
    res.push(`<object id="${id}" type="model" name="${xml(part.name)}" pid="1" pindex="${colors.indexOf(part.color)}"><mesh><vertices>${v.join('')}</vertices><triangles>${f.join('')}</triangles></mesh></object>`);
    const ref = { id: id++, t: at(m, part.p) };
    if (part.group) { if (!groups.has(part.group)) groups.set(part.group, []); groups.get(part.group).push(ref); } else build.push(ref);
  }
  for (const list of groups.values()) {
    res.push(`<object id="${id}" type="model"><components>${list.map(r => `<component objectid="${r.id}" transform="${r.t}"/>`).join('')}</components></object>`);
    build.push({ id: id++, t: '1 0 0 0 1 0 0 0 1 0 0 0' });
  }
  const model = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `<metadata name="Title">${xml(title)}</metadata><metadata name="Application">3D Studio, editor-free.com</metadata>`,
    '<resources>', ...res, '</resources>', `<build>${build.map(b => `<item objectid="${b.id}" transform="${b.t}"/>`).join('')}</build>`, '</model>'].join('\n');
  const files = {
    '[Content_Types].xml': bytes('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="json" ContentType="application/json"/></Types>'),
    '_rels/.rels': bytes(`<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>${thumb ? '<Relationship Target="/Metadata/thumbnail.png" Id="rel1" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail"/>' : ''}</Relationships>`),
    '3D/3dmodel.model': bytes(model),
  };
  if (thumb) files['Metadata/thumbnail.png'] = [thumb, { level: 0 }];
  if (scene) files[OWN] = bytes(JSON.stringify(scene));
  return Z.zipSync(files, { level: 6 });
}

// ─── OBJ ──────────────────────────────────────────────────────────────────────

function readOBJ(buf, name) {
  const V = new Grow(Float32Array), parts = [];
  let cur = null, color = null;
  const start = title => { cur = { name: title, color, tri: new Grow(Uint32Array) }; parts.push(cur); };
  for (const raw of text(buf).replace(/\\\r?\n/g, ' ').split('\n')) {
    const s = raw.trim();
    if (s[0] === 'v' && s[1] === ' ') { const [, x, y, z] = s.split(/\s+/); V.push3(+x, +y, +z); } else if (s[0] === 'f' && s[1] === ' ') {
      if (!cur) start(stem(name));
      const n = V.n / 3, c = s.split(/\s+/).slice(1).map(q => { const i = parseInt(q, 10); return i < 0 ? n + i : i - 1; });
      if (c.some(i => !(i >= 0 && i < n))) throw new FileError('damaged');
      for (let i = 2; i < c.length; i++) cur.tri.push3(c[0], c[i - 1], c[i]);
      if (cur.tri.n > MAX_TRIS * 3) throw new FileError('large');
    } else if (/^[og]\s/.test(s)) { const title = s.slice(2).trim(); if (!cur || cur.tri.n) start(title || stem(name)); else cur.name = title || cur.name; }
  }
  const pos = V.done(), list = parts.filter(p => p.tri.n);
  if (!list.length) throw new FileError('empty');
  // OBJ files come from programs where y points up. A flat, tall model tells nothing, so this stays a note for the user.
  return { parts: list.map(p => ({ name: list.length === 1 ? stem(name) : p.name, color: p.color, mesh: { pos, idx: p.tri.done() } })), notes: ['units'] };
}
function writeOBJ(parts) {
  const out = ['# Made with editor-free.com, millimetres, z up'];
  let n = 1;
  for (const p of parts) {
    const { pos, idx } = placed(p.mesh, p.m, p.p);
    out.push(`o ${p.name.replace(/\s+/g, '_')}`);
    for (let i = 0; i < pos.length; i += 3) out.push(`v ${num(pos[i])} ${num(pos[i + 1])} ${num(pos[i + 2])}`);
    for (let i = 0; i < idx.length; i += 3) out.push(`f ${idx[i] + n} ${idx[i + 1] + n} ${idx[i + 2] + n}`);
    n += pos.length / 3;
  }
  return bytes(`${out.join('\n')}\n`);
}

// ─── PLY ──────────────────────────────────────────────────────────────────────

const PLY = { char: ['Int8', 1], int8: ['Int8', 1], uchar: ['Uint8', 1], uint8: ['Uint8', 1], short: ['Int16', 2], int16: ['Int16', 2], ushort: ['Uint16', 2], uint16: ['Uint16', 2], int: ['Int32', 4], int32: ['Int32', 4], uint: ['Uint32', 4], uint32: ['Uint32', 4], float: ['Float32', 4], float32: ['Float32', 4], double: ['Float64', 8], float64: ['Float64', 8] };
function readPLY(buf, name) {
  const head = text(buf.subarray(0, 8192)), m = /end_header\r?\n/.exec(head);
  if (!/^ply/.test(head) || !m) throw new FileError('damaged');
  const els = [], fmt = /format\s+(\S+)/.exec(head)?.[1];
  for (const l of head.slice(0, m.index).split(/\r?\n/)) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'element') els.push({ name: w[1], n: +w[2], props: [] });
    else if (w[0] === 'property') els.at(-1)?.props.push(w[1] === 'list' ? { list: w[2], type: w[3], name: w[4] } : { type: w[1], name: w[2] });
  }
  const at = new TextEncoder().encode(head.slice(0, m.index + m[0].length)).length, V = new Grow(Float32Array), F = new Grow(Uint32Array);
  let next;
  if (fmt === 'ascii') { const tok = text(buf.subarray(at)).split(/\s+/); let i = tok[0] === '' ? 1 : 0; next = () => { if (i >= tok.length) throw new FileError('damaged'); return +tok[i++]; }; } else {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), le = fmt !== 'binary_big_endian';
    let o = at;
    next = type => { const p = PLY[type]; if (!p || o + p[1] > buf.length) throw new FileError('damaged'); const x = v[`get${p[0]}`](o, le); o += p[1]; return x; };
  }
  for (const e of els) for (let i = 0; i < e.n; i++) {
    const r = {};
    for (const p of e.props) {
      if (!p.list) { r[p.name] = next(p.type); continue; }
      const k = next(p.list), list = [];
      for (let j = 0; j < k; j++) list.push(next(p.type));
      if (e.name === 'face' && /vertex_ind/.test(p.name)) for (let j = 2; j < k; j++) F.push3(list[0], list[j - 1], list[j]);
    }
    if (e.name === 'vertex') V.push3(r.x, r.y, r.z);
  }
  if (!F.n) throw new FileError(V.n ? 'points' : 'empty');
  const pos = V.done(), idx = F.done();
  if (idx.some(v => v * 3 >= pos.length)) throw new FileError('damaged');
  return { parts: [{ name: stem(name), color: null, mesh: { pos, idx } }], notes: [] };
}
function writePLY(parts) {
  const list = parts.map(p => ({ ...placed(p.mesh, p.m, p.p), c: hexRgb(p.color) })), nv = list.reduce((s, m) => s + m.pos.length / 3, 0), nf = list.reduce((s, m) => s + m.idx.length / 3, 0);
  const head = bytes(`ply\nformat binary_little_endian 1.0\ncomment made with editor-free.com, millimetres\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`);
  const out = new Uint8Array(head.length + nv * 15 + nf * 13), v = new DataView(out.buffer);
  out.set(head);
  let o = head.length, base = 0;
  for (const { pos, c } of list) for (let i = 0; i < pos.length; i += 3) { for (let k = 0; k < 3; k++, o += 4) v.setFloat32(o, pos[i + k], true); out.set(c, o); o += 3; }
  for (const { pos, idx } of list) { for (let i = 0; i < idx.length; i += 3) { out[o++] = 3; for (let k = 0; k < 3; k++, o += 4) v.setInt32(o, idx[i + k] + base, true); } base += pos.length / 3; }
  return out;
}

// ─── GLB and glTF: metres, y points up ────────────────────────────────────────

const GL = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const srgb = v => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055), linear = v => (v /= 255, v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
function readGLTF(buf, name) {
  let g, bin = null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  try {
    if (v.getUint32(0, true) === 0x46546c67) {
      for (let o = 12; o + 8 <= buf.length;) { const n = v.getUint32(o, true), type = v.getUint32(o + 4, true), part = buf.subarray(o + 8, o + 8 + n); if (type === 0x4e4f534a) g = JSON.parse(text(part)); else if (type === 0x004e4942) bin ||= part; o += 8 + n; }
    } else g = JSON.parse(text(buf));
  } catch { throw new FileError('damaged'); }
  if (g.extensionsRequired?.some(x => /draco|meshopt/i.test(x))) throw new FileError('packed');
  const buffers = (g.buffers || []).map((b, i) => {
    if (!b.uri) return i === 0 ? bin : null;
    const m = /^data:[^,]*;base64,(.*)$/.exec(b.uri);
    if (!m) throw new FileError('outside');
    return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0));
  });
  const read = (i, size) => {
    const a = g.accessors[i], T = GL[a.componentType], w = T.BYTES_PER_ELEMENT, out = new (size === 3 ? Float32Array : Uint32Array)(a.count * size), bv = g.bufferViews[a.bufferView];
    if (!bv) return out;
    const b = buffers[bv.buffer], from = (bv.byteOffset || 0) + (a.byteOffset || 0), step = bv.byteStride || w * size, d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType];
    const norm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] : 1;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < size; c++) out[k * size + c] = d[get](from + k * step + c * w, true) / norm;
    return out;
  };
  const local = n => {
    if (n.matrix) { const k = n.matrix; return { m: [k[0], k[4], k[8], k[1], k[5], k[9], k[2], k[6], k[10]], p: [k[12], k[13], k[14]] }; }
    const [x, y, z, w] = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    const r = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    return { m: r.map((q, i) => q * s[i % 3]), p: n.translation || [0, 0, 0] };
  };
  const parts = [], up = { m: [1000, 0, 0, 0, 0, -1000, 0, 1000, 0], p: [0, 0, 0] };
  const walk = (i, at, depth) => {
    const n = g.nodes[i], here = chain(at, local(n));
    if (n.mesh !== undefined) for (const q of g.meshes[n.mesh].primitives) {
      if ((q.mode ?? 4) !== 4 || q.attributes?.POSITION === undefined) continue;
      const pos = read(q.attributes.POSITION, 3), idx = q.indices === undefined ? Uint32Array.from({ length: pos.length / 3 }, (_, k) => k) : read(q.indices, 1), c = g.materials?.[q.material]?.pbrMetallicRoughness?.baseColorFactor;
      if (idx.length > MAX_TRIS * 3) throw new FileError('large');
      parts.push({ name: n.name || g.meshes[n.mesh].name || stem(name), color: c ? rgbHex(...c.slice(0, 3).map(srgb)) : null, mesh: { pos, idx: idx.slice(0, Math.floor(idx.length / 3) * 3) }, ...here });
    }
    if (depth < 50) for (const c of n.children || []) walk(c, here, depth + 1);
  };
  try { for (const i of g.scenes?.[g.scene || 0]?.nodes || (g.nodes || []).map((_, i) => i)) walk(i, up, 0); } catch (err) { throw err instanceof FileError ? err : new FileError('damaged'); }
  if (!parts.length) throw new FileError('empty');
  return { parts, notes: [] };
}
function writeGLB(parts) {
  const colors = [...new Set(parts.map(p => p.color))], g = { asset: { version: '2.0', generator: 'editor-free.com' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
    materials: colors.map(c => ({ name: c, pbrMetallicRoughness: { baseColorFactor: [...hexRgb(c).map(linear), 1], metallicFactor: 0, roughnessFactor: 0.6 } })) };
  const chunks = [];
  let size = 0;
  const put = (a, target) => { g.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: a.byteLength, target }); chunks.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); size += a.byteLength; return g.bufferViews.length - 1; };
  for (const p of parts) {
    const w = placed(p.mesh, p.m, p.p), pos = new Float32Array(w.pos.length), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) { pos[i] = w.pos[i] / 1000; pos[i + 1] = w.pos[i + 2] / 1000; pos[i + 2] = -w.pos[i + 1] / 1000; for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); } }
    g.accessors.push({ bufferView: put(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max }, { bufferView: put(Uint32Array.from(w.idx), 34963), componentType: 5125, count: w.idx.length, type: 'SCALAR' });
    g.meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: g.accessors.length - 2 }, indices: g.accessors.length - 1, material: colors.indexOf(p.color) }] });
    g.nodes.push({ name: p.name, mesh: g.meshes.length - 1 });
    g.scenes[0].nodes.push(g.nodes.length - 1);
  }
  g.buffers.push({ byteLength: size });
  let json = JSON.stringify(g);
  json = bytes(json);
  const pad = (4 - json.length % 4) % 4, out = new Uint8Array(12 + 8 + json.length + pad + 8 + size), v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true);
  v.setUint32(12, json.length + pad, true); v.setUint32(16, 0x4e4f534a, true); out.set(json, 20); out.fill(32, 20 + json.length, 20 + json.length + pad);
  let o = 20 + json.length + pad;
  v.setUint32(o, size, true); v.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

// ─── All of them ──────────────────────────────────────────────────────────────

export function read(buf, name) {
  const x = name.split('.').pop().toLowerCase();
  if (!buf.length) throw new FileError('empty');
  const zip = buf[0] === 0x50 && buf[1] === 0x4b;
  const fn = zip ? read3MF : x === 'obj' ? readOBJ : x === 'ply' || /^ply\r?\n/.test(text(buf.subarray(0, 6))) ? readPLY : x === 'glb' || x === 'gltf' ? readGLTF : x === '3mf' ? () => { throw new FileError('damaged'); } : readSTL;
  const out = fn(buf, name);
  for (const p of out.parts) { p.m ||= I3.slice(); p.p ||= [0, 0, 0]; }
  return out;
}
export const WRITERS = {
  stl: { write: writeSTL, mime: 'model/stl' }, '3mf': { write: write3MF, mime: 'model/3mf' }, obj: { write: writeOBJ, mime: 'model/obj' }, ply: { write: writePLY, mime: 'application/octet-stream' }, glb: { write: writeGLB, mime: 'model/gltf-binary' },
};
/** Several files in one ZIP, when every part gets its own file. */
export const zipFiles = files => Z.zipSync(files, { level: 6 });
