#!/usr/bin/env python3
"""Moves an app onto the light/dark setting in /shared/theme.js (safe to run again).

  python3 _src/migrate_theme.py photo video ...

Replaces the app's own prefs('theme') in js/app.js, adds ../shared/theme.js to sw.js and raises
its cache version. New apps started from an older app need this once.
"""
import re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SYSTEM = "matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(prefs('theme') || 'system'));"


def migrate_theme(app):
    js = ROOT / app / "js" / "app.js"
    s = js.read_text(encoding="utf-8")
    if "shared/theme.js" not in s:
        assert SYSTEM in s and "prefs('theme', theme);" in s, f"{app}: unexpected theme code"
        s = s.replace(SYSTEM, "onThemeChange(applyTheme);")
        s = s.replace("prefs('theme', theme);", "setTheme(theme);")
        s = s.replace("applyTheme(prefs('theme') || 'system')", "applyTheme(getTheme())")
        s = s.replace("(prefs('theme') || 'system')", "getTheme()")
        s = s.replace("prefs('theme')", "getTheme()")
        s, n = re.subn(r"(import [^\n]*'\.\./\.\./shared/export\.js';\n)",
                       r"\1import { getTheme, setTheme, onThemeChange } from '../../shared/theme.js';\n", s, count=1)
        assert n and "prefs('theme'" not in s, app
        js.write_text(s, encoding="utf-8")
    sw = ROOT / app / "sw.js"
    s = sw.read_text(encoding="utf-8")
    if "shared/theme.js" not in s:
        s, n = re.subn(r"'\.\./shared/i18n\.js',", "'../shared/i18n.js', '../shared/theme.js',", s, count=1)
        s, m = re.subn(r"(-v)(\d+)'", lambda x: f"{x[1]}{int(x[2]) + 1}'", s, count=1)
        assert n and m, app
        sw.write_text(s, encoding="utf-8")


if __name__ == "__main__":
    for a in sys.argv[1:]:
        migrate_theme(a)
        print("theme", a)
