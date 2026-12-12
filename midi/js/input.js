// input.js
// Live note input: a MIDI keyboard through the Web MIDI API (when the browser
// has it) and the computer keyboard as a piano (A W S E D F T G Y H U J K O L P).
// Both call onNote(pitch, velocity) / onNote(pitch, 0) for note-off.

import { state, emit } from './store.js';

// Two rows like a piano: white keys on A S D F G H J K L ;  black keys on W E T Y U O P
const QWERTY = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17 };

export class NoteInput {
  constructor(onNote) {
    this.onNote = onNote;
    this.down = new Map();        // code -> pitch
    this.midi = null;
    this.inputs = [];
    this.lastError = null;
  }

  static get midiSupported() { return typeof navigator.requestMIDIAccess === 'function'; }

  /** Handle a keydown while the computer-keyboard piano is on. Returns true when used. */
  keydown(e) {
    if (!state.qwerty || e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = state.opts.keyboard;
    if (e.code === 'KeyZ') { if (!e.repeat) { k.octave = Math.max(0, k.octave - 1); emit('kbdoctave', k.octave); } return true; }
    if (e.code === 'KeyX') { if (!e.repeat) { k.octave = Math.min(8, k.octave + 1); emit('kbdoctave', k.octave); } return true; }
    if (e.code === 'KeyC') { if (!e.repeat) { k.velocity = Math.max(20, k.velocity - 20); emit('kbdoctave', k.octave); } return true; }
    if (e.code === 'KeyV') { if (!e.repeat) { k.velocity = Math.min(127, k.velocity + 20); emit('kbdoctave', k.octave); } return true; }
    if (!(e.code in QWERTY)) return false;
    if (e.repeat || this.down.has(e.code)) return true;
    const pitch = Math.max(0, Math.min(127, (k.octave + 1) * 12 + QWERTY[e.code]));
    this.down.set(e.code, pitch);
    this.onNote(pitch, k.velocity, 'qwerty');
    return true;
  }

  keyup(e) {
    const pitch = this.down.get(e.code);
    if (pitch === undefined) return false;
    this.down.delete(e.code);
    this.onNote(pitch, 0, 'qwerty');
    return true;
  }

  releaseAll() { for (const [code, pitch] of this.down) { this.onNote(pitch, 0, 'qwerty'); this.down.delete(code); } }

  /** Ask for MIDI access and listen to every input. Resolves to the device names. */
  async connectMidi() {
    if (!NoteInput.midiSupported) throw new Error('unsupported');
    if (!this.midi) {
      this.midi = await navigator.requestMIDIAccess({ sysex: false });
      this.midi.onstatechange = () => { this.bind(); emit('mididevices', this.names); };
    }
    this.bind();
    emit('mididevices', this.names);
    return this.names;
  }

  bind() {
    this.inputs = [...this.midi.inputs.values()];
    for (const inp of this.inputs) inp.onmidimessage = m => this.message(m.data);
  }

  get names() { return this.inputs.filter(i => i.state !== 'disconnected').map(i => i.name || 'MIDI'); }

  message(d) {
    const st = d[0] & 0xf0;
    if (st === 0x90 && d[2] > 0) this.onNote(d[1], d[2], 'midi');
    else if (st === 0x80 || (st === 0x90 && d[2] === 0)) this.onNote(d[1], 0, 'midi');
    else if (st === 0xb0) emit('midicc', { controller: d[1], value: d[2] });
  }
}
