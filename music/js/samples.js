// samples.js
// Recorded instruments and drums. A pack holds one instrument: a list of its notes and the notes
// themselves as MP3 (built by _src/samples/build.py). A pack is downloaded when a song first needs
// it and kept by the browser; single notes are unpacked when they are played.

import { emit } from './store.js';

/** Where the recordings come from. The two CC BY collections must be named wherever they are used. */
export const SOUND_CREDITS = [
  ['Salamander Grand Piano', 'Alexander Holm', 'CC BY 3.0', 'https://github.com/sfzinstruments/SalamanderGrandPiano'],
  ['jRhodes3d', 'Jeff Learman', 'CC BY 4.0', 'https://github.com/sfzinstruments/jlearman.jRhodes3d'],
  ['Spanish Classical Guitar', 'FreePats project', 'CC0', 'https://github.com/freepats/spanish-classical-guitar'],
  ['Martin HD28 (Discord SFZ GM Bank)', 'Jeff Learman', 'CC0', 'https://github.com/sfzinstruments/Discord-SFZ-GM-Bank'],
  ['Emilyguitar', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.emilyguitar'],
  ['Black And Blue Basses', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.black-and-blue-basses'],
  ['Growlybass', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.growlybass'],
  ['Meatbass', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.meatbass'],
  ['Weresax', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.weresax'],
  ['Big Rusty Drums', 'Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/karoryfer.big-rusty-drums'],
  ['Virtuosity Drums', 'Versilian Studios and Karoryfer Samples', 'CC0', 'https://github.com/sfzinstruments/virtuosity_drums'],
  ['Versilian Community Sample Library', 'Versilian Studios', 'CC0', 'https://github.com/sgossner/VCSL'],
  ['VSCO 2 Community Edition', 'Versilian Studios', 'CC0', 'https://github.com/sgossner/VSCO-2-CE'],
];

const VERSION = 1;                      // raise when packs change, so that browsers fetch them again
const KEEP = 260e6;                     // bytes of unpacked sound to keep in memory
const packs = new Map(), sounds = new Map();
let decoder = null, held = 0;

/** The list of a pack once it is loaded, otherwise null. */
export const loadedPack = id => packs.get(id)?.zones || null;

/** Loads a pack. Resolves to true, or to false when it cannot be fetched (the calculated sound is used then). */
export function loadPack(id) {
  let p = packs.get(id);
  if (!p) {
    p = { zones: null };
    p.ready = (async () => {
      try {
        const res = await fetch(new URL(`../samples/${id}.pack?v=${VERSION}`, import.meta.url)); if (!res.ok) throw new Error(res.status);
        const bytes = await res.arrayBuffer(), n = new DataView(bytes).getUint32(0, true);
        p.data = 4 + n; p.bytes = bytes;
        p.zones = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, n))).zones.map((z, i) => ({ ...z, id: `${id}:${i}`, pack: p }));
        return true;
      } catch (err) { console.warn(`Sounds "${id}" could not be loaded:`, err); packs.delete(id); emit('sounds-missing', id); return false; }
    })();
    packs.set(id, p);
  }
  return p.ready;
}

/** The recording for a note: the nearest pitch, played about as hard. */
export function pickNote(id, pitch, v) {
  const zones = loadedPack(id); if (!zones) return null;
  let best = Infinity; for (const z of zones) best = Math.min(best, Math.abs(z.p - pitch));
  const near = zones.filter(z => Math.abs(z.p - pitch) === best), p = Math.min(...near.map(z => z.p)), layers = near.filter(z => z.p === p);
  return layers.find(z => v <= z.v) || layers.at(-1);
}
/** The recording for a drum hit. turn: which of several equally hard hits to use. */
export function pickHit(id, key, v, turn) {
  const layers = loadedPack(id)?.filter(z => z.k === key); if (!layers?.length) return null;
  const top = (layers.find(z => v <= z.v) || layers.at(-1)).v, hits = layers.filter(z => z.v === top);
  return hits[turn % hits.length];
}

/** Where the attack is: the same measurement as in build.py, so that decoders that shift the sound do no harm. */
function attack(buffer) {
  const n = Math.min(buffer.length, Math.round(.4 * buffer.sampleRate)), w = Math.round(.002 * buffer.sampleRate), m = new Float32Array(n), e = new Float32Array(n);
  for (let c = 0; c < buffer.numberOfChannels; c++) { const x = buffer.getChannelData(c); for (let i = 0; i < n; i++) m[i] = Math.max(m[i], Math.abs(x[i])); }
  let sum = 0, top = 0; const h = w >> 1;
  for (let i = -h; i < n; i++) { if (i + h < n) sum += m[i + h]; if (i + h - w >= 0) sum -= m[i + h - w]; if (i >= 0) { e[i] = sum; top = Math.max(top, sum); } }
  return e.findIndex(v => v > top * .25) / buffer.sampleRate;
}

/** The unpacked sound of a zone, or null if it is not ready: { buffer, start, loop: [from, to] or null, gain }. */
export function soundOf(zone) { const s = sounds.get(zone.id); if (!s?.buffer) return null; sounds.delete(zone.id); sounds.set(zone.id, s); return s; }

export function unpack(zone) {
  const s = sounds.get(zone.id); if (s) return s.ready;
  const x = { bytes: 0 }; sounds.set(zone.id, x); decoder ||= new OfflineAudioContext(2, 1, 44100);
  x.ready = decoder.decodeAudioData(zone.pack.bytes.slice(zone.pack.data + zone.at, zone.pack.data + zone.at + zone.len)).then(buffer => {
    const shift = attack(buffer) - zone.on, off = Math.abs(shift) < .06 ? shift : 0;
    Object.assign(x, { buffer, start: Math.max(0, .01 + off), loop: zone.loop ? zone.loop.map(t => t + off) : null, gain: zone.g, bytes: buffer.length * buffer.numberOfChannels * 4 }); held += x.bytes;
  }).catch(err => { sounds.delete(zone.id); console.warn('A sound could not be unpacked:', err); });
  return x.ready;
}

/** Unpacks all the zones and forgets the longest unused ones when there are too many. */
export async function unpackAll(zones, onProgress) {
  const need = new Map(zones.filter(Boolean).map(z => [z.id, z])), todo = [...need.values()].filter(z => !soundOf(z)); let done = 0;
  // A few at a time keeps phones responsive
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { await unpack(todo.pop()); onProgress?.(++done / need.size); } }));
  for (const [id, s] of sounds) { if (held <= KEEP) break; if (s.buffer && !need.has(id)) { sounds.delete(id); held -= s.bytes; } }
}
