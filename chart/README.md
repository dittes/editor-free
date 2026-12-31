# Chart Studio

Free chart maker at [editor-free.com/chart/](https://editor-free.com/chart/). Drop in a table and pick from finished
charts of your own data. Runs entirely in the browser: nothing is uploaded, no account, works offline (service worker
`chartstudio-v*`).

## Features
- **Reads** XLSX, XLS, XLSB, ODS, CSV, TSV, JSON, a pasted table or typed numbers. Finds separator, encoding, decimal comma, day/month
  order, title rows and total rows by itself; takes currency and percent formats from Excel.
- **Recognises** dates, categories, amounts, shares, start and end, flows, countries, regions and cities (in six languages).
- **Suggests** finished charts, best first, each with a one-sentence reason.
- **26 kinds**: columns, columns with lines (second axis), radar, bars, stacked and 100 %, line, area, slope, pie, donut, treemap, scatter, bubble, heatmap,
  histogram, box plot, calendar, waterfall, funnel, Sankey, Gantt, region map, city map.
- **Maps**: world, Europe, DE, AT, CH, FR, ES, IT, CZ, PL, US, and about 2,000 cities.
- **Editor**: titles on the chart, a target line, colours by clicking a mark, 8 looks, a table that can be corrected, 14 examples.
- **Exports** SVG, PNG, WebP, PDF (real text, embedded font), an interactive web page in one file, CSV. Own file: `.chart` (JSON).
- Start with a task: `?task=open|paste|new|map|cities|gantt|sankey|waterfall|treemap|heatmap|box|scatter|funnel|calendar|line`.

## Code
Plain ES modules, no build step. The first group has no DOM and can run in Node:
- `js/data.js` (text to table, column types and roles), `js/geo.js` (places, projections), `js/suggest.js` (scores and
  reasons), `js/frame.js` (grouping, number and date formats), `js/charts.js` (all kinds, draws into a `Scene`),
  `js/scene.js` (shapes to SVG or canvas), `js/theme.js` (palettes and looks), `js/samples.js`.
- `js/doc.js` (`ChartDoc`: table, chart description, undo), `js/readfile.js`, `js/export.js`, `js/live.js` (hints and
  highlight, also inside the exported web page).
- `js/app.js` (shell, menus, shortcuts), `js/viewer.js`, `js/table.js`, `js/sidebar.js`, `js/inspector.js`, `js/tools.js`.

Every export goes through the same scene, so SVG, PNG and PDF always match what is on the screen.

Maps and cities: [Natural Earth](https://www.naturalearthdata.com/) (public domain), made with `tests/make_maps.py`;
`tests/city_names.py` adds Czech and local names and larger towns. Excel files: SheetJS in `vendor/xlsx`.

## Run and test
```
./start.command                                 # or: python3 -m http.server 8765 in the repo root
python3 tests/make_fixtures.py /tmp/chart-fx    # tables to open; LibreOffice adds .ods and .xls
node tests/run.mjs http://localhost:8765/chart/ /tmp/chart-out /tmp/chart-fx   # about 75 s; ONLY=0,1 runs parts, PLAYWRIGHT=<path> if needed
python3 tests/verify.py /tmp/chart-out          # reads the exported files without the app
python3 tests/i18n_src.py                       # regenerates js/i18n-<lang>.js from the string table
```
Firefox and WebKit: see `../shared/tests/README.md`, one part per run (`ONLY=0`, `ONLY=1`, …).
