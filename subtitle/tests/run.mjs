// End-to-end tests for Subtitle Studio. Usage: node tests/run.mjs [url] [outDir]
// File formats, editing, timing, translation, samples and video export, on the desktop (light, dark) and a phone.
// Fails on any console error or warning. Needs no fixtures: the sound and the video are made on the way.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');
const url = process.argv[2] || 'http://localhost:8765/subtitle/', out = process.argv[3] || '/tmp/subtitle-out', only = process.env.ONLY;
fs.mkdirSync(out, { recursive: true });
let failed = 0, count = 0;
const check = (name, ok, info = '') => { count++; if (!ok) failed++; if (!ok || process.env.VERBOSE) console.log(`${ok ? '✓' : '✗'} ${name}${!ok && info !== '' ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`); };
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function session(opts = {}, query = '') {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 880 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
  await ctx.addInitScript(() => { localStorage.setItem('editorfree.lang', 'en'); delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('filechooser', () => {});
  page.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall/.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.stack}`));
  await page.goto(url + query);
  await page.waitForFunction(() => window.subtitleStudio && (document.querySelector('.start-card') || /new=/.test(location.search)));
  const S = {
    ctx, page, errors, wait: ms => page.waitForTimeout(ms),
    cues: () => page.evaluate(() => subtitleStudio.state.active.cues.map(c => [c.start, c.end, c.text])),
    get: f => page.evaluate(`(d => ${f})(subtitleStudio.state.active)`),
    open: (name, body) => page.evaluate(([n, b]) => subtitleStudio.openFiles([new File([typeof b === 'string' ? b : new Uint8Array(b)], n)]).then(() => 1), [name, body]),
    sample: id => page.evaluate(x => subtitleStudio.actions.openSample(x).then(() => 1), id),
    run: name => page.evaluate(n => { void subtitleStudio.tools[n](); }, name),
    ok: async () => { await page.click('.dialog .btn.primary'); await page.waitForTimeout(250); },
    async save(trigger) { const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), trigger()]), f = path.join(out, dl.suggestedFilename()); await dl.saveAs(f); return f; },
    async end(name) { check(`${name}: console clean`, !errors.length, errors.join('\n')); await ctx.close(); },
  };
  return S;
}
const SRT = '1\n00:00:01,000 --> 00:00:03,000\nHello <i>there</i>!\n\n2\n00:00:04,000 --> 00:00:06,500\n{\\an8}Two\nlines & more\n\n3\n00:00:10,000 --> 00:00:12,000\nŽluťoučký kůň\n';
const jobs = {};

// ─── Formats ──────────────────────────────────────────────────────────────────
jobs.formats = async () => {
  const S = await session(), { page } = S;
  await S.open('a.srt', SRT);
  check('srt: three subtitles', (await S.cues()).length === 3 && (await S.cues())[1][0] === 4000, await S.cues());
  // Out and in again
  const trip = await page.evaluate(async () => {
    const F = await import('./js/formats.js'), d = subtitleStudio.state.active, res = {};
    const { plain } = await import('./js/markup.js');
    for (const id of ['srt', 'vtt', 'ass', 'sbv', 'ttml', 'sub', 'lrc']) { const text = subtitleStudio.tools.textFile(d, id), r = F.parse(text, `x.${F.FORMATS[id].ext}`); res[id] = { format: r.format, text, cues: r.cues.map(c => [c.start, c.end, plain(c.text)]), raw: r.cues.map(c => c.text) }; }
    return res;
  });
  for (const [id, r] of Object.entries(trip)) {
    fs.writeFileSync(`${out}/trip.${id}`, r.text);
    check(`${id}: read back as ${id}`, r.format === id, r.format);
    const near = id === 'sub' ? 40 : 10, lrc = id === 'lrc';
    check(`${id}: same times`, r.cues.length === 3 && r.cues.every((c, i) => Math.abs(c[0] - [1000, 4000, 10000][i]) <= near && (lrc || Math.abs(c[1] - [3000, 6500, 12000][i]) <= near)), r.cues);
    check(`${id}: same words`, r.cues[0][2] === 'Hello there!' && r.cues[1][2] === (lrc ? 'Two lines & more' : 'Two\nlines & more') && r.cues[2][2] === 'Žluťoučký kůň', r.cues);
  }
  for (const id of ['srt', 'vtt', 'ass', 'ttml']) check(`${id}: italics stay`, /<i>there<\/i>|\\i1\}there/.test(trip[id].raw[0]), trip[id].raw[0]);
  check('vtt and ass keep the place at the top', /line:/.test(trip.vtt.text) && /\\an8/.test(trip.ass.text));
  // Files that are not quite right
  await S.open('bad.srt', '00:00:01.5 --> 00:00:02.5\nNo number\n2\n0:0:3,000 --> 0:0:4,000\nNo empty line\n3\n00:00:05,000-->00:00:06,000\n2024\n');
  check('srt: damaged file', JSON.stringify((await S.cues()).map(c => c[2])) === '["No number","No empty line","2024"]', await S.cues());
  await S.open('alt.srt', [...Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\nSch', 'latin1'), 0xf6, ...Buffer.from('ne Gr', 'latin1'), 0xfc, 0xdf, ...Buffer.from('e\r\n', 'latin1')]);
  check('old script recognised', (await S.cues())[0][2] === 'Schöne Grüße', await S.cues());
  await S.open('cz.srt', [...Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nP'), 0xf8, 0xed, ...Buffer.from('li'), 0x9a, ...Buffer.from(' '), 0x9e, ...Buffer.from('lu'), 0x9d, ...Buffer.from('ou'), 0xe8, ...Buffer.from('k'), 0xfd, ...Buffer.from('\n')]);
  check('central European script recognised', (await S.cues())[0][2] === 'Příliš žluťoučký', await S.cues());
  await S.open('x.srt', '1\n00:00:01,000 --> 00:00:02,000\n<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>A & B\n');
  await S.wait(200); check('markup in a file does nothing', !(await page.evaluate(() => window.hacked)) && !(await page.locator('.cue img').count()));
  await S.open('none.srt', 'nothing at all');
  await S.open('empty.srt', ''); check('an empty file is refused with words', /No subtitles found/.test(await page.textContent('#toasts')));
  // ASS keeps what this editor does not know
  const ass = '[Script Info]\nTitle: T\nPlayResX: 640\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour\nStyle: Sign,Arial,20,&H00FFFFFF\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.00,Sign,Bob,0,0,0,,{\\pos(10,20)}Hi, you\nComment: 0,0:00:03.00,0:00:04.00,Sign,,0,0,0,,note\n';
  await S.open('s.ass', ass); const back = await page.evaluate(() => subtitleStudio.tools.textFile(subtitleStudio.state.active, 'ass'));
  check('ass: own styles, names, positions and comments stay', /Style: Sign,Arial/.test(back) && /Sign,Bob/.test(back) && /\\pos\(10,20\)\}Hi, you/.test(back) && /Comment: .*note/.test(back), back);
  // The look of an .ass file: shown, kept, and changed only where the user changed it
  const styled = ass.replace('PlayResX: 640', 'PlayResX: 640\nPlayResY: 360').replace(/Format: Name.*\nStyle.*/, 'Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, Bold, BorderStyle, Outline, Alignment\nStyle: Title,Verdana,40,&H00FFFFFF,&H00000000,0,1,2,8\nStyle: Sign,Georgia,20,&H000000FF,&H4000FF00,-1,3,2,2');
  await S.open('red.ass', styled); const look = await S.get('d.style');
  check('ass: colours and box of the style in use are shown', look.color === '#ff0000' && look.box === 'line' && look.boxColor === '#00ff00' && look.boxOpacity === 0.75 && look.bold && look.place === 2, look);
  const write = () => page.evaluate(() => subtitleStudio.tools.textFile(subtitleStudio.state.active, 'ass')), paint = o => page.evaluate(x => subtitleStudio.state.active.change('Style', d => { d.style = { ...d.style, ...x }; }), o);
  check('ass: an untouched style is written as it was', (await write()).includes('Style: Sign,Georgia,20,&H000000FF,&H4000FF00,-1,3,2,2\n'), await write());
  await paint({ color: '#00ff00', italic: true }); const green = await write();
  check('ass: a changed colour is written, the rest stays', green.includes('Style: Title,Verdana,40,&H00FFFFFF,&H00000000,0,1,2,8,0\nStyle: Sign,Georgia,20,&H0000FF00,&H4000FF00,-1,3,2,2,-1\n') && /Alignment, Italic\n/.test(green), green);
  await S.open('again.ass', green); check('ass: and is read back', await S.get('d.style.color === "#00ff00" && d.style.italic'));
  await S.open('bare.ass', ass.replace(/\[V4\+[\s\S]*?\n\n/, '')); await paint({ color: '#00ff00' });
  check('ass: a file without styles gets one', /\[V4\+ Styles\]\nFormat: Name.*\nStyle: Default,.*&H0000FF00/.test(await write()), await write());
  await S.open('old.ssa', '[Script Info]\nScriptType: v4.00\nPlayResY: 480\n\n[V4 Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, TertiaryColour, BackColour, Bold, Italic, BorderStyle, Outline, Shadow, Alignment\nStyle: Default,Arial,28,255,0,0,16711680,0,0,1,2,0,6\n\n[Events]\nFormat: Marked, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: Marked=0,0:00:01.00,0:00:02.00,*Default,,0,0,0,,Old\n');
  check('ssa: numbers as colours and the old places', await S.get('d.style.color === "#ff0000" && d.style.outlineColor === "#0000ff" && d.style.place === 8'), await S.get('d.style'));
  await paint({ color: '#00ff00', place: 5 }); check('ssa: changes are written the old way', (await write()).includes('Style: Default,Arial,28,65280,0,0,16711680,0,0,1,2,0,10'), await write());
  // MicroDVD: a number is only a frame rate on the line made for it
  await S.open('n.sub', '{100}{150}42\n{200}{250}Hello\n'); check('sub: a number as first subtitle stays', (await S.cues())[0]?.[2] === '42' && Math.abs((await S.cues())[0][0] - 4171) < 2, await S.cues());
  await S.open('r.sub', '{1}{1}25\n{100}{150}Hello\n'); check('sub: the frame rate line is used', (await S.cues()).length === 1 && (await S.cues())[0][0] === 4000, await S.cues());
  // Export dialog
  await S.sample('travel'); await page.keyboard.press('Control+e'); await page.click('[data-exp="vtt"]');
  check('export shows the file', /^WEBVTT/.test(await page.textContent('.exp-prev pre')));
  const f = await S.save(() => page.click('.dialog .btn.primary'));
  check('export downloads it', /travel/i.test(f) && /\.vtt$/.test(f) && /^WEBVTT\n\n00:00:00\.600 --> /.test(fs.readFileSync(f, 'utf8')), f);
  await S.end('formats');
};

// ─── Editing ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) jobs[`edit-${theme}`] = async () => {
  const S = await session({ colorScheme: theme }), { page } = S, T = n => `${theme}: ${n}`;
  check(T('8 start cards, 4 per row'), await page.locator('.start-card').count() === 8 && await page.evaluate(() => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length) === 4);
  await page.waitForFunction(() => document.querySelectorAll('.sample').length === 24);
  await page.screenshot({ path: `${out}/${theme}-start.png` });
  await S.open('a.srt', SRT);
  // Typing
  await page.click('.cue:nth-child(3) .c-text'); await page.keyboard.type(' runs');
  check(T('typing changes the text'), (await S.cues())[2][2] === 'Žluťoučký kůň runs');
  await page.keyboard.press('Enter'); await page.keyboard.type('fast');
  check(T('Enter starts a line'), (await S.cues())[2][2].endsWith('runs\nfast'));
  await page.keyboard.press('Control+z'); check(T('undo takes the typing back'), (await S.cues())[2][2] === 'Žluťoučký kůň', (await S.cues())[2]);
  await page.keyboard.press('Control+Shift+z'); check(T('redo'), (await S.cues())[2][2].endsWith('fast'));
  await page.keyboard.press('Control+Enter'); await S.wait(120); await page.keyboard.type('New one');
  check(T('Ctrl+Enter adds one at the end'), (await S.cues()).length === 4 && (await S.cues())[3][2] === 'New one' && (await S.cues())[3][0] >= 12000, await S.cues());
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Control+Shift+Enter'); await S.wait(80);
  check(T('split at the cursor'), (await S.cues()).slice(3).map(c => c[2]).join('|') === 'New|one', await S.cues());
  await page.keyboard.press('Escape'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('j'); await S.wait(80);
  check(T('join'), (await S.cues()).length === 4 && (await S.cues())[3][2] === 'New one', await S.cues());
  await page.keyboard.press('Control+b'); check(T('bold'), (await S.cues())[3][2] === '<b>New one</b>'); await page.keyboard.press('Control+b'); check(T('bold off'), (await S.cues())[3][2] === 'New one');
  await page.click('#inspector .place-grid [data-n="7"]'); check(T('place'), (await S.cues())[3][2] === '{\\an7}New one'); await page.click('#inspector .place-grid [data-n="2"]');
  await page.keyboard.press('Delete'); check(T('delete'), (await S.cues()).length === 3);
  // Times
  await page.click('.cue:nth-child(2) .c-n'); await page.fill('#t-start', '0:04.250'); await page.press('#t-start', 'Enter');
  check(T('start time'), (await S.cues())[1][0] === 4250); await page.fill('#t-dur', '1.5'); await page.press('#t-dur', 'Enter'); check(T('length'), (await S.cues())[1][1] === 5750);
  await page.evaluate(() => { document.activeElement.blur(); subtitleStudio.player.seek(4500); }); await page.keyboard.press('Alt+['); check(T('start at the playhead'), (await S.cues())[1][0] === 4500, (await S.cues())[1]);
  // Dragging on the timeline
  const at = async ms => page.evaluate(m => { const t = subtitleStudio.viewer.timeline, r = t.canvas.getBoundingClientRect(); return [r.left + (m - t.left) * t.zoom, r.bottom - 30]; }, ms);
  const drag = async (a, b) => { const p = await at(a), q = await at(b); await page.mouse.move(...p); await page.mouse.down(); await page.mouse.move(...q, { steps: 6 }); await page.mouse.up(); await S.wait(80); };
  await page.click('.tl-side button:nth-child(4)');      // no snapping
  await drag(5000, 8000); let c = (await S.cues())[1]; check(T('dragging moves it'), Math.abs(c[0] - 7500) < 60 && Math.abs(c[1] - c[0] - 1250) < 2, c);
  await drag(c[1], c[1] + 600); let c2 = (await S.cues())[1]; check(T('dragging its edge'), c2[0] === c[0] && Math.abs(c2[1] - c[1] - 600) < 60, [c, c2]);
  await page.keyboard.press('Control+z'); check(T('one undo per drag'), (await S.cues())[1][1] === c[1]);
  const spot = await at(14000); await page.mouse.dblclick(...spot); await S.wait(100); check(T('double click adds'), (await S.cues()).length === 4 && Math.abs((await S.cues())[3][0] - 14000) < 60, await S.cues()); await page.keyboard.press('Escape'); await page.keyboard.press('Delete');
  await page.click('.tl-side button:nth-child(4)');
  // Shift
  await page.keyboard.press('Control+a'); await S.run('shiftTool'); await page.fill('#shiftBy', '-0.5'); await S.ok(); check(T('shift'), (await S.cues())[0][0] === 500, await S.cues());
  await S.run('shiftTool'); await page.fill('#shiftBy', '-5'); await S.ok(); check(T('never before zero'), (await S.cues())[0][0] === 0 && (await S.cues())[0][1] === 2000);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
  // Two points
  await page.click('.cue:nth-child(1) .c-n'); await page.evaluate(() => subtitleStudio.player.seek(2000)); await page.keyboard.press('p'); check(T('P moves everything'), (await S.cues())[0][0] === 2000 && (await S.cues())[2][0] === 11000, await S.cues());
  await page.click('.cue:nth-child(3) .c-n'); await page.evaluate(() => subtitleStudio.player.seek(20000)); await S.wait(60); await page.evaluate(() => subtitleStudio.tools.pin(20000)); c = await S.cues(); check(T('P again stretches'), c[0][0] === 2000 && c[2][0] === 20000 && c[2][1] === 24000, c);
  await S.run('rateTool'); await page.locator('.dialog select').first().selectOption('25'); await page.locator('.dialog select').nth(1).selectOption('24'); await S.ok(); check(T('frame rate'), (await S.cues())[2][0] === Math.round(20000 * 25 / 24));
  await S.run('syncTool'); await page.screenshot({ path: `${out}/${theme}-sync.png` }); await page.keyboard.press('Escape'); await S.wait(200);
  // Find and replace
  await page.keyboard.press('Control+f'); await S.wait(120); await page.fill('#findIn', 'hello'); await page.fill('#replaceIn', 'Good $& day'); await page.click('#replaceAll'); check(T('replace, without surprises from $'), (await S.cues())[0][2] === 'Good $& day <i>there</i>!', (await S.cues())[0]);
  // Problems
  await S.sample('broken'); await page.evaluate(() => subtitleStudio.sidebar.show('problems')); await S.wait(200);
  check(T('problems are listed'), await page.locator('.problem').count() === 4, await page.textContent('.problems')); await page.locator('.p-head').first().click(); await S.wait(150); await page.screenshot({ path: `${out}/${theme}-problems.png` });
  await page.click('#fixAll'); await S.wait(300); check(T('repair leaves only what has no room'), await page.locator('.problem').count() === 1 && await page.locator('[data-kind="fast"]').count() === 1, await page.textContent('.problems'));
  check(T('repair keeps every word'), (await S.cues()).map(x => x[2]).join(' ').replace(/\s+/g, ' ').includes('You would have to be extremely quick to read all of this text before it has gone again. This line is so long'));
  // Clean up
  await S.sample('sdh'); await S.run('cleanTool'); for (const i of [0, 1, 2]) { const b = page.locator('.dialog input[type=checkbox]').nth(i); if (!(await b.isChecked())) await b.click(); } await page.screenshot({ path: `${out}/${theme}-clean.png` }); await S.ok();
  check(T('clean up takes sounds, music and names out'), (await S.cues()).map(x => x[2]).join('|') === "Hello? Is anyone there?|That's not funny, Tom.|I'm right behind you.", await S.cues());
  // Text
  await page.evaluate(() => { void subtitleStudio.tools.textTool({ fresh: true }); }); await page.fill('#pasteText', 'First line\n\nA second, much longer part that certainly does not fit into one single subtitle and therefore has to be divided somewhere sensible, for example here.'); await S.ok();
  c = await S.cues(); check(T('text becomes subtitles'), c.length === 3 && c.every(x => x[2].split('\n').every(l => l.length <= 42) && x[1] > x[0]), c);
  // Tap along
  await page.evaluate(() => subtitleStudio.startTap()); await S.wait(300); for (let i = 0; i < 3; i++) { await page.keyboard.down('Space'); await S.wait(350); if (i === 1) await page.screenshot({ path: `${out}/${theme}-tap.png` }); await page.keyboard.up('Space'); await S.wait(200); }
  c = await S.cues(); check(T('tapping sets the times'), c.every((x, i) => x[1] - x[0] > 250 && x[1] - x[0] < 1500 && (!i || x[0] >= c[i - 1][1])) && !(await page.evaluate(() => subtitleStudio.state.tap)), c);
  // Cut and project file
  await S.sample('travel'); await page.evaluate(() => subtitleStudio.player.seek(11500)); await S.run('cutTool'); await S.ok(); c = await S.cues(); check(T('divide into two'), c.length === 3 && c[0][0] < 5000 && await page.evaluate(() => subtitleStudio.state.docs.at(-2).cues.length) === 4, c);
  await page.evaluate(() => { subtitleStudio.actions.useStyle('neon'); subtitleStudio.state.active.change('x', d => d.set(d.cur, { tr: 'Übersetzt' })); });
  const proj = await S.save(() => page.evaluate(() => { void subtitleStudio.saveAs('project'); })); await page.evaluate(b => subtitleStudio.openFile(new File([b], 'p.subs')).then(() => 1), fs.readFileSync(proj, 'utf8'));
  check(T('project keeps style and translation'), await S.get("d.style.glow > 0 && d.cues.some(c => c.tr === 'Übersetzt') && !d.dirty"));
  await S.end(theme);
};

// ─── Samples, styles, translation ─────────────────────────────────────────────
jobs.samples = async () => {
  const S = await session({}, '?new=song'), { page } = S;
  await page.waitForFunction(() => subtitleStudio.state.active?.cues.length === 8); check('?new= opens a sample', await S.get('d.setup.lang') === 'en');
  const ids = await page.evaluate(() => subtitleStudio.SAMPLES.map(s => s.id));
  for (const id of ids) {
    await S.sample(id); const r = await page.evaluate(async () => { const { problems } = await import('./js/checks.js'), d = subtitleStudio.state.active; return { n: d.cues.length, bad: [...problems(d.cues, d.limits)].map(([i, k]) => [d.cues.find(c => c.id === i).text, k.join()]), dirty: d.dirty }; });
    check(`sample ${id}: no problems`, r.n > 3 && !r.dirty && (id === 'broken' ? r.bad.length > 3 : !r.bad.length), r.bad);
  }
  // No sample has problems in any language
  const all = await page.evaluate(async () => { const { problems } = await import('./js/checks.js'), { sampleData, SAMPLES } = await import('./js/samples.js'), { SubDoc } = await import('./js/doc.js'), bad = []; for (const l of ['de', 'fr', 'es', 'cs', 'pl']) for (const s of SAMPLES) if (s.id !== 'broken') { const d = new SubDoc('x', (await sampleData(s.id, l)).data); for (const [i, k] of problems(d.cues, d.limits)) bad.push(`${l} ${s.id} ${k}: ${d.cues.find(c => c.id === i).text}`); } return bad; });
  check('samples in the other languages: no problems', !all.length, all.join('\n'));
  // Every style draws something, inside the picture
  const drawn = await page.evaluate(async () => {
    const { STYLES, loadFont, cleanStyle } = await import('./js/styles.js'), { drawCues } = await import('./js/render.js'), bad = [];
    for (const [W, H] of [[640, 360], [360, 640]]) for (const s of STYLES) {
      await loadFont(s.style.font); const c = new OffscreenCanvas(W, H), x = c.getContext('2d'), b = drawCues(x, W, H, [{ id: 'a', start: 0, end: 2000, text: 'Some words to read\nand a second line' }], cleanStyle(s.style), 1900)[0], px = x.getImageData(0, 0, W, H).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 100) n++;
      if (!b || n < 300 || b.x < -2 || b.y < 0 || b.x + b.w > W + 2 || b.y + b.h > H) bad.push([s.id, W, n, b]);
    } return bad;
  });
  check('32 styles fit into wide and tall pictures', !drawn.length, drawn);
  // Translation by hand
  await S.sample('travel'); await page.keyboard.press('2'); await S.run('translateTool'); await page.screenshot({ path: `${out}/translate.png` });
  await page.click('#trCopy'); const copied = await page.evaluate(() => navigator.clipboard.readText()); check('copy text is numbered', /^\[1\] Good morning from the harbour!\n\[2\] It is half past five and/.test(copied), copied);
  await page.locator('.dialog textarea').fill('[1] Guten Morgen aus dem Hafen! [2] Es ist halb sechs, und die Boote kommen gerade zurück.\n[7] Hat sich gelohnt.'); await page.click('#trPaste'); await S.wait(300);
  const tr = await S.get('d.cues.map(c => c.tr)'); check('pasted translation finds its lines', tr[0] === 'Guten Morgen aus dem Hafen!' && /\n/.test(tr[1]) && !tr[2] && tr[6] === 'Hat sich gelohnt.', tr);
  check('translation is exported on its own', /Hafen/.test(await page.evaluate(() => subtitleStudio.tools.textFile(subtitleStudio.state.active, 'srt', { which: 'tr' }))) && !/harbour/.test(await page.evaluate(() => subtitleStudio.tools.textFile(subtitleStudio.state.active, 'srt', { which: 'tr' }))));
  // The browser's own translator, played by a stand-in
  await page.evaluate(() => { window.Translator = { availability: async () => 'downloadable', create: async o => { o.monitor?.({ addEventListener: (n, f) => f({ loaded: 0.5 }) }); return { translate: async s => s.toUpperCase(), destroy() {} }; } }; });
  await S.sample('recipe'); await page.keyboard.press('2'); await page.evaluate(() => subtitleStudio.state.active.change('x', d => { d.setup_({ trLang: 'de' }); d.set(d.cues[0].id, { text: '<i>Today we are making</i>' }); })); await S.run('translateTool'); await page.waitForSelector('#trAuto:not(:disabled)'); await page.click('#trAuto'); await S.wait(400);
  const up = await S.get('d.cues.map(c => c.tr)'); check('automatic translation, with format', up.every(Boolean) && up[0] === '<i>TODAY WE ARE MAKING</i>', up);
  await page.screenshot({ path: `${out}/translated.png` });
  const div = await page.evaluate(async () => (await import('./js/translate.js')).divide('eins zwei drei, vier fünf sechs', [14, 14])); check('sentence divided at the comma', div.join('|') === 'eins zwei drei,|vier fünf sechs', div);
  const ja = await page.evaluate(async () => (await import('./js/translate.js')).divide('今日はとても簡単な、おいしいスープを作ります。', [14, 14])); check('sentence without spaces divided too', ja.length === 2 && ja.every(x => x.length > 5) && ja.join('') === '今日はとても簡単な、おいしいスープを作ります。', ja);
  const js = await page.evaluate(async () => (await import('./js/formats.js')).parse(JSON.stringify([{ start: 1, end: 3, text: 'Hello' }, { start: 4, end: 6, text: 'there' }], null, 2), 'a.json')); check('indented JSON list keeps its times', js.cues?.length === 2 && js.cues[1].start === 4000, js);
  await S.end('samples');
};

// ─── Video ────────────────────────────────────────────────────────────────────
jobs.video = async () => {
  const S = await session(), { page } = S;
  // 4 seconds: a tone from 1 to 2 s, silence otherwise
  const wav = () => { const r = 16000, n = r * 4, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(r, 24); b.writeUInt32LE(r * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = r; i < r * 2; i++) b.writeInt16LE(Math.sin(i / 6) * 16000, 44 + i * 2); return b; };
  fs.writeFileSync(`${out}/tone.wav`, wav());
  const load = (file, type) => page.evaluate(([n, b, ty]) => subtitleStudio.openFiles([new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type: ty })]).then(() => subtitleStudio.state.active.media?.reading).then(() => 1), [path.basename(file), fs.readFileSync(file).toString('base64'), type]);
  await S.open('a.srt', '1\n00:00:01,000 --> 00:00:02,000\nONE\n\n2\n00:00:03,000 --> 00:00:04,000\nTWO\n');
  await load(`${out}/tone.wav`, 'audio/wav');
  check('sound: length and waveform', await S.get('Math.abs(d.media.duration - 4000) < 60 && d.media.kind === "audio" && d.media.peaks[50] < 0.01 && d.media.peaks[150] > 0.4 && d.media.peaks[250] < 0.01'));
  const sp = await page.evaluate(async () => { const s = await (await import('./js/media.js')).speechSamples(subtitleStudio.state.active.media); const e = (a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(s[i])); return m; }; return [s.length, e(0, 15000), e(18000, 30000), e(34000, 60000)]; }); check('sound for speech recognition', Math.abs(sp[0] - 64000) < 900 && sp[1] < 0.02 && sp[2] > 0.4 && sp[3] < 0.02, sp);
  await page.evaluate(() => { subtitleStudio.player.seek(900); subtitleStudio.player.play(); }); await S.wait(700); const ms = await page.evaluate(() => { const t = subtitleStudio.player.time; subtitleStudio.player.pause(); return t; }); check('it plays', ms > 1100 && ms < 2400, ms);
  await page.evaluate(() => subtitleStudio.actions.playCue()); await page.waitForFunction(() => !subtitleStudio.player.playing); check('plays one subtitle only', await page.evaluate(() => Math.abs(subtitleStudio.player.time - 2000) < 150));
  // A video from the background and the sound, then subtitles into that video
  const burn = async (size, type) => { await S.run('burnTool'); const s = page.locator('.dialog select'); await s.nth(0).selectOption(type); await s.nth(1).selectOption(size); if (type === 'webm') await page.screenshot({ path: `${out}/burn.png` }); return S.save(() => page.click('.dialog .btn.primary')); };
  const a = await burn('480', 'webm'); check('background video written', fs.statSync(a).size > 10000, fs.statSync(a).size);
  await S.open('b.srt', '1\n00:00:02,200 --> 00:00:02,900\nMIDDLE\n'); await page.evaluate(() => subtitleStudio.actions.useStyle('sun')); await load(a, 'video/webm');
  check('the video opens: size, length, sound', await S.get('d.media.kind === "video" && d.media.width === 854 && d.media.height === 480 && Math.abs(d.media.duration - 4000) < 120 && d.media.peaks?.[150] > 0.2'), await S.get('[d.media.width, d.media.height, d.media.duration, d.media.peaks?.[150]]'));
  await page.evaluate(() => subtitleStudio.player.seek(2500)); await S.wait(300); await page.screenshot({ path: `${out}/video.png` });
  const b = await burn('0', 'mp4'); await S.open('c.srt', '1\n00:00:00,100 --> 00:00:00,200\nx\n'); await load(b, 'video/mp4');
  const yellow = async t => page.evaluate(async s => { const v = subtitleStudio.player.video; v.currentTime = s; await new Promise(r => { v.onseeked = r; }); const c = new OffscreenCanvas(v.videoWidth, v.videoHeight), x = c.getContext('2d'); x.drawImage(v, 0, 0); const p = x.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < p.length; i += 4) if (p[i] > 200 && p[i + 1] > 170 && p[i + 2] < 90) n++; return n; }, t);
  const y = [await yellow(1.5), await yellow(2.5), await yellow(3.4)]; check('subtitle is in the picture, at its time only', y[0] < 50 && y[1] > 2000 && y[2] < 50, y);
  check('the sound came along', await S.get('d.media.peaks?.[150] > 0.2 && d.media.peaks[50] < 0.05'));
  await S.end('video');
};

// ─── Entry pages, phone ───────────────────────────────────────────────────────
jobs.phone = async () => {
  const S = await session({ ...devices['iPhone 13'], defaultBrowserType: undefined }), { page } = S;
  await page.screenshot({ path: `${out}/phone-start.png` });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  check('phone: start screen fits', await wide());
  await S.sample('tips'); await S.wait(300); await page.screenshot({ path: `${out}/phone-edit.png` }); check('phone: editor fits', await wide());
  await page.tap('.cue:nth-child(2) .c-text'); await S.wait(150); await page.tap('.cue:nth-child(2) textarea'); await page.keyboard.press('Control+End'); await page.keyboard.type('!'); check('phone: writing', (await S.cues())[1][2].endsWith('!'), (await S.cues())[1]);
  await page.tap('#toolbar [data-id="view-look"]'); await S.wait(200); await page.tap('#toolbar [data-id="sidebar"]'); await S.wait(500); await page.screenshot({ path: `${out}/phone-side.png` }); await page.evaluate(() => document.querySelector('#mBackdrop').click()); await S.wait(300);
  await page.tap('#toolbar [data-id="inspector"]'); await S.wait(400); await page.screenshot({ path: `${out}/phone-style.png` }); await page.evaluate(() => document.querySelector('#mBackdrop').click()); await S.wait(300);
  await page.evaluate(() => subtitleStudio.actions.openBilingual().then(() => 1)); await S.wait(300); await page.screenshot({ path: `${out}/phone-translate.png` }); check('phone: translation fits', await wide());
  await page.evaluate(() => subtitleStudio.startTap()); await S.wait(300); await page.screenshot({ path: `${out}/phone-tap.png` }); await page.evaluate(() => subtitleStudio.stopTap());
  await S.run('exportTool'); await S.wait(200); await page.screenshot({ path: `${out}/phone-export.png` });
  await S.end('phone');
};

// ─── A long film ──────────────────────────────────────────────────────────────
jobs.long = async () => {
  const S = await session(), { page } = S, body = Array.from({ length: 2000 }, (_, i) => `${i + 1}\n${new Date(i * 3000).toISOString().slice(11, 23).replace('.', ',')} --> ${new Date(i * 3000 + 2500).toISOString().slice(11, 23).replace('.', ',')}\nLine number ${i + 1}\n`).join('\n');
  const t0 = Date.now(); await S.open('long.srt', body); await S.wait(50); const ms = Date.now() - t0; check('2000 subtitles open quickly', ms < 6000, ms);
  const edit = await page.evaluate(() => { const d = subtitleStudio.state.active, t = performance.now(); for (let i = 0; i < 10; i++) { d.change('x', x => x.set(x.cues[5].id, { text: `T${i}` })); document.body.offsetHeight; } return (performance.now() - t) / 10; }); check('typing stays quick', edit < 120, edit);
  await S.end('long');
};

await Promise.all([0, 1].map(async () => { for (;;) { const k = Object.keys(jobs).find(x => !only || only.split(',').includes(x)); if (!k) return; const job = jobs[k]; delete jobs[k]; await job().catch(e => { failed++; console.log(`✗ ${k} stopped: ${e.stack}`); }); } }));
await browser.close();
console.log(`${count - failed} of ${count} checks passed`);
process.exit(failed ? 1 : 0);
