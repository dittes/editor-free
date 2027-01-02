// svg.js
// SVG drawings as outlines in millimetres: [{ rings, color, rule, stroke?, closed? }], the lowest first. Runs in the page, because
// it needs the browser to resolve styles and transforms. Nothing in the file is executed: only shapes are copied.

/** One path as polylines. d in user units, tol = allowed error in the same units. */
export function flatten(d, tol = 0.1) {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [], rings = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, last = '', ring = null;
  const num = () => +tok[i++], line = (a, b) => { ring ||= begin(x, y); ring.push([a, b]); x = a; y = b; }, begin = (a, b) => { const r = [[a, b]]; r.closed = false; rings.push(r); return r; };
  // Flags of arcs may be written without spaces ("a1 1 0 01.5.5"): read them digit by digit.
  const flag = () => { const s = tok[i]; if (s.length > 1 && /^[01]/.test(s)) { tok[i] = s.slice(1); return +s[0]; } i++; return +s; };
  const cubic = (x1, y1, x2, y2, x3, y3) => { const n = Math.max(4, Math.min(80, Math.ceil(Math.sqrt(Math.max(Math.hypot(x - 2 * x1 + x2, y - 2 * y1 + y2), Math.hypot(x1 - 2 * x2 + x3, y1 - 2 * y2 + y3)) * 0.75 / tol)))), a = x, b = y; for (let k = 1; k <= n; k++) { const t = k / n, u = 1 - t; line(u ** 3 * a + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * b + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3); } };
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++]; else if (!cmd || /z/i.test(cmd)) break;
    const r = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = r ? x : 0, oy = r ? y : 0;
    if (C === 'M') { x = ox + num(); y = oy + num(); sx = x; sy = y; ring = begin(x, y); cmd = r ? 'l' : 'L'; } else if (C === 'L') line(ox + num(), oy + num()); else if (C === 'H') line(ox + num(), y); else if (C === 'V') line(x, oy + num());
    else if (C === 'C') { const p = [num(), num(), num(), num(), num(), num()].map((v, k) => v + (k % 2 ? oy : ox)); cubic(...p); px = p[2]; py = p[3]; } else if (C === 'S') { const c = /[CS]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y], p = [num(), num(), num(), num()].map((v, k) => v + (k % 2 ? oy : ox)); cubic(...c, ...p); px = p[0]; py = p[1]; } else if (C === 'Q' || C === 'T') {
      const q = C === 'Q' ? [ox + num(), oy + num()] : /[QT]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y], e = [ox + num(), oy + num()];
      cubic(x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y), e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]), e[0], e[1]); px = q[0]; py = q[1];
    } else if (C === 'A') {
      let rx = Math.abs(num()), ry = Math.abs(num()); const phi = num() * Math.PI / 180, large = flag(), sweep = flag(), ex = ox + num(), ey = oy + num();
      if (!rx || !ry || (ex === x && ey === y)) { if (ex !== x || ey !== y) line(ex, ey); } else {
        const c = Math.cos(phi), s = Math.sin(phi), dx = (x - ex) / 2, dy = (y - ey) / 2, u = c * dx + s * dy, v = -s * dx + c * dy, l = u * u / rx / rx + v * v / ry / ry;
        if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
        const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))), cu = k * rx * v / ry, cv = -k * ry * u / rx, cx = c * cu - s * cv + (x + ex) / 2, cy = s * cu + c * cv + (y + ey) / 2;
        const a0 = Math.atan2((v - cv) / ry, (u - cu) / rx); let da = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - a0;
        if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI;
        const n = Math.max(4, Math.min(180, Math.ceil(Math.abs(da) / (2 * Math.acos(Math.max(0.5, 1 - tol / Math.max(rx, ry)))))));
        for (let j = 1; j <= n; j++) { const a = a0 + da * j / n, p = rx * Math.cos(a), q = ry * Math.sin(a); if (j === n) line(ex, ey); else line(cx + c * p - s * q, cy + s * p + c * q); }
      }
    } else if (C === 'Z') { if (ring) ring.closed = true; x = sx; y = sy; ring = null; } else break;
    if (!Number.isFinite(x + y)) break;
    last = C;
  }
  return rings.filter(r => r.length > 1);
}

const N = (e, a, d = 0) => { const v = e[a]?.baseVal?.value; return Number.isFinite(v) ? v : d; };
function outline(e) {
  const tag = e.tagName.toLowerCase();
  if (tag === 'path') return e.getAttribute('d') || '';
  if (tag === 'polygon' || tag === 'polyline') { const p = [...e.points].map(q => `${q.x} ${q.y}`); return p.length > 1 ? `M${p.join('L')}${tag === 'polygon' ? 'Z' : ''}` : ''; }
  if (tag === 'line') return `M${N(e, 'x1')} ${N(e, 'y1')}L${N(e, 'x2')} ${N(e, 'y2')}`;
  if (tag === 'rect') {
    const x = N(e, 'x'), y = N(e, 'y'), w = N(e, 'width'), h = N(e, 'height'); let rx = N(e, 'rx'), ry = N(e, 'ry');
    if (!(w > 0 && h > 0)) return '';
    if (!rx) rx = ry; if (!ry) ry = rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    return rx ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  }
  const cx = N(e, 'cx'), cy = N(e, 'cy'), rx = tag === 'circle' ? N(e, 'r') : N(e, 'rx'), ry = tag === 'circle' ? rx : N(e, 'ry');
  return rx > 0 && ry > 0 ? `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z` : '';
}

const SHAPES = 'path,rect,circle,ellipse,polygon,polyline,line';
/** Reads the drawing. Returns { shapes, w, h } in units of the drawing (y up), or null when there is nothing to print. */
export function readSVG(text) {
  const src = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (src.tagName.toLowerCase() !== 'svg') return null;
  for (const n of [...src.querySelectorAll('script,foreignObject,image,iframe,audio,video,animate,animateTransform,animateMotion,set,a[href^="javascript"]')]) n.remove();
  for (const n of [src, ...src.querySelectorAll('*')]) for (const a of [...n.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && !a.value.startsWith('#'))) n.removeAttribute(a.name);
  for (const n of src.querySelectorAll('style')) n.textContent = n.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
  // Styles of the drawing stay inside a closed shadow tree, so they can't change the editor.
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1000px;height:1000px;visibility:hidden;contain:strict';
  const svg = document.importNode(src, true); host.attachShadow({ mode: 'closed' }).append(svg); document.body.append(host);
  try {
    for (const u of svg.querySelectorAll('use')) { const t = svg.querySelector(`[id="${CSS.escape((u.getAttribute('href') || u.getAttribute('xlink:href') || '').slice(1))}"]`); if (!t || t.contains(u)) continue; const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); for (const a of u.attributes) if (!/href|^(x|y|width|height)$/.test(a.name)) g.setAttribute(a.name, a.value); g.setAttribute('transform', `${u.getAttribute('transform') || ''} translate(${N(u, 'x')} ${N(u, 'y')})`); const c = t.cloneNode(true); c.removeAttribute('id'); if (c.tagName === 'symbol') { const s = document.createElementNS('http://www.w3.org/2000/svg', 'g'); s.append(...c.childNodes); g.append(s); } else g.append(c); u.replaceWith(g); }
    const shapes = [], list = [...svg.querySelectorAll(SHAPES)].filter(e => !e.closest('defs,clipPath,mask,pattern,marker,symbol'));
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    const rows = [];
    for (const e of list) {
      const st = getComputedStyle(e), m = e.getCTM?.();
      if (!m || st.display === 'none' || st.visibility === 'hidden' && e.getAttribute('visibility') === 'hidden' || +st.opacity === 0) continue;
      const d = outline(e), fill = st.fill !== 'none' && +st.fillOpacity > 0.02, stroke = st.stroke !== 'none' && +st.strokeOpacity > 0.02 && parseFloat(st.strokeWidth) > 0;
      if (!d || !(fill || stroke)) continue;
      rows.push({ d, m, st, fill, stroke, k: Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) });
    }
    for (const r of rows) {
      const rings = flatten(r.d, 0.15 / Math.max(r.k, 1e-6)).map(q => { const a = q.map(([x, y]) => [r.m.a * x + r.m.c * y + r.m.e, -(r.m.b * x + r.m.d * y + r.m.f)]); a.closed = q.closed; return a; });
      for (const q of rings) for (const [x, y] of q) { lo = [Math.min(lo[0], x), Math.min(lo[1], y)]; hi = [Math.max(hi[0], x), Math.max(hi[1], y)]; }
      if (r.fill) shapes.push({ rings, color: hex(r.st.fill), rule: r.st.fillRule });
      if (r.stroke) for (const q of rings) shapes.push({ rings: [[...q]], color: hex(r.st.stroke), stroke: parseFloat(r.st.strokeWidth) * r.k, closed: q.closed });
    }
    if (!shapes.length || !(hi[0] > lo[0] || hi[1] > lo[1])) return null;
    const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
    for (const s of shapes) s.rings = s.rings.map(r => r.map(([x, y]) => [x - c[0], y - c[1]]));
    return { shapes, w: hi[0] - lo[0], h: hi[1] - lo[1] };
  } finally { host.remove(); }
}
function hex(c) { const m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(c); return m ? `#${[1, 2, 3].map(i => (+m[i]).toString(16).padStart(2, '0')).join('')}` : '#475569'; }
/** The same drawing at another size. */
export const sized = (shapes, k) => shapes.map(s => ({ ...s, stroke: s.stroke ? s.stroke * k : undefined, rings: s.rings.map(r => r.map(([x, y]) => [x * k, y * k])) }));
