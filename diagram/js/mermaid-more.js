// mermaid-more.js
// The Mermaid diagrams that are not flowcharts or mind maps: sequence, class, entity relationship and state.
// State diagrams are rewritten as a flowchart, which formats.js reads.

import { uid, emptyData } from './doc.js';
import { SHAPES, HEAD, LIFE } from './shapes.js';
import { normalize } from './tree.js';
import { layered } from './arrange.js';
import { layoutText } from './text.js';

export const clean = s => s.trim().replace(/^"([\s\S]*)"$/, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/#quot;/g, '"').replace(/#35;/g, '#').replace(/#59;/g, ';').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/^`|`$/g, '');

// ─── Sequence ─────────────────────────────────────────────────────────────────

const ARROW = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|--x|-x|--\)|-\)|-->|->)\s*([+-])?\s*([^:]+?)\s*(?::\s*(.*))?$/;
const FRAMES = /^(loop|alt|opt|par|critical|break|rect)\b\s*(.*)$/;

export function sequenceToData(lines) {
  const data = emptyData(), who = new Map(), steps = [], open = [];
  const person = (key, name) => { key = key.trim(); if (!who.has(key)) who.set(key, { i: who.size, name: clean(name || key) }); else if (name) who.get(key).name = clean(name); return who.get(key); };
  let number = 0, box = 0;
  for (const line of lines) {
    const s = line.trim().replace(/;$/, '');
    let m;
    if ((m = s.match(/^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/i))) { person(m[1].replace(/@\{.*\}$/, ''), m[2]); continue; }
    if (/^autonumber\b/.test(s)) { number = /off/.test(s) ? 0 : 1; continue; }
    if (/^(activate|deactivate|destroy|title|accTitle|accDescr|links?|properties)\b/.test(s)) continue;
    if (/^box\b/.test(s)) { box++; continue; }
    if ((m = s.match(FRAMES))) { const f = { kind: 'open', word: m[1], text: clean(m[2]), plain: m[1] === 'rect', lo: Infinity, hi: -Infinity }; open.push(f); steps.push(f); continue; }
    if ((m = s.match(/^(else|and|option)\b\s*(.*)$/))) { if (open.length) steps.push({ kind: 'else', text: clean(m[2]) || m[1], frame: open.at(-1) }); continue; }
    if (s === 'end') { const f = open.pop(); if (f) { steps.push({ kind: 'close', frame: f }); const up = open.at(-1); if (up) { up.lo = Math.min(up.lo, f.lo); up.hi = Math.max(up.hi, f.hi); } } else if (box) box--; continue; }
    const reach = (...list) => { const f = open.at(-1); if (f) for (const p of list) { f.lo = Math.min(f.lo, p.i); f.hi = Math.max(f.hi, p.i); } };
    if ((m = s.match(/^note\s+(right of|left of|over)\s+([^:]+):\s*(.*)$/i))) { const ps = m[2].split(',').map(k => person(k)); reach(...ps); steps.push({ kind: 'note', where: m[1].toLowerCase(), ps, text: clean(m[3]) }); continue; }
    if ((m = s.match(ARROW))) {
      const a = person(m[1]), b = person(m[4]); reach(a, b);
      steps.push({ kind: 'msg', a, b, op: m[2], text: `${number ? `${number++}. ` : ''}${clean(m[5] || '')}` });
    }
  }
  while (open.length) steps.push({ kind: 'close', frame: open.pop() });
  const ps = [...who.values()];
  if (!ps.length) return null;
  // Columns far enough apart for the texts between them
  const need = ps.map(() => 0), size = text => layoutText(text, { size: 13 }, 180), noteW = q => Math.min(200, Math.max(110, Math.ceil(layoutText(q.text, { size: 13 }, 170).w) + 28));
  for (const q of steps) {
    if (q.kind === 'msg') { const lo = Math.min(q.a.i, q.b.i), n = Math.max(1, Math.abs(q.a.i - q.b.i)), w = size(q.text).w + (q.a === q.b ? 70 : 44); for (let i = lo; i < lo + n; i++) need[i] = Math.max(need[i], w / n); }
    if (q.kind === 'note') { q.w = noteW(q); if (q.where === 'right of') need[q.ps[0].i] = Math.max(need[q.ps[0].i], q.w + 30); if (q.where === 'left of' && q.ps[0].i) need[q.ps[0].i - 1] = Math.max(need[q.ps[0].i - 1], q.w + 30); }
  }
  for (const p of ps) { p.w = Math.min(200, Math.max(120, Math.ceil(layoutText(p.name, { size: 14, bold: true }, 180).w) + 30)); }
  ps.forEach((p, i) => { p.cx = i ? ps[i - 1].cx + Math.max(need[i - 1], (ps[i - 1].w + p.w) / 2 + 26) : p.w / 2; });
  for (const p of ps) p.n = { id: uid(), shape: 'lifeline', text: p.name, x: Math.round(p.cx - p.w / 2), y: 0, w: p.w, h: 0, c: p.i % 6 };
  const frames = [], notes = [], stack = [];
  let y = LIFE + 12;
  for (const q of steps) {
    if (q.kind === 'msg') {
      const self = q.a === q.b, h = q.text ? size(q.text).h : 0;
      y += self ? 18 : h + 16;
      const y2 = self ? y + Math.max(26, h + 6) : y;
      const dash = q.op.startsWith('--') || q.op.startsWith('<<--');
      data.edges.push({ id: uid('e'), a: { id: q.a.n.id, at: y }, b: { id: q.b.n.id, at: y2 }, route: 'straight', start: q.op.startsWith('<<') ? 'arrow' : 'none', end: /x$/.test(q.op) ? 'one' : /\)$/.test(q.op) ? 'open' : />>$/.test(q.op) ? 'arrow' : 'none', ...(q.text ? { text: q.text } : {}), ...(dash ? { dash: 'dash' } : {}) });
      y = y2 + 8;
    } else if (q.kind === 'note') {
      const xs = q.ps.map(p => p.cx), lo = Math.min(...xs), hi = Math.max(...xs);
      const w = q.where === 'over' && hi > lo ? Math.max(q.w, hi - lo + 60) : q.w, h = Math.max(36, Math.ceil(layoutText(q.text, { size: 13 }, w - 24).h) + 24);
      const x = q.where === 'right of' ? hi + 14 : q.where === 'left of' ? lo - 14 - w : (lo + hi - w) / 2;
      y += 10;
      notes.push({ id: uid(), shape: 'note', c: 2, size: 13, text: q.text, x: Math.round(x), y, w: Math.round(w), h });
      y += h + 6;
    } else if (q.kind === 'open') { y += 12; q.y = y; q.depth = stack.length; stack.push(q); y += q.plain ? 4 : HEAD + 4; } else if (q.kind === 'else') { y += 18; q.y = y; (q.frame.parts ||= []).push(q); y += 6; } else {
      const f = q.frame; stack.pop(); y += 14;
      if (f.lo > f.hi) { f.lo = 0; f.hi = ps.length - 1; }
      const m = 54 - Math.min(4, f.depth) * 9, x = Math.round(ps[f.lo].cx - m), w = Math.round(ps[f.hi].cx + m + (f.lo === f.hi ? 90 : 0)) - x;
      if (!f.plain) frames.push({ id: uid(), shape: 'container', c: 7, fill: 'none', align: 'left', text: `${f.word}${f.text ? ` [${f.text}]` : ''}`, x, y: f.y, w, h: y - f.y });
      for (const p of f.parts || []) data.edges.push({ id: uid('e'), a: { x, y: p.y }, b: { x: x + w, y: p.y }, route: 'straight', end: 'none', dash: 'dash', sw: 1, text: `[${p.text}]` });
      y += 4;
    }
  }
  for (const p of ps) p.n.h = y + 24;
  data.nodes = [...ps.map(p => p.n), ...frames.reverse(), ...notes];
  return data;
}

/** The other way round: lifelines from left to right, everything else from top to bottom. */
export function dataToSequence(data) {
  const q = s => String(s || '').replace(/\n/g, '<br>').replace(/;/g, '#59;');
  const lives = data.nodes.filter(n => n.shape === 'lifeline').sort((a, b) => a.x - b.x), name = new Map(lives.map((n, i) => [n.id, `p${i + 1}`]));
  const out = ['sequenceDiagram', ...lives.map(n => `  participant ${name.get(n.id)} as ${q(n.text) || ' '}`)], rows = [];
  for (const e of data.edges) {
    if (!name.has(e.a.id) || !name.has(e.b.id)) { if (!e.a.id && !e.b.id && /^\[.*\]$/.test(e.text || '')) rows.push([e.a.y, 1, `else ${q(e.text.slice(1, -1))}`]); continue; }
    const n = lives.find(l => l.id === e.a.id), end = e.end || 'arrow', d = e.dash ? '--' : '-';
    const op = end === 'none' ? `${d}>` : end === 'one' ? `${d}x` : end === 'open' ? `${d})` : `${(e.start || 'none') !== 'none' ? '<<' : ''}${d}>>`;
    rows.push([n.y + (e.a.at ?? n.h / 2), 1, `${name.get(e.a.id)}${op}${name.get(e.b.id)}: ${q(e.text)}`]);
  }
  const over = (x0, x1) => { const l = lives.filter(n => n.x + n.w / 2 >= x0 && n.x + n.w / 2 <= x1); return l.length ? [...new Set([l[0], l.at(-1)])] : null; };
  for (const n of data.nodes) {
    if (SHAPES[n.shape]?.container) {
      const m = String(n.text || '').match(/^(loop|alt|opt|par|critical|break)\b\s*\[?(.*?)\]?$/s);
      rows.push([n.y, 0, m ? `${m[1]} ${q(m[2])}` : `opt ${q(n.text)}`], [n.y + n.h, 2, 'end']);
    } else if (n.shape !== 'lifeline' && n.text) {
      const l = over(n.x, n.x + n.w), c = n.x + n.w / 2, near = [...lives].sort((a, b) => Math.abs(a.x + a.w / 2 - c) - Math.abs(b.x + b.w / 2 - c))[0];
      rows.push([n.y, 1, l ? `Note over ${l.map(k => name.get(k.id)).join(',')}: ${q(n.text)}` : `Note ${near.x + near.w / 2 < c ? 'right' : 'left'} of ${name.get(near.id)}: ${q(n.text)}`]);
    }
  }
  return [...out, ...rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(r => `  ${r[2]}`)].join('\n') + '\n';
}

// ─── Class and entity relationship ────────────────────────────────────────────

function tables(map, edges, dir) {
  const data = emptyData();
  if (!map.size) return null;
  for (const c of map.values()) {
    const text = [c.name, ...c.rows].join('\n'), w = Math.max(150, ...text.split('\n').map((l, i) => Math.ceil(layoutText(l, { size: 13, bold: !i }).w) + 30));
    c.n = { id: uid(), shape: 'table', text, size: 13, c: c.c ?? 1, x: 0, y: 0, w: Math.min(380, w), h: 60 };
    data.nodes.push(c.n);
  }
  data.edges = edges.map(({ a, b, ...e }) => ({ id: uid('e'), a: { id: a.n.id }, b: { id: b.n.id }, route: 'ortho', ...e }));
  normalize(data);
  layered(data.nodes, data.edges, dir, { layer: 96 });
  // Special classes meet in one arrow below the general one
  const kids = data.edges.filter(e => e.start === 'triangle'), at = new Map(data.nodes.map(n => [n.id, n]));
  if (dir === 'down') for (const e of kids) if (at.get(e.a.id).y + at.get(e.a.id).h < at.get(e.b.id).y) { e.a.p = 's'; e.b.p = 'n'; }
  const general = new Set(kids.map(e => e.a.p && e.a.id));
  for (const e of data.edges) if (!kids.includes(e) && general.has(e.a.id)) e.a.p = 'e';
  data.edges = [...kids, ...data.edges.filter(e => !kids.includes(e))];
  return data;
}
const DIRS = { LR: 'right', RL: 'left', BT: 'up', TB: 'down', TD: 'down' };

export function classToData(lines) {
  const map = new Map(), edges = [];
  const generic = s => s.replace(/~([^~]+)~/g, '<$1>');
  const get = key => { key = key.replace(/`/g, '').trim(); const id = key.replace(/~.*$/, ''); if (!map.has(id)) map.set(id, { name: generic(key), rows: [] }); return map.get(id); };
  const row = (c, s) => { const st = s.match(/^<<(.+)>>$/); if (st) { c.name = `«${st[1]}» ${c.name}`; c.c = 2; } else if (s) c.rows.push(generic(s.replace(/[*$]$/, '')).replace(/^([+\-#~])\s*/, '$1 ')); };
  let cur = null, dir = 'down', m;
  for (const line of lines) {
    const s = line.trim();
    if (cur) { if (s === '}') cur = null; else { const last = s.endsWith('}'); row(cur, last ? s.slice(0, -1).trim() : s); if (last) cur = null; } continue; }
    if (s === '}' || /^(namespace|note|style|classDef|cssClass|click|link|callback|acc\w+)\b/.test(s)) continue;
    if ((m = s.match(/^direction\s+(\w\w)/))) { dir = DIRS[m[1]] || dir; continue; }
    if ((m = s.match(/^class\s+(`[^`]+`|[^\s[{:]+)\s*(?:\["([^"]*)"\])?\s*(?::::?\s*[\w-]+)?\s*(<<.+?>>)?\s*(\{)?\s*(.*?)(\})?$/))) { const c = get(m[1]); if (m[2]) c.name = clean(m[2]); if (m[3]) row(c, m[3]); if (m[4]) { if (m[5]) m[5].split(';').forEach(q => row(c, q.trim())); if (!m[6]) cur = c; } continue; }
    if ((m = s.match(/^(<<.+>>)\s+(\S+)$/))) { row(get(m[2]), m[1]); continue; }
    if ((m = s.match(/^(`[^`]+`|[^\s"<|*.-]+)\s*(?:"([^"]*)"\s*)?(<\||\*|o(?=[-.])|<|\(\))?(--|\.\.)(\|>|\*|o(?=[\s"])|>|\(\))?\s*(?:"([^"]*)"\s*)?(`[^`]+`|[^\s":]+)\s*(?::\s*(.*))?$/))) {
      const MARK = { '<|': 'triangle', '|>': 'triangle', '*': 'diamond', o: 'diamondOpen', '<': 'open', '>': 'open', '()': 'circle' };
      const e = { a: get(m[1]), b: get(m[7]), start: MARK[m[3]] || 'none', end: MARK[m[5]] || 'none' };
      const label = [m[2], clean(m[8] || ''), m[6]];
      if (e.end === 'triangle' && e.start === 'none') { [e.a, e.b] = [e.b, e.a]; [e.start, e.end] = [e.end, e.start]; label.reverse(); } // the general class goes on top
      const text = label.filter(Boolean).join('   ');
      edges.push({ ...e, ...(text ? { text } : {}), ...(m[4] === '..' ? { dash: 'dash' } : {}) });
      continue;
    }
    if ((m = s.match(/^(`[^`]+`|[^\s:]+)\s*:\s*(.+)$/))) row(get(m[1]), m[2].trim());
  }
  return tables(map, edges, dir);
}

export function erToData(lines) {
  const map = new Map(), edges = [];
  const get = (key, name) => { key = clean(key); if (!map.has(key)) map.set(key, { name: key, rows: [] }); if (name) map.get(key).name = clean(name); return map.get(key); };
  const NAME = '("[^"]+"|[\\p{L}\\p{N}_-]+?)', L = { '|o': 'zeroOne', '||': 'one', '}o': 'zeroMany', '}|': 'many' }, R = { 'o|': 'zeroOne', '||': 'one', 'o{': 'zeroMany', '|{': 'many' };
  const REL = new RegExp(`^${NAME}\\s*(\\|o|\\|\\||\\}o|\\}\\|)(--|\\.\\.)(o\\||\\|\\||o\\{|\\|\\{)\\s*${NAME}\\s*(?::\\s*(.*))?$`, 'u'), ENT = new RegExp(`^${NAME}\\s*(?:\\[(.+?)\\])?\\s*(\\{)?\\s*(\\})?$`, 'u');
  let cur = null, dir = 'down', m;
  for (const line of lines) {
    const s = line.trim();
    if (cur) { if (s === '}') { cur = null; continue; } m = s.match(/^(\S+)\s+(\S+)\s*((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?/); if (m) cur.rows.push(`${m[2]}: ${m[1]}${m[3] ? ` (${m[3].replace(/\s/g, '')})` : ''}`); continue; }
    if ((m = s.match(/^direction\s+(\w\w)/))) { dir = DIRS[m[1]] || dir; continue; }
    if (/^(style|classDef|class|acc\w+|title)\b/.test(s)) continue;
    if ((m = s.match(REL))) { const text = clean(m[6] || ''); edges.push({ a: get(m[1]), b: get(m[5]), start: L[m[2]], end: R[m[4]], ...(text ? { text } : {}), ...(m[3] === '..' ? { dash: 'dash' } : {}) }); continue; }
    if ((m = s.match(ENT))) { const c = get(m[1], m[2]); if (m[3] && !m[4]) cur = c; }
  }
  return tables(map, edges, dir);
}

// ─── State ────────────────────────────────────────────────────────────────────

/** The same diagram as Mermaid flowchart lines. \u0001 marks the start and end points. */
export function stateToFlow(lines) {
  const ids = new Map(), text = new Map(), kind = new Map(), body = [], scope = ['top'];
  let dir = 'TD', m, note = false;
  const id = key => { key = key.trim(); if (!ids.has(key)) ids.set(key, `s${ids.size}`); return ids.get(key); };
  const point = end => { const k = `${scope.join('/')} ${end ? 'end' : 'start'}`; kind.set(k, end ? 'end' : 'start'); return id(k); };
  const used = [];
  const use = key => { const q = id(key); if (!used.some(u => u[0] === q)) { used.push([q, key]); body.push(['node', key]); } return q; };
  for (const line of lines) {
    const s = line.trim().replace(/;$/, '');
    if (note) { if (/^end note$/.test(s)) note = false; continue; }
    if ((m = s.match(/^direction\s+(\w\w)/))) { if (scope.length === 1) dir = m[1]; continue; }
    if (/^note\b/.test(s)) { note = !s.includes(':'); continue; }
    if (s === '}') { if (scope.length > 1) { scope.pop(); body.push(['raw', 'end']); } continue; }
    if (s === '--' || /^(classDef|class|style|hide|scale|acc\w+)\b/.test(s)) continue;
    if ((m = s.match(/^state\s+(?:"([^"]+)"\s+as\s+)?([^\s{<]+)\s*(?:<<(\w+)>>)?\s*(\{)?$/))) {
      if (m[1]) text.set(m[2], m[1]);
      if (m[3]) kind.set(m[2], m[3]);
      if (m[4]) { body.push(['group', m[2]]); scope.push(m[2]); } else use(m[2]);
      continue;
    }
    if ((m = s.match(/^(\[\*\]|[^\s:]+?)\s*-->\s*(\[\*\]|[^\s:]+)\s*(?::\s*(.*))?$/))) {
      const strip = k => k.replace(/:::.*$/, '');
      const side = (k, end) => { if (k !== '[*]') return use(strip(k)); const q = point(end), key = [...ids].find(e => e[1] === q)[0]; return use(key); };
      const a = side(m[1], false), b = side(m[2], true);
      body.push(['raw', `${a} -->${m[3] ? `|"${m[3].replace(/"/g, '#quot;')}"|` : ''} ${b}`]);
      continue;
    }
    if ((m = s.match(/^([^\s:]+)\s*:\s*(.+)$/))) { text.set(m[1], text.has(m[1]) ? `${text.get(m[1])}<br>${m[2]}` : m[2]); use(m[1]); continue; }
    if (/^[^\s:]+$/.test(s)) use(s);
  }
  const groups = new Set(body.filter(b => b[0] === 'group').map(b => b[1]));
  const label = key => (text.get(key) || key).replace(/"/g, '#quot;');
  return [`flowchart ${dir}`, ...body.map(([w, v]) => {
    if (w === 'raw') return v;
    if (w === 'group') return `subgraph ${id(v)} ["${label(v)}"]`;
    if (groups.has(v)) return '';
    const k = kind.get(v);
    return k === 'start' || k === 'end' || k === 'fork' || k === 'join' ? `${id(v)}["\u0001${k}"]` : k === 'choice' ? `${id(v)}{" "}` : `${id(v)}("${label(v)}")`;
  })];
}
