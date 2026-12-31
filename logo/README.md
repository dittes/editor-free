# Logo Studio

editor-free.com/logo — a logo editor that runs entirely in the browser. Nothing is uploaded; it works offline once loaded.
Built on the shared editor-free blueprint (same shell as PDF Studio), accent Rose `#e11d48`, storage prefix `logostudio.`, service-worker cache `logostudio-v1`.

## Run

Double-click `start.command` (macOS) or run `python3 -m http.server 8000` in this folder and open http://localhost:8000/.
No build step: plain ES modules.

## What it does

- **Artboard editor (WYSIWYG)**: select, hand, text, curved text, rectangle, ellipse, polygon, star, line, pen. Resize/rotate handles, Shift for proportions and 15° angles, Alt for copy/centre, smart snapping guides, grid and safe zone, double-click to edit text in place. Text is drawn as real font outlines (opentype.js), so the screen matches every export.
- **Sidebar**: Layers (drag to reorder or into groups, lock, hide, rename), 850+ icons with search (37 geometric shapes + Phosphor), 16 templates (wordmark, monogram, emblem, stacked, horizontal).
- **Inspector**: fill none/solid/linear/radial, stroke colour/width/line ends/dashes, corner radius, opacity, align & distribute, typography (20 OFL fonts, weight, letter spacing, line height, curve radius and side).
- **Start screen tasks**: New from template, Edit existing SVG, Monogram Maker, Curved Text Emblem, Picture to shapes, Favicon & app icon pack, Brand colour variants, Mockups.
- **Shapes**: combine (unite, subtract, intersect, exclude), split, turn strokes into shapes, edit points, trace a picture into coloured shapes, change a colour everywhere or apply one of 12 palettes.
- **Exports**: clean SVG (text outlined by default), PNG/JPG/WebP at any size with padding and transparency, multi-size `favicon.ico` + PNG icons + manifest + HTML snippet, colour/black/white variants, a full brand-kit ZIP (fflate).
- **Mockups**: the logo on 8 product scenes (business cards, T-shirt, shop sign, office wall, mug, tote bag, shipping box, notebook) with changeable product colours, size, position (drag) and one-colour versions chosen automatically; JPG/PNG at 2000 × 1500 px or all as ZIP.
- **Native format**: a normal SVG that also carries the editable document in `<metadata>`, so it opens anywhere and reopens fully editable here.
- Six languages (EN, DE, FR, ES, CS, PL), light/dark theme, mobile layout under 760 px (hamburger menu, drawer, bottom sheet, 18 px touch handles, pinch zoom).

## Files

`js/doc.js` document model (all geometry in 0–1 fractions of the artboard, every edit via `doc.change(label, fn)`), `render.js` the single SVG renderer, `viewer.js` artboard and tools, `sidebar.js`, `inspector.js`, `tools.js` dialogs, `ops.js` import/export, `mockup.js` mockup scenes (light × product colour, computed per pixel), `text.js` font layout, `templates.js`, `symbols.js`, `shapes.js` boolean operations and path points (Paper.js), `nodes.js` point editing on the artboard, `vectorize.js` picture to shapes (tracing in `/shared/trace.js`), `recolor.js` palettes. Shared shell: `ui.js`, `store.js`, `i18n.js`, `icons.js`, `recent.js`, `css/app.css`. Vendored: opentype.js 1.3.4, fflate, Phosphor Icons (MIT), fonts under the SIL OFL.

## Mockup scenes

The files in `mockups/` are our own 3D renders, made with Blender by the scripts in `/_src/mockups/` (`pip install bpy numpy scipy matplotlib opencv-python-headless OpenEXR`):

```
python _src/mockups/scenes.py shirt /tmp/renders 2000 64          # light, gloss, mask and print position of one scene
python _src/mockups/pack.py /tmp/renders logo/mockups shirt       # writes logo/mockups/shirt/ and grids.json
```
A new scene also needs an entry in `SCENES` in `js/mockup.js`. Raise the cache number in `sw.js` when a scene changes.

## Tests

```
python3 -m http.server 8765 &
node tests/run.mjs http://localhost:8765/ /tmp/logo-out   # desktop + mobile, light + dark, drawing, undo/redo, import, all exports
node tests/i18n.mjs                                         # every menu, dialog and panel in DE/FR/ES/CS/PL: no missing strings
python3 tests/verify.py /tmp/logo-out                       # independent check of SVG (lxml), PNG alpha / ICO (Pillow), ZIPs (zipfile)
```
Tests need Playwright (Chromium); verify.py needs lxml and Pillow.
