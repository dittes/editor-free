// actions.js
// Everything that changes the model: adding, moving, combining, repairing. Each one is a single undo step.

import { state, prefs, emit, dims } from './store.js';
import { toast, el } from './ui.js';
import { t } from './i18n.js';
import { run, stop, latest, MESSAGES } from './geo.js';
import { I3, add, sub, diag, turn, turnTo, det } from './math.js';
import { boxOf, sizeOfParts, middle, makePart, pack, uid, PARTS } from './doc.js';
import { MODELS, settings } from './models/index.js';
import { plateOf } from './printers.js';

export const actions = {};
const doc = () => state.active;
const ids = parts => parts.map(p => p.id);

export function fail(err, name) {
  if (err?.code === 'stopped') return;
  if (!err?.code) console.warn(err);
  const text = t(MESSAGES[err?.code] || MESSAGES.failed);
  toast(name ? `${name}: ${text}` : text, { kind: 'error', timeout: 7000 });
}

/** Shows that something is running once it takes longer than a moment, with a way out. Returns the result, or null after an error. */
export async function working(label, job) {
  let box = null, count = 0;
  const timer = setTimeout(() => {
    box = el('div.backdrop.show.progress-backdrop', el('div.progress-box', el('div.spinner'), el('div.progress-label', t(label)), el('button.btn.sm', { type: 'button', onclick: () => stop() }, t('Cancel'))));
    document.body.append(box);
  }, 350);
  try { return await job(n => { count = n; if (box && count) box.querySelector('.progress-label').textContent = `${t(label)} ${count}`; }); } catch (err) { fail(err); return null; } finally { clearTimeout(timer); box?.remove(); }
}

// ─── Finding a free place ─────────────────────────────────────────────────────

/** Where a footprint of this size fits next to what is there, nearest to the middle, rather beside or in front than behind. */
function freeSpot(d, [w, h]) {
  const boxes = d.units().map(u => boxOf(u)), gap = 5, free = (x, y) => boxes.every(b => x + w / 2 + gap <= b.min[0] || x - w / 2 - gap >= b.max[0] || y + h / 2 + gap <= b.min[1] || y - h / 2 - gap >= b.max[1]);
  if (free(0, 0)) return [0, 0];
  const X = (d.plate.w - w) / 2, Y = (d.plate.d - h) / 2, spots = [];
  const xs = new Set([0]), ys = new Set([0]);
  for (const b of boxes) { xs.add(b.max[0] + gap + w / 2).add(b.min[0] - gap - w / 2).add((b.min[0] + b.max[0]) / 2); ys.add(b.max[1] + gap + h / 2).add(b.min[1] - gap - h / 2).add((b.min[1] + b.max[1]) / 2); }
  if (boxes.length < 150) for (const x of xs) for (const y of ys) if (Math.abs(x) <= X + 1e-6 && Math.abs(y) <= Y + 1e-6) spots.push([x, y, Math.hypot(x, y) + (y > 1 ? 60 : 0)])     // behind the others it would be hidden;
  spots.sort((a, b) => a[2] - b[2]);
  for (const s of spots) if (free(s[0], s[1])) return s;
  return [Math.max(...boxes.map(b => b.max[0])) + gap + w / 2, 0];
}

const named = (name, body) => t(body || name);
function made(model, gid, bodies) {
  return bodies.map((b, i) => makePart({ name: named(model.name, b.name), color: b.color, made: b.color, group: bodies.length > 1 && b.g != null ? `${gid}:${b.g}` : null, mesh: { ...b.mesh, info: b.info }, p: b.p, gen: gid, slot: i }));
}

Object.assign(actions, {
  /** Puts parts onto the plate (already in the right place to each other) and selects them. */
  place(parts, label, { gens = {} } = {}) {
    const d = doc(), b = boxOf(parts), size = sub(b.max, b.min), spot = freeSpot(d, size), by = [spot[0] - (b.min[0] + b.max[0]) / 2, spot[1] - (b.min[1] + b.max[1]) / 2, -b.min[2]], first = !d.parts.length;
    parts = parts.map(p => ({ ...p, p: add(p.p, by) }));                // new objects: boxes are remembered per part
    d.change(label, x => { if (Object.keys(gens).length) x.gens = { ...x.gens, ...gens }; x.add(parts); });
    d.select(ids(parts));
    if (first) emit('fit');
  },

  async addModel(id, params = {}) {
    const model = MODELS.get(id);
    if (!model) return null;
    const p = settings(model, params), bodies = await working('Building the model…', () => run('build', { id, params: p }));
    if (!bodies) return null;
    if (!doc()) emit('new', t(model.name));
    const d = doc(), gid = uid('g');
    let parts = made(model, gid, bodies);
    if (d.fresh && !d.parts.length) d.name = t(model.name);
    d.fresh = false;
    const b = boxOf(parts), size = sub(b.max, b.min), spot = freeSpot(d, size), by = [spot[0] - (b.min[0] + b.max[0]) / 2, spot[1] - (b.min[1] + b.max[1]) / 2, 0], first = !d.parts.length;
    parts = parts.map(q => ({ ...q, p: add(q.p, by) }));
    d.change('Add model', x => { x.gens = { ...x.gens, [gid]: { id, params: p, built: bodies.map(q => q.p) } }; x.add(parts); });
    d.select(ids(parts));
    if (first) emit('fit');
    return parts;
  },

  /** New settings for a ready-made model: its bodies are built again and keep their place, turn and colour. */
  setParams(gid, patch) {
    const d = doc(), g = d?.gens[gid];
    if (!g) return;
    const model = MODELS.get(g.id);
    actions.pending = { gid, params: settings(model, { ...(actions.pending?.gid === gid ? actions.pending.params : g.params), ...patch }) };
    const p = actions.pending.params;
    actions.builds ||= latest();
    emit('building', true);
    actions.builds('build', { id: g.id, params: p }, (bodies, more) => {
      if (!more) { emit('building', false); actions.pending = null; }
      if (doc() !== d || !d.gens[gid]) return;
      d.change('Change settings', x => {
        const old = new Map(x.parts.filter(q => q.gen === gid).map(q => [q.slot, q])), lead = [...old.values()][0], gen = x.gens[gid], had = Object.keys(gen.built).length, floor = boxOf([...old.values()]).min[2], next = [];
        for (const f of made(model, gid, bodies)) {
          const o = old.get(f.slot), like = o || lead;
          if (!o && f.slot < had) continue;                        // the user took this body away
          // A body stands at m · built + shift; the turn m and the shift stay, only the place inside the model is new.
          const shift = sub(like.p, applyTo(like.m, gen.built[like.slot]));
          next.push({ ...f, m: like.m, p: add(applyTo(like.m, f.p), shift), ...(o ? { id: o.id, name: o.name, group: o.group, hidden: o.hidden, locked: o.locked, color: o.color !== o.made ? o.color : f.color } : {}) });
        }
        const at = x.parts.findIndex(q => q.gen === gid), rest = x.parts.filter(q => q.gen !== gid);
        x.parts = [...rest.slice(0, at), ...next, ...rest.slice(at)];
        x.gens = { ...x.gens, [gid]: { id: gen.id, params: p, built: bodies.map(q => q.p) } };
        if (Math.abs(floor) < 0.01) { const z = boxOf(next).min[2]; if (Math.abs(z) > 1e-4) x.move(ids(next), [0, 0, -z]); }
        if ([...old.values()].every(q => x.selection.has(q.id))) for (const q of next) x.selection.add(q.id);
      }, { merge: `gen:${gid}:${Object.keys(patch)}` });
      emit('select');
    }, err => { emit('building', false); actions.pending = null; fail(err); emit('select'); });
  },

  remove() { const d = doc(), s = d?.selected.filter(p => !p.locked); if (s?.length) d.change('Delete', x => x.remove(ids(s))); },

  /** Copies next to the originals. Copies of a ready-made model keep their settings. */
  copyParts(parts, shift) {
    const groups = new Map(), gens = new Map(), d = doc();
    return { parts: parts.map(p => { if (p.group && !groups.has(p.group)) groups.set(p.group, uid('k')); const whole = p.gen && d.gens[p.gen]; if (whole && !gens.has(p.gen)) gens.set(p.gen, uid('g')); return { ...p, id: uid(), group: p.group ? groups.get(p.group) : null, gen: whole ? gens.get(p.gen) : null, p: add(p.p, shift), locked: false }; }), gens: Object.fromEntries([...gens].map(([a, b]) => [b, { ...d.gens[a] }])) };
  },
  duplicate() {
    const d = doc(), s = d?.targets();
    if (!s?.length) return;
    const b = boxOf(s), size = sub(b.max, b.min), spot = freeSpot(d, size), c = actions.copyParts(s, [spot[0] - (b.min[0] + b.max[0]) / 2, spot[1] - (b.min[1] + b.max[1]) / 2, 0]);
    d.change('Duplicate', x => { x.gens = { ...x.gens, ...c.gens }; x.add(c.parts); });
    d.select(ids(c.parts));
  },
  copies(nx, ny, gap) {
    const d = doc(), s = d?.targets();
    if (!s?.length) return;
    const b = boxOf(s), size = sub(b.max, b.min), all = [], gens = {};
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { if (!x && !y) continue; const c = actions.copyParts(s, [x * (size[0] + gap), y * (size[1] + gap), 0]); all.push(...c.parts); Object.assign(gens, c.gens); }
    d.change('Copies', x => { x.gens = { ...x.gens, ...gens }; x.add(all); const every = [...ids(s), ...ids(all)], m = middle(x.parts.filter(p => every.includes(p.id))); x.move(every, [-m[0], -m[1], 0]); });
    d.select([...ids(s), ...ids(all)]);
    emit('fit');
  },

  clip: null,
  copy() { const s = doc()?.targets(); if (s?.length) { actions.clip = { parts: s, gens: doc().gens }; toast(t('Copied'), { timeout: 1200 }); } },
  cut() { const s = doc()?.targets(); if (s?.length) { actions.clip = { parts: s, gens: doc().gens }; doc().change('Cut', x => x.remove(ids(s))); } },
  paste() {
    const d = doc(), c = actions.clip;
    if (!d || !c) return;
    const old = d.gens; d.gens = { ...c.gens, ...d.gens };
    const b = boxOf(c.parts), spot = freeSpot(d, sub(b.max, b.min)), made_ = actions.copyParts(c.parts, [spot[0] - (b.min[0] + b.max[0]) / 2, spot[1] - (b.min[1] + b.max[1]) / 2, 0]);
    d.gens = old;
    d.change('Paste', x => { x.gens = { ...x.gens, ...made_.gens }; x.add(made_.parts); });
    d.select(ids(made_.parts));
  },

  group() { const d = doc(), s = d?.selected; if (s?.length > 1) { const g = uid('k'); d.change('Group', x => x.update(ids(s), () => ({ group: g }))); d.select(ids(s)); } },
  ungroup() { const d = doc(), s = d?.selected.filter(p => p.group); if (s?.length) d.change('Ungroup', x => x.update(ids(s), () => ({ group: null }))); emit('select'); },

  // ─── Place, turn, size ───
  drop() { const d = doc(), s = d?.targets(); if (s?.length) d.change('Put on the plate', x => x.drop(ids(s))); },
  center() { const d = doc(), s = d?.targets(); if (!s?.length) return; const m = middle(s); d.change('Centre', x => x.move(ids(s), [-m[0], -m[1], 0])); },
  rotate(axis, deg) {
    const d = doc(), s = d?.targets().filter(p => !p.locked);
    if (!s?.length) return;
    const v = [0, 0, 0]; v[axis] = 1;
    d.change('Turn', x => { x.apply(ids(s), turn(v, deg), middle(s)); if (prefs('down') !== false) x.drop(ids(s)); });
  },
  mirror(axis) { const d = doc(), s = d?.targets(); if (!s?.length) return; const v = [1, 1, 1]; v[axis] = -1; d.change('Mirror', x => x.apply(ids(s), diag(...v), middle(s))); },
  /** Scales by factors around the middle of the base. */
  scale(f, { merge = null, parts = doc()?.targets() } = {}) {
    const d = doc();
    if (!parts?.length || !f.every(v => v > 0 && Number.isFinite(v))) return;
    const m = middle(parts), b = boxOf(parts);
    d.change('Resize', x => x.apply(ids(parts), diag(...f), [m[0], m[1], b.min[2]]), { merge });
  },
  moveTo(axis, v) { const d = doc(), s = d?.targets(); if (!s?.length) return; const b = boxOf(s), now = axis === 2 ? b.min[2] : (b.min[axis] + b.max[axis]) / 2, by = [0, 0, 0]; by[axis] = v - now; d.change('Move', x => x.move(ids(s), by), { merge: `pos${axis}` }); },
  nudge(x, y, z = 0) { const d = doc(), s = d?.selected.filter(p => !p.locked); if (s?.length) d.change('Move', q => q.move(ids(s), [x, y, z]), { merge: 'nudge' }); },
  /** Lines groups up with each other. side: -1 low edge, 0 middle, 1 high edge. */
  align(axis, side) {
    const d = doc(), u = d.units(d.selected);
    if (u.length < 2) return;
    const all = boxOf(d.selected), at = b => (side < 0 ? b.min[axis] : side > 0 ? b.max[axis] : (b.min[axis] + b.max[axis]) / 2), goal = at(all);
    d.change('Align', x => { for (const g of u) { const by = [0, 0, 0]; by[axis] = goal - at(boxOf(g)); x.move(ids(g), by); } });
  },
  /** Turns parts so that this direction points down. */
  putDown(list, dir) { const d = doc(), s = d.parts.filter(p => list.includes(p.id)); d.change('Lay flat', x => { x.apply(list, turnTo(dir, [0, 0, -1]), middle(s)); x.drop(list); }); },
  async bestSide() {
    const d = doc(), s = d?.targets().length ? d.targets() : null;
    if (!s) { actions.need(); return; }
    for (const u of d.units(s)) { const r = await working('Looking for the best side…', () => run('side', { parts: slim(u) })); if (r) actions.putDown(ids(u), r.down); }
  },
  arrange(quiet = false) {
    const d = doc(), u = d?.units().filter(g => !g.some(p => p.locked));
    if (!u?.length) return true;
    const boxes = u.map(boxOf), r = pack(boxes.map(b => [b.max[0] - b.min[0], b.max[1] - b.min[1]]), d.plate.w - 4, d.plate.d - 4, 6);
    d.change('Arrange', x => u.forEach((g, i) => { const m = middle(g); x.move(ids(g), [r.at[i][0] - m[0], r.at[i][1] - m[1], -boxes[i].min[2]]); }));
    if (!r.fits && !quiet) toast(t('Not everything fits on one plate. Print it in several goes.'), { kind: 'warn', timeout: 5000 });
    emit('fit');
    return r.fits;
  },
  fitPlate() {
    const d = doc(), big = d.units(d.targets().length ? d.targets() : d.visible);
    d.change('Scale to fit the printer', x => { for (const g of big) { const s = sizeOfParts(g), k = Math.min((d.plate.w - 4) / s[0], (d.plate.d - 4) / s[1], (d.plate.h - 2) / s[2]); if (k < 1) { const b = boxOf(g), m = middle(g); x.apply(ids(g), diag(k, k, k), [m[0], m[1], b.min[2]]); } } });
    actions.arrange(true);
  },

  // ─── Shape ───
  need(n = 1) { toast(t(n > 1 ? 'Select at least two models first. Hold Shift to select several.' : 'Select a model first.'), { kind: 'warn' }); },
  /** union, subtract (the first selected one stays) or intersect. */
  async combine(op, order = null) {
    const d = doc(), sel = order || [...(d?.selection || [])], u = [], seen = new Set();
    for (const id of sel) { const p = d.parts.find(x => x.id === id); if (!p || p.hidden) continue; const k = p.group || p.id; if (!seen.has(k)) { seen.add(k); u.push(d.selected.concat(order ? d.parts.filter(q => order.includes(q.id)) : []).filter((q, i, a) => a.indexOf(q) === i && (q.group || q.id) === k)); } }
    const many = u.flat();
    if (op === 'union' ? many.length < 2 : u.length < 2) { actions.need(2); return; }
    const first = u[0], rest = u.slice(1).flat(), out = [];
    const ok = await working({ union: 'Combining…', subtract: 'Cutting out…', intersect: 'Combining…' }[op], async () => {
      if (op === 'subtract') {
        // Each body of the first model is cut on its own, so it keeps its colours.
        for (const p of first) { try { out.push([p, await run('combine', { op, parts: slim([p, ...rest]) })]); } catch (err) { if (err.code !== 'nothing') throw err; } }
        if (!out.length) throw Object.assign(new Error(), { code: 'nothing' });
      } else if (op === 'intersect' && first.length > 1) throw Object.assign(new Error(), { code: 'failed' });
      else out.push([first[0], await run('combine', { op, parts: slim(many) })]);
      return true;
    });
    if (!ok || doc() !== d) return;
    const fresh = out.map(([p, r]) => shaped(p, r, { group: out.length > 1 ? p.group : null }));
    const all = new Set(ids(many)), label = { union: 'Combine', subtract: 'Cut out', intersect: 'Keep overlap' }[op];
    d.change(label, x => { const i = x.parts.findIndex(p => all.has(p.id)); const left = x.parts.filter(p => !all.has(p.id)); x.parts = [...left.slice(0, i), ...fresh, ...left.slice(i)]; x.tidyGens(); });
    d.select(ids(fresh));
    if (op === 'subtract' && !order) toast(t('Cut out of "{name}".', { name: first[0].name || t('Model') }), { kind: 'success', timeout: 6000, action: { label: t('The other way round'), run: () => { d.undo(); actions.combine('subtract', [...u.slice(1).flat(), ...first].map(p => p.id)); } } });
  },

  async repair(list = null) {
    const d = doc();
    let s = list || d?.targets();
    if (!s?.length) s = d?.visible || [];
    if (!s.length) return null;
    const bad = s.filter(p => !p.mesh.info.ok), todo = bad.length ? bad : s;
    const done = await working('Repairing…', async tell => { const out = []; for (const [i, p] of todo.entries()) { if (todo.length > 1) tell(`${i + 1}/${todo.length}`); out.push(await run('repair', { mesh: lean(p.mesh) })); } return out; });
    if (!done || doc() !== d) return null;
    const sum = {}; for (const r of done) for (const [k, v] of Object.entries(r.count)) sum[k] = (sum[k] || 0) + v;
    const worked = Object.values(sum).some(Boolean), good = done.every(r => r.info.ok);
    if (worked) d.change('Repair', x => todo.forEach((p, i) => x.update([p.id], () => ({ mesh: { ...done[i].mesh, info: done[i].info }, gen: null }))));
    emit('repaired', { count: sum, good, worked, parts: todo.length });
    return { count: sum, good, worked };
  },

  async simplify(tolerance, parts = doc()?.targets() || []) {
    const d = doc(), done = await working('Simplifying…', async () => { const o = []; for (const p of parts) o.push(await run('simplify', { mesh: lean(p.mesh), tolerance: tolerance / Math.cbrt(Math.abs(det(p.m)) || 1) })); return o; });
    if (!done) return;
    d.change('Simplify', x => parts.forEach((p, i) => x.update([p.id], () => ({ mesh: { ...done[i].mesh, info: done[i].info }, gen: null }))));
  },

  async split() {
    const d = doc(), s = d?.targets();
    if (!s?.length) { actions.need(); return; }
    const done = await working('Splitting…', async () => { const o = []; for (const p of s) o.push(await run('pieces', { mesh: lean(p.mesh) })); return o; });
    if (!done) return;
    if (done.every(l => l.length < 2)) { if (s.some(p => p.group)) actions.ungroup(); else toast(t('This model is a single piece. Use "Cut" to divide it.'), { kind: 'warn' }); return; }
    const fresh = [];
    s.forEach((p, k) => { if (done[k].length < 2) { fresh.push({ ...p, group: null }); return; } done[k].forEach((r, i) => fresh.push({ ...p, id: uid(), name: `${p.name || t('Model')} ${i + 1}`, mesh: { ...r.mesh, info: r.info }, p: add(applyTo(p.m, r.p), p.p), group: null, gen: null, color: done[k].length <= 12 && i ? PARTS[(PARTS.indexOf(p.color) + i + PARTS.length) % PARTS.length] : p.color })); });
    d.change('Split into pieces', x => { x.remove(ids(s)); x.add(fresh); });
    d.select(ids(fresh));
    toast(t('{n} pieces', { n: fresh.length }), { kind: 'success' });
  },

  async cutAt({ axis, at, keep, pegs, pegSize }) {
    const d = doc(), s = d?.targets().length ? d.targets() : d?.visible;
    if (!s?.length) return false;
    const normal = [0, 0, 0]; normal[axis] = 1;
    const r = await working('Cutting…', () => run('cut', { parts: slim(s), normal, at, keep, pegs: pegs ? pegSize / 2 : 0, play: 0.25 }));
    if (!r) return false;
    const sides = new Set(r.halves.map(h => h[2]));
    if (sides.size === 1 && !sides.has(0)) { toast(t('The cut does not touch the model.'), { kind: 'warn' }); return false; }
    let fresh = []; const gone = [], stay = new Map(), over = uid('k'), under = uid('k');
    s.forEach((p, i) => {
      const h = r.halves[i];
      // A part that the plane misses belongs to one half as a whole: it goes or stays with that half.
      if (h[2]) { if (keep === (h[2] > 0 ? 'under' : 'over')) gone.push(p.id); else stay.set(p.id, h[2] > 0 ? over : under); return; }
      gone.push(p.id); h.slice(0, 2).forEach((q, j) => { if (q) fresh.push(shaped(p, q, { id: uid(), name: `${p.name || t('Model')} ${j ? 'A' : 'B'}`, group: s.length > 1 ? (j ? under : over) : null })); });
    });
    const by = [0, 0, 0];
    // Halves move apart, so that both can be seen and printed.
    if (keep === 'both') { const b = boxOf(s); by[axis === 2 ? 0 : axis] = axis === 2 ? b.max[0] - b.min[0] + 8 : 8; fresh = fresh.map(p => (p.name.endsWith(' B') ? { ...p, p: add(p.p, by) } : p)); }
    const kept = s.filter(p => stay.has(p.id)).map(p => ({ ...p, group: stay.get(p.id), p: stay.get(p.id) === over ? add(p.p, by) : p.p })), box = boxOf([...fresh, ...kept]), pins = r.pins.map((q, i) => makePart({ name: t('Pin'), color: '#a1a1aa', mesh: { ...q.mesh, info: q.info }, p: [box.min[0] + pegSize / 2 + i * (pegSize + 4), box.min[1] - pegSize - 6, 0] }));
    d.change('Cut in two', x => { x.remove(gone); x.update(ids(kept), p => { const q = kept.find(k => k.id === p.id); return { group: q.group, p: q.p }; }); x.add([...fresh, ...pins]); x.drop([...ids(fresh), ...ids(kept), ...ids(pins)]); });
    d.select([...ids(fresh), ...ids(kept)]);
    emit('fit');
    return true;
  },

  // ─── Looks ───
  setColor(c, merge = true) { const d = doc(), s = d?.targets(); if (s?.length) d.change('Change colour', x => x.update(ids(s), () => ({ color: c })), { merge: merge ? 'color' : null }); },
  rename(id, name) { doc()?.change('Rename', x => x.update([id], () => ({ name: name.slice(0, 120) })), { merge: `name:${id}` }); },
  toggle(list, key) { const d = doc(), s = d.parts.filter(p => list.includes(p.id)), on_ = !s.every(p => p[key]); d.change(key === 'hidden' ? (on_ ? 'Hide' : 'Show') : on_ ? 'Lock' : 'Unlock', x => x.update(list, () => ({ [key]: on_ }))); if (key === 'hidden' && on_) d.select([...d.selection].filter(i => !list.includes(i))); emit('select'); },
  showAll() { doc()?.change('Show', x => x.update(ids(x.parts.filter(p => p.hidden)), () => ({ hidden: false }))); },
  setPlate(p) { const pl = plateOf(p); prefs('printer', pl); doc()?.change('Printer', x => { x.plate = pl; }); },
});

const applyTo = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const lean = m => ({ pos: m.pos, idx: m.idx });
/** Parts without what the worker does not need. */
export const slim = parts => parts.map(p => ({ mesh: lean(p.mesh), m: p.m, p: p.p, name: p.name, color: p.color, group: p.group }));
const shaped = (p, r, more = {}) => ({ ...p, mesh: { ...r.mesh, info: r.info }, m: I3, p: r.p, gen: null, slot: 0, ...more });
export const describe = p => `${dims(sizeOfParts([p]))}`;
