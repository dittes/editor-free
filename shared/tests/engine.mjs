// Runs any app's browser tests in Firefox or WebKit, without changing the test files:
//   BROWSER=webkit SECTIONS=edit node --import ./shared/tests/engine.mjs drawing/tests/run.mjs http://localhost:8140/drawing/ /tmp/out
// Every chromium.launch() starts BROWSER instead. What only Chromium's test tools can do is filled in below.
// Run one section at a time in Firefox: with several windows in one browser its mouse events get mixed up.
// WebKit is the engine inside Safari, not Safari itself. shared/tests/README.md lists what that leaves out.
const { default: pw } = await import(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs');
const name = process.env.BROWSER || 'chromium';

/** Pen and finger input through pointer events, for tests that talk to Chromium's debugging protocol. */
function inputSession(page) {
  const touches = new Map(), send = list => page.evaluate(list => {
    const held = window.__heldPointers ||= new Map();
    for (const { type, id, x, y, ...o } of list) {
      const target = window.__captured?.get(id) || held.get(id) || document.elementFromPoint(x, y) || document.body;
      if (type === 'pointerdown') held.set(id, target);
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: id, clientX: x, clientY: y, isPrimary: true, ...o }));
      if (type === 'pointerup' || type === 'pointercancel') { held.delete(id); window.__captured?.delete(id); }
    }
  }, list);
  return {
    async send(method, p) {
      if (method === 'Input.dispatchMouseEvent') {
        const type = { mousePressed: 'pointerdown', mouseMoved: 'pointermove', mouseReleased: 'pointerup' }[p.type];
        return send([{ type, id: 90, x: p.x, y: p.y, pointerType: p.pointerType || 'mouse', pressure: p.force || 0, tiltX: p.tiltX || 0, tiltY: p.tiltY || 0, button: type === 'pointermove' ? -1 : 0, buttons: p.buttons || 0 }]);
      }
      if (method === 'Input.dispatchTouchEvent') {
        const now = new Map(p.touchPoints.map(t => [100 + (t.id || 0), t])), list = [], o = { pointerType: 'touch', width: 20, height: 20 };
        for (const [id, t] of now) list.push({ type: touches.has(id) ? 'pointermove' : 'pointerdown', id, x: t.x, y: t.y, buttons: 1, pressure: 0.5, button: touches.has(id) ? -1 : 0, ...o });
        for (const [id, t] of touches) if (!now.has(id)) list.push({ type: 'pointerup', id, x: t.x, y: t.y, buttons: 0, button: 0, ...o });
        touches.clear(); for (const [id, t] of now) touches.set(id, t);
        return send(list);
      }
      throw new Error(`${method} is only available in Chromium`);
    },
  };
}

if (name !== 'chromium') {
  pw.chromium.launch = async ({ headless } = {}) => {
    const browser = await pw[name].launch({ headless, firefoxUserPrefs: name === 'firefox' ? { 'media.autoplay.default': 0, 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } : undefined });
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options = {}) => {
      const o = { ...options };
      delete o.permissions;                       // only Chromium knows the clipboard permissions
      if (name === 'firefox') delete o.isMobile;
      if (/Android/.test(o.userAgent)) o.userAgent = name === 'webkit' ? pw.devices['iPhone 15'].userAgent : undefined;
      const ctx = await newContext(o), newPage = ctx.newPage.bind(ctx);
      if (process.env.MAC) await ctx.addInitScript(() => Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }));   // ⌘ instead of Ctrl
      if (name === 'firefox') await ctx.addInitScript(() => {      // Firefox ignores clipboardData in made-up clipboard events
        const Real = window.ClipboardEvent;
        window.ClipboardEvent = function (type, init = {}) { const e = new Real(type, init); if (init.clipboardData) Object.defineProperty(e, 'clipboardData', { value: init.clipboardData }); return e; };
        window.ClipboardEvent.prototype = Real.prototype;
      });
      await ctx.addInitScript(() => {                              // browsers refuse to capture a made-up pointer
        const captured = window.__captured = new Map(), P = Element.prototype, { setPointerCapture: set, releasePointerCapture: release, hasPointerCapture: has } = P;
        P.setPointerCapture = function (id) { if (id >= 90) captured.set(id, this); else set.call(this, id); };
        P.releasePointerCapture = function (id) { if (id >= 90) captured.delete(id); else release.call(this, id); };
        P.hasPointerCapture = function (id) { return id >= 90 ? captured.get(id) === this : has.call(this, id); };
      });
      ctx.grantPermissions = async () => {};
      ctx.newCDPSession = async page => inputSession(page);
      ctx.newPage = async () => {
        const page = await newPage(), on = page.on.bind(page);
        page.pdf = async () => { console.log(`  (no PDF printing from tests in ${name})`); };
        // Firefox comments on harmless oddities inside font files, on slow page loads and on XML it fetched itself
        page.on = (event, fn) => on(event, event === 'console' ? m => { if (!/downloadable font: (glyf|OS\/2|hdmx|VDMX|kern|name)|Layout was forced before|XML Parsing Error|scroll-linked positioning effect/.test(m.text())) fn(m); } : fn);
        return page;
      };
      return ctx;
    };
    return browser;
  };
}
