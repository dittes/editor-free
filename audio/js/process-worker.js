// process-worker.js (module worker)
// Long calculations off the main thread: speed and pitch, and FLAC files.
// In:  { job: 'change', channels, sampleRate, ratio, pitch }  or  { job: 'flac', channels, sampleRate, bits, tags }
// Out: { progress } …, then { channels } or { bytes }  or  { error }

import { run } from '../../music/js/dsp.js';
import { encodeFlac } from './flac.js';

self.onmessage = ({ data: d }) => {
  try {
    if (d.job === 'flac') {
      const bytes = encodeFlac(d.channels, d.sampleRate, { bits: d.bits, tags: d.tags, onProgress: progress => postMessage({ progress }) });
      postMessage({ bytes }, [bytes.buffer]);
    } else {
      const channels = run({ chs: d.channels, sr: d.sampleRate, ratio: d.ratio, pitch: d.pitch });
      postMessage({ channels }, channels.map(c => c.buffer));
    }
  } catch (err) { postMessage({ error: err?.message || String(err) }); }
};
