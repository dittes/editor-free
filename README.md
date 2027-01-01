# editor-free.com

Free editors that run entirely in the browser: PDF, Document, Photo, Drawing, Meme, Video, Screen Recorder, Animation, Resume, Invoice, Spreadsheet,
Chart, Presentation, Audio, MIDI, Logo, Color, Font, Website, Text, Hex, Diagram, QR, E-book and Archive Studio.
Files are opened, edited and saved on the user's device and are never uploaded.

- `/<app>/`: each editor is a self-contained static app (no build step).
- `_src/`: generator for the landing pages (6 languages), the SEO block in each app's `index.html`,
  sitemap, robots.txt, 404 page and Open Graph images. Edit `_src/content.py`, then run
  `python3 _src/build.py` (needs Pillow).
- `_src/entries/<language>.txt` and `_src/entry_pages.py`: the entry pages for common searches (`/merge-pdf/`,
  `/jpg/`, `/templates/` …), in 6 languages. A page hands the chosen file to an editor through
  `shared/entry.js` and opens it with `?task=…`. To add one, write its text in every language file and wire it up
  in `ENTRIES`; the build stops if a language or a task is missing.
  Test: `python3 _src/tests/make-fixtures.py /tmp/fx && node _src/tests/entries.mjs /tmp/fx [language]`.
- `.github/workflows/pages.yml`: deploys to GitHub Pages on every push to `main`
  (tests, launchers and `_src` are left out of the published site).
- `_src/cloudflare/`: the prepared move to Cloudflare, not switched on. Steps in its README.

Preview locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.
