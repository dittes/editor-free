# Text Studio

Browser-only text and code editor of the editor-free.com suite (route `/text/`).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS), or run `python3 -m http.server 8130` in this folder and open http://localhost:8130/.

## What it does
- Line-numbered editor with highlighting for 28 languages (Markdown, JSON, HTML, CSS, JS/TS, Python,
  SQL, XML, YAML, CSV with rainbow columns, Shell, C/C++/C#, Java, Go, Rust, PHP, …), active line,
  bracket matching, word wrap, auto-indent, comment toggle, move/duplicate lines, multi-tab.
- Find & replace bar (Ctrl/⌘+F, Ctrl/⌘+H) with regex, case and whole-word toggles and $1 groups;
  find across all open tabs; Go to line (Ctrl/⌘+G); outline of headings, keys and symbols.
- Compare two texts: side by side or inline, down to the character, ignore whitespace, hide
  unchanged lines, F7 navigation, export a unified `.diff` that `git apply` / `patch` accept.
- Markdown editor with live split preview (sandboxed, scroll-synced), export as a styled HTML page.
- JSON / XML / YAML / CSS formatter with exact line and column of errors, pretty-print, minify,
  JSON ↔ YAML, sort keys; big numbers and key order are kept exactly.
- Sort and deduplicate lines (A–Z, numeric, natural, by length, shuffle), case changes, trim,
  prefix/suffix, join, number lines.
- Encodings: UTF-8, UTF-8 with BOM, UTF-16 LE, Western (ISO-8859-1/Windows-1252); LF/CRLF; mixed
  line endings detected; re-read a file in another encoding. Saving writes the exact bytes.
- Encode/decode: Base64 (URL-safe), URL, HTML entities, JWT decode, MD5/SHA-1/SHA-256/SHA-512.
- Six languages (en, de, fr, es, cs, pl), light and dark theme, phone layout under 760 px, offline PWA.

## Files
`js/doc.js` document model and snapshot undo · `js/ops.js` tokenizer, Myers diff, encodings, formatters,
regex, sort, hashes (pure functions) · `js/viewer.js` editor, find bar, Markdown preview, diff view ·
`js/sidebar.js`, `js/inspector.js` panels · `js/tools.js` dialogs and export · `js/app.js` shell.
Shared shell modules (`ui.js`, `store.js`, `i18n.js`, `icons.js`, `recent.js`, `css/app.css`) are
copies from PDF Studio; `css/text.css` holds the sky theme and editor layout.
Vendored: `vendor/marked` (Markdown, MIT) and `vendor/js-yaml` (YAML, MIT), loaded on first use.

Large files (over 4,000 lines without word wrap): browsers lay out a whole text field again for each key, so the field
holds only the lines around the visible ones (`win` in `js/viewer.js`) and the real selection is kept in `vsel`.
`change(…, { splice })` patches the cached lines instead of building them again.

## Tests
```
python3 -m http.server 8130 &
CHROME=/path/to/chrome node tests/run.mjs     # SECTIONS=desktop,large,dark,phone,lang to run parts
```
`tests/run.mjs` (Playwright: desktop + Pixel 7, light + dark, all six languages, zero console errors,
no missing translations) writes exports to `tests/out/`; `tests/verify.py` checks them independently
(raw bytes for BOM/UTF-16/CRLF/LF, `json.loads`, applying the patch, HTML structure).
