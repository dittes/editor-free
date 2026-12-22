#!/usr/bin/env python3
"""Builds maps/*.json from Natural Earth (public domain). Only needed to change the maps.

  python3 tests/make_maps.py <folder with the Natural Earth files> <path to mapshaper>

Files, from github.com/nvkelso/natural-earth-vector (geojson/):
  ne_10m_admin_0_countries_deu   countries, German point of view (the default file draws Crimea as Russian)
  ne_10m_admin_1_states_provinces, ne_10m_populated_places

Each map is {"regions": [{"id", "n": [names in en de fr es cs pl], "a": [other spellings], "r": rings}]}.
A ring is a flat list of whole numbers: the first point, then steps, in units of 1/"q" degree.
"""
import json, math, re, subprocess, sys
from pathlib import Path

SRC, MS = Path(sys.argv[1]), sys.argv[2]
OUT = Path(__file__).resolve().parent.parent / "maps"
LANGS = ["en", "de", "fr", "es", "cs", "pl"]
load = lambda n: json.loads((SRC / f"{n}.geojson").read_text("utf-8"))["features"]


def km2(poly):
    ring = poly[0]; s = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2
    return abs(s) * 111.3 ** 2 * math.cos(math.radians(ring[0][1]))


def simplify(feats, percent, name, min_area):
    """Joins features with the same id and simplifies shared borders once."""
    polys = {}
    for i, g in feats:
        polys.setdefault(i, []).extend(g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]])
    feats = []
    for i, ps in polys.items():
        big = max(map(km2, ps))  # small islands go, unless the region has nothing larger
        feats.append((i, {"type": "MultiPolygon", "coordinates": [p for p in ps if km2(p) >= min(min_area, big)]}))
    a, b = SRC / f"_{name}.in.json", SRC / f"_{name}.out.json"
    a.write_text(json.dumps({"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"id": i}, "geometry": g} for i, g in feats]}))
    subprocess.run([MS, str(a), "-dissolve", "id", "-simplify", f"{percent}%", "weighted", "keep-shapes", "-clean", "-o", str(b), "format=geojson", "precision=0.0001"], check=True, capture_output=True)
    return {f["properties"]["id"]: f["geometry"] for f in json.loads(b.read_text())["features"] if f["geometry"]}


def rings(geom, q):
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    out = []
    for poly in polys:
        for ring in poly:
            pts = []
            for x, y in ring:
                p = (round(x * q), round(y * q))
                if not pts or pts[-1] != p:
                    pts.append(p)
            if len(pts) < 4:
                continue
            flat, px, py = [], 0, 0
            for x, y in pts[:-1]:
                flat += [x - px, y - py]
                px, py = x, y
            out.append(flat)
    return out


def write(name, regions, q, geoms):
    regs = []
    for i, names, alt in regions:
        r = rings(geoms[i], q)
        if not r:  # smaller than the grid: a dot, which the app draws as a circle
            c = geoms[i]["coordinates"]
            while isinstance(c[0], list): c = c[0]
            r = [[round(c[0] * q), round(c[1] * q), 1, 0, 0, 1]]
        seen, extra = {n.lower() for n in names}, []
        for a in alt:
            a = (a or "").strip()
            if a and a.lower() not in seen and "\xa2" not in a and "\xa1" not in a:
                seen.add(a.lower()); extra.append(a)
        regs.append({"id": i, "n": names, "a": extra, "r": r})
    regs.sort(key=lambda r: r["id"])
    p = OUT / f"{name}.json"
    p.write_text(json.dumps({"q": q, "regions": regs}, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
    print(name, len(regs), "regions", p.stat().st_size // 1024, "KB")


# ── World. Names come from the browser (Intl.DisplayNames), so only other spellings are stored.
EXTRA = {"US": "USA|U.S.|U.S.A.|US|America|Amerika|Vereinigte Staaten von Amerika|EE. UU.|EEUU|États-Unis d'Amérique|Etats-Unis|Stany Zjednoczone Ameryki|Spojené státy americké",
         "GB": "UK|U.K.|Great Britain|England|Großbritannien|Grande-Bretagne|Gran Bretaña|Velká Británie|Wielka Brytania|Britain|Vereinigtes Königreich",
         "CZ": "Czech Republic|Tschechische Republik|République tchèque|República Checa|Česko|Česká republika|Czechy", "NL": "Holland|The Netherlands|Hollande|Holanda|Nizozemsko|Holandia",
         "KR": "South Korea|Südkorea|Republic of Korea|Korea, Rep.|Korea, South|Korea", "KP": "North Korea|Nordkorea|Korea, Dem. People's Rep.|Korea, North",
         "TR": "Turkey|Türkei|Turkiye", "MK": "Macedonia|Mazedonien", "RU": "Russian Federation|Russische Föderation", "IR": "Iran, Islamic Rep.|Islamic Republic of Iran",
         "VN": "Viet Nam", "CI": "Ivory Coast|Cote d'Ivoire|Elfenbeinküste", "CD": "DR Congo|Congo, Dem. Rep.|Democratic Republic of the Congo|DRC", "CG": "Congo|Congo, Rep.|Republic of the Congo",
         "SK": "Slovak Republic|Slowakische Republik", "EG": "Egypt, Arab Rep.", "VE": "Venezuela, RB", "SY": "Syrian Arab Republic", "LA": "Lao PDR", "MM": "Burma|Birma", "CV": "Cape Verde", "SZ": "Swaziland|Swasiland",
         "TL": "East Timor", "BO": "Bolivia (Plurinational State of)", "TZ": "United Republic of Tanzania", "MD": "Republic of Moldova", "BY": "Weißrussland|White Russia", "HK": "Hong Kong SAR, China|Hongkong|Hong Kong", "AE": "UAE|VAE|Emirates",
         "BA": "Bosnia|Bosnien", "PS": "West Bank and Gaza|Palestine", "SA": "KSA", "CN": "PR China|People's Republic of China|Volksrepublik China", "TW": "Taiwan", "VA": "Vatican|Holy See"}
world, meta = [], {}
for f in load("ne_10m_admin_0_countries_deu"):
    p = f["properties"]; i = p["ISO_A2_EH"]
    if i in ("-99", "AQ", "TF", "HM", "GS", "UM", "IO") or p["NAME"] in ("Brazilian Island", "Clipperton I.", "Coral Sea Is.", "Ashmore and Cartier Is.", "Indian Ocean Ter."):
        continue
    world.append((i, f["geometry"]))
    meta[i] = [p["ISO_A3_EH"], p["NAME"], p["NAME_LONG"], p["FORMAL_EN"]] + EXTRA.get(i, "").split("|")
write("world", [(i, [], a) for i, a in meta.items()], 50, simplify(world, 5, "world", 300))

# ── Countries by region.
adm = [f for f in load("ne_10m_admin_1_states_provinces") if f["properties"]["adm0_a3"] in ("DEU", "AUT", "CHE", "FRA", "ESP", "ITA", "POL", "CZE", "USA")]
strip = lambda s: re.sub(r"^(Kanton|Woiwodschaft|canton (des|de|d')|voïvodie (des|de|d')|Voivodato de|województwo|Kraj|région d')\s*", "", s or "").replace(" Voivodeship", "").strip()
CS_DE = {"DE-BY": "Bavorsko", "DE-BW": "Bádensko-Württembersko", "DE-BE": "Berlín", "DE-BB": "Braniborsko", "DE-HB": "Brémy", "DE-HH": "Hamburk", "DE-HE": "Hesensko",
         "DE-MV": "Meklenbursko-Přední Pomořansko", "DE-NI": "Dolní Sasko", "DE-NW": "Severní Porýní-Vestfálsko", "DE-RP": "Porýní-Falc", "DE-SL": "Sársko", "DE-SN": "Sasko",
         "DE-ST": "Sasko-Anhaltsko", "DE-SH": "Šlesvicko-Holštýnsko", "DE-TH": "Durynsko", "AT-1": "Burgenland", "AT-2": "Korutany", "AT-3": "Dolní Rakousy", "AT-4": "Horní Rakousy",
         "AT-5": "Salcbursko", "AT-6": "Štýrsko", "AT-7": "Tyrolsko", "AT-8": "Vorarlbersko", "AT-9": "Vídeň"}
CZ = {"CZ-PR": ("Prague", "Prag", "Prague", "Praga", "Praha", "Praga", "Hlavní město Praha"),
      "CZ-ST": ("Central Bohemia", "Mittelböhmen", "Bohême-Centrale", "Bohemia Central", "Středočeský kraj", "Kraj środkowoczeski"),
      "CZ-JC": ("South Bohemia", "Südböhmen", "Bohême-du-Sud", "Bohemia Meridional", "Jihočeský kraj", "Kraj południowoczeski"),
      "CZ-PL": ("Plzeň", "Pilsen", "Plzeň", "Pilsen", "Plzeňský kraj", "Kraj pilzneński"),
      "CZ-KA": ("Karlovy Vary", "Karlsbad", "Karlovy Vary", "Karlovy Vary", "Karlovarský kraj", "Kraj karlowarski"),
      "CZ-US": ("Ústí nad Labem", "Aussig", "Ústí nad Labem", "Ústí nad Labem", "Ústecký kraj", "Kraj ustecki"),
      "CZ-LI": ("Liberec", "Reichenberg", "Liberec", "Liberec", "Liberecký kraj", "Kraj liberecki"),
      "CZ-KR": ("Hradec Králové", "Königgrätz", "Hradec Králové", "Hradec Králové", "Královéhradecký kraj", "Kraj hradecki"),
      "CZ-PA": ("Pardubice", "Pardubitz", "Pardubice", "Pardubice", "Pardubický kraj", "Kraj pardubicki"),
      "CZ-VY": ("Vysočina", "Hochland", "Vysočina", "Vysočina", "Vysočina", "Wysoczyna", "Kraj Vysočina"),
      "CZ-JM": ("South Moravia", "Südmähren", "Moravie-du-Sud", "Moravia Meridional", "Jihomoravský kraj", "Kraj południowomorawski"),
      "CZ-OL": ("Olomouc", "Olmütz", "Olomouc", "Olomouc", "Olomoucký kraj", "Kraj ołomuniecki"),
      "CZ-ZL": ("Zlín", "Zlín", "Zlín", "Zlín", "Zlínský kraj", "Kraj zliński"),
      "CZ-MO": ("Moravia-Silesia", "Mährisch-Schlesien", "Moravie-Silésie", "Moravia-Silesia", "Moravskoslezský kraj", "Kraj morawsko-śląski")}
# Regions made of several provinces: id -> (en, de, fr, es, cs, pl, other spellings…)
REG = {
 "FR-ARA": "Auvergne-Rhône-Alpes", "FR-BFC": "Bourgogne-Franche-Comté", "FR-BRE": "Brittany|Bretagne|Bretagne|Bretaña|Bretaň|Bretania", "FR-CVL": "Centre-Val de Loire||||||Centre",
 "FR-COR": "Corsica|Korsika|Corse|Córcega|Korsika|Korsyka", "FR-GES": "Grand Est", "FR-HDF": "Hauts-de-France", "FR-IDF": "Île-de-France", "FR-NOR": "Normandy|Normandie|Normandie|Normandía|Normandie|Normandia",
 "FR-NAQ": "Nouvelle-Aquitaine", "FR-OCC": "Occitanie|Okzitanien|Occitanie|Occitania|Okcitánie|Oksytania", "FR-PDL": "Pays de la Loire", "FR-PAC": "Provence-Alpes-Côte d'Azur||||||PACA|Provence-Alpes-Côte-d'Azur",
 "ES-AN": "Andalusia|Andalusien|Andalousie|Andalucía|Andalusie|Andaluzja", "ES-AR": "Aragon|Aragonien|Aragon|Aragón|Aragonie|Aragonia", "ES-AS": "Asturias|Asturien|Asturies|Asturias|Asturie|Asturia|Principado de Asturias",
 "ES-CN": "Canary Islands|Kanarische Inseln|Îles Canaries|Canarias|Kanárské ostrovy|Wyspy Kanaryjskie|Islas Canarias|Kanaren|Canaries", "ES-CB": "Cantabria|Kantabrien|Cantabrie|Cantabria|Kantábrie|Kantabria",
 "ES-CL": "Castile and León|Kastilien und León|Castille-et-León|Castilla y León|Kastilie a León|Kastylia i León", "ES-CM": "Castilla–La Mancha|Kastilien-La Mancha|Castille-La Manche|Castilla-La Mancha|Kastilie-La Mancha|Kastylia-La Mancha",
 "ES-CT": "Catalonia|Katalonien|Catalogne|Cataluña|Katalánsko|Katalonia|Catalunya", "ES-EX": "Extremadura|Extremadura|Estrémadure|Extremadura|Extremadura|Estremadura", "ES-GA": "Galicia|Galicien|Galice|Galicia|Galicie|Galicja",
 "ES-PM": "Balearic Islands|Balearen|Îles Baléares|Islas Baleares|Baleáry|Baleary|Baleares|Illes Balears", "ES-LO": "La Rioja", "ES-MD": "Madrid|Madrid|Madrid|Madrid|Madrid|Madryt|Comunidad de Madrid", "ES-MU": "Murcia|Murcia|Murcie|Murcia|Murcie|Murcja|Región de Murcia",
 "ES-NA": "Navarre|Navarra|Navarre|Navarra|Navarra|Nawarra|Comunidad Foral de Navarra", "ES-PV": "Basque Country|Baskenland|Pays basque|País Vasco|Baskicko|Kraj Basków|Euskadi", "ES-VC": "Valencia|Valencia|Communauté valencienne|Comunidad Valenciana|Valencie|Walencja|Comunitat Valenciana|Comunidad Valenciana",
 "ES-CE": "Ceuta", "ES-ML": "Melilla",
 "IT-23": "Aosta Valley|Aostatal|Vallée d'Aoste|Valle de Aosta|Údolí Aosty|Dolina Aosty|Valle d'Aosta", "IT-21": "Piedmont|Piemont|Piémont|Piamonte|Piemont|Piemont|Piemonte", "IT-25": "Lombardy|Lombardei|Lombardie|Lombardía|Lombardie|Lombardia",
 "IT-32": "Trentino-South Tyrol|Trentino-Südtirol|Trentin-Haut-Adige|Trentino-Alto Adigio|Tridentsko-Horní Adiže|Trydent-Górna Adyga|Trentino-Alto Adige", "IT-34": "Veneto|Venetien|Vénétie|Véneto|Benátsko|Wenecja Euganejska",
 "IT-36": "Friuli Venezia Giulia|Friaul-Julisch Venetien|Frioul-Vénétie Julienne|Friuli-Venecia Julia|Furlánsko-Julské Benátsko|Friuli-Wenecja Julijska|Friuli-Venezia Giulia", "IT-42": "Liguria|Ligurien|Ligurie|Liguria|Ligurie|Liguria",
 "IT-45": "Emilia-Romagna|Emilia-Romagna|Émilie-Romagne|Emilia-Romaña|Emilia-Romagna|Emilia-Romania", "IT-52": "Tuscany|Toskana|Toscane|Toscana|Toskánsko|Toskania", "IT-55": "Umbria|Umbrien|Ombrie|Umbría|Umbrie|Umbria", "IT-57": "Marche|Marken|Marches|Marcas|Marche|Marche",
 "IT-62": "Lazio|Latium|Latium|Lacio|Lazio|Lacjum", "IT-65": "Abruzzo|Abruzzen|Abruzzes|Abruzos|Abruzzo|Abruzja", "IT-67": "Molise", "IT-72": "Campania|Kampanien|Campanie|Campania|Kampánie|Kampania",
 "IT-75": "Apulia|Apulien|Pouilles|Apulia|Apulie|Apulia|Puglia", "IT-77": "Basilicata|Basilikata|Basilicate|Basilicata|Basilicata|Basilicata", "IT-78": "Calabria|Kalabrien|Calabre|Calabria|Kalábrie|Kalabria",
 "IT-82": "Sicily|Sizilien|Sicile|Sicilia|Sicílie|Sycylia", "IT-88": "Sardinia|Sardinien|Sardaigne|Cerdeña|Sardinie|Sardynia|Sardegna"}
maps = {}
for f in adm:
    p = f["properties"]; cc = p["iso_a2"] if p["iso_a2"] != "-1" else "FR"
    if cc in ("FR", "ES", "IT"):
        i = (p["region_cod"] or "").strip().replace("ES.", "ES-")
        if p["iso_3166_2"] == "ES-ML" or p["name"] == "Melilla": i = "ES-ML"
        if i in ("FR-GUA", "FR-GUF", "FR-MTQ", "FR-MAY", "FR-REU", "FR-LRE"): continue
        maps.setdefault(cc, {}).setdefault(i, [[], None, None])[0].append(f["geometry"])
        if i not in REG: print("no name for", i, p["region"], p["name"]); continue
        v = REG[i].split("|"); v += [""] * (6 - len(v))
        maps[cc][i][1:] = [[x or v[0] for x in v[:6]], v[6:] + [p["region"], i, i[3:]]]
    else:
        i = p["iso_3166_2"]
        names = [strip(p.get(f"name_{l}") or p["name"]) for l in LANGS]
        alt = [p["name"], p["gn_name"], i, i[3:], p["name_pl"], p["name_de"]] + re.split(r"[|,]", p["name_alt"] or "")
        if cc == "CZ": names, alt = list(CZ[i][:6]), alt + list(CZ[i][6:]) + [CZ[i][4].replace(" kraj", "")]
        if i == "DE-HB": names[0] = names[1] = "Bremen"; alt.append("Freie Hansestadt Bremen")
        if cc == "US": names[4] = names[0]
        if cc == "PL": names[5] = strip(p["name_pl"]); names[4] = names[5]
        if cc == "CH": names[4] = strip(p["name_de"])
        if i in CS_DE: names[4] = CS_DE[i]
        maps.setdefault(cc, {})[i] = [[f["geometry"]], names, alt]
SETTINGS = {"US": (3, 100, 400), "DE": (12, 200, 20), "AT": (20, 300, 20), "CH": (40, 500, 5), "FR": (8, 200, 30), "ES": (8, 200, 30), "IT": (7, 200, 30), "PL": (15, 200, 30), "CZ": (25, 300, 20)}
for cc, regs in maps.items():
    pct, q, isl = SETTINGS[cc]
    g = simplify([(i, x) for i, v in regs.items() for x in v[0]], pct, cc, isl)
    write(cc.lower(), [(i, v[1], v[2]) for i, v in regs.items()], q, g)

# ── Cities: [names (first = English), latitude, longitude, country, population in thousands].
HOME = ("DE", "AT", "CH", "CZ", "PL", "FR", "ES", "IT")
cities = []
for f in load("ne_10m_populated_places"):
    p = f["properties"]; pop = max(p["POP_MAX"] or 0, 0); cc = p["ISO_A2"]
    if not (pop >= 250000 or p["ADM0CAP"] or (cc in HOME and pop >= 40000) or (cc in ("US", "GB", "CA") and pop >= 120000)):
        continue
    names, seen = [], set()
    for n in [p["NAME_EN"], p["NAME"], p["NAME_DE"], p["NAME_FR"], p["NAME_ES"], p["NAME_PL"], p["NAMEASCII"], *(p["NAMEALT"] or "").split("|")]:
        if n and n.lower() not in seen: seen.add(n.lower()); names.append(n)
    cities.append(["|".join(names), round(p["LATITUDE"], 2), round(p["LONGITUDE"], 2), cc, pop // 1000])
cities.sort(key=lambda c: -c[4])
p = OUT / "cities.json"
p.write_text(json.dumps(cities, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")
print("cities", len(cities), p.stat().st_size // 1024, "KB", [c[0] for c in cities if c[3] == "DE"])
