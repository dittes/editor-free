#!/usr/bin/env python3
"""Independent checks of MIDI Studio's exported files (no app code involved).

  python3 verify.py midi out.mid [expected.json]   -> JSON summary of the SMF (struct parsing; mido too if installed)
  python3 verify.py wav out.wav                    -> JSON summary of the WAV (Python wave module)
  python3 verify.py make-type0 path.mid            -> writes a small type 0 file with three channels (for the import test)

expected.json: {"format": 1, "ppq": 480, "bpm": 120, "notes": [[pitch, startTick, durationTick, velocity, channel], ...]}
The script exits with status 1 and prints the reason when the file does not match.
"""
import json, struct, sys, wave, array


def vlq(b, p):
    n = 0
    for _ in range(4):
        c = b[p]; p += 1
        n = (n << 7) | (c & 0x7F)
        if not c & 0x80:
            return n, p
    raise ValueError("bad VLQ")


def parse_midi(path):
    b = open(path, "rb").read()
    assert b[:4] == b"MThd", "no MThd header"
    hlen, fmt, ntrk, div = struct.unpack(">IHHH", b[4:14])
    assert hlen == 6, f"header length {hlen}"
    p = 8 + hlen
    tracks, tempos, sigs, names = [], [], [], []
    notes, programs, bends, pressure = [], [], [], []
    for ti in range(ntrk):
        assert b[p:p + 4] == b"MTrk", f"track {ti}: no MTrk chunk at {p}"
        ln = struct.unpack(">I", b[p + 4:p + 8])[0]
        q, end = p + 8, p + 8 + ln
        assert end <= len(b), f"track {ti} runs past the end of the file"
        tick, status, ended = 0, 0, False
        on = {}
        count = 0
        while q < end:
            d, q = vlq(b, q)
            tick += d
            s = b[q]
            if s & 0x80:
                q += 1
                if s < 0xF0:
                    status = s
            else:
                assert status, "running status without status"
                s = status
            if s == 0xFF:
                typ = b[q]; q += 1
                l, q = vlq(b, q)
                data = b[q:q + l]; q += l
                if typ == 0x51:
                    tempos.append((tick, round(60e6 / int.from_bytes(data, "big"), 3)))
                elif typ == 0x58:
                    sigs.append((tick, data[0], 2 ** data[1]))
                elif typ == 0x03:
                    names.append(data.decode("utf-8", "replace"))
                elif typ == 0x2F:
                    ended = True
                    break
                continue
            if s in (0xF0, 0xF7):
                l, q = vlq(b, q); q += l
                continue
            kind, ch = s & 0xF0, s & 0x0F
            if kind in (0xC0, 0xD0):
                (programs if kind == 0xC0 else pressure).append([tick, ch, b[q]])
                q += 1
                continue
            d1, d2 = b[q], b[q + 1]; q += 2
            count += 1
            if kind == 0xE0:
                bends.append([tick, ch, ((d2 << 7) | d1) - 8192])
            if kind == 0x90 and d2 > 0:
                on.setdefault((ch, d1), []).append((tick, d2))
            elif kind == 0x80 or (kind == 0x90 and d2 == 0):
                st = on.get((ch, d1))
                assert st, f"note-off without note-on: ch{ch} pitch {d1} at {tick}"
                t0, v = st.pop(0)
                notes.append([d1, t0, tick - t0, v, ch])
        assert ended, f"track {ti} has no end-of-track event"
        assert not any(on.values()), f"track {ti} has notes without note-off"
        tracks.append({"events": count})
        p = end
    assert p == len(b), f"{len(b) - p} trailing bytes"
    notes.sort()
    return {"format": fmt, "ntrk": ntrk, "ppq": div, "tempos": tempos, "sigs": sigs, "names": names, "notes": notes, "tracks": tracks,
            "programs": sorted(programs), "bends": sorted(bends), "pressure": sorted(pressure)}


def check_mido(path, info):
    try:
        import mido
    except ImportError:
        return "not installed"
    m = mido.MidiFile(path)
    assert m.type == info["format"] and m.ticks_per_beat == info["ppq"], "mido disagrees on type/ppq"
    n = sum(1 for tr in m.tracks for msg in tr if msg.type == "note_on" and msg.velocity > 0)
    assert n == len(info["notes"]), f"mido counts {n} notes, struct {len(info['notes'])}"
    return "ok"


def make_type0(path):
    """Type 0, ppq 96, 100 BPM, piano on ch1, bass on ch2, drums on ch10, running status."""
    ev = bytearray()
    def v(n):
        out = [n & 0x7F]
        n >>= 7
        while n:
            out.insert(0, (n & 0x7F) | 0x80); n >>= 7
        return bytes(out)
    ev += v(0) + b"\xff\x03\x04Demo"
    ev += v(0) + b"\xff\x51\x03" + (600000).to_bytes(3, "big")
    ev += v(0) + b"\xff\x58\x04\x03\x02\x18\x08"
    ev += v(0) + b"\xc0\x00" + v(0) + b"\xc1\x21"
    ev += v(0) + b"\x90\x3c\x64" + v(0) + b"\x40\x50"            # running status: second note on ch1
    ev += v(0) + b"\x91\x24\x70" + v(0) + b"\x99\x24\x7f"
    ev += v(96) + b"\x80\x3c\x40" + v(0) + b"\x90\x40\x00"        # note-on velocity 0 = note-off
    ev += v(0) + b"\x81\x24\x40" + v(0) + b"\x89\x24\x40"
    ev += v(0) + b"\x90\x43\x5a" + v(48) + b"\x80\x43\x40"
    ev += v(0) + b"\xff\x2f\x00"
    data = b"MThd" + struct.pack(">IHHH", 6, 0, 1, 96) + b"MTrk" + struct.pack(">I", len(ev)) + bytes(ev)
    open(path, "wb").write(data)


def parse_wav(path):
    with wave.open(path, "rb") as w:
        ch, sw, rate, n = w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()
        frames = w.readframes(n)
    assert sw == 2, f"sample width {sw}"
    a = array.array("h", frames)
    peak = max((abs(x) for x in a), default=0)
    rms = (sum(x * x for x in a[::7]) / max(1, len(a[::7]))) ** 0.5
    return {"channels": ch, "rate": rate, "frames": n, "seconds": round(n / rate, 3), "peak": peak, "rms": round(rms, 1)}


def make_events(path):
    """Type 1, ppq 480: first tempo event (60 BPM) only at tick 960; piano switches to
    program 40 at tick 960, a pitch bend of +1000 at tick 1000 and channel pressure 50."""
    def v(n):
        out = [n & 0x7F]
        n >>= 7
        while n:
            out.insert(0, (n & 0x7F) | 0x80); n >>= 7
        return bytes(out)
    def trk(ev):
        ev += v(0) + b"\xff\x2f\x00"
        return b"MTrk" + struct.pack(">I", len(ev)) + bytes(ev)
    t0 = v(960) + b"\xff\x51\x03" + (1000000).to_bytes(3, "big")
    bend = 1000 + 8192
    t1 = (v(0) + b"\xc0\x00" + v(0) + b"\x90\x3c\x64" + v(480) + b"\x80\x3c\x40"
          + v(480) + b"\xc0\x28" + v(0) + b"\x90\x3e\x64"
          + v(40) + bytes([0xE0, bend & 0x7F, bend >> 7]) + v(0) + b"\xd0\x32"
          + v(440) + b"\x80\x3e\x40")
    data = b"MThd" + struct.pack(">IHHH", 6, 1, 2, 480) + trk(bytearray(t0)) + trk(bytearray(t1))
    open(path, "wb").write(data)


def main():
    mode, path = sys.argv[1], sys.argv[2]
    try:
        if mode == "midi":
            info = parse_midi(path)
            info["mido"] = check_mido(path, info)
            if len(sys.argv) > 3:
                exp = json.load(open(sys.argv[3]))
                assert info["format"] == exp["format"], f"format {info['format']} != {exp['format']}"
                assert info["ppq"] == exp["ppq"], f"ppq {info['ppq']} != {exp['ppq']}"
                assert info["tempos"] and abs(info["tempos"][0][1] - exp["bpm"]) < 0.01, f"tempo {info['tempos']} != {exp['bpm']}"
                got = sorted(map(list, info["notes"]))
                want = sorted(map(list, exp["notes"]))
                assert got == want, f"notes differ: got {got[:6]}… ({len(got)}), want {want[:6]}… ({len(want)})"
            out = {k: info[k] for k in ("format", "ntrk", "ppq", "tempos", "sigs", "names", "mido", "programs", "bends", "pressure")}
            out["noteCount"] = len(info["notes"])
            out["firstNotes"] = info["notes"][:4]
            print(json.dumps(out))
        elif mode == "wav":
            print(json.dumps(parse_wav(path)))
        elif mode == "make-events":
            make_events(path)
            print(json.dumps({"ok": True}))
        elif mode == "make-type0":
            make_type0(path)
            print(json.dumps({"ok": True}))
    except AssertionError as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
