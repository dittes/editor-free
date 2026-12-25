// theory.js
// Keys, scales and chords. Everything the loops, the note editor and the voice
// tuning need to know about music.

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const mod = (n, m) => ((n % m) + m) % m;
export const isBlack = p => [1, 3, 6, 8, 10].includes(mod(p, 12));
export const noteName = p => `${NOTE_NAMES[mod(p, 12)]}${Math.floor(p / 12) - 1}`;
export const mtof = p => 440 * 2 ** ((p - 69) / 12);
export const ftom = f => 69 + 12 * Math.log2(f / 440);

export const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
export const inKey = (pitch, key) => SCALES[key.mode].includes(mod(pitch - key.root, 12));

/** Which spelling a key uses: flats for F, Bb, Eb, Ab, Db major and their relative minors. */
const usesFlats = key => [5, 10, 3, 8, 1].includes(key.mode === 'minor' ? mod(key.root + 3, 12) : key.root);
export const pitchClass = (p, key) => (key && usesFlats(key) ? FLAT_NAMES : NOTE_NAMES)[mod(p, 12)];

/** Semitones above the root of the key for a scale step; steps beyond 0–6 continue into other octaves. */
export const step = (key, n) => SCALES[key.mode][mod(n, 7)] + 12 * Math.floor(n / 7);

/** The chord on a scale degree (0 = the key's own chord) as semitones above the key's root. */
export function chordTones(key, degree, seventh = false) {
  return (seventh ? [0, 2, 4, 6] : [0, 2, 4]).map(i => step(key, degree + i));
}
export function chordName(key, degree) {
  const [r, t, f] = chordTones(key, degree);
  const q = f - r === 6 ? '°' : t - r === 3 ? 'm' : '';
  return pitchClass(key.root + r, key) + q;
}

/** Chord progressions of four chords, one for each bar. Every loop follows the song's progression. */
export const PROGRESSIONS = {
  minor: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 6, 5, 6], [0, 5, 3, 6], [0, 2, 6, 3], [3, 4, 0, 0], [0, 0, 5, 6], [0, 0, 0, 0]],
  major: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [1, 4, 0, 0], [0, 3, 4, 3], [0, 2, 3, 4], [3, 4, 2, 5], [0, 0, 3, 0]],
};
export const progressionName = (key, degrees) => degrees.map(d => chordName(key, d)).join(' – ');
export const sameChords = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A chord's notes close to a centre pitch, so that neighbouring chords don't jump around. */
export function voicing(key, degree, { center = 62, seventh = false, spread = false } = {}) {
  const out = chordTones(key, degree, seventh).map(s => {
    let p = key.root + s;
    while (p < center - 6) p += 12;
    while (p >= center + 6) p -= 12;
    return p;
  }).sort((a, b) => a - b);
  if (spread && out.length > 2) { out[1] += 12; out.sort((a, b) => a - b); }
  return out;
}

/** Repeatable random numbers from 0 to 1. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const db2lin = db => (db <= -60 ? 0 : 10 ** (db / 20));
export const lin2db = v => (v > 0 ? 20 * Math.log10(v) : -Infinity);
