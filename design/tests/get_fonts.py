#!/usr/bin/env python3
"""Downloads the fonts of Design Studio from Google Fonts (all SIL Open Font License or Apache 2.0) and keeps the
Latin letters with their kerning. Run once; the results are in vendor/fonts. Needs: pip install fonttools"""
import re, sys, urllib.request, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont
OUT = pathlib.Path(__file__).resolve().parent.parent / 'vendor/fonts'
WANT = {
  'Inter': '400 400i 600 800', 'Poppins': '400 400i 600 800', 'Montserrat': '400 600 900', 'Outfit': '300 500 800', 'Space Grotesk': '400 700',
  'Archivo Black': '400', 'Syne': '500 800', 'Work Sans': '400 400i 700', 'Josefin Sans': '300 600',
  'Anton': '400', 'Bebas Neue': '400', 'Oswald': '400 700', 'Bungee': '400', 'Righteous': '400', 'Unbounded': '400 800', 'Monoton': '400', 'Limelight': '400',
  'Abril Fatface': '400', 'Alfa Slab One': '400', 'Playfair Display': '400 400i 700 900', 'DM Serif Display': '400 400i', 'Cormorant Garamond': '400 400i 600',
  'Fraunces': '400 400i 700 900', 'Lora': '400 400i 700', 'Cinzel': '400 700', 'Yeseva One': '400',
  'Great Vibes': '400', 'Pacifico': '400', 'Dancing Script': '700', 'Parisienne': '400', 'Allura': '400', 'Caveat': '400 700', 'Amatic SC': '700', 'Patrick Hand': '400', 'Kaushan Script': '400',
  'Baloo 2': '500 800', 'Nunito': '400 700 900', 'Grandstander': '800', 'Shrikhand': '400', 'Space Mono': '400 700',
}
UNI = [*range(0x20, 0x7f), *range(0xa0, 0x180), 0x18f, 0x192, *range(0x218, 0x21c), 0x1e9e, 0x2bc, 0x2c6, 0x2c7, *range(0x2d8, 0x2de), *range(0x2010, 0x2016), *range(0x2018, 0x201f), 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2032, 0x2033, 0x2039, 0x203a, 0x2044, 0x20ac, 0x2116, 0x2122, *range(0x2190, 0x2194), 0x2212, 0x2248, 0x2260, 0x2264, 0x2265]
need = set(map(ord, 'áčďéěíňóřšťúůýžąćęłńóśźżäöüßàâçèêëîïôùûœñ¿¡€–„“”’'))
for fam, styles in WANT.items():
    for st in styles.split():
        w, it = st.rstrip('i'), st.endswith('i')
        axis = f':ital,wght@1,{w}' if it else f':wght@{w}'
        name = f"{fam.replace(' ', '')}-{w}{'i' if it else ''}"
        f = OUT / f'{name}.ttf'
        if f.exists(): continue
        css = urllib.request.urlopen(f"https://fonts.googleapis.com/css2?family={fam.replace(' ', '+')}{axis}").read().decode()
        url = re.search(r'url\((https://[^)]+\.ttf)\)', css).group(1)
        f.write_bytes(urllib.request.urlopen(url).read())
        font = TTFont(f)
        o = subset.Options(layout_features=['kern', 'liga', 'mark'], hinting=False, name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14], notdef_outline=True, glyph_names=False)
        s = subset.Subsetter(o); s.populate(unicodes=UNI); s.subset(font); font.save(f)
        miss = ''.join(sorted(chr(c) for c in need - set(font.getBestCmap())))
        print(f'{name:28} {f.stat().st_size // 1024:4} KB', 'missing ' + miss if miss else '')
