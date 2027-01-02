// Runs the tests of one or more editors, on your computer and on every pull request (.github/workflows/tests.yml).
//
//   node shared/tests/run.mjs hex text          these editors, one after the other
//   node shared/tests/run.mjs all
//   node shared/tests/run.mjs --changed main    the editors a branch touches, compared with main
//
// Setup, once: npm i -g playwright && playwright install chromium && pip install -r shared/tests/requirements.txt
// Exports, screenshots and logs go to OUT (default /tmp/editor-tests).
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SITE = path.resolve(process.env.SITE || ROOT);   // SITE=folder tests the published form made by _src/speed.mjs
const BASE = path.resolve(process.env.OUT || '/tmp/editor-tests');
const TIMEOUT = 15 * 60e3;   // per command

// The commands of each editor in order; all run even if one fails. $URL is the editor's address, $OUT an empty folder.
// A new editor gets a line here. An editor with a tests/ folder but no line fails the "site" check.
const node = 'node $APP/tests', py = 'python3 $APP/tests';
const SUITES = {
  '3d': [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`],
  animation: [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`],
  archive: ['python3 -I archive/tests/fixtures.py $OUT/in', `${node}/run.mjs $URL $OUT`, `python3 -I archive/tests/verify.py $OUT`, `${node}/offline.mjs $URL`, `${node}/i18n.mjs $URL de,fr,es,cs,pl "" $OUT/in`],
  audio: [`${py}/make-fixtures.py audio/tests/out`, `${node}/run.mjs $URL`],
  chart: [`${py}/make_fixtures.py $OUT/fx`, `PLAYWRIGHT= ${node}/run.mjs $URL $OUT $OUT/fx`, `${py}/verify.py $OUT`],
  color: [`PLAYWRIGHT= ${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`],
  diagram: [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  document: [`${py}/fixtures.py $OUT/in`, `${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL de,fr,es,cs,pl "" $OUT/in/report.docx`],
  drawing: [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`],
  ebook: [`${py}/fixtures.py $OUT/in`, `${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  font: [`${node}/run.mjs $URL $OUT`, `python3 -I font/tests/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  hex: [`${py}/fixtures.py $OUT/in`, ...['edit', 'tools', 'files', 'mobile', 'i18n'].map(t => `HEX_URL=$URL HEX_OUT=$OUT ${py}/test_${t}.py`)],
  invoice: [`URL_=$URL ${node}/run.mjs`, `URL_=$URL ${node}/files.mjs $OUT`, `${py}/verify.py $OUT`, `URL_=$URL ${node}/i18n.mjs`],
  logo: [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  design: [`${node}/run.mjs`, `${py}/verify.py $OUT`, `${node}/i18n.mjs`],
  meme: [`${node}/run.mjs`, `${py}/verify.py $OUT`, `${node}/i18n.mjs`],
  midi: [`${node}/run.mjs $URL`],
  music: [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  pdf: [`${node}/run.mjs $URL`],
  photo: ['smoke', 't_core', 't_light', 't_tools', 't_i18n', 't_mobile', 't_templates', 't_cutout'].map(t => `PHOTO_URL=$URL ${py}/${t}.py`),
  presentation: [`${node}/run.mjs $URL`],
  'qr-code': [`${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  resume: [`RS_URL=$URL ${py}/run_tests.py --chrome "$CHROMIUM"`],
  'screen-recorder': [`${node}/run.mjs $URL $OUT`, `${node}/i18n.mjs $URL`],
  spreadsheet: [`${node}/run.mjs $URL`],
  subtitle: [`${node}/run.mjs $URL $OUT`, `${node}/i18n.mjs $URL`],
  text: [`${node}/run.mjs $URL`],
  video: ['sh video/tests/fixtures.sh $OUT/fx', `${node}/run.mjs $URL $OUT $OUT/fx`, `${node}/i18n.mjs $URL de,fr,es,cs,pl "" $OUT/fx`],
  website: [`${py}/make-fixtures.py`, `${node}/run.mjs $URL $OUT`, `${py}/verify.py $OUT`, `${node}/i18n.mjs $URL`],
  // Not an editor: what all of them share, the generated pages and the entry pages
  site: ['node shared/tests/site.mjs', 'node shared/tests/private.mjs', 'node shared/tests/filetypes.mjs', 'node shared/tests/open-in.mjs $ORIGIN', 'node shared/tests/safari.mjs $ORIGIN', 'node shared/tests/names.mjs $ORIGIN', 'PHONE=1 node shared/tests/names.mjs $ORIGIN', 'node shared/tests/toolbar.mjs $ORIGIN', 'node shared/tests/phone.mjs $ORIGIN', 'node shared/tests/unsaved.mjs $ORIGIN', 'node shared/tests/theme.mjs $ORIGIN', 'node shared/tests/drafts.mjs $ORIGIN', 'node shared/tests/anim.mjs $ORIGIN $OUT', 'python3 shared/tests/anim_verify.py $OUT', 'python3 _src/tests/make-fixtures.py $OUT/entries', 'node _src/tests/entries.mjs $OUT/entries', 'node _src/tests/home.mjs $OUT/entries'],
};
SUITES.site.push('node shared/tests/speed.mjs $OUT/speed');   // the published form, see _src/speed.mjs
const LISTED = Object.keys(SUITES);

/** The suites a branch needs: its editors, or all of them when shared code changed. "site" always runs. */
function changed(base) {
  const files = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  // Tests of shared code (site suite) don't change what the editors do, the runner and its packages do.
  const everywhere = files.some(f => (/^shared\//.test(f) && !/^shared\/tests\/(?!run\.mjs|requirements\.txt|pdf_ink\.py)/.test(f)) || f === '.github/workflows/tests.yml');
  return LISTED.filter(s => s === 'site' || everywhere || files.some(f => f.startsWith(`${s}/`)));
}

const args = process.argv.slice(2);
if (args[0] === '--list') { console.log(args.includes('--json') ? JSON.stringify(LISTED) : LISTED.join('\n')); process.exit(0); }
if (args[0] === '--changed') {
  const names = changed(args[1] || 'main');
  if (args.includes('--json')) { console.log(JSON.stringify(names)); process.exit(0); }
  args.splice(0, args.length, ...names);
}
const suites = args.includes('all') ? LISTED : args, unknown = suites.filter(s => !SUITES[s]);
if (!suites.length || unknown.length) { console.error(`${unknown.length ? `No tests called ${unknown.join(', ')}. ` : ''}Choose from: all, ${LISTED.join(', ')}`); process.exit(2); }

// ─── The site on a local server ───────────────────────────────────────────────
const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', wasm: 'application/wasm', txt: 'text/plain', xml: 'application/xml', ttf: 'font/ttf', woff2: 'font/woff2' };
const server = http.createServer((req, res) => {
  let file = path.join(SITE, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file !== SITE && !file.startsWith(SITE + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!req.url.split('?')[0].endsWith('/')) { res.writeHead(301, { location: `${req.url.split('?')[0]}/` }).end(); return; }
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file)) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file).slice(1)] || 'application/octet-stream', 'content-length': fs.statSync(file).size, 'last-modified': fs.statSync(file).mtime.toUTCString() });
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(Number(process.env.PORT) || 0, '127.0.0.1', r));
const ORIGIN = `http://localhost:${server.address().port}`;

// ─── Run ──────────────────────────────────────────────────────────────────────
const modules = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim();
const PLAYWRIGHT = process.env.PLAYWRIGHT || path.join(modules, 'playwright/index.mjs');
const CHROMIUM = (await import(PLAYWRIGHT)).chromium.executablePath();

function run(command, env, log) {
  return new Promise(resolve => {
    const child = spawn('bash', ['-c', command], { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    // With DEBUG=pw:browser the browser's own messages go into the log only, they would bury the results
    const file = fs.createWriteStream(log), browser = [];
    for (const s of [child.stdout, child.stderr]) readline.createInterface({ input: s }).on('line', line => {
      file.write(`${line}\n`);
      if (!/ pw:browser /.test(line)) console.log(line);
      else if (!/:CONSOLE:|<launch|command: /.test(line)) browser.push(line);
    });
    const timer = setTimeout(() => { console.log(`Stopped after ${TIMEOUT / 60e3} minutes`); try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, TIMEOUT);
    child.on('close', code => { clearTimeout(timer); file.end(); if (code !== 0 && browser.length) console.log(`\nThe browser's last messages:\n${browser.slice(-15).join('\n')}`); resolve(code === 0); });
  });
}

const results = [], ci = !!process.env.GITHUB_ACTIONS;
for (const app of suites) {
  const OUT = path.join(BASE, app);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const URL_ = `${ORIGIN}/${app}/`;
  const env = { ...process.env, APP: app, URL: URL_, OUT, ORIGIN, CHROMIUM, PLAYWRIGHT, NODE_PATH: modules, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' };
  if (app === 'photo') env.CHROME = CHROMIUM;
  if (process.platform === 'linux' && !/utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || '')) env.LC_ALL = 'C.UTF-8';   // else Chromium can't write names with accents
  for (const [i, command] of SUITES[app].entries()) {
    const shown = command.replaceAll('$APP', app), t0 = Date.now();
    console.log(ci ? `::group::${shown}` : `\n── ${shown}`);
    const ok = await run(command, env, path.join(BASE, `${app}-${i + 1}.log`));
    if (ci) console.log('::endgroup::');
    const seconds = Math.round((Date.now() - t0) / 1000);
    results.push({ app, shown, ok, seconds });
    console.log(`${ok ? '✓' : '✗'} ${shown} (${seconds} s)`);
  }
}
server.close();
const bad = results.filter(r => !r.ok);
console.log(`\n${results.length - bad.length} of ${results.length} commands passed${bad.length ? `. Failed:\n${bad.map(r => `  ${r.shown}`).join('\n')}` : ''}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| | Test | Time |\n|---|---|---|\n${results.map(r => `| ${r.ok ? '✅' : '❌'} | \`${r.shown}\` | ${r.seconds} s |`).join('\n')}\n`);
process.exit(bad.length ? 1 : 0);
