# Hex Studio

A hex editor that runs entirely in the browser. Files are opened, edited and saved on your computer and are never uploaded. Part of the editor-free.com suite, served from `/hex/`.

## Start it

Browsers do not load the app's modules from a `file://` address, so it needs a small local web server.

- **Mac:** double-click `start.command` (the first time, right-click it and choose Open). It starts a server and opens http://localhost:8000.
- **Any system with Python 3:** in this folder run `python3 -m http.server 8000`, then open http://localhost:8000.

Chrome or Edge give the best experience. There, Ctrl/Cmd+S saves straight back to the file you opened, and the app can be installed as a desktop app from the address bar (it then opens binary, Intel HEX and S-Record files from the system). Firefox and Safari work too, but they save by downloading a copy.

To put it on a website, upload the whole folder to any static host as `/hex/`. No server code and no build step are needed.

## What it does

- **Any file size.** The document is a piece table over the original file: bytes are read in 64 KB pages only when they scroll into view, and edits are stored as small patches. A multi-gigabyte file opens instantly; saving streams the original slices and the patches into the new file.
- **Editing:** a virtualised grid with offset, hex and text columns. Type hex digits nibble by nibble or text in the text column, insert or overwrite mode (Ins), select with mouse, keyboard or touch, cut/copy/paste as raw bytes or as hex text, undo and redo for every change, bookmarks with colours, and Go to offset (Ctrl/Cmd+G) with hex, decimal and relative offsets.
- **View:** 8, 16, 24 or 32 bytes per row, byte grouping, hex or decimal offsets, text as ASCII, UTF-8, ISO-8859-1, UTF-16 LE or BE, zoom, dark mode, tabs for several files, and recent files with a small byte map.
- **Data inspector:** binary, Int8 to Int64 (signed and unsigned), Float32, Float64, UTF-8 and UTF-16 characters and Unix time at the cursor, in little or big endian. Every value can be edited and is written back into the file.
- **Structure:** recognises PNG, JPEG, GIF, BMP, ICO, PDF, ZIP, ELF, EXE (PE), WebAssembly, SQLite, fonts, MP4, MIDI, FLAC, WAV/AVI/WebP and Gzip, and shows their parts as a clickable tree.
- **Readable text:** lists ASCII, UTF-8 and UTF-16 text in the file; filter it, jump to it or save it.
- **Tools:**
  - Find and replace hex patterns with `??` wildcards, or text in any encoding; Replace all runs in a background worker and is one undo step.
  - Compare two files side by side with synchronised scrolling, jump between differences, and save a `cmp -l` style report.
  - CRC-32, MD5, SHA-1 and SHA-256 of the file or the selection, with a field to check a pasted checksum.
  - Export the selection as a C array, Python bytes, JavaScript Uint8Array, Base64 or hex dump.
  - Bitwise XOR, AND, OR, NOT, shifts, rotates, byte swaps, and fill or insert with a pattern, text or random bytes.
  - Import and export Intel HEX and Motorola S-Record, statistics with a byte histogram and an entropy chart, and new files from hex or Base64 text.
- **Phones and tablets:** below 760 px wide the menus move into a menu button, the sidebar becomes a drawer and the inspector a bottom sheet with a hex keypad. Pinch to zoom, long-press to select.
- **Languages:** English, German, French, Spanish, Czech and Polish, chosen from the browser language or in the menu under Edit → Language.
- **Unsaved work** comes back after a crash or a closed tab (`shared/drafts.js`).

## Folder layout

- `index.html`, `css/` and `js/` contain the app. `css/app.css` and `js/ui.js`, `store.js`, `i18n.js`, `icons.js`, `recent.js` come from PDF Studio's shell; `css/hex.css` adds the emerald accent and the hex grid.
- `js/doc.js` is the piece-table document, `js/viewer.js` the grid, `js/ops.js` the byte operations (hashes, records, snippets), `js/worker.js` the background search, hashing and comparison, `js/structure.js` the format parsers.
- There is no `vendor/` folder: Hex Studio uses only what browsers provide (DataView, BigInt, TextDecoder, Web Crypto, Workers).
