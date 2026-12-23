// geo.js
// Maps and place names: which map a column belongs to, and how to draw it.
// Shapes and cities come from Natural Earth (public domain), see tests/make_maps.py.

import { norm, LANGS, maxOf, minOf } from './data.js';

export const MAPS = { world: 'World', europe: 'Europe', de: 'Germany', at: 'Austria', ch: 'Switzerland', us: 'United States', fr: 'France', es: 'Spain', it: 'Italy', pl: 'Poland', cz: 'Czechia' };
const FILES = ['world', 'de', 'at', 'ch', 'us', 'fr', 'es', 'it', 'pl', 'cz'];
const EUROPE = new Set('AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK'.split(' '));

const maps = {};                // id -> { q, regions }
let cities = null, index = null, cityIndex = null, loading = null;
// "Kanton Zug", "State of Texas", "Jihočeský kraj" and "Woj. śląskie" name the same places without the extra word.
const plain = s => norm(s).replace(/^(the|kanton|canton|cantone|state of|bundesland|land|freistaat|freie und hansestadt|freie hansestadt|region|provincia|region de|comunidad de|wojewodztwo|woj|kraj)\s+/, '').replace(/\s+(kraj|voivodeship|region|state|canton|province)$/, '').trim();

// Short names people write in their tables
const SHORT = { de: { 'DE-NW': 'NRW', 'DE-BW': 'BaWü|BaWue', 'DE-MV': 'Meck-Pomm|MeckPomm', 'DE-SH': 'S-H', 'DE-ST': 'LSA', 'DE-RP': 'RLP' }, at: { 'AT-3': 'NÖ', 'AT-4': 'OÖ' } };

export function loadPlaces(base = new URL('../maps/', import.meta.url)) {
  return (loading ||= (async () => {
    const get = async n => (await fetch(new URL(`${n}.json`, base))).json();
    const all = await Promise.all([...FILES, 'cities'].map(get));
    cities = all.pop();
    FILES.forEach((id, i) => { maps[id] = all[i]; });
    index = new Map(); cityIndex = new Map();
    const add = (name, map, id) => { const k = plain(name); if (!k) return; if (!index.has(k)) index.set(k, []); const l = index.get(k); if (!l.some(x => x.map === map)) l.push({ map, id }); };
    const names = LANGS.map(l => new Intl.DisplayNames([l], { type: 'region' }));
    for (const id of FILES) for (const r of maps[id].regions) {
      if (id === 'world') r.n = names.map(d => { try { return d.of(r.id); } catch { return r.a[1]; } });
      for (const n of [...r.n, ...r.a, r.id, ...(SHORT[id]?.[r.id]?.split('|') || [])]) add(n, id, r.id);
    }
    cities.forEach((c, i) => { for (const n of c[0].split('|')) { const k = norm(n); if (!cityIndex.has(k)) cityIndex.set(k, []); cityIndex.get(k).push(i); } });
  })().catch(err => { loading = null; throw err; }));
}
export const placesReady = () => !!index;

/** The map most values of a text column belong to: { map, ids, hits, of } or null. */
export function matchPlaces(values) {
  if (!index) return null;
  const uniq = [...new Set(values.filter(v => v !== null))];
  if (uniq.length < 2 || uniq.length > 1000) return null;
  const codes = uniq.every(u => u.length <= 3), hits = {};
  for (const u of uniq) for (const { map, id } of index.get(plain(u)) || []) (hits[map] ||= new Map()).set(u, id);
  const best = Object.entries(hits).sort((a, b) => b[1].size - a[1].size || FILES.indexOf(a[0]) - FILES.indexOf(b[0]))[0];
  let nCity = 0; const at = new Map();
  if (!codes) {
    // Several towns share a name: take the country most of the column agrees on, else the largest.
    const votes = new Map(), found = uniq.map(u => [u, cityIndex.get(norm(u)) || cityIndex.get(norm(u.split(/[,(]/)[0]))]).filter(x => x[1]);
    for (const [, l] of found) for (const cc of new Set(l.map(i => cities[i][3]))) votes.set(cc, (votes.get(cc) || 0) + 1);
    for (const [u, l] of found) at.set(u, [...l].sort((a, b) => (votes.get(cities[b][3]) || 0) - (votes.get(cities[a][3]) || 0) || cities[b][4] - cities[a][4])[0]);
    nCity = at.size;
  }
  const need = Math.max(codes ? 4 : 2, uniq.length * (codes ? 0.9 : 0.7));
  if (best && best[1].size >= need && best[1].size >= nCity) {
    const ids = best[1];
    const eu = best[0] === 'world' && ids.size > 2 && [...ids.values()].every(i => EUROPE.has(i));
    return { map: eu ? 'europe' : best[0], ids, hits: ids.size, of: uniq.length };
  }
  if (nCity >= need) {
    const pts = new Map([...at].map(([u, i]) => [u, { lat: cities[i][1], lon: cities[i][2], cc: cities[i][3] }]));
    return { map: 'points', points: pts, hits: nCity, of: uniq.length, area: areaFor([...pts.values()]) };
  }
  return null;
}

/** Ids of the values on a given map (the map can be chosen by hand). */
export function lookup(values, map) {
  const src = map === 'europe' ? 'world' : map, ids = new Map();
  for (const u of new Set(values)) if (u !== null) { const hit = (index?.get(plain(String(u))) || []).find(x => x.map === src); if (hit) ids.set(u, hit.id); }
  return ids;
}
export const regionName = (map, id, lang) => maps[map === 'europe' ? 'world' : map]?.regions.find(r => r.id === id)?.n[LANGS.indexOf(lang)] || id;
export const cityPoint = name => { const l = cityIndex?.get(norm(name)); if (!l) return null; const c = cities[l[0]]; return { lat: c[1], lon: c[2], cc: c[3] }; };

/** The smallest map that holds all points. */
export function areaFor(pts) {
  const cc = new Set(pts.map(p => p.cc).filter(Boolean));
  if (cc.size === 1 && pts.every(p => p.cc)) { const c = [...cc][0].toLowerCase(); if (maps[c]) return c; }
  if (pts.every(p => !p.cc)) {
    const box = { de: [47.2, 55.1, 5.8, 15.1], at: [46.3, 49.1, 9.5, 17.2], ch: [45.8, 47.9, 5.9, 10.6], cz: [48.5, 51.1, 12, 18.9], pl: [49, 54.9, 14.1, 24.2], us: [24.5, 49.5, -125, -66.9], fr: [41.3, 51.2, -5.2, 9.6], es: [35.9, 43.9, -9.4, 4.4], it: [35.5, 47.1, 6.6, 18.6] };
    for (const c of ['ch', 'at', 'cz', 'de', 'pl', 'it', 'fr', 'es', 'us']) { const [a, b, w, e] = box[c]; if (pts.every(p => p.lat >= a && p.lat <= b && p.lon >= w && p.lon <= e)) return c; }
  }
  return pts.every(p => p.lat > 34 && p.lat < 72 && p.lon > -25 && p.lon < 45) ? 'europe' : 'world';
}

// ─── Projections ──────────────────────────────────────────────────────────────

const R = Math.PI / 180;
/** Equal Earth (Šavrič, Patterson, Jenny 2018). */
function equalEarth(lon, lat) {
  const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, M = Math.sqrt(3) / 2;
  const th = Math.asin(M * Math.sin(lat * R)), t2 = th * th, t6 = t2 * t2 * t2;
  return [lon * R * Math.cos(th) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), -th * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
/** Lambert's equal-area projection around a centre. */
function around(lon0, lat0) {
  const s0 = Math.sin(lat0 * R), c0 = Math.cos(lat0 * R);
  return (lon, lat) => {
    const l = (lon - lon0) * R, s = Math.sin(lat * R), c = Math.cos(lat * R), k = Math.sqrt(2 / Math.max(0.05, 1 + s0 * s + c0 * c * Math.cos(l)));
    return [k * c * Math.sin(l), -k * (c0 * s - s0 * c * Math.cos(l))];
  };
}
const CENTRE = { europe: [15, 52], de: [10.4, 51.2], at: [13.3, 47.6], ch: [8.2, 46.8], us: [-96, 38], fr: [2.5, 46.5], es: [-3.6, 40], it: [12.5, 42.5], pl: [19.2, 52], cz: [15.4, 49.8] };
// Far-away parts move into a corner: [centre, scale, shift] in the units of the projection.
const INSET = {
  'US-AK': [[-152, 64], 0.36, [-0.29, 0.235]], 'US-HI': [[-157.3, 20.6], 1, [-0.155, 0.245]],
  'ES-CN': [[-15.8, 28.4], 1, [-0.066, 0.062]],
};
const proj = {};
export function projector(map) {
  if (!proj[map]) {
    const base = map === 'world' ? equalEarth : around(...CENTRE[map]);
    const inset = Object.entries(INSET).filter(([k]) => k.slice(0, 2).toLowerCase() === map).map(([id, [c, k, d]]) => { const p = around(...c); return [id, (x, y) => { const [a, b] = p(x, y); return [a * k + d[0], b * k + d[1]]; }]; });
    proj[map] = { base, region: id => inset.find(i => i[0] === id)?.[1] || base,
      point: (lon, lat) => (map === 'us' && lat > 51 ? inset[0][1] : map === 'us' && lon < -150 ? inset[1][1] : map === 'es' && lat < 30 ? inset[0][1] : base)(lon, lat) };
  }
  return proj[map];
}

const cache = {};
/** Projected outlines: { box, regions: [{ id, rings, cx, cy, w, h }] }. */
export function shapes(map) {
  if (cache[map]) return cache[map];
  const src = maps[map === 'europe' ? 'world' : map], p = projector(map), box = [Infinity, Infinity, -Infinity, -Infinity], regions = [];
  for (const r of src.regions) {
    if (map === 'europe' && !EUROPE.has(r.id) && !['MA', 'DZ', 'TN', 'LY', 'EG', 'SY', 'LB', 'IL', 'JO', 'IQ', 'GE', 'AM', 'AZ', 'IR', 'KZ', 'PS', 'SA'].includes(r.id)) continue;
    const f = p.region(r.id), rings = [];
    let big = null;
    for (const flat of r.r) {
      let x = 0, y = 0; const pts = [];
      let far = 0;
      for (let i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; const lon = x / src.q, lat = y / src.q; if (map === 'europe' && (lon > 70 || lon < -40 || lat < 25)) far++; pts.push(f(lon, lat)); }
      if (far && far === pts.length) continue;
      const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), b = [minOf(xs), minOf(ys), maxOf(xs), maxOf(ys)], a = area(pts);
      rings.push(pts);
      if (!big || a > big.a) big = { a, b, pts };
      if (map !== 'europe') { box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]); }
    }
    if (big) {
      // The label sits in the middle of the widest free stretch near the centre.
      let [cx, cy] = centre(big.pts), room = 0; const mid = cy;
      for (const y of [mid, mid - (big.b[3] - big.b[1]) * 0.08, mid + (big.b[3] - big.b[1]) * 0.08]) { const [x, w] = chord(big.pts, cx, y); if (w > room * 1.15) { room = w; cy = y; big.x = x; } }
      cx = big.x ?? cx; regions.push({ id: r.id, rings, cx, cy, w: big.b[2] - big.b[0], h: big.b[3] - big.b[1], room }); }
  }
  if (map === 'europe') { box.splice(0, 4, -0.405, -0.36, 0.33, 0.315); for (const r of regions) r.rings = r.rings.map(q => clip(q, box)).filter(q => q.length > 2); }
  return (cache[map] = { box, regions: regions.filter(r => r.rings.length) });
}
/** Middle and length of the stretch of a horizontal line that lies inside a ring, nearest to x. */
function chord(p, x, y) {
  const xs = []; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y)) xs.push(p[i][0] + (y - p[i][1]) / (p[j][1] - p[i][1]) * (p[j][0] - p[i][0]));
  xs.sort((a, b) => a - b); let best = [x, 0];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > best[1]) best = [(xs[i] + xs[i + 1]) / 2, xs[i + 1] - xs[i]];
  return best;
}
/** Cuts a ring at the edges of a box (Sutherland and Hodgman). */
function clip(ring, [x0, y0, x1, y1]) {
  for (const [k, v, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const out = [], inside = p => (p[k] - v) * s >= 0;
    ring.forEach((p, i) => { const q = ring[(i + ring.length - 1) % ring.length]; if (inside(p) !== inside(q)) { const t = (v - q[k]) / (p[k] - q[k]); out.push([q[0] + (p[0] - q[0]) * t, q[1] + (p[1] - q[1]) * t]); } if (inside(p)) out.push(p); });
    ring = out; if (!ring.length) return ring;
  }
  return ring;
}
function area(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(s / 2); }
function centre(p) { let a = 0, x = 0, y = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const c = p[j][0] * p[i][1] - p[i][0] * p[j][1]; a += c; x += (p[j][0] + p[i][0]) * c; y += (p[j][1] + p[i][1]) * c; } return Math.abs(a) < 1e-12 ? p[0] : [x / (3 * a), y / (3 * a)]; }
