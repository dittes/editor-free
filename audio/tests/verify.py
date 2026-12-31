"""Independent checks of files exported by Audio Studio, with ffprobe and Python's wave/numpy.

Usage: python3 tests/verify.py CHECK FILE [ARGS…]   (prints JSON, exits 1 on failure)
"""
import json, subprocess, sys, wave
import numpy as np


def ffprobe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def read_wav(path):
    with wave.open(path, 'rb') as w:
        n, ch, sr, sw = w.getnframes(), w.getnchannels(), w.getframerate(), w.getsampwidth()
        raw = w.readframes(n)
    assert sw == 2, f'expected 16-bit, got {sw * 8}-bit'
    a = np.frombuffer(raw, '<i2').reshape(-1, ch).astype(np.float64) / 32768.0
    return a, sr


def db(x):
    return 20 * np.log10(max(x, 1e-12))


def tone_level(sig, sr, freq):
    """Amplitude of a sinusoid at freq (Hann-windowed FFT)."""
    w = np.hanning(len(sig))
    spec = np.abs(np.fft.rfft(sig * w)) / (np.sum(w) / 2)
    f = np.fft.rfftfreq(len(sig), 1 / sr)
    i = np.argmin(np.abs(f - freq))
    return spec[max(0, i - 3):i + 4].max()


def main():
    check, path, *args = sys.argv[1:]
    res = {'check': check, 'file': path}
    info = ffprobe(path)
    st = info['streams'][0]
    res['ffprobe'] = {'codec': st['codec_name'], 'sample_rate': int(st['sample_rate']), 'channels': st['channels'],
                      'duration': float(info['format']['duration']), 'bit_rate': int(info['format'].get('bit_rate', 0)),
                      'tags': info['format'].get('tags', {})}
    ok = True
    msgs = []

    def expect(cond, msg):
        nonlocal ok
        if not cond:
            ok = False
            msgs.append(msg)

    if check.startswith('wav'):
        a, sr = read_wav(path)
        res['frames'], res['sr'], res['channels'] = len(a), sr, a.shape[1]
        res['peak_db'] = [round(db(np.abs(a[:, c]).max()), 2) for c in range(a.shape[1])]
        expect(res['ffprobe']['codec'] == 'pcm_s16le', 'not 16-bit PCM')
    if check == 'wav-trim':
        # args: frames, sr, peak_db, src_offset_s
        frames, sr, peak, off = int(args[0]), int(args[1]), float(args[2]), float(args[3])
        expect(res['frames'] == frames, f'frames {res["frames"]} != {frames}')
        expect(res['sr'] == sr, f'rate {res["sr"]} != {sr}')
        expect(abs(max(res['peak_db']) - peak) < 0.05, f'peak {res["peak_db"]} != {peak}')
        # Sample accuracy: compare with the source file itself, best-fit gain, and make
        # sure a one-sample shift would be clearly worse (so the cut is on the exact sample)
        src, _ = read_wav(args[4])
        o = int(round(off * sr))
        def fit_err(shift):
            ref = src[o + shift:o + shift + frames, 0]
            k = float(np.dot(a[:, 0], ref) / np.dot(ref, ref))
            return np.abs(a[:, 0] - k * ref).max(), k
        err, k = fit_err(0)
        err_shift = min(fit_err(-1)[0], fit_err(1)[0])
        res['max_err_lsb'] = round(float(err) * 32768, 2)
        res['shifted_err_lsb'] = round(float(err_shift) * 32768, 1)
        res['gain'] = round(20 * np.log10(k), 3)
        expect(err < 2.5 / 32768, f'samples differ from the source by {err * 32768:.2f} LSB')
        expect(err_shift > 20 * err, 'not sample-aligned')
    if check == 'wav-fade':
        # args: fade_seconds — the first fade_seconds must ramp up from silence
        fs = float(args[0])
        a, sr = read_wav(path)
        first = np.abs(a[:int(0.01 * sr), 0]).max()
        mid = np.abs(a[int(fs / 2 * sr) - 200:int(fs / 2 * sr) + 200, 0]).max()
        full = np.abs(a[int((fs + 0.1) * sr):int((fs + 0.3) * sr), 0]).max()
        res['fade'] = {'first10ms': round(first, 4), 'middle': round(mid, 4), 'after': round(full, 4)}
        expect(first < 0.02 * full, 'does not start silent')
        expect(0.35 * full < mid < 0.65 * full, 'middle of a linear fade is not about half')
    if check == 'wav-voice':
        # args: rumble reduction in dB at least
        need = float(args[0])
        a, sr = read_wav(path)
        sig = a[:, 0]
        r30, r220 = tone_level(sig, sr, 30), tone_level(sig, sr, 220)
        res['ratio_30_to_220_db'] = round(db(r30) - db(r220), 1)
        expect(res['ratio_30_to_220_db'] < -need, f'30 Hz rumble not reduced enough ({res["ratio_30_to_220_db"]} dB)')
        expect(abs(max(res['peak_db']) + 1) < 0.1, f'not normalized to -1 dB ({res["peak_db"]})')
    if check == 'wav-freq':
        # args: expected frequency, duration, rate, channels
        freq, dur, sr, ch = float(args[0]), float(args[1]), int(args[2]), int(args[3])
        a, rate = read_wav(path)
        expect(rate == sr, f'rate {rate} != {sr}')
        expect(a.shape[1] == ch, f'channels {a.shape[1]} != {ch}')
        expect(abs(len(a) / rate - dur) < 0.03, f'duration {len(a) / rate:.3f} != {dur}')
        spec = np.abs(np.fft.rfft(a[:, 0] * np.hanning(len(a))))
        f = np.fft.rfftfreq(len(a), 1 / rate)[np.argmax(spec)]
        res['dominant_hz'] = round(float(f), 1)
        expect(abs(f - freq) < 5, f'dominant frequency {f:.1f} Hz != {freq}')
    if check == 'wav-merge':
        # args: duration, crossfade — 330 Hz first, 550 Hz last
        dur = float(args[0])
        a, sr = read_wav(path)
        res['duration'] = round(len(a) / sr, 4)
        expect(abs(len(a) / sr - dur) < 0.002, f'duration {len(a) / sr} != {dur}')
        head, tail = a[:sr // 2, 0], a[-sr // 2:, 0]
        expect(tone_level(head, sr, 330) > 5 * tone_level(head, sr, 550), 'first file is not first')
        expect(tone_level(tail, sr, 550) > 5 * tone_level(tail, sr, 330), 'second file is not last')
    if check == 'mp3':
        # args: kbps, duration, rate, channels, title
        kbps, dur, sr, ch = int(args[0]), float(args[1]), int(args[2]), int(args[3])
        p = res['ffprobe']
        expect(p['codec'] == 'mp3', f'codec {p["codec"]}')
        expect(p['sample_rate'] == sr, f'rate {p["sample_rate"]} != {sr}')
        expect(p['channels'] == ch, f'channels {p["channels"]} != {ch}')
        expect(abs(p['duration'] - dur) < 0.12, f'duration {p["duration"]} != {dur}')
        expect(abs(p['bit_rate'] / 1000 - kbps) < kbps * 0.06, f'bitrate {p["bit_rate"]} != {kbps}k')
        if len(args) > 4:
            expect(p['tags'].get('title') == args[4], f'title tag {p["tags"].get("title")!r} != {args[4]!r}')
        # Decode with ffmpeg and check the audio is really there
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-'], capture_output=True, check=True)
        pcm = np.frombuffer(r.stdout, '<i2') / 32768
        res['decoded_peak_db'] = round(db(np.abs(pcm).max()), 2)
        expect(res['decoded_peak_db'] > -20, 'decoded MP3 is (nearly) silent')
    if check == 'codec':
        # args: codec, rate, duration
        p = res['ffprobe']
        res['duration'] = p['duration']
        expect(p['codec'] == args[0], f'codec {p["codec"]} != {args[0]}')
        expect(p['sample_rate'] == int(args[1]), f'rate {p["sample_rate"]} != {args[1]}')
        expect(abs(p['duration'] - float(args[2])) < 0.06, f'duration {p["duration"]} != {args[2]}')
        r = subprocess.run(['ffmpeg', '-v', 'error', '-err_detect', 'crccheck+explode', '-i', path, '-f', 's16le', '-ac', '2', '-ar', '44100', '-'], capture_output=True, check=True)
        pcm = np.frombuffer(r.stdout, '<i2').reshape(-1, 2) / 32768
        res['decoded_peak_db'] = round(db(np.abs(pcm).max()), 2)
        expect(abs(res['decoded_peak_db'] + 6) < 0.6, f'peak {res["decoded_peak_db"]} dB')
    if check == 'same-pcm':
        # args: a second file with exactly the same samples
        one, two = (subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-f', 's16le', '-'], capture_output=True, check=True).stdout for f in (path, args[0]))
        expect(one == two, 'samples differ')
    res['ok'] = ok
    res['errors'] = msgs
    print(json.dumps(res))
    sys.exit(0 if ok else 1)


main()
