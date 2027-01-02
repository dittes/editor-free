"""Texts and wiring of the main page: file drop, groups, search. build.py puts them on the page, home.js runs it.

Every language needs the same keys. Which editor opens what is in /shared/filetypes.js, not here.
"""

# Every editor belongs to exactly one group; the order is the order on the page.
GROUPS = [
    ("office", ["pdf", "document", "spreadsheet", "presentation", "chart", "invoice", "resume", "ebook"]),
    ("design", ["photo", "design", "drawing", "meme", "logo", "color", "font", "3d", "diagram", "qr-code"]),
    ("media", ["video", "subtitle", "screen-recorder", "animation", "audio", "music", "midi"]),
    ("files", ["website", "text", "hex", "archive"]),
]

# Entry pages offered as a shortcut for a kind of file (kinds: shared/filetypes.js). "*" = any file.
TASKS_FOR = {
    "pdf": ["merge-pdf", "compress-pdf", "sign-pdf", "split-pdf", "pdf-to-word", "pdf-to-jpg"],
    "word": ["word-to-pdf"],
    "image": ["compress-image", "resize-image", "images-to-gif"],
    "heic": ["heic-to-jpg", "compress-image", "resize-image"],
    "gif": ["compress-gif", "gif-caption"], "apng": ["compress-gif", "gif-caption"],
    "video": ["compress-video", "trim-video", "mp4-to-gif", "mp4-to-mp3", "add-subtitles"], "mkv": ["compress-video", "trim-video", "mp4-to-gif", "mp4-to-mp3", "add-subtitles"],
    "json": ["json-formatter", "compare-text"],
    **{k: ["compare-text"] for k in ("text", "log", "markdown", "html", "xml", "csv", "tab", "code", "typescript", "style")},
    "subtitles": ["srt-to-vtt", "shift-subtitles", "translate-subtitles", "add-subtitles"], "subtitles2": ["srt-to-vtt", "shift-subtitles", "translate-subtitles", "add-subtitles"],
    "zip": ["zip-password"],
    "*": ["create-zip"],
}
NO_ZIP = ["zip", "archive"]             # no "Create ZIP" for these
MIN_FILES = {"images-to-gif": 2}
MAX_FILES = {"compare-text": 2}

# More words people search for, in all languages. The names, features and file endings are searched anyway.
WORDS = {
    "pdf": "acrobat adobe sign signature unterschreiben unterschrift signer firmar podepsat podpis podpisać formular formulaire formulario formulář formularz scan ocr",
    "document": "word docx google docs writer libreoffice brief letter lettre carta dopis list dokument essay",
    "spreadsheet": "excel xlsx google sheets calc tabelle tabellen kalkulation tableur hoja cálculo tabulka arkusz pivot budget haushalt",
    "presentation": "powerpoint pptx keynote google slides folien diapositives diapositivas snímky slajdy pitch deck",
    "chart": "diagramm graph graphique gráfico graf wykres statistik statistics balkendiagramm tortendiagramm pie karte map",
    "invoice": "rechnung facture factura faktura quote angebot devis presupuesto nabídka oferta zugferd xrechnung e-rechnung factur-x gutschrift ksef peppol e-faktura abo recurring",
    "resume": "cv lebenslauf bewerbung curriculum vitae currículum životopis życiorys job application anschreiben",
    "ebook": "epub kindle book buch livre libro kniha książka roman novel",
    "photo": "photoshop gimp picture image bild bilder foto image imagen obrázek zdjęcie background hintergrund freistellen cutout passport passfoto collage heic filter",
    "design": "canva flyer leaflet folleto leták ulotka poster plakat affiche cartel plakát post instagram facebook story visitenkarte business card carte de visite tarjeta vizitka wizytówka certificate urkunde zertifikat diploma diplom dyplom certificat einladung invitation invitación pozvánka zaproszenie speisekarte menu gutschein voucher ticket kalender calendar banner publisher indesign",
    "drawing": "procreate krita paint painting sketch malen zeichnen skizze dessin peindre dibujar pintar kreslit malovat rysować malować psd",
    "meme": "caption joke witz funny lustig sticker blague chiste vtip",
    "logo": "illustrator inkscape svg vector vektor icon favicon brand marke marque marca značka",
    "color": "colour palette farbe farben farbpalette couleur color colores barva barvy kolor kolory gradient verlauf contrast kontrast hex rgb",
    "font": "schrift schriftart typeface police typographie fuente tipografía písmo czcionka handwriting handschrift glyphs",
    "3d": "stl 3mf obj 3d print printing printer drucker drucken 3d-druck impression imprimante impresión impresora tisk tiskárna druk drukarka slicer cura bambu prusa model modell modèle modelo tinkercad blender meshmixer lithophane mesh",
    "diagram": "visio lucidchart draw.io flowchart flussdiagramm mindmap mind map organigramm organigramme organigrama schéma schemat mermaid",
    "qr-code": "qr wifi wlan barcode vcard",
    "video": "premiere capcut imovie film cut schneiden trim untertitel subtitles sous-titres subtítulos titulky napisy reel tiktok youtube montage",
    "subtitle": "subtitles captions caption srt vtt untertitel sous-titres subtítulos titulky napisy lyrics songtext sync synchron synchronisieren décaler desfasados translate übersetzen traduire traducir přeložit tłumaczyć transcript transkript karaoke closed captions cc",
    "screen-recorder": "loom obs bildschirm aufnehmen aufnahme screencast webcam écran enregistrer pantalla grabar obrazovka nahrávat ekran nagrywanie",
    "animation": "gif animated animiert sticker whatsapp telegram animé animado animovaný animacja after effects",
    "audio": "audacity mp3 podcast sound ton son sonido zvuk dźwięk voice stimme record aufnehmen cut schneiden",
    "music": "garageband song lied beat musik musique música hudba muzyka chanson canción piosenka píseň loops",
    "midi": "piano roll klavier noten notes keyboard",
    "website": "wordpress wix html landing page homepage webseite site web página stránka strona newsletter e-mail css",
    "text": "notepad vscode code editor json xml yaml markdown diff compare vergleichen regex programmieren",
    "hex": "binary binär byte bytes checksum prüfsumme md5 sha",
    "archive": "zip unzip entpacken extract winzip 7zip 7z rar iso tar décompresser descomprimir rozbalit rozpakować password passwort",
}

H = {}
H["en"] = {
    "lead": "Choose a file and see which editors fit. It opens on your own device and is never uploaded.",
    "drop": "or drop them anywhere on this page",
    "one": "Open {name} with", "many": "Open {n} files with",
    "best": "Best fit", "tasks": "Or go straight to the task", "other": "Choose other files",
    "invoice": "If it is an e-invoice", "resume": "If it is a resume", "qr": "Reads a QR code in the picture", "website": "If a website is in it", "diagram": "If it is a diagram",
    "raw": "Hex Studio shows the raw bytes", "inside": "Archive Studio shows the files inside",
    "unknown": "There is no editor for this kind of file yet. Hex Studio can show its raw bytes.",
    "mixed": "No editor opens all of these files together. You can pack them into a ZIP, or choose fewer files.",
    "folder": "A folder can't be opened here. Choose the files inside it instead.",
    "all": "All {n} editors", "search": "Search editors and tasks", "ph": "Search: sign, subtitles, mp4 …", "clear": "Clear search",
    "none": "Nothing found for “{q}”. Try a single word, such as “photo”.", "hits": "{n} results",
    "office": "Documents and office", "design": "Pictures and design", "media": "Video, sound and music", "files": "Websites, text and files",
    "details": "What each editor can do",
}
H["de"] = {
    "lead": "Wähle eine Datei und sieh, welche Editoren dazu passen. Sie wird auf deinem Gerät geöffnet und nie hochgeladen.",
    "drop": "oder irgendwo auf dieser Seite ablegen",
    "one": "{name} öffnen mit", "many": "{n} Dateien öffnen mit",
    "best": "Passt am besten", "tasks": "Oder direkt zur Aufgabe", "other": "Andere Dateien wählen",
    "invoice": "Wenn es eine E-Rechnung ist", "resume": "Wenn es ein Lebenslauf ist", "qr": "Liest einen QR-Code im Bild", "website": "Wenn eine Website darin ist", "diagram": "Wenn es ein Diagramm ist",
    "raw": "Hex Studio zeigt die einzelnen Bytes", "inside": "Archive Studio zeigt die Dateien darin",
    "unknown": "Für diese Art von Datei gibt es noch keinen Editor. Hex Studio kann ihre einzelnen Bytes zeigen.",
    "mixed": "Kein Editor öffnet alle diese Dateien zusammen. Du kannst sie in ein ZIP packen oder weniger Dateien wählen.",
    "folder": "Ein Ordner lässt sich hier nicht öffnen. Wähle stattdessen die Dateien darin.",
    "all": "Alle {n} Editoren", "search": "Editoren und Aufgaben suchen", "ph": "Suche: unterschreiben, Untertitel, mp4 …", "clear": "Suche leeren",
    "none": "Nichts gefunden für „{q}“. Versuche es mit einem einzelnen Wort, zum Beispiel „Foto“.", "hits": "{n} Treffer",
    "office": "Dokumente und Büro", "design": "Bilder und Gestaltung", "media": "Video, Ton und Musik", "files": "Websites, Text und Dateien",
    "details": "Das kann jeder Editor",
}
H["fr"] = {
    "lead": "Choisissez un fichier et voyez quels éditeurs conviennent. Il s'ouvre sur votre appareil et n'est jamais envoyé.",
    "drop": "ou déposez-les n'importe où sur cette page",
    "one": "Ouvrir {name} avec", "many": "Ouvrir {n} fichiers avec",
    "best": "Le plus adapté", "tasks": "Ou aller directement à la tâche", "other": "Choisir d'autres fichiers",
    "invoice": "Si c'est une facture électronique", "resume": "Si c'est un CV", "qr": "Lit un code QR dans l'image", "website": "S'il contient un site web", "diagram": "Si c'est un diagramme",
    "raw": "Hex Studio affiche les octets bruts", "inside": "Archive Studio affiche les fichiers contenus",
    "unknown": "Il n'y a pas encore d'éditeur pour ce type de fichier. Hex Studio peut en afficher les octets bruts.",
    "mixed": "Aucun éditeur n'ouvre tous ces fichiers ensemble. Vous pouvez les regrouper dans un ZIP ou en choisir moins.",
    "folder": "Un dossier ne peut pas être ouvert ici. Choisissez plutôt les fichiers qu'il contient.",
    "all": "Les {n} éditeurs", "search": "Rechercher un éditeur ou une tâche", "ph": "Rechercher : signer, sous-titres, mp4 …", "clear": "Effacer la recherche",
    "none": "Aucun résultat pour « {q} ». Essayez un seul mot, par exemple « photo ».", "hits": "{n} résultats",
    "office": "Documents et bureautique", "design": "Images et design", "media": "Vidéo, son et musique", "files": "Sites web, texte et fichiers",
    "details": "Ce que chaque éditeur sait faire",
}
H["es"] = {
    "lead": "Elige un archivo y mira qué editores sirven. Se abre en tu dispositivo y nunca se sube.",
    "drop": "o suéltalos en cualquier parte de esta página",
    "one": "Abrir {name} con", "many": "Abrir {n} archivos con",
    "best": "El más adecuado", "tasks": "O ve directamente a la tarea", "other": "Elegir otros archivos",
    "invoice": "Si es una factura electrónica", "resume": "Si es un currículum", "qr": "Lee un código QR en la imagen", "website": "Si contiene un sitio web", "diagram": "Si es un diagrama",
    "raw": "Hex Studio muestra los bytes", "inside": "Archive Studio muestra los archivos que contiene",
    "unknown": "Todavía no hay un editor para este tipo de archivo. Hex Studio puede mostrar sus bytes.",
    "mixed": "Ningún editor abre todos estos archivos juntos. Puedes meterlos en un ZIP o elegir menos archivos.",
    "folder": "Aquí no se puede abrir una carpeta. Elige los archivos que contiene.",
    "all": "Los {n} editores", "search": "Buscar editores y tareas", "ph": "Buscar: firmar, subtítulos, mp4 …", "clear": "Borrar la búsqueda",
    "none": "No hay resultados para «{q}». Prueba con una sola palabra, por ejemplo «foto».", "hits": "{n} resultados",
    "office": "Documentos y oficina", "design": "Imágenes y diseño", "media": "Vídeo, sonido y música", "files": "Sitios web, texto y archivos",
    "details": "Qué puede hacer cada editor",
}
H["cs"] = {
    "lead": "Vyberte soubor a uvidíte, které editory se hodí. Otevře se na vašem zařízení a nikam se nenahrává.",
    "drop": "nebo je přetáhněte kamkoli na tuto stránku",
    "one": "Otevřít {name} v", "many": "Otevřít soubory ({n}) v",
    "best": "Nejvhodnější", "tasks": "Nebo rovnou k úkolu", "other": "Vybrat jiné soubory",
    "invoice": "Pokud je to e-faktura", "resume": "Pokud je to životopis", "qr": "Přečte QR kód v obrázku", "website": "Pokud obsahuje web", "diagram": "Pokud je to diagram",
    "raw": "Hex Studio ukáže jednotlivé bajty", "inside": "Archive Studio ukáže soubory uvnitř",
    "unknown": "Pro tento typ souboru zatím nemáme editor. Hex Studio může ukázat jeho jednotlivé bajty.",
    "mixed": "Žádný editor neotevře všechny tyto soubory najednou. Můžete je zabalit do ZIPu nebo vybrat méně souborů.",
    "folder": "Složku zde nelze otevřít. Vyberte místo ní soubory, které obsahuje.",
    "all": "Všechny editory ({n})", "search": "Hledat editory a úkoly", "ph": "Hledat: podepsat, titulky, mp4 …", "clear": "Vymazat hledání",
    "none": "Pro „{q}“ jsme nic nenašli. Zkuste jedno slovo, například „foto“.", "hits": "Výsledky: {n}",
    "office": "Dokumenty a kancelář", "design": "Obrázky a design", "media": "Video, zvuk a hudba", "files": "Weby, text a soubory",
    "details": "Co jednotlivé editory umějí",
}
H["pl"] = {
    "lead": "Wybierz plik i zobacz, które edytory do niego pasują. Otworzy się na Twoim urządzeniu i nigdy nie zostanie wysłany.",
    "drop": "albo upuść je w dowolnym miejscu tej strony",
    "one": "Otwórz {name} w", "many": "Otwórz pliki ({n}) w",
    "best": "Najlepszy wybór", "tasks": "Albo przejdź od razu do zadania", "other": "Wybierz inne pliki",
    "invoice": "Jeśli to e-faktura", "resume": "Jeśli to CV", "qr": "Odczytuje kod QR z obrazu", "website": "Jeśli zawiera stronę WWW", "diagram": "Jeśli to diagram",
    "raw": "Hex Studio pokazuje poszczególne bajty", "inside": "Archive Studio pokazuje pliki w środku",
    "unknown": "Nie ma jeszcze edytora dla tego rodzaju pliku. Hex Studio może pokazać jego poszczególne bajty.",
    "mixed": "Żaden edytor nie otworzy wszystkich tych plików naraz. Możesz spakować je do ZIP-a albo wybrać mniej plików.",
    "folder": "Nie można tu otworzyć folderu. Wybierz pliki, które się w nim znajdują.",
    "all": "Wszystkie edytory ({n})", "search": "Szukaj edytorów i zadań", "ph": "Szukaj: podpisać, napisy, mp4 …", "clear": "Wyczyść wyszukiwanie",
    "none": "Brak wyników dla „{q}”. Spróbuj jednego słowa, na przykład „zdjęcie”.", "hits": "Wyniki: {n}",
    "office": "Dokumenty i biuro", "design": "Obrazy i projektowanie", "media": "Wideo, dźwięk i muzyka", "files": "Strony WWW, tekst i pliki",
    "details": "Co potrafi każdy edytor",
}


def check(langs, app_ids, entry_ids):
    for l in langs:
        assert set(H[l]) == set(H["en"]), (l, set(H[l]) ^ set(H["en"]))
        for k, v in H["en"].items():
            for ph in ("{name}", "{n}", "{q}"):
                assert (ph in v) == (ph in H[l][k]), (l, k, ph)
    grouped = [a for _, ids in GROUPS for a in ids]
    assert sorted(grouped) == sorted(app_ids), ("GROUPS in home.py", set(grouped) ^ set(app_ids))
    assert set(WORDS) == set(app_ids), ("WORDS in home.py", set(WORDS) ^ set(app_ids))
    used = {t for ts in TASKS_FOR.values() for t in ts}
    assert used <= set(entry_ids), used - set(entry_ids)
