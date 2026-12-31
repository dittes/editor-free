// project.js
// Files: the project file (a ZIP with project.json and the original audio), the safety copy
// kept in the browser, imported audio and MIDI, and every export.

import { Song, uid, mergeFx } from './doc.js';
import { fflate, audioContext } from './lib.js';
import { decodeAudio, encodeWav, encodeMp3, isMediaFile, detectFormat } from './files.js';
import { findBpm } from './process.js';
import { parseSMF, smfToSong, writeSMF, isMidiFile, DRUM_CH } from './smf.js';
import { instrumentForGM, instrumentById } from './instruments.js';
import { nearestPad } from './kits.js';
import { renderSong, finish, clipNotes, audible, swingBeat, laneValue } from './engine.js';
import { clamp } from './theory.js';
import { MASTER_DEFAULTS } from './effects.js';

export const EXT = 'musicproj';
export const stem = n => (n || '').replace(/\.[^.\\/]{1,10}$/, '') || 'Song';
export const safeName = n => (n || '').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Song';

// ─── Project file ─────────────────────────────────────────────────────────────

const usedSources = song => { const ids = new Set(); for (const c of song.clips) if (c.sourceId) ids.add(c.sourceId); for (const tr of song.tracks) { if (tr.sample) ids.add(tr.sample.sourceId); for (const p of Object.values(tr.pads || {})) ids.add(p.sourceId); } return [...song.sources.values()].filter(s => ids.has(s.id)); };
export const songJson = song => ({ app: 'musicstudio', version: 1, name: song.name, ...song.snapshot(), sel: [], grid: song.grid, made: song.made || null, sources: usedSources(song).map(s => ({ id: s.id, name: s.name, ext: s.ext, bpm: s.bpm || 0 })) });

export async function saveProject(song) {
  const { zipSync, strToU8 } = await fflate(), files = { 'project.json': [strToU8(JSON.stringify(songJson(song))), { level: 6 }] };
  // Audio that is already packed doesn't get smaller; plain WAV does a little
  for (const s of usedSources(song)) files[`audio/${s.id}.${s.ext}`] = [s.bytes, { level: s.ext === 'wav' ? 1 : 0 }];
  return zipSync(files);
}
export const isProject = bytes => bytes[0] === 0x50 && bytes[1] === 0x4b;

export async function openProject(bytes) {
  const { unzipSync, strFromU8 } = await fflate(), files = unzipSync(bytes); if (!files['project.json']) throw new Error('project.json');
  const data = JSON.parse(strFromU8(files['project.json'])); if (data.app !== 'musicstudio') throw new Error('app');
  return songFrom(data, s => files[`audio/${s.id}.${s.ext}`]);
}
/** Builds a song from saved data. Everything is brought into a known shape, so an odd file can't break the editor. */
export async function songFrom(data, bytesOf) {
  const num = (v, d, lo = -1e6, hi = 1e6) => (Number.isFinite(v) ? clamp(v, lo, hi) : d), song = new Song(String(data.name || 'Song')); let missing = 0;
  song.bpm = num(data.bpm, 100, 30, 300); song.sig = Array.isArray(data.sig) ? [num(data.sig[0], 4, 1, 16), [2, 4, 8, 16].includes(data.sig[1]) ? data.sig[1] : 4] : [4, 4]; song.swing = num(data.swing, 0, 0, 100);
  song.key = { root: num(data.key?.root, 9, 0, 11), mode: data.key?.mode === 'major' ? 'major' : 'minor' }; if (Array.isArray(data.chords) && data.chords.length) song.chords = data.chords.map(d => num(d, 0, 0, 6)); song.grid = data.grid ?? 'auto'; song.made = data.made || null;
  for (const s of data.sources || []) { const b = bytesOf(s); if (!b) { missing++; continue; } try { song.sources.set(s.id, { ...s, bytes: b, buffer: await decodeAudio(b, audioContext().sampleRate) }); } catch { missing++; } }
  for (const x of data.tracks || []) { const kind = ['inst', 'drums', 'audio'].includes(x.kind) ? x.kind : 'inst', tr = song.addTrack({ ...x, kind, fx: {} }); tr.id = String(x.id); tr.fx = mergeFx(); for (const k of Object.keys(tr.fx)) Object.assign(tr.fx[k], x.fx?.[k]); tr.auto = { vol: [], pan: [], filter: [], ...x.auto }; tr.vol = num(x.vol, 0, -60, 6); tr.pan = num(x.pan, 0, -1, 1); if (tr.sample && !song.sources.has(tr.sample.sourceId)) tr.sample = null; for (const [k, p] of Object.entries(tr.pads || {})) if (!song.sources.has(p.sourceId)) delete tr.pads[k]; }
  const ids = new Set(song.tracks.map(tr => tr.id));
  for (const c of data.clips || []) if (ids.has(c.trackId) && (c.type === 'notes' ? Array.isArray(c.notes) : song.sources.has(c.sourceId))) { c.start = num(c.start, 0, 0); c.len = num(c.len, 4, .01); c.size = num(c.size, c.len, .01); c.off = num(c.off, 0, 0); song.clips.push(c); }
  song.sections = (data.sections || []).filter(s => Number.isFinite(s.start) && s.len > 0); song.master = { ...MASTER_DEFAULTS, ...data.master }; song.loop = { on: false, s: 0, e: 0, ...data.loop }; song.meta = { title: '', artist: '', ...data.meta }; song.trackId = ids.has(data.trackId) ? data.trackId : song.tracks[0]?.id || null; song.sel = []; song.dirty = false; song.missing = missing;
  return song;
}

// ─── Safety copy in the browser ───────────────────────────────────────────────

let db = null;
const open = () => (db ||= new Promise((res, rej) => { const r = indexedDB.open('musicstudio-safety', 1); r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('audio', { keyPath: 'key' }); }; r.onsuccess = () => res(r.result); r.onerror = () => { db = null; rej(r.error); }; }));
const run = async (stores, mode, fn) => { const d = await open(); return new Promise((res, rej) => { const tx = d.transaction(stores, mode); const q = fn(...stores.map(s => tx.objectStore(s))); tx.oncomplete = () => res(q?.result); tx.onerror = tx.onabort = () => rej(tx.error); }); };
const held = new Map();   // songs open in this window: other windows don't offer to restore them
const lockName = id => `musicstudio:${id}`;
export const safety = {
  hold(id) { navigator.locks?.request(lockName(id), () => new Promise(r => held.set(id, r))).catch(() => {}); },
  release(id) { held.get(id)?.(); held.delete(id); },
  async keep(song, thumb) {
    const have = new Set((await run(['audio'], 'readonly', a => a.getAllKeys())) || []), used = usedSources(song);
    await run(['songs', 'audio'], 'readwrite', (s, a) => { for (const x of used) { const key = `${song.id}/${x.id}`; if (!have.has(key)) a.put({ key, bytes: x.bytes }); } s.put({ id: song.id, date: Date.now(), name: song.name, end: song.end * song.spb, thumb, data: songJson(song) }); });
  },
  async list() { try { const locks = new Set(((await navigator.locks?.query())?.held || []).map(l => l.name)); return ((await run(['songs'], 'readonly', s => s.getAll())) || []).filter(x => !locks.has(lockName(x.id))).sort((a, b) => b.date - a.date); } catch { return []; } },
  async drop(id) { try { const keys = await run(['audio'], 'readonly', a => a.getAllKeys()); await run(['songs', 'audio'], 'readwrite', (s, a) => { s.delete(id); for (const k of keys) if (k.startsWith(`${id}/`)) a.delete(k); }); } catch { /* private window */ } },
  async load(rec) { const all = (await run(['audio'], 'readonly', a => a.getAll(IDBKeyRange.bound(`${rec.id}/`, `${rec.id}/\uffff`)))) || [], by = new Map(all.map(x => [x.key.split('/')[1], x.bytes])); const song = await songFrom(rec.data, s => by.get(s.id)); song.id = rec.id; song.dirty = true; return song; },
};

// ─── Import ───────────────────────────────────────────────────────────────────

/** Reads an audio (or video) file into a source and finds its tempo. */
export async function readAudio(file, { tempo = true } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer()), buffer = await decodeAudio(bytes, audioContext().sampleRate);
  // Videos keep only their sound, so the project stays small
  const ext = (file.name.split('.').pop() || 'wav').toLowerCase(), video = /^video\//.test(file.type) || ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi'].includes(ext), chs = video ? [0, 1].slice(0, buffer.numberOfChannels).map(c => buffer.getChannelData(c)) : null;
  return { id: uid('a'), name: stem(file.name), buffer, bytes: video ? encodeWav(chs, buffer.sampleRate) : bytes, ext: video ? 'wav' : ext, bpm: tempo && buffer.duration > 1.5 && buffer.duration < 900 ? await findBpm(buffer) : 0 };
}
export { isMediaFile, isMidiFile, detectFormat };

/** Adds the tracks of a MIDI file. In an empty song tempo and time signature come along. */
export function importMidi(song, bytes, { fresh = false, names = s => s } = {}) {
  const m = smfToSong(parseSMF(bytes), { uid }), k = 1 / m.ppq; if (fresh) { const ts = m.timeSignatures?.[0]; if (ts) song.sig = [ts.num, ts.den]; song.setTempo(m.tempoMap?.[0]?.bpm || 120); if (m.name) song.meta.title = m.name; }
  let n = 0;
  for (const x of m.tracks) {
    if (!x.notes.length) continue; const drums = x.channel === DRUM_CH, inst = instrumentForGM(x.program || 0), tr = song.addTrack({ kind: drums ? 'drums' : 'inst', name: x.name || (drums ? names('Drums') : names(instrumentById(inst).name)), inst, pan: clamp(((x.pan ?? 64) - 64) / 63, -1, 1) });
    tr.vol = clamp(tr.vol + ((x.volume ?? 100) - 100) / 6, -30, 3);
    const bar = song.beatsPerBar, first = Math.floor(Math.min(...x.notes.map(q => q.startTick)) * k / bar) * bar, end = Math.ceil(Math.max(...x.notes.map(q => (q.startTick + q.durationTick))) * k / bar - .02) * bar;
    const c = song.addNoteClip(tr.id, first, { len: Math.max(bar, end - first), name: tr.name, notes: x.notes.map(q => ({ b: q.startTick * k - first, d: q.durationTick * k, p: drums ? nearestPad(q.pitch) : q.pitch, v: q.velocity })) }); c.loop = false; n++;
  }
  return n;
}

// ─── Export ───────────────────────────────────────────────────────────────────

/** The notes as a standard MIDI file: one track per instrument, drums on channel 10. */
export function exportMidi(song) {
  const ppq = 480; let ch = 0;
  const tracks = song.tracks.filter(tr => tr.kind !== 'audio').map(tr => {
    const drums = tr.kind === 'drums'; if (!drums && ch === DRUM_CH) ch++; const channel = drums ? DRUM_CH : ch++ % 16;
    const oct = (tr.sound?.octave || 0) * 12, notes = song.clips.filter(c => c.trackId === tr.id && c.notes && !c.mute).flatMap(c => clipNotes(c, drums)).map(n => { const b = swingBeat(n.b, song.swing); return { id: uid('n'), pitch: clamp(n.p + (drums ? 0 : oct), 0, 127), startTick: Math.round(b * ppq), durationTick: Math.max(1, Math.round((swingBeat(n.b + n.d, song.swing) - b) * ppq)), velocity: n.v }; }).sort((a, b) => a.startTick - b.startTick);
    return { id: tr.id, name: tr.name, channel, program: drums ? 0 : instrumentById(tr.inst).gm || 0, volume: clamp(Math.round(100 + tr.vol * 2), 1, 127), pan: clamp(Math.round(64 + tr.pan * 63), 0, 127), notes, cc: tr.auto.vol.length ? Array.from({ length: Math.ceil(song.end) + 1 }, (_, b) => ({ tick: b * ppq, controller: 11, value: Math.round(laneValue(tr.auto.vol, b, 1) * 127) })) : [], events: [] };
  }).filter(x => x.notes.length);
  if (!tracks.length) return null;
  return writeSMF({ name: song.meta.title || song.name, ppq, format: 1, tempoMap: [{ tick: 0, bpm: song.bpm }], timeSignatures: [{ tick: 0, num: song.sig[0], den: song.sig[1] }], tracks }, { format: 1 });
}

export const metaOf = song => ({ title: song.meta.title || song.name, artist: song.meta.artist || '', album: '', year: '', genre: '', bpm: song.bpm });

/** o: { format: wav|flac|mp3|m4a, bits, kbps, sampleRate, range: song|loop }. Returns the finished bytes. */
export async function exportAudio(song, o, onProgress) {
  const [from, to] = o.range === 'loop' && song.loop.e > song.loop.s ? [song.loop.s, song.loop.e] : [0, song.end], len = o.format === 'wav' ? .97 : .75;
  const buf = await renderSong(song, { from, to, sampleRate: o.sampleRate || 44100, tail: o.range === 'loop' ? 0 : 6, onProgress: v => onProgress?.(v * len) }), out = finish(buf, { minSec: o.range === 'loop' ? buf.duration : 0 });
  return { bytes: await pack(out, o, metaOf(song), v => onProgress?.(len + v * (1 - len))), ...out };
}
const pack = async (out, o, meta, onProgress) => {
  if (o.format === 'm4a') return (await import('../../audio/js/ops.js')).encodeCompressed(out.channels, out.sampleRate, { format: 'm4a', kbps: o.kbps || 256, meta, onProgress });
  if (o.format === 'flac') return (await import('../../audio/js/ops.js')).process('flac', out.channels, out.sampleRate, { bits: o.bits || 24, tags: { TITLE: meta.title, ARTIST: meta.artist } }, onProgress);
  return o.format === 'mp3' ? encodeMp3(out.channels, out.sampleRate, { kbps: o.kbps || 256, meta, onProgress }) : encodeWav(out.channels, out.sampleRate, { bits: o.bits || 16, meta, dither: true });
};

/** Every track as its own file, all the same length, in one ZIP. The finishing chain is left out. */
export async function exportTracks(song, o, onProgress) {
  const list = song.tracks.filter(tr => audible(song, tr) && song.clips.some(c => c.trackId === tr.id && !c.mute)), files = {}, { zipSync } = await fflate(), master = song.master; let k = 0; const used = new Map(); if (!list.length) return null;
  for (const tr of list) {
    const bare = Object.assign(Object.create(Object.getPrototypeOf(song)), { ...song, master: { ...master, vol: 0, style: 'off' } });
    const buf = await renderSong(bare, { sampleRate: o.sampleRate || 44100, tail: 4, only: new Set([tr.id]), onProgress: v => onProgress?.((k + v) / list.length) }), chs = [buf.getChannelData(0), buf.getChannelData(1)]; let peak = 0; for (const x of chs) for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i])); if (peak > .99) for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= .99 / peak;
    const base = safeName(`${String(++k).padStart(2, '0')} ${tr.name}`), n = used.get(base) || 0; used.set(base, n + 1);
    files[`${base}${n ? ` ${n + 1}` : ''}.${o.format || 'wav'}`] = [await pack({ channels: chs, sampleRate: buf.sampleRate }, { ...o, format: o.format || 'wav', bits: o.bits || 24 }, { ...metaOf(song), title: tr.name }), { level: 0 }];
  }
  return { bytes: zipSync(files), count: list.length };
}
