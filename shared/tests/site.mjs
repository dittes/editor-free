// Checks that need no browser. Usage: node shared/tests/site.mjs
//   - every script parses
//   - every file an editor keeps for offline use exists (one missing file breaks the whole offline copy)
//   - every import points to a file
//   - no file has a name that ad blockers refuse
//   - every editor with tests runs in shared/tests/run.mjs
//   - the generated pages match _src
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.chdir(ROOT);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
let bad = 0;
const check = (name, problems) => { bad += problems.length; console.log(`${problems.length ? '✗' : '✓'} ${name}${problems.map(p => `\n    ${p}`).join('')}`); };

const files = git('ls-files', '-co', '--exclude-standard').split('\n').filter(f => f && fs.existsSync(f));
const own = files.filter(f => /\.m?js$/.test(f) && !/(^|\/)vendor\//.test(f));
const apps = fs.readdirSync('.').filter(d => fs.existsSync(`${d}/sw.js`));

check(`${own.length} scripts parse`, own.flatMap(f => {
  const src = fs.readFileSync(f);
  const type = f.endsWith('.mjs') || /^\s*(import\b(?!\()|export\b)/m.test(src) || /\bimport\.meta\b/.test(src) ? 'module' : 'commonjs';
  const r = spawnSync(process.execPath, ['--check', `--input-type=${type}`, '-'], { input: src, encoding: 'utf8' });
  return r.status ? [`${f}: ${r.stderr.split('\n').filter(Boolean).slice(0, 5).join(' | ')}`] : [];
}));

check(`offline file lists of ${apps.length} editors are complete`, apps.flatMap(app => {
  const list = /const CORE = \[([\s\S]*?)\];/.exec(fs.readFileSync(`${app}/sw.js`, 'utf8'));
  if (!list) return [`${app}/sw.js: no CORE list`];
  return [...list[1].replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map(m => m[1].split('?')[0]).filter(f => !fs.existsSync(path.join(app, f))).map(f => `${app}/sw.js: ${f} does not exist`);
}));

check('imports point to files', own.filter(f => !/(^|\/)tests\//.test(f)).flatMap(f => {
  const src = fs.readFileSync(f, 'utf8');
  return [...src.matchAll(/^\s*(?:import|export)\s[^'"`;]*?from\s*'(\.[^']+)'|^\s*import\s*'(\.[^']+)'/gm)].map(m => (m[1] || m[2]).split('?')[0]).filter(i => !fs.existsSync(path.join(path.dirname(f), i))).map(i => `${f}: ${i}`);
}));

// Ad blockers refuse files by name: /quant.js once kept a whole editor from starting. Only the plain path rules are
// checked, which are the ones that can hit files on our own site. Without a connection the check is skipped.
const LISTS = ['easylist', 'easyprivacy'].map(n => `https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/thirdparties/easylist/${n}.txt`);
const rules = await Promise.all(LISTS.map(async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return (await r.text()).split('\n').map(l => l.trim()); }))
  .then(l => l.flat().filter(r => /^\/[\w./-]{3,}$/.test(r)).map(r => r.toLowerCase()), err => { console.log(`  (ad-block lists not reachable, file names not checked: ${err.message})`); return null; });
if (rules) check(`no file name is on an ad-block list (${rules.length} rules)`, files.filter(f => !/(^|\/)(tests|_src|\.github)\//.test(f)).flatMap(f => { const r = rules.find(q => `/${f}`.toLowerCase().includes(q)); return r ? [`${f}: blocked by ${r}`] : []; }));

const runner = fs.readFileSync('shared/tests/run.mjs', 'utf8');
check('all editors with tests are in shared/tests/run.mjs', apps.filter(a => fs.existsSync(`${a}/tests`) && !new RegExp(`^  '?${a}'?: \\[|^  ${a}: \\[`, 'm').test(runner)));
const without = apps.filter(a => !fs.existsSync(`${a}/tests`));
if (without.length) console.log(`  (no tests yet: ${without.join(', ')})`);

// Pictures are left out because their bytes depend on the fonts of the computer, dates because the
// pages carry the day they were built. Afterwards every file is as it was.
const before = new Map(files.map(f => [f, fs.readFileSync(f)]));
const undated = b => b.toString('utf8').replace(/<lastmod>[^<]*|Stand: [\d.]+|© \d{4}/g, '');
const built = spawnSync('python3', ['_src/build.py'], { encoding: 'utf8' });
if (built.status) check('_src/build.py runs', [built.stderr.trim().split('\n').slice(-3).join(' | ')]);
const wrong = [];
for (const f of git('ls-files', '-co', '--exclude-standard').split('\n').filter(f => f && fs.existsSync(f))) {
  const now = fs.readFileSync(f), old = before.get(f);
  if (!old) { wrong.push(`${f} is missing`); fs.rmSync(f); continue; }
  if (now.equals(old)) continue;
  if (!/\.(png|jpg|webp)$/.test(f) && undated(now) !== undated(old)) wrong.push(f);
  fs.writeFileSync(f, old);
}
if (!built.status) check('generated pages match _src (otherwise run python3 _src/build.py and commit)', wrong);
console.log(bad ? `${bad} problems` : 'All fine');
process.exit(bad ? 1 : 0);
