// loops.js
// The loop library. Loops are short patterns, not recordings: they are written relative to
// the song's chords, so every loop fits the song's key, chords and tempo, and all of them
// can be edited note by note.

import { voicing, step, rng, clamp } from './theory.js';
import * as compose from './compose.js';

export const STYLES = [
  { id: 'lofi', name: 'Lo-fi', bpm: 78, swing: 45, mode: 'minor', chords: [3, 4, 0, 0], kit: 'lofi' },
  { id: 'house', name: 'House', bpm: 124, mode: 'minor', chords: [0, 5, 2, 6], kit: 'club' },
  { id: 'trap', name: 'Trap', bpm: 142, mode: 'minor', chords: [0, 0, 5, 6], kit: 'boom' },
  { id: 'pop', name: 'Pop', bpm: 112, mode: 'major', chords: [0, 4, 5, 3], kit: 'studio' },
  { id: 'rock', name: 'Rock', bpm: 128, mode: 'major', chords: [0, 3, 4, 3], kit: 'rock' },
  { id: 'synthwave', name: 'Synthwave', bpm: 100, mode: 'minor', chords: [0, 5, 3, 6], kit: 'electro' },
  { id: 'funk', name: 'Funk', bpm: 106, swing: 20, mode: 'minor', chords: [0, 3, 5, 4], kit: 'studio' },
  { id: 'dnb', name: 'Drum and bass', bpm: 174, mode: 'minor', chords: [0, 5, 2, 6], kit: 'club' },
  { id: 'reggae', name: 'Reggae', bpm: 76, mode: 'major', chords: [0, 5, 3, 4], kit: 'studio' },
  { id: 'ambient', name: 'Ambient', bpm: 70, mode: 'major', chords: [0, 2, 3, 4], kit: 'brush' },
];
export const KINDS = [['drums', 'Drums'], ['bass', 'Bass'], ['chords', 'Chords'], ['melody', 'Melody']];

// Patterns count sixteenth notes. x = note, X = loud, g = quiet, - = hold, . = rest.
// Bass digits: 0 root, 1 octave, 2 fifth, 3 third, 4 seventh, 5 octave below.
// Melody digits: the notes of the chord from low to high (3 = its root an octave up), letters
// a–g: scale steps from the chord's root upwards (a = root, b = the next note of the scale …).
const D = (style, id, name, hits) => ({ id: `${style}-d${id}`, style, kind: 'drums', name, hits });
const B = (style, id, name, inst, pat, o = {}) => ({ id: `${style}-b${id}`, style, kind: 'bass', name, inst, pat, ...o });
const C = (style, id, name, inst, pat, o = {}) => ({ id: `${style}-c${id}`, style, kind: 'chords', name, inst, pat, ...o });
const M = (style, id, name, inst, pat, o = {}) => ({ id: `${style}-m${id}`, style, kind: 'melody', name, inst, pat, ...o });

export const LOOPS = [
  D('lofi', 1, 'Late night', { 36: 'x......x..x.....', 38: '....X..g....X...', 42: 'x.x.x.x.x.x.x.xg' }),
  D('lofi', 2, 'Head nod', { 36: 'x..x......x..x..', 37: '....X.......X..g', 42: 'x.xgx.x.x.xgx.x.', 70: '..g...g...g...g.' }),
  D('lofi', 3, 'Rainy window', { 36: 'x.........x.....x......x..x.....', 38: '....x.......x.......x..g....x..g', 42: 'x...x...x...x...x...x...x...x.g.' }),
  B('lofi', 1, 'Round and slow', 'upright', '0-----2---0-....'), B('lofi', 2, 'Lazy walk', 'bass', '0--.0-..2-..1-2-'),
  C('lofi', 1, 'Dusty keys', 'epiano', 'x-------..x-----', { seventh: true, v: 74 }), C('lofi', 2, 'Soft hits', 'softpiano', 'x--...x-..x--...', { seventh: true, v: 72 }),
  M('lofi', 1, 'Music box', 'musicbox', ['..3-2-..4---....', '..2-1-..3-------', '..3-4-..5---4-3-', '2---------......'], { v: 74 }),
  M('lofi', 2, 'Vibes at night', 'vibes', ['5---....4-3-....', '..4---3-..2-....', '3-------..4-5---', '4-----......2-3-'], { v: 70 }),

  D('house', 1, 'Four to the floor', { 36: 'X...X...X...X...', 39: '....x.......x...', 46: '..x...x...x...x.', 70: 'gxgxgxgxgxgxgxgx' }),
  D('house', 2, 'Deep groove', { 36: 'X...X...X...X...', 39: '....x.......x...', 42: '..x..xx...x..xx.', 37: '.......x..x....x' }),
  D('house', 3, 'Peak time', { 36: 'X...X...X...X...', 38: '....X.......X..g', 42: 'xgxgxgxgxgxgxgxg', 46: '..X...X...X...X.', 51: 'x...x...x...x...' }),
  D('house', 4, 'Hats only', { 42: '..x...x...x...x.', 70: 'gxgxgxgxgxgxgxgx' }),
  B('house', 1, 'Off-beat', 'synthbass', '..0-..0-..0-..01'), B('house', 2, 'Rolling', 'subbass', '0..0..1.0..0.02.'), B('house', 3, 'Garage', 'pickbass', '0.0..0.1...0.12.'),
  C('house', 1, 'Piano stabs', 'housepiano', 'x..x..x...x..x..', { center: 65, v: 92 }), C('house', 2, 'Organ off-beats', 'organ', '..x-..x-..x-..x-', { center: 62 }), C('house', 3, 'Long chords', 'supersaw', 'x---------------', { center: 64, v: 78 }),
  M('house', 1, 'Pluck line', 'pluck', ['0.2.3.2.4.3.2.3.'], { oct: 1 }), M('house', 2, 'Vocal-like hook', 'softlead', ['3-..3-4-5---....', '4-..4-3-2---....', '3-..3-4-6---5---', '4---3---2-------'], { v: 88 }),

  D('trap', 1, 'Half time', { 36: 'x.....x...x.....', 39: '........X.......', 42: 'x.x.x.x.x.x.x.x.' }),
  D('trap', 2, 'Rolling hats', { 36: 'x..x......x..x..', 38: '........X.......', 42: { div: 8, pat: 'x...x...x...xxxxx...x...x.x.x.x.x...x...xxxxxxxxx...x...x...x...' }, 46: '..............x.' }),
  D('trap', 3, 'Dark street', { 36: 'x.........x..x..x.....x...x.....', 39: '........X...............X.......', 38: '........x...............x......g', 42: 'x.xxx.x.x.x.xxx.x.xxx.x.x.x.xxxx', 37: '.....g.......g...............g..' }),
  B('trap', 1, 'Long boom', 'boom', '0-----0---0-----'), B('trap', 2, 'Bouncing boom', 'boom', '0--0------0--1--'),
  C('trap', 1, 'Dark pad', 'warmpad', 'x---------------', { center: 58, v: 80 }), C('trap', 2, 'Cold strings', 'strings', 'x-------x-------', { center: 60, v: 70 }),
  M('trap', 1, 'Bell pattern', 'bells', ['3..2..1.3..2..4.'], { oct: 1, v: 78 }), M('trap', 2, 'Sad piano', 'piano', ['3---2---1---2---', '3---2---1---4---', '5---4---3---2---', '4-----3-2-------'], { v: 78 }), M('trap', 3, 'Icy plucks', 'musicbox', ['0.1.2.3.2.1.2.4.'], { oct: 1, v: 74 }),

  D('pop', 1, 'Straight', { 36: 'x......xx.......', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' }),
  D('pop', 2, 'Chorus', { 36: 'x...x..xx.x.x...', 38: '....X.......X..g', 39: '....x.......x...', 46: '..x...x...x...x.', 42: 'x...x...x...x...' }),
  D('pop', 3, 'Claps', { 39: '....x.......x...', 70: 'x.xgx.xgx.xgx.xg' }), D('pop', 4, 'Drum fill', { 36: 'x...x...x...x...', 38: 'x.x.xxx.....xxxx', 50: '........xx......', 47: '..........xx....', 45: '..............xx' }),
  B('pop', 1, 'Steady eighths', 'bass', '0.0.0.0.0.0.0.0.'), B('pop', 2, 'Root and fifth', 'bass', '0-----0-2---0---'),
  C('pop', 1, 'Big piano', 'piano', 'x-------x-----x-', { v: 86 }), C('pop', 2, 'Strummed guitar', 'steel', 'x---x-x-..x-x-x-', { strum: .02, center: 60, v: 84 }), C('pop', 3, 'String carpet', 'strings', 'x---------------', { center: 67, v: 74 }),
  M('pop', 1, 'Happy bells', 'kalimba', ['0.2.3.2.4.2.3.2.'], { oct: 1 }), M('pop', 2, 'Singable', 'softlead', ['3---3-4-5-----4-', '3---2-3-4-------', '5---5-4-3-----2-', '3-------2-------'], { v: 90 }),

  D('rock', 1, 'Backbeat', { 36: 'x.......x.x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' }),
  D('rock', 2, 'Driving', { 36: 'x.x...x.x.x...x.', 38: '....X.......X...', 51: 'x.x.x.x.x.x.x.x.' }), D('rock', 3, 'Heavy toms', { 36: 'x..x..x.x..x..x.', 45: 'x..x..x.....x...', 47: '........x.x.....', 38: '....X.......X...' }),
  B('rock', 1, 'Eighth notes', 'pickbass', '0.0.0.0.0.0.0.2.'), B('rock', 2, 'Following the kick', 'pickbass', '0-------0-0---2-'),
  C('rock', 1, 'Power chords', 'crunch', 'x-------x---x---', { power: true, v: 92 }), C('rock', 2, 'Muted chugs', 'crunch', 'X.x.x.x.X.x.x.x.', { power: true, v: 84 }), C('rock', 3, 'Clean picking', 'eguitar', 'x---------------', { arp: '0.2.3.2.4.2.3.2.', v: 84 }),
  M('rock', 1, 'Lead riff', 'crunch', ['3-3.4-3.2---1-2-', '3-------5---4---', '3-3.4-3.2---1-2-', '3---4-5-4-------'], { v: 88 }), M('rock', 2, 'Organ line', 'organ', ['3-------4-------', '5-------4-------'], { v: 84 }),

  D('synthwave', 1, 'Night drive', { 36: 'x...x...x...x...', 38: '....X.......X...', 42: '..x...x...x...x.' }), D('synthwave', 2, 'Neon toms', { 36: 'x.......x.......', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', 50: '..............x.', 47: '...............x' }),
  B('synthwave', 1, 'Octave run', 'synthbass', '0.1.0.1.0.1.0.1.'), B('synthwave', 2, 'Sixteenths', 'synthbass', '0000000000000000', { v: 88 }),
  C('synthwave', 1, 'Wide pad', 'supersaw', 'x---------------', { center: 62, v: 70 }), C('synthwave', 2, 'Brass hits', 'brass', 'x--...x-....x---', { center: 64, v: 88 }),
  M('synthwave', 1, 'Arpeggio', 'pluck', ['0123454321234321'], { oct: 1, v: 82 }), M('synthwave', 2, 'Skyline', 'sawlead', ['5-------4---3---', '4-----------....', '3-------4---5---', '6-------5---4---'], { v: 84 }),

  D('funk', 1, 'Ghost notes', { 36: 'x.x...x...x..x..', 38: '....X..g.g..X..g', 42: 'xxxxxxxxxxxxxx.x', 46: '..............x.' }), D('funk', 2, 'Disco', { 36: 'X...X...X...X...', 38: '....X.......X...', 42: 'xx.xxx.xxx.xxx.x', 46: '..x...x...x...x.' }), D('funk', 3, 'Congas', { 63: 'x..gx.xgx..gx.xx', 56: 'x...x...x...x...', 70: 'gggggggggggggggg' }),
  B('funk', 1, 'Slap', 'pickbass', '0..0..1.0..4.21.'), B('funk', 2, 'In the pocket', 'bass', '0-.0....2-4-0-..'),
  C('funk', 1, 'Clavinet', 'clav', '..x.xx..x..x.x..', { center: 62, seventh: true }), C('funk', 2, 'Guitar chops', 'eguitar', 'x.xx..x.x.xx..x.', { center: 66, v: 80, short: true }), C('funk', 3, 'Horn stabs', 'brass', '............x.x-', { center: 67, v: 96, seventh: true }),
  M('funk', 1, 'Sax riff', 'sax', ['3.4.5-..4.3.2-..', '......3.4-5-4-3-'], { v: 88 }), M('funk', 2, 'Organ answers', 'organ', ['....3-4-....5-4-'], { v: 82 }),

  D('dnb', 1, 'Two-step', { 36: 'x.........x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' }), D('dnb', 2, 'Break', { 36: 'x.x.......xx....', 38: '....X..g.g..X..g', 42: 'x.x.x.x.x.x.x.x.', 51: 'x...x...x...x...' }), D('dnb', 3, 'Rollers', { 36: 'x.........x.....', 38: '....X..g.g.gX..g', 70: 'xxxxxxxxxxxxxxxx', 46: '..x.......x.....' }),
  B('dnb', 1, 'Growl', 'growl', '0-----0---0-..2-'), B('dnb', 2, 'Deep sub', 'subbass', '0---------0-2-1-'),
  C('dnb', 1, 'Floating', 'airpad', 'x---------------', { center: 66, seventh: true, v: 84 }), C('dnb', 2, 'Glass stabs', 'dxpiano', 'x.....x.....x...', { center: 67, v: 78 }),
  M('dnb', 1, 'Fast arp', 'pluck', ['0.2.4.2.0.2.5.2.'], { oct: 1, v: 78 }), M('dnb', 2, 'High and lonely', 'flute', ['5-------------4-', '3---------------', '4-------------5-', '6---------------'], { v: 80 }),

  D('reggae', 1, 'One drop', { 36: '........X.......', 37: '........x.....g.', 42: 'x.xgx.x.x.xgx.x.' }), D('reggae', 2, 'Steppers', { 36: 'X...X...X...X...', 37: '........X.......', 42: '..x...x...x...x.' }), D('reggae', 3, 'Reggaeton', { 36: 'X...X...X...X...', 38: '...x..x....x..x.', 70: 'x.x.x.x.x.x.x.x.' }),
  B('reggae', 1, 'Deep roots', 'bass', '0--.3-2-..0-..5-'), B('reggae', 2, 'Riddim', 'subbass', '..0-0-3-2---0-..'),
  C('reggae', 1, 'Skank guitar', 'eguitar', '....x.......x...', { center: 67, short: true, v: 92 }), C('reggae', 2, 'Bubble organ', 'organ', '..xx..xx..xx..xx', { center: 62, short: true, v: 74 }),
  M('reggae', 1, 'Melodica', 'clarinet', ['3-..4-3-2---....', '..2-3-4-3---....'], { v: 86 }), M('reggae', 2, 'Marimba roll', 'marimba', ['3.2.3.4.3.2.1.2.'], { oct: 1, v: 82 }),

  D('ambient', 1, 'Brushes', { 38: 'g..g..g.g..g..g.', 51: 'x...x...x...x...', 36: 'g.........g.....' }), D('ambient', 2, 'Heartbeat', { 36: 'x..g............', 70: '....g...g...g...' }),
  B('ambient', 1, 'Slow floor', 'subbass', '0---------------', { v: 82 }),
  C('ambient', 1, 'Morning fog', 'airpad', 'x---------------', { seventh: true, center: 64 }), C('ambient', 2, 'Choir', 'choir', 'x---------------', { center: 62, v: 78 }), C('ambient', 3, 'Harp waves', 'harp', 'x---------------', { arp: '0.1.2.3.4.5.4.3.', v: 78 }),
  M('ambient', 1, 'Drops', 'kalimba', ['3.......5.....4.', '....2.......3...', '6.....5.....4...', '....3...........'], { oct: 1, v: 76 }), M('ambient', 2, 'Slow piano', 'softpiano', ['5-------3-------', '4---------------', '3-------5-------', '4-----3-2-------'], { v: 78 }),
];
const byId = new Map(LOOPS.map(l => [l.id, l]));
export const loopById = id => byId.get(id);

const VEL = { x: 94, X: 116, g: 42 };
/** Reads "x--." into [position, length, letter] in steps. */
function read(pat) { const out = []; for (let i = 0; i < pat.length; i++) if (pat[i] !== '.' && pat[i] !== '-') { let n = 1; while (pat[i + n] === '-') n++; out.push([i, n, pat[i]]); } return out; }

/** The notes of a loop in the song's key and chords: { notes: [{ b, d, p, v }], size in beats }. */
export function loopNotes(loop, song) {
  if (typeof loop === 'string') { if (loop.startsWith('gen:')) return generated(loop, song); loop = byId.get(loop); }
  if (!loop) return null;
  const bar = song.beatsPerBar, cells = Math.round(bar * 4), r = rng(loop.id.length * 97 + loop.name.length * 13 + loop.name.charCodeAt(0)), notes = [];
  const human = v => clamp(Math.round(v + (r() - .5) * 9), 1, 127), fit = pat => pat.repeat(Math.ceil(cells / pat.length)).slice(0, cells);
  if (loop.kind === 'drums') {
    let bars = 1; for (const h of Object.values(loop.hits)) { const p = h.pat || h; bars = Math.max(bars, p.length / (h.div || 4) / 4); }
    for (const [key, h] of Object.entries(loop.hits)) {
      const pat = h.pat || h, div = h.div || 4, per = div * 4, own = pat.length / per, hat = [42, 46, 51, 70].includes(+key);
      for (let b = 0; b < bars; b++) for (let i = 0; i < bar * div; i++) { const ch = pat[(b % own) * per + i % per]; if (ch === '.') continue; notes.push({ b: b * bar + i / div, d: .25, p: +key, v: human(VEL[ch] - (hat && ch === 'x' ? (i % div ? 26 : 12) : 0)) }); }
    }
    return { notes: notes.sort((a, b) => a.b - b.b || a.p - b.p), size: bars * bar };
  }
  const { key } = song, base = loop.v || 90;
  song.chords.forEach((deg, i) => {
    const pat = fit(Array.isArray(loop.pat) ? loop.pat[i % loop.pat.length] : loop.pat), at = i * bar, add = (s, n, p, v = base) => notes.push({ b: at + s / 4, d: Math.max(.1, n / 4 - (loop.short ? .12 : .03)), p: clamp(p, 0, 127), v: human(v) });
    if (loop.kind === 'bass') {
      let root = key.root + step(key, deg) + 24; while (root > 40) root -= 12; while (root < 28) root += 12;
      const third = step(key, deg + 2) - step(key, deg), fifth = step(key, deg + 4) - step(key, deg), sev = step(key, deg + 6) - step(key, deg);
      for (const [s, n, ch] of read(pat)) add(s, n, root + [0, 12, fifth, third, sev, root > 38 ? -12 : 0][+ch], base + (s % 4 === 0 ? 8 : 0));
    } else if (loop.kind === 'chords') {
      if (loop.power) { let root = key.root + step(key, deg) + 36; while (root > 51) root -= 12; while (root < 40) root += 12; for (const [s, n, ch] of read(pat)) for (const p of [root, root + 7, root + 12]) add(s, n, p, base + (ch === 'X' ? 14 : 0)); return; }
      const v = voicing(key, deg, { center: loop.center || 62, seventh: loop.seventh });
      if (loop.arp) { const up = [...v, ...v.map(p => p + 12)]; for (const [s, , ch] of read(fit(loop.arp))) add(s, 4, up[+ch % up.length], base + (s % 4 === 0 ? 8 : 0)); return; }
      for (const [s, n, ch] of read(pat)) v.forEach((p, k) => { add(s, n, p, base + (ch === 'X' ? 14 : 0) - (s % 4 ? 6 : 0)); if (loop.strum) { const x = notes.at(-1); x.b += k * loop.strum; x.d -= k * loop.strum; } });
    } else {
      const v = voicing(key, deg, { center: 62 + (loop.oct || 0) * 12 }), up = [...v, ...v.map(p => p + 12), ...v.map(p => p + 24)]; let root = key.root + step(key, deg) + 60; while (root > 71) root -= 12;
      for (const [s, n, ch] of read(pat)) add(s, n, /\d/.test(ch) ? up[+ch] : root + step(key, deg + 'abcdefg'.indexOf(ch)) - step(key, deg) + (loop.oct || 0) * 12, base + (s % 4 === 0 ? 7 : -3));
    }
  });
  return { notes: notes.sort((a, b) => a.b - b.b || a.p - b.p), size: bar * song.chords.length };
}

// ─── Composed parts ───────────────────────────────────────────────────────────

/** A part written by compose.js has an id too: gen:<kind>:<settings as JSON>. */
export const genId = (kind, o) => `gen:${kind}:${JSON.stringify(o)}`;
export function readGen(id) { const m = /^gen:(\w+):(.*)$/s.exec(id || ''); return m && { kind: m[1], o: JSON.parse(m[2]) }; }
function generated(id, song) {
  const { kind, o } = readGen(id), bar = song.beatsPerBar;
  if (kind === 'drums') return { notes: compose.drums(song, loopNotes(o.base, song).notes, o), size: 4 * bar };
  const make = { melody: compose.melody, bass: compose.bass, arp: compose.arpeggio, chords: compose.chordPart }[kind];
  return { notes: make(song, o).sort((a, b) => a.b - b.b || a.p - b.p), size: bar * song.chords.length };
}
/** A new idea of the same kind: another seed for composed parts, a composed part in place of a library loop. */
export function newIdea(lib, kind, seed = 1 + Math.floor(Math.random() * 1e6)) {
  const g = readGen(lib); if (g?.kind === 'chords') {
    // Chords follow the song, so a new idea means another rhythm and another position on the keys
    const feels = g.o.feel === 'long' ? ['long', 'half', 'long'] : ['half', 'pulse', 'stab', 'long'].filter(f => f !== g.o.feel), centers = [57, 60, 64, 67].filter(c => Math.abs(c - g.o.center) > 2); return genId('chords', { ...g.o, seed, feel: feels[seed % feels.length], center: centers[(seed >> 3) % centers.length] });
  } if (g) return genId(g.kind, { ...g.o, seed });
  const l = loopById(lib), k = l ? { drums: 'drums', bass: 'bass', chords: 'chords', melody: 'melody' }[l.kind] : kind;
  if (k === 'drums') { const group = LOOPS.filter(x => x.kind === 'drums' && (!l || x.style === l.style)); return genId('drums', { seed, base: group[seed % group.length].id, energy: .6 }); }
  return genId(k || 'melody', { seed, energy: .3 + (seed % 5) * .12, ...(k === 'chords' ? { feel: ['long', 'half', 'pulse', 'stab'][seed % 4], center: l?.center || 62, seventh: !!l?.seventh } : {}) });
}

// ─── Ready-made songs ─────────────────────────────────────────────────────────

// Tracks: [name, loop kind it plays, instrument or kit, volume, pan, effects]. Sections: name,
// bars, and for each track which loop (a number) or 0 for silence.
const revHall = (mix = .25) => ({ reverb: { room: 'hall', mix } }), pump = (amount = .6) => ({ duck: { src: 0, amount } });
export const TEMPLATES = [
  { id: 'lofi', name: 'Lo-fi to relax to', desc: 'Dusty drums, soft keys and a music box', root: 9,
    tracks: [['Drums', 'd', 'lofi', -2, 0, { lofi: { amount: .4 }, comp: { amount: .4 } }], ['Bass', 'b', 'upright', -3.5, 0, {}], ['Keys', 'c', 'epiano', -12, -.1, { lofi: { amount: .5 }, reverb: { room: 'room', mix: .25 } }], ['Music box', 'm', 'musicbox', -3.5, .3, { delay: { time: .75, feedback: .4, mix: .25 }, reverb: { room: 'hall', mix: .35 } }]],
    sections: [['Intro', 4, 0, 0, 1, 0], ['Verse', 8, 1, 1, 1, 0], ['Chorus', 8, 2, 2, 2, 1], ['Verse', 8, 3, 1, 1, 2], ['Chorus', 8, 2, 2, 2, 1], ['Outro', 4, 0, 0, 1, 1]] },
  { id: 'house', name: 'House party', desc: 'Four-to-the-floor drums and piano stabs', root: 5,
    tracks: [['Drums', 'd', 'club', -4.5, 0, { comp: { amount: .3 } }], ['Bass', 'b', 'synthbass', -.5, 0, pump(.7)], ['Piano', 'c', 'housepiano', -8.5, 0, { eq: { cut: 160, high: 2 }, reverb: { room: 'plate', mix: .2 }, ...pump(.5) }], ['Pluck', 'm', 'pluck', -8, .25, { delay: { time: .75, feedback: .45, mix: .3 }, ...revHall(.2), ...pump(.6) }]],
    sections: [['Intro', 4, 4, 0, 0, 1], ['Build-up', 8, 1, 1, 0, 1], ['Drop', 8, 3, 1, 1, 1], ['Break', 8, 4, 0, 3, 2], ['Drop', 8, 3, 2, 1, 2], ['Outro', 4, 2, 1, 0, 0]] },
  { id: 'trap', name: 'Trap beat', desc: 'Deep boom bass, rolling hi-hats and bells', root: 0,
    tracks: [['Drums', 'd', 'boom', -3.5, 0, {}], ['Boom bass', 'b', 'boom', -8.5, 0, { drive: { amount: .2 } }], ['Pad', 'c', 'warmpad', -12, 0, revHall(.35)], ['Bells', 'm', 'bells', -5.5, .15, { delay: { time: .75, feedback: .35, mix: .2 }, ...revHall(.3) }]],
    sections: [['Intro', 4, 0, 0, 1, 1], ['Verse', 8, 2, 1, 1, 1], ['Hook', 8, 3, 2, 2, 2], ['Verse', 8, 1, 1, 1, 3], ['Hook', 8, 3, 2, 2, 2], ['Outro', 4, 0, 0, 1, 1]] },
  { id: 'pop', name: 'Pop song', desc: 'Piano, guitar, bass and a melody to sing to', root: 0,
    tracks: [['Drums', 'd', 'studio', -2.5, 0, { comp: { amount: .4 }, reverb: { room: 'room', mix: .15 } }], ['Bass', 'b', 'bass', -2.5, 0, { comp: { amount: .4 } }], ['Piano', 'c', 'piano', -8.5, -.15, revHall(.18), 1], ['Guitar', 'c', 'steel', -12.5, .35, { reverb: { room: 'plate', mix: .2 } }, 2], ['Melody', 'm', 'softlead', -3, 0, { delay: { time: .5, feedback: .3, mix: .18 }, ...revHall(.25) }]],
    sections: [['Intro', 4, 0, 0, 1, 0, 1], ['Verse', 8, 1, 2, 1, 0, 0], ['Chorus', 8, 2, 1, 1, 2, 2], ['Verse', 8, 1, 2, 1, 2, 0], ['Chorus', 8, 2, 1, 1, 2, 2], ['Outro', 4, 3, 0, 1, 0, 1]] },
  { id: 'rock', name: 'Rock band', desc: 'Distorted guitars, driving bass and big drums', root: 4,
    tracks: [['Drums', 'd', 'rock', -2, 0, { comp: { amount: .5 } }], ['Bass', 'b', 'pickbass', -6.5, 0, { comp: { amount: .5 }, drive: { amount: .15 } }], ['Rhythm guitar', 'c', 'crunch', -9, -.45, { eq: { cut: 90, mid: 1 }, reverb: { room: 'room', mix: .12 } }], ['Lead guitar', 'm', 'crunch', -5.5, .4, { delay: { time: 1, feedback: .25, mix: .15 }, ...revHall(.2) }]],
    sections: [['Intro', 4, 0, 0, 2, 0], ['Verse', 8, 1, 1, 2, 0], ['Chorus', 8, 2, 1, 1, 1], ['Verse', 8, 1, 2, 2, 0], ['Solo', 8, 3, 1, 1, 1], ['Chorus', 8, 2, 1, 1, 1]] },
  { id: 'synthwave', name: 'Synthwave night', desc: 'Pumping bass, wide pads and a neon lead', root: 9,
    tracks: [['Drums', 'd', 'electro', -3, 0, { reverb: { room: 'plate', mix: .12 } }], ['Bass', 'b', 'synthbass', -2.5, 0, pump(.45)], ['Pad', 'c', 'supersaw', -9.5, 0, { chorus: { amount: .5 }, ...revHall(.35), ...pump(.5) }], ['Arpeggio', 'm', 'pluck', -9, -.3, { delay: { time: .75, feedback: .4, mix: .3 } }, 1], ['Lead', 'm', 'sawlead', -5, .1, { delay: { time: .75, feedback: .35, mix: .25 }, ...revHall(.3) }, 2]],
    sections: [['Intro', 4, 0, 0, 1, 1, 0], ['Verse', 8, 1, 1, 1, 1, 0], ['Chorus', 8, 2, 2, 1, 1, 2], ['Break', 4, 0, 0, 1, 0, 2], ['Chorus', 8, 2, 2, 1, 1, 2], ['Outro', 4, 1, 1, 1, 1, 0]] },
  { id: 'funk', name: 'Funk jam', desc: 'Slap bass, clavinet, horns and congas', root: 4,
    tracks: [['Drums', 'd', 'studio', -1.5, 0, { comp: { amount: .5 } }], ['Percussion', 'd', 'studio', -4.5, .35, {}, 3], ['Bass', 'b', 'pickbass', -2, 0, { comp: { amount: .5 } }], ['Clavinet', 'c', 'clav', -12, -.35, { chorus: { amount: .3 } }], ['Horns', 'c', 'brass', -10, .2, { reverb: { room: 'plate', mix: .2 } }, 3], ['Sax', 'm', 'sax', -4.5, 0, { delay: { time: .5, feedback: .2, mix: .12 }, ...revHall(.2) }]],
    sections: [['Intro', 4, 1, 0, 1, 0, 0, 0], ['Groove', 8, 1, 3, 1, 1, 0, 0], ['Horns', 8, 1, 3, 2, 1, 3, 0], ['Sax solo', 8, 2, 3, 1, 1, 0, 1], ['Horns', 8, 1, 3, 1, 1, 3, 1]] },
  { id: 'dnb', name: 'Drum and bass', desc: 'Fast breaks, growling bass and floating pads', root: 5,
    tracks: [['Drums', 'd', 'club', -2, 0, { comp: { amount: .5 } }], ['Bass', 'b', 'growl', -3.5, 0, pump(.4)], ['Pad', 'c', 'airpad', -17.5, 0, { reverb: { room: 'space', mix: .4 }, ...pump(.4) }], ['Pluck', 'm', 'pluck', -7.5, .3, { delay: { time: .75, feedback: .45, mix: .3 }, ...revHall(.25) }]],
    sections: [['Intro', 8, 0, 0, 1, 1], ['Drop', 16, 2, 1, 1, 0], ['Break', 8, 0, 2, 1, 2], ['Drop', 16, 3, 1, 1, 1], ['Outro', 8, 1, 0, 1, 0]] },
  { id: 'reggae', name: 'Reggae sun', desc: 'One-drop drums, deep bass and off-beat guitar', root: 7,
    tracks: [['Drums', 'd', 'studio', 2, 0, { reverb: { room: 'plate', mix: .12 } }], ['Bass', 'b', 'bass', -2, 0, {}], ['Guitar', 'c', 'eguitar', -6, .3, { delay: { time: .75, feedback: .3, mix: .15 }, reverb: { room: 'plate', mix: .18 } }, 1], ['Organ', 'c', 'organ', -3, -.35, {}, 2], ['Melodica', 'm', 'clarinet', -3.5, 0, { delay: { time: .75, feedback: .45, mix: .28 } }]],
    sections: [['Intro', 4, 1, 0, 1, 0, 0], ['Verse', 8, 1, 1, 1, 2, 0], ['Chorus', 8, 2, 2, 1, 2, 1], ['Verse', 8, 1, 1, 1, 2, 0], ['Dub', 8, 1, 2, 0, 2, 1]] },
  { id: 'ambient', name: 'Ambient dawn', desc: 'Slow pads, harp and drops of melody', root: 2,
    tracks: [['Brushes', 'd', 'brush', -.5, 0, revHall(.3)], ['Sub bass', 'b', 'subbass', -1, 0, {}], ['Pad', 'c', 'airpad', -18, 0, { reverb: { room: 'space', mix: .5 } }, 1], ['Harp', 'c', 'harp', -6, -.3, { delay: { time: 1.5, feedback: .4, mix: .2 }, ...revHall(.35) }, 3], ['Drops', 'm', 'kalimba', -2, .3, { delay: { time: .75, feedback: .55, mix: .35 }, reverb: { room: 'space', mix: .4 } }]],
    sections: [['Dawn', 8, 0, 0, 1, 0, 1], ['Light', 8, 0, 1, 1, 3, 1], ['Day', 8, 1, 1, 1, 3, 2], ['Dusk', 8, 0, 1, 1, 0, 2]] },
];

/** Fills an empty song with a ready-made one. tt translates track and section names. */
export function buildTemplate(song, id, tt = s => s) {
  const tp = TEMPLATES.find(x => x.id === id), st = STYLES.find(s => s.id === id), bar = song.beatsPerBar;
  Object.assign(song, { bpm: st.bpm, swing: st.swing || 0, key: { root: tp.root, mode: st.mode }, chords: [...st.chords] });
  const tracks = tp.tracks.map(([name, k, sound, vol, pan, fx]) => song.addTrack({ kind: k === 'd' ? 'drums' : 'inst', name: tt(name), [k === 'd' ? 'kit' : 'inst']: sound, vol, pan, fx }));
  for (const t of tracks) if (t.fx.duck.on) t.fx.duck.src = tracks[t.fx.duck.src].id;
  let at = 0;
  for (const [name, bars, ...plays] of tp.sections) {
    const len = bars * bar; song.sections.push({ id: `s${at}`, name: tt(name), start: at, len });
    plays.forEach((n, i) => { if (!n) return; const c = song.addLoop(tracks[i].id, at, loopById(`${id}-${tp.tracks[i][1]}${n}`)); c.len = len; c.name = tt(c.name); });
    at += len;
  }
  song.loop = { on: false, s: 0, e: 4 * bar }; song.trackId = tracks[0].id; song.sel = [];
  return song;
}
