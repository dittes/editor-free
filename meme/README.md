# Meme Studio

Free meme generator at [editor-free.com/meme/](https://editor-free.com/meme/). Runs entirely in the browser: nothing is
uploaded, no account, no watermark, works offline (service worker `memestudio-v1`).

## Features
- Start from a picture, an animated GIF/WebP/APNG, a part of a video (up to 15 s), one of 29 original drawings or a blank format.
- Captions typed on the picture or in the panel; they shrink to fit their box. Ten styles, eight self-hosted fonts.
- 50 stickers, emoji, own pictures, pen, pixelate/blur/bar censoring; panels (1 to 9 pictures), caption bars, shapes.
- Effects (deep fried and others) and movement (shake, slow zoom, bounce) that turns a still picture into a GIF.
- Many memes from a list as a ZIP; own templates in the browser; unsaved memes come back after a crash.
- Copy to the clipboard, share sheet, PNG, JPG, WebP, GIF, animated PNG, animated WebP (not in Safari), PDF.
- Native file `.meme`: a ZIP with `meme.json` and the original pictures in `pictures/`.

## Code
Plain ES modules, no build step. A meme is 1000 units wide whatever its size in pixels.
- `js/doc.js`: model and snapshot undo (`doc.change(label, fn, { merge })`); `js/media.js`: pictures, animations, videos.
- `js/render.js`: caption layout, drawing, effects, timing; `js/files.js`: `.meme`, still and moving export.
- `js/art.js`: all drawings and stickers as SVG code; `js/templates.js`: captions and formats for them.
- `js/viewer.js` (canvas, handles, typing on the picture), `js/sidebar.js`, `js/inspector.js`, `js/tools.js` (dialogs),
  `js/library.js` (own templates, unsaved copies in IndexedDB), `js/app.js` (shell).
- Animation codecs come from `/shared/anim/`, which Animation Studio uses too; the window parts from `/shared/`.

Every drawing was made for Meme Studio. Don't add well-known meme photos: their rights belong to others.
Fonts: Anton, Inter, Bangers, Comic Neue, Press Start 2P, Libre Caslon Text (OFL), Permanent Marker, Special Elite
(Apache 2.0); licences in `vendor/fonts/`. `tests/extend_fonts.py` builds the Central European
letters that Comic Neue and Permanent Marker lack.

## Test
```
python3 -m http.server 8171              # at the repo root
node meme/tests/run.mjs                  # SECTIONS=start,edit,media,files,phone  OUT=/tmp/meme-tests
python3 meme/tests/verify.py             # checks the exported files with Pillow
node meme/tests/i18n.mjs                 # untranslated or cut-off texts in every language
python3 meme/tests/i18n_build.py         # js/i18n-<lang>.js from tests/strings.tsv
```
