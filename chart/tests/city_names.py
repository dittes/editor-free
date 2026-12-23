#!/usr/bin/env python3
"""City names and towns that Natural Earth leaves out. make_maps.py uses it; run alone, it updates maps/cities.json.

Natural Earth has no Czech names, few local ones, and leaves out towns in larger urban areas.
"""
import json
from pathlib import Path

# English name in the list : more names
ALSO = """Prague:Praha;Vienna:Vídeň;Munich:Mnichov;Nuremberg:Norimberk;Dresden:Drážďany;Leipzig:Lipsko;Cologne:Kolín nad Rýnem;Paris:Paříž;Rome:Řím;Venice:Venezia|Benátky;Florence:Firenze|Florencie
Genoa:Janov;Milan:Milano;Naples:Napoli|Neapol;Turin:Torino|Turín;Warsaw:Varšava;Kraków:Krakov;Wrocław:Vratislav;Ljubljana:Lublaň;Zagreb:Záhřeb;Belgrade:Beograd|Bělehrad;Sofia:Sofie;Bucharest:București|Bukurešť
Kyiv:Kyjev;Moscow:Moskva;Saint Petersburg:Petrohrad;Copenhagen:Kodaň;Helsinki:Helsinky;The Hague:Haag;Brussels:Brusel;Antwerp:Antverpy;Luxembourg:Lucemburk;Zürich:Curych;Geneva:Ženeva;Basel:Basilej;Strasbourg:Štrasburk
Valencia:Valencie;Lisbon:Lisabon;Athens:Athina;Cairo:Káhira;Seoul:Soul;Taipei:Tchaj-pej;Jerusalem:Jeruzalém;Damascus:Damašek;Mexico City:Ciudad de México|CDMX;New York City:NYC;Padua:Padova;Bruges:Brugge"""

# name, latitude, longitude, country, population in thousands
MORE = [r.split(",") for r in """Aachen|Aix-la-Chapelle|Aquisgrán|Akwizgran|Cáchy,50.78,6.08,DE,249
Bochum,51.48,7.22,DE,364
Bottrop,51.52,6.93,DE,117
Darmstadt,49.87,8.65,DE,159
Erlangen,49.60,11.00,DE,112
Fulda,50.55,9.68,DE,68
Gelsenkirchen,51.51,7.10,DE,260
Hagen,51.36,7.47,DE,189
Halle (Saale)|Halle,51.48,11.97,DE,238
Hamm,51.68,7.82,DE,179
Heilbronn,49.14,9.22,DE,126
Herne,51.54,7.22,DE,156
Hildesheim,52.15,9.95,DE,101
Konstanz|Constance|Constanza|Konstancja|Kostnice,47.66,9.18,DE,85
Krefeld,51.33,6.56,DE,227
Leverkusen,51.03,6.98,DE,163
Ludwigshafen am Rhein|Ludwigshafen,49.48,8.44,DE,172
Mönchengladbach,51.19,6.44,DE,261
Mülheim an der Ruhr|Mülheim,51.43,6.88,DE,171
Neuss,51.20,6.69,DE,153
Oberhausen,51.47,6.85,DE,210
Offenbach am Main|Offenbach,50.10,8.77,DE,130
Paderborn,51.72,8.75,DE,151
Pforzheim,48.89,8.70,DE,125
Recklinghausen,51.61,7.20,DE,111
Remscheid,51.18,7.19,DE,111
Reutlingen,48.49,9.21,DE,116
Salzgitter,52.15,10.33,DE,104
Siegen,50.87,8.02,DE,102
Solingen,51.17,7.08,DE,159
Trier|Trèves|Tréveris|Trewir|Trevír,49.76,6.64,DE,111
Tübingen,48.52,9.06,DE,91
Wolfsburg,52.42,10.79,DE,124
Villach,46.61,13.85,AT,63
Wels,48.16,14.03,AT,62
Sankt Pölten|St. Pölten,48.20,15.62,AT,55
Bregenz,47.50,9.75,AT,29
Eisenstadt,47.85,16.52,AT,15
Winterthur,47.50,8.72,CH,114
Chur|Coire,46.85,9.53,CH,38
Karlovy Vary|Karlsbad,50.23,12.87,CZ,49
Kolín,50.03,15.20,CZ,32
Opava,49.94,17.90,CZ,55
Košice|Kosice|Koszyce,48.72,21.26,SK,229
Toruń|Thorn,53.01,18.60,PL,198
Częstochowa|Tschenstochau,50.81,19.12,PL,217
Radom,51.40,21.15,PL,209
Bruges|Brugge|Brügge|Brujas|Brugia,51.21,3.22,BE,118
Padua|Padova|Padoue|Padwa,45.41,11.88,IT,210""".split("\n")]


def complete(cities):
    """Adds the names and towns to a list of [names, lat, lon, country, population]; doing it twice changes nothing."""
    have = {n for c in cities for n in c[0].split("|")}
    for names, lat, lon, cc, pop in MORE:
        if names.split("|")[0] not in have: cities.append([names, float(lat), float(lon), cc, int(pop)])
    cities.sort(key=lambda c: -c[4])
    for entry in ALSO.replace("\n", ";").split(";"):
        first, more = entry.split(":")
        hit = next((c for c in cities if first in c[0].split("|")), None)
        if not hit: print("no such city:", first); continue
        names = hit[0].split("|"); hit[0] = "|".join(names + [m for m in more.split("|") if m not in names])
    return cities


def write(path, cities):
    path.write_text(json.dumps(cities, ensure_ascii=False, separators=(",", ":")) + "\n", "utf-8")


if __name__ == "__main__":
    p = Path(__file__).parent.parent / "maps/cities.json"
    write(p, complete(json.loads(p.read_text("utf-8"))))
