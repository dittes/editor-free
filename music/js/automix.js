// automix.js
// Mixing for people who don't want to mix: measures how loud each track really is and
// sets its fader so that voice, drums, bass and the rest sit where they usually do.

import { renderSong, buildEvents } from './engine.js';
import { biquad } from './kits.js';
import { instrumentById } from './instruments.js';
import { clamp } from './theory.js';

/** Loudness in LUFS (ITU-R BS.1770: weighted for the ear, quiet stretches ignored). */
export function loudness(chs, sr) {
  const xs = chs.map(x => {
    // The high shelf of the standard's K-weighting, then its high-pass
    const y = new Float32Array(x), A = 10 ** (4 / 40), w = 2 * Math.PI * 1682 / sr, c = Math.cos(w), al = Math.sin(w) / (2 * .7072), q = 2 * Math.sqrt(A) * al;
    const a0 = (A + 1) - (A - 1) * c + q, b0 = A * ((A + 1) + (A - 1) * c + q) / a0, b1 = -2 * A * ((A - 1) + (A + 1) * c) / a0, b2 = A * ((A + 1) + (A - 1) * c - q) / a0, a1 = 2 * ((A - 1) - (A + 1) * c) / a0, a2 = ((A + 1) - (A - 1) * c - q) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < y.length; i++) { const v = y[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
    return sr === 44100 ? biquad(y, 'hp', 38, .5) : biquad(y, 'hp', 38 * 44100 / sr, .5);
  });
  const W = Math.round(sr * .4), H = W >> 2, blocks = [];
  for (let s = 0; s + W <= xs[0].length; s += H) { let e = 0; for (const x of xs) for (let i = s; i < s + W; i++) e += x[i] * x[i]; blocks.push(e / W); }
  const lk = e => -.691 + 10 * Math.log10(e || 1e-12), mean = a => a.reduce((p, v) => p + v, 0) / (a.length || 1);
  let on = blocks.filter(e => lk(e) > -70); if (!on.length) return -70; const gate = lk(mean(on)) - 10; on = on.filter(e => lk(e) > gate);
  return lk(mean(on));
}

/** Loudness each kind of part is set to, before the finishing chain. */
const TARGET = { voice: -17.5, drums: -18.5, percussion: -25, bass: -20, lead: -22, power: -24.5, chords: -24.5, arp: -27, pad: -28 };
export function roleOf(tr, song) {
  if (tr.role) return tr.role;
  if (tr.kind === 'drums') return tr.kit === 'brush' || song.tracks.some(t => t !== tr && t.kind === 'drums' && t.kit === tr.kit && song.tracks.indexOf(t) < song.tracks.indexOf(tr)) ? 'percussion' : 'drums';
  if (tr.kind === 'audio') { return /guitar|gitar|kytar|bass|loop/i.test(tr.name) ? 'chords' : 'voice'; }
  const inst = instrumentById(tr.inst); if (inst.group === 2) return 'bass'; if (inst.group === 4) return 'pad';
  // Several notes at once: chords. One at a time: a melody.
  let notes = 0, starts = 0; for (const c of song.clips) if (c.trackId === tr.id && c.notes) { notes += c.notes.length; starts += new Set(c.notes.map(n => Math.round(n.b * 4))).size; }
  return !starts || notes / starts > 1.6 ? 'chords' : 'lead';
}
/** Groups the simple mixer shows as one slider each. */
export const GROUP_OF = { voice: 'voice', drums: 'drums', percussion: 'drums', bass: 'bass', lead: 'melody', arp: 'melody', chords: 'chords', pad: 'chords', power: 'chords' };

/** The busiest stretch of a track, up to 16 beats long, for measuring. */
function busiest(events, id) { let best = null, top = 0; const mine = events.filter(e => e.tr.id === id); for (const e of mine) { const from = Math.floor(e.b / 4) * 4, n = mine.filter(x => x.b < from + 16 && x.b + (x.d || .25) > from).reduce((a, x) => a + (x.buffer ? 8 : (x.v || 90) / 90), 0); if (n > top + .5) { top = n; best = from; } } return best; }

/** Works out fader settings: Map of track id → dB. Panning is changed only where everything still sits in the middle. */
export async function balance(song, onProgress) {
  const events = await buildEvents(song), out = new Map(), list = song.tracks.filter(tr => events.some(e => e.tr.id === tr.id)); let i = 0;
  const measure = async tr => {
    const from = busiest(events, tr.id); if (from === null) return;
    // Measured alone, without fader, automation and finishing
    const bare = Object.assign(Object.create(Object.getPrototypeOf(song)), { ...song, master: { vol: 0, style: 'off' }, tracks: song.tracks.map(x => (x.id === tr.id ? { ...x, vol: 0, mute: false, solo: false, auto: { vol: [], pan: [], filter: [] }, fx: { ...x.fx, duck: { ...x.fx.duck, on: false } } } : x)) });
    const b = await renderSong(bare, { from, to: from + 16, only: new Set([tr.id]), tail: .5, sampleRate: 44100 }), L = loudness([b.getChannelData(0), b.getChannelData(1)], 44100);
    if (L > -69) out.set(tr.id, clamp(Math.round((TARGET[roleOf(tr, song)] - L) * 2) / 2, -30, 6));
    onProgress?.(++i / list.length);
  };
  // Several tracks at once: each is calculated on its own processor core
  const queue = [...list], workers = clamp(navigator.hardwareConcurrency || 2, 1, 6);
  await Promise.all(Array.from({ length: workers }, async () => { while (queue.length) await measure(queue.shift()); }));
  return out;
}

/** Applies the balance to the song (call inside change()). */
export function applyBalance(song, levels) {
  for (const [id, db] of levels) { const tr = song.trackById(id); if (tr) tr.vol = db; }
  const tracks = song.tracks.filter(t => levels.has(t.id));
  if (tracks.length > 2 && tracks.every(t => !t.pan)) { let side = -1; for (const tr of tracks) { const role = roleOf(tr, song); if (['chords', 'arp', 'lead'].includes(role)) { tr.pan = side * (role === 'chords' ? .25 : .3); side = -side; } } }
  // Everything but bass and drums makes room for the bass
  for (const tr of tracks) { const role = roleOf(tr, song); if (['chords', 'pad', 'arp', 'lead', 'voice'].includes(role) && !tr.fx.eq.on) { tr.fx.eq = { ...tr.fx.eq, on: true, cut: role === 'voice' ? 90 : 120 }; } }
}
