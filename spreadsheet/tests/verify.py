#!/usr/bin/env python3
"""Independent checks of files exported by Spreadsheet Studio (no app code involved).

  verify.py xlsx <file> [Sheet!A1=value | Sheet!A1==formula | sheets=Name,Name ...]
  verify.py csv  <file> [rows=N] [cols=N] [R,C=value ...]
  verify.py pdf  <file> [pages>=N] [text=...]   also renders it: every letter must be drawn
  verify.py json <file> [key.path=value ...]
  verify.py ods  <file> [sheets=N]
  verify.py kept <original .xlsx> <file> [text=... | no=... ...]   nothing of the original is lost, every part is sound
  verify.py pivot <file> <source sheet> <pivot sheet> <row field> <column field or -> <value field> <sum|count>

Values compare as text (numbers are normalised: 30 == 30.0). A "==" check
compares the stored formula, e.g. Budget!B8==SUM(B5:B7).
Prints a JSON summary; exits with 1 and a message on failure.
"""
import csv, json, os, sys, zipfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'shared', 'tests'))
from pdf_ink import describe, missing_letters


def fail(msg):
    print(json.dumps({"ok": False, "error": msg}))
    sys.exit(1)


def norm(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, float):
        if v.is_integer():
            return str(int(v))
        return repr(round(v, 9)).rstrip("0").rstrip(".")
    return str(v)


def cmd_xlsx(path, *checks):
    import openpyxl
    wbf = openpyxl.load_workbook(path, data_only=False)
    wbv = openpyxl.load_workbook(path, data_only=True)
    out = {"sheets": wbf.sheetnames, "formulas": 0}
    for ws in wbf.worksheets:
        for row in ws.iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith("="):
                    out["formulas"] += 1
    for chk in checks:
        if chk.startswith("sheets="):
            want = chk.split("=", 1)[1].split(",")
            if wbf.sheetnames != want:
                fail(f"sheets {wbf.sheetnames} != {want}")
            continue
        if chk.startswith("formulas>="):
            n = int(chk.split(">=")[1])
            if out["formulas"] < n:
                fail(f"only {out['formulas']} formulas, expected >= {n}")
            continue
        if chk.startswith("bold:"):
            ref = chk[5:]
            sheet, cell = ref.split("!")
            if not wbf[sheet][cell].font.b:
                fail(f"{ref} is not bold")
            continue
        if chk.startswith("fill:"):
            ref, color = chk[5:].split("=")
            sheet, cell = ref.split("!")
            rgb = (wbf[sheet][cell].fill.fgColor.rgb or "")[-6:].lower()
            if rgb != color.lower().lstrip("#"):
                fail(f"{ref} fill {rgb} != {color}")
            continue
        if chk.startswith("merged:"):
            sheet, rng = chk[7:].split("!")
            if rng not in [str(m) for m in wbf[sheet].merged_cells.ranges]:
                fail(f"{rng} not merged in {sheet}: {[str(m) for m in wbf[sheet].merged_cells.ranges]}")
            continue
        if "==" in chk:
            ref, want = chk.split("==", 1)
            sheet, cell = ref.split("!")
            got = wbf[sheet][cell].value
            if not isinstance(got, str) or got.lstrip("=").upper().replace(" ", "") != want.upper().replace(" ", ""):
                fail(f"{ref} formula {got!r} != ={want}")
            continue
        ref, want = chk.split("=", 1)
        sheet, cell = ref.split("!")
        got = norm(wbv[sheet][cell].value)
        if got != want:
            # numbers: allow tiny float differences
            try:
                if abs(float(got) - float(want)) < 1e-6:
                    continue
            except ValueError:
                pass
            fail(f"{ref} value {got!r} != {want!r}")
    return out


def cmd_csv(path, *checks):
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.reader(f))
    out = {"rows": len(rows), "cols": max((len(r) for r in rows), default=0)}
    for chk in checks:
        k, v = chk.split("=", 1)
        if k == "rows":
            if len(rows) != int(v):
                fail(f"{len(rows)} rows, expected {v}")
        elif k == "cols":
            if out["cols"] != int(v):
                fail(f"{out['cols']} cols, expected {v}")
        else:
            r, c = map(int, k.split(","))
            got = rows[r][c] if r < len(rows) and c < len(rows[r]) else None
            if got != v:
                fail(f"cell {r},{c} {got!r} != {v!r}")
    return out


def cmd_pdf(path, *checks):
    from pypdf import PdfReader
    r = PdfReader(path)
    text = "\n".join((p.extract_text() or "") for p in r.pages)
    out = {"pages": len(r.pages), "chars": len(text)}
    for chk in checks:
        if chk.startswith("pages>="):
            if len(r.pages) < int(chk[7:]):
                fail(f"{len(r.pages)} pages")
        elif chk.startswith("text="):
            if chk[5:] not in text:
                fail(f"text {chk[5:]!r} not found in: {text[:300]!r}")
    out["letters"], missing = missing_letters(path)
    if missing or not out["letters"]:
        fail(describe(out["letters"], missing))
    return out


def cmd_json(path, *checks):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    for chk in checks:
        k, v = chk.split("=", 1)
        cur = data
        for part in k.split("."):
            cur = cur[int(part)] if isinstance(cur, list) else cur[part]
        if norm(cur) != v:
            fail(f"{k} = {cur!r}, expected {v!r}")
    return {"type": type(data).__name__}


def cmd_ods(path, *checks):
    with zipfile.ZipFile(path) as z:
        mt = z.read("mimetype").decode()
        content = z.read("content.xml").decode("utf-8")
    if mt != "application/vnd.oasis.opendocument.spreadsheet":
        fail("bad mimetype " + mt)
    n = content.count("<table:table ")
    for chk in checks:
        k, v = chk.split("=", 1)
        if k == "sheets" and n != int(v):
            fail(f"{n} sheets, expected {v}")
        if k == "text" and v not in content:
            fail(f"{v!r} not in content.xml")
    return {"sheets": n}


# What a file from Excel can hold, counted over all its parts
PARTS = ['<c:chart ', '<c:ser>', '<c:trendline>', '<tableColumn ', '<x14:sparkline>', '<cfRule', '<headerFooter', '<pageSetup', '<brk ', '<xdr:pic>', '<xdr:sp ', '<dataValidation ', 'outlineLevel="', '<filterColumn', 'hidden="1"', '<definedName ']


def cmd_kept(before, after, *checks):
    import re
    from xml.dom import minidom
    import openpyxl

    def look(path):
        z = zipfile.ZipFile(path)
        names, text, media = set(z.namelist()), '', {}
        for n in sorted(names):
            if n.endswith(('.xml', '.rels')):
                part = z.read(n).decode('utf8')
                minidom.parseString(part.encode())
                text += part
                if n.endswith('.rels'):
                    home = os.path.dirname(n.replace('_rels/', ''))
                    for rel in re.findall(r'<Relationship [^>]*>', part):
                        target = re.search(r'Target="([^"]*)"', rel)[1]
                        if 'External' not in rel and (target[1:] if target[0] == '/' else os.path.normpath(os.path.join(home, target))) not in names:
                            fail(f'{path}: {n} points at {target}, which is not in the file')
            elif '/media/' in n or n.endswith('.bin'):
                media[z.read(n)] = n
        return text, media

    (was, files), (now, files2) = look(before), look(after)
    lost = [f'{t} {was.count(t)} > {now.count(t)}' for t in PARTS if now.count(t) < was.count(t)] + [n for data, n in files.items() if data not in files2]
    for c in checks:
        kind, want = c.split('=', 1)
        if (want in now) != (kind == 'text'):
            lost.append(c)
    if lost:
        fail('; '.join(lost))
    openpyxl.load_workbook(after)
    return {t: now.count(t) for t in PARTS if t in now}


def cmd_pivot(path, source, target, row, col, value, agg):
    """Adds the source rows up again and compares every number the pivot shows."""
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    lines = list(wb[source].iter_rows(values_only=True))
    head = list(lines[0])
    ri, vi = head.index(row), head.index(value)
    ci = None if col == "-" else head.index(col)
    want, seen = {}, set()
    label = lambda v: "(blank)" if v in (None, "") else str(v).lower()
    for ln in lines[1:]:
        if all(v is None for v in ln):
            continue
        r, c = label(ln[ri]), "grand total" if ci is None else label(ln[ci])
        seen.add(r)
        n = 1 if agg == "count" else (ln[vi] or 0)
        for k in {(r, c), (r, "grand total"), ("grand total", c), ("grand total", "grand total")}:
            want[k] = want.get(k, 0) + n
    ws = wb[target]
    pv = ws._pivots
    if len(pv) != 1:
        fail(f"{len(pv)} pivot tables in {target}")
    x1, y1, x2, y2 = openpyxl.utils.range_boundaries(pv[0].location.ref)
    src = pv[0].cache.cacheSource.worksheetSource
    if src.sheet != source:
        fail(f"cache source {src.sheet!r} != {source!r}")
    first_r, first_c = y1 + pv[0].location.firstDataRow, x1 + pv[0].location.firstDataCol
    checked, rows = 0, set()
    for y in range(first_r, y2 + 1):
        r = str(ws.cell(y, x1).value).strip().lower()
        rows.add(r)
        for x in range(first_c, x2 + 1):
            c = "grand total" if ci is None else str(ws.cell(first_r - 1, x).value).strip().lower()
            got = ws.cell(y, x).value
            if got is None and (r, c) not in want:
                continue
            if (r, c) not in want or abs(want[(r, c)] - (got or 0)) > 1e-6:
                fail(f"{r} / {c}: {got!r}, expected {want.get((r, c))!r}")
            checked += 1
    if rows != seen | {"grand total"}:
        fail(f"rows {sorted(rows)} != {sorted(seen)}")
    if checked != len(want):
        fail(f"{checked} of {len(want)} totals shown")
    return {"checked": checked, "rows": len(rows), "source": src.ref}


if __name__ == "__main__":
    cmd, *args = sys.argv[1:]
    res = {"xlsx": cmd_xlsx, "csv": cmd_csv, "pdf": cmd_pdf, "json": cmd_json, "ods": cmd_ods, "kept": cmd_kept, "pivot": cmd_pivot}[cmd](*args)
    res["ok"] = True
    print(json.dumps(res))
