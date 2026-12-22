# editor-free.com

Free editors that run entirely in the browser: PDF, Document, Photo, Drawing, Video, Screen Recorder, Resume, Spreadsheet,
Presentation, Audio, MIDI, Logo, Font, Website, Text, Hex, Diagram, QR and E-book Studio.
Files are opened, edited and saved on the user's device and are never uploaded.

- `/<app>/`: each editor is a self-contained static app (no build step).
- `_src/`: generator for the landing pages (6 languages), the SEO block in each app's `index.html`,
  sitemap, robots.txt, 404 page and Open Graph images. Edit `_src/content.py`, then run
  `python3 _src/build.py` (needs Pillow).
- `.github/workflows/pages.yml`: deploys to GitHub Pages on every push to `main`
  (tests, launchers and `_src` are left out of the published site).

Preview locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.
