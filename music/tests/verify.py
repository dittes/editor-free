"""Checks the files that run.mjs exported, without using Music Studio's own code.
Usage: python3 verify.py <folder>   (needs ffmpeg, mido, numpy, pypdf)"""
import json, re, subprocess, sys, zipfile, io, wave
from pathlib import Path
import mido
import numpy as np
from pypdf import PdfReader

out = Path(sys.argv[1]); facts = json.loads((out / 'facts.json').read_text()); failed = 0

def check(name, ok, info=''):
    global failed
    failed += not ok
    print(('✓' if ok else '✗'), name, info)

def probe(f):
    r = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-show_format', '-show_streams', '-of', 'json', str(f)], capture_output=True, text=True, check=True).stdout)
    return r['streams'][0], r['format']

def level(f):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', str(f), '-af', 'ebur128=peak=true', '-f', 'null', '-'], capture_output=True, text=True, check=True).stderr
    r = r[r.rindex('Summary:'):]
    return float(re.search(r'I:\s+(-?[\d.]+)', r)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', r)[1])

for name, codec in (('mp3', 'mp3'), ('wav', 'pcm_s24le'), ('m4a', 'aac'), ('flac', 'flac')):
    f = out / f'song.{name}'; s, fmt = probe(f); want = facts[name]
    check(f'{name}: format', s['codec_name'] == codec and s['channels'] == 2 and s['sample_rate'] == '44100', s['codec_name'])
    d = float(fmt['duration']); check(f'{name}: length', want['seconds'] - .1 < d < want['seconds'] + 6, f"{d:.1f} s for {want['seconds']:.1f} s of music")
    check(f'{name}: title', {k.lower(): v for k, v in fmt.get('tags', {}).items()}.get('title') == want['title'], str(fmt.get('tags')))
    lufs, peak = level(f); check(f'{name}: loudness', -18 < lufs < -9 and peak <= 0, f'{lufs} LUFS, peak {peak} dBFS')

m = mido.MidiFile(out / 'song.mid'); want = facts['wav']
notes = sum(1 for t in m.tracks for e in t if e.type == 'note_on' and e.velocity)
tempo = next(e.tempo for t in m.tracks for e in t if e.type == 'set_tempo')
check('midi: notes', notes == want['notes'], f"{notes} of {want['notes']}")
check('midi: tempo', abs(mido.tempo2bpm(tempo) - want['bpm']) < .1, f'{mido.tempo2bpm(tempo):.1f} BPM')
check('midi: length', abs(m.length - want['seconds']) < 4, f'{m.length:.1f} s')

with zipfile.ZipFile(out / 'tracks.zip') as z:
    names = z.namelist(); check('zip: one file per track', len(names) == facts['zip']['tracks'] and z.testzip() is None, ', '.join(names))
    lengths, silent = set(), []
    for n in names:
        with wave.open(io.BytesIO(z.read(n))) as w:
            lengths.add(round(w.getnframes() / w.getframerate(), 1)); raw = np.frombuffer(w.readframes(w.getnframes()), np.uint8)
            if w.getsampwidth() == 3: raw = raw.reshape(-1, 3)[:, 1:].copy().view('<i2')
            if np.abs(raw.astype(np.int32)).max() < 100: silent.append(n)
    check('zip: all tracks start and end together', max(lengths) - min(lengths) < .15, str(lengths)); check('zip: no silent track', not silent, str(silent))

raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(out / 'a440.wav'), '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.float32)[8820:8820 + 65536]; spec = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 19)); f = np.fft.rfftfreq(1 << 19, 1 / 44100); band = (f > 380) & (f < 500); hz = f[band][spec[band].argmax()]
check('a single A sounds at 440 Hz', abs(1200 * np.log2(hz / 440)) < 8, f'{hz:.1f} Hz')

pdf = PdfReader(out / 'song.pdf'); box = pdf.pages[0].mediabox
check('pdf: landscape page', len(pdf.pages) >= 1 and box.width > box.height, f'{len(pdf.pages)} page(s), {box.width} x {box.height}')
print(f'\n{failed} failed' if failed else '\nAll passed'); sys.exit(bool(failed))
