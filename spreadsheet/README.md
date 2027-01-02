# Spreadsheet Studio

A spreadsheet editor that runs entirely in the browser. Workbooks are opened, calculated and saved on your computer and are never uploaded. Part of the editor-free.com suite, served from `/spreadsheet/`.

## Start it

Browsers do not load the app's modules from a `file://` address, so it needs a small local web server. The app uses the suite's shared files in `../shared/`, so serve the whole `editor-free` folder.

- **Mac:** double-click `start.command` (the first time, right-click it and choose Open). It starts a server and opens http://localhost:8000/spreadsheet/.
- **Any system with Python 3:** in the `editor-free` folder run `python3 -m http.server 8000`, then open http://localhost:8000/spreadsheet/.

Chrome or Edge give the best experience. There, Ctrl/Cmd+S saves straight back to the file you opened, and the app can be installed as a desktop app from the address bar (it then opens .xlsx, .xls, .ods, .csv and .tsv files from the system). Firefox and Safari work too, but they save by downloading a copy.

## What it does

- **Files:** opens and saves Excel (.xlsx, .xlsm, .xls), OpenDocument (.ods), CSV, TSV and JSON, with formulas, number formats, fonts, fills, borders, merged cells, column widths, frozen panes, data validation and conditional formatting where the format allows. Exports print-ready PDF (orientation, paper size, fit to page, gridlines, headings, charts).
- **Formulas:** a dependency-graph engine that recalculates only what changed, with 200 functions (maths, statistics, text, dates, logic, lookups such as VLOOKUP, XLOOKUP and INDEX/MATCH, financial functions such as PMT and NPV), ranges, absolute references, cross-sheet references, named ranges, and the errors #DIV/0!, #REF!, #NAME?, #VALUE!, #N/A, #NUM! and #CYCLE!.
- **Numbers and functions as people write them:** in German, French, Spanish, Czech and Polish `1,5` is a number and `=SUMME(A1;B1)` a formula; English formulas are understood too, and View > English formulas and numbers switches back. The workbook itself always holds the English form (js/locale.js translates what is typed and shown, js/function-names.js has the names Excel uses).
- **Results that fill several cells:** FILTER, SORT, UNIQUE, SEQUENCE and any formula on whole ranges write into the cells below and beside them, or show #SPILL! when something is in the way. Files store them as Excel's dynamic arrays.
- **Notes and links** on cells (Shift+F2, Mod+K), kept in .xlsx and .ods. Cut cells take the references that point at them along.
- **What comes in goes out again:** colour rules of Excel files are read and written, a function this app doesn't know keeps its text and last result, and a CSV file is saved with the separators it came with.
- **Files from Excel stay whole:** charts the app can't draw the same way, pictures, text boxes, sparklines, icon sets, tables, page setup, input rules, filters, outline groups, names, themes and macros (.xlsm) are kept and written back. `js/keep.js` holds them while the file is open and moves their references along, `js/keep-xlsx.js` reads and writes them; an original goes back unchanged as long as its object wasn't edited here. What can't be kept (slicers, form controls, data connections …) is named when the file opens. Table formulas such as `=SUM(Costs[X])` are calculated.
- **Grid:** a virtualised canvas grid that stays smooth with large sheets: formula bar with function suggestions and signatures, sheet tabs (rename, colour, drag to reorder), Excel keyboard navigation, point-and-click references while typing a formula, F4 to toggle `$`, copy and paste as TSV/HTML with other spreadsheet apps, paste special, fill handle with series detection, resizable and auto-fit rows and columns, hide/unhide, frozen panes, sort (multi-level) and filter by value or condition, find and replace, undo and redo for every change.
- **Formatting:** number formats (currency, percent, dates, custom codes), fonts, colours, alignment, wrap, indent, merge, borders, conditional formatting (comparisons, text, top/bottom, averages, duplicates, colour scales, data bars, custom formulas) and dropdown lists or checkboxes.
- **Pivot tables:** the dialog finds the table around the cursor and suggests layouts with small previews. The field panel takes ticks or drag and drop into rows, columns, values and filters; values can be summarised in several ways and shown as a share of the total, row or column; dates group by year, quarter and month. Pivots update when their source changes, their cells cannot be overwritten by accident, a double-click on a value lists its source rows, and charts can follow a pivot. They are saved as real pivot tables in .xlsx and opened from it again. What Excel cannot hold (such as grouped dates with empty cells) is kept in a part of the file only this app reads; Excel pivots that use unsupported options open as plain values with a note. ODS and CSV keep the values only.
- **Charts:** live SVG bar, column, line, area, pie, donut and scatter charts that sit on the sheet and update as you type; move and resize them, export as SVG or PNG.
- **Templates:** monthly budget, invoice, project tracker, business P&L, expense log, inventory manager, sales pipeline, grade & habit tracker, timesheet, loan calculator, shift plan and year calendar, all with working formulas.
- **Tools:** convert between formats in bulk, clean and deduplicate CSV files (trim, empty rows, duplicates by chosen columns, split a column), merge workbooks and CSVs into sheets or one stacked table, create a chart from a selection, export a print-ready PDF.
- **Languages:** English, German, French, Spanish, Czech and Polish.
- **Phones and tablets:** below 760 px wide the menus move into a menu button, the sidebar becomes a drawer and the format panel a bottom sheet. Tap to select, tap again or use the formula bar to edit, long-press to select a range, pinch to zoom.

## Tests

`tests/run.mjs` drives the app with Playwright on desktop and a Pixel 7, in light and dark mode and in all six languages (`SECTIONS=local` covers the points above, `SECTIONS=kept` opens and saves `tests/kept.xlsm`, which `tests/make-kept.py` makes, `SECTIONS=pivot` runs only the pivot tables, whose totals `verify.py` adds up again from the source rows). Every exported file is checked independently with Python (`tests/verify.py`: openpyxl for .xlsx formulas, values, sheets and styles, the csv module, json, zipfile for .ods, pypdf for PDF).

```
python3 -m http.server 8130 &          # in the editor-free folder
node tests/run.mjs http://localhost:8130/spreadsheet/
```

Libraries (in `vendor/`, loaded only when needed): SheetJS Community Edition (Apache 2.0), pdf-lib with fontkit (MIT), fflate (MIT), and the Inter font (SIL OFL).
