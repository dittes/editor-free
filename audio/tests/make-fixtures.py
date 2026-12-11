"""Generate the test inputs: sine-wave WAVs and a short MP4 with an audio track.

Usage: python3 tests/make-fixtures.py OUT_DIR
"""
import subprocess, sys, wave
from pathlib import Path
import numpy as np

out = Path(sys.argv[1] if len(sys.argv) > 1 else 'tests/out')
out.mkdir(parents=True, exist_ok=True)


def write_wav(path, chans, sr):
    data = np.clip(np.stack(chans, 1), -1, 1)
    pcm = np.where(data < 0, np.round(data * 32768), np.round(data * 32767)).astype('<i2')
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(len(chans)); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())


sr = 44100
t = np.arange(sr * 6) / sr
# 6 s stereo: 440 Hz at -6 dBFS left, 660 Hz at -12 dBFS right
write_wav(out / 'sine.wav', [0.5 * np.sin(2 * np.pi * 440 * t), 0.25 * np.sin(2 * np.pi * 660 * t)], sr)

# 4 s mono speech-like signal: 220 Hz with a syllable envelope, a 30 Hz rumble and pauses
t4 = np.arange(sr * 4) / sr
env = (np.sin(2 * np.pi * 2.2 * t4) > -0.2).astype(float) * (0.6 + 0.4 * np.sin(2 * np.pi * 5 * t4))
env[int(1.5 * sr):int(2.5 * sr)] = 0  # one long pause
voice = 0.3 * env * np.sin(2 * np.pi * 220 * t4) + 0.15 * np.sin(2 * np.pi * 30 * t4) * (env > 0)
write_wav(out / 'voice.wav', [voice], sr)

# 2 s and 3 s files for merging
t2 = np.arange(sr * 2) / sr
write_wav(out / 'a.wav', [0.4 * np.sin(2 * np.pi * 330 * t2)] * 2, sr)
t3 = np.arange(sr * 3) / sr
write_wav(out / 'b.wav', [0.4 * np.sin(2 * np.pi * 550 * t3)] * 2, sr)

# 3 s video with a 1 kHz tone (48 kHz AAC)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=160x120:d=3',
                '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=3',
                '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', str(out / 'clip.mp4')], check=True)
print('fixtures ok')
