// Makes the published copy of the site load faster. It changes only that copy, never the sources:
//   1. Scripts and styles of our own lose comments and spaces (names stay: some code reads class names).
//   2. Each editor's page names all its scripts up front, so the browser gets them at once and not
//      level by level as it discovers the imports. The language table is included.
//   3. The page starts out in its start-screen form (and phone form), so nothing jumps when the editor starts.
//   4. The service worker answers from its complete offline copy at once and gets a name that follows from the
//      content. A new release is fetched in the background and shows on the next visit.
// Runs in .github/workflows/pages.yml. Usage: ESBUILD=<esbuild/lib/main.js> node _src/speed.mjs <copy of the site>
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const site = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(`${site}/index.html`) || fs.existsSync(`${site}/_src`)) throw new Error('Name a copy of the site that has no _src folder');
const esbuild = (await import(process.env.ESBUILD ? pathToFileURL(path.resolve(process.env.ESBUILD)).href : 'esbuild')).default;

const read = f => fs.readFileSync(path.join(site, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(site, f), s);
/** Replaces exactly one place, or stops: a page that no longer fits must not be published half changed. */
function put(text, find, by, where) {
  const n = typeof find === 'string' ? text.split(find).length - 1 : [...text.matchAll(new RegExp(find.source, `${find.flags}g`))].length;
  if (n !== 1) throw new Error(`${where}: expected one place for ${find}, found ${n}`);
  return text.replace(find, () => by);
}

// 1. Smaller files
const own = fs.readdirSync(site, { recursive: true }).filter(f => /\.(js|css)$/.test(f) && !/(^|\/)(vendor\/|sw\.js$)/.test(f));   // sw.js: below
let before = 0, after = 0;
await Promise.all(own.map(async f => {
  const src = read(f), out = await esbuild.transform(src, { loader: path.extname(f).slice(1), minifyWhitespace: true, minifySyntax: true, charset: 'utf8', target: 'esnext', legalComments: 'inline' });
  before += src.length; after += out.code.length;
  write(f, out.code);
}));

const LANGS = /LANGUAGES\s*=\s*\[(\[.*?\])\]/s.exec(read('shared/i18n.js'))[1].match(/\["(\w\w)"/g).map(m => m.slice(2, 4)).filter(l => l !== 'en');
const apps = fs.readdirSync(site).filter(d => fs.existsSync(`${site}/${d}/sw.js`) && fs.existsSync(`${site}/${d}/js/app.js`));

for (const app of apps) {
  // 2. Every script that app.js and suite.js import directly or through others; import() on demand is left out
  const { metafile } = await esbuild.build({ entryPoints: [`${app}/js/app.js`, `${app}/js/icons.js`, 'shared/suite.js'].map(f => path.join(site, f)), absWorkingDir: site, bundle: true, write: false, outdir: 'x', metafile: true, format: 'esm', target: 'esnext', logLevel: 'error' });
  const seen = new Set(), walk = f => { if (!seen.has(f)) { seen.add(f); metafile.inputs[f].imports.filter(i => i.kind === 'import-statement' && !i.external).forEach(i => walk(i.path)); } };
  [`${app}/js/app.js`, `${app}/js/icons.js`, 'shared/suite.js'].forEach(walk);
  const graph = [...seen].map(f => (f.startsWith(`${app}/`) ? f.slice(app.length + 1) : `../${f}`));

  let html = read(`${app}/index.html`);
  const id = /<meta name="app-id" content="([^"]+)">/.exec(html)[1];
  const langs = LANGS.filter(l => fs.existsSync(`${site}/${app}/js/i18n-${l}.js`));
  // The same choice as in shared/i18n.js
  const lang = `<script>try{const c=${JSON.stringify(['en', ...langs])},s=localStorage.getItem('editorfree.lang')||localStorage.getItem('${id}.lang'),l=c.includes(s)?s:(navigator.languages||[navigator.language]).map(x=>(x||'').slice(0,2).toLowerCase()).find(x=>c.includes(x));if(l&&l!=='en'){const k=document.createElement('link');k.rel='modulepreload';k.href='js/i18n-'+l+'.js';document.head.append(k)}}catch{}</script>`;
  // The language script stands before the first stylesheet, because scripts wait for the stylesheets above them
  const appId = `<meta name="app-id" content="${id}">`;
  html = put(html, appId, `${appId}\n${lang}`, `${app}/index.html`);
  html = put(html, '</head>', `${graph.map(f => `<link rel="modulepreload" href="${f}">`).join('\n')}\n</head>`, `${app}/index.html`);
  // 3. The classes that app.js sets as its first act
  const body = /<body(?: class="[^"]*")?>/;
  html = put(html, body, `${body.exec(html)?.[0]}\n<script>document.body.classList.add('no-doc');document.body.classList.toggle('mobile',matchMedia('(max-width: 760px)').matches)</script>`, `${app}/index.html`);
  // A security policy that lists the allowed scripts by their hash has to know the two added ones
  html = html.replace(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/, (tag, policy) => {
    const rule = policy.split(';').find(r => /^\s*script-src\s/.test(r));
    if (!rule || rule.includes("'unsafe-inline'") && !/'(sha\d+|nonce)-/.test(rule)) return tag;
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
    return tag.replace(rule, () => `${rule} ${inline.filter(h => !rule.includes(h)).join(' ')}`);
  });
  write(`${app}/index.html`, html);

  // 4. The service worker
  let sw = read(`${app}/sw.js`);
  const list = new Function(`return ${/const CORE = (\[[\s\S]*?\]);/.exec(sw)[1]}`)();
  const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]);
  const core = [...new Set([...list, ...graph, ...styles, ...langs.map(l => `js/i18n-${l}.js`)])];
  const hash = crypto.createHash('sha256');
  for (const f of [...core].sort()) hash.update(f).update(fs.readFileSync(path.join(site, app, f === './' ? 'index.html' : f.split('?')[0])));
  hash.update(sw);
  const prefix = /const CACHE = '(\w+)-v\d+'/.exec(sw)[1];
  sw = put(sw, /const CACHE = '\w+-v\d+'/, `const CACHE = "${prefix}-${hash.digest('hex').slice(0, 12)}"`, `${app}/sw.js`);
  sw = put(sw, /const CORE = \[[\s\S]*?\];/, `const CORE = ${JSON.stringify(core)};
const HELD = new Set(CORE.map(f => new URL(f, location.href).href)), HOME = new URL("./", location.href);
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url), page = e.request.mode === "navigate" && url.origin === HOME.origin && (url.pathname === HOME.pathname || url.pathname === HOME.pathname + "index.html");
  if (!page && !HELD.has(url.href)) return;
  e.stopImmediatePropagation();
  e.respondWith(caches.open(CACHE).then(c => c.match(page ? "./" : e.request)).then(hit => hit || fetch(e.request)));
});
`, `${app}/sw.js`);
  // no-cache: ask the server, or a copy up to ten minutes old could be kept under the new name
  sw = put(sw, 'addAll(CORE)', 'addAll(CORE.map(f => new Request(f, { cache: "no-cache" })))', `${app}/sw.js`);
  write(`${app}/sw.js`, sw);
}
console.log(`${apps.length} editors, ${own.length} scripts and styles: ${Math.round(before / 1024)} KB, now ${Math.round(after / 1024)} KB before compression`);
