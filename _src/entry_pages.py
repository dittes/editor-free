"""Entry pages: /merge-pdf/, /jpg/, /de/pdf-zusammenfuegen/ and so on.

Each page answers one common search and opens the matching editor with the chosen file and
the right tool. The texts are in entries/<lang>.txt, the wiring is in ENTRIES below, and
the hand-over of files is in /shared/entry.js. build.py calls build() and links().
"""
import html, json, re
from pathlib import Path

SRC = Path(__file__).resolve().parent
ROOT = SRC.parent
e = lambda s: html.escape(str(s), quote=True)

IMG = "image/*,.heic,.heif,.avif,.webp"
VIDEO = "video/*,.mp4,.mov,.webm,.mkv,.m4v"
GIF = "image/gif,image/webp,image/png,.apng"
ZIP = ".zip,.tar,.tgz,.gz,.epub,.docx,.xlsx,.pptx,.jar,.cbz,application/zip"
RAR = ".rar,.cbr,.r00,.r01,.r02,.r03,.r04,.r05,application/vnd.rar,application/x-rar-compressed"
SEVEN = ".7z,.cb7,.001,.002,.003,.004,.005,.006,.007,.008,.009,application/x-7z-compressed"
AUDIO = "audio/*,.mp3,.wav,.flac,.ogg,.m4a,.opus"

# Order = order in the lists. task = name in the editor's registerEntry() call.
# blank = address for starting without a file, needs a B line in the texts.
# start = address of a page that needs no file at all; its B line is the label of the button.
SUBS = ".srt,.vtt,.ass,.ssa,.sbv,.sub,.lrc,.ttml,.dfxp"
ENTRIES = [
    {"id": "merge-pdf", "app": "pdf", "task": "merge", "accept": "application/pdf,.pdf,.jpg,.jpeg,.png", "multiple": True, "related": ["split-pdf", "compress-pdf", "jpg-to-pdf", "sign-pdf"]},
    {"id": "compress-pdf", "app": "pdf", "task": "compress", "accept": "application/pdf,.pdf", "related": ["merge-pdf", "split-pdf", "compress-image", "pdf-to-jpg"]},
    {"id": "sign-pdf", "app": "pdf", "task": "sign", "accept": "application/pdf,.pdf", "related": ["merge-pdf", "compress-pdf", "word-to-pdf", "templates"]},
    {"id": "split-pdf", "app": "pdf", "task": "split", "accept": "application/pdf,.pdf", "related": ["merge-pdf", "compress-pdf", "pdf-to-jpg", "pdf-to-word"]},
    {"id": "jpg-to-pdf", "app": "pdf", "task": "jpg-to-pdf", "accept": "image/*", "multiple": True, "related": ["pdf-to-jpg", "heic-to-jpg", "merge-pdf", "compress-pdf"]},
    {"id": "pdf-to-jpg", "app": "pdf", "task": "pdf-to-jpg", "accept": "application/pdf,.pdf", "related": ["jpg-to-pdf", "pdf-to-word", "compress-image", "split-pdf"]},
    {"id": "pdf-to-word", "app": "pdf", "task": "pdf-to-word", "accept": "application/pdf,.pdf", "related": ["word-to-pdf", "pdf-to-jpg", "sign-pdf", "compare-text"]},
    {"id": "word-to-pdf", "app": "document", "task": "word-to-pdf", "accept": ".docx,.dotx,.docm,.odt,.ott", "related": ["pdf-to-word", "sign-pdf", "merge-pdf", "templates"]},
    {"id": "csv", "app": "spreadsheet", "task": "open", "accept": ".csv,.tsv,.tab,.txt", "multiple": True, "related": ["templates", "json-formatter", "compare-text", "sql"]},
    {"id": "compress-image", "app": "photo", "task": "compress", "accept": IMG, "multiple": True, "related": ["resize-image", "heic-to-jpg", "jpg", "compress-pdf"]},
    {"id": "resize-image", "app": "photo", "task": "resize", "accept": IMG, "multiple": True, "related": ["compress-image", "remove-background", "jpg", "heic-to-jpg"]},
    {"id": "heic-to-jpg", "app": "photo", "task": "convert", "accept": ".heic,.heif,image/heic,image/heif", "multiple": True, "related": ["compress-image", "resize-image", "jpg-to-pdf", "jpg"]},
    {"id": "jpg", "app": "photo", "task": "open", "accept": IMG, "related": ["remove-background", "compress-image", "resize-image", "meme-maker"]},
    {"id": "remove-background", "app": "photo", "task": "cutout", "accept": IMG, "related": ["resize-image", "compress-image", "jpg", "heic-to-jpg"]},
    {"id": "compress-video", "app": "video", "task": "compress", "accept": VIDEO, "related": ["trim-video", "mp4-to-gif", "mp4-to-mp3", "compress-image"]},
    {"id": "trim-video", "app": "video", "task": "trim", "accept": VIDEO, "related": ["compress-video", "mp4-to-gif", "mp4-to-mp3", "mp3"]},
    {"id": "add-subtitles", "app": "subtitle", "task": "burn", "accept": VIDEO + "," + SUBS, "multiple": True, "related": ["translate-subtitles", "shift-subtitles", "srt-to-vtt", "trim-video"]},
    {"id": "shift-subtitles", "app": "subtitle", "task": "shift", "accept": SUBS, "related": ["translate-subtitles", "srt-to-vtt", "add-subtitles", "trim-video"]},
    {"id": "srt-to-vtt", "app": "subtitle", "task": "convert", "accept": SUBS, "related": ["shift-subtitles", "translate-subtitles", "add-subtitles", "compare-text"]},
    {"id": "translate-subtitles", "app": "subtitle", "task": "translate", "accept": SUBS, "related": ["add-subtitles", "shift-subtitles", "srt-to-vtt", "compare-text"]},
    {"id": "mp4-to-gif", "app": "video", "task": "gif", "accept": VIDEO, "related": ["gif-editor", "compress-gif", "trim-video", "images-to-gif"]},
    {"id": "mp4-to-mp3", "app": "audio", "task": "from-video", "accept": VIDEO, "related": ["mp3", "trim-video", "compress-video", "mp4-to-gif"]},
    {"id": "mp3", "app": "audio", "task": "open", "accept": AUDIO, "multiple": True, "related": ["mp4-to-mp3", "song-generator", "trim-video", "compress-video"]},
    {"id": "song-generator", "app": "music", "start": "/music/?new=make", "related": ["mp3", "mp4-to-mp3", "trim-video", "record-webcam"]},
    {"id": "json-formatter", "app": "text", "task": "json", "accept": ".json,.jsonc,.geojson,.yaml,.yml,.txt,application/json", "blank": "/text/?task=json", "related": ["xml", "compare-text", "csv", "sql"]},
    {"id": "xml", "app": "text", "task": "xml", "accept": ".xml,.svg,.xsd,.xsl,.xslt,.plist,.rss,text/xml,application/xml", "blank": "/text/?task=xml", "related": ["json-formatter", "html", "compare-text", "sql"]},
    {"id": "sql", "app": "text", "task": "sql", "accept": ".sql,.psql,.mysql,.txt", "blank": "/text/?task=sql", "related": ["csv", "json-formatter", "compare-text", "xml"]},
    {"id": "compare-text", "app": "text", "task": "compare", "accept": "", "multiple": True, "blank": "/text/?task=compare", "related": ["json-formatter", "xml", "html", "pdf-to-word"]},
    {"id": "html", "app": "website", "task": "open", "accept": ".html,.htm,.zip,text/html", "blank": "/website/?task=new", "related": ["xml", "compare-text", "templates", "json-formatter"]},
    {"id": "meme-maker", "app": "meme", "task": "open", "accept": IMG + "," + VIDEO, "blank": "/meme/?task=templates", "related": ["gif-caption", "resize-image", "images-to-gif", "compress-image"]},
    {"id": "gif-caption", "app": "meme", "task": "gif", "accept": GIF + "," + VIDEO, "related": ["gif-editor", "meme-maker", "compress-gif", "mp4-to-gif"]},
    {"id": "gif-editor", "app": "animation", "task": "open", "accept": GIF, "related": ["compress-gif", "gif-caption", "images-to-gif", "mp4-to-gif"]},
    {"id": "images-to-gif", "app": "animation", "task": "pictures", "accept": "image/*", "multiple": True, "related": ["gif-editor", "mp4-to-gif", "compress-gif", "jpg-to-pdf"]},
    {"id": "compress-gif", "app": "animation", "task": "compress", "accept": GIF, "related": ["gif-editor", "compress-image", "compress-video", "mp4-to-gif"]},
    {"id": "record-screen", "app": "screen-recorder", "start": "/screen-recorder/#mode=both", "related": ["record-webcam", "trim-video", "compress-video", "mp4-to-gif"]},
    {"id": "record-webcam", "app": "screen-recorder", "start": "/screen-recorder/#mode=camera", "related": ["record-screen", "trim-video", "compress-video", "mp4-to-mp3"]},
    {"id": "open-zip", "app": "archive", "task": "open", "accept": ZIP, "multiple": True, "related": ["open-rar", "open-7z", "create-zip", "zip-password"]},
    {"id": "open-rar", "app": "archive", "task": "open", "accept": RAR, "multiple": True, "related": ["open-7z", "open-zip", "create-zip", "zip-password"]},
    {"id": "open-7z", "app": "archive", "task": "open", "accept": SEVEN, "multiple": True, "related": ["open-rar", "open-zip", "create-zip", "zip-password"]},
    {"id": "create-zip", "app": "archive", "task": "zip", "accept": "", "multiple": True, "related": ["open-zip", "zip-password", "compress-pdf", "compress-image"]},
    {"id": "zip-password", "app": "archive", "task": "password", "accept": "", "multiple": True, "related": ["create-zip", "open-zip", "sign-pdf", "merge-pdf"]},
    {"id": "flyer-maker", "app": "design", "start": "/design/?task=flyer", "related": ["business-card-maker", "certificate-maker", "templates", "compress-pdf"]},
    {"id": "business-card-maker", "app": "design", "start": "/design/?task=card", "related": ["flyer-maker", "certificate-maker", "create-invoice", "templates"]},
    {"id": "certificate-maker", "app": "design", "start": "/design/?task=certificate", "related": ["flyer-maker", "business-card-maker", "templates", "sign-pdf"]},
    {"id": "create-invoice", "app": "invoice", "start": "/invoice/?task=new", "related": ["open-xrechnung", "sign-pdf", "merge-pdf", "templates"]},
    {"id": "open-xrechnung", "app": "invoice", "task": "open", "accept": ".xml,.pdf,application/pdf,text/xml,application/xml", "multiple": True, "related": ["create-invoice", "xml", "merge-pdf", "csv"]},
    {"id": "palette-from-image", "app": "color", "task": "picture", "accept": "image/*", "related": ["contrast-checker", "gradient-generator", "jpg", "resize-image"]},
    {"id": "contrast-checker", "app": "color", "start": "/color/?task=contrast", "related": ["palette-from-image", "gradient-generator", "html", "templates"]},
    {"id": "gradient-generator", "app": "color", "start": "/color/?task=gradient", "related": ["palette-from-image", "contrast-checker", "html", "resize-image"]},
    {"id": "templates", "app": None, "related": ["create-invoice", "word-to-pdf", "sign-pdf", "html"]},
]
BY_ID = {x["id"]: x for x in ENTRIES}

# Templates that open directly (?new=<id>). Names come from the editors' own tables.
TEMPLATES = {
    "document": [("letter", "Business letter"), ("report", "Report"), ("invoice", "Invoice"), ("minutes", "Meeting minutes"),
                 ("essay", "Essay"), ("cancel", "Cancellation letter"), ("notice", "Notice"), ("application", "Job application"),
                 ("contract", "Service contract"), ("agenda", "Meeting agenda"), ("certificate", "Certificate")],
    "photo": [("quote", "Quote"), ("sale", "Sale"), ("new-in", "New arrival"), ("event", "Event"),
              ("travel", "Travel"), ("review", "Customer review"), ("before-after", "Before and after"), ("recipe", "Recipe"),
              ("story", "Story"), ("story-moments", "Story with polaroids"), ("thumbnail", "Video thumbnail"), ("link", "Link preview"),
              ("polaroids", "Polaroids"), ("four", "4 in a grid"), ("six-mosaic", "6 photos"), ("shop-white", "White, for shops"),
              ("studio-grey", "Studio grey"), ("colour-circle", "Colour circle"), ("podium", "Podium"), ("price", "Product with price"),
              ("details", "Product with details")],
}
MORE = {"resume": "/resume/?task=new", "logo": "/logo/?task=templates",
        "font": "/font/?task=template", "ebook": "/ebook/?new=novel"}

# Sister site with templates to download. It exists in English and German only, so only those two pages link to it.
TEMPLATE_COOL = {
    "en": ("More templates on template.cool", "Our sister site has more free templates to fill in online or download, without an account.", [
        ("en/word-templates/", "Word templates", "Invoice, resume, resignation letter, business plan"),
        ("en/excel-templates/", "Excel templates", "Budget, Gantt chart, mileage log, quote"),
        ("en/powerpoint-templates/", "PowerPoint templates", "Pitch deck, timeline, SWOT analysis, infographic"),
        ("en/printable-templates/", "Printable templates", "Calendar, weekly planner, family tree, paper snowflake"),
        ("en/resumes/", "Resumes and cover letters", "Resume, CV, cover letter, letter of recommendation"),
        ("en/templates/", "All templates", "The full list on template.cool"),
    ]),
    "de": ("Mehr Vorlagen auf template.cool", "Auf unserer Schwesterseite findest du weitere kostenlose Vorlagen zum Online-Ausfüllen oder Herunterladen, ohne Konto.", [
        ("de/word-vorlagen/", "Word-Vorlagen", "Rechnung, Lebenslauf, Kündigung, Protokoll"),
        ("de/excel-vorlagen/", "Excel-Vorlagen", "Haushaltsbuch, Gantt-Diagramm, Fahrtenbuch, Angebot"),
        ("de/powerpoint-vorlagen/", "PowerPoint-Vorlagen", "Pitch-Deck, Zeitstrahl, SWOT-Analyse, Infografik"),
        ("de/vorlagen-zum-ausdrucken/", "Vorlagen zum Ausdrucken", "Kalender, Planer und Bastelvorlagen"),
        ("de/bewerbung/", "Bewerbung und Lebenslauf", "Lebenslauf, Bewerbungsschreiben, Empfehlungsschreiben"),
        ("de/vorlagen/", "Alle Vorlagen", "Die ganze Liste auf template.cool"),
    ]),
}


# 3D Studio has more than a hundred models: the page shows some of every kind, the editor all.
MODELS_3D = ("wall-hook lid-box organizer pen-holder phone-stand plant-pot cable-tag name-tag name-plate door-sign gift-tag cookie-cutter heart-box "
             "picture qr-tag chess-set dice jigsaw cat castle car facet-vase lamp-shade gear bolt hinge cube heat-tower").split()


def _js_templates(app):
    """Reads id, name and description of the templates from the editor, so the page never lists one that is gone."""
    if app == "3d":
        s = "".join(f.read_text(encoding="utf-8") for f in sorted((ROOT / app / "js" / "models").glob("*.js")))
        names = dict(re.findall(r"^\s*[A-Z]\('([\w-]+)', '([^']+)'", s, re.M))
        return [(i, names[i], "") for i in MODELS_3D]
    if app == "design":  # [id, group, format, name, …] in three files
        return [(i, n, "") for part in ("print", "social", "cards") for i, n in
                re.findall(r"^\s*\['([\w-]+)', '\w+', '[\w-]+', '([^']+)'", (ROOT / app / "js" / f"templates-{part}.js").read_text(encoding="utf-8"), re.M)]
    if app == "website":  # the first starters are in blocks.js, the complete sites in a file of their own
        old, new = ((ROOT / app / "js" / f).read_text(encoding="utf-8") for f in ("blocks.js", "site-templates.js"))
        s = new.split("export const SITE_TEMPLATES")[1] + old.split("export const TEMPLATES")[1].split("export const EMAIL")[0]
    else:
        s = (ROOT / app / "js" / "templates.js").read_text(encoding="utf-8")
    found = re.findall(r"^\s*(?:\{ )?id: '([\w-]+)',(?: group: '\w+',)? name: '([^']+)', desc: '([^']+)'", s, re.M)
    return [x for x in found if x[0] != "blank"]


def _table(app, lang):
    if lang == "en":
        return {}
    s = (ROOT / app / "js" / f"i18n-{lang}.js").read_text(encoding="utf-8")
    pairs = re.findall(r"""^\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*$""", s, re.M)
    unq = lambda q: json.loads(q) if q[0] == '"' else q[1:-1].replace("\\'", "'")
    return {unq(k): unq(v) for k, v in pairs}


def read(lang):
    """Parses entries/<lang>.txt into (ui strings, {id: texts})."""
    ui, out, cur = {}, {}, None
    for n, line in enumerate((SRC / "entries" / f"{lang}.txt").read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        if line.startswith("== "):
            parts = [p.strip() for p in line[3:].split("|")]
            cur = None
            if parts[0] != "ui":
                id_, slug, name = parts
                assert re.fullmatch(r"[a-z0-9-]+", slug), (lang, slug)
                cur = out[id_] = {"slug": slug, "name": name, "S": [], "F": [], "faq": [], "G": [], "M": []}
            continue
        key, val = (x.strip() for x in line.split(":", 1))
        if cur is None:
            ui[key] = val
        elif key in ("S", "F"):
            cur[key].append(val)
        elif key in ("G", "M"):
            cur[key].append([p.strip() for p in val.split("|")])
        elif key == "Q":
            cur["faq"].append([val, None])
        elif key == "A":
            cur["faq"][-1][1] = val
        else:
            assert key in "TDHLB" and key not in cur, (lang, n, line)
            cur[key] = val
    return ui, out


class Entries:
    def __init__(self, site, langs, lang_names, og_locale, apps, texts, app_ids):
        self.site, self.langs, self.names, self.og = site, langs, lang_names, og_locale
        self.apps = {a["id"]: a for a in apps}
        self.T = texts
        self.ui, self.t = {}, {}
        for l in langs:
            self.ui[l], self.t[l] = read(l)
        self.check(app_ids)

    def check(self, app_ids):
        ref_ui, ref = self.ui["en"], self.t["en"]
        shape = lambda t: (sorted(k for k in t if len(k) == 1 and isinstance(t[k], str)), len(t["S"]), len(t["F"]), len(t["faq"]),
                           [g[0] for g in t["G"]], [m[0] for m in t["M"]])
        reserved = set(app_ids) | set(self.langs) | {"assets", "shared", "imprint", "privacy", "404", "private-files", "dateien-bleiben-privat", "fichiers-prives", "archivos-privados", "soukrome-soubory", "prywatne-pliki"}
        for l in self.langs:
            assert set(self.ui[l]) == set(ref_ui), (l, set(self.ui[l]) ^ set(ref_ui))
            assert list(self.t[l]) == [x["id"] for x in ENTRIES], (l, "entries differ from ENTRIES")
            slugs = [t["slug"] for t in self.t[l].values()]
            assert len(set(slugs)) == len(slugs) and not reserved & set(slugs), (l, "address used twice or taken")
            for x in ENTRIES:
                t = self.t[l][x["id"]]
                assert shape(t) == shape(ref[x["id"]]), (l, x["id"], shape(t), shape(ref[x["id"]]))
                assert bool(x.get("blank") or x.get("start")) == ("B" in t), (l, x["id"], "blank")
        # Every task a page names must exist in its editor.
        for x in ENTRIES:
            if x.get("task"):
                js = (ROOT / x["app"] / "js" / "app.js").read_text(encoding="utf-8")
                js = js[js.index("registerEntry({"):]
                assert re.search(rf"(^|[\s{{])'?{re.escape(x['task'])}'?:", js), (x["id"], x["task"])

    def path(self, id_, lang):
        return ("/" if lang == "en" else f"/{lang}/") + self.t[lang][id_]["slug"] + "/"

    def alternates(self, id_):
        return [(l, self.site + self.path(id_, l)) for l in self.langs] + [("x-default", self.site + self.path(id_, "en"))]

    def card(self, id_, lang):
        x, t = BY_ID[id_], self.t[lang][id_]
        a = self.apps[x["app"]] if x["app"] else None
        src = f"/{a['id']}/icons/icon.svg" if a else "/favicon.svg"
        return (f'<a class="task" href="{self.path(id_, lang)}"><img src="{src}" alt="" width="26" height="26" loading="lazy">'
                f'<span>{e(t["name"])}</span></a>')

    def links(self, lang):
        """The section on the landing page that lists every entry page."""
        u = self.ui[lang]
        return f"""
    <section class="tasks" id="tasks">
      <h2>{e(u['hub_h'])}</h2>
      <p class="tasks-lead">{e(u['hub_p'])}</p>
      <div class="task-grid">{''.join(self.card(x['id'], lang) for x in ENTRIES)}</div>
    </section>
"""

    def jsonld(self, id_, lang):
        x, t = BY_ID[id_], self.t[lang][id_]
        url, home = self.site + self.path(id_, lang), self.site + ("/" if lang == "en" else f"/{lang}/")
        page = {"@type": "WebPage", "@id": url + "#page", "url": url, "name": t["T"], "description": t["D"], "inLanguage": lang,
                "isPartOf": {"@id": self.site + "/#website"}}
        if x["app"]:
            a = self.apps[x["app"]]
            page["mainEntity"] = {"@type": "SoftwareApplication", "name": a["name"], "url": f"{self.site}/{a['id']}/",
                                  "applicationCategory": a["category"], "operatingSystem": "Web browser", "isAccessibleForFree": True,
                                  "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"}}
        graph = [page,
                 {"@type": "BreadcrumbList", "itemListElement": [
                     {"@type": "ListItem", "position": 1, "name": "editor-free.com", "item": home},
                     {"@type": "ListItem", "position": 2, "name": t["name"], "item": url}]},
                 {"@type": "FAQPage", "inLanguage": lang, "mainEntity": [
                     {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in t["faq"]]}]
        return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False)

    def picker(self, x, lang, icon):
        t, u, a = self.t[lang][x["id"]], self.ui[lang], self.apps[x["app"]]
        opens = f'<p class="opens"><img src="/{a['id']}/icons/icon.svg" alt="" width="20" height="20">{e(u['opens'].format(name=a['name']))}</p>'
        if x.get("start"):
            return f"""
      <div class="drop start">
        <a class="btn primary lg" id="choose" href="{x['start']}">{e(t['B'])}</a>
        <span class="drop-private">{icon('lock', 15)}<span>{e(u['private'])} {self.check_link(lang)}</span></span>
      </div>
      {opens}"""
        n = "N" if x.get("multiple") else "1"
        accept = f' accept="{e(x["accept"])}"' if x["accept"] else ""
        blank = f'\n        <a class="blank" href="{x["blank"]}">{e(t["B"])}</a>' if x.get("blank") else ""
        # Without JavaScript the button is a plain link to the editor.
        return f"""
      <div class="drop" id="drop" data-app="/{a['id']}/" data-task="{x['task']}" data-busy="{e(u['busy'])}">
        <a class="btn primary lg" id="choose" href="/{a['id']}/">{e(u['choose' + n])}</a>
        <input type="file" id="file"{accept}{' multiple' if x.get('multiple') else ''} hidden>
        <span class="drop-hint">{e(u['drop' + n])}</span>{blank}
        <span class="drop-private">{icon('lock', 15)}<span>{e(u['private'])} {self.check_link(lang)}</span></span>
      </div>
      {opens}"""

    def template_groups(self, lang):
        t = self.t[lang]["templates"]
        out = []
        for app, title in t["G"]:
            cards = []
            if app == "more":
                for id_, name, desc in t["M"]:
                    cards.append((MORE[id_], f"/{id_}/icons/icon.svg", name, desc))
            else:
                tr = _table(app, lang)
                rows = [(i, n, "") for i, n in TEMPLATES[app]] if app in TEMPLATES else _js_templates(app)
                assert rows, app
                for i, n, d in rows:
                    for s in (n, d):
                        assert lang == "en" or not s or s in tr, (lang, app, s, "has no translation")
                    cards.append((f"/{app}/?new={i}", f"/{app}/icons/icon.svg", tr.get(n, n), tr.get(d, d)))
            items = "".join(f"""
        <a class="app-card" href="{h}"><img src="{src}" alt="" width="36" height="36" loading="lazy">
          <span class="app-card-text"><strong>{e(n)}</strong>{f'<span>{e(d)}</span>' if d else ''}</span></a>""" for h, src, n, d in cards)
            color = "" if app == "more" else f' style="--c:{self.apps[app]["color"]}"'
            out.append(f'\n    <section class="tpl-sec"{color}>\n      <h2>{e(title)}</h2>\n      <div class="app-grid">{items}\n      </div>\n    </section>')
        if lang in TEMPLATE_COOL:
            title, lead, rows = TEMPLATE_COOL[lang]
            items = "".join(f"""
        <a class="app-card" href="https://template.cool/{path}">
          <span class="app-card-text"><strong>{e(n)}</strong><span>{e(d)}</span></span></a>""" for path, n, d in rows)
            out.append(f'\n    <section class="tpl-sec">\n      <h2>{e(title)}</h2>\n      <p class="tpl-lead">{e(lead)}</p>\n      <div class="app-grid">{items}\n      </div>\n    </section>')
        return "".join(out)

    def page(self, x, lang, shell, icon):
        id_, t, u = x["id"], self.t[lang][x["id"]], self.ui[lang]
        a = self.apps[x["app"]] if x["app"] else None
        url = self.site + self.path(id_, lang)
        cur = ' aria-current="page"'
        menu = "".join(f'<a href="{self.path(id_, l)}" hreflang="{l}" lang="{l}"{cur if l == lang else ""}>{e(self.names[l])}</a>' for l in self.langs)
        alt = "\n  ".join(f'<link rel="alternate" hreflang="{l}" href="{h}">' for l, h in self.alternates(id_))
        og_alt = "".join(f'\n  <meta property="og:locale:alternate" content="{self.og[l]}">' for l in self.langs if l != lang)
        faq = "".join(f"<details><summary>{e(q)}</summary><p>{e(ans)}</p></details>" for q, ans in t["faq"])
        related = "".join(self.card(r, lang) for r in x["related"])
        if a:
            steps = "".join(f"<li>{e(s)}</li>" for s in t["S"])
            facts = "".join(f"<li>{icon('check', 16)}<span>{e(f)}</span></li>" for f in t["F"])
            middle = f"""
    <section class="entry-cols">
      <div class="entry-box"><h2>{e(u['steps_h'])}</h2><ol class="steps">{steps}</ol></div>
      <div class="entry-box"><h2>{e(u['facts_h'])}</h2><ul class="feats">{facts}</ul></div>
    </section>"""
            more = f'\n      <p class="more"><a href="{"/" if lang == "en" else f"/{lang}/"}#{a["id"]}">{e(u["more"].format(name=a["name"]))} {icon("arrow", 15)}</a></p>'
        else:
            middle, more = self.template_groups(lang), ""
        top, foot = shell(lang, menu)
        return f"""<!DOCTYPE html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  {self.csp}
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{e(t['T'])}</title>
  <meta name="description" content="{e(t['D'])}">
  <link rel="canonical" href="{url}">
  {alt}
  <meta name="theme-color" content="#f2f2f4" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#1e1e22" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/icon-192.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="editor-free.com">
  <meta property="og:title" content="{e(t['T'])}">
  <meta property="og:description" content="{e(t['D'])}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{self.site}/assets/og/{a['id'] if a else 'home'}.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="{self.og[lang]}">{og_alt}
  <meta name="twitter:card" content="summary_large_image">
  <script>try{{var s=localStorage.getItem('editorfree.theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}}catch(e){{}}</script>
  <link rel="stylesheet" href="/assets/site.css">
  <script type="application/ld+json">{self.jsonld(id_, lang)}</script>
</head>
<body>
  {top}

  <main class="entry"{f' style="--c:{a["color"]}"' if a else ''}>
    <section class="hero">
      <h1>{e(t['H'])}</h1>
      <p class="lead">{e(t['L'])}</p>{self.picker(x, lang, icon) if a else ''}
    </section>
{middle}

    <section class="faq">
      <h2>{e(u['faq_h'])}</h2>
      {faq}
    </section>

    <section class="tasks">
      <h2>{e(u['related_h'])}</h2>
      <div class="task-grid four">{related}</div>{more}
    </section>
  </main>

  {foot}
  <script src="/assets/site.js" defer></script>{'''
  <script src="/assets/entry.js" type="module"></script>''' if x.get("task") else ''}
  <script type="module">import {{ pageview }} from '/shared/stats.js'; pageview();</script>
</body>
</html>
"""

    def build(self, shell, icon):
        for lang in self.langs:
            for x in ENTRIES:
                out = ROOT / self.path(x["id"], lang).strip("/") / "index.html"
                out.parent.mkdir(parents=True, exist_ok=True)
                out.write_text(self.page(x, lang, shell, icon), encoding="utf-8")
        return len(self.langs) * len(ENTRIES)

    def sitemap(self, today):
        urls = []
        for x in ENTRIES:
            alt = "".join(f'\n    <xhtml:link rel="alternate" hreflang="{l}" href="{h}"/>' for l, h in self.alternates(x["id"]))
            urls += [f"  <url>\n    <loc>{self.site}{self.path(x['id'], l)}</loc>\n    <lastmod>{today}</lastmod>{alt}\n  </url>" for l in self.langs]
        return urls
