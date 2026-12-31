# Diagram Studio

Flowcharts, mind maps and org charts, entirely in the browser: https://editor-free.com/diagram/

No build step. Serve the repository root (`python3 -m http.server 8765`) and open `/diagram/`.

## How it is built

- **Data** (`js/doc.js`): `{ theme, nodes, edges }`. Every edit goes through `doc.change(label, fn)`; undo keeps snapshots. Pictures are in `doc.assets`, outside the snapshots.
- **Trees** (`js/tree.js`): a root node has `tree: { layout, look, line, gap, hang }`, topics have `parent`. `normalize()` measures the text and lays trees out after every change, so positions of topics are never edited by hand.
- **Connectors** (`js/route.js`): `{ a: { id, p } | { x, y }, b, route, pts? }`. Right-angled ones are routed around shapes with A*; `pts` holds bends set by hand.
- **Drawing** (`js/scene.js`): `buildScene()` turns the data into a flat list of primitives. The canvas, SVG, PNG and PDF all draw that same list.
- **Shapes** (`js/shapes.js`): each shape draws itself for any width and height. The floor plan shapes can be turned by quarters (`turn` 0 to 3); `pen()` writes their paths turned.
- **Templates** (`js/templates.js`): 17 starter diagrams; their texts go through `t()`.
- **Formats** (`js/formats.js`): the native file is the exported SVG with the data in `<metadata id="diagramstudio">`. Also draw.io, Mermaid, CSV and outlines. `js/mermaid-more.js` reads sequence, class, state and entity relationship diagrams and writes sequence diagrams.
- **Lifelines**: a shape with `life: true`. A connector end on it has `at`, the height in px from the top of the lifeline, instead of a side; the message can be dragged up and down. `sanitize()` is the gate for everything that comes from a file: add new fields there.
- **Editor**: `viewer.js` (canvas and pointer), `sidebar.js`, `inspector.js`, `tools.js` (dialogs, export), `app.js` (menus, actions, keyboard, files).

`vendor/symbols/phosphor.js` holds 338 Phosphor icons (fill weight, MIT), `vendor/fonts` the Inter font (OFL).

## Tests

```
node tests/run.mjs http://localhost:8765/diagram/ /tmp/diagram-out   # SECTIONS=desktop,more,dark,phone
python3 tests/verify.py /tmp/diagram-out                             # exported files, needs poppler-utils and Pillow
node tests/i18n.mjs http://localhost:8765/diagram/                   # no missing strings in de, fr, es, cs, pl
```

New interface strings go into `tests/i18n_src.py`; run it to regenerate the tables in `js/`.
