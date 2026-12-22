#!/usr/bin/env python3
"""Moves an app onto the shared code in /shared/ (safe to run again).

  python3 _src/migrate_shared.py photo video ...

For each app folder it
  - turns js/ui.js, js/i18n.js and js/recent.js into one-line re-exports of ../../shared/*,
  - reduces css/app.css to the app's accent colours and links ../shared/app.css first,
  - adds the shared files to sw.js and bumps its cache version,
  - adds Privacy and Imprint to the Help menu and the strings the shared ui.js needs to every table,
  - uses the light/dark setting shared by the whole suite (migrate_theme.py),
  - makes start.command serve the whole suite so ../shared/ resolves locally.
App names and app-id come from the folder name (photo -> photostudio).
"""
import re, sys
from pathlib import Path

from migrate_theme import migrate_theme

ROOT = Path(__file__).resolve().parent.parent
SHARED_CSS = (ROOT / "shared" / "app.css").read_text(encoding="utf-8").splitlines()

STUBS = {
    "js/ui.js": "// The application shell is shared by all editor-free.com apps.\nexport * from '../../shared/ui.js';\n",
    "js/i18n.js": "// Shared translation helper; this app's tables are js/i18n-<lang>.js.\nexport * from '../../shared/i18n.js';\n",
    "js/recent.js": "// Shared recent-files store (one IndexedDB per app, named by <meta name=\"app-id\">).\nexport * from '../../shared/recent.js';\n",
}
SHARED_FILES = ["../shared/app.css", "../shared/ui.js", "../shared/i18n.js", "../shared/recent.js",
                "../shared/suite.js", "../shared/suite.css", "../shared/stats.js"]
STRINGS = {  # key: {lang: translation}
    "Imprint": {"de": "Impressum", "fr": "Mentions légales", "es": "Aviso legal", "cs": "Tiráž", "pl": "Nota prawna"},
    "Privacy": {"de": "Datenschutz", "fr": "Confidentialité", "es": "Privacidad", "cs": "Ochrana soukromí", "pl": "Prywatność"},
    "Space": {"de": "Leertaste", "fr": "Espace", "es": "Espacio", "cs": "Mezerník", "pl": "Spacja"},
    "Home key": {"de": "Pos1", "fr": "Début", "es": "Inicio", "cs": "Home", "pl": "Home"},
    "End key": {"de": "Ende", "fr": "Fin", "es": "Fin", "cs": "End", "pl": "End"},
}
START = """#!/bin/bash
# Starts {name} on http://localhost:<port>/{id}/ and opens it in the browser.
# The whole editor-free folder is served, because the apps share ../shared/.
cd "$(dirname "$0")/.."
PORT=8000
while lsof -i :$PORT >/dev/null 2>&1; do PORT=$((PORT+1)); done
( sleep 1; open "http://localhost:$PORT/{id}/" ) &
echo "{name} runs at http://localhost:$PORT/{id}/  (close this window to stop it)"
python3 -m http.server $PORT
"""


def accent_css(app, name):
    p = ROOT / app / "css" / "app.css"
    lines = p.read_text(encoding="utf-8").splitlines()
    if lines and "accent colours over the shared design system" in lines[0]:
        return  # already done
    assert len(lines) == len(SHARED_CSS), f"{app}: app.css differs in length from shared/app.css"
    root, dark = [], []
    dark_start = next(i for i, l in enumerate(SHARED_CSS) if l.startswith('[data-theme="dark"]'))
    for i, (a, b) in enumerate(zip(lines, SHARED_CSS)):
        if i == 0 or a == b:
            continue
        assert a.strip().startswith("--"), f"{app}: app.css line {i + 1} differs beyond tokens: {a!r}"
        (dark if i > dark_start else root).append(a)
    out = [f"/* {name}: accent colours over the shared design system (../../shared/app.css). */"]
    if root:
        out += [":root {", *root, "}"]
    if dark:
        out += ['[data-theme="dark"] {', *dark, "}"]
    p.write_text("\n".join(out) + "\n", encoding="utf-8")


def migrate(app):
    name = app.capitalize() + " Studio" if app != "pdf" else "PDF Studio"
    d = ROOT / app
    accent_css(app, name)
    for rel, text in STUBS.items():
        (d / rel).write_text(text, encoding="utf-8")

    idx = d / "index.html"
    s = idx.read_text(encoding="utf-8")
    if "../shared/app.css" not in s:
        s = s.replace('<link rel="stylesheet" href="css/app.css">',
                      '<link rel="stylesheet" href="../shared/app.css">\n  <link rel="stylesheet" href="css/app.css">', 1)
        assert "../shared/app.css" in s, app
    idx.write_text(s, encoding="utf-8")

    sw = d / "sw.js"
    s = sw.read_text(encoding="utf-8")
    if "../shared/" not in s:
        s = re.sub(r"(const CORE = \[\n)", lambda m: m.group(1) + "  " + ", ".join(f"'{f}'" for f in SHARED_FILES) + ",\n", s, count=1)
        s = re.sub(r"(const CACHE = '[a-z]+-v)(\d+)'", lambda m: f"{m.group(1)}{int(m.group(2)) + 1}'", s, count=1)
        assert "../shared/" in s, app
    sw.write_text(s, encoding="utf-8")

    js = d / "js" / "app.js"
    s = js.read_text(encoding="utf-8")
    if "label: 'Imprint'" not in s:
        s2 = re.sub(r"(\n(\s*)\{ label: 'About [A-Za-z]+ Studio', icon: 'info', action: showAbout \},)",
                    lambda m: m.group(1) + "\n" + m.group(2) + "{ label: 'Imprint', icon: 'info', action: () => window.open('../imprint/', '_blank', 'noopener') },", s, count=1)
        assert s2 != s, f"{app}: no About menu item"
        s = s2
    # Keep the SEO title (set in index.html) while no file is open.
    s = re.sub(r"(document\.title = doc \? [^\n]*?) : ('[A-Za-z]+ Studio'|APP_NAME|APP);",
               lambda m: m.group(1) + " : (window.__seoTitle ??= document.title);", s, count=1)
    if "label: 'Privacy'" not in s:
        s2 = re.sub(r"(\n(\s*)\{ label: 'Imprint', [^\n]*\},)",
                    lambda m: m.group(1) + "\n" + m.group(2) + "{ label: 'Privacy', icon: 'info', action: () => window.open('../privacy/', '_blank', 'noopener') },", s, count=1)
        assert s2 != s, f"{app}: no Imprint menu item"
        s = s2
    s = s.replace("window.open('/imprint/'", "window.open('../imprint/'")
    js.write_text(s, encoding="utf-8")

    for lang in ["de", "fr", "es", "cs", "pl"]:
        p = d / "js" / f"i18n-{lang}.js"
        s = p.read_text(encoding="utf-8")
        add = "".join(f'  "{k}": "{v[lang]}",\n' for k, v in STRINGS.items()
                      if f'"{k}":' not in s and f"'{k}':" not in s)
        if add:
            s2 = re.sub(r"^((?:export default|const [A-Z]+ =) \{)\n", lambda m: m.group(1) + "\n" + add, s, count=1, flags=re.M)
            assert s2 != s, (app, lang)
            p.write_text(s2, encoding="utf-8")

    (d / "start.command").write_text(START.format(name=name, id=app), encoding="utf-8")
    migrate_theme(app)
    print("migrated", app)


if __name__ == "__main__":
    for a in sys.argv[1:]:
        migrate(a)
