# Screen Recorder

Records screen, camera and voice at [editor-free.com/screen-recorder/](https://editor-free.com/screen-recorder/).
Runs entirely in the browser: nothing is uploaded, no account, no watermark, works offline.

## Features
- Record a tab, a window or the whole screen, the camera and the microphone, together or on their own;
  computer sound (Chrome and Edge), pause, countdown, level meters, device choice.
- Floating controls with time, stop, pause and speaker notes (Document Picture-in-Picture, Chrome and Edge).
- Everything about the look is decided afterwards: camera in the corner, side by side, screen only or camera only;
  position, size, shape and mirroring; background, margin, round corners, shadow; 16:9, 9:16, 1:1, 4:5.
- Trim, cut out parts in the middle, cut out all pauses at once, separate volume for voice and computer sound, undo and redo.
- Zoom in on a part of the picture for a while, moving gently in and out.
- Subtitles written from the speech on the device, or typed; shown in the video and saved as SRT or WebVTT.
- Export MP4 (H.264/AAC), WebM (VP9/Opus), MP3, WAV, the original files, a PNG frame, a PDF storyboard.
- "Edit in Video Studio" opens the recording there as a project with one track per source, cut into its pieces,
  with the zooms (without the movement) and the subtitles.
- Recordings stay in the browser (IndexedDB); one that a closed tab interrupted is recovered at the next start.

## Code
Plain ES modules, no build step. Each source has its own MediaRecorder (`js/capture.js`), so recording goes on in a
background tab and nothing is composed until later. Camera and microphone share one file to stay in sync.
`js/compose.js` draws a frame and is used by the live preview, playback and every export.
Cuts, zooms and subtitles are stored in the time of the recording; `toOut` and `toSrc` in `js/doc.js` convert to and from
the time of the finished video. The speech recognition is Video Studio's, through `../shared/speech.js`; its model (92 MB) is
loaded on first use.
`js/library.js` stores recordings, and one chunk per second while recording. `js/media.js` makes the raw files seekable
(Mediabunny), `js/ops.js` exports and builds the Video Studio project, `js/player.js` plays, `js/floating.js` is the
small window. `../shared/handoff.js` passes files between editors through IndexedDB and is not tied to this app.
Mediabunny and the AAC/MP3 encoders are loaded from `../video/vendor/`.

Links: `#mode=both|screen|camera|voice` opens that kind of recording.

## Limits
Phones and tablets cannot record their screen from a web page. Firefox and Safari do not offer computer sound or the
floating window. If the entire screen is shared, the floating window is recorded too.

## Run and test
```
./start.command                          # or: python3 -m http.server 8765 in the repo root
node tests/run.mjs http://localhost:8765/screen-recorder/ /tmp/recorder-out   # needs ffmpeg and ffprobe
node tests/i18n.mjs http://localhost:8765/screen-recorder/ de,fr,es,cs,pl
python3 tests/i18n_src.py                # regenerates js/i18n-<lang>.js from the string table
```
The tests use Chromium's fake screen, camera and microphone.
