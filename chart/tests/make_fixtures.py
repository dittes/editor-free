#!/usr/bin/env python3
"""Tables that tests/run.mjs opens. Usage: python3 tests/make_fixtures.py [dir]   Needs: pip install openpyxl"""
import datetime as dt, shutil, subprocess, sys
from pathlib import Path
from openpyxl import Workbook

D = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/chart-fx")
D.mkdir(parents=True, exist_ok=True)

# A workbook as people write them: title above, total below, real dates, percent and currency formats, a hidden sheet.
wb = Workbook(); ws = wb.active; ws.title = "Umsatz"
ws.append(["Umsatz 2025"]); ws.append([])
ws.append(["Monat", "Umsatz", "Marge"])
for m in range(1, 13):
    ws.append([dt.date(2025, m, 1), 1000.5 * m, 0.1 + m / 100])
ws.append(["Summe", sum(1000.5 * m for m in range(1, 13)), None])
for r in range(4, 16):
    ws.cell(r, 1).number_format = "mmm yyyy"; ws.cell(r, 2).number_format = '#,##0.00 "€"'; ws.cell(r, 3).number_format = "0%"
s2 = wb.create_sheet("Länder"); s2.append(["Bundesland", "Einwohner"])
for n, v in [("Bayern", 13.2), ("Hessen", 6.3), ("Sachsen", 4.0), ("NRW", 18.0), ("Berlin", 3.7), ("Freie und Hansestadt Hamburg", 1.9)]: s2.append([n, v])
s3 = wb.create_sheet("Geheim"); s3.append(["x", "y"]); s3.append(["versteckt", 1]); s3.sheet_state = "hidden"
wb.create_sheet("Leer")
wb.save(D / "umsatz.xlsx")
# The same workbook as LibreOffice writes it; run.mjs leaves these two out when LibreOffice is missing.
if shutil.which("soffice"):
    for kind in ("ods", "xls"):
        subprocess.run(["soffice", "--headless", "--convert-to", kind, "--outdir", str(D), str(D / "umsatz.xlsx")], check=True, capture_output=True)

wb = Workbook(); wb.active.append(["Team", "2023", "2024", "2025"])
for r in [("Nord", 4, 6, 9), ("Süd", 8, 7, 5), ("West", 3, 3, 4)]: wb.active.append(r)
wb.save(D / "years.xlsx")

# Old Mac workbooks count their days from 1904
from openpyxl.utils.datetime import CALENDAR_MAC_1904
wb = Workbook(); wb.epoch = CALENDAR_MAC_1904; wb.active.append(["Tag", "Wert"])
for d in range(1, 6): wb.active.append([dt.date(2025, 3, d), d * 2])
wb.save(D / "mac1904.xlsx")

(D / "german.csv").write_bytes("Datum;Größe;Preis\r\n01.02.2025;Größe M;1.234,50 €\r\n02.02.2025;Größe L;2.345,75 €\r\n15.02.2025;Größe M;999,00 €\r\n".encode("cp1252"))
(D / "utf16.tsv").write_bytes("Město\tPočet\nPraha\t5\nBrno\t3\nOstrava\t2\n".encode("utf-16"))
(D / "data.json").write_text('{"items":[{"name":"A","n":3},{"name":"B","n":5},{"name":"C","n":1}]}', "utf-8")
(D / "evil.csv").write_text('Name,Value\n"<img src=x onerror=""window.hacked=1"">",3\n"<script>window.hacked=1</script>",5\n"=1+1",2\n"a & b ""q""",4\n', "utf-8")
(D / "big.csv").write_text("Date,Shop,Amount\n" + "".join(f"2024-{i % 12 + 1:02d}-{i % 28 + 1:02d},Shop {i % 6},{i % 977}\n" for i in range(150000)), "utf-8")
(D / "empty.csv").write_text("\n\n", "utf-8")
(D / "picture.png").write_bytes(b"\x89PNG\r\n\x1a\n" + bytes(200))
print(D)
