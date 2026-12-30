// worker.js: encodes GIF and APNG frames off the page's main thread.
import { GifWriter } from './gif.js';
import { ApngWriter, apngPalette } from './png.js';
import { Histogram } from './palette.js';

let writer = null, samples = [], queue = Promise.resolve();
const handle = async ({ op, id, ...m }) => {
  if (op === 'sample') samples.push(m);
  else if (op === 'start') {
    const { kind, options, colors } = m;
    let palette = null;
    if (kind === 'gif' && samples.length) { const h = new Histogram(); for (const s of samples) h.add(s.data, s.step, 128); palette = h.palette(Math.min(255, colors)); }
    if (kind === 'apng' && colors) palette = apngPalette(samples, colors);
    samples = [];
    writer = new (kind === 'gif' ? GifWriter : ApngWriter)({ ...options, palette });
  } else if (op === 'frame') await writer.add(m.data, m.delay);
  else if (op === 'finish') { const bytes = writer.finish(); writer = null; postMessage({ id, bytes }, [bytes.buffer]); return; }
  postMessage({ id });
};
addEventListener('message', e => { queue = queue.then(() => handle(e.data)).catch(err => postMessage({ id: e.data.id, error: err.message || String(err) })); });
