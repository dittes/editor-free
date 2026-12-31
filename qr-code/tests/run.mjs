// End-to-end tests for QR Studio. Usage: node tests/run.mjs [url] [outDir]
// Desktop (1440x900) and Pixel 7, light and dark. Fails on any console error or warning,
// any missing i18n string or any failed check. Downloads go to outDir for tests/verify.py.
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8765/qr-code/';
const out = process.argv[3] || '/tmp/qr-out';
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(new URL(import.meta.url).pathname);
const results = [];
const check = (name, ok, info = '') => { results.push([name, !!ok]); console.log(`${ok ? '✓' : '✗'} ${name}${info ? ` (${info})` : ''}`); };
const browser = await chromium.launch();
const expected = {};   // file name -> payload the code must decode to (for verify.py)

async function session(opts, theme, lang = 'en') {
  const ctx = await browser.newContext({ ...opts, colorScheme: theme, acceptDownloads: true });
  await ctx.addInitScript(([l, th]) => {
    localStorage.setItem('editorfree.lang', l); localStorage.setItem('qrstudio.theme', JSON.stringify(th));
    delete window.showSaveFilePicker; delete window.showOpenFilePicker;
  }, [lang, theme]);
  const page = await ctx.newPage();
  // Playwright starts to catch file dialogs with the first listener. Added only at the click, it can come too late.
  page.on('filechooser', () => {});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  await page.goto(url);
  await page.waitForSelector('.start-card');
  return { ctx, page, errors };
}
const Q = (page, fn, arg) => page.evaluate(fn, arg);
const text = page => Q(page, () => window.qrStudio.viewer.text || null);
const waitVerified = page => page.waitForFunction(() => ['ok', 'fail'].includes(window.qrStudio.viewer.check?.scan), null, { timeout: 8000 })
  .then(() => Q(page, () => window.qrStudio.viewer.check.scan)).catch(() => 'timeout');
async function download(page, trigger, name) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), trigger()]);
  const file = path.join(out, name || dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
}
const primary = page => page.locator('.dialog .dlg-footer .btn.primary').last();
async function exportAs(page, fmt, name, px) {
  await page.keyboard.press('Control+e'); await page.waitForSelector('.export-dlg');
  await page.click(`label.choice[data-fmt=${fmt}]`);
  if (px) await page.fill('.export-dlg input[type=number]', String(px));
  return download(page, () => primary(page).click(), name);
}

// ─── Desktop ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { ctx, page, errors } = await session({ viewport: { width: 1440, height: 900 } }, theme);
  const tag = `desktop-${theme}`;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${tag}-start.png` });
  check(`${tag}: 8 start cards`, (await page.locator('.start-card').count()) === 8);
  const cols = await Q(page, () => getComputedStyle(document.querySelector('.start-grid')).gridTemplateColumns.split(' ').length);
  check(`${tag}: 4 cards per row`, cols === 4, `${cols} columns`);
  check(`${tag}: privacy line on start screen`, /Offline · private/.test(await page.locator('.start-privacy').first().textContent()));
  check(`${tag}: static / never expires note`, /never expires/.test(await page.locator('.start-privacy.static').textContent()));
  check(`${tag}: privacy badge in status bar`, /Offline · private/.test(await page.locator('#statusbar').innerText()));
  check(`${tag}: theme applied`, await Q(page, th => document.documentElement.dataset.theme === th, theme));

  // URL code typed into the form
  await page.click('#startDrop .btn.primary');
  await page.fill('.qr-form [name=url]', 'example.com/menu?a=1&b=2');
  await page.waitForTimeout(400);
  check(`${tag}: URL payload normalised`, (await text(page)) === 'https://example.com/menu?a=1&b=2', await text(page));
  check(`${tag}: URL code verified scannable`, (await waitVerified(page)) === 'ok');
  check(`${tag}: pill says verified`, /Verified scannable/.test(await page.locator('#pillScan').innerText()));
  await page.screenshot({ path: `${out}/${tag}-url.png` });
  if (theme === 'light') {
    expected['url.svg'] = expected['url.png'] = expected['url.webp'] = await text(page);
    await exportAs(page, 'svg', 'url.svg');
    await exportAs(page, 'png', 'url.png', 1200);
    await exportAs(page, 'webp', 'url.webp', 800);
    await exportAs(page, 'pdf', 'url.pdf');
  }

  // Wi-Fi with the guest-card template
  await page.click('#toolbar [data-id="type-wifi"]');
  await page.fill('.qr-form [name=ssid]', 'Guest Net; 5G');
  await page.fill('.qr-form [name=password]', 'p@ss:word,1');
  await page.waitForTimeout(400);
  const wifi = await text(page);
  check(`${tag}: Wi-Fi payload escaped`, wifi === 'WIFI:T:WPA;S:Guest Net\\; 5G;P:p@ss\\:word\\,1;;', wifi);
  check(`${tag}: Wi-Fi code verified scannable`, (await waitVerified(page)) === 'ok');
  if (theme === 'light') { expected['wifi.png'] = wifi; await exportAs(page, 'png', 'wifi.png', 1024); }

  // vCard
  await page.click('#toolbar [data-id="type-vcard"]');
  await Q(page, () => { const d = window.qrStudio.state.active; d.change('Edit content', x => { Object.assign(x.fields, { firstName: 'Ada', lastName: 'Lovelace', org: 'Analytical Engines', phone: '+44 20 7946 0000', email: 'ada@example.com' }); }); });
  await page.waitForTimeout(400);
  const vc = await text(page);
  check(`${tag}: vCard payload`, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/.test(vc) && /N:Lovelace;Ada/.test(vc) && /EMAIL[^:]*:ada@example\.com/.test(vc), vc.split('\r\n').length + ' lines');
  check(`${tag}: vCard code verified scannable`, (await waitVerified(page)) === 'ok');
  if (theme === 'light') { expected['vcard.svg'] = vc; await exportAs(page, 'svg', 'vcard.svg'); }

  // Template + logo + undo/redo
  await page.click('[data-id="templates"]').catch(() => Q(page, () => window.qrStudio.sidebar.show('templates')));
  await page.waitForTimeout(200);
  const tpl = page.locator('.tpl-card, .template, [data-template]');
  check(`${tag}: 10 templates`, (await tpl.count()) === 10, `${await tpl.count()}`);
  const before = await Q(page, () => JSON.stringify(window.qrStudio.state.active.style));
  await tpl.nth(1).click(); await page.waitForTimeout(300);
  const afterTpl = await Q(page, () => JSON.stringify(window.qrStudio.state.active.style));
  check(`${tag}: template changes the style`, before !== afterTpl);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#logoUpload')]);
  await chooser.setFiles(path.join(here, 'fixtures', 'logo.png'));
  await page.waitForFunction(() => !!window.qrStudio.state.active.logo.dataUrl);
  check(`${tag}: logo forces error correction H`, (await Q(page, () => window.qrStudio.state.active.ecc)) === 'H');
  check(`${tag}: code with logo verified scannable`, (await waitVerified(page)) === 'ok');
  await page.screenshot({ path: `${out}/${tag}-logo.png` });
  if (theme === 'light') { expected['logo.png'] = await text(page); await exportAs(page, 'png', 'logo.png', 1024); }
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  check(`${tag}: undo removes the logo`, !(await Q(page, () => window.qrStudio.state.active.logo.dataUrl)));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  check(`${tag}: undo reverts the template`, (await Q(page, () => JSON.stringify(window.qrStudio.state.active.style))) === before);
  await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(200);
  check(`${tag}: redo restores template and logo`, !!(await Q(page, () => window.qrStudio.state.active.logo.dataUrl)) && (await Q(page, () => JSON.stringify(window.qrStudio.state.active.style))) === afterTpl);

  // Frame with call to action
  await Q(page, () => window.qrStudio.actions.setFrame('bottom-banner'));
  await page.waitForTimeout(300);
  check(`${tag}: frame label in SVG`, /SCAN ME/.test(await page.locator('#viewer svg').first().innerHTML()));
  check(`${tag}: framed code verified scannable`, (await waitVerified(page)) === 'ok');
  if (theme === 'light') { expected['framed.pdf'] = await text(page); await exportAs(page, 'pdf', 'framed.pdf'); }

  // Native save + reopen keeps it editable
  if (theme === 'light') {
    const f = await download(page, () => page.keyboard.press('Control+s'), 'native.svg');
    await Q(page, () => { const L = window.qrStudio; while (L.state.docs.length) L.app.closeDoc?.(L.state.docs[0], true) ?? L.state.docs.pop(); });
    const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
    await ch2.setFiles(f); await page.waitForTimeout(600);
    check(`desktop: saved SVG reopens editable`, (await Q(page, () => window.qrStudio.state.active?.frame.style)) === 'bottom-banner' && !!(await Q(page, () => window.qrStudio.state.active?.logo.dataUrl)));
  }

  // Scan & decode from a picture
  await Q(page, () => window.qrStudio.sidebar.show('scan'));
  if (fs.existsSync(path.join(out, 'wifi.png'))) {
    const [ch3] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#sidebar button', { hasText: 'Choose image' }).click()]);
    await ch3.setFiles(path.join(out, 'wifi.png'));
    await page.waitForSelector('[data-act=edit]');
    check(`${tag}: picture decoded`, /Guest Net/.test(await page.locator('#sidebar').innerText()));
    await page.click('[data-act=edit]'); await page.waitForTimeout(400);
    check(`${tag}: decoded Wi-Fi opens as editable code`, (await Q(page, () => window.qrStudio.state.active.payloadType)) === 'wifi' && (await text(page)) === wifi);
  }

  // Batch ZIP
  if (theme === 'light') {
    await page.keyboard.press('Control+b'); await page.waitForSelector('.batch-dlg');
    await page.fill('.batch-dlg textarea', 'url,name\nhttps://a.example.com,Alpha\nexample.org/x,Beta\nhttps://c.example.com/ü?q=1,Gamma');
    await download(page, () => primary(page).click(), 'batch.zip');
    check('desktop: batch ZIP downloaded', fs.statSync(path.join(out, 'batch.zip')).size > 1000);
    expected['batch.zip'] = ['https://a.example.com', 'https://example.org/x', 'https://c.example.com/ü?q=1'];
  }

  // Payment, WhatsApp and label sheets
  if (theme === 'light') {
    const pay = await page.evaluate(async () => {
      const o = await import('./js/ops.js'), m = await import('./js/payment.js'), P = f => o.formatPayload('pay', { ...m.EMPTY, ...f });
      const epc = P({ name: 'Example GmbH', iban: 'de75 5121 0800 1245 1261 99', amount: '1.234,50 €', text: 'Rechnung 17' });
      const cz = P({ system: 'spayd', iban: '19-2000145399/0800', amount: '450', text: 'Faktura č. 5*', vs: '123' });
      const pl = P({ system: 'pl', iban: '61 1090 1014 0000 0712 1981 2874', name: 'Firma', amount: '100,5', text: 'FV 1' });
      return { epc, cz, pl, same: [epc, cz, pl].every(x => o.formatPayload('pay', o.parsePayload(x).fields) === x), bad: o.validate('pay', { ...m.EMPTY, name: 'A', iban: 'DE75512108001245126198' }).map(e => e.field).join(),
        amounts: ['1,234.50', '12,5', '1.000', '', 'abc'].map(m.toAmount).map(String).join(), wa: o.formatPayload('whatsapp', { phone: '0049 151 234567', message: 'Hi & ä' }), local: o.validate('whatsapp', { phone: '0151 234567' }).length };
    });
    check('payment: euro code', pay.epc === 'BCD\n002\n1\nSCT\n\nExample GmbH\nDE75512108001245126199\nEUR1234.50\n\n\nRechnung 17', JSON.stringify(pay.epc));
    check('payment: Czech code', pay.cz === 'SPD*1.0*ACC:CZ6508000000192000145399*AM:450.00*CC:CZK*MSG:Faktura %C4%8D. 5%2A*X-VS:123', pay.cz);
    check('payment: Polish code', pay.pl === '|PL|61109010140000071219812874|010050|Firma|FV 1|||', pay.pl);
    check('payment: scanned codes open unchanged, wrong IBAN is refused', pay.same && pay.bad === 'iban' && pay.amounts === '1234.5,12.5,1000,null,NaN', JSON.stringify(pay));
    check('WhatsApp link', pay.wa === 'https://wa.me/49151234567?text=Hi%20%26%20%C3%A4' && pay.local === 1, pay.wa);
    await Q(page, () => window.qrStudio.newCode('pay', { template: 'pay' })); await page.waitForTimeout(300);
    check('empty code shows a faint example', await page.locator('.qr-ghost svg').isVisible());
    await page.fill('[name=name]', 'Example GmbH'); await page.fill('[name=iban]', 'DE75512108001245126199'); await page.fill('[name=amount]', '25');
    check('payment form: verified scannable', (await waitVerified(page)) === 'ok');
    const paid = await text(page);
    await page.click('#toolbar [data-id="sheet"]'); await page.waitForSelector('.sheet-dlg');
    await page.selectOption('[name=labels]', 'L7163'); await page.locator('.sheet-dlg .check').first().click(); await page.fill('[name=caption]', 'Invoice 17'); await page.fill('[name=skip]', '2'); await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/sheet.png` });
    await download(page, () => primary(page).click(), 'labels.pdf');
    expected['labels.pdf'] = Array(12).fill(paid);
    await page.waitForTimeout(300); await page.click('#toolbar [data-id="sheet"]'); await page.waitForSelector('.sheet-dlg');
    await page.locator('.sheet-dlg input[value=list]').check(); await page.selectOption('[name=labels]', '2x3');
    await page.fill('.sheet-dlg textarea', Array.from({ length: 8 }, (_, i) => `example.com/${i + 1},Table ${i + 1}`).join('\n')); await page.waitForTimeout(300);
    check('label sheet: list over two pages', /8.*2/.test(await page.locator('.sheet-side p').innerText()));
    await download(page, () => primary(page).click(), 'labels-list.pdf');
    expected['labels-list.pdf'] = Array.from({ length: 8 }, (_, i) => `https://example.com/${i + 1}`);
    await page.waitForTimeout(200);
  }

  const missing = await Q(page, () => window.__missingStrings());
  check(`${tag}: no missing strings`, !missing.length, missing.join(' | '));
  check(`${tag}: no console errors`, !errors.length, errors.join(' | '));
  await ctx.close();
}

// ─── Pixel 7 ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { ctx, page, errors } = await session({ ...devices['Pixel 7'] }, theme);
  const tag = `mobile-${theme}`;
  await page.waitForTimeout(400);
  check(`${tag}: mobile layout`, await Q(page, () => document.body.classList.contains('mobile')));
  await page.screenshot({ path: `${out}/${tag}-start.png` });
  check(`${tag}: no horizontal overflow`, await Q(page, () => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.locator('[data-task="wifi"]').tap();
  await page.waitForTimeout(400);
  await Q(page, () => window.qrStudio.state.active.change('Edit content', x => { x.fields.ssid = 'Phone'; x.fields.password = 'abcdefgh'; }));
  check(`${tag}: Wi-Fi verified scannable`, (await waitVerified(page)) === 'ok');
  await page.screenshot({ path: `${out}/${tag}-code.png` });
  await page.locator('#toolbar .m-only[data-id="inspector"]').tap(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${tag}-inspector.png` });
  check(`${tag}: inspector opens`, await page.locator('#inspector').isVisible());
  check(`${tag}: no console errors`, !errors.length, errors.join(' | '));
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(expected, null, 1));
const failed = results.filter(r => !r[1]).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
