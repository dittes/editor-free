// sounds.js
// The studio instruments: Music Studio's own calculated sounds (music/samples/*.pack), chosen by General
// MIDI program and played by its engine. A pack is loaded when a song first needs it. Until then, without
// a connection, and for the few programs no pack fits, the small synthesizer in synth.js plays instead.

import { prefs } from './store.js';
import { DRUM_CH } from './ops.js';
import { voiceFor as synthVoice } from './synth.js';

// These sound more like the instrument from the synthesizer: timpani, agogo to synth drum, sound effects
const SYNTH_ONLY = new Set([47, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127]);
const BETTER = { 9: 'bells', 34: 'pickbass', 35: 'bass', 36: 'bass', 85: 'choir', 109: 'clarinet', 112: 'bells' };
const KIT_OF = p => (p >= 32 ? 'brush' : p >= 26 ? 'club' : p >= 24 ? 'electro' : p >= 16 ? 'rock' : 'studio');
/** General MIDI drums that one of the kits' 14 drums can play: [drum, semitones]. */
const DRUMS = { 35: [36, -2], 36: [36, 0], 37: [37, 0], 38: [38, 0], 39: [39, 0], 40: [38, 2], 41: [45, -4], 42: [42, 0], 43: [45, -2], 44: [42, -1], 45: [45, 0], 46: [46, 0], 47: [47, 0], 48: [50, -2], 49: [49, 0], 50: [50, 0], 51: [51, 0], 52: [49, -3], 55: [49, 4], 56: [56, 0], 57: [49, 2], 59: [51, 1], 60: [63, 5], 61: [63, 2], 62: [63, 0], 63: [63, 0], 64: [63, -4], 69: [70, -2], 70: [70, 0], 82: [70, 2] };
/** Measured with the templates: louder than the synthesizer, but below the limiter, in dB. */
const LEVEL = { inst: -8.5, drums: -4.5 };

let music = null, loading = null;
export let studio = prefs('sounds') !== 'synth';
export function setStudio(on) { studio = on; prefs('sounds', on ? 'studio' : 'synth'); }

const engine = () => (loading ||= Promise.all(['engine', 'samples', 'instruments'].map(m => import(`../../music/js/${m}.js`)))
  .then(([e, s, i]) => (music = { ...e, ...s, ...i })).catch(err => { loading = null; throw err; }));

/** How a track is played: { drums, id, pack }, or null for the synthesizer. */
function soundFor(tr) {
  if (!music || !studio) return null;
  if (tr.channel === DRUM_CH) { const id = KIT_OF(tr.program | 0); return { drums: true, id, pack: `kit-${id}` }; }
  if (SYNTH_ONLY.has(tr.program | 0)) return null;
  const id = BETTER[tr.program | 0] || music.instrumentForGM(tr.program | 0);
  const pack = music.instrumentById(id).rec?.pack;
  return pack ? { drums: false, id, pack } : null;
}
function zoneOf(s, pitch, velocity, turn = 0) {
  if (s.drums) return DRUMS[pitch] ? music.pickHit(s.pack, DRUMS[pitch][0], velocity, turn) : null;
  return music.pickNote(s.pack, pitch, velocity);
}

/**
 * Loads and unpacks what the notes need. events: [{ tr, n: { pitch, velocity }, turn }].
 * Resolves to false if a pack could not be fetched; those tracks then use the synthesizer.
 */
export async function prepare(events, onProgress = () => {}) {
  if (!studio) return true;
  try { await engine(); } catch (err) { console.warn('sounds', err); return false; }
  const sounds = new Map(events.map(e => [e.tr, soundFor(e.tr)]));
  const packs = [...new Set([...sounds.values()].filter(Boolean).map(s => s.pack))];
  let done = 0;
  const ok = await Promise.all(packs.map(async p => { const r = await music.loadPack(p); onProgress(++done / packs.length * 0.6); return r; }));
  const zones = events.map(e => { const s = sounds.get(e.tr); return s && zoneOf(s, e.n.pitch, e.n.velocity, e.turn); });
  await music.unpackAll(zones, f => onProgress(0.6 + f * 0.4));
  return ok.every(Boolean);
}

/** Gets a track ready for playing by hand. */
export async function prepareTrack(tr, velocity = 100) {
  if (!tr || !studio) return;
  const notes = tr.channel === DRUM_CH ? Object.keys(DRUMS).map(Number) : Array.from({ length: 17 }, (_, i) => 36 + i * 3);
  await prepare(notes.map(pitch => ({ tr, n: { pitch, velocity } })));
}

/** Everything a note needs is there: it can sound this moment. */
const ready = (s, ev) => { const z = zoneOf(s, ev.pitch, ev.velocity, ev.turn); return !!z && !!music.soundOf(z); };

const boosts = new WeakMap();
/** The place in the mixer where the studio instruments of a track go in, at their level. */
function input(mixer, tr, drums) {
  const strip = mixer.input(tr);
  let b = boosts.get(strip); if (!b) boosts.set(strip, b = {});
  const k = drums ? 'drums' : 'inst';
  if (!b[k]) { b[k] = mixer.ctx.createGain(); b[k].gain.value = 10 ** (LEVEL[k] / 20); b[k].connect(strip); }
  return b[k];
}

/**
 * Starts a note of a track. opts: { pitch, velocity, when, dur?, turn?, cut? }; cut: seconds after which
 * a closed hi-hat ends an open one.
 */
export function startVoice(mixer, tr, opts) {
  const { ctx } = mixer, s = soundFor(tr);
  if (!s || !ready(s, opts)) return synthVoice(ctx, mixer.input(tr), tr, opts);
  const { pitch, velocity: v, when = ctx.currentTime, dur = null, turn, cut = null } = opts, dest = input(mixer, tr, s.drums);
  if (s.drums) { const [p, tune] = DRUMS[pitch]; return music.playDrum(ctx, dest, { kit: s.id, pads: tune ? { [p]: { tune } } : undefined }, { p, v, when, dur: cut, turn }); }
  return music.playNote(ctx, dest, { kind: 'inst', inst: s.id }, { p: pitch, v, when, dur });
}

/** A note played by hand: if its sound still has to be unpacked, it starts a moment later. */
export function liveVoice(mixer, tr, opts) {
  const s = soundFor(tr);
  if (!studio || (s ? ready(s, opts) || !zoneOf(s, opts.pitch, opts.velocity) && music.loadedPack(s.pack) : music)) return startVoice(mixer, tr, opts);
  // The pack itself is not here yet: play the synthesizer now and be ready for the next note
  if (!s || !music.loadedPack(s.pack)) { prepareTrack(tr, opts.velocity); return startVoice(mixer, tr, opts); }
  let voice = null, over = false;
  music.unpackAll([zoneOf(s, opts.pitch, opts.velocity)]).then(() => { if (!over) voice = startVoice(mixer, tr, { ...opts, when: mixer.ctx.currentTime + 0.003 }); });
  return { end: Infinity, release: at => { if (voice) return voice.release(at); over = true; return at; }, kill: at => { over = true; voice?.kill(at); } };
}

