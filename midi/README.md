# MIDI Studio

Browser-only MIDI editor of the editor-free.com suite (route `/midi/`).
Everything runs on this computer: nothing is uploaded. No build step, plain ES modules.

## Start
Double-click `start.command` (macOS). It serves the suite folder (so `../shared/` resolves) and opens `/midi/`.
Or run `python3 -m http.server 8130` in the editor-free folder and open http://localhost:8130/midi/.

## What it does
- Open and save Standard MIDI Files type 0 and type 1 (.mid, .midi, .kar, RIFF RMID). Pure JS reader and
  writer: variable-length quantities, running status, tempo, time signature, track names, program and
  CC events. Type 0 files are split into one track per channel.
- Piano roll on one hi-DPI canvas: playable keys (General MIDI drum names on channel 10), bar/beat ruler with
  loop and tempo marks, select/draw/erase/hand tools, drag to move, right edge to resize, marquee,
  arrow-key nudging, velocity and controller lane (modulation, volume, pan, expression, sustain).
- Transport: play/pause (Space), stop, loop (L), metronome (K), tempo and time signature, record (R) from
  a Web MIDI keyboard or the computer keys (A W S E D… with Z/X for the octave).
- Sidebar: tracks (sound, channel, volume, pan, mute, solo), 14 starter templates, 12 drum patterns, chord and progression
  inserter, searchable event list. Properties: pitch, start in bar:beat:tick, length, velocity, channel,
  quantize, humanize, transpose, scale highlighting.
- Sound: Music Studio's calculated instruments and drum kits (`../music/samples/*.pack`), chosen by General MIDI
  program (`js/sounds.js`). They load when a song opens. Until then, offline without them, and for timpani and sound
  effects, the small synthesizer in `js/synth.js` plays; Play > Instruments switches to it for good. LEVEL in
  `sounds.js` is measured with the templates.
- Export: MIDI, MP3 and WAV with the same sounds as playback, each track as MIDI in a ZIP, and the shared Export
  button's Save as PDF / Print (piano-roll pages). MP3 uses Audio Studio's encoder.
- Unsaved songs are kept in the browser (`../shared/keep.js`) and offered again on the start screen.
- Six languages (en, de, fr, es, cs, pl), light and dark theme, phone layout under 760 px.

## Files
`js/ops.js` SMF codec, timing, quantize/humanize/transpose, WAV encoder · `js/doc.js` document model and
undo · `js/synth.js` simple synthesizer and mixer · `js/sounds.js` studio instruments · `js/player.js` scheduler and offline render · `js/viewer.js`
piano roll · `js/sidebar.js`, `js/inspector.js` panels · `js/tools.js` dialogs · `js/input.js` Web MIDI
and computer keyboard · `js/templates.js` starter songs · `js/app.js` shell. `ui.js`, `i18n.js` and
`recent.js` re-export the suite's `../shared/` modules; `css/midi.css` holds the piano-roll layout.

## Tests
```
python3 -m http.server 8130 &                  # in the editor-free folder
node midi/tests/run.mjs                         # SECTIONS=desktop,sounds,dark,phone,lang to run parts
```
Exported .mid files are checked independently by `tests/verify.py` (struct parser, plus mido when
installed); .wav files with Python's wave module.
