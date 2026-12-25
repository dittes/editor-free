// compose.js
// Writes new music: melodies, bass lines, arpeggios and drum parts from a seed number.
// The same seed always gives the same part, so a part can follow a change of key or
// chords and stay recognisable.

import { step, voicing, rng, clamp } from './theory.js';

const pick = (r, list) => list[Math.floor(r() * list.length)];
/** Picks from [[item, weight], …]. */
function weighted(r, list) { let s = r() * list.reduce((a, x) => a + x[1], 0); for (const [x, w] of list) if ((s -= w) <= 0) return x; return list[0][0]; }

/** One bar of rhythm: note starts in beats, denser with more energy. "push" favours off-beats. */
function rhythm(r, bar, energy, push) {
  const out = [];
  for (let i = 0; i < bar * 4; i++) {
    const w = i % 8 === 0 ? .95 : i % 4 === 0 ? .55 : i % 2 === 0 ? .3 + push * .35 : .03 + push * .12;
    if (r() < w * (.45 + energy * .75)) out.push(i / 4);
  }
  if (!out.length) out.push(0);
  return out;
}

/**
 * A four-bar melody. The first bar sets an idea; the second repeats it on the next chord,
 * the third answers it and the last comes to rest.
 */
export function melody(song, { seed, energy = .5, push = .4, center = 74, v = 90 }) {
  const r = rng(seed * 7919 + 13), { key } = song, bar = song.beatsPerBar, out = [];
  const idea = { at: rhythm(r, bar, energy, push), moves: [] }, reply = { at: rhythm(r, bar, energy * .85, push), moves: [] };
  for (const m of [idea, reply]) { let dir = r() < .5 ? 1 : -1; m.moves = m.at.map(() => { if (r() < .35) dir = -dir; return dir * weighted(r, [[0, 2], [1, 6], [2, 3], [3, 1], [4, .5]]); }); }
  // Scale positions: number of scale steps above the root in octave 0
  const midiOf = s => key.root + step(key, s), near = p => { let s = 0; while (midiOf(s) < p) s++; return s; };
  const mid = near(center), lo = mid - 5, hi = mid + 6; let pos = mid + pick(r, [-2, 0, 2]);
  const rest = r() < .35;
  song.chords.forEach((deg, i) => {
    const last = i === song.chords.length - 1, m = i % 4 === 2 ? reply : idea, inChord = s => [0, 2, 4].includes((((s - deg) % 7) + 7) % 7);
    let at = m.at, moves = m.moves;
    if (last) { const cut = bar * (energy > .6 ? .5 : .25); at = m.at.filter(t => t < cut); at = at.length ? at : [0]; }
    at.forEach((t, k) => {
      let s = pos + (moves[k] || 0); if (s > hi) s = pos - Math.abs(moves[k]); if (s < lo) s = pos + Math.abs(moves[k]);
      const final = last && k === at.length - 1;
      if (t % 1 === 0 || final || at.length < 4) { let d = 0; while (!inChord(s + d)) d = d > 0 ? -d : -d + 1; s += d; }
      const end = final ? bar : at[k + 1] ?? bar, len = Math.min(end - t, final ? bar - t : 2) * (rest && !final ? .72 : .95);
      out.push({ b: i * bar + t, d: Math.max(.12, len), p: midiOf(s), v: clamp(Math.round(v + (t % 1 === 0 ? 6 : -4) + (r() - .5) * 10), 30, 122) });
      pos = s;
    });
  });
  return out;
}

const BASS_MOVES = { root: [[0, 1]], simple: [[0, 6], [7, 2], [12, 1]], walk: [[0, 3], [7, 2], [3, 2], [12, 1]] };
export function bass(song, { seed, energy = .5, push = .3, style = 'simple', v = 94, long = false }) {
  const r = rng(seed * 6271 + 5), { key } = song, bar = song.beatsPerBar, out = [], at = rhythm(r, bar, energy * .8 + .1, push);
  if (at[0] !== 0) at.unshift(0);
  const kinds = at.map((_, k) => (k ? weighted(r, BASS_MOVES[style] || BASS_MOVES.simple) : 0)), low = d => { let p = key.root + step(key, d) + 24; while (p > 40) p -= 12; while (p < 28) p += 12; return p; };
  const lead = r() < .6;
  song.chords.forEach((deg, i) => {
    const root = low(deg), next = low(song.chords[(i + 1) % song.chords.length]), third = step(key, deg + 2) - step(key, deg), fifth = step(key, deg + 4) - step(key, deg);
    at.forEach((t, k) => {
      const end = at[k + 1] ?? bar; let p = root + ({ 0: 0, 3: third, 7: fifth, 12: 12 })[kinds[k]]; if (p > 47) p -= 12;
      // The last note of the bar leads into the next chord
      if (lead && k === at.length - 1 && t >= bar - 1 && next !== root && i < song.chords.length - 1) { const s = [1, -1, 2, -2].find(d => { const q = ((next + d - key.root) % 12 + 12) % 12; return [0, 1, 2, 3, 4, 5, 6].some(n => ((step(key, n) % 12) + 12) % 12 === q); }); p = next + (s || 0); }
      out.push({ b: i * bar + t, d: Math.max(.12, (end - t) * (long ? .97 : .82)), p, v: clamp(Math.round(v + (t === 0 ? 8 : 0) + (r() - .5) * 8), 30, 122) });
    });
  });
  return out;
}

export function arpeggio(song, { seed, energy = .5, center = 72, v = 80 }) {
  const r = rng(seed * 4423 + 3), bar = song.beatsPerBar, unit = energy > .55 ? .25 : .5, out = [], shape = pick(r, ['up', 'down', 'updown', 'skip', 'mix']), n = Math.round(bar / unit), order = Array.from({ length: n }, () => Math.floor(r() * 5)), gaps = Array.from({ length: n }, (_, i) => i % 4 !== 0 && r() < .28 - energy * .2);
  song.chords.forEach((deg, i) => {
    const c = voicing(song.key, deg, { center }), up = [...c, ...c.map(p => p + 12)];
    for (let k = 0; k < n; k++) {
      if (gaps[k]) continue;
      const idx = shape === 'up' ? k % 6 : shape === 'down' ? 5 - k % 6 : shape === 'updown' ? [0, 1, 2, 3, 4, 3, 2, 1][k % 8] : shape === 'skip' ? [0, 2, 1, 3, 2, 4][k % 6] : order[k];
      out.push({ b: i * bar + k * unit, d: unit * .9, p: up[idx], v: clamp(Math.round(v + (k % 4 === 0 ? 10 : 0) + (r() - .5) * 8), 30, 120) });
    }
  });
  return out;
}

/** Block chords with a rhythm of their own. feel: long | half | stab | pulse. */
export function chordPart(song, { seed, energy = .5, feel = 'half', center = 62, seventh = false, v = 80 }) {
  const r = rng(seed * 3571 + 9), bar = song.beatsPerBar, out = [];
  const at = feel === 'long' ? [0] : feel === 'half' ? (r() < .5 ? [0, bar / 2] : [0, bar * .625]) : feel === 'pulse' ? Array.from({ length: Math.round(bar * (energy > .6 ? 2 : 1)) }, (_, i) => i * (energy > .6 ? .5 : 1)) : [0, ...rhythm(r, bar, energy * .7, 1).filter(t => t > .4)];
  song.chords.forEach((deg, i) => {
    const c = voicing(song.key, deg, { center, seventh });
    at.forEach((t, k) => { const end = at[k + 1] ?? bar, d = feel === 'stab' ? Math.min(.4, (end - t) * .8) : (end - t) * .96; c.forEach((p, j) => out.push({ b: i * bar + t + (feel === 'stab' ? 0 : j * .008), d, p, v: clamp(Math.round(v + (k ? -4 : 5) + (r() - .5) * 8), 30, 120) })); });
  });
  return out;
}

/** Four bars of drums from a one- or two-bar groove: small changes, and a fill at the end if wanted. */
export function drums(song, base, { seed, energy = .5, fill = false, crash = false }) {
  const r = rng(seed * 2659 + 17), bar = song.beatsPerBar, out = [], bars = 4, own = Math.max(bar, ...base.map(x => Math.floor(x.b / bar) * bar + bar)), add = (b, p, v) => out.push({ b, d: .25, p, v: clamp(Math.round(v + (r() - .5) * 8), 20, 125) });
  for (let i = 0; i < bars; i++) for (const x of base) {
    if (Math.floor(x.b / bar) !== i % Math.round(own / bar)) continue;
    const at = x.b % bar;
    if (fill && i === bars - 1 && at >= bar / 2 && x.p !== 36) continue;
    if (x.p === 36 && at && r() < .06) continue;
    if (energy < .35 && [46, 39].includes(x.p)) continue;
    out.push({ ...x, b: i * bar + at });
  }
  for (let i = 0; i < bars; i++) {
    if (energy > .45 && r() < .5) add(i * bar + bar - pick(r, [.25, .5, .75]), 36, 84);
    if (energy > .6 && r() < .4) add(i * bar + bar - .25, 38, 46);
  }
  if (fill) {
    const from = (bars - 1) * bar + bar / 2, kind = pick(r, ['roll', 'toms', 'build', 'stops']), n = Math.round(bar / 2 * 4);
    for (let k = 0; k < n; k++) {
      const t = from + k / 4;
      if (kind === 'roll') add(t, 38, 60 + k / n * 55); else if (kind === 'toms') add(t, k < n / 3 ? 50 : k < n * 2 / 3 ? 47 : 45, 96 - (k % 2) * 14);
      else if (kind === 'build' && (k % 2 === 0 || k > n / 2)) add(t, 38, 70 + k / n * 45); else if (kind === 'stops' && [0, 3, 6].includes(k)) { add(t, 38, 112); add(t, 36, 104); }
    }
  }
  if (crash) add(0, 49, 104);
  const seen = new Set(); return out.filter(x => { const k = `${x.p}:${x.b.toFixed(3)}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.b - b.b || a.p - b.p);
}
