# Website Studio

Browser-only website and HTML e-mail editor of the editor-free.com suite (route `/website/`).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS), or run `python3 -m http.server 8123` in this folder and open http://localhost:8123/.

## What it does
- Start from a template (SaaS product, portfolio, link-in-bio, coming soon, restaurant, event, craft business, club, wedding, blank) with your name,
  brand colour and heading font, or open any `.html` file or a website `.zip`.
- Visual editing on the real page: click selects, double-click edits text (bold, italic, link toolbar),
  drag the grip or use the arrows to reorder sections, Delete, Ctrl+D, copy/paste, undo/redo.
- Blocks panel (navbar, hero, features, pricing, testimonials, FAQ, call to action, footer, text,
  gallery, image and text, contact form, link list, sign-up) by click or drag; quick elements.
- Pages & tree panel (multi-page sites, links updated on rename), assets panel (images, favicon).
- Properties panel: content, layout/flex/grid, box model, size, typography, background and border.
  Styles go on the element or on a class rule; on tablet/phone preview class rules go into
  `@media (max-width: 900px / 600px)`. With nothing selected: site theme colours/fonts and page SEO.
- Visual, split and code views (HTML and CSS with highlighting, both stay in sync), desktop 1280,
  tablet 768 and phone 375 px frames, responsive preview of all three side by side.
- Tools: HTML e-mail templates with table layouts and a CSS inliner, Clean & format HTML
  (Word/Google Docs junk, beautify, minify with live sizes), SEO & meta tags with Google and
  social previews and checks, export as static ZIP (index.html, styles.css, assets/),
  one self-contained HTML file, or inlined e-mail HTML.
- Scripts and `on…` handlers of opened pages are paused in the editor (sandboxed preview without
  scripts) and restored unchanged on export. Images whose files are missing show a placeholder
  and keep their original address.
- Six languages (en, de, fr, es, cs, pl), light and dark theme, phone layout under 760 px, PWA.

## Files
`js/doc.js` site model and undo · `js/ops.js` pure HTML/CSS parsing, formatting, inlining, import and
export · `js/blocks.js` blocks and templates · `js/site-templates.js` the five complete sites (translated) · `js/site-art.js` their drawings · `js/viewer.js` preview, selection, text editing, code view ·
`js/code.js` code editor · `js/sidebar.js`, `js/inspector.js` panels · `js/tools.js` dialogs ·
`js/app.js` shell. Shared shell modules (`ui.js`, `store.js`, `i18n.js`, `icons.js`, `recent.js`,
`lib.js`, `css/app.css`) are copies from PDF Studio; `css/website.css` holds the orange theme and layout.
Vendored: fflate (MIT) for ZIP files.

## Tests
```
python3 tests/make-fixtures.py                 # HTML page and ZIP site fixtures
python3 -m http.server 8790 &
node tests/run.mjs http://localhost:8790/ /tmp/website-out   # SECTIONS=desktop,import,email,dark,phone
node tests/i18n.mjs http://localhost:8790/     # every menu and dialog in de, fr, es, cs, pl
python3 tests/verify.py /tmp/website-out       # html.parser + lxml + zipfile, independent of the app
```
Set `CHROME=/path/to/chrome` to use a specific browser.
