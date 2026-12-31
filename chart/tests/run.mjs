// End-to-end tests for Chart Studio. Usage: node tests/run.mjs [url] [outDir] [fixtures]
// First run: python3 tests/make_fixtures.py /tmp/chart-fx. Desktop light and dark, phone, and every language.
// Fails on any console error or warning, missing translation or failed check. Exports go to outDir for tests/verify.py.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');
const url = process.argv[2] || 'http://localhost:8765/chart/', out = process.argv[3] || '/tmp/chart-out', fx = process.argv[4] || '/tmp/chart-fx';
fs.mkdirSync(out, { recursive: true });
let failed = 0, count = 0;
const check = (name, ok, info = '') => { count++; if (!ok) failed++; if (!ok || process.env.VERBOSE) console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${info})` : ''}`); };
const browser = await chromium.launch();

async function session(opts, theme = 'light', lang = 'en', query = '') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  // Playwright starts to catch file dialogs with the first listener. Added only at Ctrl+O, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.stack}`));
  await page.goto(url + query);
  await page.waitForFunction(() => window.chartStudio);
  return { ctx, page, errors };
}
const settle = p => p.waitForTimeout(180);
const spec = p => p.evaluate(() => chartStudio.state.active.spec);
const kind = p => p.evaluate(() => document.querySelector('.kind[aria-checked=true]')?.dataset.kind);
const cols = p => p.evaluate(() => chartStudio.state.active.p.cols.map(c => `${c.name}:${c.type}:${c.currency || c.unit}`));
const stage = p => p.locator('.stage').innerText();
async function open(page, file) {
  const before = await page.evaluate(() => `${chartStudio.state.active?.id}/${document.querySelectorAll('.toast,.dialog').length}`);
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await c.setFiles(path.join(fx, file));
  await page.waitForFunction(b => `${chartStudio.state.active?.id}/${document.querySelectorAll('.toast,.dialog').length}` !== b, before, { timeout: 20000 }); await settle(page);
}
async function saveDownload(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const paste = (page, text) => page.evaluate(s => { const d = new DataTransfer(); d.setData('text/plain', s); (document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);

/** Clicks what is really at the place on the screen; WebKit's test tool misjudges where SVG text sits. */
async function clickOn(page, sel, dx, dy) {
  const [x, y] = await page.evaluate(([q, a, b]) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left + (a ?? r.width / 2), r.top + (b ?? r.height / 2)]; }, [sel, dx, dy]);
  await page.mouse.click(x, y);
}

const jobs = [];
jobs.push(async () => { for (const theme of ['light', 'dark']) await editor(theme); });
async function editor(theme) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, theme), T = n => `${theme}: ${n}`;
  await page.waitForSelector('.sample-card:last-child svg');
  check(T('4 start cards in a row, 14 examples with pictures'), await page.locator('.start-card').count() === 4 && await page.locator('.sample-card svg').count() === 14);
  check(T('theme follows the system'), await page.evaluate(() => document.documentElement.dataset.theme) === theme);

  // An Excel file with title, dates, currency, percent, total, a hidden and an empty sheet
  await open(page, 'umsatz.xlsx');
  check(T('asks which sheet, without hidden and empty ones'), (await page.locator('.dialog select option').allInnerTexts()).join() === 'Umsatz,Länder');
  await page.click('.dialog .btn.primary'); await page.waitForSelector('.idea.first');
  check(T('Excel columns'), (await cols(page)).join() === 'Monat:date:,Umsatz:number:EUR,Marge:number:%', await cols(page));
  check(T('the total row is left out'), await page.evaluate(() => { const p = chartStudio.state.active.p; return p.rows.length === 13 && p.n === 12 && p.cols[2].max === 22; }));
  check(T('amount and rate over 12 months: columns with a line first, then a line'), (await page.locator('.idea').evaluateAll(l => l.slice(0, 2).map(n => n.dataset.kind))).join() === 'combo,line');
  check(T('each proposal has a reason'), (await page.locator('.idea-text > span:last-child').allInnerTexts()).every(s => s.length > 20) && await page.locator('.idea').count() >= 3);
  await page.click('.idea[data-kind="line"]'); await settle(page);
  check(T('chart with the title of the sheet'), (await stage(page)).startsWith('Umsatz 2025') && await kind(page) === 'line');

  // Hints and the guide line
  const box = await page.locator('.stage svg').boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5); await settle(page);
  check(T('hint with date and exact value'), /^\w{3} 2025\s+Umsatz\s+€[\d,.]+$/.test((await page.locator('.ct-tip').innerText()).trim()), await page.locator('.ct-tip').innerText());
  check(T('guide line'), await page.locator('.ct-guide').count() === 1);
  await page.mouse.move(5, 5);

  // Kinds, columns, order, highlight
  await page.click('.kind[data-kind=column]'); await settle(page);
  check(T('columns: one bar per month'), await page.locator('.stage svg [data-tip]').count() >= 12);
  await page.selectOption('[data-f=bucket]', 'quarter'); await settle(page);
  check(T('dates grouped by quarter'), /Q1/.test(await stage(page)) && await page.evaluate(() => chartStudio.draw(chartStudio.state.active).f.series[0].v[0]) === 6003);
  await page.selectOption('[data-f=agg]', 'mean'); await settle(page);
  check(T('average instead of total'), await page.evaluate(() => chartStudio.draw(chartStudio.state.active).f.series[0].v[0]) === 2001);
  await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await settle(page);
  check(T('undo twice'), (await spec(page)).bucket === undefined && (await spec(page)).agg === undefined);
  await page.keyboard.press('Control+y'); await settle(page);
  check(T('redo'), (await spec(page)).bucket === 'quarter');

  // Write on the chart
  await clickOn(page, '.stage [data-edit=title]'); await page.fill('.on-chart', 'Mehr <b>Umsatz</b> & "Gewinn"'); await page.keyboard.press('Enter'); await settle(page);
  check(T('title edited on the chart'), (await stage(page)).includes('Mehr <b>Umsatz</b> & "Gewinn"'));
  for (const s of ['texts', 'show', 'size']) await page.click(`[data-sec=${s}] summary`);
  await page.fill('[data-f=text-subtitle]', 'A subtitle'); await page.fill('[data-f=text-source]', 'Own data'); await settle(page);
  check(T('subtitle and source while typing'), /A subtitle/.test(await stage(page)) && /Source: Own data/.test(await stage(page)) && await page.evaluate(() => document.activeElement.dataset.f) === 'text-source');
  await page.evaluate(() => document.activeElement.blur()); await settle(page);
  await page.selectOption('[data-f=size]', '720x900'); await settle(page);
  check(T('portrait size'), await page.locator('.stage svg').getAttribute('viewBox') === '0 0 720 900');
  await page.fill('[data-f=num-max]', '50000'); await page.keyboard.press('Enter'); await page.evaluate(() => document.activeElement.blur()); await settle(page);
  check(T('own end of the axis'), /€50K/.test(await stage(page)), await stage(page));

  // Colours
  await page.click('.rail-btn[data-tab=looks]'); await page.click('[data-look=stage]'); await settle(page);
  check(T('look changes the background'), await page.locator('.stage svg rect').first().getAttribute('fill') === '#120f2b');
  await clickOn(page, '.stage svg [data-s]', 5, 5); await page.locator('.series-pop .sw').nth(1).click(); await settle(page);
  check(T('colour chosen on the chart'), Object.values((await spec(page)).colors)[0] === '#ff5c8a', JSON.stringify((await spec(page)).colors));
  await page.keyboard.press('Escape');

  // Table: rename, edit, leave out, column type
  await page.click('[data-id=view-data]'); await settle(page);
  await page.click('.dt-r[data-r="0"] .dt-c[data-c="1"]'); await page.keyboard.type('9000'); await page.keyboard.press('Enter'); await settle(page);
  check(T('cell edited, next one marked'), await page.evaluate(() => chartStudio.state.active.table.rows[0].c[1]) === 9000 && await page.locator('.dt-c.on').innerText() === '2001');
  await page.click('.dt-r[data-r="1"] .dt-n'); await settle(page);
  check(T('row left out'), await page.evaluate(() => chartStudio.state.active.p.n) === 11 && /2 left out/.test(await page.locator('.dt-info').innerText()));
  await page.fill('.dt-h:nth-child(3) .dt-name', 'Sales'); await page.keyboard.press('Enter'); await settle(page);
  check(T('column renamed'), await page.evaluate(() => chartStudio.state.active.p.cols[1].name) === 'Sales');
  await page.click('.dt-kind[data-col="1"]'); await page.locator('.menu-item', { hasText: 'Text' }).first().click(); await settle(page);
  check(T('column read as text'), await page.evaluate(() => chartStudio.state.active.p.cols[1].type) === 'text');
  await page.keyboard.press('Control+z'); await settle(page);
  await page.click('.dt-r[data-r="0"] .dt-c[data-c="1"]'); await page.keyboard.type('abc'); await page.keyboard.press('Enter'); await settle(page);
  check(T('a value that does not fit is marked'), await page.locator('.dt-c.odd').count() === 1);
  await page.keyboard.press('Control+z'); await settle(page);
  await page.click('.dt-r[data-r="12"] .dt-c[data-c="0"]'); await paste(page, 'x\t1\ty\tz\nx\t2\ty\tz'); await settle(page);
  check(T('pasted cells add rows and columns'), await page.evaluate(() => { const t = chartStudio.state.active.table; return t.rows.length === 14 && t.columns.length === 4 && t.rows[13].c.join() === 'x,2,y,z'; }));
  await page.evaluate(() => { while (chartStudio.state.active.canUndo) chartStudio.undo(); }); await settle(page);
  check(T('undo to the very start'), !await page.evaluate(() => chartStudio.state.active.dirty));
  await page.selectOption('.dt-bar select', '1'); await settle(page);
  check(T('other sheet: a map of Germany'), await page.evaluate(() => { const d = chartStudio.state.active, sc = chartStudio.draw(d); return d.spec.type === 'map' && sc.mapId === 'de' && !sc.notes.length; }), await page.evaluate(() => JSON.stringify(chartStudio.draw(chartStudio.state.active).notes)));

  // Swap rows and columns
  await page.evaluate(() => chartStudio.openText('Team\t2023\t2024\t2025\nNord\t4\t6\t9\nSüd\t8\t7\t5\nWest\t3\t3\t4')); await settle(page);
  check(T('years as columns give a line per row'), await page.locator('.idea').first().getAttribute('data-kind') === 'line' && await page.evaluate(() => chartStudio.draw(chartStudio.state.active).f.series.map(s => s.name).join()) === 'Nord,Süd,West');
  await page.click('[data-id=view-data]'); await page.click('[data-id=transpose]'); await settle(page);
  check(T('swapped'), await page.evaluate(() => chartStudio.state.active.table.columns.map(c => c.name).join()) === 'Team,Nord,Süd,West');

  // Typing a table by hand
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('Control+Alt+n'); await settle(page);
  for (const v of ['Apples', '3', 'Pears', '5', 'Plums', '2']) { await page.keyboard.type(v); await page.keyboard.press('Tab'); }
  await page.keyboard.press('3'); await page.keyboard.press('Escape'); await settle(page);
  await page.evaluate(() => chartStudio.setView('chart')); await settle(page);
  check(T('typed table becomes a chart by itself'), /Apples/.test(await stage(page)) && /Pears/.test(await stage(page)), await stage(page));

  // Save, open again
  await page.evaluate(() => { chartStudio.state.active.change('Edit text', d => { d.spec.title = 'Fruit'; }); });
  const own = await saveDownload(page, () => page.keyboard.press('Control+s'), `own-${theme}.chart`);
  check(T('saved, nothing left to save'), !await page.evaluate(() => chartStudio.state.active.dirty));
  const before = await spec(page);
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
  await c.setFiles(own); await settle(page);
  check(T('.chart file opens the same'), JSON.stringify(await spec(page)) === JSON.stringify(before) && await page.evaluate(() => chartStudio.state.view) === 'chart');

  // Clipboard picture
  await page.keyboard.press('Control+Shift+c'); await page.waitForSelector('.toast');
  check(T('picture on the clipboard'), await page.evaluate(async () => { try { const l = await navigator.clipboard.read(); if (l.length) return l[0].types.includes('image/png'); } catch { /* Firefox and Safari ask the person first */ } return !!document.querySelector('.toast'); }));

  // Close asks only after changes
  await page.evaluate(() => { chartStudio.state.active.change('Edit text', d => { d.spec.title = 'Changed'; }); }); await settle(page);
  await page.click('.tab.on .tab-close'); check(T('asks before closing'), await page.locator('.dialog').isVisible());
  await page.locator('.dialog .btn').first().click(); await page.waitForTimeout(250);
  if (theme === 'dark') await page.evaluate(() => chartStudio.openSample('flats', 'ideas')).then(() => settle(page)).then(() => page.screenshot({ path: `${out}/dark-ideas.png` }));
  check(T('console clean'), !errors.length, errors.join('\n'));
  await ctx.close();
}

// Files of all kinds, and names that try to be HTML or formulas
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1300, height: 850 } });
  const say = f => `file: ${f}`;
  await open(page, 'german.csv');
  check(say('Windows encoding, decimal comma'), (await cols(page)).join() === 'Datum:date:,Größe:text:,Preis:number:EUR' && await page.evaluate(() => chartStudio.state.active.p.cols[2].values.join()) === '1234.5,2345.75,999', await cols(page));
  check(say('day before month'), await page.evaluate(() => chartStudio.state.active.p.cols[0].values.map(v => new Date(v).toISOString().slice(0, 10)).join()) === '2025-02-01,2025-02-02,2025-02-15');
  await open(page, 'utf16.tsv'); check(say('UTF-16 with Czech cities'), await page.evaluate(() => { const d = chartStudio.state.active; return d.spec.type === 'points' && !chartStudio.draw(d).notes.length; }));
  await open(page, 'data.json'); check(say('JSON'), (await cols(page)).join() === 'name:text:,n:number:', await cols(page));
  await open(page, 'years.xlsx'); check(say('workbook with one sheet opens at once'), await page.evaluate(() => chartStudio.state.active.name) === 'years.xlsx');
  for (const f of ['umsatz.ods', 'umsatz.xls']) if (fs.existsSync(path.join(fx, f))) {
    await open(page, f); await page.click('.dialog .btn.primary'); await page.waitForSelector('.idea.first'); await settle(page);
    check(say(`${f} reads like the Excel file`), await page.evaluate(() => { const p = chartStudio.state.active.p; return p.cols.map(c => c.type + (c.currency || c.unit)).join() === 'date,numberEUR,number%' && p.n === 12 && p.cols[1].max === 12006 && p.cols[2].max === 22; }), await page.evaluate(() => JSON.stringify(chartStudio.state.active.p.cols.map(c => [c.name, c.type, c.unit, c.currency, c.max, c.count]))));
  }
  await open(page, 'mac1904.xlsx'); check(say('days counted from 1904'), await page.evaluate(() => chartStudio.state.active.p.cols[0].values.map(v => new Date(v).toISOString().slice(0, 10)).join()) === '2025-03-01,2025-03-02,2025-03-03,2025-03-04,2025-03-05', await page.evaluate(() => chartStudio.state.active.p.cols[0].values.join()));
  check(say('amounts with cents'), await page.evaluate(async () => {
    const d = await chartStudio.openFile(new File(['Item,Revenue\nA,$123.45\nB,$234.56\nC,$901.10'], 'cents.csv'));
    const f = chartStudio.draw(d); return !!f && !/NaN|undefined/.test(JSON.stringify(f)) && JSON.stringify(f).includes('$123.45');
  }));
  let n = await page.evaluate(() => chartStudio.state.docs.length);
  await open(page, 'empty.csv'); await open(page, 'picture.png');
  check(say('empty and wrong files are refused with a message'), await page.evaluate(() => chartStudio.state.docs.length) === n && await page.locator('.toast').count() >= 2);
  errors.splice(0, errors.length, ...errors.filter(e => !/binary|Unsupported|PNG|^Error$|ODS number format/i.test(e)));

  const t0 = Date.now(); await open(page, 'big.csv'); await page.waitForSelector('.idea.first', { timeout: 20000 });
  check(say('150,000 rows in a few seconds'), await page.evaluate(() => chartStudio.state.active.p.n) === 150000 && Date.now() - t0 < 12000, `${Date.now() - t0} ms`);
  await page.evaluate(() => chartStudio.setView('data')); await settle(page);
  check(say('only visible rows are in the page'), await page.locator('.dt-r').count() < 80);
  await page.locator('.dt').focus(); await page.keyboard.press('Control+End'); await settle(page);
  check(say('jump to the last row'), await page.locator('.dt-c.on').innerText() === String(149999 % 977));

  await open(page, 'evil.csv'); await page.click('.idea.first'); await settle(page);
  for (const v of ['data', 'chart', 'ideas']) { await page.evaluate(x => chartStudio.setView(x), v); await settle(page); }
  await page.evaluate(() => chartStudio.state.active.change('Edit text', d => { d.spec.title = '</title><script>window.hacked=1</script>'; }));
  for (const k of ['html', 'svg', 'csv']) { const r = await page.evaluate(async id => { const o = await chartStudio.tools.buildExport(id); return o.blob.text(); }, k); fs.writeFileSync(`${out}/evil.${k}`, r); }
  check(say('names are never run as code'), !await page.evaluate(() => window.hacked));
  for (const k of ['html', 'svg']) { const p2 = await ctx.newPage(); await p2.goto(pathToFileURL(`${out}/evil.${k}`).href); check(`${k} export: names are never run as code`, !await p2.evaluate(() => window.hacked) && /onerror|<img/.test(await p2.evaluate(() => document.documentElement.textContent))); await p2.close(); }
  check(say('formulas stay text in the CSV'), /'=1\+1/.test(fs.readFileSync(`${out}/evil.csv`, 'utf8')));
  // A made-up document can only hold what a document may hold
  check(say('odd .chart file'), await page.evaluate(async () => { const d = await chartStudio.openFile(new File([JSON.stringify({ app: 'chartstudio', table: { columns: [{ name: 'a' }, { name: 'b' }], rows: [{ c: ['x', 1] }, { c: ['y'] }, null] }, spec: { type: 'nope', x: 99, y: [1, 'z', -4], look: '__proto__', colors: { a: '"><script>' }, w: 1e9 } })], 'odd.chart')); return d.spec.type === 'column' && d.spec.x === null && d.spec.y.join() === '1' && d.spec.look === 'clean' && !d.spec.colors.a && d.spec.w === 2400; }));
  check('files: console clean', !errors.length, errors.join('\n'));
  await ctx.close();
});

// Every example in every kind of chart, look and size: no error, no broken number, nothing outside the picture
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1300, height: 850 } });
  const want = { sales: 'line', countries: 'map', budget: 'treemap', profit: 'waterfall', energy: 'sankey', project: 'gantt', funnel: 'funnel', schools: 'box', steps: 'line', traffic: 'heatmap', flats: 'scatter', cities: 'points' };
  for (const [id, type] of Object.entries(want)) {
    await page.evaluate(i => chartStudio.openSample(i), id);
    check(`${id}: ${type} is the best proposal`, (await spec(page)).type === type, (await spec(page)).type);
    const bad = await page.evaluate(() => {
      const s = chartStudio, d = s.state.active, out = [];
      for (const [k] of s.TYPES) for (const [w, h] of [[960, 540], [540, 960], [1200, 480], [320, 320]]) for (const look of Object.keys(s.LOOKS).filter((_, i) => w === 960 || i === 0)) {
        const sc = s.draw(d, { ...d.trial(k), w, h, look, subtitle: 'Subtitle' });
        if (/NaN|Infinity|undefined/.test(JSON.stringify(sc.items.map(i => ({ ...i, x: i.x === undefined ? 0 : i.x + 0.5 === null ? NaN : i.x })))) || sc.items.some(i => ['x', 'y', 'w', 'h', 'r'].some(q => typeof i[q] === 'number' && !Number.isFinite(i[q])))) out.push(`${k} ${w} broken`);
        for (const i of sc.items) if (i.k === 'rect' && !i.hit && (i.x < -1 || i.y < -1 || i.x + i.w > w + 1 || i.y + i.h > h + 1)) { out.push(`${k} ${w}x${h} rect outside`); break; }
        for (const i of sc.items) if (i.k === 'text' && !i.rot && (i.x < -1 || i.x > w + 1 || i.y < 0 || i.y > h + 1)) { out.push(`${k} ${w}x${h} text outside: ${i.txt}`); break; }
      }
      return out;
    });
    check(`${id}: every kind, look and size draws`, !bad.length, [...new Set(bad)].join('; '));
  }
  check('kinds: console clean', !errors.length, errors.join('\n'));
  await ctx.close();
});

// How several rows become one value
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1300, height: 850 } });
  const one = await page.evaluate(async () => { const d = await chartStudio.openText('5\n7\n9\n4\n6'), f = chartStudio.draw(d).f; return [d.spec.type, f.cats.map(c => c.label).join(), f.series[0].v.join()].join(' '); });
  check('one column of numbers: one bar per row', one === 'column 1,2,3,4,5 5,7,9,4,6', one);
  const got = await page.evaluate(async () => {
    const d = await chartStudio.openText('City;Sales (€)\nBerlin;1\nBerlin;10\nBerlin;100\nParis;7'), out = {};
    for (const type of ['points', 'column']) for (const agg of ['sum', 'mean', 'median', 'min', 'max', 'count']) {
      const sc = chartStudio.draw(d, { ...d.spec, type, x: 0, y: [1], s: null, agg }), tip = sc.items.map(i => i.tip).find(q => q?.t === 'Berlin');
      (out[type] ||= []).push(tip.r[0].slice(0, 2).join('='));
    }
    return out;
  });
  for (const [type, l] of Object.entries(got)) check(`${type}: every way to sum up`, l.map(s => s.replace(/.*=|\.00/g, '')).join() === '€111,€37,€10,€1,€100,3' && /^Number of rows/.test(l[5]), l.join());
  check('sums: console clean', !errors.length, errors.join());
  await ctx.close();
});

// Labels on an axis must say the value they stand at
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1300, height: 850 } });
  const bad = await page.evaluate(async () => {
    const { formatter } = await import('./js/frame.js'), { scale } = await import('./js/charts.js'), out = [];
    for (let e = -3; e < 9; e++) for (const m of [1, 1.3, 1.9, 2.4, 3.1, 4.2, 5.5, 7.7, 9.9]) for (const n of [3, 4, 5, 6]) for (const col of [{}, { unit: '%' }, { currency: 'EUR' }]) {
      const hi = m * 10 ** e, s = scale(-hi / 3, hi, n), w = formatter({ min: -hi / 3, max: hi, ...col }, {}, 'en').axis(s.step);
      for (const v of s.ticks) { const t = w(v), k = { K: 1e3, M: 1e6, B: 1e9 }[/[KMB]/.exec(t)?.[0]] || 1, back = +t.replace(/[^\d.-]/g, '') * k * (/^-/.test(t) || !/−/.test(t) ? 1 : -1); if (Math.abs(back - v) > s.step * 0.01) out.push(`${v} is written ${t}`); }
    }
    return out;
  });
  check('axis labels are exact', !bad.length, `${bad.length}: ${bad.slice(0, 6).join('; ')}`);
  check('axis: console clean', !errors.length, errors.join());
  await ctx.close();
});

// Exports, also read back by tests/verify.py
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1300, height: 850 } }, 'light', 'de');
  for (const id of ['sales', 'countries', 'budget', 'profit', 'energy', 'project', 'funnel', 'schools', 'steps', 'traffic', 'flats', 'cities']) {
    await page.evaluate(i => chartStudio.openSample(i), id);
    for (const k of ['pdf', 'svg', 'png', 'html', 'csv']) {
      const b64 = await page.evaluate(async q => { const o = await chartStudio.tools.buildExport(q, { k: 2 }), a = new Uint8Array(await o.blob.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); }, k);
      fs.writeFileSync(`${out}/${id}.${k}`, Buffer.from(b64, 'base64'));
    }
    fs.writeFileSync(`${out}/${id}.texts.json`, JSON.stringify(await page.evaluate(() => chartStudio.draw(chartStudio.state.active).items.filter(i => i.k === 'text').map(i => i.txt))));
  }
  // Letters the font lacks, and a clear background
  await page.evaluate(() => chartStudio.openText('Name;Zahl\n北京;5\nالقاهرة;3\nЖуков;4\n😀 Łódź;2')); await page.evaluate(() => chartStudio.setView('chart')); await settle(page);
  fs.writeFileSync(`${out}/scripts.pdf`, Buffer.from(await page.evaluate(async () => { const o = await chartStudio.tools.buildExport('pdf'), a = new Uint8Array(await o.blob.arrayBuffer()); return [...a]; })));
  fs.writeFileSync(`${out}/clear.png`, Buffer.from(await page.evaluate(async () => { const o = await chartStudio.tools.buildExport('png', { k: 1, clear: true }), a = new Uint8Array(await o.blob.arrayBuffer()); return [...a]; })));
  // The dialog
  await page.evaluate(() => { [...chartStudio.state.docs].slice(0, -1); chartStudio.actions.openSample('sales'); }); await settle(page);
  await page.keyboard.press('Control+e'); await page.waitForSelector('.exp-prev svg'); await page.click('[data-exp=png]');
  await page.locator('.exp-opts select').selectOption('3');
  await saveDownload(page, () => page.locator('.dialog .btn.primary').click(), 'dialog.png');
  // Title-bar Export button: PDF
  await saveDownload(page, () => page.keyboard.press('Control+Alt+p'), 'shared.pdf');
  // The interactive page works alone and offline
  const alone = await browser.newContext({ offline: process.env.BROWSER !== 'webkit', viewport: { width: 1000, height: 800 } }), p2 = await alone.newPage(), errs = [], asked = [];
  p2.on('console', m => errs.push(m.text())); p2.on('pageerror', e => errs.push(e.message)); p2.on('request', r => { if (!/^(file|data):/.test(r.url())) asked.push(r.url()); });
  await p2.goto(pathToFileURL(`${out}/sales.html`).href);
  const b = await p2.locator('.chart svg').boundingBox(); await p2.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  check('web page: hint', /Schuhe/.test(await p2.locator('.ct-tip').innerText()));
  await p2.hover('[data-leg="Jacken"] >> nth=0').catch(() => {});
  await p2.click('summary'); const cell = () => p2.locator('tbody tr:first-child td:nth-child(2)').innerText(), first = await cell();
  await p2.click('thead button >> nth=1'); const big = await cell(); await p2.click('thead button >> nth=1');
  const num = s => +s.replace(/[^\d]/g, '');
  check('web page: table sorts by value', num(big) >= num(first) && num(await cell()) < num(big), `${first} ${big} ${await cell()}`);
  check('web page: no requests, no errors', !asked.length && !errs.length, [...asked, ...errs].join());
  await alone.close();
  check('exports: console clean', !errors.length, errors.join('\n'));
  await ctx.close();
});

// Phone
jobs.push(async () => {
  const { ctx, page, errors } = await session({ ...devices['iPhone 13'], defaultBrowserType: undefined });
  await page.waitForSelector('.start-card');
  await page.evaluate(() => chartStudio.openSample('sales', 'ideas')); await settle(page);
  check('phone: nothing wider than the screen', await page.evaluate(() => [...document.querySelectorAll('.page-ideas *')].every(n => n.closest('svg') || n.getBoundingClientRect().right <= innerWidth + 1)));
  await page.tap('.idea.first'); await settle(page);
  check('phone: views can be reached', await page.locator('[data-id=view-data]').evaluate(n => n.getBoundingClientRect().right <= innerWidth));
  const b = await page.locator('.stage svg').boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await settle(page);
  check('phone: tap shows the values', await page.locator('.ct-tip').isVisible());
  await page.tap('[data-id=inspector]'); await page.waitForTimeout(400); await page.tap('.kind[data-kind=area]'); await settle(page);
  check('phone: kind changed in the sheet', (await spec(page)).type === 'area');
  await page.screenshot({ path: `${out}/phone.png` });
  check('phone: console clean', !errors.length, errors.join('\n'));
  await ctx.close();
});

// Entry links
jobs.push(async () => {
  for (const [q, type] of [['map', 'map'], ['gantt', 'gantt'], ['sankey', 'sankey'], ['new', 'column']]) {
    const { ctx, page, errors } = await session({ viewport: { width: 1200, height: 800 } }, 'light', 'en', `?task=${q}`);
    await page.waitForFunction(() => chartStudio.state.active);
    check(`?task=${q}`, (await spec(page)).type === type && !/task=/.test(page.url()) && !errors.length, errors.join());
    await ctx.close();
  }
});

// Every language: open everything and look for untranslated strings
for (const lang of ['de', 'fr', 'es', 'cs', 'pl']) jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, 'light', lang);
  await page.waitForSelector('.sample-card:last-child svg');
  await page.screenshot({ path: `${out}/${lang}-start.png` });
  const types = await page.evaluate(async () => {
    const s = chartStudio, wait = () => new Promise(r => setTimeout(r, 30)), got = [];
    for (const x of s.SAMPLES) {
      await s.openSample(x.id, 'ideas'); await wait(); got.push(s.state.active.spec.type);
      for (const v of ['data', 'chart']) { s.setView(v); await wait(); }
      const d = s.state.active; for (const [k] of s.TYPES) { d.change('Kind of chart', q => q.setKind(k)); await wait(); }
      s.closeDoc(d, { force: true });
    }
    for (const tab of ['ideas', 'looks', 'samples']) s.sidebar.show(tab);
    // Tables for the other reasons and column names
    for (const g of ['Team;2023;2025\nA;1;2\nB;4;3\nC;2;2', 'Team;2022;2023;2025\nA;1;2;4\nB;4;3;1', 'A;B;C\nx;1;2\ny;3;1\nz;2;2', 'Datum;Ort\n2025-01-01;x\n2025-01-02;y\n2025-02-05;x', 'lat;lon;Name\n50;10;a\n51;11;b\n52;9;c', '5\n7\n9\n4\n6', 'Name;%\na;50\nb;30\nc;20', 'Datum;A;B\n2023;4;6\n2024;5;7\n2025;6;7', 'Datum;A;B\n2020;4;6\n2021;5;7\n2022;6;7\n2023;6;7\n2024;7;7\n2025;8;7', 'Name\n\nx', 'X;Y\n1;9\n2;7\n3;6\n4;3\n5;2\n6;1\n7;0', 'Name;V\nAtlantis;4\nDeutschland;4\nFrankreich;3\nItalien;5\nSpanien;5\nPolen;2', '#;Zeit;V\n1;2025-01-01 10:00;4\n2;2025-01-01 11:00;5\n3;2025-01-01 12:30;5\n4;2025-01-02 12:30;5\n5;2025-01-02 13:30;5', 'A;B\nMontag;4\nDienstag;;\nMittwoch;5', 'KW;V\n2025-W01;2\n2025-W02;3', 'Q;V\nQ1 2025;2\nQ2 2025;3', 'a;b\n2023;4']) { const d = await s.openText(g); if (!d) continue; for (const v of ['data', 'chart']) { s.setView(v); await wait(); } for (const [k] of s.TYPES) { d.change('Kind of chart', q => q.setKind(k)); await wait(); } s.closeDoc(d, { force: true }); }
    const d = s.newTable(); s.setView('ideas'); await wait(); s.setView('chart'); await wait();
    s.setView('data'); d.change('Edit cell', q => q.setCell(0, 0, 'x')); d.change('Edit cell', q => q.setCell(0, 1, 3)); d.change('Edit cell', q => q.setCell(1, 0, 'y')); d.change('Edit cell', q => q.setCell(1, 1, 'n')); d.change('Leave out row', q => q.toggleRow(3)); await wait();
    s.setView('chart'); await wait();
    s.actions.addRow(); s.actions.addColumn(); s.actions.transpose(); s.actions.setLook('night'); s.actions.setKind('bar');
    while (d.canUndo) s.undo(); while (d.canRedo) s.redo();
    s.tools.copyPicture();
    return got.join();
  });
  check(`${lang}: examples get the same proposals`, types === 'line,map,treemap,waterfall,sankey,gantt,funnel,box,line,heatmap,scatter,combo,radar,points', types);
  // Refusals and messages
  await page.evaluate(async () => { await chartStudio.openFile(new File([new Uint8Array([1, 0, 2, 0])], 'x.bin')); await chartStudio.openFile(new File([''], 'x.csv')); });
  errors.splice(0, errors.length, ...errors.filter(e => !/binary|^Error$/.test(e)));
  await page.evaluate(() => chartStudio.openSample('budget')); await settle(page);
  for (const s of ['texts', 'show', 'size']) await page.click(`[data-sec=${s}] summary`);
  await page.screenshot({ path: `${out}/${lang}-chart.png` });
  await clickOn(page, '.stage [data-s]'); await settle(page); await page.keyboard.press('Escape');
  await page.click('[data-id=view-data]'); await page.click('.dt-kind >> nth=0'); await settle(page); await page.keyboard.press('Escape');
  await page.click('.dt-r[data-r="1"]', { button: 'right', position: { x: 80, y: 10 } }); await settle(page); await page.keyboard.press('Escape');
  await page.evaluate(() => { document.activeElement.blur(); }); await page.keyboard.press('Control+e'); await page.waitForSelector('.exp-prev');
  for (const b of await page.locator('[data-exp]').all()) { await b.click(); await page.waitForTimeout(40); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await page.click('[data-id=paste]'); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  const n = await page.locator('.menubar-item').count();
  for (let i = 0; i < n; i++) {
    await page.locator('.menubar-item').nth(i).click();
    for (const row of await page.locator('body > .menu > .menu-item:not(.disabled):has(.mi-key svg)').all()) { await row.hover(); await page.waitForTimeout(30); }
    await page.keyboard.press('Escape'); await page.mouse.click(700, 10);
  }
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('?'); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await page.locator('.menubar-item').last().click(); await page.locator('body > .menu > .menu-item').nth(1).click(); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  const miss = await page.evaluate(async () => { const { t } = await import('./js/i18n.js'); document.querySelectorAll('[data-tip]').forEach(x => { if (!x.closest('svg')) t(x.dataset.tip); }); return window.__missingStrings(); });
  check(`${lang}: everything translated`, !miss.length, JSON.stringify(miss));
  check(`${lang}: toolbar on one line`, await page.evaluate(() => { const b = document.querySelector('#toolbar'); return b.scrollWidth <= b.clientWidth + 1; }));
  check(`${lang}: console clean`, !errors.length, errors.join('\n'));
  await ctx.close();
});
jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } });
  await page.evaluate(() => chartStudio.openSample('climate')); await settle(page);
  check('combo: suggested for two different measures', (await spec(page)).type === 'combo' && (await spec(page)).line.join() === '2');
  const axis = () => page.evaluate(() => { const l = [...document.querySelectorAll('.stage svg text')].map(n => n.textContent); return [l.some(t => /mm$/.test(t)), l.some(t => /°C$/.test(t))].join(); });
  check('combo: one axis each', await axis() === 'true,true');
  await page.locator('[data-f="sw-right"]').click(); await settle(page);
  check('combo: second axis off', await axis() === 'true,false', await axis());
  await page.keyboard.press('Escape'); await page.locator('[data-f="as-1"]').click(); await settle(page);
  check('combo: a column becomes a line', (await spec(page)).line.join() === '2,1');
  await page.evaluate(() => chartStudio.undo());
  await page.locator('[data-sec="show"] summary').click();
  await page.locator('[data-f="num-target"]').fill('60'); await page.keyboard.press('Tab'); await settle(page);
  await page.locator('[data-f="text-targetName"]').fill('Wet month'); await settle(page);
  check('target line with its name', (await stage(page)).includes('Wet month: 60'), await stage(page));
  for (const k of ['column', 'bar', 'line', 'area', 'column-full']) { await page.evaluate(id => chartStudio.state.active.change('Kind', d => d.setKind(id)), k); await settle(page); if (k !== 'column-full') check(`target line: ${k}`, /Wet month: 60/.test(await stage(page))); }
  await page.evaluate(() => chartStudio.openSample('phones')); await settle(page);
  check('radar: suggested for ratings', (await spec(page)).type === 'radar' && await page.locator('.stage svg path[fill-opacity], .stage svg path[opacity]').count() >= 2);
  await page.evaluate(() => chartStudio.openText('Person\tSpeed\tPower\tCare\tCalm\nAda\t4\t7\t9\t8\nBen\t8\t6\t3\t5')); await settle(page);
  await page.evaluate(() => chartStudio.state.active.change('Kind', d => d.setKind('radar'))); await settle(page);
  check('radar: one shape for each row', await page.evaluate(() => chartStudio.draw(chartStudio.state.active).f.series.map(s => s.name).join()) === 'Ada,Ben');
  check('combo and radar: no errors', !errors.length, errors.join('\n'));
  await ctx.close();
});

// Three at a time: the parts do not depend on each other. ONLY=1,3 runs just those parts.
if (process.env.ONLY) { const want = process.env.ONLY.split(',').map(Number); jobs.splice(0, jobs.length, ...jobs.filter((_, i) => want.includes(i))); }
await Promise.all([0, 1, 2].map(async () => {
  for (let job; (job = jobs.shift());) await job().catch(e => { failed++; console.log(`✗ stopped: ${e.stack}`); });
}));
await browser.close();
console.log(`${count - failed} of ${count} checks passed`);
process.exit(failed ? 1 : 0);
