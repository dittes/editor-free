// Work that was not saved must come back after the page is closed without warning.
//
//   python3 -m http.server 8130 &          (in the editor-free folder)
//   node shared/tests/unsaved.mjs [http://localhost:8130] [app …]

const PW = process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs';
const { chromium } = await import(PW).then(m => m.default || m);
const [base = 'http://localhost:8130', ...only] = process.argv.slice(2);

// api: the app's object on window; make: starts a document and changes it; has: is the change there?
const APPS = {
  presentation: { api: 'slideStudio', make: s => { s.tools.newFromTemplate('kpi'); const d = s.state.active; d.change('x', () => { d.slides[1].notes = 'Come back'; }); }, has: s => s.state.active?.slides[1].notes === 'Come back' },
  spreadsheet: { api: 'sheetStudio', make: s => { s.tools.newBlank(); const d = s.state.active; d.change('x', () => d.setCell(2, 1, { raw: 'Come back', value: 'Come back' })); }, has: s => JSON.stringify([...s.state.active.sheet.cells.values()]).includes('Come back') },
  chart: { api: 'chartStudio', make: async s => { await s.openSample('sales'); const d = s.state.active; d.change('x', () => { d.spec.title = 'Come back'; }); }, has: s => s.state.active?.spec.title === 'Come back' },
  diagram: { api: 'diagramStudio', make: s => { const d = s.newDoc(); d.change('x', data => { data.nodes.push({ id: 'n1', shape: 'rect', x: 0, y: 0, w: 120, h: 60, text: 'Come back' }); }); }, has: s => s.state.active?.nodes[0]?.text === 'Come back' },
  'qr-code': { api: 'qrStudio', make: s => { const d = s.newCode('url'); d.change('x', () => { d.fields.url = 'https://come.back'; }); }, has: s => s.state.active?.fields.url === 'https://come.back' },
};

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
let bad = 0;
for (const [app, { api, make, has }] of Object.entries(APPS)) {
  if (only.length && !only.includes(app)) continue;
  const context = await browser.newContext();
  const errors = [];
  const visit = async () => { const p = await context.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto(`${base}/${app}/`); await p.waitForFunction(a => window[a]?.state, api); await p.waitForTimeout(300); return p; };
  try {
    let page = await visit();
    await page.evaluate(`(${make})(window.${api})`);
    await page.waitForTimeout(4200);
    await page.close({ runBeforeUnload: false });
    page = await visit();
    await page.locator('.start-unsaved .recent').first().click({ timeout: 4000 });
    await page.waitForTimeout(700);
    if (!await page.evaluate(`(${has})(window.${api})`)) throw new Error('the change is not there');
    if (!await page.evaluate(a => window[a].state.active.dirty, api)) throw new Error('not marked as unsaved');
    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`✓ ${app}: unsaved work comes back`);
  } catch (err) { bad++; console.log(`✗ ${app}: ${err.message}`); }
  await context.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
