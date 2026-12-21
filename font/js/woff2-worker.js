// woff2-worker.js
// Google's WOFF2 codec (WebAssembly) off the main thread.
import { compress, decompress } from '../vendor/woff2/woff2.js';

onmessage = async ({ data: { id, op, bytes } }) => {
  try {
    const out = await (op === 'compress' ? compress(bytes) : decompress(bytes));
    postMessage({ id, out }, [out.buffer]);
  } catch (err) { postMessage({ id, error: err?.message || String(err) }); }
};
