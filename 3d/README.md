# 3D Studio

Free editor for 3D printing models at [editor-free.com/3d/](https://editor-free.com/3d/). Runs entirely in the browser:
nothing is uploaded, no account, works offline (service worker `3dstudio-v*`). It prepares models; slicing stays in the slicer.

## Features
- **106 ready-made models** (home, gifts, games, figures, vases, technical parts, printer tests) and 20 basic shapes, all built
  from settings such as size, text and font, with preview pictures in `templates/`.
- **Repair**: closes holes, turns faces round, removes useless and doubled faces. A damaged sample is included.
- **Change**: exact size, turn, mirror, lay on a side, best side down, cut in two with pegs, join, cut out, keep overlap,
  split, simplify, measure, align, arrange on the plate.
- **Print check**: closed surface, fits the printer (16 printers or own size), stands on the plate, overhangs, weight.
- **From a picture or drawing**: light picture (lithophane), relief, SVG with a thickness.
- Opens STL, 3MF (also with bodies in separate files), OBJ, PLY, GLB/glTF, SVG and pictures. Saves 3MF with the settings of
  the models inside; exports STL, 3MF, OBJ, PLY, GLB, PNG and a PDF sheet.

## Code
Plain ES modules, no build step. `js/mesh.js` (welding, checks, repair, measures; no DOM), `js/geo-worker.js` and `js/geo.js`
(the work in the background, solids through manifold), `js/kit.js` (building blocks for models), `js/models/` (the models; one
entry per model with its settings), `js/formats.js` (files), `js/doc.js` (project, undo), `js/viewer.js` (three.js),
`js/sidebar.js`, `js/inspector.js`, `js/actions.js`, `js/tools.js` (dialogs), `js/app.js` (shell, menus, shortcuts).
Shared shell modules come from `/shared/`.

**New model**: add it to a file in `js/models/`, draw its picture with `tests/thumbs.mjs`, add its texts to `tests/strings.tsv`,
and update the counts in `_src/content.py` and both `llms` files.

## Run and test
```
./start.command                              # or: python3 -m http.server 8765 in the repo root
node tests/run.mjs http://localhost:8765/3d/ /tmp/3d-out   # ONLY=desk,tools,files,phone,de … runs parts of it
python3 tests/verify.py /tmp/3d-out          # reads the exported files without the app (trimesh)
python3 tests/i18n_build.py                  # regenerates js/i18n-<lang>.js from tests/strings.tsv
```
Not tried yet: real Safari and Firefox, real slicers.
