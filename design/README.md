# Design Studio

Free design maker at [editor-free.com/design/](https://editor-free.com/design/) for flyers, posters, social posts, business
cards, certificates, invitations, menus, vouchers, calendars and labels. Runs entirely in the browser: nothing is uploaded,
no account, no watermark, works offline (service worker `designstudio-v1`).

## Features
- 121 templates in 12 groups, in the language of the editor; over 100 original drawings and scenes, 37 shapes, 880 symbols.
- 40 self-hosted fonts and the user's own (TTF, OTF, WOFF; saved inside the `.design` file); curved text, outline, lists.
- Colour sets and font pairs for the whole design, QR codes, calendars, pictures in frames with cropping and effects.
- Copy a design into another size (flyer to post or story); several pages.
- Many from a list: `{{Name}}` in a text, a pasted table or CSV, one page per row; `{{Number}}` counts by itself.
- PNG, JPG, WebP, SVG and PDF; bleed, cutting marks, many cards on one sheet, front and back. Colours are RGB.

## Code
Plain ES modules, no build step. Units are 1/96 inch for print formats and pixels for screen formats.
- `js/doc.js`: pages with a flat list of objects (`grp` = group), snapshot undo (`doc.change(label, fn, { merge })`), resizing.
- `js/render.js`: turns an object into a small tree of paths and pictures. The canvas, the SVG and the PDF are made from the
  same tree, so they look the same. Text is always drawn as letter outlines (`js/text.js`, opentype.js).
- `js/export.js`: PNG, SVG, PDF and sheets. Gradients may have see-through colours (`#rrggbbaa`), a mask in the PDF.
- `js/art.js`, `js/draw.js`, `js/scenes.js`: the drawings, as code with exchangeable colours.
- `js/templates.js` builds the designs listed in `js/templates-print.js`, `-social.js` and `-cards.js`. Words shrink until
  they fit their box, so every language works with one layout.
- `js/files.js` (`.design`: a ZIP), `js/sanitize.js`: **every new field of an object must be added there**, or it is lost.
- `js/viewer.js`, `js/sidebar.js`, `js/inspector.js`, `js/pages.js`, `js/actions.js`, `js/tools.js` (dialogs), `js/app.js` (shell).

New template: one entry in a `templates-*.js` file, its words in `tests/words.tsv`, its name in `tests/strings.tsv`, then
`python3 design/tests/i18n_build.py`. Update the counts in `_src/content.py`, `_src/entries/` and both llms files.
A new script file must go into `CORE` in `sw.js`; a new font into `DESIGN_FONTS` in `shared/suite.js`.

All drawings were made for Design Studio and may be used freely, also commercially. Fonts: SIL Open Font License, see
`vendor/fonts/LICENSE.txt`. Symbols: Phosphor (MIT). `tests/get_fonts.py` fetched and reduced the fonts.

## Test
```
python3 -m http.server 8190              # at the repo root
node design/tests/run.mjs                # SECTIONS=start,edit,files,tools,phone  OUT=/tmp/design-tests
python3 design/tests/verify.py           # compares picture, SVG and PDF; checks sizes, bleed, QR code
node design/tests/i18n.mjs               # untranslated or cut-off texts in every language
```
`tests/templates.html?q=flyer&lang=de` shows many templates at once.
