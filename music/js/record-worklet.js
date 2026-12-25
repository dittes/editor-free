// record-worklet.js
// Hands the microphone's samples to the page untouched, with the time each piece began.

class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.parts = []; this.n = 0; this.at = 0; this.on = true; this.port.onmessage = () => { this.flush(); this.on = false; }; }
  flush() {
    if (!this.n) return;
    const chs = this.parts[0].map((_, c) => { const x = new Float32Array(this.n); let p = 0; for (const b of this.parts) { x.set(b[c] || b[0], p); p += b[0].length; } return x; });
    this.port.postMessage({ at: this.at, chs }, chs.map(x => x.buffer)); this.parts = []; this.n = 0;
  }
  process(inputs) {
    const inp = inputs[0];
    if (inp.length) { if (this.parts.length && this.parts[0].length !== inp.length) this.flush(); if (!this.n) this.at = currentTime; this.parts.push(inp.map(x => x.slice())); this.n += inp[0].length; if (this.n >= 2048) this.flush(); }
    return this.on;
  }
}
registerProcessor('capture', Capture);
