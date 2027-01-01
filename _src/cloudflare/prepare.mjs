// Turns the published copy of the site (after _src/speed.mjs) into what Cloudflare needs. Changes nothing but its own output.
// Usage: node _src/cloudflare/prepare.mjs <copy of the site> <new folder>, then "npx wrangler deploy" in that folder
// (or "npx wrangler dev" to try it here without an account). Runs in .github/workflows/cloudflare.yml.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [from, out] = process.argv.slice(2).map(a => path.resolve(a));
if (!out || !fs.existsSync(`${from}/index.html`) || fs.existsSync(`${from}/_src`)) throw new Error('Name a copy of the site that has no _src folder, and a new folder');
if (fs.existsSync(out)) throw new Error(`${out} exists already`);
const { host } = JSON.parse(fs.readFileSync(`${HERE}/../hosting.json`, 'utf8'));

const MAX = 25 * 1024 * 1024, PIECE = 20 * 1024 * 1024, MAX_FILES = 20000;   // limits of the free plan, January 2027
const CACHE = 'public, max-age=600';   // the same as on GitHub Pages
const site = `${out}/site`;
fs.mkdirSync(out, { recursive: true });
fs.cpSync(from, site, { recursive: true, filter: f => !['CNAME', '.nojekyll'].includes(path.relative(from, f)) });
const list = () => fs.readdirSync(site, { recursive: true, withFileTypes: true }).filter(d => d.isFile()).map(d => path.relative(site, path.join(d.parentPath, d.name)));

// Cloudflare compresses by type. AI models are Protocol Buffers, a type it knows; without it they would be a third larger to load.
const MODEL = 'application/x-protobuf', isModel = f => /\.onnx(\.\d+)?$/.test(f);

// Files above the limit
const pieces = {};
for (const f of list()) {
  const file = path.join(site, f);
  if (fs.statSync(file).size <= MAX) continue;
  const bytes = fs.readFileSync(file), n = Math.ceil(bytes.length / PIECE);
  for (let i = 0; i < n; i++) fs.writeFileSync(`${file}.piece${i}`, bytes.subarray(i * PIECE, (i + 1) * PIECE));
  fs.rmSync(file);
  pieces[`/${f}`] = { size: bytes.length, pieces: n, hash: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32), type: isModel(f) ? MODEL : f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream', cache: CACHE };
}

// Cloudflare redirects …/index.html to …/, and a browser refuses a redirected page from the offline copy. The same page is
// in the list as './'.
for (const app of fs.readdirSync(site).filter(d => fs.existsSync(`${site}/${d}/sw.js`))) {
  const sw = fs.readFileSync(`${site}/${app}/sw.js`, 'utf8');
  const core = /const CORE = (\[.*?\]);/s.exec(sw), files = core && JSON.parse(core[1]);   // JSON since speed.mjs
  if (!files?.includes('./')) throw new Error(`${app}/sw.js: no list with './', run _src/speed.mjs first`);
  fs.writeFileSync(`${site}/${app}/sw.js`, sw.replace(core[0], () => `const CORE = ${JSON.stringify(files.filter(f => f !== 'index.html'))};`).replaceAll("cache.match('index.html')", "cache.match('./')"));
}

// Folders without the slash at the end: a lasting redirect as on GitHub Pages (Cloudflare's own one is temporary)
const folders = list().filter(f => f.endsWith('/index.html')).map(f => `/${path.dirname(f)}`).sort();
if (folders.length > 2000) throw new Error(`${folders.length} redirects, Cloudflare takes 2000`);
fs.writeFileSync(`${site}/_redirects`, `${folders.map(f => `${f} ${f}/ 301`).join('\n')}\n`);

fs.writeFileSync(`${site}/_headers`, `/*
  Cache-Control: ${CACHE}

# The test address must not show up in search engines
https://:project.:account.workers.dev/*
  X-Robots-Tag: noindex
${list().filter(isModel).map(f => `
/${f}
  Content-Type: ${MODEL}
`).join('')}`);

fs.copyFileSync(`${HERE}/worker.js`, `${out}/worker.js`);
fs.writeFileSync(`${out}/pieces.json`, JSON.stringify(pieces, null, 1));
fs.writeFileSync(`${out}/wrangler.json`, JSON.stringify({
  name: 'editor-free',
  main: 'worker.js',
  compatibility_date: '2026-12-01',
  workers_dev: true,
  assets: { directory: 'site', binding: 'ASSETS', html_handling: 'auto-trailing-slash', not_found_handling: '404-page', run_worker_first: Object.keys(pieces) },
  // Only after the move: this points the domain to Cloudflare
  ...(host === 'cloudflare' && { routes: [{ pattern: 'editor-free.com', custom_domain: true }] }),
}, null, 2));

const files = list();
if (files.length > MAX_FILES) throw new Error(`${files.length} files, the free plan takes ${MAX_FILES}`);
console.log(`${files.length} files, ${Object.keys(pieces).length} of them cut to fit: ${Object.keys(pieces).join(', ') || 'none'}`);
console.log(host === 'cloudflare' ? 'Will serve editor-free.com' : 'Will serve the test address only, the domain stays where it is');
