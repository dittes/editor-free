# Testing the editors

`run.mjs` runs an editor's tests: it starts a server, opens the app in Chromium, and checks the exported files with other programs.

    npm i -g playwright@1.63.0 && playwright install chromium
    pip install -r shared/tests/requirements.txt
    node shared/tests/run.mjs hex text            # or: all, or --changed main

Some checks also need ffmpeg, poppler-utils, exiftool, libzbar0 and LibreOffice.

On every pull request `.github/workflows/tests.yml` does the same for the editors the branch changes, and for all of them when something in `shared/` changed. The check called "All tests" sums them up. If one fails, its log, exports and screenshots are at the bottom of the run's page. To test everything at any time, choose Actions → Tests → Run workflow.

- `site.mjs` always runs. It needs no browser: scripts parse, offline file lists and imports point to real files, and the generated pages match `_src`.
- `open-in.mjs` makes something in every editor and sends it through "Open in…" to every editor listed there (`ROUTES` in `shared/open-in.js`). A new editor needs a starting file in its `START`. One editor only: `node shared/tests/open-in.mjs <address> chart`.
- `phone.mjs` edits on a small screen in Invoice, Resume, Document and PDF Studio (`shared/phone.js`): the form or the flowing text, the page on request, and one field of the page above the keyboard.
- `names.mjs` clicks through every editor and fails for a button, field or menu entry that a screen reader can't name, or whose name is not translated. An icon button is named after its tooltip (`data-tip`) by `shared/names.js`, so it needs nothing more; anything else needs an `aria-label` or a visible caption. `PHONE=1` checks the phone layout, `NAMES_LANG=fr` another language.
- `toolbar.mjs` opens every editor in German and fails when a toolbar doesn't fit at 1440 or 1280 pixels. `fitToolbar` in `shared/ui.js` hides button words from right to left when there is no room; give a button the class `keep-words` if its words must stay.
- `unsaved.mjs` lets every editor crash with unsaved work, also right after restoring and with a text box still open, and checks that the work comes back, that throwing it away asks first and that full storage is reported. Audio and Music Studio also crash in the middle of a recording. A new editor needs a line in its `APPS`. How to keep work: `shared/unsaved.js` (one block of data per document) or `shared/keep.js` (large files that never change), and `shared/takes.js` for recordings.
- A new editor gets one line in `SUITES` in `run.mjs`. `site.mjs` fails until it is there.
- The log ends with the browser's last messages when a command fails. If the browser itself closed there: Playwright's pages are private windows, and in those Chromium 153 crashes when a page reads a file handle of the private file system back from IndexedDB. `archive/tests/run.mjs` uses a normal profile for that.
- Add `page.on('filechooser', () => {})` right after opening a page. With only `waitForEvent('filechooser')`, Playwright starts to catch file dialogs at the key press, and about 1 in 200 is missed.
- Tests that only measure time or depend on fonts of one computer are not stable there; give waits a condition instead of a fixed time.

# Testing in Firefox and in Safari's engine

`engine.mjs` runs any app's `tests/run.mjs` in Firefox or WebKit without changing the test:

    python3 -m http.server 8140 &                      (in the repository root)
    BROWSER=webkit SECTIONS=edit node --import ./shared/tests/engine.mjs \
      drawing/tests/run.mjs http://localhost:8140/drawing/ /tmp/out

`BROWSER` is `webkit` or `firefox`. `PLAYWRIGHT` is the path to Playwright's `index.mjs` if it is not the default one, `MAC=1` makes the page believe it runs on a Mac (⌘ instead of Ctrl).

- Run one section per process in Firefox. With several windows in one browser, its mouse and keyboard events get mixed up.
- Firefox needs a sound output for the playback tests of Audio and MIDI Studio, a silent PulseAudio null sink is enough. The first start of the sound device can take two seconds.
- Photo and Resume Studio have Python tests: change `p.chromium` to `p.webkit` or `p.firefox` in a copy.
- Presentation Studio's tests load files from their own folder, so serve the copy they run in.

## What this does not cover

WebKit is the engine inside Safari, not Safari itself. These still need a real Mac or iPhone:

- Recording from the microphone and Drawing Studio's time-lapse (this WebKit build has no `MediaRecorder`).
- Apple's own video and sound encoders, which Video Studio uses in Safari.
- Printing, the on-screen keyboard, Apple Pencil and pressure.
- Files on iCloud, installing to the Dock or the Home Screen.

## Differences found so far

| Where | What happens | What the apps do |
| --- | --- | --- |
| WebKit | `execCommand` sends `beforeinput` itself | E-book Studio ignores events from its own commands |
| WebKit | Event listeners from outside stay silent in a sandboxed frame without `allow-scripts` | Website Studio allows scripts there only in WebKit and blocks them with a content security policy |
| WebKit | A tap on plain text in a frame sends no `click` | Website Studio also accepts the tap itself |
| Safari | Canvas can't write WebP and returns PNG | `canWebp()` in `shared/ui.js` hides the option |
| WebKit | Sound packets of one batch all carry the same time | Video Studio counts them |
| Firefox | H.264 frames arrive out of order, and the header has doubled bytes | Video Studio uses the Baseline profile and repairs the header |
| Firefox | `OfflineAudioContext` has no `suspend` | MIDI Studio schedules the whole song at once |
| Both | Canvas rounds the colours of half-transparent pixels | Drawing Studio writes its own PNG (`drawing/js/png.js`) |
| WebKit | Unloading a video that is still opening freezes the page, and muting it during a seek stops the seek | Video Studio waits with the first and mutes only while playing |
| WebKit | Its own MP3 encoder loses the last 0.2 seconds | Video Studio always uses the encoder in `vendor/` |
| Firefox | Exported video is converted by BT.601 but labelled BT.709, so colours shift slightly | Nothing yet, Video Studio's test takes it into account |
