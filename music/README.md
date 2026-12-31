# Music Studio

Whole songs in the browser: generate, arrange, record and mix (route `/music/` of the editor-free.com suite).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS), or run `python3 -m http.server 8130` in the editor-free folder and open
http://localhost:8130/music/. `?new=make`, `?new=beat`, `?new=blank` or `?new=<template id>` start right away.

## How it works
- A song has tracks (`drums`, `inst`, `audio`), clips on them, sections, a key and a chord per bar. Times are in
  quarter notes. Every edit goes through `song.change(label, fn)`, which also records the undo step.
- Loops are recipes, not recordings: `loopNotes()` turns one into notes for the song's key and chords, so all loops
  fit together and follow a chord change. A clip keeps its recipe (`lib`) until its notes are edited.
- The generator (`generator.js`) composes with rules and a random seed: form, chords, grooves, bass, melody. The same
  settings and seed give the same song. There is no AI model.
- All instruments and drums are calculated in advance by `_src/sounds/` (instruments in `notes.py`, kits in `drums.py`):
  physical and synthetic models that share one room, so that they sound like one set. Nothing is recorded or taken from
  a collection; keep it that way. `python3 _src/sounds/build.py [name …]` writes one `samples/*.pack` each, fetched when
  a song first needs it (`samples.js`; raise `VERSION` there when packs change). Reverbs are calculated in the browser
  (`effects.js`). Simpler sounds (`instruments.js`, `kits.js`) stand in when a pack cannot be loaded. Playback and export
  use the same graph (`engine.js`), so an export sounds like the song.
- `automix.js` renders every track, measures its loudness (LUFS) and sets the faders by musical role. `LEVEL` and
  `REC_LEVEL` in `instruments.js` and `KIT_LEVEL`, `PAD_LEVEL` and `REC_KIT_LEVEL` in `engine.js` are measured, so instruments are equally loud at the same fader:
  measure again after changing a sound.
- Stretching, pitch shift and pitch correction run in a worker (`process.js`, `dsp-worker.js`).
- `noise.js` cleans a recording with `../shared/denoise.js`; the result is a new source, so undo works. M4A and FLAC files
  come from `../audio/js/ops.js`.
- Projects (`.musicproj`) are ZIP files with `song.json` and the recordings. Unsaved songs are kept in IndexedDB.

## Files
`doc.js` song and undo · `theory.js` keys and chords · `loops.js`, `compose.js`, `generator.js` music ·
`instruments.js`, `samples.js`, `kits.js`, `dsp.js`, `effects.js`, `engine.js`, `automix.js` sound · `recorder.js`, `noise.js`,
`record-worklet.js` recording · `project.js`, `files.js`, `smf.js` formats · `timeline.js`, `noteedit.js`, `dock.js`,
`sidebar.js`, `inspector.js`, `dialogs.js`, `sheet.js` interface · `app.js` shell and actions. `ui.js`, `i18n.js` and
`recent.js` re-export `../shared/`.

## Tests
`node shared/tests/run.mjs music` from the editor-free folder. Exported files are checked by `tests/verify.py`
with ffmpeg and mido. Not tested automatically: real microphones and MIDI keyboards, Safari and Firefox.
