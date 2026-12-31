// End-to-end tests for Color Studio. Usage: node tests/run.mjs [url] [outDir]
// Desktop light and dark, phone, and every language. Fails on any console error or warning,
// missing translation or failed check. Downloads go to outDir for tests/verify.py.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');
const url = process.argv[2] || 'http://localhost:8765/color/', out = process.argv[3] || '/tmp/color-out';
fs.mkdirSync(out, { recursive: true });
let failed = 0, count = 0;
const check = (name, ok, info = '') => { count++; if (!ok) failed++; if (!ok || process.env.VERBOSE) console.log(`${ok ? '✓' : '✗'} ${name}${info !== '' ? ` (${info})` : ''}`); };
const browser = await chromium.launch();

async function session(opts, theme = 'light', lang = 'en', query = '') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.addInitScript(l => { localStorage.setItem('editorfree.lang', l); delete window.showSaveFilePicker; delete window.showOpenFilePicker; }, lang);
  const page = await ctx.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
  page.on('pageerror', e => errors.push(`pageerror: ${e.stack}`));
  await page.goto(url + query);
  await page.waitForFunction(() => window.colorStudio);
  return { ctx, page, errors };
}
const hexes = p => p.evaluate(() => colorStudio.state.active.hexes);
const rule = p => p.evaluate(() => colorStudio.state.active.rule);
const clip = p => p.evaluate(() => navigator.clipboard.readText());
const settle = p => p.waitForTimeout(150);
async function saveDownload(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const slide = (page, id, v) => page.locator(`.wheel-ctl [data-id="${id}"], .img-bar [data-id="${id}"], .grad-ctl [data-id="${id}"], #inspector [data-id="${id}"]`).first().evaluate((n, x) => { n.value = x; n.dispatchEvent(new Event('input', { bubbles: true })); }, v);

const jobs = [];
// One after the other: both use the clipboard, which the pages share.
jobs.push(async () => { for (const theme of ['light', 'dark']) await desktop(theme); });
async function desktop(theme) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, theme), T = n => `${theme}: ${n}`;
  await page.waitForSelector('.start-card');
  check(T('8 start cards, 4 per row'), await page.locator('.start-card').count() === 8 && await page.evaluate(() => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length) === 4);
  check(T('theme follows the system'), await page.evaluate(() => document.documentElement.dataset.theme) === theme);

  // From one colour: the example of the reference screenshot
  await page.click('[data-task="one"]'); await settle(page);
  await page.fill('#seedIn', '#9ae92b');
  check(T('14 palettes from one colour'), await page.locator('[data-gen]').count() === 14);
  await page.click('[data-gen="triadic"] .pal-main'); await settle(page);
  check(T('triadic of #9AE92B'), (await hexes(page)).join() === '#9AE92B,#2B9AE9,#E92B9A', await hexes(page));
  check(T('hue, saturation, lightness'), /85° · 81% · 54%/.test(await page.locator('.card-sw').first().innerText()));
  for (const [r, n] of [['complementary', 2], ['analogous', 3], ['split', 3], ['tetradic', 4], ['square', 4], ['mono', 5], ['triadic', 3]]) {
    await page.selectOption('#ruleSel', r);
    const h = await hexes(page);
    check(T(`${r}: ${n} colours, base first`), h.length === n && h[0] === '#9AE92B' && new Set(h).size === n, h);
  }
  // Sliders and wheel
  await slide(page, 'h', 200); await settle(page);
  check(T('hue slider turns the harmony'), await page.evaluate(() => colorStudio.state.active.colors.map(c => Math.round(c.h)).join()) === '200,320,80');
  await slide(page, 'n', 6);
  check(T('six colours'), new Set(await hexes(page)).size === 6);
  await slide(page, 'n', 3);
  const box = await page.locator('.wheel').boundingBox(), at = (deg, s) => [box.x + box.width / 2 * (1 + Math.sin(deg * Math.PI / 180) * s), box.y + box.height / 2 * (1 - Math.cos(deg * Math.PI / 180) * s)];
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 8 }); await page.mouse.up(); await settle(page); };
  const st = () => page.evaluate(() => colorStudio.state.active.colors.map(c => [Math.round(c.h), +c.s.toFixed(2)]));
  let s0 = (await st())[0];
  await drag(at(200, s0[1]), at(30, 0.6));
  let now = await st();
  check(T('dragging the base'), Math.abs(now[0][0] - 30) < 3 && Math.abs(now[0][1] - 0.6) < 0.02 && Math.abs(now[1][0] - 150) < 3, JSON.stringify(now));
  await drag(at(150, 0.6), at(180, 0.8));
  now = await st();
  check(T('dragging another handle turns all'), Math.abs(now[0][0] - 60) < 3 && Math.abs(now[1][0] - 180) < 3 && await rule(page) === 'triadic', JSON.stringify(now));
  await page.click('.cs-seg-box button:nth-child(2)'); await settle(page);
  await page.fill('#hexIn', '#FF0000'); await page.selectOption('#ruleSel', 'complementary');
  check(T('paint wheel: red against green'), await page.evaluate(() => { const h = colorStudio.state.active.colors[1].h; return h > 110 && h < 160; }));
  await page.locator('.wheel-h.base').focus(); await page.keyboard.press('ArrowRight');
  check(T('arrow key turns the wheel'), (await hexes(page))[0] !== '#FF0000');
  // Undo everything, redo everything
  const last = await page.evaluate(() => JSON.stringify(colorStudio.state.active.hexes));
  const steps = await page.evaluate(() => { let n = 0; while (colorStudio.state.active.canUndo) { colorStudio.undo(); n++; } return n; });
  const back = await page.evaluate(() => { while (colorStudio.state.active.canRedo) colorStudio.redo(); return JSON.stringify(colorStudio.state.active.hexes); });
  check(T('undo and redo all'), steps > 8 && back === last, steps);

  // Free palette: samples, editing, locks, mixing, order
  await page.click('.rail-btn[data-tab=samples]');
  check(T('48 samples'), await page.locator('[data-sample]').count() === 48);
  await page.click('[data-cat=retro]');
  check(T('category filter'), await page.locator('[data-sample]').count() === 6);
  await page.locator('[data-sample] .pal-main').first().click(); await settle(page);
  check(T('sample applied'), (await hexes(page)).length === 5 && await rule(page) === 'custom');
  await page.locator('.card-sw').nth(1).hover();
  await page.locator('.card-sw').nth(1).locator('.sw-tools button').first().click();
  const kept = (await hexes(page))[1];
  await page.evaluate(() => document.activeElement.blur());
  for (let i = 0; i < 4; i++) await page.keyboard.press('Space');
  let h = await hexes(page);
  check(T('mixing keeps the locked colour'), h[1] === kept && h.length === 5 && new Set(h).size === 5, h);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Alt+ArrowRight');
  check(T('keyboard move'), (await hexes(page)).length === 5);
  await page.keyboard.press('Control+d'); check(T('duplicate'), (await hexes(page)).length === 6);
  await page.keyboard.press('Delete'); check(T('remove'), (await hexes(page)).length === 5);
  await page.locator('.card-sw').first().dragTo(page.locator('.card-sw').nth(3)); await settle(page);
  check(T('drag to reorder'), (await hexes(page))[3] === h[0] || (await hexes(page)).join() !== h.join(), await hexes(page));
  await page.locator('.card-sw .sw-hex').first().click(); await settle(page);
  check(T('copy hex'), await clip(page) === (await hexes(page))[0]);
  await page.evaluate(() => navigator.clipboard.writeText('body { color: #123456; background: rgb(250 200 10) }'));
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Control+v'); await settle(page);
  h = await hexes(page);
  check(T('paste CSS'), h.includes('#123456') && h.includes('#FAC80A'), h);
  await page.click('.rail-btn[data-tab=library]'); await page.fill('#nameFind', 'rebecca');
  await page.click('.name-sw'); check(T('named colour'), (await hexes(page)).includes('#663399'));
  await page.click('.rail-btn[data-tab=mine]'); await page.click('#addMine'); await settle(page);
  check(T('my palettes'), await page.locator('.sv-mine .pal-card').count() === 1);
  // Inspector
  await page.fill('#hexIn', 'hsl(210, 50%, 40%)'); await page.fill('#nameIn', 'Größe & "Mut"'); await settle(page);
  check(T('any colour notation'), await page.evaluate(() => colorStudio.state.active.current.hex) === '#336699');
  await page.click('[data-fmt=oklch]'); check(T('copy OKLCH'), /^oklch\(/.test(await clip(page)), await clip(page));
  await slide(page, 's', 0); await slide(page, 'h', 77); await slide(page, 's', 50);
  check(T('grey keeps its hue'), await page.evaluate(() => Math.round(colorStudio.state.active.current.h)) === 77);

  // Views
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('3'); await settle(page);
  check(T('shades: 11 steps each'), await page.locator('.shade').count() === 11 * (await hexes(page)).length);
  check(T('own colour sits in its row'), await page.evaluate(() => [...document.querySelectorAll('.shade-row')].every((r, i) => r.querySelector('.at').getAttribute('aria-label').endsWith(colorStudio.state.active.hexes[i]))));
  await page.locator('.shade').first().click(); const n0 = (await hexes(page)).length;
  await page.locator('.toast .link-btn').last().click(); check(T('add a shade'), (await hexes(page)).length === n0 + 1);
  await page.evaluate(() => { const d = colorStudio.newPalette({ data: { colors: ['#777777', '#FFFFFF', '#E02020', '#4F9A2E'] }, view: 'contrast' }); colorStudio.viewer.pair = [d.colors[0].id, d.colors[1].id]; colorStudio.viewer.update(); });
  check(T('contrast is not rounded up'), /4\.47 : 1/.test(await page.locator('.ratio').innerText()), await page.locator('.ratio').innerText());
  await page.click('.fix'); await settle(page);
  check(T('fix reaches 4.5'), parseFloat(await page.locator('.ratio strong').innerText()) >= 4.5);
  check(T('vision warning for red and green'), /3 \+ 4/.test(await page.locator('.cvd').innerText()), (await page.locator('.cvd').innerText()).replace(/\n/g, ' '));
  await page.screenshot({ path: `${out}/${theme}-contrast.png` });
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('5'); await slide(page, 'gangle', 45);
  check(T('gradient CSS'), /linear-gradient\(45deg in oklab, #/.test(await page.locator('.grad-code').innerText()));
  await page.keyboard.press('6'); await settle(page);
  check(T('preview fills'), await page.locator('.pv-pattern i').count() === 48);
  await page.screenshot({ path: `${out}/${theme}-preview.png` });

  // Picture
  await page.keyboard.press('2'); await page.click('[data-pic=fruit]'); await page.waitForSelector('.mark');
  check(T('five colours from a picture'), (await hexes(page)).length === 5 && await page.locator('.mark').count() === 5, await hexes(page));
  await slide(page, 'count', 8); check(T('eight colours'), (await hexes(page)).length === 8);
  for (const m of ['dominant', 'vibrant', 'muted', 'light', 'dark']) { await page.selectOption('#moodSel', m); check(T(`mood ${m}`), (await hexes(page)).length >= 6, (await hexes(page)).length); }
  const im = await page.locator('.img-stage').boundingBox();
  await page.mouse.click(im.x + im.width * 0.03, im.y + im.height * 0.97); await settle(page);
  check(T('click adds a colour'), await page.locator('.mark').count() === (await hexes(page)).length);
  const mk = await page.locator('.mark.on').boundingBox(), old = (await hexes(page)).at(-1);
  await page.mouse.move(mk.x + 14, mk.y + 14); await page.mouse.down(); await page.mouse.move(im.x + im.width * 0.47, im.y + im.height * 0.42, { steps: 6 });
  check(T('loupe while dragging'), await page.locator('.loupe').isVisible());
  await page.mouse.up(); await settle(page);
  check(T('ring picks the new spot'), (await hexes(page)).at(-1) !== old);
  await page.screenshot({ path: `${out}/${theme}-picture.png` });

  if (theme === 'light') {
    // Exports, checked again by verify.py
    await page.evaluate(() => { colorStudio.newPalette({ name: 'Test Größe', data: { colors: [{ hex: '#9AE92B', name: 'Gelbgrün' }, { hex: '#2B9AE9', name: 'Žlutá Ł' }, '#E92B9A', '#000000', '#FFFFFF'] }, view: 'wheel' }); });
    for (const id of ['css', 'scss', 'tailwind', 'json', 'tokens', 'text', 'gpl', 'ase', 'aco', 'swatches', 'png', 'svg', 'pdf']) {
      await page.keyboard.press('Control+e'); await page.click(`[data-exp=${id}]`);
      const f = await saveDownload(page, () => page.locator('.dlg-footer .primary').click(), `export-${id}.${id === 'text' ? 'txt' : id === 'tokens' ? 'tokens.json' : id === 'tailwind' ? 'tw.css' : id}`);
      check(`export ${id}`, fs.statSync(f).size > 30, fs.statSync(f).size);
      await page.waitForTimeout(250);
      if (['css', 'gpl', 'ase', 'aco', 'swatches', 'json', 'svg'].includes(id)) {
        const got = await page.evaluate(async ([b64, name]) => { const d = await colorStudio.openFile(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name)); const r = [d.hexes, d.colors.map(c => c.name)]; d.dirty = false; await new Promise(r2 => setTimeout(r2, 50)); document.querySelector('.tab.on .tab-close').click(); return r; }, [fs.readFileSync(f).toString('base64'), path.basename(f)]);
        const want = ['#9AE92B', '#2B9AE9', '#E92B9A', '#000000', '#FFFFFF'];
        check(`${id} opens again`, want.every(x => got[0].includes(x)), got[0]);
        if (id === 'svg') check('svg sheet gives only its palette', got[0].length === 5 && got[1][1] === 'Žlutá Ł', got[0]);
        if (id === 'ase' || id === 'aco') check(`${id} keeps names`, got[1][0] === 'Gelbgrün' && got[1][1] === 'Žlutá Ł', got[1]);
      }
    }
    // Unsaved work comes back after the window was closed; an untouched new palette is not kept
    {
      const c2 = await browser.newContext(), a = await c2.newPage();
      await a.goto(page.url().split(/[?#]/)[0]); await a.waitForSelector('.start-card');
      await a.evaluate(() => { colorStudio.newPalette(); const d = colorStudio.newPalette({ name: 'Rescue', data: { colors: ['#123456', '#abcdef'] } }); d.change('Add colour', x => x.add('#ff8800')); });
      await a.waitForTimeout(4200); const at = a.url().split(/[?#]/)[0]; await a.close();
      const b2 = await c2.newPage(); await b2.goto(at); await b2.waitForSelector('.start-unsaved');
      check('one unsaved palette is offered', await b2.locator('.start-unsaved .recent').count() === 1);
      await b2.click('.start-unsaved .recent'); await b2.waitForFunction(() => colorStudio.state.active?.dirty);
      check('unsaved palette is back', await b2.evaluate(() => { const d = colorStudio.state.active; return d.name === 'Rescue' && d.dirty && [...d.hexes].sort().join() === '#123456,#ABCDEF,#FF8800'; }));
      await c2.close();
    }
    // Names, notations and pictures that could go wrong
    const names = await page.evaluate(() => { const d = colorStudio.newPalette({ data: { colors: [{ hex: '#112233', name: 'brand' }, { hex: '#445566', name: 'brand-50' }, { hex: '#778899', name: 'brand' }] } }); return colorStudio.formats.CODE.css.make(d, { shades: true, fmt: 'hex' }).match(/--[\w-]+(?=:)/g); });
    check('shade names are unique', names.length === 36 && new Set(names).size === 36, names);
    for (const fmt of ['rgb', 'hsl', 'hsb', 'oklch', 'lab', 'cmyk']) {
      const n = await page.evaluate(async f => { const d = colorStudio.newPalette({ data: { colors: ['#9AE92B', '#2B9AE9', '#E92B9A'] } }); return (await colorStudio.openFile(new File([colorStudio.formats.CODE.text.make(d, { fmt: f })], 'list.txt')))?.hexes.length; }, fmt);
      check(`plain list in ${fmt} opens again`, n === 3, n);
    }
    const tabs = await page.evaluate(async () => { const c = document.createElement('canvas'); c.width = c.height = 20; const b = await new Promise(r => c.toBlob(r)), n = colorStudio.state.docs.length, h = colorStudio.state.active.hexes.length; await colorStudio.openPicture(b, 'empty.png'); await colorStudio.openPicture(b, 'empty.png', { newTab: true }); return [colorStudio.state.docs.length - n, colorStudio.state.active.hexes.length - h]; });
    check('transparent picture changes nothing', tabs.join() === '0,0' && /No colours found/.test(await page.locator('.toast').last().innerText()), tabs);
    // Native file with picture
    await page.evaluate(() => colorStudio.actions.openSamplePicture('sunset')); await page.waitForSelector('.mark'); await settle(page);
    const before = await hexes(page), file = await saveDownload(page, () => page.keyboard.press('Control+s'), 'native.palette');
    await page.evaluate(async txt => { await colorStudio.openFile(new File([txt], 'native.palette')); }, fs.readFileSync(file, 'utf8')); await settle(page);
    check('own file keeps picture and spots', (await hexes(page)).join() === before.join() && await page.locator('.mark').count() === before.length && await page.evaluate(() => !colorStudio.state.active.dirty));
    await page.evaluate(() => colorStudio.openFile(new File(['{"app":"colorstudio","colors":[{"hex":"\\"><img src=x onerror=alert(1)>"},{"hex":"#abcdef","name":"<b>x</b>"}],"rule":"triadic","spread":"x"}'], 'odd.palette'))); await settle(page);
    check('odd file is cleaned', (await hexes(page)).join() === '#ABCDEF');
    await page.evaluate(() => colorStudio.openFile(new File(['nothing here'], 'x.txt'))); 
    check('file without colours is reported', /No colours found/.test(await page.locator('.toast').last().innerText()));
    await page.keyboard.press('Escape');
  }
  check(T('console clean'), !errors.length, errors.join('\n'));
  await ctx.close();
}

// Shared link and start-page tasks
jobs.push(async () => {
  const a = await session({ viewport: { width: 1200, height: 800 } }, 'light', 'en', '#c=9ae92b-2b9ae9');
  check('shared link', (await hexes(a.page)).join() === '#9AE92B,#2B9AE9');
  await a.ctx.close();
  for (const task of ['wheel', 'one', 'image', 'samples', 'shades', 'contrast', 'gradient', 'preview']) {
    const b = await session({ viewport: { width: 1200, height: 800 } }, 'light', 'en', `?task=${task}`); await settle(b.page);
    check(`?task=${task}`, await b.page.evaluate(() => !!colorStudio.state.active) && !b.errors.length, b.errors.join());
    await b.ctx.close();
  }
});

// Phone: nothing wider than the screen, touch works
jobs.push(async () => {
  const { ctx, page, errors } = await session(devices['Pixel 7']);
  await page.tap('[data-task=wheel]'); await settle(page);
  for (const v of ['wheel', 'image', 'shades', 'contrast', 'gradient', 'preview']) {
    await page.evaluate(x => colorStudio.setView(x), v);
    if (v === 'image') { await page.tap('[data-pic=harbour]'); await page.waitForSelector('.mark'); }
    await settle(page);
    const w = await page.evaluate(() => [document.querySelector('.app').scrollWidth, document.querySelector('.viewer-wrap').getBoundingClientRect().right, document.querySelector('#viewer').scrollWidth, innerWidth]);
    check(`phone ${v} fits`, w.slice(0, 3).every(x => x <= w[3] + 1), w);
    await page.screenshot({ path: `${out}/phone-${v}.png`, scale: 'css' });
  }
  await page.tap('.tb-btn[data-id=inspector]'); await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/phone-colour.png`, scale: 'css' });
  await page.locator('.acts .btn').nth(2).tap(); check('phone: remove', (await hexes(page)).length === 4);
  check('phone console clean', !errors.length, errors.join('\n'));
  await ctx.close();
});

// Every language: open everything and look for untranslated strings
for (const lang of ['de', 'fr', 'es', 'cs', 'pl']) jobs.push(async () => {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, 'light', lang);
  await page.waitForSelector('.start-card');
  await page.screenshot({ path: `${out}/${lang}-start.png` });
  await page.click('[data-task="one"]');
  for (const r of ['complementary', 'analogous', 'triadic', 'split', 'tetradic', 'square', 'mono', 'custom']) await page.selectOption('#ruleSel', r);
  await page.evaluate(async () => {
    const cs = colorStudio, wait = () => new Promise(r => setTimeout(r, 60));
    for (const tab of ['generate', 'samples', 'library', 'mine']) cs.sidebar.show(tab);
    cs.actions.remember(); cs.actions.remember();
    const d = cs.state.active;
    d.change('Use palette', x => x.replace(['#FF0000', '#FF8800', '#FFFF00', '#808000', '#99DD00', '#00AA00', '#00CCCC', '#66BBFF', '#0000FF', '#8800CC', '#FF00FF', '#FF88BB', '#884411', '#D2B48C', '#888888', '#FFFFFF', '#000000', '#FFE0F0', '#200040', '#777777']));
    for (const v of ['wheel', 'shades', 'contrast', 'gradient', 'preview', 'image']) { cs.setView(v); await wait(); }
    for (const c of d.colors) { d.select(c.id); await wait(); }
    cs.setView('contrast'); cs.viewer.pair = [d.colors[19].id, d.colors[15].id]; cs.viewer.update(); await wait();
    for (const [m] of [['rgb'], ['lch'], ['hsl']]) { cs.inspector.mode = m; cs.inspector.buildSliders(); cs.inspector.update(); }
    await cs.actions.openSamplePicture('harbour'); await wait();
    d.change('Lock colour', x => { x.colors.forEach(c => { c.locked = true; }); }); cs.actions.shuffle();
    d.change('Lock colour', x => { x.colors.forEach(c => { c.locked = false; }); });
    while (d.canUndo) cs.undo(); while (d.canRedo) cs.redo();
    await cs.openFile(new File(['x'], 'a.txt')); await cs.openFile(new File(['#112233 #445566'], 'b.css')); await cs.openFile(new File(['x'], 'c.png'));
    await cs.openFile(new File([Array.from({ length: 40 }, (_, i) => `#1122${(i + 16).toString(16)}`).join(' ')], 'd.css'));
    cs.actions.addColor('#123456');
  });
  errors.splice(0, errors.length, ...errors.filter(e => !/EncodingError|decod/i.test(e)));   // the broken c.png on purpose
  for (const id of await page.evaluate(() => { colorStudio.tools.exportTool(); return [...document.querySelectorAll('[data-exp]')].map(n => n.dataset.exp); })) await page.click(`[data-exp=${id}]`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await page.evaluate(() => { colorStudio.tools.gradientTool(); }); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  const n = await page.locator('.menubar-item').count();
  for (let i = 0; i < n; i++) {
    await page.locator('.menubar-item').nth(i).click();
    for (const row of await page.locator('body > .menu > .menu-item:not(.disabled):has(.mi-key svg)').all()) { await row.hover(); await page.waitForTimeout(30); }
    await page.keyboard.press('Escape'); await page.mouse.click(700, 10);
  }
  await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('?'); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(250);
  await page.locator('.menubar-item').last().click(); await page.locator('body > .menu > .menu-item').nth(1).click(); await settle(page); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // Labels that only show as tooltips
  const tips = await page.evaluate(async () => { const { t } = await import('./js/i18n.js'); document.querySelectorAll('[data-tip]').forEach(x => t(x.dataset.tip)); return window.__missingStrings(); });
  check(`${lang}: everything translated`, !tips.length, JSON.stringify(tips));
  check(`${lang}: toolbar on one line`, await page.evaluate(() => { const b = document.querySelector('#toolbar'); return b.scrollWidth <= b.clientWidth + 1; }));
  await page.evaluate(() => { colorStudio.setView('preview'); }); await settle(page); await page.screenshot({ path: `${out}/${lang}-preview.png` });
  check(`${lang}: console clean`, !errors.length, errors.join('\n'));
  await ctx.close();
});
// Three at a time: the parts do not depend on each other.
await Promise.all([0, 1, 2].map(async () => {
  for (let job; (job = jobs.shift());) await job().catch(e => { failed++; console.log(`✗ stopped: ${e.stack}`); });
}));
await browser.close();
console.log(`${count - failed} of ${count} checks passed`);
process.exit(failed ? 1 : 0);
