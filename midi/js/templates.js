// templates.js
// Six starter projects, written as short note patterns so they stay small and
// can be edited freely. Each returns song data for MidiDoc.fromSong().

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
