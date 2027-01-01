// Toolbars: in every editor and with long German words, every toolbar button must be inside a laptop window
// (1440 and 1280 pixels wide). Narrower windows may scroll, but then the edge has to fade as a hint.
// Usage: node shared/tests/toolbar.mjs [baseUrl] [editor,editor…]
import { createRequire } from 'node:module';
import { GLOBAL, starter } from './start.mjs';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const base = (process.argv[2] || 'http://localhost:8765').replace(/\/+$/, '');
const browser = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const { context, start } = await starter(browser, base, 'de');
const queue = process.argv[3] ? process.argv[3].split(',') : Object.keys(GLOBAL), total = queue.length, bad = [];

async function check(app) {
  const ctx = await context({ viewport: { width: 1440, height: 800 } });
  try {
    const page = await start(ctx, app);
    for (const width of [1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const bar = document.querySelector('#toolbar');
        return bar && { over: bar.scrollWidth - bar.clientWidth, hint: bar.matches('.more-left, .more-right'), unnamed: [...bar.querySelectorAll('.no-words')].filter(b => !b.getAttribute('aria-label') && !b.title).length };
      });
      if (!r) break;
      if (r.over > 2 && width >= 1280) bad.push(`${app}: ${r.over} pixels too long at ${width}`);
      if (r.over > 2 && !r.hint) bad.push(`${app}: nothing shows that the toolbar goes on at ${width}`);
      if (r.unnamed) bad.push(`${app}: ${r.unnamed} buttons without a name at ${width}`);
    }
  } catch (err) { bad.push(`${app}: ${err.message.split('\n')[0]}`); }
  await ctx.close();
}
await Promise.all([1, 2, 3].map(async () => { while (queue.length) await check(queue.shift()); }));
await browser.close();
console.log(bad.length ? bad.map(b => `✗ ${b}`).join('\n') : `✓ the toolbars of ${total} editors fit`);
process.exit(bad.length ? 1 : 0);
