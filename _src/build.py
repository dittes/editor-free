#!/usr/bin/env python3
"""Builds the editor-free.com site around the apps.

Run from anywhere:  python3 _src/build.py
Writes into the editor-free folder (the parent of _src):
  index.html + de/ fr/ es/ cs/ pl/   landing pages (with hreflang)
  assets/                           landing CSS, JS, suite icon, Open Graph images
  sitemap.xml robots.txt CNAME 404.html favicon.svg .nojekyll
  private-files/ + <lang>/…/        how visitors check that files stay private (private_page.py)
  <name>/ + <lang>/<name>/          entry pages for common searches (entry_pages.py, entries/<lang>.txt)
  <app>/index.html                  SEO block between <!-- seo:start --> and <!-- seo:end -->
Safe to run again: everything it writes is regenerated.
"""
import html, json, re, shutil, sys
from datetime import date
from pathlib import Path

SRC = Path(__file__).resolve().parent
ROOT = SRC.parent
sys.path.insert(0, str(SRC))
from content import SITE, LANGS, LANG_NAMES, OG_LOCALE, APPS, T, IMPRINT  # noqa: E402
from entry_pages import BY_ID, Entries  # noqa: E402
import private_page as PRIVATE  # noqa: E402
from home import GROUPS, H, MAX_FILES, MIN_FILES, NO_ZIP, TASKS_FOR, WORDS, check as check_home  # noqa: E402

TODAY = date.today().isoformat()
e = lambda s: html.escape(str(s), quote=True)


def lang_path(lang):
    return "/" if lang == "en" else f"/{lang}/"


# ─── What a page may contact ────────────────────────────────────────────────
# The browser itself enforces this: only our own address, and the visitor count of shared/stats.js (an image).
# /private-files/ tells visitors about it, and shared/tests/private.mjs checks it. Keep the double quotes around the
# content and the tag above the scripts: _src/speed.mjs looks for it there.
OWN = "'self' blob: data:"
CSP = (f"default-src {OWN} 'unsafe-inline' 'unsafe-eval'; connect-src {OWN}; "
       f"img-src {OWN} https://editor-free.goatcounter.com; form-action 'self'")
# These two preview pages the visitor wrote, and those may show pictures, fonts and scripts from other addresses.
CSP_PREVIEW = f"connect-src {OWN}"


def csp(app=""):
    return f'<meta http-equiv="Content-Security-Policy" content="{CSP_PREVIEW if app in ("website", "text") else CSP}">'


def check_content():
    ref = T["en"]
    for lang in LANGS:
        t = T[lang]
        missing = set(ref) - set(t)
        assert not missing, f"{lang} misses {missing}"
        for a in APPS:
            assert set(t["apps"][a["id"]]) == set(ref["apps"][a["id"]]), (lang, a["id"])
            assert len(t["apps"][a["id"]]["feats"]) == len(ref["apps"][a["id"]]["feats"]), (lang, a["id"])
        assert len(t["faq"]) == len(ref["faq"]) and len(t["why"]) == len(ref["why"]), lang


# ─── Icons used on the landing page (24×24 stroke, like the apps) ───────────
ICONS = {
    "lock": '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    "gift": '<path d="M4 11h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M3 7h18v4H3zM12 7v14"/><path d="M12 7c-1.5-3-5-3.5-5-1.2C7 7 9 7 12 7zM12 7c1.5-3 5-3.5 5-1.2C17 7 15 7 12 7z"/>',
    "window": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
    "offline": '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r=".8"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    "moon": '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9S14.5 18.5 12 21c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3z"/>',
    "search": '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    "close": '<path d="M6 6l12 12M18 6L6 18"/>',
    "file": '<path d="M13.5 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M13.5 3v5.5H19M12 18v-6M9.5 14.5L12 12l2.5 2.5"/>',
    "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>',
}


def icon(name, size=18):
    return (f'<svg class="ico" width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
            f'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[name]}</svg>')


SUITE_ICON = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3a44"/><stop offset="1" stop-color="#16161b"/></linearGradient></defs>
  <rect x="4" y="4" width="56" height="56" rx="14" fill="url(#g)"/>
  <rect x="14" y="14" width="16" height="16" rx="4" fill="#ff5a4e"/>
  <rect x="34" y="14" width="16" height="16" rx="4" fill="#2dd4bf"/>
  <rect x="14" y="34" width="16" height="16" rx="4" fill="#818cf8"/>
  <rect x="34" y="34" width="16" height="16" rx="4" fill="#f59e0b"/>
</svg>
"""


ENTRY = Entries(SITE, LANGS, LANG_NAMES, OG_LOCALE, APPS, T, [a["id"] for a in APPS])
ENTRY.csp, ENTRY.check_link = csp(), PRIVATE.link


# ─── Landing page ───────────────────────────────────────────────────────────
def alternates_html(current):
    out = []
    for l in LANGS:
        out.append(f'<link rel="alternate" hreflang="{l}" href="{SITE}{lang_path(l)}">')
    out.append(f'<link rel="alternate" hreflang="x-default" href="{SITE}/">')
    return "\n  ".join(out)


def landing_jsonld(lang):
    t = T[lang]
    url = SITE + lang_path(lang)
    graph = [
        {"@type": "Organization", "@id": SITE + "/#org", "name": "editor-free.com", "url": SITE + "/",
         "logo": SITE + "/assets/icon-512.png"},
        {"@type": "WebSite", "@id": SITE + "/#website", "name": "editor-free.com", "url": SITE + "/",
         "inLanguage": LANGS, "publisher": {"@id": SITE + "/#org"}, "description": T["en"]["desc"]},
        {"@type": "WebPage", "@id": url + "#page", "url": url, "name": t["title"], "description": t["desc"],
         "inLanguage": lang, "isPartOf": {"@id": SITE + "/#website"}},
        {"@type": "ItemList", "name": t["apps_h"], "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "item": app_ld(a, lang)} for i, a in enumerate(APPS)]},
        {"@type": "FAQPage", "inLanguage": lang, "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": ans}} for q, ans in t["faq"]]},
    ]
    return json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)


def app_ld(a, lang="en"):
    t = T[lang]["apps"][a["id"]]
    return {"@type": "SoftwareApplication", "name": a["name"], "url": f"{SITE}/{a['id']}/",
            "applicationCategory": a["category"], "operatingSystem": "Web browser (Windows, macOS, Linux, Android, iOS)",
            "description": t["desc"], "image": f"{SITE}/assets/og/{a['id']}.png",
            "featureList": t["feats"], "inLanguage": LANGS, "isAccessibleForFree": True,
            "offers": {"@type": "Offer", "price": "0", "priceCurrency": "EUR"},
            "publisher": {"@id": SITE + "/#org"}}


def shell(lang, lang_menu, home=""):
    """Header and footer shared by the landing pages and the entry pages. home = prefix of the in-page links."""
    t = T[lang]
    foot_apps = "".join(f'<li><a href="/{a["id"]}/">{e(a["name"])} · {e(t["apps"][a["id"]]["h"])}</a></li>' for a in APPS)
    foot_langs = "".join(f'<li><a href="{lang_path(l)}" hreflang="{l}" lang="{l}">{e(LANG_NAMES[l])}</a></li>' for l in LANGS)
    top = f"""<header class="top">
    <a class="brand" href="{lang_path(lang)}" aria-label="editor-free.com">
      <img src="/favicon.svg" alt="" width="26" height="26"><span>editor-free<span class="tld">.com</span></span>
    </a>
    <nav class="top-nav" aria-label="Main">
      <a href="{home}#apps">{e(t['nav_apps'])}</a>
      <a href="{home}#why">{e(t['nav_why'])}</a>
      <a href="{home}#faq">{e(t['nav_faq'])}</a>
    </nav>
    <div class="top-right">
      <details class="lang">
        <summary aria-label="{e(t['lang_label'])}">{icon('globe', 16)}<span>{lang.upper()}</span></summary>
        <div class="lang-menu">{lang_menu}</div>
      </details>
      <button class="icon-btn" id="themeBtn" type="button" aria-label="{e(t['theme'])}" title="{e(t['theme'])}">{icon('moon', 17)}{icon('sun', 17)}</button>
    </div>
  </header>"""
    foot = f"""<footer class="foot">
    <div class="foot-cols">
      <div>
        <a class="brand" href="{lang_path(lang)}"><img src="/favicon.svg" alt="" width="22" height="22"><span>editor-free<span class="tld">.com</span></span></a>
        <p>{e(t['footer'])}</p>
      </div>
      <nav aria-label="{e(t['foot_apps'])}"><h3>{e(t['foot_apps'])}</h3><ul>{foot_apps}</ul></nav>
      <nav aria-label="{e(t['foot_langs'])}"><h3>{e(t['foot_langs'])}</h3><ul>{foot_langs}</ul></nav>
    </div>
    <p class="copy">© {date.today().year} editor-free.com · <a href="{PRIVATE.path(lang)}">{e(PRIVATE.P[lang]['name'])}</a> · <a href="/privacy/">{e(t['privacy'])}</a> · <a href="/imprint/">{e(t['imprint'])}</a></p>
  </footer>"""
    return top, foot


def home_data(lang):
    """What home.js needs, as JSON on the page."""
    t, u, h = T[lang], ENTRY.ui[lang], H[lang]
    used = sorted({x for ids in TASKS_FOR.values() for x in ids} | {"jpg-to-pdf", "palette-from-image"})
    data = {
        "apps": {a["id"]: {"name": a["name"], "tag": t["apps"][a["id"]]["tag"], "color": a["color"]} for a in APPS},
        "tasks": {i: {"name": ENTRY.t[lang][i]["name"], "app": BY_ID[i]["app"], "task": BY_ID[i]["task"], "multiple": bool(BY_ID[i].get("multiple"))} for i in used},
        "tasksFor": TASKS_FOR, "noZip": NO_ZIP, "min": MIN_FILES, "max": MAX_FILES, "words": WORDS,
        "text": {k: h[k] for k in ("one", "many", "best", "tasks", "other", "invoice", "resume", "qr", "website", "diagram", "raw", "inside", "unknown", "mixed", "folder", "none", "hits")} | {"busy": u["busy"]},
    }
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def landing(lang):
    t, h, u = T[lang], H[lang], ENTRY.ui[lang]
    url = SITE + lang_path(lang)
    by_id = {a["id"]: a for a in APPS}
    groups, sections, n = [], [], 0
    for key, ids in GROUPS:
        cards = []
        for i in ids:
            a, at, n = by_id[i], t["apps"][i], n + 1
            cards.append(f"""
        <a class="shot-card" href="/{i}/" style="--c:{a['color']}">
          <img class="shot" src="/assets/shots/{i}.webp" alt="" width="800" height="500" loading="{'eager' if n <= 4 else 'lazy'}" decoding="async">
          <span class="shot-text"><img src="/{i}/icons/icon.svg" alt="" width="32" height="32" loading="lazy"><span><strong>{e(a['name'])}</strong><span>{e(at['tag'])}</span></span></span>
        </a>""")
            feats = "".join(f"<li>{icon('check', 16)}<span>{e(f)}</span></li>" for f in at["feats"])
            sections.append(f"""
      <details class="app-sec" id="{i}" style="--c:{a['color']}">
        <summary><img src="/{i}/icons/icon.svg" alt="" width="36" height="36" loading="lazy"><span><strong>{e(a['name'])}</strong><span>{e(at['h'])}</span></span></summary>
        <p class="app-desc">{e(at['desc'])}</p>
        <ul class="feats" aria-label="{e(t['learn'])}">{feats}</ul>
        <a class="btn primary" href="/{i}/">{e(t['open'].format(name=a['name']))} {icon('arrow', 16)}</a>
      </details>""")
        groups.append(f"""
      <section class="group">
        <h3>{e(h[key])}</h3>
        <div class="shot-grid">{''.join(cards)}
        </div>
      </section>""")
    why_icons = ["lock", "gift", "window", "offline"]
    why = "".join(f'<div class="why-item">{icon(why_icons[i], 22)}<h3>{e(h)}</h3><p>{e(p)}{" " + PRIVATE.link(lang) if i == 0 else ""}</p></div>'
                  for i, (h, p) in enumerate(t["why"]))
    faq = "".join(f"<details><summary>{e(q)}</summary><p>{e(a)}{' ' + PRIVATE.link(lang) if i == 1 else ''}</p></details>" for i, (q, a) in enumerate(t["faq"]))
    chips = "".join(f"<li>{icon('check', 14)}{e(c)}</li>" for c in t["chips"])
    cur = ' aria-current="page"'
    lang_menu = "".join(
        f'<a href="{lang_path(l)}" hreflang="{l}" lang="{l}"{cur if l == lang else ""}>{e(LANG_NAMES[l])}</a>'
        for l in LANGS)
    top, foot = shell(lang, lang_menu)
    og_alt = "".join(f'\n  <meta property="og:locale:alternate" content="{OG_LOCALE[l]}">' for l in LANGS if l != lang)

    return f"""<!DOCTYPE html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  {csp()}
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{e(t['title'])}</title>
  <meta name="description" content="{e(t['desc'])}">
  <link rel="canonical" href="{url}">
  {alternates_html(lang)}
  <meta name="theme-color" content="#f2f2f4" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#1e1e22" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/icon-192.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="editor-free.com">
  <meta property="og:title" content="{e(t['title'])}">
  <meta property="og:description" content="{e(t['desc'])}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{SITE}/assets/og/home.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:locale" content="{OG_LOCALE[lang]}">{og_alt}
  <meta name="twitter:card" content="summary_large_image">
  <script>try{{var s=localStorage.getItem('editorfree.theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}}catch(e){{}}</script>
  <link rel="stylesheet" href="/assets/site.css">
  <script type="application/ld+json">
{landing_jsonld(lang)}
  </script>
</head>
<body>
  {top}

  <main>
    <section class="hero">
      <h1>{e(t['h1'])}</h1>
      <p class="lead">{e(h['lead'])}</p>
      <div class="drop home" id="drop">
        <div class="ask" id="ask">
          {icon('file', 40)}
          <a class="btn primary lg" id="choose" href="#apps">{e(u['chooseN'])}</a>
          <input type="file" id="file" multiple hidden>
          <span class="drop-hint">{e(h['drop'])}</span>
        </div>
        <div class="result" id="result" hidden></div>
        <span class="drop-private">{icon('lock', 15)}<span>{e(u['private'])} {PRIVATE.link(lang)}</span></span>
      </div>
      <ul class="chips">{chips}</ul>
    </section>

    <section class="apps" id="apps">
      <div class="apps-head">
        <h2>{e(h['all'].format(n=len(APPS)))}</h2>
        <div class="search" id="searchBox" role="search" hidden>
          {icon('search', 18)}<input type="search" id="search" aria-label="{e(h['search'])}" placeholder="{e(h['ph'])}" autocomplete="off" spellcheck="false" enterkeyhint="search">
          <button type="button" id="searchClear" aria-label="{e(h['clear'])}" hidden>{icon('close', 16)}</button>
        </div>
        <p class="sr" id="hitCount" role="status"></p>
      </div>
      <div id="hits" hidden></div>
      <div id="groups">{''.join(groups)}
      </div>
    </section>
{ENTRY.links(lang)}
    <section class="details" id="features">
      <h2>{e(h['details'])}</h2>
      <div class="sections">{''.join(sections)}
      </div>
    </section>

    <section class="why" id="why">
      <h2>{e(t['why_h'])}</h2>
      <div class="why-grid">{why}</div>
    </section>

    <section class="faq" id="faq">
      <h2>{e(t['faq_h'])}</h2>
      {faq}
    </section>
  </main>

  {foot}
  <script type="application/json" id="homeData">{home_data(lang)}</script>
  <script src="/assets/site.js" defer></script>
  <script type="module" src="/assets/home.js"></script>
  <script type="module">import {{ pageview }} from '/shared/stats.js'; pageview();</script>
</body>
</html>
"""


# ─── Files stay private: how to check ────────────────────────────────────────
def private_page(lang):
    p, url = PRIVATE.P[lang], SITE + PRIVATE.path(lang)
    menu = "".join(f'<a href="{PRIVATE.path(l)}" hreflang="{l}" lang="{l}"{" aria-current=" + chr(34) + "page" + chr(34) if l == lang else ""}>{e(LANG_NAMES[l])}</a>' for l in LANGS)
    alt = "\n  ".join(f'<link rel="alternate" hreflang="{h}" href="{SITE}{PRIVATE.path(l)}">' for h, l in [(l, l) for l in LANGS] + [("x-default", "en")])
    ld = json.dumps({"@context": "https://schema.org", "@graph": [
        {"@type": "WebPage", "@id": url + "#page", "url": url, "name": p["title"], "description": p["desc"], "inLanguage": lang, "isPartOf": {"@id": SITE + "/#website"}},
        {"@type": "FAQPage", "inLanguage": lang, "mainEntity": [{"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in p["faq"]]}]}, ensure_ascii=False)
    top, foot = shell(lang, menu, lang_path(lang))
    return f"""<!DOCTYPE html>
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  {csp()}
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{e(p['title'])}</title>
  <meta name="description" content="{e(p['desc'])}">
  <link rel="canonical" href="{url}">
  {alt}
  <meta name="theme-color" content="#f2f2f4" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#1e1e22" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/assets/icon-192.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="editor-free.com">
  <meta property="og:title" content="{e(p['title'])}">
  <meta property="og:description" content="{e(p['desc'])}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{SITE}/assets/og/home.png">
  <meta property="og:locale" content="{OG_LOCALE[lang]}">
  <meta name="twitter:card" content="summary_large_image">
  <script>try{{var s=localStorage.getItem('editorfree.theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}}catch(e){{}}</script>
  <link rel="stylesheet" href="/assets/site.css">
  <script type="application/ld+json">{ld}</script>
</head>
<body>
  {top}

  {PRIVATE.body(lang, APPS, icon)}

  {foot}
  <script src="/assets/site.js" defer></script>
  <script type="module" src="/assets/private.js"></script>
  <script type="module">import {{ pageview }} from '/shared/stats.js'; pageview();</script>
</body>
</html>
"""


# ─── SEO block injected into every app's index.html ─────────────────────────
def app_seo_block(a):
    url = f"{SITE}/{a['id']}/"
    ld = {"@context": "https://schema.org", "@graph": [
        dict(app_ld(a), **{"publisher": {"@type": "Organization", "name": "editor-free.com", "url": SITE + "/"}}),
        {"@type": "BreadcrumbList", "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "editor-free.com", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": a["name"], "item": url}]},
    ]}
    return f"""<!-- seo:start (generated by /_src/build.py, edit content.py instead) -->
  {csp(a["id"])}
  <title>{e(a['seo_title'])}</title>
  <meta name="description" content="{e(a['seo_desc'])}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="editor-free.com">
  <meta property="og:title" content="{e(a['seo_title'])}">
  <meta property="og:description" content="{e(a['seo_desc'])}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{SITE}/assets/og/{a['id']}.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
  <script>window.__seoTitle = document.title;
  // Light or dark before the first paint; ../shared/theme.js takes over from here.
  try {{ const s = localStorage.getItem('editorfree.theme'); document.documentElement.dataset.theme = s === 'dark' || (s !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; }} catch {{}}</script>
  <meta name="app-id" content="{a.get('appid', a['id'] + 'studio')}">
  <link rel="stylesheet" href="../shared/suite.css">
  <script type="module" src="../shared/suite.js"></script>
  <!-- seo:end -->"""


def patch_app(a):
    p = ROOT / a["id"] / "index.html"
    s = p.read_text(encoding="utf-8")
    block = app_seo_block(a)
    if "<!-- seo:start" in s:
        s = re.sub(r"<!-- seo:start.*?<!-- seo:end -->", lambda m: block, s, flags=re.S)
    else:
        s = re.sub(r"\n\s*<title>.*?</title>", "", s, count=1, flags=re.S)
        s = re.sub(r'\n\s*<meta name="description"[^>]*>', "", s, count=1)
        s = re.sub(r'(<meta name="viewport"[^>]*>)', lambda m: m.group(1) + "\n  " + block, s, count=1)
    # A short, crawlable description and a way back to the suite for visitors without JavaScript.
    t = T["en"]["apps"][a["id"]]
    nos = (f'<noscript><div style="padding:24px;font:15px/1.5 system-ui,sans-serif;max-width:640px">'
           f'<h1>{e(a["name"])}: {e(t["h"])}</h1><p>{e(t["desc"])}</p><p>JavaScript is needed to run this editor.</p>'
           f'<p><a href="/">editor-free.com</a></p></div></noscript>')
    s = re.sub(r"\n  <noscript>.*?</noscript>", "", s, flags=re.S)
    s = s.replace("<body>\n", "<body>\n  " + nos + "\n", 1)
    p.write_text(s, encoding="utf-8")


# ─── Images (suite icon PNGs and Open Graph cards) ──────────────────────────
def images():
    from PIL import Image, ImageDraw, ImageFont
    assets = ROOT / "assets"
    (assets / "og").mkdir(parents=True, exist_ok=True)
    fonts = ROOT / "resume" / "vendor" / "fonts"
    bold = lambda n: ImageFont.truetype(str(fonts / "Inter-Bold.ttf"), n)
    reg = lambda n: ImageFont.truetype(str(fonts / "Inter-Regular.ttf"), n)

    def suite_png(size):
        # Draw the suite icon with Pillow (same geometry as SUITE_ICON).
        k = size / 64
        im = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([4 * k, 4 * k, 60 * k, 60 * k], 14 * k, fill=(34, 34, 41))
        for (x, y), c in zip([(14, 14), (34, 14), (14, 34), (34, 34)], ["#ff5a4e", "#2dd4bf", "#818cf8", "#f59e0b"]):
            d.rounded_rectangle([x * k, y * k, (x + 16) * k, (y + 16) * k], 4 * k, fill=c)
        return im

    for s in (192, 512):
        suite_png(s).save(assets / f"icon-{s}.png")

    def base():
        im = Image.new("RGB", (1200, 630), (242, 242, 244))
        d = ImageDraw.Draw(im)
        d.rounded_rectangle([40, 40, 1160, 590], 28, fill=(255, 255, 255), outline=(222, 222, 228), width=2)
        return im, d

    def app_icon(a, size):
        return Image.open(ROOT / a["id"] / "icons" / "icon-512.png").convert("RGBA").resize((size, size), Image.LANCZOS)

    # Home card
    im, d = base()
    im.paste(suite_png(84), (96, 92), suite_png(84))
    d.text((200, 104), "editor-free.com", font=bold(52), fill=(28, 28, 33))
    d.text((98, 220), "Free editors that run in your browser", font=bold(46), fill=(28, 28, 33))
    # Two rows, so that names and icons stay readable however many apps there are.
    cols = (len(APPS) + 1) // 2
    rows = [APPS[:cols], APPS[cols:]]
    lines = [" · ".join(a["name"].replace(" Studio", "") for a in row) for row in rows]
    fs = 26
    while fs > 14 and max(d.textlength(l, font=reg(fs)) for l in lines) > 1004:
        fs -= 1
    size = min(84, 1004 // cols - 22)
    step = (1102 - 98 - size) / max(1, cols - 1)
    for r, row in enumerate(rows):
        d.text((98, 286 + r * 34), lines[r], font=reg(fs), fill=(93, 93, 104))
        for i, a in enumerate(row):
            ic = app_icon(a, size)
            im.paste(ic, (round(98 + i * step), 376 + r * (size + 18)), ic)
    im.save(assets / "og" / "home.png", optimize=True)

    # One card per app
    for a in APPS:
        t = T["en"]["apps"][a["id"]]
        im, d = base()
        ic = app_icon(a, 200)
        im.paste(ic, (96, 96), ic)
        d.text((340, 112), a["name"], font=bold(64), fill=(28, 28, 33))
        d.text((340, 200), t["h"], font=reg(36), fill=(93, 93, 104))
        y = 340
        for f in t["feats"][:4]:
            d.ellipse([100, y + 12, 114, y + 26], fill=a["color"])
            d.text((132, y), f, font=reg(30), fill=(55, 55, 62))
            y += 50
        d.text((1120, 548), "editor-free.com", font=bold(26), fill=(139, 139, 150), anchor="rs")
        im.save(assets / "og" / f"{a['id']}.png", optimize=True)


# ─── Static files ───────────────────────────────────────────────────────────
WORKFLOW = """name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - name: Assemble the site (leave out sources, tests and launchers)
        run: |
          mkdir _site
          rsync -a --exclude '.*' --exclude '_src' --exclude '_site' --exclude 'tests' \\
            --exclude '*.command' --exclude '*.zip' --exclude 'README.md' ./ _site/
          touch _site/.nojekyll
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - name: Make the pages load faster
        run: |
          npm install --prefix "$RUNNER_TEMP/speed" --no-fund --no-audit esbuild@0.25.12
          ESBUILD="$RUNNER_TEMP/speed/node_modules/esbuild/lib/main.js" node _src/speed.mjs _site
          du -sh _site
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: _site
      - id: deployment
        uses: actions/deploy-pages@v4
"""


def statics(app_ids):
    (ROOT / "favicon.svg").write_text(SUITE_ICON)
    (ROOT / "CNAME").write_text("editor-free.com\n")
    (ROOT / ".nojekyll").write_text("")
    (ROOT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE}/sitemap.xml\n")
    alt = "".join(f'\n    <xhtml:link rel="alternate" hreflang="{l}" href="{SITE}{lang_path(l)}"/>' for l in LANGS)
    alt += f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{SITE}/"/>'
    urls = [f"  <url>\n    <loc>{SITE}{lang_path(l)}</loc>\n    <lastmod>{TODAY}</lastmod>{alt}\n  </url>" for l in LANGS]
    urls += [f"  <url>\n    <loc>{SITE}/{i}/</loc>\n    <lastmod>{TODAY}</lastmod>\n  </url>" for i in app_ids]
    urls += ENTRY.sitemap(TODAY)
    alt = "".join(f'\n    <xhtml:link rel="alternate" hreflang="{h}" href="{SITE}{PRIVATE.path(l)}"/>' for h, l in [(l, l) for l in LANGS] + [("x-default", "en")])
    urls += [f"  <url>\n    <loc>{SITE}{PRIVATE.path(l)}</loc>\n    <lastmod>{TODAY}</lastmod>{alt}\n  </url>" for l in LANGS]
    (ROOT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
        + "\n".join(urls) + "\n</urlset>\n")
    wf = ROOT / ".github" / "workflows"
    wf.mkdir(parents=True, exist_ok=True)
    (wf / "pages.yml").write_text(WORKFLOW)
    t = T["en"]
    links = "".join(f'<li><a href="/{a["id"]}/">{e(a["name"])}</a></li>' for a in APPS)
    (ROOT / "404.html").write_text(f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · editor-free.com</title><meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/assets/site.css"></head>
<body><main class="notfound"><img src="/favicon.svg" alt="" width="56" height="56"><h1>Page not found</h1>
<p>{e(t['footer'])}</p><ul>{links}</ul><p><a class="btn primary" href="/">editor-free.com</a></p><p><a href="/privacy/">Privacy</a> · <a href="/imprint/">Imprint</a></p></main></body></html>
""")


def imprint():
    ph = lambda x: f'<mark class="ph">{e(x)}</mark>'
    name = e(IMPRINT["name"]) if IMPRINT["name"] else ph("[Name]")
    addr = "<br>".join(e(l) for l in IMPRINT["address"]) if IMPRINT["address"] else ph("[Street and number, postcode and city, country]")
    mail = IMPRINT["email"]
    op = "<br>".join(e(l) for l in IMPRINT.get("operator") or []) or name
    contact = f'{op}<br>{addr}<br>E-Mail: <a href="mailto:{e(mail)}">{e(mail)}</a>'
    out = ROOT / "imprint" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(f"""<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Impressum / Imprint · editor-free.com</title>
  <meta name="robots" content="noindex, follow">
  <link rel="canonical" href="{SITE}/imprint/">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <script>try{{var s=localStorage.getItem('editorfree.theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}}catch(e){{}}</script>
  <link rel="stylesheet" href="/assets/site.css">
</head>
<body>
  <header class="top">
    <a class="brand" href="/"><img src="/favicon.svg" alt="" width="26" height="26"><span>editor-free<span class="tld">.com</span></span></a>
  </header>
  <main class="legal">
    <h1>Impressum</h1>
    <h2>Angaben gemäß § 5 DDG</h2>
    <p>{contact}</p>
    <h2>Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
    <p>{name}<br>{addr}</p>
    <h2>Datenschutz</h2>
    <p>Alle Editoren laufen vollständig in Ihrem Browser. Dateien, die Sie öffnen, bearbeiten oder speichern, werden nicht an uns oder Dritte übertragen.</p>

    <hr>
    <h1 lang="en">Imprint</h1>
    <div lang="en">
      <h2>Information according to § 5 DDG (German Digital Services Act)</h2>
      <p>{contact}</p>
      <h2>Responsible for the content according to § 18 (2) MStV</h2>
      <p>{name}<br>{addr}</p>
      <h2>Privacy</h2>
      <p>All editors run entirely in your browser. Files you open, edit or save are not transferred to us or to third parties.</p>
    </div>
    <p><a class="btn" href="/">← editor-free.com</a></p>
  </main>
</body>
</html>
""", encoding="utf-8")


def privacy():
    op = "<br>".join(e(l) for l in (IMPRINT.get("operator") or [IMPRINT["name"]]) + IMPRINT["address"])
    mail = e(IMPRINT["email"])
    contact = f'{op}<br>E-Mail: <a href="mailto:{mail}">{mail}</a>'
    de = f"""
    <h1>Datenschutzerklärung</h1>
    <p>Stand: {date.today().strftime('%d.%m.%Y')}</p>
    <h2>1. Verantwortlicher</h2>
    <p>{contact}</p>
    <h2>2. Ihre Dateien bleiben auf Ihrem Gerät</h2>
    <p>Alle Editoren auf editor-free.com laufen vollständig in Ihrem Browser. Dateien, die Sie öffnen, bearbeiten oder speichern, werden nicht an uns oder an Dritte übertragen und nicht auf einem Server gespeichert. <a href="/de/dateien-bleiben-privat/">So prüfen Sie das selbst</a>.</p>
    <h2>3. Hosting durch GitHub Pages</h2>
    <p>Die Website wird über GitHub Pages bereitgestellt (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA, eine Tochter der Microsoft Corporation). Beim Aufruf verarbeitet GitHub technisch notwendige Verbindungsdaten wie Ihre IP-Adresse, Datum und Uhrzeit, die aufgerufene Adresse und Browserangaben, um die Seiten auszuliefern und die Sicherheit zu gewährleisten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die sichere und zuverlässige Bereitstellung der Website. Dabei können Daten in die USA übermittelt werden; GitHub ist nach dem EU-US Data Privacy Framework zertifiziert. Weitere Informationen: <a href="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</a>.</p>
    <h2>4. Keine externen Schriften und Skripte</h2>
    <p>Alle Schriften, Programmbibliotheken und Sprachdateien werden direkt von editor-free.com geladen. Wir binden keine Google Fonts, keine Content-Delivery-Networks und keine Skripte Dritter ein. Die einzige Verbindung zu einem anderen Dienst ist die unten beschriebene Zählung durch GoatCounter, die ohne fremdes Skript als einfache Zählanfrage erfolgt.</p>
    <h2>5. Reichweitenmessung mit GoatCounter</h2>
    <p>Wir zählen Seitenaufrufe und die Nutzung einzelner Werkzeuge mit GoatCounter (Martin Tournoij, Irland; Server bei Hetzner in Deutschland und Finnland), um zu sehen, welche Editoren genutzt werden. Übermittelt werden die aufgerufene Seite oder der Name des Werkzeugs, die verweisende Seite, die Bildschirmbreite sowie technisch bedingt Ihre IP-Adresse und Browserangaben. GoatCounter setzt keine Cookies, speichert keine Kennungen auf Ihrem Gerät und erstellt keine Profile; die IP-Adresse wird nur kurzzeitig im Arbeitsspeicher genutzt, um das Land abzuleiten und wiederholte Aufrufe innerhalb weniger Stunden nicht doppelt zu zählen, und nicht gespeichert. Dateinamen oder Inhalte Ihrer Dateien werden nie übermittelt. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die Verbesserung des Angebots. Sie können die Zählung abschalten, mit dem Schalter auf der Seite <a href="/de/dateien-bleiben-privat/#what">„Prüf selbst, dass deine Dateien bei dir bleiben“</a>. Weitere Informationen: <a href="https://www.goatcounter.com/help/privacy">Datenschutz bei GoatCounter</a>.</p>
    <h2>6. Speicherung in Ihrem Browser</h2>
    <p>Die Editoren speichern Einstellungen (zum Beispiel Sprache und Farbschema) im lokalen Speicher Ihres Browsers und zuletzt geöffnete Dateien sowie Ihre Aufnahmen aus Screen Recorder in der IndexedDB Ihres Browsers, damit Sie sie schnell wieder öffnen können. Wählen Sie eine Datei auf der Startseite oder auf einer unserer Seiten für einzelne Aufgaben (zum Beispiel „PDF zusammenfügen“) und öffnen Sie sie in einem Editor, wird sie dort ebenfalls kurz abgelegt, bis der Editor sie öffnet, und danach gelöscht, spätestens bei einem späteren Besuch. Außerdem werden die Programmdateien für die Offline-Nutzung zwischengespeichert. Diese Daten verlassen Ihr Gerät nicht. Sie können sie jederzeit in den Einstellungen Ihres Browsers löschen. Rechtsgrundlage ist § 25 Abs. 2 Nr. 2 TDDDG, da die Speicherung für die von Ihnen gewünschte Funktion erforderlich ist.</p>
    <h2>7. Kontakt per E-Mail</h2>
    <p>Wenn Sie uns per E-Mail schreiben, verarbeiten wir Ihre Angaben, um Ihre Anfrage zu beantworten (Art. 6 Abs. 1 lit. b oder f DSGVO), und löschen sie, wenn sie nicht mehr benötigt werden.</p>
    <h2>8. Ihre Rechte</h2>
    <p>Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch gegen die Verarbeitung (Art. 15 bis 21 DSGVO). Außerdem können Sie sich bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel bei der Berliner Beauftragten für Datenschutz und Informationsfreiheit.</p>"""
    en = f"""
    <h1>Privacy policy</h1>
    <h2>1. Controller</h2>
    <p>{contact}</p>
    <h2>2. Your files stay on your device</h2>
    <p>All editors on editor-free.com run entirely in your browser. Files you open, edit or save are not transferred to us or to third parties and are not stored on any server. <a href="/private-files/">How to check this yourself</a>.</p>
    <h2>3. Hosting by GitHub Pages</h2>
    <p>The website is served by GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA, a subsidiary of Microsoft Corporation). When you visit, GitHub processes technically necessary connection data such as your IP address, date and time, the requested address and browser details to deliver the pages and keep them secure. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is providing the website securely and reliably. Data may be transferred to the USA; GitHub is certified under the EU-US Data Privacy Framework. More information: <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub's privacy statement</a>.</p>
    <h2>4. No external fonts or scripts</h2>
    <p>All fonts, program libraries and language files are loaded from editor-free.com itself. We use no Google Fonts, no content delivery networks and no third-party scripts. The only connection to another service is the GoatCounter count described below, which is a simple counting request without any third-party script.</p>
    <h2>5. Usage statistics with GoatCounter</h2>
    <p>We count page views and the use of individual tools with GoatCounter (Martin Tournoij, Ireland; servers at Hetzner in Germany and Finland) to see which editors are used. The page or tool name, the referring page, the screen width and, for technical reasons, your IP address and browser details are sent. GoatCounter sets no cookies, stores no identifiers on your device and builds no profiles; the IP address is only held briefly in memory to derive the country and to avoid counting repeat visits within a few hours twice, and is not stored. File names or file contents are never sent. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is improving the service. You can switch counting off with the switch on the page <a href="/private-files/#what">“Check for yourself that your files stay with you”</a>. More information: <a href="https://www.goatcounter.com/help/privacy">GoatCounter privacy</a>.</p>
    <h2>6. Storage in your browser</h2>
    <p>The editors keep settings (such as language and theme) in your browser's local storage and recently opened files and your Screen Recorder recordings in your browser's IndexedDB so you can reopen them quickly. If you choose a file on the main page or on one of our pages for single tasks (such as “Merge PDF”) and open it in an editor, it is also kept there briefly until the editor opens it and then deleted, at the latest on a later visit. The program files are also cached for offline use. This data never leaves your device, and you can delete it at any time in your browser settings. The legal basis is § 25(2) no. 2 TDDDG, because the storage is needed for the function you asked for.</p>
    <h2>7. Contact by email</h2>
    <p>If you email us, we process your details to answer your request (Art. 6(1)(b) or (f) GDPR) and delete them when they are no longer needed.</p>
    <h2>8. Your rights</h2>
    <p>You have the right of access, rectification, erasure, restriction of processing, data portability and objection (Art. 15 to 21 GDPR). You can also lodge a complaint with a data protection supervisory authority, for example the Berlin Commissioner for Data Protection and Freedom of Information.</p>"""
    out = ROOT / "privacy" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(f"""<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Datenschutz / Privacy · editor-free.com</title>
  <meta name="description" content="How editor-free.com handles your data: files never leave your device, cookieless statistics, hosting on GitHub Pages.">
  <link rel="canonical" href="{SITE}/privacy/">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <script>try{{var s=localStorage.getItem('editorfree.theme');if(s==='light'||s==='dark')document.documentElement.dataset.theme=s}}catch(e){{}}</script>
  <link rel="stylesheet" href="/assets/site.css">
</head>
<body>
  <header class="top">
    <a class="brand" href="/"><img src="/favicon.svg" alt="" width="26" height="26"><span>editor-free<span class="tld">.com</span></span></a>
    <nav class="top-nav"><a href="#en" hreflang="en">English</a></nav>
  </header>
  <main class="legal">{de}
    <hr>
    <div lang="en" id="en">{en}
    </div>
    <p><a class="btn" href="/">← editor-free.com</a> &nbsp; <a href="/imprint/">Impressum / Imprint</a></p>
  </main>
</body>
</html>
""", encoding="utf-8")


def main():
    check_content()
    PRIVATE.check(LANGS, (ROOT / "shared" / "suite.js").read_text(encoding="utf-8"))
    check_home(LANGS, [a["id"] for a in APPS], list(BY_ID))
    live = [a for a in APPS if (ROOT / a["id"] / "index.html").exists()]
    missing = [a["id"] for a in APPS if a not in live]
    if missing:
        sys.exit(f"Missing app folders: {missing}")
    (ROOT / "assets").mkdir(exist_ok=True)
    shutil.copy(SRC / "site.css", ROOT / "assets" / "site.css")
    shutil.copy(SRC / "site.js", ROOT / "assets" / "site.js")
    shutil.copy(SRC / "entry.js", ROOT / "assets" / "entry.js")
    shutil.copy(SRC / "home.js", ROOT / "assets" / "home.js")
    shutil.copy(SRC / "private.js", ROOT / "assets" / "private.js")
    no_shot = [a["id"] for a in live if not (ROOT / "assets" / "shots" / f"{a['id']}.webp").exists()]
    if no_shot:
        sys.exit(f"No picture for the main page: node _src/shots.mjs {' '.join(no_shot)}")
    for lang in LANGS:
        out = ROOT / lang_path(lang).strip("/") / "index.html" if lang != "en" else ROOT / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(landing(lang), encoding="utf-8")
    entries = ENTRY.build(lambda lang, menu: shell(lang, menu, lang_path(lang)), icon)
    for lang in LANGS:
        out = ROOT / PRIVATE.path(lang).strip("/") / "index.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(private_page(lang), encoding="utf-8")
    for a in live:
        patch_app(a)
    statics([a["id"] for a in live])
    imprint()
    privacy()
    images()
    print("Built", len(LANGS), "landing pages,", entries, "entry pages,", len(live), "apps patched, sitemap, robots, CNAME, workflow, images.")


if __name__ == "__main__":
    main()
