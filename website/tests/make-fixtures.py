#!/usr/bin/env python3
"""Writes the test fixtures: a hand-written HTML page (script, inline handler,
linked stylesheet, image, Word junk) and a small static-site ZIP."""
import io, os, struct, zipfile, zlib
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
os.makedirs(here, exist_ok=True)
page = """<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>Bäckerei Sonne</title>
<meta name="description" content="Frisches Brot jeden Morgen.">
<style>
body { font-family: Georgia, serif; margin: 0; color: #222; }
.hero { padding: 48px 24px; background: #fff7ed; }
.hero h1 { font-size: 40px; color: #9a3412; }
.btn { display: inline-block; padding: 10px 18px; background: #ea580c; color: #fff; border-radius: 8px; }
@media (max-width: 600px) { .hero h1 { font-size: 28px; } }
</style>
</head>
<body class="home">
<section class="hero" id="top">
  <h1>Frisches Brot</h1>
  <p class="MsoNormal" style="mso-line-height-rule: exactly">Jeden Morgen ab 6 Uhr.<o:p></o:p></p>
  <a class="btn" href="kontakt.html" onclick="track('cta')">Kontakt</a>
  <img src="images/brot.png" alt="Brot">
  <!-- comment to clean -->
  <span></span>
</section>
<script>function track(x){ console.log('track', x); }</script>
</body>
</html>
"""
open(os.path.join(here, 'page.html'), 'w', encoding='utf-8').write(page)
chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0))
       + chunk(b'IDAT', zlib.compress(b'\0\xf8\x73\x16\xff')) + chunk(b'IEND', b''))
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('site/index.html', """<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Zip Home</title>
<link rel="stylesheet" href="css/site.css"></head><body><main><h1>Zip home page</h1>
<p>Go to <a href="about.html">about</a>.</p><img src="img/dot.png" alt="Dot"></main></body></html>""")
    z.writestr('site/about.html', """<!DOCTYPE html><html><head><meta charset="utf-8"><title>About</title>
<link rel="stylesheet" href="css/site.css"></head><body><main><h1>About us</h1><p>We are small.</p></main></body></html>""")
    z.writestr('site/css/site.css', "main { max-width: 640px; margin: 40px auto; }\nh1 { color: #0f766e; }\n")
    z.writestr('site/img/dot.png', png)
open(os.path.join(here, 'site.zip'), 'wb').write(buf.getvalue())
print('fixtures written to', here)
