// index.js: all ready-made models in one list. Model descriptions only; building happens in the worker.
import shapes from './shapes.js';
import home from './home.js';
import gifts from './gifts.js';
import games from './games.js';
import tech from './tech.js';
import decor from './decor.js';
import figures from './figures.js';
import tests from './tests.js';

export const CATEGORIES = [['home', 'Home and desk'], ['gifts', 'Names and gifts'], ['games', 'Games and toys'], ['figures', 'Figures'], ['decor', 'Vases and decoration'], ['tech', 'Technical parts'], ['tests', 'Printer tests']];
export const SHAPES = shapes;
export const TEMPLATES = [...home, ...gifts, ...games, ...figures, ...decor, ...tech, ...tests];
export const MODELS = new Map([...SHAPES, ...TEMPLATES].map(m => [m.id, m]));

/** The practice model: another model with holes, faces turned inside out and a doubled patch. Returns plain meshes. */
export function damage({ pos, idx }) {
  const n = idx.length / 3, c = i => [0, 1, 2].map(a => (pos[idx[i * 3] * 3 + a] + pos[idx[i * 3 + 1] * 3 + a] + pos[idx[i * 3 + 2] * 3 + a]) / 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], out = [];
  for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  const size = Math.max(...hi.map((v, a) => v - lo[a])), near = (q, f, r) => Math.hypot(...f.map((v, a) => q[a] - (lo[a] + (hi[a] - lo[a]) * v))) < size * r;
  for (let i = 0; i < n; i++) {
    const q = c(i), t = [idx[i * 3], idx[i * 3 + 1], idx[i * 3 + 2]];
    if (near(q, [0.5, 0.15, 0.72], 0.09) || near(q, [0.12, 0.5, 0.25], 0.12)) continue;                       // holes
    if (near(q, [0.85, 0.2, 0.3], 0.16)) t.reverse();                                                       // inside out
    out.push(...t);
    if (near(q, [0.5, 0.5, 1], 0.1)) out.push(...t);                                                       // twice
  }
  return { pos, idx: new Uint32Array(out) };
}

/** Settings that fit the model's fields: missing ones get their default, numbers stay inside their limits. */
export function settings(model, given = {}) {
  const p = {};
  for (const f of model.fields) {
    const v = given?.[f.key];
    if (f.type === 'num') p[f.key] = Number.isFinite(v) ? Math.min(f.max, Math.max(f.min, v)) : f.value;
    else if (f.type === 'pick') p[f.key] = f.options.some(o => o[0] === v) ? v : f.value;
    else if (f.type === 'yes') p[f.key] = typeof v === 'boolean' ? v : f.value;
    else if (f.type === 'image') p[f.key] = v?.data ? v : null;
    else p[f.key] = typeof v === 'string' ? v.slice(0, 600) : f.value;
  }
  return p;
}
