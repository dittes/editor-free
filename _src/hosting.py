"""Who serves editor-free.com. The pages that name the host (privacy policy, /private-files/, llms.txt) follow from it.

_src/hosting.json holds "github" or "cloudflare". With "cloudflare" the workflow cloudflare.yml also points the domain
to Cloudflare, so change it only as the last step of the move described in _src/cloudflare/README.md.
"""
import json
import pathlib

HOST = json.loads((pathlib.Path(__file__).parent / "hosting.json").read_text())["host"]
assert HOST in ("github", "cloudflare"), HOST

_NAMES = {
    "github": {"name": "GitHub", "product": "GitHub Pages"},
    "cloudflare": {"name": "Cloudflare", "product": "Cloudflare"},
}
NAME, PRODUCT = _NAMES[HOST]["name"], _NAMES[HOST]["product"]

# Section 3 of the privacy policy. Fact-checked against the hosts' own privacy pages.
_SECTION = {
    ("github", "de"): """<h2>3. Hosting durch GitHub Pages</h2>
    <p>Die Website wird über GitHub Pages bereitgestellt (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA, eine Tochter der Microsoft Corporation). Beim Aufruf verarbeitet GitHub technisch notwendige Verbindungsdaten wie Ihre IP-Adresse, Datum und Uhrzeit, die aufgerufene Adresse und Browserangaben, um die Seiten auszuliefern und die Sicherheit zu gewährleisten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die sichere und zuverlässige Bereitstellung der Website. Dabei können Daten in die USA übermittelt werden; GitHub ist nach dem EU-US Data Privacy Framework zertifiziert. Weitere Informationen: <a href="https://docs.github.com/de/site-policy/privacy-policies/github-general-privacy-statement">Datenschutzerklärung von GitHub</a>.</p>""",
    ("github", "en"): """<h2>3. Hosting by GitHub Pages</h2>
    <p>The website is served by GitHub Pages (GitHub, Inc., 88 Colin P. Kelly Jr. Street, San Francisco, CA 94107, USA, a subsidiary of Microsoft Corporation). When you visit, GitHub processes technically necessary connection data such as your IP address, date and time, the requested address and browser details to deliver the pages and keep them secure. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is providing the website securely and reliably. Data may be transferred to the USA; GitHub is certified under the EU-US Data Privacy Framework. More information: <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub's privacy statement</a>.</p>""",
    ("cloudflare", "de"): """<h2>3. Hosting durch Cloudflare</h2>
    <p>Die Website wird über das Servernetz von Cloudflare bereitgestellt (Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, USA). Beim Aufruf verarbeitet Cloudflare technisch notwendige Verbindungsdaten wie Ihre IP-Adresse, Datum und Uhrzeit, die aufgerufene Adresse und Browserangaben, um die Seiten auszuliefern und die Sicherheit zu gewährleisten. Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO; unser berechtigtes Interesse ist die sichere und zuverlässige Bereitstellung der Website. Dabei können Daten in die USA und andere Länder übermittelt werden, in denen Cloudflare Server betreibt; Cloudflare nimmt am EU-US Data Privacy Framework teil. Weitere Informationen: <a href="https://www.cloudflare.com/privacypolicy/">Datenschutzerklärung von Cloudflare</a>.</p>""",
    ("cloudflare", "en"): """<h2>3. Hosting by Cloudflare</h2>
    <p>The website is served by Cloudflare's network of servers (Cloudflare, Inc., 101 Townsend Street, San Francisco, CA 94107, USA). When you visit, Cloudflare processes technically necessary connection data such as your IP address, date and time, the requested address and browser details to deliver the pages and keep them secure. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is providing the website securely and reliably. Data may be transferred to the USA and other countries where Cloudflare runs servers; Cloudflare takes part in the EU-US Data Privacy Framework. More information: <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare's privacy policy</a>.</p>""",
}


def section(lang):
    return _SECTION[HOST, lang]


# Cloudflare is itself a content delivery network, so the policy may then only rule out those of others.
NO_CDN = {"de": "keine Content-Delivery-Networks" if HOST == "github" else "keine fremden Content-Delivery-Networks",
          "en": "no content delivery networks" if HOST == "github" else "no third-party content delivery networks"}
