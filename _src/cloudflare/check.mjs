// Checks a running copy of the site on its new host: addresses, types, big files, nothing added by the host.
// Usage: node _src/cloudflare/check.mjs <address, e.g. https://editor-free.<account>.workers.dev> <folder that was published, made by prepare.mjs>
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const base = new URL(process.argv[2]).origin, dir = path.resolve(process.argv[3]), site = `${dir}/site`;
const pieces = JSON.parse(fs.readFileSync(`${dir}/pieces.json`, 'utf8'));
const local = ['127.0.0.1', 'localhost'].includes(new URL(base).hostname);   // the local server compresses nothing
let bad = 0;
const ok = (name, good, got = '') => { if (!good) bad++; console.log(`${good ? '✓' : '✗'} ${name}${good || got === '' ? '' : `: ${got}`}`); };
const get = (p, o = {}) => fetch(base + p, { redirect: 'manual', ...o });
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const cookies = new Set();

// Every file arrives unchanged. A host that rewrites pages (statistics, hidden email addresses) is caught here.
const files = fs.readdirSync(site, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => path.relative(site, path.join(d.parentPath, d.name)))
  .filter(f => !['_headers', '_redirects'].includes(f) && !/\.piece\d+$/.test(f));
const wrong = [], types = {};
const queue = [...files];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let f; (f = queue.pop());) {
    const res = await get(`/${f === '404.html' ? '404' : f.replace(/(^|\/)index\.html$/, '$1')}`.split('/').map(encodeURIComponent).join('/'));
    const body = Buffer.from(await res.arrayBuffer());
    if (res.status !== 200 || sha(body) !== sha(fs.readFileSync(path.join(site, f)))) wrong.push(`${f} (${res.status}, ${body.length} bytes)`);
    (types[path.extname(f)] ||= new Set()).add(res.headers.get('content-type'));
    if (res.headers.has('set-cookie')) cookies.add(res.headers.get('set-cookie').split('=')[0]);
  }
}));
ok(`${files.length} files arrive unchanged`, !wrong.length, wrong.slice(0, 10).join(', '));
ok('no cookies', !cookies.size, [...cookies].join(', '));
for (const [ext, want] of Object.entries({ '.js': /javascript/, '.mjs': /javascript/, '.css': /^text\/css/, '.html': /^text\/html/, '.wasm': /^application\/wasm$/, '.webmanifest': /json/, '.svg': /^image\/svg/, '.onnx': /protobuf/ })) ok(`type of ${ext}`, [...types[ext]].every(t => want.test(t)), [...types[ext]].join(', '));

for (const [p, f] of Object.entries(pieces)) {
  const res = await get(p), body = Buffer.from(await res.arrayBuffer());
  ok(`${p} is put together (${(f.size / 1e6).toFixed(1)} MB)`, res.status === 200 && body.length === f.size && sha(body).startsWith(f.hash) && res.headers.get('content-type') === f.type, `${res.status}, ${body.length} bytes, ${res.headers.get('content-type')}`);
  if (!local) ok('   and compressed', res.headers.has('content-encoding'));
  const again = await get(p, { headers: { 'If-None-Match': res.headers.get('etag') } });
  ok('   and not sent twice', again.status === 304, again.status);
}

let res = await get('/pdf');
ok('/pdf leads to /pdf/ for good', res.status === 301 && new URL(res.headers.get('location'), base).pathname === '/pdf/', `${res.status} ${res.headers.get('location')}`);
res = await get('/pdf?task=merge');
ok('   and keeps what follows the ?', new URL(res.headers.get('location'), base).search === '?task=merge', res.headers.get('location'));
res = await get('/no-such-page/');
ok('unknown address shows our 404 page', res.status === 404 && (await res.text()).includes('Page not found'), res.status);
res = await get('/shared/suite.js');
ok('kept for ten minutes, as on GitHub Pages', res.headers.get('cache-control') === 'public, max-age=600', res.headers.get('cache-control'));
if (/\.workers\.dev$/.test(new URL(base).hostname)) ok('test address hidden from search engines', /noindex/.test(res.headers.get('x-robots-tag')), res.headers.get('x-robots-tag'));
for (const p of ['/_headers', '/_redirects', '/CNAME']) { res = await get(p); ok(`${p} is not public`, res.status === 404, res.status); }
console.log(bad ? `${bad} problems` : 'All fine');
process.exit(bad ? 1 : 0);
