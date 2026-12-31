# Color Studio

Free color palette generator at [editor-free.com/color/](https://editor-free.com/color/). Runs entirely in the
browser: nothing is uploaded, no account, works offline (service worker `colorstudio-v*`).

## Features
- **Wheel**: complementary, analogous, triadic, split complementary, tetradic, square and monochromatic harmonies on a
  screen (RGB) or paint (RYB) wheel; drag the handles or use the sliders.
- **From one colour**: 14 palettes from any hex, rgb, hsl, hsv, oklch, lab, cmyk or CSS colour name.
- **Picture**: main colours in six moods, movable rings with a loupe, eyedropper where the browser has one, 4 example pictures.
- **Shades** 50 to 950, **Contrast** (WCAG 2, suggested fix, all combinations, colour vision), **Gradient**, **Preview**.
- 48 sample palettes, all CSS colour names, own collection, mixing with locked colours (Space).
- Opens .palette (own format, JSON), .ase, .aco, Procreate .swatches, .gpl, CSS, SVG and text. Exports CSS, SCSS, Tailwind CSS, JSON, design
  tokens, text, .gpl, .ase, .aco, .swatches, PNG, SVG and PDF. Links such as `#c=9ae92b-2b9ae9` carry a palette.
- Start with a task: `?task=wheel|one|image|samples|shades|contrast|gradient|preview`.

## Code
Plain ES modules, no build step. `js/color.js` (conversions, harmonies, scales, contrast; no DOM), `js/doc.js`
(PaletteDoc, snapshot undo), `js/extract.js` (colours of a picture), `js/formats.js` (file formats, swatch sheet),
`js/samples.js`, `js/viewer.js` (the six views), `js/sidebar.js`, `js/inspector.js`, `js/tools.js` (dialogs),
`js/app.js` (shell, menus, shortcuts). Shared shell modules and pdf-lib come from `/shared/`.

## Run and test
```
./start.command                              # or: python3 -m http.server 8765 in the repo root
node tests/run.mjs http://localhost:8765/color/ /tmp/color-out   # about 25 s, all languages; PLAYWRIGHT=<path> if needed
python3 tests/verify.py /tmp/color-out       # reads the exported files without the app
python3 tests/i18n_src.py                    # regenerates js/i18n-<lang>.js from the string table
```
