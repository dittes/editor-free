// ops.js
// Pure MIDI operations: the Standard MIDI File (SMF type 0 and 1) reader and
// writer, General MIDI names, note names, scales, quantize/humanize/transpose
// helpers and a 16-bit PCM WAV encoder. Bytes and plain objects in, bytes and
// plain objects out; nothing here touches the DOM.

// ─── General MIDI ─────────────────────────────────────────────────────────────

export const GM_FAMILIES = [
  'Piano', 'Chromatic percussion', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass',
  'Reed', 'Pipe', 'Synth lead', 'Synth pad', 'Synth effects', 'Ethnic', 'Percussive', 'Sound effects',
];

// The 128 General MIDI program names. They are standard names, shown untranslated like in most DAWs.
export const GM_PROGRAMS = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet',
  'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
  'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
  'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics',
  'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
  'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
  'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
  'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
  'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
  'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)', 'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
  'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)', 'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
  'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)', 'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
  'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai',
  'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot',
];

// General MIDI percussion key map (channel 10), keys 27–87.
export const GM_DRUMS = {
  27: 'High Q', 28: 'Slap', 29: 'Scratch Push', 30: 'Scratch Pull', 31: 'Sticks', 32: 'Square Click', 33: 'Metronome Click', 34: 'Metronome Bell',
  35: 'Acoustic Bass Drum', 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap', 40: 'Electric Snare',
  41: 'Low Floor Tom', 42: 'Closed Hi-Hat', 43: 'High Floor Tom', 44: 'Pedal Hi-Hat', 45: 'Low Tom', 46: 'Open Hi-Hat',
  47: 'Low-Mid Tom', 48: 'Hi-Mid Tom', 49: 'Crash Cymbal 1', 50: 'High Tom', 51: 'Ride Cymbal 1', 52: 'Chinese Cymbal',
  53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal', 56: 'Cowbell', 57: 'Crash Cymbal 2', 58: 'Vibraslap',
  59: 'Ride Cymbal 2', 60: 'Hi Bongo', 61: 'Low Bongo', 62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga',
  65: 'High Timbale', 66: 'Low Timbale', 67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa', 70: 'Maracas',
  71: 'Short Whistle', 72: 'Long Whistle', 73: 'Short Guiro', 74: 'Long Guiro', 75: 'Claves', 76: 'Hi Wood Block',
  77: 'Low Wood Block', 78: 'Mute Cuica', 79: 'Open Cuica', 80: 'Mute Triangle', 81: 'Open Triangle', 82: 'Shaker',
  83: 'Jingle Bell', 84: 'Belltree', 85: 'Castanets', 86: 'Mute Surdo', 87: 'Open Surdo',
};
export const DRUM_CH = 9;          // channel 10, counted from 0
export const isDrumTrack = tr => tr?.channel === DRUM_CH;

// ─── Note names, time and scales ──────────────────────────────────────────────

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const BLACK = new Set([1, 3, 6, 8, 10]);
export const isBlack = p => BLACK.has(((p % 12) + 12) % 12);
/** Scientific pitch notation with middle C (60) = C4. */
export const noteName = p => `${NAMES[((p % 12) + 12) % 12]}${Math.floor(p / 12) - 1}`;
export const PITCH_CLASSES = NAMES;
export function parseNote(s) {
  s = String(s).trim();
  if (/^\d+$/.test(s)) { const n = +s; return n >= 0 && n <= 127 ? n : NaN; }
  const m = /^([A-Ga-g])([#♯b♭]?)(-?\d+)$/.exec(s);
  if (!m) return NaN;
  let pc = NAMES.indexOf(m[1].toUpperCase());
  if (m[2] === '#' || m[2] === '♯') pc++;
  if (m[2] === 'b' || m[2] === '♭') pc--;
  const n = (+m[3] + 1) * 12 + pc;
  return n >= 0 && n <= 127 ? n : NaN;
}

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  minorPentatonic: [0, 3, 5, 7, 10],
};
export function inScale(pitch, root, scale) {
  const s = SCALES[scale];
  if (!s) return true;
  return s.includes((((pitch - root) % 12) + 12) % 12);
}

export const CHORDS = {
  maj: [0, 4, 7], min: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6], aug: [0, 4, 8], add9: [0, 4, 7, 14],
};

/** Grid size in ticks for a snap name such as '1/16' or '1/8T'. 0 = off. */
export function gridTicks(snap, ppq) {
  if (!snap || snap === 'off') return 0;
  const m = /^1\/(\d+)(T?)$/.exec(snap);
  if (!m) return 0;
  const t = (ppq * 4) / +m[1];
  return Math.max(1, Math.round(m[2] ? (t * 2) / 3 : t));
}

// ─── Variable-length quantities ───────────────────────────────────────────────

export function writeVLQ(n) {
  n = Math.max(0, Math.floor(n));
  if (n > 0x0fffffff) throw new Error('Delta time too large');
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

export function readVLQ(bytes, pos) {
  let n = 0, b, i = 0;
  do {
    if (pos >= bytes.length) throw new Error('Unexpected end of track');
    b = bytes[pos++];
    n = (n << 7) | (b & 0x7f);
    if (++i > 4) throw new Error('Invalid variable-length number');
  } while (b & 0x80);
  return [n, pos];
}

// ─── SMF reader ───────────────────────────────────────────────────────────────

const str4 = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
const u32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
const u16 = (b, p) => (b[p] << 8) | b[p + 1];
const latin1 = arr => { try { return new TextDecoder('utf-8', { fatal: true }).decode(arr); } catch { return String.fromCharCode(...arr); } };

export function isMidiFile(bytes) {
  if (bytes.length < 14) return false;
  if (str4(bytes, 0) === 'MThd') return true;
  return str4(bytes, 0) === 'RIFF' && str4(bytes, 8) === 'RMID';
}

/**
 * Parse SMF bytes into { format, ppq, tracks: [{ events: [{tick, type, ...}] }] }.
 * Event types: noteOn, noteOff, cc, program, pitchBend, aftertouch, channelPressure,
 * tempo (µs per quarter), timeSig, keySig, trackName, text, endOfTrack, sysex.
 */
export function parseSMF(input) {
  let bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  // RIFF-wrapped MIDI (.rmi): the SMF sits in the "data" chunk
  if (str4(bytes, 0) === 'RIFF' && str4(bytes, 8) === 'RMID') {
    let p = 12;
    while (p + 8 <= bytes.length) {
      const id = str4(bytes, p), len = bytes[p + 4] | (bytes[p + 5] << 8) | (bytes[p + 6] << 16) | (bytes[p + 7] << 24);
      if (id === 'data') { bytes = bytes.subarray(p + 8, p + 8 + len); break; }
      p += 8 + len + (len & 1);
    }
  }
  if (bytes.length < 14 || str4(bytes, 0) !== 'MThd') throw new Error('Not a MIDI file (no MThd header)');
  const hlen = u32(bytes, 4);
  const format = u16(bytes, 8);
  const ntrk = u16(bytes, 10);
  const div = u16(bytes, 12);
  if (format > 2) throw new Error(`Unsupported MIDI format ${format}`);
  let ppq = div, smpte = null;
  if (div & 0x8000) {
    // SMPTE timing: frames per second × ticks per frame = ticks per second
    const fps = 256 - (div >> 8), tpf = div & 0xff;
    smpte = fps * tpf;
    ppq = smpte / 2;                 // at 120 bpm, one quarter = 0.5 s
  }
  let pos = 8 + hlen;
  const tracks = [];
  while (pos + 8 <= bytes.length && tracks.length < Math.max(ntrk, 1) + 64) {
    const id = str4(bytes, pos), len = u32(bytes, pos + 4);
    pos += 8;
    const end = Math.min(bytes.length, pos + len);
    if (id !== 'MTrk') { pos = end; continue; }
    tracks.push({ events: parseTrack(bytes, pos, end) });
    pos = end;
  }
  if (!tracks.length) throw new Error('The MIDI file has no tracks');
  return { format, ppq: Math.max(1, Math.round(ppq)), tracks, smpte };
}

function parseTrack(b, pos, end) {
  const events = [];
  let tick = 0, status = 0;
  while (pos < end) {
    let delta;
    [delta, pos] = readVLQ(b, pos);
    tick += delta;
    if (pos >= end) break;
    let s = b[pos];
    if (s & 0x80) { pos++; if (s < 0xf0) status = s; else if (s < 0xf8) status = 0; } // sysex/meta cancel running status
    else {
      if (!status) throw new Error('Running status without a previous status byte');
      s = status;
    }
    if (s === 0xff) {
      const type = b[pos++];
      let len; [len, pos] = readVLQ(b, pos);
      const d = b.subarray(pos, pos + len);
      pos += len;
      if (type === 0x51 && len >= 3) events.push({ tick, type: 'tempo', usPerQuarter: (d[0] << 16) | (d[1] << 8) | d[2] });
      else if (type === 0x58 && len >= 2) events.push({ tick, type: 'timeSig', num: d[0], den: 2 ** d[1] });
      else if (type === 0x59 && len >= 2) events.push({ tick, type: 'keySig', sf: (d[0] << 24) >> 24, minor: d[1] });
      else if (type === 0x03) events.push({ tick, type: 'trackName', text: latin1(d) });
      else if (type === 0x04) events.push({ tick, type: 'instrumentName', text: latin1(d) });
      else if (type >= 0x01 && type <= 0x07) events.push({ tick, type: 'text', meta: type, text: latin1(d) });
      else if (type === 0x2f) { events.push({ tick, type: 'endOfTrack' }); break; }
      continue;
    }
    if (s === 0xf0 || s === 0xf7) {
      let len; [len, pos] = readVLQ(b, pos);
      events.push({ tick, type: 'sysex', data: Array.from(b.subarray(pos, pos + len)) });
      pos += len;
      continue;
    }
    if (s >= 0xf8) continue;            // real-time bytes carry no data
    if (s >= 0xf1) { pos += s === 0xf2 ? 2 : s === 0xf1 || s === 0xf3 ? 1 : 0; continue; }
    const kind = s & 0xf0, ch = s & 0x0f;
    const d1 = b[pos++] & 0x7f;
    const two = kind !== 0xc0 && kind !== 0xd0;
    const d2 = two ? b[pos++] & 0x7f : 0;
    if (kind === 0x90 && d2 > 0) events.push({ tick, type: 'noteOn', ch, pitch: d1, vel: d2 });
    else if (kind === 0x80 || kind === 0x90) events.push({ tick, type: 'noteOff', ch, pitch: d1, vel: d2 });
    else if (kind === 0xb0) events.push({ tick, type: 'cc', ch, controller: d1, value: d2 });
    else if (kind === 0xc0) events.push({ tick, type: 'program', ch, program: d1 });
    else if (kind === 0xe0) events.push({ tick, type: 'pitchBend', ch, value: ((d2 << 7) | d1) - 8192 });
    else if (kind === 0xa0) events.push({ tick, type: 'aftertouch', ch, pitch: d1, value: d2 });
    else if (kind === 0xd0) events.push({ tick, type: 'channelPressure', ch, value: d1 });
  }
  return events;
}

/**
 * Turn parsed SMF data into the editor's model: tempo map, time signatures and
 * one track per (MTrk, channel) pair, with note-on/off paired into notes.
 */
export function smfToSong(smf, { uid = defaultUid } = {}) {
  const tempoMap = [], timeSignatures = [];
  const out = [];
  let songName = '';
  smf.tracks.forEach((trk, ti) => {
    let name = '';
    const byCh = new Map();
    const chan = ch => {
      if (!byCh.has(ch)) byCh.set(ch, { notes: [], cc: [], events: [], program: null, volume: null, pan: null, open: new Map(), first: Infinity });
      return byCh.get(ch);
    };
    for (const e of trk.events) {
      if (e.type === 'tempo') tempoMap.push({ tick: e.tick, bpm: round3(60e6 / e.usPerQuarter) });
      else if (e.type === 'timeSig') timeSignatures.push({ tick: e.tick, num: e.num, den: e.den });
      else if (e.type === 'trackName' && !name) name = e.text.trim();
      else if (e.type === 'noteOn') {
        const c = chan(e.ch);
        const key = e.pitch;
        if (!c.open.has(key)) c.open.set(key, []);
        c.open.get(key).push({ tick: e.tick, vel: e.vel });
        c.first = Math.min(c.first, e.tick);
      } else if (e.type === 'noteOff') {
        const c = byCh.get(e.ch);
        const q = c?.open.get(e.pitch);
        if (!q?.length) continue;
        const on = q.shift();       // first in, first out for overlapping notes of the same pitch
        c.notes.push({ id: uid('n'), pitch: e.pitch, startTick: on.tick, durationTick: Math.max(1, e.tick - on.tick), velocity: Math.max(1, on.vel) });
      } else if (e.type === 'program') {
        const c = chan(e.ch);
        // The first program is the track's sound; later changes are kept as timed events
        if (c.program === null) c.program = e.program;
        else c.events.push({ tick: e.tick, type: 'program', value: e.program });
      } else if (e.type === 'pitchBend' || e.type === 'channelPressure') {
        chan(e.ch).events.push({ tick: e.tick, type: e.type, value: e.value });
      } else if (e.type === 'aftertouch') {
        chan(e.ch).events.push({ tick: e.tick, type: 'aftertouch', pitch: e.pitch, value: e.value });
      } else if (e.type === 'cc') {
        const c = chan(e.ch);
        // Volume and pan at the start become track settings; the rest stays as controller data
        if (e.controller === 7 && c.volume === null && e.tick <= (c.first === Infinity ? e.tick : c.first)) c.volume = e.value;
        else if (e.controller === 10 && c.pan === null && e.tick <= (c.first === Infinity ? e.tick : c.first)) c.pan = e.value;
        else c.cc.push({ tick: e.tick, controller: e.controller, value: e.value });
      }
    }
    const lastTick = trk.events.length ? trk.events[trk.events.length - 1].tick : 0;
    for (const [ch, c] of byCh) {
      // Close notes that never got a note-off at the end of the track
      for (const [pitch, q] of c.open) for (const on of q) c.notes.push({ id: uid('n'), pitch, startTick: on.tick, durationTick: Math.max(1, lastTick - on.tick || smf.ppq), velocity: on.vel });
      if (!c.notes.length && !c.cc.length && !c.events.length) continue;
      c.notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
      out.push({ ti, ch, name, program: c.program ?? 0, volume: c.volume ?? 100, pan: c.pan ?? 64, notes: c.notes, cc: c.cc, events: c.events });
    }
    if (ti === 0 && !songName && name && !byCh.size) songName = name;
  });
  const multi = new Set(out.map(o => o.ti));
  const tracks = out.map((o, i) => ({
    id: uid('t'),
    name: o.name && out.filter(x => x.ti === o.ti).length === 1 ? o.name
      : o.name ? `${o.name} (${o.ch + 1})`
      : o.ch === DRUM_CH ? 'Drums' : GM_PROGRAMS[o.program],
    channel: o.ch, program: o.program, muted: false, solo: false, volume: o.volume, pan: o.pan,
    color: TRACK_COLORS[i % TRACK_COLORS.length], notes: o.notes, cc: o.cc, events: o.events,
  }));
  dedupeSorted(tempoMap); dedupeSorted(timeSignatures);
  // Before the first tempo event the MIDI default of 120 BPM applies
  if (!tempoMap.length || tempoMap[0].tick > 0) tempoMap.unshift({ tick: 0, bpm: 120 });
  if (!timeSignatures.length || timeSignatures[0].tick > 0) timeSignatures.unshift({ tick: 0, num: 4, den: 4 });
  return { ppq: smf.ppq, format: smf.format === 0 ? 0 : 1, tempoMap, timeSignatures, tracks, name: songName, splitByChannel: multi.size < tracks.length };
}

function dedupeSorted(list) {
  list.sort((a, b) => a.tick - b.tick);
  for (let i = list.length - 1; i > 0; i--) if (list[i].tick === list[i - 1].tick) list.splice(i - 1, 1);
}

const round3 = n => Math.round(n * 1000) / 1000;
let uidN = 0;
function defaultUid(p) { return `${p}${(++uidN).toString(36)}`; }

export const TRACK_COLORS = ['#c026d3', '#2563eb', '#16a34a', '#ea580c', '#0891b2', '#dc2626', '#7c3aed', '#ca8a04', '#db2777', '#059669'];

// ─── SMF writer ───────────────────────────────────────────────────────────────

const metaEv = (tick, type, data) => ({ tick, order: 0, bytes: [0xff, type, ...writeVLQ(data.length), ...data] });
const textBytes = s => Array.from(new TextEncoder().encode(String(s).slice(0, 255)));

function tempoEvents(song) {
  return song.tempoMap.map(t => {
    const us = Math.max(1, Math.min(0xffffff, Math.round(60e6 / t.bpm)));
    return metaEv(t.tick, 0x51, [(us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]);
  });
}
function timeSigEvents(song) {
  return song.timeSignatures.map(s => metaEv(s.tick, 0x58, [s.num, Math.round(Math.log2(s.den)), 24, 8]));
}

/** Channel events of one track. Order at equal ticks: setup, note-off, controllers, note-on. */
function trackEvents(tr) {
  const ch = tr.channel & 0x0f;
  const ev = [];
  if (tr.channel !== DRUM_CH || tr.program) ev.push({ tick: 0, order: 1, bytes: [0xc0 | ch, tr.program & 0x7f] });
  ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 7, clamp7(tr.volume)] });
  ev.push({ tick: 0, order: 1, bytes: [0xb0 | ch, 10, clamp7(tr.pan)] });
  for (const c of tr.cc || []) ev.push({ tick: c.tick, order: 3, bytes: [0xb0 | ch, c.controller & 0x7f, clamp7(c.value)] });
  // Timed events the editor keeps but does not edit: program changes, pitch bend, pressure
  for (const e of tr.events || []) {
    const b = e.type === 'program' ? [0xc0 | ch, clamp7(e.value)]
      : e.type === 'pitchBend' ? (v => [0xe0 | ch, v & 0x7f, (v >> 7) & 0x7f])(Math.max(0, Math.min(16383, Math.round(e.value) + 8192)))
      : e.type === 'channelPressure' ? [0xd0 | ch, clamp7(e.value)]
      : e.type === 'aftertouch' ? [0xa0 | ch, e.pitch & 0x7f, clamp7(e.value)] : null;
    if (b) ev.push({ tick: e.tick, order: 3, bytes: b });
  }
  for (const n of tr.notes) {
    ev.push({ tick: n.startTick, order: 4, bytes: [0x90 | ch, n.pitch & 0x7f, Math.max(1, clamp7(n.velocity))] });
    ev.push({ tick: n.startTick + Math.max(1, n.durationTick), order: 2, bytes: [0x80 | ch, n.pitch & 0x7f, 64] });
  }
  return ev;
}
const clamp7 = v => Math.max(0, Math.min(127, Math.round(v ?? 0)));

function chunk(events) {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const out = [];
  let last = 0, running = 0;
  for (const e of events) {
    out.push(...writeVLQ(e.tick - last));
    last = e.tick;
    const st = e.bytes[0];
    // Running status: drop a repeated channel status byte
    if (st < 0xf0 && st === running) out.push(...e.bytes.slice(1));
    else { out.push(...e.bytes); running = st < 0xf0 ? st : 0; }
  }
  out.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, ...be32(out.length), ...out];
}
const be32 = n => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const be16 = n => [(n >> 8) & 0xff, n & 0xff];

/** Write the song as SMF type 0 (one track) or type 1 (a tempo track plus one track per instrument). */
export function writeSMF(song, { format = song.format ?? 1 } = {}) {
  const tracks = song.tracks.filter(t => t.notes.length || t.cc?.length || t.events?.length || song.tracks.length === 1);
  const chunks = [];
  if (format === 0) {
    const ev = [...tempoEvents(song), ...timeSigEvents(song)];
    if (song.name) ev.unshift(metaEv(0, 0x03, textBytes(song.name)));
    for (const tr of tracks) ev.push(...trackEvents(tr));
    chunks.push(chunk(ev));
  } else {
    const conductor = [...tempoEvents(song), ...timeSigEvents(song)];
    conductor.unshift(metaEv(0, 0x03, textBytes(song.name || 'Tempo')));
    chunks.push(chunk(conductor));
    for (const tr of tracks) chunks.push(chunk([metaEv(0, 0x03, textBytes(tr.name)), ...trackEvents(tr)]));
  }
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, ...be16(format === 0 ? 0 : 1), ...be16(chunks.length), ...be16(song.ppq)];
  const total = head.length + chunks.reduce((s, c) => s + c.length, 0);
  const bytes = new Uint8Array(total);
  bytes.set(head, 0);
  let p = head.length;
  for (const c of chunks) { bytes.set(c, p); p += c.length; }
  return bytes;
}

// ─── Tempo map: ticks ↔ seconds ───────────────────────────────────────────────

/** Build a fast converter for a tempo map. */
export function timeline(tempoMap, ppq) {
  const segs = [];
  let sec = 0;
  const list = [...tempoMap].sort((a, b) => a.tick - b.tick);
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (i > 0) sec += ((t.tick - list[i - 1].tick) / ppq) * (60 / list[i - 1].bpm);
    segs.push({ tick: t.tick, sec, spt: 60 / t.bpm / ppq });
  }
  const toSec = tick => {
    let s = segs[0];
    for (let i = 1; i < segs.length && segs[i].tick <= tick; i++) s = segs[i];
    return s.sec + (tick - s.tick) * s.spt;
  };
  const toTick = sec => {
    let s = segs[0];
    for (let i = 1; i < segs.length && segs[i].sec <= sec; i++) s = segs[i];
    return s.tick + (sec - s.sec) / s.spt;
  };
  return { toSec, toTick, bpmAt: tick => 60 / (segs.filter(s => s.tick <= tick).pop() || segs[0]).spt / ppq };
}

// ─── Bars and beats ───────────────────────────────────────────────────────────

/** Bar lines with their signature: [{ tick, bar (1-based), num, den, ticksPerBeat, ticksPerBar }] up to endTick. */
export function bars(timeSignatures, ppq, endTick) {
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  const out = [];
  let bar = 1;
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    const tpb = (ppq * 4) / s.den, tpbar = tpb * s.num;
    const stop = i + 1 < sigs.length ? sigs[i + 1].tick : endTick + tpbar;
    for (let t = s.tick; t < stop && (t <= endTick || !out.length); t += tpbar) out.push({ tick: t, bar: bar++, num: s.num, den: s.den, ticksPerBeat: tpb, ticksPerBar: tpbar });
  }
  return out;
}

/** "Bar:Beat:Tick" for a tick position (all 1-based except ticks). */
export function toBBT(tick, timeSignatures, ppq) {
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  let bar = 1;
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    const tpb = (ppq * 4) / s.den, tpbar = tpb * s.num;
    const next = i + 1 < sigs.length ? sigs[i + 1].tick : Infinity;
    if (tick < next) {
      const rel = tick - s.tick;
      const b = Math.floor(rel / tpbar);
      const inBar = rel - b * tpbar;
      const beat = Math.floor(inBar / tpb);
      return { bar: bar + b, beat: beat + 1, tick: Math.round(inBar - beat * tpb) };
    }
    bar += Math.ceil((next - s.tick) / tpbar);
  }
  return { bar: 1, beat: 1, tick: 0 };
}
export const fmtBBT = (tick, sigs, ppq) => { const b = toBBT(tick, sigs, ppq); return `${b.bar}:${b.beat}:${String(b.tick).padStart(3, '0')}`; };

export function fromBBT(text, timeSignatures, ppq) {
  const m = /^\s*(\d+)\s*(?:[:.]\s*(\d+)\s*(?:[:.]\s*(\d+))?)?\s*$/.exec(text);
  if (!m) return NaN;
  const [bar, beat = 1, tk = 0] = [+m[1], +(m[2] || 1), +(m[3] || 0)];
  if (bar < 1 || beat < 1) return NaN;
  const sigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  let b = 1;
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    const tpb = (ppq * 4) / s.den, tpbar = tpb * s.num;
    const next = i + 1 < sigs.length ? sigs[i + 1].tick : Infinity;
    const barsHere = next === Infinity ? Infinity : Math.ceil((next - s.tick) / tpbar);
    if (bar < b + barsHere) return Math.round(s.tick + (bar - b) * tpbar + (beat - 1) * tpb + tk);
    b += barsHere;
  }
  return NaN;
}

/** Length in ticks shown as beats, e.g. "1 + 1/2" quarter notes; used in the inspector. */
export function parseLength(text, ppq) {
  const s = String(text).trim();
  if (/^\d+$/.test(s)) return +s;                            // plain ticks
  const m = /^1\/(\d+)(\.?)(T?)$/.exec(s);                    // note value: 1/4, 1/8., 1/16T
  if (m) { let t = (ppq * 4) / +m[1]; if (m[2]) t *= 1.5; if (m[3]) t = (t * 2) / 3; return Math.round(t); }
  return NaN;
}

// ─── Note transforms (pure; return new arrays) ────────────────────────────────

/** Snap note starts (and optionally ends) to the grid with a strength from 0 to 1. */
export function quantize(notes, grid, { strength = 1, ends = false, swing = 0 } = {}) {
  if (!grid) return notes.map(n => ({ ...n }));
  return notes.map(n => {
    let target = Math.round(n.startTick / grid) * grid;
    // Swing pushes every second grid step later
    if (swing && Math.round(target / grid) % 2 === 1) target += Math.round(grid * swing * 0.5);
    const start = Math.max(0, Math.round(n.startTick + (target - n.startTick) * strength));
    let dur = n.durationTick;
    if (ends) {
      const endT = Math.max(start + grid, Math.round((n.startTick + n.durationTick) / grid) * grid);
      dur = Math.max(1, Math.round(n.durationTick + (endT - start - n.durationTick) * strength));
    }
    return { ...n, startTick: start, durationTick: dur };
  });
}

/** Seeded random numbers so humanize can be previewed and repeated. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

/** Add natural variation: timing ± timingTicks, velocity ± velocity, lengths ± lengthPct. */
export function humanize(notes, { timing = 10, velocity = 8, length = 0, seed = 7 } = {}) {
  const r = rng(seed);
  const g = () => (r() + r() + r() - 1.5) / 1.5;       // roughly normal in −1…1
  return notes.map(n => ({
    ...n,
    startTick: Math.max(0, Math.round(n.startTick + g() * timing)),
    velocity: Math.max(1, Math.min(127, Math.round(n.velocity + g() * velocity))),
    durationTick: Math.max(1, Math.round(n.durationTick * (1 + (g() * length) / 100))),
  }));
}

export function transpose(notes, semis) {
  return notes.map(n => ({ ...n, pitch: Math.max(0, Math.min(127, n.pitch + semis)) }));
}

/** Move every note to the nearest pitch of the scale. */
export function snapToScale(notes, root, scale) {
  return notes.map(n => {
    for (let d = 0; d < 12; d++) {
      if (inScale(n.pitch - d, root, scale)) return { ...n, pitch: Math.max(0, n.pitch - d) };
      if (inScale(n.pitch + d, root, scale)) return { ...n, pitch: Math.min(127, n.pitch + d) };
    }
    return { ...n };
  });
}

// ─── WAV ──────────────────────────────────────────────────────────────────────

/** Encode channel data (Float32Array per channel) as 16-bit PCM WAV. */
export function encodeWav(channels, sampleRate) {
  const nch = channels.length, len = channels[0].length;
  const block = nch * 2, dataLen = len * block;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const w = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + dataLen, true); w(8, 'WAVE');
  w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * block, true); v.setUint16(32, block, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, dataLen, true);
  let p = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      v.setInt16(p, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
      p += 2;
    }
  }
  return new Uint8Array(buf);
}

/** Peak (0…1) over all channels. */
export function peakOf(channels) {
  let m = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > m) m = a; }
  return m;
}
