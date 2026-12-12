#!/usr/bin/env python3
"""Independent checks of files exported by Text Studio (no app code involved).

  verify.py same  <a> <b>                       byte-identical files
  verify.py bytes <file> <encoding> <eol> <text> exact encoding, BOM and line endings
  verify.py json  <file> key=value ...          json.loads + values (big ints exact)
  verify.py patch <diff> <left> <right>         unified diff applies left -> right
  verify.py html  <file> <text> ...             well-formed standalone HTML with the texts

Prints a JSON summary; exits with 1 and a message on failure.
"""
import json, re, sys, difflib
from html.parser import HTMLParser


def fail(msg):
    print(json.dumps({"ok": False, "error": msg}))
    sys.exit(1)


def read(p):
    with open(p, "rb") as f:
        return f.read()


def cmd_same(a, b):
    x, y = read(a), read(b)
    if x != y:
        fail(f"files differ: {len(x)} vs {len(y)} bytes; first difference at {next((i for i in range(min(len(x), len(y))) if x[i] != y[i]), min(len(x), len(y)))}")
    return {"bytes": len(x)}


BOMS = {"utf-8": b"", "utf-8-bom": b"\xef\xbb\xbf", "utf-16le": b"\xff\xfe", "iso-8859-1": b""}
CODECS = {"utf-8": "utf-8", "utf-8-bom": "utf-8", "utf-16le": "utf-16-le", "iso-8859-1": "cp1252"}


def cmd_bytes(path, enc, eol, text):
    raw = read(path)
    bom = BOMS[enc]
    if bom and not raw.startswith(bom):
        fail(f"missing BOM {bom!r}: starts with {raw[:4]!r}")
    if enc == "utf-8" and raw.startswith(b"\xef\xbb\xbf"):
        fail("unexpected UTF-8 BOM")
    body = raw[len(bom):]
    s = body.decode(CODECS[enc])  # strict: raises on invalid bytes
    crlf = s.count("\r\n")
    lone_lf = s.count("\n") - crlf
    lone_cr = s.count("\r") - crlf
    if eol == "crlf" and (lone_lf or lone_cr or not crlf):
        fail(f"expected only CRLF: crlf={crlf} lf={lone_lf} cr={lone_cr}")
    if eol == "lf" and (crlf or lone_cr or not lone_lf):
        fail(f"expected only LF: crlf={crlf} lf={lone_lf} cr={lone_cr}")
    if text not in s:
        fail(f"text {text!r} not found in {s[:80]!r}")
    if enc == "utf-16le" and len(body) % 2:
        fail("odd number of UTF-16 bytes")
    return {"bytes": len(raw), "bom": bom.hex(), "crlf": crlf, "lf": lone_lf}


def cmd_json(path, *pairs):
    raw = read(path)
    data = json.loads(raw.decode("utf-8"))
    for p in pairs:
        k, v = p.split("=", 1)
        got = data.get(k)
        if str(got) != v:
            fail(f"{k}: expected {v}, got {got!r}")
    return {"keys": list(data.keys()), "bytes": len(raw)}


def apply_unified(src_lines, patch):
    """Minimal unified-diff applier, strict about context lines."""
    out, i = [], 0
    lines = patch.split("\n")
    k = 0
    while k < len(lines) and not lines[k].startswith("@@"):
        k += 1
    if k >= len(lines):
        fail("no hunks in patch")
    while k < len(lines):
        m = re.match(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", lines[k])
        if not m:
            if lines[k] == "":
                k += 1
                continue
            fail(f"bad hunk header: {lines[k]!r}")
        start = int(m.group(1)) - (0 if m.group(2) == "0" else 1)
        out.extend(src_lines[i:start])
        i = start
        k += 1
        last_target = None
        while k < len(lines) and not lines[k].startswith("@@"):
            ln = lines[k]
            if ln.startswith("\\"):
                # "\ No newline at end of file" refers to the previous line
                if last_target == "src":
                    pass
                elif last_target == "out" and out:
                    out[-1] = out[-1].rstrip("\n")
                k += 1
                continue
            if ln == "" and k == len(lines) - 1:
                break
            tag, body = ln[:1], ln[1:]
            if tag == " ":
                if src_lines[i].rstrip("\n") != body:
                    fail(f"context mismatch at source line {i + 1}: {src_lines[i]!r} vs {body!r}")
                out.append(src_lines[i]); i += 1; last_target = "out"
            elif tag == "-":
                if src_lines[i].rstrip("\n") != body:
                    fail(f"removal mismatch at source line {i + 1}: {src_lines[i]!r} vs {body!r}")
                i += 1; last_target = "src"
            elif tag == "+":
                out.append(body + "\n"); last_target = "out"
            else:
                fail(f"bad patch line: {ln!r}")
            k += 1
    out.extend(src_lines[i:])
    return "".join(out)


def cmd_patch(diff, left, right):
    patch = read(diff).decode("utf-8")
    a = read(left).decode("utf-8")
    b = read(right).decode("utf-8")
    if not patch.startswith("--- ") or "\n+++ " not in patch:
        fail("patch has no --- / +++ header")
    result = apply_unified(a.splitlines(keepends=True), patch)
    if result != b:
        fail(f"applying the patch gives {result!r}, expected {b!r}")
    # Same change count as Python's own difflib
    ours = sum(1 for l in patch.split("\n") if l and l[0] in "+-" and not l.startswith(("+++", "---")))
    ref = sum(1 for l in difflib.unified_diff(a.splitlines(), b.splitlines(), lineterm="") if l and l[0] in "+-" and not l.startswith(("+++", "---")))
    if ours != ref:
        fail(f"{ours} changed lines in patch, difflib finds {ref}")
    return {"changed_lines": ours, "bytes": len(patch)}


class Checker(HTMLParser):
    VOID = {"meta", "link", "br", "hr", "img", "input", "source", "col", "area", "base", "wbr"}

    def __init__(self):
        super().__init__()
        self.stack, self.text, self.tags, self.scripts = [], [], set(), 0

    def handle_starttag(self, tag, attrs):
        self.tags.add(tag)
        if tag == "script":
            self.scripts += 1
        if tag not in self.VOID:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in self.VOID:
            return
        if tag in self.stack:
            while self.stack and self.stack.pop() != tag:
                pass

    def handle_data(self, d):
        self.text.append(d)


def cmd_html(path, *texts):
    s = read(path).decode("utf-8")
    if not s.lstrip().lower().startswith("<!doctype html>"):
        fail("missing <!DOCTYPE html>")
    c = Checker()
    c.feed(s)
    for tag in ("html", "head", "body", "style", "title"):
        if tag not in c.tags:
            fail(f"missing <{tag}>")
    if c.scripts:
        fail("exported HTML should not contain scripts")
    body = "".join(c.text)
    for t in texts:
        if t not in body:
            fail(f"text {t!r} not in the page")
    return {"bytes": len(s), "tags": sorted(c.tags)}


if __name__ == "__main__":
    cmd, *args = sys.argv[1:]
    res = {"same": cmd_same, "bytes": cmd_bytes, "json": cmd_json, "patch": cmd_patch, "html": cmd_html}[cmd](*args)
    print(json.dumps({"ok": True, **res}))
