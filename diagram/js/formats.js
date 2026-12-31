// formats.js
// File formats: the native file (an SVG picture with the diagram in its metadata), draw.io,
// Mermaid, indented outlines (mind maps) and CSV (org charts).

import { uid, emptyData } from './doc.js';
import { SHAPES, LIFE } from './shapes.js';
import { lifeAt } from './route.js';
import { context, resolve, normalize } from './tree.js';
import { buildScene, sceneSVG } from './scene.js';
import { layered } from './arrange.js';
import { fflate } from './lib.js';
import { clean, sequenceToData, dataToSequence, classToData, erToData, stateToFlow } from './mermaid-more.js';
import { t } from './i18n.js';

// ─── Native ───────────────────────────────────────────────────────────────────

const cdata = s => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

/** The diagram as an SVG that shows everywhere and opens here fully editable. */
export async function writeNative(doc) {
  const scene = buildScene(doc.data);
  return sceneSVG(scene, { title: doc.name.replace(/\.svg$/i, ''), text: 'plain', metadata: `<metadata id="diagramstudio">${cdata(JSON.stringify(doc.toJSON()))}</metadata>` });
}

/** Checks data from a file and drops whatever the editor could not draw. */
export function sanitize(d) {
  const num = (v, def) => (Number.isFinite(+v) ? Math.max(-1e6, Math.min(1e6, +v)) : def);
  const color = v => (v === 'none' || /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  // Everything below ends up in markup: only known words and plain ids are let through
  const okId = v => typeof v === 'string' && /^[\w-]{1,60}$/.test(v);
  const words = (q, list) => { for (const [k, re] of Object.entries(list)) if (q[k] !== undefined && !re.test(q[k])) delete q[k]; };
  const out = { ...emptyData(), theme: okId(d.theme) ? d.theme : 'fresh', nodes: [], edges: [], assets: {} };
  for (const [k, v] of Object.entries(d.assets || {})) if (/^data:image\/(png|jpe?g|webp|gif|svg\+xml|avif)[;,][^"'<>]*$/.test(v) && okId(k)) out.assets[k] = v;
  const ids = new Set();
  for (const n of d.nodes || []) {
    if (!n || !okId(n.id) || ids.has(n.id)) continue;
    ids.add(n.id);
    const q = { ...n, x: num(n.x, 0), y: num(n.y, 0), w: Math.max(8, num(n.w, 120)), h: Math.max(8, num(n.h, 60)), text: String(n.text ?? '') };
    if (q.shape !== undefined && !Object.hasOwn(SHAPES, q.shape)) q.shape = 'rect';
    words(q, { look: /^(soft|solid|outline|plain)$/, dash: /^(dash|dot)$/, align: /^(left|center|right)$/, valign: /^(top|middle|bottom)$/, side: /^[lr]$/, group: /^[\w-]{1,60}$/, img: /^[\w-]{1,60}$/, parent: /^[\w-]{1,60}$/ });
    if (q.tree) { q.tree = { layout: 'right', look: 'tree', line: 'elbow', ...q.tree }; if (!/^(mind|right|left|down|up)$/.test(q.tree.layout)) q.tree.layout = 'right'; if (!/^(mind|org|tree)$/.test(q.tree.look)) q.tree.look = 'tree'; if (!/^(curve|elbow|straight)$/.test(q.tree.line)) q.tree.line = 'elbow'; if (!/^(compact|normal|wide)$/.test(q.tree.gap)) delete q.tree.gap; }
    for (const k of ['fill', 'stroke', 'color']) if (q[k] !== undefined && color(q[k]) === undefined) delete q[k];
    for (const [k, lo, hi] of [['size', 4, 200], ['sw', 0, 40], ['c', 0, 63], ['mw', 40, 4000], ['turn', 0, 3]]) if (q[k] !== undefined) { if (Number.isFinite(+q[k])) q[k] = Math.max(lo, Math.min(hi, +q[k])); else delete q[k]; }
    if (q.turn !== undefined) q.turn = Math.round(q.turn);
    if (q.icon !== undefined && !/^[\d\s.,\-+eMmLlHhVvCcSsQqTtAaZz]*$/.test(q.icon)) delete q.icon;
    out.nodes.push(q);
  }
  // parents must exist and must not form a loop
  const byId = new Map(out.nodes.map(n => [n.id, n]));
  for (const n of out.nodes) { const seen = new Set([n.id]); let p = n; while (p?.parent) { p = byId.get(p.parent); if (!p || seen.has(p.id)) { delete n.parent; break; } seen.add(p.id); } }
  const end = e => (e?.id ? (ids.has(e.id) ? { id: e.id, ...(/^[nesw]$/.test(e.p) ? { p: e.p } : {}), ...(Number.isFinite(e.at) ? { at: num(e.at, 0) } : {}) } : null) : e ? { x: num(e.x, 0), y: num(e.y, 0) } : null);
  for (const e of d.edges || []) {
    const a = end(e?.a), b = end(e?.b);
    if (!a || !b) continue;
    const q = { ...e, id: okId(e.id) && !ids.has(e.id) ? e.id : uid('e'), a, b };
    ids.add(q.id);
    for (const k of ['stroke', 'color']) if (q[k] !== undefined && (color(q[k]) === undefined || q[k] === 'none')) delete q[k];
    if (q.sw !== undefined) q.sw = Math.max(0.2, Math.min(40, num(q.sw, 1.6)));
    if (q.size !== undefined) q.size = Math.max(4, Math.min(200, num(q.size, 13)));
    if (q.lt !== undefined) q.lt = Math.max(0, Math.min(1, num(q.lt, 0.5)));
    if (q.text !== undefined) q.text = String(q.text);
    words(q, { route: /^(ortho|curve|straight)$/, start: /^[A-Za-z]{1,20}$/, end: /^[A-Za-z]{1,20}$/, dash: /^(dash|dot)$/ });
    if (Array.isArray(q.pts)) q.pts = q.pts.filter(Array.isArray).map(p => [num(p[0], 0), num(p[1], 0)]); else delete q.pts;
    out.edges.push(q);
  }
  return out;
}

export function readNative(text) {
  if (!/diagramstudio/.test(text)) return null;
  try {
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    const meta = xml.getElementById('diagramstudio');
    const d = JSON.parse(meta.textContent);
    return d.app === 'diagramstudio' ? sanitize(d) : null;
  } catch { return null; }
}

// ─── Outline ↔ mind map ───────────────────────────────────────────────────────

/** Indented lines, Markdown headings and lists → [{ text, level }]. */
export function parseOutline(src) {
  const rows = [];
  let head = -1;
  for (const raw of src.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) continue;
    const h = raw.match(/^(#{1,6})\s+(.*)$/);
    if (h) { head = h[1].length - 1; rows.push({ text: h[2].trim(), indent: head - 100 }); continue; }
    const [, sp, body] = raw.match(/^(\s*)(.*)$/);
    rows.push({ text: body.replace(/^([-*+•]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '').trim(), indent: sp.replace(/\t/g, '    ').length });
  }
  const stack = [];
  return rows.filter(q => q.text).map(q => {
    while (stack.length && stack.at(-1) >= q.indent) stack.pop();
    stack.push(q.indent);
    return { text: q.text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\\n/g, '\n'), level: stack.length - 1 };
  });
}

export function outlineToData(src, { layout = 'mind', look = 'mind', line = look === 'org' ? 'elbow' : 'curve', title } = {}) {
  let rows = parseOutline(src);
  if (!rows.length) return null;
  if (rows.filter(q => q.level === 0).length > 1) rows = [{ text: title || t('Main topic'), level: 0 }, ...rows.map(q => ({ ...q, level: q.level + 1 }))];
  const data = emptyData(), path = [];
  for (const q of rows) {
    const n = { id: uid(), text: q.text, x: 0, y: 0, w: 0, h: 0 };
    if (q.level === 0) n.tree = { layout, look, line }; else n.parent = path[q.level - 1].id;
    path[q.level] = n;
    data.nodes.push(n);
  }
  normalize(data);
  return data;
}

/** Every tree of the diagram as an indented Markdown list. */
export function dataToOutline(data) {
  const ctx = context(data), out = [];
  const walk = (n, lv) => { out.push(`${'  '.repeat(lv)}- ${String(n.text || '').replace(/\n/g, ' · ')}`); ctx.kids(n.id).forEach(k => walk(k, lv + 1)); };
  const roots = data.nodes.filter(n => n.tree);
  roots.forEach(n => walk(n, 0));
  if (!roots.length) data.nodes.filter(n => n.text).forEach(n => walk(n, 0));
  return out.join('\n') + '\n';
}

// ─── CSV → org chart ──────────────────────────────────────────────────────────

export function parseCSV(src) {
  const first = src.split('\n')[0] || '';
  const sep = ['\t', ';', ','].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [[]];
  let cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"' && !cell.trim()) { q = true; cell = ''; } else if (c === sep) { rows.at(-1).push(cell.trim()); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell.trim());
  return rows.filter(x => x.some(Boolean));
}

const HEADS = {
  name: /^(full ?)?name$|^employee|^person|^mitarbeiter|^nom$|^nombre|^jméno|^imię|^nazwisko/i,
  role: /title|role|position|job|funktion|rolle|titel|poste|fonction|puesto|cargo|pozice|stanowisko/i,
  boss: /manager|reports? ?to|boss|supervisor|parent|vorgesetzt|chef|berichtet|responsable|superior|jefe|nadřízen|przełożon|kierownik/i,
  id: /^id$|^employee ?id|^nr\.?$|^number$/i,
};

/** Name, title, manager (any order with a header row, this order without). Managers by name or id. */
export function csvToData(src) {
  let rows = parseCSV(src);
  if (!rows.length) return null;
  let col = { name: 0, role: 1, boss: 2, id: -1 };
  const found = Object.fromEntries(Object.entries(HEADS).map(([k, re]) => [k, rows[0].findIndex(c => re.test(c))]));
  if (found.name >= 0 || found.boss >= 0) { if (found.name < 0) found.name = rows[0].findIndex((_, i) => !Object.values(found).includes(i)); col = found; rows = rows.slice(1); }
  const data = emptyData(), key = new Map(), low = s => (s || '').trim().toLowerCase();
  const list = rows.filter(q => q[col.name]).map(q => {
    const n = { id: uid(), text: [q[col.name], q[col.role]].filter(Boolean).join('\n'), x: 0, y: 0, w: 0, h: 0, boss: low(q[col.boss]) };
    if (col.id >= 0 && q[col.id]) key.set(low(q[col.id]), n);
    if (!key.has(low(q[col.name]))) key.set(low(q[col.name]), n);
    return n;
  });
  for (const n of list) { const b = key.get(n.boss); if (b && b !== n) n.parent = b.id; }
  const byId = new Map(list.map(n => [n.id, n]));
  for (const n of list) { const seen = new Set([n.id]); let p = n; while (p.parent) { p = byId.get(p.parent); if (seen.has(p.id)) { delete n.parent; break; } seen.add(p.id); } }
  const roots = list.filter(n => !n.parent);
  if (!roots.length) return null;
  let x = 0;
  for (const n of list) delete n.boss;
  for (const n of roots) n.tree = { layout: 'down', look: 'org', line: 'elbow' };
  data.nodes = list;
  // several people without a manager: charts side by side
  for (const n of roots) {
    const ctx = normalize(data), mine = data.nodes.filter(q => ctx.info.get(q.id).root === n);
    n.x += x - Math.min(...mine.map(q => q.x)); n.y = 0;
    normalize(data);
    x = Math.max(...mine.map(q => q.x + q.w)) + 60;
  }
  return data;
}

// ─── Mermaid ──────────────────────────────────────────────────────────────────

const M_SHAPES = [['(((', ')))', 'ellipse'], ['((', '))', 'ellipse'], ['([', '])', 'terminator'], ['[[', ']]', 'subprocess'], ['[(', ')]', 'database'], ['{{', '}}', 'hexagon'], ['[/', '/]', 'data'], ['[\\', '\\]', 'data'], ['[/', '\\]', 'manual'], ['[\\', '/]', 'manual'], ['(', ')', 'round'], ['[', ']', 'process'], ['{', '}', 'decision'], ['>', ']', 'offpage']];

/** Mermaid flowcharts, mind maps, sequence, class, state and ER diagrams. Returns null for anything else. */
export function mermaidToData(src) {
  src = src.replace(/^\s*```(mermaid)?\s*$/gm, '').replace(/^---[\s\S]*?\n---\s*\n/, '').replace(/%%\{[\s\S]*?\}%%/g, '').replace(/^\s*%%.*$/gm, '');
  let lines = src.split('\n').filter(l => l.trim());
  let head = lines.shift()?.trim() || '';
  if (/^sequenceDiagram\b/.test(head)) return sequenceToData(lines);
  if (/^classDiagram\b/.test(head)) return classToData(lines);
  if (/^erDiagram\b/.test(head)) return erToData(lines);
  if (/^stateDiagram\b/.test(head)) { lines = stateToFlow(lines); head = lines.shift(); }
  if (/^mindmap\b/.test(head)) {
    const body = lines.filter(l => !/^\s*(:::|::icon)/.test(l)).map(l => {
      const [, sp, rest] = l.match(/^(\s*)(.*)$/);
      const m = rest.match(/^[\w-]*\s*(\(\(|\{\{|\)\)|\[|\(|\))([\s\S]*?)(\)\)|\}\}|\(\(|\]|\)|\()\s*$/);
      return sp + clean(m ? m[2] : rest).replace(/\n/g, '\\n');
    }).join('\n');
    return outlineToData(body);
  }
  const hm = head.match(/^(?:graph|flowchart(?:-elk)?)\s*(TB|TD|BT|RL|LR)?\s*;?(.*)$/);
  if (!hm) return null;
  if (hm[2].trim()) lines.unshift(hm[2]);
  const data = emptyData(), nodes = new Map(), groups = [];
  const stack = [];
  const node = id => {
    if (!nodes.has(id)) { const n = { id: uid(), key: id, shape: 'process', text: id, x: 0, y: 0, w: SHAPES.process.w, h: SHAPES.process.h }; nodes.set(id, n); if (stack.length) stack.at(-1).members.push(n); }
    return nodes.get(id);
  };
  const LINK = /^\s*(<|x(?=[-=.])|o(?=[-=.]))?(?:(--|==|-\.)\s+([^\n]*?)\s*)?(-{2,}|={2,}|-?\.+-|~{3,})([>xo])?\s*(?:\|([^|]*)\|)?\s*/;
  const readNode = s => {
    const m = s.match(/^\s*([\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![-.>]))*)/u);
    if (!m) return null;
    const n = node(m[1]);
    let rest = s.slice(m[0].length);
    for (const [o, c, shape] of M_SHAPES) {
      if (!rest.startsWith(o)) continue;
      const quoted = rest.slice(o.length).match(/^\s*"([^"]*)"\s*/);
      const from = quoted ? o.length + quoted[0].length : o.length;
      const end = rest.indexOf(c, from);
      if (end < 0) continue;
      n.shape = shape; n.text = clean(rest.slice(o.length, end)); n.w = SHAPES[shape].w; n.h = SHAPES[shape].h;
      rest = rest.slice(end + c.length);
      break;
    }
    return [n, rest.replace(/^:::[\w-]+/, '')];
  };
  const readGroup = s => {
    const list = [];
    for (;;) { const q = readNode(s); if (!q) return list.length ? [list, s] : null; list.push(q[0]); s = q[1]; const amp = s.match(/^\s*&\s*/); if (!amp) return [list, s]; s = s.slice(amp[0].length); }
  };
  for (const line of lines.flatMap(l => (l.includes('"') ? [l.replace(/;\s*$/, '')] : l.split(';')))) {
    let s = line.trim();
    if (!s || /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(s)) continue;
    const sub = s.match(/^subgraph\s*(.*)$/);
    if (sub) { const m = sub[1].match(/^([\w-]+)?\s*\[(.*)\]$/) || sub[1].match(/^([\w-]+)$/)?.concat(sub[1]); const g = { title: clean(m ? m[2] : sub[1]), members: [], key: m?.[1] || sub[1].trim(), up: stack.at(-1) }; groups.push(g); stack.push(g); continue; }
    if (s === 'end') { stack.pop(); continue; }
    let left = readGroup(s);
    if (!left) continue;
    while (left[1].trim()) {
      const m = left[1].match(LINK);
      if (!m) break;
      const right = readGroup(left[1].slice(m[0].length));
      if (!right) break;
      const label = clean(m[6] ?? m[3] ?? ''), thick = m[4].includes('='), dotted = m[4].includes('.') || m[2] === '-.';
      const kind = { '>': 'arrow', x: 'one', o: 'circle' };
      if (!m[4].startsWith('~')) for (const a of left[0]) for (const b of right[0]) data.edges.push({ id: uid('e'), a: { id: a.id }, b: { id: b.id }, route: 'ortho', start: m[1] ? { '<': 'arrow', x: 'one', o: 'circle' }[m[1]] : 'none', end: m[5] ? kind[m[5]] : 'none', ...(label ? { text: label } : {}), ...(dotted ? { dash: 'dash' } : {}), ...(thick ? { sw: 3 } : {}) });
      left = right;
    }
  }
  data.nodes = [...nodes.values()].filter(n => !groups.some(g => g.key === n.key));
  if (!data.nodes.length) return null;
  const known = new Set(data.nodes.map(n => n.id));
  // Connectors to a whole group: laid out as if they went to its first or last shape, attached to the box below
  const toGroup = [];
  for (const g of groups) {
    const n = nodes.get(g.key), inner = g.members.filter(m => known.has(m.id));
    if (!n || !inner.length) continue;
    for (const e of data.edges) for (const [k, m] of [['a', inner.at(-1)], ['b', inner[0]]]) if (e[k].id === n.id) { e[k] = { id: m.id }; toGroup.push([e, k, g]); }
  }
  data.edges = data.edges.filter(e => known.has(e.a.id) && known.has(e.b.id));
  for (const n of data.nodes) if (n.text[0] === '\u0001') { const bar = /fork|join/.test(n.text), end = /end/.test(n.text); Object.assign(n, { shape: bar ? 'rect' : 'connector', c: 7, look: 'solid', w: bar ? 90 : 20, h: bar ? 8 : 20, text: '' }, end ? { look: 'outline', sw: 6 } : {}); }
  for (const n of data.nodes) { delete n.key; if (n.shape === 'decision') n.c = 2; else if (n.shape === 'terminator') n.look = 'solid'; }
  normalize(data);
  layered(data.nodes, data.edges, { LR: 'right', RL: 'left', BT: 'up' }[hm[1]] || 'down');
  for (const g of [...groups].reverse()) {
    const m = data.nodes.filter(n => g.members.includes(n));
    if (!m.length) continue;
    const x = Math.min(...m.map(n => n.x)) - 20, y = Math.min(...m.map(n => n.y)) - 52;
    const box = { id: uid(), shape: 'container', c: 7, text: g.title, x, y, w: Math.max(...m.map(n => n.x + n.w)) + 20 - x, h: Math.max(...m.map(n => n.y + n.h)) + 20 - y };
    data.nodes.unshift(box);
    for (const [e, k, q] of toGroup) if (q === g) e[k] = { id: box.id };
    g.up?.members.push(box);
  }
  return data;
}

/** Flowcharts as `flowchart`, a single tree as `mindmap`, lifelines as `sequenceDiagram`. */
export function dataToMermaid(data) {
  const ctx = context(data);
  if (data.nodes.some(n => SHAPES[n.shape]?.life)) return dataToSequence(data);
  const roots = data.nodes.filter(n => n.tree);
  const q = s => String(s || ' ').replace(/"/g, '#quot;').replace(/\n/g, '<br>');
  if (roots.length === 1 && data.nodes.every(n => ctx.info.get(n.id).root) && !data.edges.length) {
    const out = ['mindmap'];
    const walk = (n, lv) => { out.push(`${'  '.repeat(lv + 1)}${lv ? `n${out.length}["${q(n.text)}"]` : `root(("${q(n.text)}"))`}`); ctx.kids(n.id).forEach(k => walk(k, lv + 1)); };
    walk(roots[0], 0);
    return out.join('\n') + '\n';
  }
  const name = new Map(data.nodes.map((n, i) => [n.id, `n${i + 1}`]));
  const wide = data.edges.reduce((a, e) => { const p = ctx.byId.get(e.a.id), r = ctx.byId.get(e.b.id); return p && r ? a + Math.abs(r.x - p.x) - Math.abs(r.y - p.y) : a; }, 0) > 0;
  const out = [`flowchart ${wide ? 'LR' : 'TD'}`];
  const wrap = { terminator: ['([', '])'], pill: ['([', '])'], decision: ['{', '}'], diamond: ['{', '}'], database: ['[(', ')]'], subprocess: ['[[', ']]'], hexagon: ['{{', '}}'], prep: ['{{', '}}'], ellipse: ['((', '))'], connector: ['((', '))'], data: ['[/', '/]'], round: ['(', ')'] };
  const boxes = data.nodes.filter(n => SHAPES[n.shape]?.container), used = new Set();
  const line = (n, pad) => { const [a, b] = wrap[resolve(n, ctx).shape] || ['[', ']']; out.push(`${pad}${name.get(n.id)}${a}"${q(n.text)}"${b}`); };
  for (const c of boxes) {
    out.push(`  subgraph ${name.get(c.id)}["${q(c.text)}"]`);
    for (const n of data.nodes) if (!SHAPES[n.shape]?.container && !used.has(n.id) && inBox(n, c)) { used.add(n.id); line(n, '    '); }
    out.push('  end');
  }
  for (const n of data.nodes) if (!SHAPES[n.shape]?.container && !used.has(n.id)) line(n, '  ');
  for (const n of data.nodes) if (n.parent) out.push(`  ${name.get(n.parent)} --- ${name.get(n.id)}`);
  for (const e of data.edges) {
    if (!e.a.id || !e.b.id) continue;
    const mid = e.dash ? '-.-' : (e.sw ?? 1.6) >= 3 ? '===' : '---', to = (e.end || 'arrow') !== 'none';
    const link = `${(e.start || 'none') !== 'none' ? '<' : ''}${to ? (e.dash ? '-.->' : mid.slice(0, 2) + '>') : mid}`;
    out.push(`  ${name.get(e.a.id)} ${link}${e.text ? `|"${q(e.text)}"|` : ''} ${name.get(e.b.id)}`);
  }
  return out.join('\n') + '\n';
}
export const inBox = (n, c) => n.x >= c.x - 1 && n.y >= c.y - 1 && n.x + n.w <= c.x + c.w + 1 && n.y + n.h <= c.y + c.h + 1;

// ─── draw.io ──────────────────────────────────────────────────────────────────

const styleMap = s => Object.fromEntries((s || '').split(';').filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? [p, true] : [p.slice(0, i), p.slice(i + 1)]; }));
const htmlText = s => {
  if (!/[<&]/.test(s)) return s;
  const d = new DOMParser().parseFromString(s.replace(/<br[^>]*>/gi, '\n').replace(/<\/(div|p|li|h\d)>/gi, '\n').replace(/([^\n])<(div|p|li)/gi, '$1\n<$2'), 'text/html');
  return d.body.textContent.replace(/\u00a0/g, ' ').replace(/\n{2,}/g, '\n').trim();
};
const hex = c => { if (!c || c === 'default') return undefined; if (c === 'none') return 'none'; if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase(); if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + [...c.slice(1)].map(x => x + x).join('').toLowerCase(); return undefined; };

/** Names of the floor plan shapes in draw.io. */
const PLAN = { wall: 'wall', window: 'window', door: 'doorLeft', stairs: 'stairs', bed: 'bed_double', sofa: 'sofa', chair: 'chair', desk: 'workstation', wardrobe: 'dresser', stove: 'range_1', sink: 'sink_1', basin: 'sink_2', toilet: 'toilet', bath: 'bathtub', plant: 'plant' };
const DIRECTION = ['east', 'south', 'west', 'north'];

function drawioShape(s) {
  if (s.shape === 'image') return 'image';
  if (s.shape === 'umlLifeline') return 'lifeline';
  if (s.swimlane === true && s.horizontal === '0') return 'lane';
  const by = { ellipse: 'ellipse', rhombus: 'decision', triangle: 'triangle', hexagon: 'hexagon', cloud: 'cloud', cylinder: 'database', cylinder3: 'database', parallelogram: 'data', document: 'document', process: 'subprocess', step: 'step', note: 'note', umlActor: 'actor', actor: 'actor', callout: 'callout', singleArrow: 'arrow', manualInput: 'manual', delay: 'delay', offPageConnector: 'offpage', swimlane: 'container', text: 'text' };
  for (const [k, v] of Object.entries(by)) if (s[k] === true || s.shape === k) return v;
  if (s.shape === 'mxgraph.basic.star') return 'star';
  const plan = String(s.shape || '').match(/^mxgraph\.floorplan\.(\w+)/)?.[1];
  if (plan) return Object.keys(PLAN).find(k => PLAN[k] === plan) || 'rect';
  const m = String(s.shape || '').match(/^mxgraph\.flowchart\.(\w+)/)?.[1];
  const flow = { terminator: 'terminator', start_1: 'terminator', start_2: 'ellipse', decision: 'decision', process: 'process', data: 'data', document: 'document', database: 'database', predefined_process: 'subprocess', manual_input: 'manual', preparation: 'prep', delay: 'delay', 'off-page_reference': 'offpage', 'on-page_reference': 'connector' };
  if (m && flow[m]) return flow[m];
  if (s.rounded === '1') return +s.arcSize >= 40 ? 'terminator' : 'round';
  return 'rect';
}

/** All pages of a draw.io file: [{ name, data, skipped, simplified }]. */
export async function readDrawio(text) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('xml');
  const pages = [];
  const list = [...xml.querySelectorAll('diagram')];
  if (!list.length && xml.querySelector('mxGraphModel')) pages.push({ name: '', model: xml.querySelector('mxGraphModel') });
  for (const d of list) {
    let model = d.querySelector('mxGraphModel');
    if (!model && d.textContent.trim()) {
      const { inflateSync, strFromU8 } = await fflate();
      const raw = strFromU8(inflateSync(Uint8Array.from(atob(d.textContent.trim()), c => c.charCodeAt(0))), true);
      model = new DOMParser().parseFromString(decodeURIComponent(raw), 'application/xml').querySelector('mxGraphModel');
    }
    if (model) pages.push({ name: d.getAttribute('name') || '', model });
  }
  return pages.map(p => ({ name: p.name, ...modelToData(p.model) }));
}

/**
 * draw.io's waypoints say where a connector passes, ours are its corners. Adds the corners in between, and
 * settles which side of a shape the connector uses where the file leaves that open.
 */
function waypointsToBends(way, e, A, B) {
  const near = (a, b) => Math.abs(a - b) <= 1.5;
  const pts = way.map(p => [...p]);
  // k is the coordinate a bend shares with its end: 0 when the connector leaves up or down, 1 when sideways
  const tie = (end, n, p, next) => {
    if (!n) return { at: [end.x, end.y], k: next ? (near(p[1], next[1]) ? 0 : 1) : near(p[0], end.x) ? 0 : 1 };
    const at = [n.x + n.w / 2, n.y + n.h / 2];
    if (end.p) return { at, k: 'ns'.includes(end.p) ? 0 : 1 };
    const above = p[0] >= n.x && p[0] <= n.x + n.w && (p[1] < n.y || p[1] > n.y + n.h), beside = p[1] >= n.y && p[1] <= n.y + n.h;
    end.p = above ? (p[1] < at[1] ? 'n' : 's') : p[0] < at[0] ? 'w' : 'e';
    const k = above ? 0 : 1;
    if (above || beside) p[k] = at[k]; // it left the shape beside the middle of that side: move it there
    return { at, k };
  };
  const S = tie(e.a, A, pts[0], pts[1]), E = tie(e.b, B, pts.at(-1), pts.at(-2));
  const corner = (p, k, at) => (k ? [p[0], at[1]] : [at[0], p[1]]);
  const out = [];
  if (!near(pts[0][S.k], S.at[S.k])) out.push(corner(pts[0], S.k, S.at));
  let sideways = out.length ? !S.k : !!S.k; // direction in which the connector reaches the current point
  for (const [i, p] of pts.entries()) {
    const last = i ? pts[i - 1] : null;
    if (last && !near(last[0], p[0]) && !near(last[1], p[1])) {
      const from = out.at(-2) || S.at, c = sideways ? 0 : 1; // go on straight, unless that would lead back
      if ((last[c] - from[c]) * (p[c] - last[c]) < 0) sideways = !sideways;
      out.push(sideways ? [p[0], last[1]] : [last[0], p[1]]); sideways = !sideways;
    } else if (last) sideways = near(last[1], p[1]);
    out.push(p);
  }
  if (!near(pts.at(-1)[E.k], E.at[E.k])) out.push(corner(pts.at(-1), E.k, E.at));
  return out;
}

function modelToData(model) {
  const data = { ...emptyData(), assets: {} };
  const cells = new Map(), map = new Map();
  let skipped = 0, simplified = 0;
  for (const c of model.querySelectorAll('mxCell')) {
    const wrap = ['object', 'UserObject'].includes(c.parentNode.nodeName) ? c.parentNode : null;
    const id = c.getAttribute('id') || wrap?.getAttribute('id');
    const g = c.querySelector('mxGeometry');
    cells.set(id, { id, c, style: styleMap(c.getAttribute('style')), value: c.getAttribute('value') ?? wrap?.getAttribute('label') ?? '', parent: c.getAttribute('parent'), g, x: +g?.getAttribute('x') || 0, y: +g?.getAttribute('y') || 0, w: +g?.getAttribute('width') || 0, h: +g?.getAttribute('height') || 0, vertex: c.getAttribute('vertex') === '1', edge: c.getAttribute('edge') === '1' });
  }
  const origin = id => { let x = 0, y = 0, p = cells.get(id), i = 0; while (p && i++ < 50) { if (p.vertex) { x += p.x; y += p.y; } p = cells.get(p.parent); } return [x, y]; };
  const font = s => ({ ...(+s.fontSize && +s.fontSize !== 12 ? { size: +s.fontSize } : { size: 12 }), bold: !!(+s.fontStyle & 1), ...(+s.fontStyle & 2 ? { italic: true } : {}), ...(hex(s.fontColor) && hex(s.fontColor) !== 'none' ? { color: hex(s.fontColor) } : {}) });
  // Tables are built from many small cells there: read them as one table, connectors to a row go to the table
  const kids = new Map();
  for (const q of cells.values()) if (q.vertex && q.g?.getAttribute('relative') !== '1') { if (!kids.has(q.parent)) kids.set(q.parent, []); kids.get(q.parent).push(q); }
  const under = q => (kids.get(q.id) || []).flatMap(k => [k, ...under(k)]);
  const isRow = q => q.style.shape === 'tableRow' || q.style.shape === 'partialRectangle' || (q.style.text === true && !kids.has(q.id)) || q.style.line === true;
  const tables = new Map(), inTable = new Map();
  for (const q of cells.values()) {
    const rows = kids.get(q.id);
    if (!q.vertex || !rows || inTable.has(q.id) || !(q.style.shape === 'table' || (q.style.swimlane === true && q.style.childLayout === 'stackLayout')) || !rows.every(isRow)) continue;
    const cellX = k => k.x + (+k.style.spacingLeft || 0);
    const lines = [...rows].sort((a, b) => a.y - b.y).map(row => [...under(row).map(k => [k.x + (k.parent === row.id ? 0 : 1), htmlText(k.value)]), [cellX(row), htmlText(row.value)]].filter(c => c[1]).sort((a, b) => a[0] - b[0]).map(c => c[1].replace(/\n/g, ' ')).join('  ')).filter(Boolean);
    tables.set(q.id, [htmlText(q.value).replace(/\n/g, ' '), ...lines].join('\n'));
    for (const k of under(q)) inTable.set(k.id, q.id);
  }
  for (const q of cells.values()) {
    if (!q.vertex || q.g?.getAttribute('relative') === '1' || q.style.group === true || inTable.has(q.id)) continue;
    if (tables.has(q.id)) {
      const [px, py] = origin(q.parent), n = { id: uid(), shape: 'table', text: tables.get(q.id), x: px + q.x, y: py + q.y, w: Math.max(80, q.w), h: Math.max(40, q.h), c: 7, size: Math.max(10, Math.min(14, +q.style.fontSize || 12)) };
      map.set(q.id, n); data.nodes.push(n);
      continue;
    }
    const s = q.style, shape = drawioShape(s), [px, py] = origin(q.parent);
    const n = { id: uid(), shape, text: htmlText(q.value), x: px + q.x, y: py + q.y, w: Math.max(8, q.w), h: Math.max(8, q.h), look: 'outline', c: 7, fill: hex(s.fillColor) ?? (shape === 'text' ? 'none' : '#ffffff'), stroke: hex(s.strokeColor) ?? (shape === 'text' ? 'none' : '#1f2933'), ...font(s) };
    if (+s.strokeWidth) n.sw = +s.strokeWidth;
    if (s.dashed === '1') n.dash = 'dash';
    if (SHAPES[shape]?.turns && DIRECTION.indexOf(s.direction) > 0) n.turn = DIRECTION.indexOf(s.direction);
    if (['left', 'right', 'center'].includes(s.align)) n.align = s.align;
    if (['top', 'bottom', 'middle'].includes(s.verticalAlign) && shape !== 'container') n.valign = s.verticalAlign;
    if (shape === 'image') {
      const src = String(s.image || '').replace(/^data:([^,;]+),(?!.*;base64)/, (m, type) => `data:${type};base64,`);
      n.fill = 'none'; n.stroke = 'none';
      if (/^data:image\//.test(src)) { n.img = uid('i'); data.assets[n.img] = src; } else { n.shape = 'rect'; n.stroke = '#94a3b8'; n.dash = 'dash'; skipped++; }
    }
    if (/^mxgraph\./.test(s.shape || '') && ['rect', 'round'].includes(n.shape)) simplified++;
    map.set(q.id, n);
    data.nodes.push(n);
  }
  for (const q of cells.values()) {
    if (!q.edge) continue;
    const s = q.style, [px, py] = origin(q.parent);
    const pt = as => { const p = q.g?.querySelector(`mxPoint[as="${as}"]`); return p ? { x: px + (+p.getAttribute('x') || 0), y: py + (+p.getAttribute('y') || 0) } : null; };
    const port = (x, y) => (x === undefined ? {} : +y === 0 && +x > 0 && +x < 1 ? { p: 'n' } : +y === 1 && +x > 0 && +x < 1 ? { p: 's' } : +x === 0 ? { p: 'w' } : +x === 1 ? { p: 'e' } : {});
    const end = k => { const id = q.c.getAttribute(k); return map.get(inTable.get(id) || id); }, A = end('source'), B = end('target');
    const life = (n, y) => (SHAPES[n.shape]?.life && y !== undefined ? { at: Math.round(+y * n.h) || 0 } : null);
    const a = A ? { id: A.id, ...(life(A, s.exitY) || port(s.exitX, s.exitY)) } : pt('sourcePoint'), b = B ? { id: B.id, ...(life(B, s.entryY) || port(s.entryX, s.entryY)) } : pt('targetPoint');
    if (!a || !b) { skipped++; continue; }
    const mark = (v, fill, def) => (v === undefined ? def : { none: 'none', classic: 'arrow', block: fill === '0' ? 'triangle' : 'arrow', classicThin: 'arrow', blockThin: 'arrow', open: 'open', openThin: 'open', diamond: fill === '0' ? 'diamondOpen' : 'diamond', diamondThin: fill === '0' ? 'diamondOpen' : 'diamond', oval: 'circle', ERmany: 'many', ERoneToMany: 'many', ERone: 'one', ERmandOne: 'one', ERzeroToMany: 'zeroMany', ERzeroToOne: 'zeroOne' }[v] || 'arrow');
    const label = [q.value, ...[...cells.values()].filter(k => k.parent === q.id && k.vertex).map(k => k.value)].map(htmlText).filter(Boolean).join('\n');
    const e = { id: uid('e'), a, b, route: s.curved === '1' ? 'curve' : /orthogonal|elbow|entityRelation/i.test(s.edgeStyle || '') ? 'ortho' : 'straight', start: mark(s.startArrow, s.startFill, 'none'), end: mark(s.endArrow, s.endFill, 'arrow'), stroke: hex(s.strokeColor) && hex(s.strokeColor) !== 'none' ? hex(s.strokeColor) : '#1f2933', ...(label ? { text: label, size: +s.fontSize || 11 } : {}) };
    if (+s.strokeWidth) e.sw = +s.strokeWidth;
    if (s.dashed === '1') e.dash = 'dash';
    const way = [...q.g?.querySelectorAll('Array[as="points"] > mxPoint') || []].map(p => [px + (+p.getAttribute('x') || 0), py + (+p.getAttribute('y') || 0)]);
    if (way.length && e.route !== 'curve' && !(A && A === B)) { e.route = 'ortho'; e.pts = waypointsToBends(way, e, A, B); }
    data.edges.push(e);
  }
  return { data: sanitize(data), skipped, simplified };
}

const xmlAttr = s => String(s).replace(/[&<>"\n]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;' }[c]));

const html = s => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>');

export function writeDrawio(doc) {
  const data = doc.data, scene = buildScene(data), { ctx } = scene;
  const name = new Map(data.nodes.map((n, i) => [n.id, `n${i + 2}`]));
  const shapeStyle = { rect: '', round: 'rounded=1;arcSize=16', process: 'rounded=1;arcSize=6', pill: 'rounded=1;arcSize=50', terminator: 'rounded=1;arcSize=50', ellipse: 'ellipse', connector: 'ellipse', diamond: 'rhombus', decision: 'rhombus', triangle: 'triangle;direction=north', hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2;fixedSize=1', prep: 'shape=hexagon;perimeter=hexagonPerimeter2;fixedSize=1', cloud: 'ellipse;shape=cloud', arrow: 'shape=singleArrow', callout: 'shape=callout;perimeter=calloutPerimeter', text: 'text', data: 'shape=parallelogram;perimeter=parallelogramPerimeter;fixedSize=1', document: 'shape=document;boundedLbl=1', subprocess: 'shape=process;backgroundOutline=1;size=0.07', database: 'shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=12', manual: 'shape=manualInput', delay: 'shape=delay', offpage: 'shape=offPageConnector;size=0.32', card: 'rounded=1;arcSize=12', container: 'swimlane;startSize=34;rounded=1;arcSize=6', lane: 'swimlane;horizontal=0;startSize=110', table: 'rounded=1;arcSize=5', note: 'shape=note;size=18', actor: 'shape=actor;verticalLabelPosition=bottom;verticalAlign=top', step: 'shape=step;perimeter=stepPerimeter;fixedSize=1', star: 'shape=mxgraph.basic.star', line: 'text', icon: 'shape=image;imageAspect=0;verticalLabelPosition=bottom;verticalAlign=top', image: 'shape=image;imageAspect=0;verticalLabelPosition=bottom;verticalAlign=top' };
  const out = [];
  const order = [...data.nodes].sort((a, b) => (SHAPES[b.shape]?.container ? 1 : 0) - (SHAPES[a.shape]?.container ? 1 : 0));
  for (const n of order) {
    if (ctx.hidden(n.id)) continue;
    const st = resolve(n, ctx);
    let extra = '';
    if (n.img && doc.assets[n.img]) extra = `;image=${doc.assets[n.img].replace(/;base64,/, ',')}`;
    if (st.shape === 'icon') extra = `;image=data:image/svg+xml,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path fill="${n.color || st.base}"${n.rule ? ` fill-rule="${n.rule}"` : ''} d="${n.icon || ''}"/></svg>`)}`;
    const plan = st.def.life ? `shape=umlLifeline;perimeter=lifelinePerimeter;size=${LIFE}` : PLAN[st.shape] ? `shape=mxgraph.floorplan.${PLAN[st.shape]};direction=${DIRECTION[n.turn || 0]}` : null;
    const style = `${plan ?? shapeStyle[st.shape] ?? ''};html=1;whiteSpace=wrap;fillColor=${st.fill || 'none'};strokeColor=${st.def.underline ? 'none' : st.stroke || 'none'};fontColor=${st.color};fontSize=${st.size};fontStyle=${(st.bold || st.card ? 1 : 0) + (st.italic ? 2 : 0)};align=${st.align}${['actor', 'icon', 'image'].includes(st.shape) ? '' : `;verticalAlign=${st.valign}`};strokeWidth=${st.sw}${st.dash ? ';dashed=1' : ''}${st.align === 'left' ? ';spacingLeft=10' : ''}${extra};`.replace(/^;/, '');
    const label = html(n.text);
    const iconH = st.shape === 'icon' && n.text ? 24 : 0;
    out.push(`<mxCell id="${name.get(n.id)}" value="${xmlAttr(label)}" style="${xmlAttr(style)}" vertex="1" parent="1"><mxGeometry x="${Math.round(n.x)}" y="${Math.round(n.y)}" width="${Math.round(n.w)}" height="${Math.round(n.h - iconH)}" as="geometry"/></mxCell>`);
  }
  const PORT = { n: [0.5, 0], e: [1, 0.5], s: [0.5, 1], w: [0, 0.5] };
  const mark = { none: 'none', arrow: 'classic', open: 'open', triangle: 'block', diamond: 'diamond', diamondOpen: 'diamond', circle: 'oval', many: 'ERoneToMany', one: 'ERmandOne', zeroMany: 'ERzeroToMany', zeroOne: 'ERzeroToOne' };
  const hollow = k => (['triangle', 'diamondOpen', 'circle'].includes(k) ? 0 : 1);
  data.edges.forEach((e, i) => {
    const q = scene.routes.get(e.id);
    if (!q) return;
    const ex = q.a && e.a.id ? `exitX=${PORT[q.a][0]};exitY=${PORT[q.a][1]};exitDx=0;exitDy=0;` : '', en = q.b && e.b.id ? `entryX=${PORT[q.b][0]};entryY=${PORT[q.b][1]};entryDx=0;entryDy=0;` : '';
    const life = (o, w) => { const n = o.id && ctx.byId.get(o.id); return n && SHAPES[n.shape]?.life ? `${w}X=0.5;${w}Y=${Math.round(lifeAt(n, o.at) / n.h * 1e4) / 1e4};${w}Dx=0;${w}Dy=0;${w}Perimeter=0;` : ''; };
    const s = e.start || 'none', d = e.end || 'arrow';
    const style = `${e.route === 'straight' ? 'edgeStyle=none;' : e.route === 'curve' ? 'curved=1;edgeStyle=orthogonalEdgeStyle;' : 'edgeStyle=orthogonalEdgeStyle;rounded=1;'}${life(e.a, 'exit')}${life(e.b, 'entry')}html=1;startArrow=${mark[s]};startFill=${hollow(s)};endArrow=${mark[d]};endFill=${hollow(d)};strokeColor=${e.stroke || ctx.theme.line};strokeWidth=${e.sw ?? 1.6};fontSize=${e.size || 13};fontColor=${e.color || ctx.theme.ink};${e.dash ? 'dashed=1;' : ''}${ex}${en}`;
    const pt = (o, as) => (o.id ? '' : `<mxPoint x="${Math.round(o.x)}" y="${Math.round(o.y)}" as="${as}"/>`);
    const bends = q.manual || q.self ? `<Array as="points">${q.pts.slice(1, -1).map(p => `<mxPoint x="${Math.round(p[0])}" y="${Math.round(p[1])}"/>`).join('')}</Array>` : '';
    out.push(`<mxCell id="e${i + 1}" value="${xmlAttr(html(e.text))}" style="${style}" edge="1" parent="1"${e.a.id ? ` source="${name.get(e.a.id)}"` : ''}${e.b.id ? ` target="${name.get(e.b.id)}"` : ''}><mxGeometry relative="1" as="geometry">${pt(e.a, 'sourcePoint')}${pt(e.b, 'targetPoint')}${bends}</mxGeometry></mxCell>`);
  });
  for (const n of data.nodes) {
    if (!n.parent || ctx.hidden(n.id)) continue;
    const info = ctx.info.get(n.id), line = info.root?.tree?.line, st = resolve(n, ctx), org = info.root?.tree?.look !== 'mind';
    const p = ctx.byId.get(n.parent), vert = ['down', 'up'].includes(info.root?.tree?.layout), before = vert ? n.y < p.y : n.x < p.x;
    const side = vert ? (before ? ['n', 's'] : ['s', 'n']) : before ? ['w', 'e'] : ['e', 'w'];
    out.push(`<mxCell id="t${name.get(n.id)}" value="" style="${line === 'elbow' ? 'edgeStyle=orthogonalEdgeStyle;rounded=1;' : line === 'straight' ? 'edgeStyle=none;' : 'edgeStyle=entityRelationEdgeStyle;curved=1;'}html=1;endArrow=none;strokeColor=${org ? ctx.theme.line : st.base};strokeWidth=2;exitX=${PORT[side[0]][0]};exitY=${PORT[side[0]][1]};entryX=${PORT[side[1]][0]};entryY=${PORT[side[1]][1]};" edge="1" parent="1" source="${name.get(n.parent)}" target="${name.get(n.id)}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
  }
  return `<mxfile host="editor-free.com" agent="Diagram Studio"><diagram id="d1" name="${xmlAttr(doc.name.replace(/\.svg$/i, ''))}"><mxGraphModel dx="800" dy="600" grid="1" gridSize="10" page="0" background="${scene.bg}"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${out.join('')}</root></mxGraphModel></diagram></mxfile>`;
}
