// sound-spans.js
// Where a recording's sound has holes. When a computer is busy, the browser's recorder drops pieces of sound and
// notes it only in the time of the next piece. Decoders join the pieces, so everything after a hole would play too
// early and run ahead of the picture. Used by Screen Recorder and Video Studio.

export const SLACK = 0.008;   // times are rounded and holes are 10 ms or more; smaller differences are not holes

/** How long an Opus packet plays, in seconds (RFC 6716, section 3.1). WebM does not store it. */
function opusLength(data) {
  const kind = data[0] >> 3, code = data[0] & 3;
  const frame = kind < 12 ? [10, 20, 40, 60][kind & 3] : kind < 16 ? [10, 20][kind & 1] : [2.5, 5, 10, 20][kind & 3];
  return frame * (code === 0 ? 1 : code < 3 ? 2 : data[1] & 63) / 1000;
}

/** mb: Mediabunny; track: an Opus track of it. When every piece of sound starts, and how long a piece is, in seconds. */
export async function soundTimes(mb, track) {
  const sink = new mb.EncodedPacketSink(track), times = [], first = await sink.getFirstPacket();
  if (first) for await (const p of sink.packets(undefined, undefined, { metadataOnly: true })) times.push(p.timestamp);
  const step = first ? opusLength(first.data) : 0.02;
  // Small differences are rounding: evened out here, once, so that every place in the file agrees
  for (let i = 1; i < times.length; i++) { const due = times[i - 1] + step; if (times[i] < due + SLACK) times[i] = due; }
  return { times, step };
}

/** The unbroken stretches: [{ start, length }] in seconds; "start" is the time in the file, "length" how much sound there is. */
export function soundSpans({ times, step }) {
  const spans = [];
  let from = 0;
  for (let i = 1; i <= times.length; i++) {
    if (i < times.length && times[i] - times[i - 1] < step + SLACK / 2) continue;
    spans.push({ start: times[from], length: (i - from) * step });
    from = i;
  }
  return spans;
}

/** Decodes an Opus track from "seconds" on: { buffer, timestamp } in order, each with the time it has in the file.
    Every piece goes into the decoder with its number as its time, so holes cannot shift what comes after them. */
export async function * decodeFrom(mb, track, { times, step }, seconds) {
  let first = 0, failed = null, wake = null;
  while (first + 1 < times.length && times[first + 1] <= seconds) first++;
  const out = [], call = () => { wake?.(); wake = null; };
  const decoder = new AudioDecoder({ output: d => { out.push(d); call(); }, error: e => { failed = e; call(); } });
  decoder.ondequeue = call;
  const next = () => { if (failed) throw failed; return new Promise(r => { wake = r; }); };
  function buffer(d) {
    const b = new AudioBuffer({ length: d.numberOfFrames, numberOfChannels: d.numberOfChannels, sampleRate: d.sampleRate });
    for (let c = 0; c < d.numberOfChannels; c++) d.copyTo(b.getChannelData(c), { planeIndex: c, format: 'f32-planar' });
    const pos = d.timestamp / 1e6, i = Math.min(times.length - 1, Math.floor(pos / step + 0.01));
    d.close();
    return i < first ? null : { buffer: b, timestamp: times[i] + pos - i * step };
  }
  try {
    decoder.configure(await track.getDecoderConfig());
    // Opus needs a little of the sound before to start cleanly
    let i = Math.max(0, first - Math.ceil(0.08 / step));
    const sink = new mb.EncodedPacketSink(track);
    for await (const p of sink.packets(await sink.getPacket(times[i] + 0.0005))) {
      decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round(i++ * step * 1e6), duration: Math.round(step * 1e6), data: p.data }));
      while (!out.length && decoder.decodeQueueSize > 8) await next();
      while (out.length) { const b = buffer(out.shift()); if (b) yield b; }
    }
    let flushed = false;
    decoder.flush().then(() => { flushed = true; call(); }, e => { failed ||= e; call(); });
    while (!flushed || out.length) {
      if (!out.length) { await next(); continue; }
      const b = buffer(out.shift());
      if (b) yield b;
    }
  } finally {
    for (const d of out) d.close();
    if (decoder.state !== 'closed') decoder.close();
  }
}

/** A decoded recording whose pieces were joined, with every stretch put back in its place. */
export function spread(buffer, spans) {
  if (!spans.length || (spans.length === 1 && spans[0].start < SLACK)) return buffer;
  const sr = buffer.sampleRate, last = spans.at(-1), n = Math.ceil((last.start + last.length) * sr) + 1;
  const out = new AudioBuffer({ length: n, numberOfChannels: buffer.numberOfChannels, sampleRate: sr });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const from = buffer.getChannelData(c), to = out.getChannelData(c);
    let at = 0;
    for (const s of spans) {
      const piece = from.subarray(Math.round(at * sr), Math.round((at + s.length) * sr)), pos = Math.round(s.start * sr);
      to.set(piece.subarray(0, Math.max(0, n - pos)), pos);
      at += s.length;
    }
  }
  return out;
}
