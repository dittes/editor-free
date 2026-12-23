// templates.js
// Fourteen starter projects and twelve drum patterns, written as short note patterns so they
// stay small and can be edited freely. Each project returns song data for MidiDoc.fromSong().

import { DRUM_CH } from './ops.js';

const PPQ = 480, Q = PPQ, E = PPQ / 2, S = PPQ / 4;
const N = (pitch, startTick, durationTick, velocity = 90) => ({ pitch, startTick, durationTick, velocity });
const track = (name, program, channel, notes, extra = {}) => ({ name, program, channel, notes, cc: [], volume: 100, pan: 64, ...extra });
const song = (bpm, num, den, tracks) => ({ ppq: PPQ, format: 1, tempoMap: [{ tick: 0, bpm }], timeSignatures: [{ tick: 0, num, den }], tracks });

// Chord tones from a root note
const triad = (root, minor = false) => [root, root + (minor ? 3 : 4), root + 7];
const seventh = (root, kind) => ({ maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10] }[kind]).map(i => root + i);

function drumBar(bar, pattern, len = 16, vel = {}) {
  // pattern: { 36: 'x...x...', 38: '....x...', 42: 'x.x.x.x.' } in sixteenths (or eighths if len 8)
  const step = (PPQ * 4) / len;
  const out = [];
  for (const [key, p] of Object.entries(pattern)) {
    [...p].forEach((c, i) => {
      if (c === '.' || c === ' ') return;
      const v = c === 'X' ? 118 : c === 'g' ? 45 : vel[key] || 92;
      out.push(N(+key, bar * PPQ * 4 + i * step, Math.round(step * 0.9), v));
    });
  }
  return out;
}

/** Rhythm for a chord or bass line: 'x..x' in sixteenths of a bar; '-' holds the note, a digit picks one of the pitches. */
function line(bar, pattern, pitches, { vel = 86, beats = 4, gap = 14, step = S } = {}) {
  const out = [], cells = [...pattern];
  cells.forEach((c, i) => {
    if (c === '.' || c === '-') return;
    let n = 1; while (cells[i + n] === '-') n++;
    const at = Math.round(bar * beats * Q + i * step), len = Math.round(n * step - gap);
    for (const p of /\d/.test(c) ? [pitches[+c]] : pitches) out.push(N(p, at, len, Math.min(120, vel + (i % 8 === 0 ? 8 : 0))));
  });
  return out;
}
/** Melody from [pitch, start in beats, length in beats]. */
const tune = (list, vel = 90) => list.map(([p, s, d]) => N(p, Math.round(s * Q), Math.round(d * Q - 16), vel));

// ─── Drum patterns ────────────────────────────────────────────────────────────

/** One or two bars each: div steps make a beat, x = hit, X = accent, g = soft ghost note. Keys are General MIDI drums. */
export const DRUM_PATTERNS = [
  { id: 'rock', name: 'Rock', bpm: 120, div: 4, hits: { 36: 'x.......x.x.....', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.' } },
  { id: 'pop', name: 'Pop', bpm: 112, div: 4, hits: { 36: 'x......xx.x.....', 38: '....X.......X..g', 42: 'x.x.x.x.x.x.x.x.', 39: '....x.......x...' } },
  { id: 'house', name: 'House', bpm: 124, div: 4, hits: { 36: 'X...X...X...X...', 39: '....x.......x...', 46: '..x...x...x...x.', 70: 'gxgxgxgxgxgxgxgx' } },
  { id: 'techno', name: 'Techno', bpm: 132, div: 4, hits: { 36: 'X...X...X...X...', 42: '..x...x...x...x.', 39: '............x...', 45: '...g..g....g..g.' } },
  { id: 'hiphop', name: 'Hip-hop', bpm: 90, div: 4, hits: { 36: 'x..x...x..x.....', 38: '....X..g.g..X...', 42: 'x.x.x.x.x.x.x.xx' } },
  { id: 'trap', name: 'Trap', bpm: 140, div: 8, hits: { 36: 'x.............x.....x...........', 38: '................X...............', 42: 'x...x...x...xxxxx...x...x.x.x.x.' } },
  { id: 'dnb', name: 'Drum and bass', bpm: 172, div: 4, hits: { 36: 'x.........x.....', 38: '....X..g.g..X...', 42: 'x.x.x.x.x.x.x.x.' } },
  { id: 'funk', name: 'Funk', bpm: 104, div: 4, hits: { 36: 'x.x...x...x..x..', 38: '....X..g.g.gX..g', 42: 'xxxxxxxxxxxxxx.x', 46: '..............x.' } },
  { id: 'reggae', name: 'Reggae', bpm: 76, div: 4, hits: { 36: '........X.......', 37: '........x.....g.', 42: 'x.xxx.x.x.xxx.x.' } },
  { id: 'bossa', name: 'Bossa nova', bpm: 130, div: 2, hits: { 36: 'x..xx..xx..xx..x', 37: 'x..x..x...x..x..', 42: 'xxxxxxxxxxxxxxxx' } },
  { id: 'swing', name: 'Swing', bpm: 140, div: 3, hits: { 51: 'x..x.xx..x.x', 44: '...x.....x..', 36: 'g..g..g..g..', 38: '.....g......' } },
  { id: 'waltz', name: 'Waltz', bpm: 160, beats: 3, div: 2, hits: { 36: 'x.....', 38: '..g.g.', 42: 'x.x.x.' } },
];
/** The notes of a drum pattern, repeated to fill the given number of beats. */
export function drumNotes(pattern, { start = 0, beats = 4, ppq = PPQ, vel = 92 } = {}) {
  const step = ppq / pattern.div, out = [];
  for (const [key, hits] of Object.entries(pattern.hits)) {
    for (let i = 0; i < beats * pattern.div; i++) {
      const c = hits[i % hits.length];
      if (c === '.') continue;
      const soft = [42, 44, 46, 70].includes(+key) ? 22 : 0;
      out.push({ pitch: +key, startTick: Math.round(start + i * step), durationTick: Math.max(1, Math.round(step * 0.9)), velocity: c === 'X' ? 116 : c === 'g' ? 44 : vel - soft - (soft && i % pattern.div ? 8 : 0) });
    }
  }
  return out;
}
const groove = (id, bars, beats = 4) => drumNotes(DRUM_PATTERNS.find(p => p.id === id), { beats: bars * beats });

// ─── Projects ─────────────────────────────────────────────────────────────────

export const TEMPLATES = [
  {
    id: 'ballad', name: 'Piano Ballad', desc: 'C – G – Am – F with arpeggios and a melody', icon: 'piano',
    make() {
      const prog = [[48, false], [43, false], [45, true], [41, false]];
      const left = [], right = [];
      for (let b = 0; b < 8; b++) {
        const [r, m] = prog[b % 4];
        const ch = triad(r, m);
        const arp = [ch[0], ch[1] + 12, ch[2], ch[1] + 12, ch[0] + 12, ch[2], ch[1] + 12, ch[2]];
        arp.forEach((p, i) => left.push(N(p, b * 4 * Q + i * E, E * 1.6, 62 + (i % 4 === 0 ? 10 : 0))));
      }
      const mel = [[76, 0, 2], [74, 2, 1], [72, 3, 1], [74, 4, 3], [71, 7, 1], [72, 8, 2], [76, 10, 2], [77, 12, 2], [76, 14, 1], [74, 15, 1],
        [76, 16, 2], [79, 18, 2], [79, 20, 2], [74, 22, 2], [72, 24, 3], [69, 27, 1], [72, 28, 4]];
      for (const [p, s, d] of mel) right.push(N(p, s * Q, d * Q - 20, 84));
      return song(72, 4, 4, [track('Melody', 0, 0, right), track('Arpeggio', 0, 1, left, { volume: 92 })]);
    },
  },
  {
    id: 'lofi', name: 'Lo-Fi Chords', desc: 'Jazzy seventh chords, bass and a lazy beat', icon: 'chord',
    make() {
      const prog = [[62, 'm7'], [55, '7'], [60, 'maj7'], [57, 'm7']];
      const keys = [], bass = [], drums = [];
      for (let b = 0; b < 8; b++) {
        const [r, k] = prog[b % 4];
        for (const p of seventh(r, k)) { keys.push(N(p, b * 4 * Q, 2 * Q - 40, 64)); keys.push(N(p, b * 4 * Q + 2.5 * Q, 1.5 * Q - 40, 56)); }
        bass.push(N(r - 24, b * 4 * Q, 1.5 * Q, 92), N(r - 24 + 7, b * 4 * Q + 2.5 * Q, Q, 80));
        drums.push(...drumBar(b, { 36: 'x.....x...x.....', 38: '....x.......x...', 42: 'x.x.x.x.x.x.x.xg' }, 16, { 42: 60 }));
      }
      return song(80, 4, 4, [track('Keys', 4, 0, keys), track('Bass', 33, 1, bass), track('Drums', 0, DRUM_CH, drums, { volume: 90 })]);
    },
  },
  {
    id: 'synthwave', name: 'Synthwave Bass', desc: 'Driving eighth-note bass, pad and drums', icon: 'wave',
    make() {
      const roots = [45, 41, 48, 43];
      const bass = [], pad = [], drums = [];
      for (let b = 0; b < 8; b++) {
        const r = roots[b % 4];
        for (let i = 0; i < 8; i++) bass.push(N(i % 2 ? r + 12 : r, b * 4 * Q + i * E, E - 30, i % 2 ? 84 : 104));
        for (const p of triad(r + 12, b % 4 === 0)) pad.push(N(p + 12, b * 4 * Q, 4 * Q - 20, 70));
        drums.push(...drumBar(b, { 36: 'x...x...x...x...', 38: '....X.......X...', 42: '..x...x...x...x.' }));
      }
      return song(100, 4, 4, [track('Bass', 38, 0, bass), track('Pad', 89, 1, pad, { volume: 84 }), track('Drums', 0, DRUM_CH, drums)]);
    },
  },
  {
    id: 'rock', name: 'Rock Drum Groove', desc: 'Kick, snare, hi-hat and a fill on channel 10', icon: 'drum',
    make() {
      const drums = [];
      for (let b = 0; b < 4; b++) {
        if (b === 3) drums.push(...drumBar(b, { 36: 'x.....x.x.......', 38: '....X.......xxxx', 42: 'x.x.x.x.x.x.....', 45: '............' + '..xx', 48: '............xx..' }));
        else drums.push(...drumBar(b, { 36: 'x.....x.x.....x.', 38: '....X.......X...', 42: 'x.x.x.x.x.x.x.x.', ...(b === 0 ? { 49: 'X...............' } : {}) }));
      }
      drums.push(N(49, 16 * Q, Q, 118), N(36, 16 * Q, E, 110));
      return { ...song(120, 4, 4, [track('Drums', 0, DRUM_CH, drums)]), gridSnap: '1/16' };
    },
  },
  {
    id: 'ambient', name: 'Ambient Pad', desc: 'Slow, wide chords for strings and pad', icon: 'tone',
    make() {
      const chords = [[52, 55, 59, 66], [48, 52, 55, 62], [55, 59, 62, 69], [50, 57, 62, 64]];
      const pad = [], strings = [];
      chords.forEach((c, i) => {
        for (const p of c) pad.push(N(p, i * 8 * Q, 8 * Q - 10, 64));
        strings.push(N(c[3] + 12, i * 8 * Q + 2 * Q, 6 * Q - 10, 58));
      });
      return song(60, 4, 4, [track('Pad', 88, 0, pad), track('Strings', 48, 1, strings, { volume: 86 })]);
    },
  },
  {
    id: 'etude', name: 'Classical Etude', desc: 'An Alberti bass and melody in 3/4 time', icon: 'midiFile',
    make() {
      const left = [], right = [];
      const prog = [[48, 52, 55], [48, 53, 57], [47, 50, 55], [48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50], [48, 52, 55]];
      prog.forEach((c, b) => {
        const pat = [c[0], c[2], c[1], c[2], c[0], c[2]];
        pat.forEach((p, i) => left.push(N(p, b * 3 * Q + i * E, E - 10, i === 0 ? 70 : 56)));
      });
      const mel = [[72, 0, 2], [76, 2, 1], [79, 3, 2], [77, 5, 1], [76, 6, 1], [74, 7, 1], [72, 8, 1], [71, 9, 3], [72, 12, 1.5], [74, 13.5, 0.5], [76, 14, 1],
        [72, 15, 2], [69, 17, 1], [65, 18, 1], [69, 19, 1], [72, 20, 1], [74, 21, 2], [71, 23, 1], [72, 24, 3]];
      for (const [p, s, d] of mel) right.push(N(p, s * Q, d * Q - 15, 82));
      return song(96, 3, 4, [track('Right hand', 0, 0, right), track('Left hand', 0, 1, left, { volume: 90 })]);
    },
  },
  {
    id: 'pop', name: 'Pop Band', desc: 'D – A – Bm – G for piano, bass, guitar and drums', icon: 'chord',
    make() {
      const prog = [[62, [62, 66, 69]], [57, [61, 64, 69]], [59, [62, 66, 71]], [55, [62, 67, 71]]];
      const piano = [], bass = [], guitar = [];
      for (let b = 0; b < 8; b++) {
        const [r, ch] = prog[b % 4], chorus = b >= 4;
        piano.push(...line(b, chorus ? 'x-x-x-x-x-x-x-x-' : 'x-----x-----x---', ch, { vel: chorus ? 74 : 66 }));
        bass.push(...line(b, chorus ? 'x-x-x-x-x-x-x-x-' : 'x-----x-x-------', [r - 24], { vel: 92 }));
        if (chorus) guitar.push(...line(b, 'x-------x-------', [r - 12, r - 5], { vel: 70 }));
      }
      const lead = tune([[78, 0, 1.5], [76, 1.5, 0.5], [74, 2, 2], [73, 4, 1.5], [74, 5.5, 0.5], [76, 6, 2], [74, 8, 1], [78, 9, 1], [81, 10, 2], [79, 12, 1], [78, 13, 1], [74, 14, 2],
        [81, 16, 1.5], [83, 17.5, 0.5], [81, 18, 2], [81, 20, 1], [79, 21, 1], [76, 22, 2], [78, 24, 1.5], [79, 25.5, 0.5], [78, 26, 2], [74, 28, 1], [76, 29, 1], [74, 30, 2]], 92);
      const drums = groove('pop', 8);
      drums.push(N(49, 0, Q, 104), N(49, 16 * Q, Q, 112));
      return song(112, 4, 4, [track('Melody', 80, 0, lead, { volume: 82 }), track('Piano', 0, 1, piano), track('Guitar', 27, 2, guitar, { volume: 78, pan: 88 }), track('Bass', 33, 3, bass), track('Drums', 0, DRUM_CH, drums, { volume: 92 })]);
    },
  },
  {
    id: 'house', name: 'House Track', desc: 'Four to the floor with off-beat bass and chord stabs', icon: 'wave',
    make() {
      const prog = [[45, [57, 60, 64, 67]], [41, [57, 60, 64, 65]], [48, [55, 59, 60, 64]], [43, [55, 59, 62, 64]]];
      const stabs = [], bass = [], pad = [];
      for (let b = 0; b < 8; b++) {
        const [r, ch] = prog[b % 4];
        stabs.push(...line(b, '..x..x....x..x..', ch.map(p => p + 12), { vel: 80 }));
        bass.push(...line(b, '..x-..x-..x-..xx', [r - 12], { vel: 100 }));
        pad.push(...line(b, 'x---------------', ch, { vel: 52 }));
      }
      return song(124, 4, 4, [track('Chords', 81, 0, stabs, { volume: 74 }), track('Bass', 38, 1, bass), track('Pad', 89, 2, pad, { volume: 70 }), track('Drums', 0, DRUM_CH, groove('house', 8))]);
    },
  },
  {
    id: 'trap', name: 'Trap Beat', desc: 'Dark bells, deep bass and rolling hi-hats', icon: 'drum',
    make() {
      const prog = [[36, [72, 75, 79]], [32, [72, 75, 80]], [29, [72, 77, 80]], [31, [71, 74, 79]]];
      const bells = [], bass = [];
      for (let b = 0; b < 8; b++) {
        const [r, ch] = prog[b % 4];
        bells.push(...line(b, '2--1--0---1-2---', ch, { vel: 72 }), ...(b % 4 === 3 ? line(b, '............0-1-', ch.map(p => p + 12), { vel: 60 }) : []));
        bass.push(...line(b, 'x------x--x-----', [r], { vel: 108 }));
      }
      return song(140, 4, 4, [track('Bells', 14, 0, bells, { volume: 88 }), track('Bass', 39, 1, bass, { volume: 110 }), track('Drums', 0, DRUM_CH, groove('trap', 8))]);
    },
  },
  {
    id: 'bossa', name: 'Bossa Nova', desc: 'Nylon guitar, flute and a ii – V – I in C', icon: 'chord',
    make() {
      const prog = [[38, [60, 65, 69]], [43, [59, 65, 69]], [36, [59, 64, 67]], [45, [61, 64, 67]]];
      const guitar = [], bass = [];
      for (let b = 0; b < 8; b++) {
        const [r, ch] = prog[b % 4];
        guitar.push(...line(b, b % 2 ? '..x-..x---x-..x-' : 'x---x-..x---x---', ch, { vel: 66 }));
        bass.push(...line(b, '0-----1-1-----0-', [r, r + (r > 40 ? -5 : 7)], { vel: 84 }));
      }
      const flute = tune([[77, 0.5, 1], [76, 1.5, 0.5], [74, 2, 1.5], [72, 3.5, 2], [71, 5.5, 0.5], [74, 6, 1.5], [76, 7.5, 3], [79, 10.5, 1.5], [76, 12, 1], [73, 13, 1], [76, 14, 1.5],
        [77, 15.5, 1.5], [81, 17, 1], [79, 18, 1.5], [77, 19.5, 1.5], [74, 21, 1], [71, 22, 1.5], [72, 23.5, 4], [79, 28, 1], [76, 29, 1], [73, 30, 1.5]], 82);
      return song(130, 4, 4, [track('Flute', 73, 0, flute), track('Guitar', 24, 1, guitar, { pan: 76 }), track('Bass', 32, 2, bass), track('Drums', 0, DRUM_CH, groove('bossa', 8), { volume: 74 })]);
    },
  },
  {
    id: 'blues', name: '12-Bar Blues', desc: 'A shuffle in A with walking bass and guitar licks', icon: 'piano',
    make() {
      const roots = [45, 45, 45, 45, 50, 50, 45, 45, 52, 50, 45, 52], T = PPQ / 3;
      const piano = [], bass = [], lead = [], drums = [];
      roots.forEach((r, b) => {
        piano.push(...line(b, 'x-xx-x......', [r + 12, r + 19], { vel: 72, step: T }), ...line(b, '......x-xx-x', [r + 12, r + 21], { vel: 72, step: T }));
        [0, 4, 7, 9].forEach((iv, i) => bass.push(N(r - 12 + iv, (b * 4 + i) * Q, Q - 30, 92)));
        drums.push(...drumBar(b, { 36: 'x.....x.....', 38: '...X.....X..', 42: 'x.xx.xx.xx.x' }, 12, { 42: 62 }));
        if (b === 11) drums.push(...drumBar(b, { 45: '.........xxx' }, 12));
      });
      const lick = [[69, 0, 0.66], [72, 0.66, 0.34], [74, 1, 0.66], [75, 1.66, 0.34], [76, 2, 1.5]], reply = [[79, 0, 0.66], [76, 0.66, 0.34], [74, 1, 0.66], [72, 1.66, 0.34], [69, 2, 1.8]];
      for (const [bar, notes] of [[0, lick], [2, reply], [4, lick], [6, reply], [8, [[76, 0, 1], [79, 1, 1], [81, 2, 1.8]]], [9, [[78, 0, 1], [74, 1, 1], [72, 2, 1.8]]], [10, reply]]) lead.push(...tune(notes.map(([p, s, d]) => [p, s + bar * 4, d]), 94));
      return { ...song(104, 4, 4, [track('Guitar', 26, 0, lead), track('Piano', 0, 1, piano, { volume: 84 }), track('Bass', 32, 2, bass), track('Drums', 0, DRUM_CH, drums, { volume: 88 })]), gridSnap: '1/8T' };
    },
  },
  {
    id: 'funk', name: 'Funk Groove', desc: 'Slap bass, clavinet and brass hits in E', icon: 'drum',
    make() {
      const bass = [], clav = [], brass = [];
      for (let b = 0; b < 8; b++) {
        const r = b % 4 === 3 ? 33 : 28, up = r === 33 ? 5 : 0;
        bass.push(...line(b, b % 2 ? '0-.0..1.0.2-3-1-' : '0-.0..1.0-..2-3-', [r, r + 12, r + 7, r + 10], { vel: 102 }));
        clav.push(...line(b, '..x.xx..x..x.x..', [62 + up, 64 + up, 68 + up], { vel: 74 }));
        if (b % 2) brass.push(...line(b, '............x.x-', [71 + up, 74 + up, 76 + up, 80 + up], { vel: 92 }));
      }
      const drums = groove('funk', 8);
      drums.push(N(49, 0, Q, 104));
      return song(104, 4, 4, [track('Clavinet', 7, 0, clav, { pan: 44 }), track('Brass', 61, 1, brass, { volume: 86 }), track('Bass', 36, 2, bass), track('Drums', 0, DRUM_CH, drums)]);
    },
  },
  {
    id: 'reggae', name: 'Reggae Riddim', desc: 'One-drop drums, organ and guitar on the off-beat', icon: 'wave',
    make() {
      const prog = [[43, [59, 62, 67]], [36, [60, 64, 67]], [43, [59, 62, 67]], [38, [57, 62, 66]]];
      const guitar = [], organ = [], bass = [];
      for (let b = 0; b < 8; b++) {
        const [r, ch] = prog[b % 4];
        guitar.push(...line(b, '....x.......x...', ch.map(p => p + 12), { vel: 78 }));
        organ.push(...line(b, '..xx..xx..xx..xx', ch, { vel: 58 }));
        bass.push(...line(b, b % 2 ? '0---1-2-..0---2-' : '..0-0-1---2-1-..', [r, r + 4, r + 7], { vel: 104 }));
      }
      return song(76, 4, 4, [track('Guitar', 27, 0, guitar, { pan: 90 }), track('Organ', 16, 1, organ, { volume: 80, pan: 40 }), track('Bass', 33, 2, bass, { volume: 112 }), track('Drums', 0, DRUM_CH, groove('reggae', 8))]);
    },
  },
  {
    id: 'waltz', name: 'Waltz', desc: 'Violin over a one-two-three piano in 3/4 time', icon: 'midiFile',
    make() {
      const D = [38, [62, 66, 69]], A = [33, [61, 64, 67]], G = [43, [59, 62, 67]], B = [35, [62, 66, 71]], E7 = [40, [62, 67, 71]];
      const prog = [D, D, B, B, E7, E7, A, A, D, D, G, G, E7, A, D, D];
      const piano = [];
      prog.forEach(([r, ch], b) => { piano.push(N(r, b * 3 * Q, Q - 20, 78)); if (b < 15) for (const i of [1, 2]) for (const p of ch) piano.push(N(p, (b * 3 + i) * Q, E, 56)); });
      const violin = tune([[78, 0, 2], [79, 2, 1], [81, 3, 3], [78, 6, 2], [76, 8, 1], [74, 9, 3], [76, 12, 2], [78, 14, 1], [79, 15, 2], [71, 17, 1], [73, 18, 2], [74, 20, 1], [76, 21, 3],
        [81, 24, 2], [79, 26, 1], [78, 27, 2], [74, 29, 1], [79, 30, 2], [78, 32, 1], [76, 33, 1], [74, 34, 1], [71, 35, 1], [79, 36, 1], [76, 37, 1], [71, 38, 1], [73, 39, 1], [76, 40, 1], [73, 41, 1], [74, 42, 5]], 88);
      return song(160, 3, 4, [track('Violin', 40, 0, violin), track('Piano', 0, 1, piano)]);
    },
  },
];

/** A blank song: one piano track, or a drum track for the beat maker. */
export function blankSong({ bpm = 120, num = 4, den = 4, program = 0, drums = false } = {}) {
  return song(bpm, num, den, [drums ? track('Drums', 0, DRUM_CH, []) : track('Piano', program, 0, [])]);
}

/** Chord progressions for the chord helper (scale degrees in a major key). */
export const PROGRESSIONS = [
  { name: 'I – V – vi – IV', steps: [[0, 'maj'], [7, 'maj'], [9, 'min'], [5, 'maj']] },
  { name: 'vi – IV – I – V', steps: [[9, 'min'], [5, 'maj'], [0, 'maj'], [7, 'maj']] },
  { name: 'ii – V – I', steps: [[2, 'm7'], [7, '7'], [0, 'maj7'], [0, 'maj7']] },
  { name: 'I – vi – IV – V', steps: [[0, 'maj'], [9, 'min'], [5, 'maj'], [7, 'maj']] },
];
