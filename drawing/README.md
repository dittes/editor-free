# Drawing Studio

Browser-only sketching and painting app of the editor-free.com suite (route `/drawing/`).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS). It serves the suite folder (so `../shared/` resolves) and opens `/drawing/`.
Or run `python3 -m http.server 8140` in the editor-free folder and open http://localhost:8140/drawing/.

## How it works
- A drawing (`js/doc.js`) is a stack of layers, each one a canvas, plus an optional paper colour. Every edit goes
  through `doc.change()` (structure) or `doc.pixels()` (paint), which stores only the changed rectangle for undo.
- `js/engine.js` turns pointer samples into strokes. Four engines: `ink` (vector outline), `stamp` (brush tips),
  `pixel` (hard pixels) and `mix` (wet paint and smudging). A stroke collects in a scratch canvas first, so its
  opacity does not build up on itself. `js/brushes.js` holds the presets and the user's own brushes.
- `js/viewer.js` shows the drawing (zoom, turn, mirror) and handles pen, mouse and touch: pressure, tilt, coalesced
  events, pinch, two-finger undo, palm rejection, selections, transform, guides and symmetry.
- `js/formats.js`: OpenRaster (native format), PSD (ag-psd), PNG/JPEG/WebP with dpi, layer ZIP.
  Guides and the time-lapse are stored in the .ora as extra files that other apps ignore.
  `js/png.js` writes and reads the layers without the rounding that Firefox and Safari add to half-transparent pixels.
- `js/autosave.js` keeps unsaved drawings in IndexedDB and offers them again on the start screen.
- `js/timelapse.js` keeps a small picture after each change and records them with MediaRecorder.
- `js/pixels.js` flood fill, colour adjustments, levels and curves, sharpen, line-art clean-up, changing selections · `js/shapes.js` shape recognition ·
  `js/sidebar.js`, `js/inspector.js`, `js/optbar.js` panels · `js/tools.js` dialogs · `js/app.js` shell.
  `ui.js`, `i18n.js` and `recent.js` re-export the suite's `../shared/` modules.

## Translations
`tests/strings.tsv` is the source (English is the key). Run `python3 tests/i18n_build.py` after a change.

## Tests
```
python3 -m http.server 8140 &          # in the editor-free folder
node drawing/tests/run.mjs             # SECTIONS=paint,edit,files,phone,lang to run parts
python3 drawing/tests/verify.py        # checks the exports with Pillow, psd-tools, pypdfium2 and ffprobe
```
