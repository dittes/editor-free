// Presentation Studio browser tests (Playwright + Chrome). Every exported file is
// checked independently with Python (python-pptx, pypdf, Pillow) via verify.py.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node tests/run.mjs [http://localhost:8130/presentation/]
//
// Set CHROME=/path/to/chrome and PLAYWRIGHT=/path/to/playwright-core/index.mjs if needed.
// SECTIONS=desktop,kept,video,dark,phone,lang runs only some parts.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, 'out');
fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.argv[2] || 'http://localhost:8130/presentation/';
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const SECTIONS = (process.env.SECTIONS || 'desktop,kept,video,dark,phone,lang').split(',');
const pw = await import(process.env.PLAYWRIGHT || 'playwright-core');
const { chromium, devices } = pw.default || pw;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });

const results = [];
let failed = 0;
async function step(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  const t0 = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, ms: Date.now() - t0, info }); console.log(`✓ ${name}${info ? `  ${typeof info === 'string' ? info : JSON.stringify(info)}` : ''}`); }
  catch (err) { failed++; results.push({ name, ok: false, error: String(err?.stack || err) }); console.log(`✗ ${name}\n  ${String(err?.message || err).split('\n').join('\n  ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const eq = (a, b, m) => assert(a === b, `${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const verify = (...args) => {
  try { return JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), ...args.map(String)], { encoding: 'utf8' })); }
  catch (err) { throw new Error(`verify.py ${args.join(' ')}: ${err.stdout || err.message}`); }
};

// ─── Fixtures (python-pptx deck and a hand-made ODP) ─────────────────────────
verify('fixture', OUT);

async function newPage({ lang = 'en', theme = 'light', mobile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  const page = await ctx.newPage();
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}\n${e.stack}`));
  await page.addInitScript(([lang, theme]) => {
    localStorage.setItem('slidestudio.lang', lang);
    localStorage.setItem('slidestudio.theme', JSON.stringify(theme));
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  }, [lang, theme]);
  await page.goto(URL_);
  await page.waitForFunction(() => window.slideStudio);
  page.errors = errors;
  return page;
}

const S = (page, fn, arg) => page.evaluate(fn, arg);
const D = page => S(page, () => { const d = window.slideStudio.state.active; return d && { name: d.name, slides: d.slides.length, index: d.slideIndex, sel: d.selection.slice(), dirty: d.dirty, theme: d.theme.id, aspect: d.aspect }; });

/** Screen point of a slide position (0..1) or of an object's centre. */
async function pt(page, x, y) {
  return S(page, ([x, y]) => { const r = window.slideStudio.viewer.stage.getBoundingClientRect(); return { x: r.left + x * r.width, y: r.top + y * r.height }; }, [x, y]);
}
async function objPt(page, find) {
  return S(page, find => {
    const v = window.slideStudio.viewer, d = v.doc;
    const o = d.slide.objects.find(new Function('o', `return ${find}`));
    const r = v.stage.getBoundingClientRect();
    return { x: r.left + (o.x + o.w / 2) * r.width, y: r.top + (o.y + o.h / 2) * r.height, id: o.id };
  }, find);
}

async function openFile(page, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tb-btn[data-id="open"]')]);
  await chooser.setFiles(path.join(OUT, file));
  await page.waitForFunction(n => window.slideStudio.state.active?.name === n, file, { timeout: 20000 });
  await page.waitForTimeout(250);
}

async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), trigger()]);
  const file = path.join(OUT, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}

async function menu(page, top, ...items) {
  await page.click(`.menubar-item:text-is("${top}")`);
  for (const [i, label] of items.entries()) {
    const row = page.locator('.menu .menu-item', { has: page.locator(`.mi-label:text-is("${label}")`) }).last();
    if (i < items.length - 1) await row.hover(); else await row.click();
    await page.waitForTimeout(80);
  }
}
const dialogBtn = (page, label) => page.click(`.backdrop.show .dlg-footer .btn:text-is("${label}")`);
const filesInPage = (page, names) => S(page, async names => {
  const files = [];
  for (const n of names) { const r = await fetch(`tests/out/${n}`); files.push(new File([await r.blob()], n)); }
  window.__files = files;
}, names);

// ─── Desktop ──────────────────────────────────────────────────────────────────
if (SECTIONS.includes('desktop')) {
  const page = await newPage();

  await step('start screen: 8 tool cards, privacy note, no errors', async () => {
    const cards = await page.$$eval('.start-card', n => n.map(x => x.querySelector('strong').textContent));
    eq(cards.length, 8, 'cards');
    assert(await page.isVisible('.sd-privacy'), 'privacy note');
    assert(await page.isVisible('.sb-privacy'), 'status bar badge');
    await page.screenshot({ path: path.join(OUT, 'desktop-start.png') });
    assert(!page.errors.length, page.errors.join('\n'));
    return cards.join(' | ');
  });

  await step('template gallery: 8 templates with previews; pitch deck opens', async () => {
    await page.click('.start-card:has-text("New deck from template")');
    await page.waitForSelector('.backdrop.show .tp-card');
    eq((await page.$$('.tp-card')).length, 8, 'templates');
    await page.screenshot({ path: path.join(OUT, 'desktop-templates.png') });
    await page.click('.tp-card[data-id="pitch"]');
    await page.waitForTimeout(400);
    const d = await D(page);
    eq(d.slides, 10, 'slides');
    eq((await page.$$('.sl-item')).length, 10, 'thumbnails');
    await page.screenshot({ path: path.join(OUT, 'desktop-pitch.png') });
  });

  await step('every template builds and renders', async () => {
    const ids = await S(page, () => [...document.querySelectorAll('.tp-card')].map(n => n.dataset.id));
    for (const id of ['pitch', 'proposal', 'kpi', 'launch', 'portfolio', 'workshop', 'roadmap', 'event']) {
      await S(page, id => { window.slideStudio.tools.newFromTemplate(id); }, id);
      await page.waitForTimeout(150);
      const n = await page.$$eval('.sl-item', x => x.length);
      assert(n >= 4, `${id}: ${n} slides`);
    }
    assert(!page.errors.length, page.errors.join('\n'));
    await S(page, () => document.querySelectorAll('.toast').forEach(n => n.remove()));
    return `${(await S(page, () => window.slideStudio.state.docs.length))} tabs`;
  });

  await step('blank deck: draw text box, type, rectangle, move, nudge, undo', async () => {
    await S(page, () => { window.slideStudio.tools.newBlank(); });
    await page.waitForTimeout(200);
    await S(page, () => { window.slideStudio.actions.newSlide('blank'); });
    await page.waitForTimeout(100);
    await page.keyboard.press('t');
    let a = await pt(page, 0.1, 0.1), b = await pt(page, 0.6, 0.25);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(150);
    await page.keyboard.type('Hello slides');
    await page.keyboard.press('Escape');
    let o = await S(page, () => window.slideStudio.state.active.slide.objects.map(o => [o.type, o.paras?.map(p => p.runs.map(r => r.t).join('')).join('|')]));
    eq(JSON.stringify(o), JSON.stringify([['text', 'Hello slides']]), 'text box');
    await S(page, () => window.slideStudio.setTool('rect'));
    a = await pt(page, 0.2, 0.4); b = await pt(page, 0.5, 0.8);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(100);
    o = await S(page, () => window.slideStudio.state.active.selected.map(o => [o.type, o.shape, +o.w.toFixed(2), +o.h.toFixed(2)]));
    eq(JSON.stringify(o), JSON.stringify([['shape', 'rect', 0.3, 0.4]]), 'rectangle');
    const p = await objPt(page, "o.shape === 'rect'");
    const x0 = await S(page, () => window.slideStudio.state.active.selected[0].x);
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x + 50, p.y + 20, { steps: 6 }); await page.mouse.up();
    const x1 = await S(page, () => window.slideStudio.state.active.selected[0].x);
    assert(x1 > x0 + 0.02, `moved ${x0} → ${x1}`);
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Shift+ArrowLeft');
    const x2 = await S(page, () => window.slideStudio.state.active.selected[0].x);
    assert(x2 < x1, 'nudged');
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    const x3 = await S(page, () => window.slideStudio.state.active.selected[0]?.x ?? window.slideStudio.state.active.slide.objects.find(o => o.shape === 'rect').x);
    assert(Math.abs(x3 - x0) < 1e-6, `undo back to ${x0}, got ${x3}`);
  });

  await step('rich text: bold a word, bullets, font size, alignment', async () => {
    const p = await objPt(page, "o.type === 'text'");
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForTimeout(100);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
    for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('ControlOrMeta+b');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second line');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    const runs = await S(page, () => window.slideStudio.state.active.selected[0].paras.map(p => p.runs.map(r => [r.t, !!r.b])));
    assert(JSON.stringify(runs[0]).includes('["slides",true]'), 'bold word: ' + JSON.stringify(runs));
    eq(runs[1].map(r => r[0]).join(''), 'Second line', 'second paragraph');
    await page.click('.tb-btn[data-id="bullets"]');
    await page.click('.tb-btn[data-id="alignCenter"]');
    await page.keyboard.press('ControlOrMeta+Shift+.');
    const o = await S(page, () => { const o = window.slideStudio.state.active.selected[0]; return { bullets: o.paras.map(p => p.bullet), align: o.paras.map(p => p.align), size: o.size }; });
    eq(o.bullets.join(), 'bullet,bullet', 'bullets');
    eq(o.align.join(), 'center,center', 'align');
    assert(o.size > 20, 'larger: ' + o.size);
  });

  await step('slides: new (Mod+M), layout, duplicate, hide, move, delete, notes', async () => {
    const before = (await D(page)).slides;
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+m');
    await page.waitForTimeout(150);
    eq((await D(page)).slides, before + 1, 'new slide');
    await S(page, () => window.slideStudio.actions.applyLayout('twoColumn'));
    const roles = await S(page, () => window.slideStudio.state.active.slide.objects.map(o => o.role).join());
    assert(/title/.test(roles) && /body|left|right/.test(roles), 'two-column layout: ' + roles);
    await page.click('.sl-item.on .sl-more');
    await page.click('.menu .menu-item:has(.mi-label:text-is("Duplicate slide"))');
    eq((await D(page)).slides, before + 2, 'duplicated');
    await S(page, () => { const s = window.slideStudio, d = s.state.active; s.actions.toggleHidden(d.slideId); });
    await page.waitForTimeout(200);
    assert(await page.isVisible('.sl-item.on.hidden'), 'hidden thumbnail');
    await S(page, () => { const s = window.slideStudio, d = s.state.active; s.actions.moveSlide(d.slideId, 0); });
    eq((await D(page)).index, 0, 'moved to first');
    await page.click('.dv-notes-input');
    await page.keyboard.type('Remember the demo');
    await page.waitForTimeout(80);
    eq(await S(page, () => window.slideStudio.state.active.slide.notes), 'Remember the demo', 'notes');
    await S(page, () => { const s = window.slideStudio, d = s.state.active; s.actions.deleteSlides([d.slides[1].id]); });
    eq((await D(page)).slides, before + 1, 'deleted');
  });

  await step('insert table and chart through their dialogs; edit a table cell', async () => {
    await page.click('.tb-btn[data-id="tool-table"]');
    await page.waitForSelector('.backdrop.show .tbl-pick');
    await page.hover('.tbl-cell >> nth=18'); // 3 columns × 3 rows
    await dialogBtn(page, 'Insert');
    await page.waitForTimeout(150);
    const tbl = await S(page, () => { const o = window.slideStudio.state.active.selected[0]; return [o.type, o.rows.length, o.rows[0].length]; });
    eq(tbl[0], 'table', 'table');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(80);
    await page.keyboard.type('Name');
    await page.keyboard.press('Escape');
    const cell = await S(page, () => { const o = window.slideStudio.state.active.slide.objects.find(o => o.type === 'table'); return o.rows[0][0]; });
    eq(String(cell?.t ?? cell?.text ?? cell), 'Name', 'cell text');
    await page.keyboard.press('Escape');
    await page.click('.tb-btn[data-id="tool-chart"]');
    await page.waitForSelector('.backdrop.show .ch-types');
    await page.click('.backdrop.show .ch-types .tog >> nth=2');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(OUT, 'desktop-chart-dialog.png') });
    await dialogBtn(page, 'Insert');
    await page.waitForTimeout(150);
    const ch = await S(page, () => { const o = window.slideStudio.state.active.selected[0]; return [o.type, o.chart]; });
    eq(ch[0], 'chart', 'chart');
    const at = await objPt(page, "o.type === 'chart'");
    await page.mouse.dblclick(at.x, at.y);
    await page.waitForSelector('.backdrop.show .ch-types'); // a double-click edits it
    await dialogBtn(page, 'Cancel');
    await page.waitForTimeout(250);
    return `${tbl[1]}×${tbl[2]} table, ${ch[1]} chart`;
  });

  await step('copy, paste and duplicate objects', async () => {
    const n0 = await S(page, () => window.slideStudio.state.active.slide.objects.length);
    await S(page, () => { window.slideStudio.copyObjects(false); window.slideStudio.pasteObjects(); });
    await page.waitForTimeout(150);
    await page.keyboard.press('ControlOrMeta+d');
    await page.waitForTimeout(100);
    const n1 = await S(page, () => window.slideStudio.state.active.slide.objects.length);
    eq(n1, n0 + 2, 'objects');
    await page.keyboard.press('Delete');
    eq(await S(page, () => window.slideStudio.state.active.slide.objects.length), n0 + 1, 'after delete');
    await page.keyboard.press('ControlOrMeta+a');
    eq((await D(page)).sel.length, n0 + 1, 'select all');
  });

  await step('theme & brand colours dialog recolours the deck', async () => {
    await page.keyboard.press('Escape');
    await page.click('.tb-btn[data-id="theme"]');
    await page.waitForSelector('.backdrop.show .br-preview');
    await page.click('.backdrop.show .br-preset >> nth=3');
    await page.waitForTimeout(100);
    await page.screenshot({ path: path.join(OUT, 'desktop-brand.png') });
    const before = await S(page, () => JSON.stringify(window.slideStudio.state.active.theme.colors));
    await dialogBtn(page, 'Apply to presentation');
    await page.waitForTimeout(150);
    const after = await S(page, () => JSON.stringify(window.slideStudio.state.active.theme.colors));
    assert(before !== after, 'colours changed');
    await S(page, () => window.slideStudio.actions.applyTheme('midnight'));
    eq((await D(page)).theme, 'midnight', 'theme from sidebar action');
  });

  let pitch;
  await step('export PowerPoint: python-pptx reads slides, text, notes, tables, charts, hidden', async () => {
    await S(page, () => { const s = window.slideStudio; const d = s.state.docs.find(d => /Pitch/.test(d.name)); s.app.viewer && s.state.docs.includes(d) && document.querySelectorAll('.tab')[s.state.docs.indexOf(d)].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); });
    await page.waitForTimeout(250);
    await S(page, () => { const s = window.slideStudio, d = s.state.active; d.change('Hide slide', () => { d.slides[8].hidden = true; }); });
    const file = await download(page, () => menu(page, 'File', 'Export', 'PowerPoint (.pptx)'), 'pitch.pptx');
    pitch = verify('pptx', file);
    eq(pitch.slides.length, 10, 'slides');
    eq(pitch.width, 12192000, 'width EMU');
    assert(pitch.slides[0].texts.some(t => t.includes('Brightloop')), 'title text: ' + JSON.stringify(pitch.slides[0].texts));
    assert(pitch.slides.every(s => s.notes.length > 0), 'notes on every slide');
    assert(pitch.slides.some(s => s.tables.length), 'a table');
    assert(pitch.slides.some(s => s.charts.length), 'a chart');
    eq(pitch.slides[8].hidden, true, 'hidden slide');
    const bullets = pitch.slides[2].texts.find(t => t.includes('Weekly savings'));
    assert(bullets && bullets.split('\n').length === 3, 'bullet paragraphs: ' + bullets);
    return `${pitch.slides.length} slides, ${pitch.slides.reduce((a, s) => a + s.shapes, 0)} shapes`;
  });

  await step('re-open the exported .pptx: same slides, text, notes and chart data', async () => {
    await openFile(page, 'pitch.pptx');
    const info = await S(page, () => { const d = window.slideStudio.state.active; return { n: d.slides.length, hidden: d.slides.map(s => !!s.hidden), notes: d.slides[0].notes, title: d.slides[0].objects.filter(o => o.paras).map(o => o.paras.map(p => p.runs.map(r => r.t).join('')).join('\n')), charts: d.slides.flatMap(s => s.objects.filter(o => o.type === 'chart').map(o => o.data)), aspect: d.aspect }; });
    eq(info.n, 10, 'slides');
    eq(info.hidden[8], true, 'hidden');
    assert(info.notes.includes('one-line pitch'), 'notes: ' + info.notes);
    assert(info.title.some(t => t.includes('Brightloop')), 'title');
    assert(info.charts.length >= 1 && info.charts[0].series?.length, 'chart data: ' + JSON.stringify(info.charts[0]));
    await page.screenshot({ path: path.join(OUT, 'desktop-reopened.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });

  await step('open a python-pptx deck: placeholders, bullets, table, chart, notes', async () => {
    await openFile(page, 'sample.pptx');
    const info = await S(page, () => {
      const d = window.slideStudio.state.active;
      const txt = o => o.paras?.map(p => `${'  '.repeat(p.level || 0)}${p.bullet ? '• ' : ''}${p.runs.map(r => r.t).join('')}`).join('\n');
      return { align0: d.slides[0].objects.map(o => o.paras?.[0]?.align), n: d.slides.length, s0: d.slides[0].objects.map(txt).filter(Boolean), s1: d.slides[1].objects.map(txt).filter(Boolean), types: d.slides[2].objects.map(o => o.type), table: d.slides[2].objects.find(o => o.type === 'table')?.rows.map(r => r.map(c => c?.t ?? c)), chart: d.slides[2].objects.find(o => o.type === 'chart')?.data, notes: d.slides.map(s => s.notes) };
    });
    eq(info.n, 3, 'slides');
    eq(info.align0.join(), 'center,center', 'title slide alignment from layout and master');
    assert(info.s0.includes('Fixture deck'), 's0: ' + JSON.stringify(info.s0));
    assert(info.s1.some(t => t.includes('• Second point') && t.includes('  • Sub point')), 'bullets with level: ' + JSON.stringify(info.s1));
    eq(JSON.stringify(info.table), JSON.stringify([['Item', 'Price'], ['Tea', '3'], ['Cake', '4']]), 'table');
    eq(JSON.stringify(info.chart?.categories), JSON.stringify(['Q1', 'Q2', 'Q3']), 'chart categories');
    eq(info.notes[0], 'Notes on the first slide', 'notes');
    await page.screenshot({ path: path.join(OUT, 'desktop-sample.png') });
    // and back out to PowerPoint
    const file = await download(page, () => S(page, () => { window.slideStudio.tools.exportPptx(); }), 'sample-out.pptx');
    const v = verify('pptx', file);
    eq(v.slides.length, 3, 'round-trip slides');
    eq(JSON.stringify(v.slides[2].tables[0]), JSON.stringify([['Item', 'Price'], ['Tea', '3'], ['Cake', '4']]), 'round-trip table');
    eq(JSON.stringify(v.slides[2].charts[0]?.series[0]), JSON.stringify(['Sales', [10, 20, 15]]), 'round-trip chart');
    eq(v.slides[2].notes, 'Table and chart slide', 'round-trip notes');
  });

  await step('open an OpenDocument (.odp) deck', async () => {
    await openFile(page, 'sample.odp');
    const info = await S(page, () => { const d = window.slideStudio.state.active; return { n: d.slides.length, texts: d.slides.flatMap(s => s.objects.filter(o => o.paras).map(o => o.paras.map(p => p.runs.map(r => r.t).join('')).join('|'))), notes: d.slides[0].notes }; });
    eq(info.n, 2, 'slides');
    assert(info.texts.includes('ODP title') && info.texts.includes('Alpha|Beta') && info.texts.includes('Shape text'), JSON.stringify(info.texts));
    eq(info.notes, 'ODP notes', 'notes');
  });

  await step('export PDF with notes pages: pages, text, embedded fonts and every letter drawn', async () => {
    await S(page, () => { const s = window.slideStudio; const d = s.state.docs.find(d => d.name === 'pitch.pptx'); document.querySelectorAll('.tab')[s.state.docs.indexOf(d)].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); });
    await page.waitForTimeout(250);
    await S(page, () => { window.slideStudio.tools.pdfDialog(); });
    await page.waitForSelector('.backdrop.show');
    const file = await download(page, () => dialogBtn(page, 'Export PDF'), 'pitch.pdf');
    const v = verify('pdf', file);
    eq(v.pages, 9, 'pages (hidden slide skipped)');
    eq(JSON.stringify(v.sizes[0]), JSON.stringify([960, 540]), 'slide page size');
    assert(v.texts[0].includes('Brightloop'), 'slide text: ' + v.texts[0].slice(0, 200));
    assert(v.texts[2].replace(/\s+/g, ' ').includes('Weekly savings report'), 'bullet text: ' + v.texts[2].slice(0, 200));
    assert(v.fonts.some(f => /Jakarta/.test(f)) && v.fonts.some(f => /Inter/.test(f)), 'embedded fonts: ' + v.fonts);
    assert(v.letters > 500 && !v.missing, `rendered slides: ${v.missing || v.letters}`);
    await S(page, () => { window.slideStudio.tools.pdfDialog(); });
    await page.waitForSelector('.backdrop.show');
    await page.click('.backdrop.show .check:has-text("speaker notes") input');
    const file2 = await download(page, () => dialogBtn(page, 'Export PDF'), 'pitch-notes.pdf');
    const n = verify('pdf', file2);
    eq(n.pages, 9, 'notes pages');
    eq(JSON.stringify(n.sizes[0]), JSON.stringify([595, 842]), 'A4 notes page');
    assert(n.texts[0].replace(/\s+/g, ' ').includes('one-line pitch'), 'notes text: ' + n.texts[0].slice(0, 300));
    assert(!n.missing, `rendered notes pages: ${n.missing}`);
    return v.fonts.join(', ');
  });

  await step('export slides as PNG zip and one SVG', async () => {
    await S(page, () => { window.slideStudio.tools.imagesDialog(); });
    await page.waitForSelector('.backdrop.show');
    const file = await download(page, () => dialogBtn(page, 'Export'), 'slides.zip');
    const v = verify('zip', file);
    eq(v.files.length, 9, 'images (hidden slide skipped)');
    assert(v.files.every(f => f.format === 'PNG' && f.size[0] === 2560 && f.size[1] === 1440), JSON.stringify(v.files[0]));
    const svg = await S(page, async () => { const s = window.slideStudio, d = s.state.active; const out = await s.ops.writeImages(d, { format: 'svg', only: [d.slides[3]] }); return [out.name, (await out.blob.text()).slice(0, 5)]; });
    assert(svg[0].endsWith('.svg') && svg[1] === '<svg ', 'svg: ' + svg);
  });

  await step('standalone HTML slideshow plays without the app', async () => {
    const file = await download(page, () => menu(page, 'File', 'Export', 'Standalone HTML slideshow'), 'pitch.html');
    const html = fs.readFileSync(file, 'utf8');
    assert(!/https?:\/\/(?!editor-free)[a-z]/i.test(html.replace(/xmlns(:\w+)?="[^"]+"/g, '').replace(/http:\/\/www\.w3\.org[^"']*/g, '')), 'no external URLs');
    const p2 = await page.context().newPage();
    const errs = []; p2.on('pageerror', e => errs.push(e.message));
    await p2.goto('file://' + file);
    await p2.waitForTimeout(300);
    const n = await p2.evaluate(() => document.querySelectorAll('.s').length);
    await p2.keyboard.press('ArrowRight');
    await p2.waitForTimeout(600);
    await p2.screenshot({ path: path.join(OUT, 'html-export.png') });
    await p2.close();
    assert(n >= 9, `slides in html: ${n}`);
    assert(!errs.length, errs.join('\n'));
  });

  await step('slideshow: F5, next/previous, black screen, presenter view, Esc', async () => {
    await page.keyboard.press('F5');
    await page.waitForSelector('.presenter');
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(600);
    await page.keyboard.press('Space'); await page.waitForTimeout(600);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(600);
    let st = await S(page, () => import('./js/presenter.js').then(m => m.presenterState()));
    eq(st.index, 1, 'slide index');
    await page.screenshot({ path: path.join(OUT, 'desktop-present.png') });
    await page.keyboard.press('b');
    assert(await page.isVisible('.pr-blank.on.black'), 'black screen');
    await page.keyboard.press('b');
    await page.keyboard.press('s');
    await page.waitForTimeout(200);
    assert(await page.isVisible('.pv'), 'presenter view');
    await page.screenshot({ path: path.join(OUT, 'desktop-presenter-view.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert(!(await page.isVisible('.presenter')), 'closed');
    eq((await D(page)).index, 1, 'returns to the slide where it stopped');
  });

  await step('groups, animations, footer and shapes: edit, present, export and re-open', async () => {
    await S(page, () => { const s = window.slideStudio; s.tools.newFromTemplate('pitch'); const d = s.state.active; d.goto(d.slides[3].id); d.select([d.slide.objects[1].id, d.slide.objects[2].id]); });
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+g');
    const at = await S(page, () => { const v = window.slideStudio.viewer, o = v.doc.slide.objects[1], r = v.stage.getBoundingClientRect(); return [r.left + (o.x + 0.03) * r.width, r.top + (o.y + 0.03) * r.height]; });
    await page.keyboard.press('Escape');
    await page.mouse.click(...at);
    eq(await S(page, () => window.slideStudio.state.active.selection.length), 2, 'a click selects the whole group');
    const h = await page.locator('.dv-group .h-se').boundingBox();
    await page.mouse.move(h.x + 5, h.y + 5); await page.mouse.down(); await page.mouse.move(h.x + 65, h.y + 40, { steps: 4 }); await page.mouse.up();
    assert(await S(page, () => window.slideStudio.state.active.selected.every(o => o.w > 0.3)), 'both objects grew');
    await S(page, () => {
      const s = window.slideStudio, d = s.state.active;
      s.actions.setAnim({ type: 'fly' });
      d.goto(d.slides[2].id);
      const list = d.slide.objects.find(o => o.paras?.length === 3);
      d.select([list.id]); s.actions.setAnim({ type: 'fade' }); s.actions.setAnim({ by: 'para' });
      d.change('Footer', () => { d.footer = { num: true, text: 'Confidential', skipTitle: true }; });
    });
    // On screen: three clicks for the list, back takes one away
    await page.keyboard.press('Shift+F5');
    await page.waitForTimeout(300);
    const left = () => S(page, () => { const p = document.querySelector('.presenter'); return `${p.dataset.slide}:${p.dataset.left}`; });
    eq(await left(), '3:3', 'steps at first');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    eq(await left(), '3:1', 'two clicks');
    await page.keyboard.press('ArrowLeft');
    eq(await left(), '3:2', 'one back');
    await page.keyboard.press('d');
    await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(500, 380, { steps: 5 }); await page.mouse.up();
    eq(await left(), '3:2', 'drawing does not go on');
    await page.screenshot({ path: path.join(OUT, 'desktop-pen.png') });
    await page.keyboard.press('Escape'); await page.keyboard.press('g');
    eq(await page.locator('.pr-cell').count(), 10, 'all slides');
    await page.locator('.pr-cell').nth(4).click();
    await page.waitForTimeout(500);
    eq((await left())[0], '5', 'slide picked in the overview');
    const [win] = await Promise.all([page.waitForEvent('popup'), S(page, () => document.querySelector('.pv-pop').click())]);
    await win.waitForSelector('.pv-notes, .pv-text');
    await win.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    eq((await left())[0], '6', 'keys work in the notes window');
    await win.close();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert(!await page.$('.presenter'), 'slideshow closed');
    // In the file
    const file = await download(page, () => menu(page, 'File', 'Export', 'PowerPoint (.pptx)'), 'extras.pptx');
    verify('pptx', file);
    const xml = n => execFileSync('python3', ['-c', 'import sys,zipfile;sys.stdout.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]).decode())', file, n]).toString();
    const s3 = xml('ppt/slides/slide3.xml'), s4 = xml('ppt/slides/slide4.xml');
    assert(s3.includes('<p:timing') && s3.includes('type="slidenum"') && s3.includes('Confidential'), 'timing, number and footer');
    assert(s4.includes('name="Group '), 'group');
    await openFile(page, 'extras.pptx');
    const info = await S(page, () => { const d = window.slideStudio.state.active; return { footer: d.footer, para: d.slides[2].objects.find(o => o.anim)?.anim, group: d.slides[3].objects.filter(o => o.group).length, fly: d.slides[3].objects.filter(o => o.anim?.type === 'fly').length }; });
    eq(info.footer?.text, 'Confidential', 'footer');
    eq(info.para?.by, 'para', 'animation by paragraph');
    eq(info.group, 2, 'group members'); eq(info.fly, 2, 'animated group');
    assert(!page.errors.length, page.errors.join('\n'));
  });

  await step('find and replace: finds text on every slide, replaces all, one undo', async () => {
    await page.keyboard.press('Control+f');
    await page.waitForSelector('.fd-dialog');
    await page.keyboard.type('energy');
    await page.waitForTimeout(200);
    const found = parseInt(await page.textContent('.fd-info'), 10);
    assert(found >= 3, `found ${found}`);
    await page.locator('.fd-dialog .input').nth(1).fill('power');
    await page.click('.fd-dialog .btn:text-is("Replace all")');
    await dialogBtn(page, 'Close');
    const has = w => S(page, w => JSON.stringify(window.slideStudio.state.active.slides).toLowerCase().includes(w), w);
    assert(!await has('energy') && await has('power'), 'replaced');
    await page.keyboard.press('Control+z');
    assert(await has('energy'), 'undone');
    await S(page, () => document.activeElement?.blur());
    return `${found} places`;
  });

  await step('merge two presentations and convert two files to PDF', async () => {
    await filesInPage(page, ['sample.pptx', 'sample.odp']);
    await S(page, () => { window.slideStudio.tools.mergeDialog(window.__files); });
    await page.waitForSelector('.backdrop.show .file-list');
    await page.click('.backdrop.show .segmented button:has-text("A new presentation")');
    await dialogBtn(page, 'Merge');
    await page.waitForFunction(() => window.slideStudio.state.active?.slides.length === 5, null, { timeout: 15000 });
    await S(page, () => { window.slideStudio.tools.convertDialog(window.__files); });
    await page.waitForSelector('.backdrop.show .file-list');
    const files = [];
    const onDl = async dl => { const f = path.join(OUT, `conv-${dl.suggestedFilename()}`); await dl.saveAs(f); files.push(f); };
    page.on('download', onDl);
    await dialogBtn(page, 'Convert all');
    for (let i = 0; i < 100 && files.length < 1; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(500);
    page.off('download', onDl);
    assert(files.length >= 1, 'downloads: ' + files.length);
    const infos = files.map(f => (f.endsWith('.zip') ? verify('zip', f) : verify('pdf', f)));
    const pdfs = infos.flatMap(i => i.files || [{ pdf_pages: i.pages }]);
    eq(JSON.stringify(pdfs.map(p => p.pdf_pages)), JSON.stringify([3, 2]), 'converted PDF pages');
    return files.map(f => path.basename(f)).join(', ');
  });

  await step('save as .pptx via Ctrl+S on a new deck; dirty flag clears', async () => {
    await S(page, () => { window.slideStudio.tools.newBlank(); });
    await page.waitForTimeout(150);
    await page.keyboard.press('ControlOrMeta+m');
    assert((await D(page)).dirty, 'dirty');
    const file = await download(page, () => page.keyboard.press('ControlOrMeta+s'), 'blank.pptx');
    eq(verify('pptx', file).slides.length, 2, 'slides');
    assert(!(await D(page)).dirty, 'clean after save');
  });

  await step('context menus, shortcuts and about dialogs open without errors', async () => {
    const p = await pt(page, 0.5, 0.5);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.waitForSelector('.menu');
    await page.keyboard.press('Escape');
    await page.keyboard.press('?');
    await page.waitForSelector('.backdrop.show .shortcuts');
    await page.keyboard.press('Escape');
    await menu(page, 'Help', 'About Presentation Studio');
    await page.waitForSelector('.backdrop.show .about');
    await page.keyboard.press('Escape');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Files from PowerPoint: what nobody edited goes back as it was ────────────
if (SECTIONS.includes('kept')) {
  verify('keep', OUT);
  const page = await newPage();
  const open = async edit => { await S(page, async edit => {
    const a = window.slideStudio;
    for (const d of [...a.state.docs]) d.dirty = false;
    await a.openFile(new File([await (await fetch('tests/out/kept.pptx')).blob()], 'kept.pptx'));
    const d = a.state.active, s = d.slides[1].objects;
    if (edit) d.change('Edit', () => new Function('d', 's', edit)(d, s));
  }, edit); };
  const save = async (name, fewer = false) => {
    const b64 = await S(page, async () => { let s = ''; for (const b of new Uint8Array(await (await (await import('./js/ops.js')).writePptx(window.slideStudio.state.active)).arrayBuffer())) s += String.fromCharCode(b); return btoa(s); });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(b64, 'base64'));
    const r = JSON.parse(execFileSync('python3', [path.join(here, 'verify.py'), 'same', path.join(OUT, 'kept.pptx'), path.join(OUT, name)], { encoding: 'utf8', maxBuffer: 1e8 }));
    eq(JSON.stringify([fewer ? [] : r.lost, r.missing, r.twice]), '[[],[],[]]', 'lost parts, broken references, ids used twice');
    eq(r.layouts, 11, 'layouts');
    return r;
  };
  const has = (xml, ...want) => { for (const w of want) assert(xml.includes(w), `not in the slide: ${w}`); };

  await step('kept: shapes, gradient, free form, turned group, merged cells and crop show on the slide', async () => {
    await open();
    const o = await S(page, async () => { const d = window.slideStudio.state.active, R = await import('./js/render.js'); d.goto(d.slides[1].id); const img = new Image(); img.src = d.slide.objects.find(o => o.type === 'image').src; await img.decode(); return { shapes: d.slide.objects.map(o => o.shape || o.type).join(), group: d.slide.objects.filter(o => o.group).map(o => [o.rot, +(o.x + o.w / 2).toFixed(3)]), html: R.slideHTML(d.slide, d), crop: [img.naturalWidth, img.naturalHeight] }; });
    eq(o.shapes, 'text,outline,text,outline,ellipse,rect,table,image,chart', 'objects');
    eq(JSON.stringify(o.group), '[[90,0.675],[90,0.675]]', 'a turned group');
    eq(JSON.stringify(o.crop), '[50,50]', 'cropped picture');
    has(o.html, 'linear-gradient', 'colspan="2"');
    assert(!/NaN|undefined/.test(o.html), 'numbers in the slide');
    await page.screenshot({ path: path.join(OUT, 'desktop-kept.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await step('kept: saved without an edit, every part is the same', async () => {
    const r = await save('kept-same.pptx');
    eq(JSON.stringify([r.new, r.differ]), '[[],[]]', 'parts');
  });
  await step('kept: edits change only what was edited', async () => {
    await open(`s[0].paras[0].runs[0].t = 'Changed title'; s[1].x += 0.1; s[2].paras[0].runs[0].t = 'Look at '; s[6].rows[2][2] = 'new';`);
    const r = await save('kept-edit.pptx'), x = r.slides[1];
    eq(JSON.stringify([r.new, r.differ]), '[[],["ppt/slides/slide2.xml"]]', 'parts');
    has(x, 'Changed title', 'type="title"', 'prst="can"', 'x="1371600"', 'Look at ', 'hlinkClick', 'gradFill', 'custGeom', 'rot="5400000"', 'gridSpan="2"', '>new<', 'l="50000"');
  });
  await step('kept: new, copied, moved, deleted slides and objects; notes, sections and links between them stay right', async () => {
    await open(`
      s.splice(3, 1); s[3].fill = '#00aa00'; s.push({ ...JSON.parse(JSON.stringify(s[1])), id: 'copy1', x: .7 });
      d.duplicateSlide(d.slides[1].id); d.moveSlide(d.slides[0].id, 3); d.deleteSlides([d.slides[2].id]);
      d.slides.at(-1).notes = 'Other words';
      d.insertSlide({ ...JSON.parse(JSON.stringify(d.slides.at(-1))), id: 'new1', xl: undefined, notes: 'New notes', objects: [{ ...JSON.parse(JSON.stringify(s[0])), id: 'n1', xl: undefined }] }, 1);
    `);
    const names = await save('kept-slides.pptx', true);
    eq(JSON.stringify(names.notes), '["","New notes","","Other words"]', 'notes');
    eq(names.sections, 4, 'slides in the section');
    eq((names.slides[0].match(/prst="can"/g) || []).length, 2, 'copied shape');
    has(names.slides[0], 'rot="5400000"', '00AA00', 'gradFill');
  });
  await step('kept: an ungrouped group is saved ungrouped, a group in a larger group stays whole', async () => {
    await open(`d.ungroup(s.filter(o => o.group).map(o => o.id), d.slides[1]);`);
    let x = (await save('kept-ungrouped.pptx')).slides[1];
    assert(!x.includes('<p:grpSp>'), 'still a group');
    eq((x.match(/<p:sp>/g) || []).length, 6, 'shapes');
    await open(`d.group([s[1].id, ...s.filter(o => o.group).map(o => o.id)], d.slides[1]);`);
    x = (await save('kept-regrouped.pptx')).slides[1];
    eq((x.match(/<p:grpSp>/g) || []).length, 2, 'groups');
    has(x, 'rot="5400000"', 'prst="can"');
  });
  await step('kept: another theme recolours text and tables in the file too', async () => {
    await open(`d.theme = { ...JSON.parse(JSON.stringify(d.theme)), id: 'x', colors: { ...d.theme.colors, text: '#aa0011' } };`);
    const r = await save('kept-theme.pptx');
    has(r.slides[0], 'AA0011', 'type="ctrTitle"');
    has(r.slides[1], 'prst="can"', 'l="50000"');
  });
  await page.context().close();
}

// ─── Videos on slides (needs ffmpeg for the test clips) ───────────────────────
if (SECTIONS.includes('video')) {
  verify('videos', OUT);
  const sha1 = f => createHash('sha1').update(fs.readFileSync(path.join(OUT, f))).digest('hex');
  const page = await newPage();
  const sel = () => S(page, () => { const { poster, ...o } = window.slideStudio.state.active.selected[0] || {}; return { ...o, poster: !!poster }; });
  const show = () => S(page, () => import('./js/presenter.js').then(m => { const p = m.presenterState(); return { index: p.index, videos: p.players.map(x => ({ playing: !x.video.paused, time: x.video.currentTime, started: x.started, muted: x.video.muted })) }; }));
  const waitShow = async (test, what) => { for (let i = 0; i < 60; i++) { const s = await show(); if (test(s)) return s; await page.waitForTimeout(100); } throw new Error(`${what}: ${JSON.stringify(await show())}`); };
  const pick = async (trigger, file) => { const [c] = await Promise.all([page.waitForEvent('filechooser'), trigger()]); await c.setFiles(path.join(OUT, file)); await page.waitForFunction(() => !document.querySelector('.progress-backdrop')); await page.waitForTimeout(200); };
  /** Average colour of a screen area, as the name of its strongest channel. */
  const colorAt = async (p, x, y) => { const b = (await p.screenshot({ clip: { x: x - 3, y: y - 3, width: 6, height: 6 } })).toString('base64'); return p.evaluate(async b => { const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${b}`)).blob()); const c = new OffscreenCanvas(1, 1).getContext('2d'); c.drawImage(i, 0, 0, 1, 1); const [r, g, bl] = c.getImageData(0, 0, 1, 1).data; return r > 150 && g < 100 ? 'red' : g > 150 && r < 100 ? 'green' : bl > 150 && r < 100 ? 'blue' : `${r},${g},${bl}`; }, b); };

  await step('video: insert from the toolbar, size and preview picture', async () => {
    await S(page, () => { window.slideStudio.tools.newBlank(); window.slideStudio.actions.newSlide('blank'); });
    await page.waitForTimeout(200);
    await pick(() => page.click('.tb-btn[data-id="tool-video"]'), 'clip.webm');
    const o = await sel();
    eq(o.type, 'video', 'type');
    eq([o.vw, o.vh].join(), '640,360', 'video size');
    assert(Math.abs(o.dur - 4) < 0.1, `length ${o.dur}`);
    assert(o.poster && Math.abs(o.w / o.h - 1) < 0.01, 'poster and aspect ratio');
    const c = await objPt(page, "o.type === 'video'");
    eq(await colorAt(page, c.x - 100, c.y - 60), 'red', 'first frame on the slide');
    assert(await S(page, () => window.slideStudio.state.active.snapshot().length < 300000), 'undo steps hold no video data');
    await page.screenshot({ path: path.join(OUT, 'video-editor.png') });
  });

  await step('video: a clip that fades in from black gets a visible preview picture', async () => {
    await pick(() => menu(page, 'Insert', 'Video…'), 'fade.webm');
    const c = await objPt(page, "o.name === 'fade.webm'");
    eq(await colorAt(page, c.x - 100, c.y - 60), 'red', 'preview');
    await page.keyboard.press('Delete');
  });

  await step('video: double-click plays it on the slide, again pauses; moving stops it', async () => {
    const c = await objPt(page, "o.type === 'video'");
    await page.mouse.dblclick(c.x, c.y);
    await page.waitForFunction(() => { const v = document.querySelector('.dv-slide video'); return v && !v.paused && v.currentTime > 0.1; });
    await page.waitForTimeout(400);
    await page.mouse.dblclick(c.x, c.y);
    await page.waitForFunction(() => document.querySelector('.dv-slide video')?.paused);
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x - 60, c.y - 40, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(100);
    assert(!(await page.$('.dv-slide video')), 'preview gone after moving');
    assert((await sel()).x < 0.2, 'moved');
  });

  await step('video: trim, crop, playback settings and undo', async () => {
    await page.fill('.insp-scroll input[aria-label="Start (seconds)"]', '1.7'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
    await page.fill('.insp-scroll input[aria-label="End (seconds)"]', '2.6'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
    let o = await sel();
    eq([o.start, o.end].join(), '1.7,2.6', 'trim');
    await page.fill('.insp-scroll input[aria-label="End (seconds)"]', '1'); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
    eq((await sel()).end, 2.6, 'an end before the start is refused');
    await S(page, () => { document.querySelector('.vid-clip').currentTime = 2; });
    await page.waitForFunction(() => { const v = document.querySelector('.vid-clip'); return !v.seeking && v.readyState > 1; });
    await page.click('.btn:has-text("Use this frame")'); await page.waitForTimeout(200);
    let c = await objPt(page, "o.type === 'video'");
    eq(await colorAt(page, c.x - 100, c.y - 60), 'green', 'chosen preview picture');
    // Narrow the box: the video is cropped, not squeezed
    await S(page, () => window.slideStudio.actions.resizeTo(0.3, null));
    await S(page, () => window.slideStudio.actions.patch({ crop: { x: 0, y: 0.5, zoom: 1.5 } }, 'Crop video'));
    const r = await S(page, () => { const b = document.querySelector('.dv-slide .sobj-video'), i = b.querySelector('img'); return { ratio: i.offsetWidth / i.offsetHeight, over: i.offsetWidth / b.offsetWidth, left: parseFloat(i.style.left) }; });
    assert(Math.abs(r.ratio - 16 / 9) < 0.02 && r.over > 2.5 && Math.abs(r.left) < 0.1, `cropped: ${JSON.stringify(r)}`);
    await page.click('.check:has-text("No sound") input'); await page.waitForTimeout(80);
    await page.click('.segmented button:has-text("Automatically")'); await page.waitForTimeout(80);
    o = await sel();
    eq([o.muted, o.play].join(), 'true,auto', 'settings');
    await page.click('.tb-btn[data-id="undo"]');
    eq((await sel()).play, 'click', 'undo');
    await page.click('.tb-btn[data-id="redo"]');
    await page.screenshot({ path: path.join(OUT, 'video-inspector.png') });
  });

  await step('slideshow: a video starts by itself, keeps to its trim and stops with the slide', async () => {
    await S(page, async () => {
      const s = window.slideStudio, d = s.state.active, v = d.slide.objects.find(o => o.type === 'video');
      const copy = { ...JSON.parse(JSON.stringify(v)), id: 'second', play: 'click', start: 0, end: null, crop: null, x: 0.55, w: 0.4, h: 0.4, y: 0.3 };
      d.change('x', () => d.addObject(copy));
      s.actions.newSlide('blank'); s.present(d, { from: 1 });
    });
    let s = await waitShow(s => s.videos[0]?.playing, 'autoplay');
    assert(s.videos[0].time >= 1.6, `starts at the trim: ${s.videos[0].time}`);
    eq(s.videos[1].playing, false, 'the other waits for a click');
    s = await waitShow(s => !s.videos[0].playing, 'stops at the end of the trim');
    assert(Math.abs(s.videos[0].time - 2.6) < 0.15, `stopped at ${s.videos[0].time}`);
    await page.keyboard.press('ArrowRight');
    s = await waitShow(s => s.videos[1]?.playing && s.videos[1].time > 0.2, 'next click starts the waiting video');
    eq(s.index, 1, 'still on the slide');
    await page.keyboard.press('s'); // presenter view redraws the slide
    s = await waitShow(x => x.videos[1].playing && x.videos[1].time > s.videos[1].time + 0.1, 'keeps playing in the presenter view');
    await page.screenshot({ path: path.join(OUT, 'video-presenter.png') });
    await page.keyboard.press('b'); await page.waitForTimeout(100);
    eq((await show()).videos[1].playing, false, 'black screen pauses');
    await page.keyboard.press('b');
    await waitShow(s => s.videos[1].playing, 'and continues');
    await page.keyboard.press('k'); await page.waitForTimeout(100);
    eq((await show()).videos[1].playing, false, 'K pauses');
    const box = await page.locator('.pr-main .sobj[data-id="second"]').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
    s = await waitShow(s => s.videos[1].playing, 'a click on the video continues it');
    eq(s.index, 1, 'without leaving the slide');
    // Controls reached with Tab keep their own keys; after a mouse click the keys belong to the slideshow
    const bar = page.locator('.pr-main .sobj[data-id="second"] .vp-bar');
    await bar.locator('button').last().focus();
    const quiet = (await show()).videos[1].muted;
    await page.keyboard.press('Space'); await page.waitForTimeout(150);
    s = await show();
    eq([s.index, s.videos[1].muted].join(), `1,${!quiet}`, 'Space on the sound button');
    await bar.locator('input').focus();
    await page.keyboard.press('Home'); await page.waitForTimeout(150);
    s = await show();
    assert(s.index === 1 && s.videos[1].time < 1, `Home on the seek bar: ${JSON.stringify(s)}`);
    await bar.locator('input').click();
    eq(await page.evaluate(() => !!document.activeElement.closest('.vp-bar')), false, 'focus after a mouse click');
    await page.keyboard.press('ArrowRight');
    s = await waitShow(s => s.index === 2, 'next slide');
    eq(s.videos.length, 0, 'no videos left running');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert(!page.errors.length, page.errors.join('\n'));
  });

  await step('video: PowerPoint file holds the original file, trim, crop and timing', async () => {
    await S(page, () => { const d = window.slideStudio.state.active; d.goto(d.slides[1].id); d.change('x', () => { Object.assign(d.slide.objects[0], { radius: 0.2, loop: true }); Object.assign(d.slide.objects[1], { fit: 'contain', w: 0.4, h: 0.6 }); }); });
    const file = await download(page, () => S(page, () => { window.slideStudio.tools.exportPptx(); }), 'video-out.pptx');
    const [a, b] = verify('pptx', file).slides[1].videos;
    eq(a.sha1, sha1('clip.webm'), 'same bytes');
    eq(a.type, 'video/webm', 'type');
    eq(a.part, b.part, 'one file for both videos');
    assert(a.linked && a.unique_ids, 'links and timeline ids');
    assert(+a.trim.st === 1700 && Math.abs(+a.trim.end - 1400) < 60, `trim ${JSON.stringify(a.trim)}`);
    assert(+a.crop.l === 0 && +a.crop.r > 50000 && Math.abs(+a.crop.t - 16667) < 60, `crop ${JSON.stringify(a.crop)}`);
    eq([a.start.join(), b.start.join(), a.mute, a.loop, a.geom].join(), 'withEffect,clickEffect,true,true,roundRect', 'playback');
    assert(Math.abs(b.box[2] / b.box[3] - 16 / 9) < 0.01, `"fit inside" keeps the shape: ${b.box}`);
  });

  await step('video: re-opening that file gives the same settings back', async () => {
    await openFile(page, 'video-out.pptx');
    const [a, b] = await S(page, () => window.slideStudio.state.active.slides[1].objects.map(({ poster, ...o }) => o));
    eq([a.start, a.play, a.loop, a.muted, a.fit, +a.radius.toFixed(2)].join(), '1.7,auto,true,true,cover,0.2', 'first');
    assert(Math.abs(a.end - 2.6) < 0.05, `end ${a.end}`);
    assert(Math.abs(a.crop.zoom - 1.5) < 0.01 && a.crop.x < 0.01, `crop ${JSON.stringify(a.crop)}`);
    eq([b.start, b.end, b.play, b.loop].join(), '0,,click,false', 'second');
  });

  await step('video: a deck from elsewhere; a format the browser cannot play is kept', async () => {
    await openFile(page, 'movies.pptx');
    const v = await S(page, () => window.slideStudio.state.active.slides[0].objects.map(o => [o.type, o.vw, o.playable]));
    eq(v[0].join(), 'video,640,true', 'playable video');
    const file = await download(page, () => S(page, () => { window.slideStudio.tools.exportPptx(); }), 'movies-out.pptx');
    const out = verify('pptx', file).slides[0].videos;
    eq(out.map(x => x.sha1).join(), [sha1('clip.webm'), sha1('clip.wmv'), sha1('clip.mp4')].join(), 'all files unchanged');
    if (!v[1][2]) { // the WebKit build for Linux does play WMV
      await S(page, () => { const d = window.slideStudio.state.active; d.select([d.slide.objects[1].id]); });
      await page.waitForSelector('.insp-scroll :text("cannot play this video")');
    }
    return `playable here: WMV ${v[1][2]}, H.264 ${v[2][2]}`;
  });

  await step('video: MP4 dropped on the slide; JSON and PDF exports', async () => {
    await S(page, () => { window.slideStudio.tools.newBlank(); window.slideStudio.actions.newSlide('blank'); });
    await filesInPage(page, ['clip-av1.mp4']);
    const c = await pt(page, 0.5, 0.5);
    await S(page, ([x, y]) => { const dt = new DataTransfer(); dt.items.add(new File([window.__files[0]], 'clip-av1.mp4', { type: 'video/mp4' })); dispatchEvent(new DragEvent('drop', { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, [c.x, c.y]);
    await page.waitForFunction(() => window.slideStudio.state.active.selected[0]?.type === 'video');
    const json = await S(page, async () => { const s = window.slideStudio; const b = await s.ops.writeJson(s.state.active); const d = await s.ops.readDeck(new File([b], 'x.json')); return { size: b.size, type: d.slides[1].objects[0].type }; });
    assert(json.type === 'video' && json.size > fs.statSync(path.join(OUT, 'clip-av1.mp4')).size, JSON.stringify(json));
    const png = await S(page, async () => { const s = window.slideStudio, d = s.state.active; const o = await s.ops.writeImages(d, { scale: 1, only: [d.slide] }); const i = await createImageBitmap(o.blob); const g = new OffscreenCanvas(1280, 720).getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(640, 360, 1, 1).data]; });
    assert(png[0] > 200 && png[1] < 60, `preview picture in PNG: ${png}`);
    const pdf = await S(page, async () => { const s = window.slideStudio; return (await s.ops.writePdf(s.state.active, {})).size; });
    assert(pdf > 2000, 'pdf');
  });

  await step('video: the HTML slideshow plays it without the app', async () => {
    await S(page, () => { const d = window.slideStudio.state.active; d.change('x', () => { d.slides.shift(); d.slideId = d.slides[0].id; d.slide.objects[0].play = 'click'; d.slides.push({ ...JSON.parse(JSON.stringify(d.slide)), id: 'z', objects: [{ ...d.slide.objects[0], id: 'auto', play: 'auto', muted: true }] }); }); });
    await download(page, () => S(page, () => { window.slideStudio.tools.exportHtml(); }), 'video.html');
    const p2 = await page.context().newPage();
    const errs = [];
    p2.on('pageerror', e => errs.push(e.message));
    await p2.goto(`file://${path.join(OUT, 'video.html')}`);
    await p2.waitForSelector('.s.on video');
    eq(await p2.evaluate(() => document.querySelector('.s.on video').paused), true, 'waits');
    await p2.keyboard.press('ArrowRight');
    await p2.waitForFunction(() => document.querySelector('.s.on video').currentTime > 0.2);
    await p2.focus('.s.on .vp-bar button');
    await p2.keyboard.press('Enter');
    await p2.waitForFunction(() => document.querySelector('.s.on video').paused);
    await p2.evaluate(() => document.activeElement.blur());
    await p2.keyboard.press('ArrowRight');
    await p2.waitForFunction(() => { const v = document.querySelectorAll('.s')[1].querySelector('video'); return !v.paused && v.currentTime > 0.2; });
    eq(await p2.evaluate(() => document.querySelectorAll('.s')[0].querySelector('video').paused), true, 'first video stopped');
    await p2.close();
    assert(!errs.length, errs.join('\n'));
  });

  await step('video: closing the decks frees the video files', async () => {
    await S(page, async () => { for (const d of window.slideStudio.state.docs) d.dirty = false; });
    for (let n = (await page.$$('.tab-close')).length; n > 0; n--) { await page.click('.tab-close'); await page.waitForTimeout(80); }
    const left = await S(page, async () => { const m = await import('./js/media.js'); return m.mediaCount(); });
    eq(left, 0, 'videos in memory');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Dark mode ────────────────────────────────────────────────────────────────
if (SECTIONS.includes('dark')) {
  const page = await newPage({ theme: 'dark' });
  await step('dark mode: start screen, editor, inspector', async () => {
    eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'theme');
    await page.screenshot({ path: path.join(OUT, 'dark-start.png') });
    await S(page, () => { window.slideStudio.tools.newFromTemplate('kpi'); });
    await page.waitForTimeout(300);
    await S(page, () => { const d = window.slideStudio.state.active; d.goto(d.slides[1].id); d.select([d.slides[1].objects.at(-1).id]); });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, 'dark-editor.png') });
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Phone ────────────────────────────────────────────────────────────────────
if (SECTIONS.includes('phone')) {
  const page = await newPage({ mobile: true });
  await step('phone: start screen, template, slide drawer, bottom sheet', async () => {
    await page.screenshot({ path: path.join(OUT, 'phone-start.png') });
    await page.tap('.start-card:has-text("New deck from template")');
    await page.waitForSelector('.backdrop.show .tp-card');
    await page.tap('.tp-card[data-id="workshop"]');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'phone-editor.png') });
    await page.tap('.tb-btn[data-id="sidebar"]');
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => document.body.classList.contains('side-open')), 'drawer open');
    await page.screenshot({ path: path.join(OUT, 'phone-drawer.png') });
    await page.tap('.sl-item >> nth=2');
    await page.waitForTimeout(400);
    eq((await D(page)).index, 2, 'picked slide');
    assert(!(await page.evaluate(() => document.body.classList.contains('side-open'))), 'drawer closes');
  });
  await step('phone: tap to select shows 18px handles; format sheet opens', async () => {
    const p = await objPt(page, "o.role === 'title' || o.type === 'text'");
    await page.tap(`body`, { position: { x: p.x, y: p.y } });
    await page.waitForTimeout(200);
    const size = await page.evaluate(() => document.querySelector('.dv-h')?.getBoundingClientRect().width);
    eq(Math.round(size), 18, 'handle size');
    await page.tap('.tb-btn[data-id="inspector"]');
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => document.body.classList.contains('insp-open')), 'sheet open');
    await page.screenshot({ path: path.join(OUT, 'phone-sheet.png') });
    await page.evaluate(() => document.getElementById('mBackdrop').click());
  });
  await step('phone: present and swipe', async () => {
    await page.tap('.tb-btn[data-id="present"]');
    await page.waitForSelector('.presenter');
    const before = await S(page, () => import('./js/presenter.js').then(m => m.presenterState().index));
    const box = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    await page.evaluate(({ w, h }) => {
      const t = document.querySelector('.pr-main');
      const touch = (type, x) => t.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', clientX: x, clientY: h / 2, isPrimary: true, pointerId: 7 }));
      touch('pointerdown', w * 0.8); touch('pointermove', w * 0.5); touch('pointerup', w * 0.2);
    }, box);
    await page.waitForTimeout(600);
    const after = await S(page, () => import('./js/presenter.js').then(m => m.presenterState().index));
    await page.screenshot({ path: path.join(OUT, 'phone-present.png') });
    eq(after, before + 1, 'swiped to next');
    await page.keyboard.press('Escape');
    assert(!page.errors.length, page.errors.join('\n'));
  });
  await page.context().close();
}

// ─── Languages ────────────────────────────────────────────────────────────────
if (SECTIONS.includes('lang')) {
  for (const lang of (process.env.LANGS || 'en,de,fr,es,cs,pl').split(',')) {
    for (const mobile of [false, true]) {
      const page = await newPage({ lang, mobile });
      await step(`${lang}${mobile ? ' phone' : ''}: all views and dialogs translated`, async () => {
        await page.waitForTimeout(200);
        await S(page, () => { window.slideStudio.tools.newFromTemplate('pitch'); });
        await page.waitForTimeout(250);
        if (!mobile) {
          for (const b of await page.$$('.menubar-item')) {
            await b.dispatchEvent('pointerdown'); await page.waitForTimeout(60);
            for (const s of await page.$$('.menu .menu-item:has(.mi-key svg)')) { await s.hover().catch(() => {}); await page.waitForTimeout(40); }
            await page.keyboard.press('Escape');
          }
          for (const b of await page.$$('.tb-btn.has-menu, .tb-btn.tb-split')) { if (await b.isVisible() && !(await b.isDisabled())) { await b.click(); await page.waitForTimeout(50); await page.keyboard.press('Escape'); } }
          for (const b of await page.$$('.rail-btn')) { await b.click(); await page.waitForTimeout(120); }
        } else {
          await page.tap('#menuBtn'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
          await page.tap('.tb-btn[data-id="sidebar"]'); await page.waitForTimeout(200);
          for (const b of await page.$$('.rail-btn')) { await b.click(); await page.waitForTimeout(120); }
          await page.evaluate(() => document.getElementById('mBackdrop').click());
        }
        const dialogs = ['templateGallery()', 'chartDialog()', 'tableDialog()', 'pdfDialog()', 'imagesDialog()', 'brandDialog()',
          'convertDialog([new File(["x"], "a.pptx")])', 'mergeDialog([new File(["x"], "m.pptx")])'];
        for (const call of dialogs) {
          await page.evaluate(c => { new Function('t', `t.${c}`)(window.slideStudio.tools); }, call);
          await page.waitForSelector('.backdrop.show .dialog');
          await page.waitForTimeout(150);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        }
        for (const kind of ['object', 'slide']) {
          await S(page, k => { import('./js/store.js').then(m => m.emit('ctxmenu', { x: 300, y: 300, kind: k })); }, kind);
          await page.waitForTimeout(120);
          await page.keyboard.press('Escape');
        }
        // Object panels: text, shape, table, chart, image-less
        await S(page, () => { const s = window.slideStudio, d = s.state.active; return import('./js/doc.js').then(m => import('./js/media.js').then(x => { const media = x.addMedia(new Blob(['x']), 'a.webm'); d.change('Insert video', () => { d.slides[0].objects.push(m.newVideo({ media, dur: 5, poster: x.blankPoster() }), m.newVideo({ media, playable: false, name: 'b', poster: x.blankPoster() })); }); })); });
        const kinds = ["o.type === 'video'", "o.type === 'video' && !o.playable", "o.role === 'title'", "o.type === 'shape'", "o.type === 'table'", "o.type === 'chart'"];
        for (const find of kinds) {
          await S(page, find => { const d = window.slideStudio.state.active; const f = new Function('o', `return ${find}`); const s = d.slides.find(s => s.objects.some(f)); if (!s) return; d.goto(s.id); d.select([s.objects.find(f).id]); }, find);
          await page.waitForTimeout(120);
          if (mobile) { await page.tap('.tb-btn[data-id="inspector"]'); await page.waitForTimeout(200); await page.evaluate(() => document.getElementById('mBackdrop').click()); }
        }
        await S(page, () => window.slideStudio.state.active.select([]));
        await page.waitForTimeout(120);
        if (mobile) { await page.tap('.tb-btn[data-id="inspector"]'); await page.waitForTimeout(200); await page.evaluate(() => document.getElementById('mBackdrop').click()); }
        if (lang !== 'en' && !mobile) await page.screenshot({ path: path.join(OUT, `lang-${lang}.png`) });
        await page.keyboard.press('?'); await page.waitForTimeout(100); await page.keyboard.press('Escape');
        await S(page, () => { window.slideStudio.present(window.slideStudio.state.active, { from: 0, presenterView: true }); });
        await page.waitForTimeout(250); await page.keyboard.press('End'); await page.waitForTimeout(500); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(500); await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        const missing = await page.evaluate(() => window.__missingStrings());
        if (missing.length && process.env.MISSING_OUT) fs.writeFileSync(process.env.MISSING_OUT + `-${mobile ? 'm' : 'd'}.json`, JSON.stringify(missing));
        assert(!missing.length, 'missing translations: ' + JSON.stringify(missing));
        assert(!page.errors.length, page.errors.join('\n'));
      });
      await page.context().close();
    }
  }
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
