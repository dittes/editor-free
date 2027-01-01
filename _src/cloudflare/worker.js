// Cloudflare takes no file above 25 MB. prepare.mjs cuts the few larger ones (AI models, ffmpeg) into pieces;
// this puts them together again, so the editors load them from the same address as on any other host.
// Every other request is answered by Cloudflare's file server and never gets here (run_worker_first in wrangler.json).
import files from './pieces.json';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), file = Object.hasOwn(files, url.pathname) && files[url.pathname];
    if (!file) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });

    const headers = new Headers({ 'Content-Type': file.type, 'Cache-Control': file.cache, ETag: `"${file.hash}"` });
    const known = (request.headers.get('If-None-Match') || '').split(',').map(t => t.trim().replace(/^W\//, ''));
    if (known.includes(`"${file.hash}"`)) return new Response(null, { status: 304, headers });
    if (request.method === 'HEAD') { headers.set('Content-Length', file.size); return new Response(null, { headers }); }

    const piece = async i => {
      const res = await env.ASSETS.fetch(new URL(`${url.pathname}.piece${i}`, url.origin));
      if (!res.ok) throw new Error(`${url.pathname}: piece ${i} answered ${res.status}`);
      return res.body;
    };
    const first = await piece(0);   // a missing file fails here, before the answer has begun
    const { readable, writable } = new FixedLengthStream(file.size);   // names the length, and breaks off if it is not met
    ctx.waitUntil((async () => {
      try {
        for (let i = 0; i < file.pieces; i++) await (i ? await piece(i) : first).pipeTo(writable, { preventClose: true });
        await writable.close();
      } catch (err) { await writable.abort(err).catch(() => {}); }   // also when the visitor leaves
    })());
    return new Response(readable, { headers });
  },
};
