#!/usr/bin/env python3
"""Source of E-book Studio's translation tables. Run it to regenerate js/i18n-<lang>.js.

  python3 tests/i18n_src.py

One line per text: English | de | fr | es | cs | pl. German uses the informal "du".
"""
from pathlib import Path
import json

LANGS = ["de", "fr", "es", "cs", "pl"]
TABLE = r"""
# Shared with the other apps
Close|Schließen|Fermer|Cerrar|Zavřít|Zamknij
Save changes?|Änderungen speichern?|Enregistrer les modifications ?|¿Guardar los cambios?|Uložit změny?|Zapisać zmiany?
Do you want to save the changes to "{name}" before closing?|Möchtest du die Änderungen an „{name}“ vor dem Schließen speichern?|Voulez-vous enregistrer les modifications de « {name} » avant de fermer ?|¿Quieres guardar los cambios en «{name}» antes de cerrar?|Chcete před zavřením uložit změny v „{name}“?|Czy zapisać zmiany w „{name}” przed zamknięciem?
Don't save|Nicht speichern|Ne pas enregistrer|No guardar|Neukládat|Nie zapisuj
Cancel|Abbrechen|Annuler|Cancelar|Zrušit|Anuluj
Save|Speichern|Enregistrer|Guardar|Uložit|Zapisz
Opening…|Wird geöffnet…|Ouverture…|Abriendo…|Otevírání…|Otwieranie…
"{name}" could not be opened. The file may be damaged.|„{name}“ konnte nicht geöffnet werden. Die Datei ist eventuell beschädigt.|Impossible d'ouvrir « {name} ». Le fichier est peut-être endommagé.|No se pudo abrir «{name}». Puede que el archivo esté dañado.|„{name}“ nelze otevřít. Soubor může být poškozený.|Nie można otworzyć „{name}”. Plik może być uszkodzony.
Saving…|Wird gespeichert …|Enregistrement…|Guardando…|Ukládá se…|Zapisywanie…
Saved|Gespeichert|Enregistré|Guardado|Uloženo|Zapisano
Saved as {name}|Gespeichert als {name}|Enregistré sous {name}|Guardado como {name}|Uloženo jako {name}|Zapisano jako {name}
Undo|Rückgängig|Annuler|Deshacer|Zpět|Cofnij
Untitled|Unbenannt|Sans titre|Sin título|Bez názvu|Bez tytułu
Add page|Seite hinzufügen|Ajouter une page|Añadir página|Přidat stránku|Dodaj stronę
Rename page|Seite umbenennen|Renommer la page|Cambiar nombre de la página|Přejmenovat stránku|Zmień nazwę strony
Move page|Seite verschieben|Déplacer la page|Mover página|Přesunout stránku|Przesuń stronę
Delete page|Seite löschen|Supprimer la page|Eliminar página|Smazat stránku|Usuń stronę
Duplicate page|Seite duplizieren|Dupliquer la page|Duplicar página|Duplikovat stránku|Duplikuj stronę
New page|Neue Seite|Nouvelle page|Nueva página|Nová stránka|Nowa strona
Rename|Umbenennen|Renommer|Cambiar nombre|Přejmenovat|Zmień nazwę
Duplicate|Duplizieren|Dupliquer|Duplicar|Duplikovat|Duplikuj
Move up|Nach oben|Monter|Subir|Posunout nahoru|Przesuń w górę
Move down|Nach unten|Descendre|Bajar|Posunout dolů|Przesuń w dół
Delete|Löschen|Supprimer|Eliminar|Smazat|Usuń
Delete file|Datei löschen|Supprimer le fichier|Eliminar archivo|Smazat soubor|Usuń plik
Undo: {what}|Rückgängig: {what}|Annulé : {what}|Deshecho: {what}|Zpět: {what}|Cofnięto: {what}
Redo: {what}|Wiederholt: {what}|Rétabli : {what}|Rehecho: {what}|Znovu: {what}|Ponowiono: {what}
Left|Links|Gauche|Izquierda|Vlevo|Lewo
Centre|Zentriert|Centré|Centrado|Na střed|Do środka
Right|Rechts|Droite|Derecha|Vpravo|Prawo
Justify|Blocksatz|Justifié|Justificado|Do bloku|Wyjustuj
Markdown|Markdown|Markdown|Markdown|Markdown|Markdown
Word document (DOCX)|Word-Dokument (DOCX)|Document Word (DOCX)|Documento de Word (DOCX)|Dokument Word (DOCX)|Dokument Word (DOCX)
To print, to share or for editors and proofreaders|Zum Drucken, Weitergeben oder fürs Lektorat|Pour imprimer, partager ou faire relire|Para imprimir, compartir o enviar a corrección|K tisku, sdílení nebo pro redaktory a korektory|Do druku, udostępniania lub dla redakcji i korekty
Table…|Tabelle…|Tableau…|Tabla…|Tabulka…|Tabela…
File|Datei|Fichier|Archivo|Soubor|Plik
Open…|Öffnen…|Ouvrir…|Abrir…|Otevřít…|Otwórz…
Save as…|Speichern unter…|Enregistrer sous…|Guardar como…|Uložit jako…|Zapisz jako…
Export…|Exportieren…|Exporter…|Exportar…|Exportovat…|Eksportuj…
Edit|Bearbeiten|Édition|Editar|Úpravy|Edycja
Redo|Wiederholen|Rétablir|Rehacer|Znovu|Ponów
Clear formatting|Formatierung entfernen|Effacer la mise en forme|Quitar formato|Vymazat formátování|Wyczyść formatowanie
Language|Sprache|Langue|Idioma|Jazyk|Język
View|Ansicht|Affichage|Ver|Zobrazení|Widok
Code|Code|Code|Código|Kód|Kod
Next page|Nächste Seite|Page suivante|Página siguiente|Další stránka|Następna strona
Previous page|Vorherige Seite|Page précédente|Página anterior|Předchozí stránka|Poprzednia strona
Zoom in|Vergrößern|Zoom avant|Acercar|Přiblížit|Powiększ
Zoom out|Verkleinern|Zoom arrière|Alejar|Oddálit|Pomniejsz
Actual size|Originalgröße|Taille réelle|Tamaño real|Skutečná velikost|Rzeczywisty rozmiar
Sidebar|Seitenleiste|Barre latérale|Barra lateral|Postranní panel|Panel boczny
Properties panel|Eigenschaften|Panneau des propriétés|Panel de propiedades|Panel vlastností|Panel właściwości
Theme|Design|Thème|Tema|Motiv|Motyw
Light|Hell|Clair|Claro|Světlý|Jasny
Dark|Dunkel|Sombre|Oscuro|Tmavý|Ciemny
Same as system|Wie das System|Comme le système|Igual que el sistema|Podle systému|Jak w systemie
Full screen|Vollbild|Plein écran|Pantalla completa|Celá obrazovka|Pełny ekran
Insert|Einfügen|Insertion|Insertar|Vložit|Wstaw
Format|Format|Format|Formato|Formát|Format
Alignment|Ausrichtung|Alignement|Alineación|Zarovnání|Wyrównanie
Bold|Fett|Gras|Negrita|Tučné|Pogrubienie
Italic|Kursiv|Italique|Cursiva|Kurzíva|Kursywa
Underline|Unterstreichen|Souligner|Subrayar|Podtržení|Podkreślenie
Strikethrough|Durchgestrichen|Barré|Tachado|Přeškrtnutí|Przekreślenie
Bulleted list|Aufzählung|Liste à puces|Lista con viñetas|Seznam s odrážkami|Lista punktowana
Table|Tabelle|Tableau|Tabla|Tabulka|Tabela
Help|Hilfe|Aide|Ayuda|Nápověda|Pomoc
Keyboard shortcuts|Tastenkürzel|Raccourcis clavier|Atajos de teclado|Klávesové zkratky|Skróty klawiaturowe
Imprint|Impressum|Mentions légales|Aviso legal|Tiráž|Nota prawna
Privacy|Datenschutz|Confidentialité|Privacidad|Ochrana soukromí|Prywatność
Menu|Menü|Menu|Menú|Nabídka|Menu
Open|Öffnen|Ouvrir|Abrir|Otevřít|Otwórz
Paragraph|Absatz|Paragraphe|Párrafo|Odstavec|Akapit
Link|Link|Lien|Enlace|Odkaz|Link
Preview|Vorschau|Aperçu|Vista previa|Náhled|Podgląd
Replace…|Ersetzen…|Remplacer…|Reemplazar…|Nahradit…|Zastąp…
Cut|Ausschneiden|Couper|Cortar|Vyjmout|Wytnij
Copy|Kopieren|Copier|Copiar|Kopírovat|Kopiuj
Paste|Einfügen|Coller|Pegar|Vložit|Wklej
Your files are processed on this computer and are never uploaded.|Deine Dateien werden auf diesem Computer verarbeitet und nie hochgeladen.|Vos fichiers sont traités sur cet ordinateur et ne sont jamais envoyés.|Tus archivos se procesan en este equipo y nunca se suben.|Vaše soubory se zpracovávají v tomto počítači a nikdy se nenahrávají.|Twoje pliki są przetwarzane na tym komputerze i nigdy nie są wysyłane.
Offline · private|Offline · privat|Hors ligne · privé|Sin conexión · privado|Offline · soukromé|Offline · prywatnie
{n} words|{n} Wörter|{n} mots|{n} palabras|Slova: {n}|Słowa: {n}
Light mode|Heller Modus|Mode clair|Modo claro|Světlý režim|Tryb jasny
Dark mode|Dunkler Modus|Mode sombre|Modo oscuro|Tmavý režim|Tryb ciemny
Save as|Speichern unter|Enregistrer sous|Guardar como|Uložit jako|Zapisz jako
Export|Exportieren|Exporter|Exportar|Exportovat|Eksportuj
Text|Text|Texte|Texto|Text|Tekst
Heading|Überschrift|Titre|Encabezado|Nadpis|Nagłówek
This file is no longer available. Open it again from your computer.|Diese Datei ist nicht mehr verfügbar. Öffne sie erneut von deinem Computer.|Ce fichier n'est plus disponible. Rouvrez-le depuis votre ordinateur.|Este archivo ya no está disponible. Vuelve a abrirlo desde tu equipo.|Tento soubor už není k dispozici. Otevřete ho znovu z počítače.|Ten plik nie jest już dostępny. Otwórz go ponownie z komputera.
Clear list|Liste leeren|Vider la liste|Vaciar la lista|Vymazat seznam|Wyczyść listę
Remove from list|Aus der Liste entfernen|Retirer de la liste|Quitar de la lista|Odebrat ze seznamu|Usuń z listy
Files|Dateien|Fichiers|Archivos|Soubory|Pliki
Enter|Eingabe|Entrée|Intro|Enter|Enter
DM Serif Display|DM Serif Display|DM Serif Display|DM Serif Display|DM Serif Display|DM Serif Display
Bebas Neue|Bebas Neue|Bebas Neue|Bebas Neue|Bebas Neue|Bebas Neue
Poppins|Poppins|Poppins|Poppins|Poppins|Poppins
IBM Plex Sans|IBM Plex Sans|IBM Plex Sans|IBM Plex Sans|IBM Plex Sans|IBM Plex Sans
Shapes|Formen|Formes|Formas|Tvary|Kształty
Minimal|Minimal|Minimal|Minimalista|Minimalistická|Minimalistyczny
Title|Titel|Titre|Título|Název|Tytuł
Author|Autor|Auteur|Autor|Autor|Autor
Letter|Letter (US)|Letter (US)|Carta (EE. UU.)|Letter (USA)|Letter (USA)
Quote|Zitat|Citation|Cita|Citát|Cytat
Design|Design|Design|Diseño|Vzhled|Wygląd
Characters|Zeichen|Caractères|Caracteres|Znaky|Znaki
Text colour|Textfarbe|Couleur du texte|Color del texto|Barva textu|Kolor tekstu
This page|Diese Seite|Cette page|Esta página|Tato stránka|Ta strona
Layout|Layout|Mise en page|Diseño|Rozvržení|Układ
Position|Position|Position|Posición|Umístění|Położenie
Width|Breite|Largeur|Ancho|Šířka|Szerokość
Fonts|Schriften|Polices|Fuentes|Písma|Czcionki
Headings|Überschriften|Titres|Encabezados|Nadpisy|Nagłówki
Paragraphs|Absätze|Paragraphes|Párrafos|Odstavce|Akapity
Space|Leertaste|Espace|Espacio|Mezerník|Spacja
Line spacing|Zeilenabstand|Interligne|Interlineado|Řádkování|Interlinia
Accent colour|Akzentfarbe|Couleur d’accent|Color de acento|Barva zvýraznění|Kolor akcentu
Line|Linie|Ligne|Línea|Čára|Linia
Name|Name|Nom|Nombre|Název|Nazwa
Remove|Entfernen|Retirer|Quitar|Odebrat|Usuń
Subtitle|Untertitel|Sous-titre|Subtítulo|Podtitul|Podtytuł
Description|Beschreibung|Description|Descripción|Popis|Opis
Keywords|Stichwörter|Mots-clés|Palabras clave|Klíčová slova|Słowa kluczowe
Series|Reihe|Série|Serie|Řada|Seria
Automatic|Automatisch|Automatique|Automático|Automaticky|Automatycznie
Statistics|Statistik|Statistiques|Estadísticas|Statistika|Statystyka
Words|Wörter|Mots|Palabras|Slova|Słowa
Tablet|Tablet|Tablette|Tableta|Tablet|Tablet
Smaller text|Kleinerer Text|Texte plus petit|Texto más pequeño|Menší text|Mniejszy tekst
Larger text|Größerer Text|Texte plus grand|Texto más grande|Větší text|Większy tekst
White|Weiß|Blanc|Blanco|Bílá|Biały
Sepia|Sepia|Sépia|Sepia|Sépie|Sepia
Home|Pos1|Début|Inicio|Home|Home
End|Ende|Fin|Fin|End|End
Pages|Seiten|Pages|Páginas|Stránky|Strony
Search|Suchen|Rechercher|Buscar|Hledat|Szukaj
More|Mehr|Plus|Más|Více|Więcej
Escape|Esc|Échap|Esc|Esc|Esc
Backspace|Rücktaste|Retour arrière|Retroceso|Backspace|Backspace
Edit entry|Eintrag bearbeiten|Modifier l’entrée|Editar entrada|Upravit položku|Edytuj wpis
Replace with|Ersetzen durch|Remplacer par|Reemplazar por|Nahradit čím|Zamień na
Match case|Groß-/Kleinschreibung beachten|Respecter la casse|Distinguir mayúsculas|Rozlišovat velikost písmen|Uwzględniaj wielkość liter
Whole words|Ganze Wörter|Mots entiers|Palabras completas|Celá slova|Całe wyrazy
Replace|Ersetzen|Remplacer|Reemplazar|Nahradit|Zamień
Replace all|Alle ersetzen|Tout remplacer|Reemplazar todo|Nahradit vše|Zamień wszystko
Previous match|Vorheriger Treffer|Résultat précédent|Coincidencia anterior|Předchozí shoda|Poprzedni wynik
Next match|Nächster Treffer|Résultat suivant|Siguiente coincidencia|Další shoda|Następny wynik
{n} matches|{n} Treffer|{n} résultats|{n} coincidencias|Shody: {n}|Dopasowania: {n}
No matches|Keine Treffer|Aucun résultat|Sin coincidencias|Žádné shody|Brak dopasowań
Classic|Klassisch|Classique|Clásica|Klasická|Klasyczny
Modern|Modern|Moderne|Moderna|Moderní|Nowoczesny
Elegant|Elegant|Élégant|Elegante|Elegantní|Elegancki
Source Serif 4|Source Serif 4|Source Serif 4|Source Serif 4|Source Serif 4|Source Serif 4
Create|Erstellen|Créer|Crear|Vytvořit|Utwórz
Import|Importieren|Importer|Importar|Importovat|Importuj
Font|Schrift|Police|Fuente|Písmo|Czcionka
Background|Hintergrund|Arrière-plan|Fondo|Pozadí|Tło
This picture could not be read.|Dieses Bild konnte nicht gelesen werden.|Impossible de lire cette image.|No se pudo leer esta imagen.|Tento obrázek nelze přečíst.|Nie można odczytać tego obrazu.
Exporting…|Wird exportiert…|Exportation…|Exportando…|Exportování…|Eksportowanie…
Export failed: {msg}|Export fehlgeschlagen: {msg}|Échec de l’export : {msg}|Error al exportar: {msg}|Export se nezdařil: {msg}|Eksport nie powiódł się: {msg}
Show|Einblenden|Afficher|Mostrar|Zobrazit|Pokaż
Page numbers|Seitenzahlen|Numéros de page|Números de página|Čísla stránek|Numery stron
Page size|Seitengröße|Taille de page|Tamaño de página|Velikost stránky|Rozmiar strony
Continue|Weiter|Continuer|Continuar|Pokračovat|Dalej
Apply|Anwenden|Appliquer|Aplicar|Použít|Zastosuj
Balanced|Ausgewogen|Équilibrée|Equilibrado|Vyvážené|Zrównoważone
Strong|Stark|Forte|Fuerte|Silné|Mocne
Web address|Webadresse|Adresse web|Dirección web|Webová adresa|Adres strony
Remove link|Link entfernen|Supprimer le lien|Quitar enlace|Odstranit odkaz|Usuń link
Insert table|Tabelle einfügen|Insérer un tableau|Insertar tabla|Vložit tabulku|Wstaw tabelę
Columns|Spalten|Colonnes|Columnas|Sloupce|Kolumny
Page|Seite|Page|Página|Stránka|Strona
Move text|Text verschieben|Déplacer le texte|Mover texto|Přesunout text|Przenieś tekst
Typing|Eingabe|Saisie|Escritura|Psaní|Pisanie
Outdent|Ausrücken|Désindenter|Reducir sangría|Zrušit odsazení|Zmniejsz wcięcie
Home key|Pos1|Début|Inicio|Home|Home
End key|Ende|Fin|Fin|End|End
Ctrl|Strg|Ctrl|Ctrl|Ctrl|Ctrl
Del|Entf|Suppr|Supr|Del|Del
Shift|Umschalt|Maj|Mayús|Shift|Shift
Custom colour|Eigene Farbe|Couleur personnalisée|Color personalizado|Vlastní barva|Własny kolor
No colour|Keine Farbe|Aucune couleur|Sin color|Bez barvy|Bez koloru
OK|OK|OK|Aceptar|OK|OK
# E-book Studio
New e-book|Neues E-Book|Nouvel e-book|Nuevo libro electrónico|Nová e-kniha|Nowy e-book
New e-book…|Neues E-Book…|Nouvel e-book…|Nuevo libro electrónico…|Nová e-kniha…|Nowy e-book…
"{name}" is protected by DRM. Protected e-books cannot be opened or edited.|„{name}“ ist mit DRM geschützt. Geschützte E-Books lassen sich nicht öffnen oder bearbeiten.|« {name} » est protégé par DRM. Les e-books protégés ne peuvent être ni ouverts ni modifiés.|«{name}» está protegido con DRM. Los libros protegidos no se pueden abrir ni editar.|„{name}“ je chráněna DRM. Chráněné e-knihy nelze otevřít ani upravovat.|Plik „{name}” jest chroniony przez DRM. Chronionych e-booków nie można otwierać ani edytować.
"{name}" is not a complete EPUB file. The book description is missing.|„{name}“ ist keine vollständige EPUB-Datei. Die Buchbeschreibung fehlt.|« {name} » n’est pas un fichier EPUB complet. La description du livre est absente.|«{name}» no es un archivo EPUB completo. Falta la descripción del libro.|„{name}“ není úplný soubor EPUB. Chybí popis knihy.|Plik „{name}” nie jest kompletnym plikiem EPUB. Brakuje opisu książki.
Kindle files cannot be opened. Open the EPUB version of the book instead.|Kindle-Dateien lassen sich nicht öffnen. Öffne stattdessen die EPUB-Version des Buchs.|Les fichiers Kindle ne peuvent pas être ouverts. Ouvrez plutôt la version EPUB du livre.|Los archivos de Kindle no se pueden abrir. Abre la versión EPUB del libro.|Soubory Kindle nelze otevřít. Otevřete místo nich verzi EPUB.|Plików Kindle nie można otworzyć. Otwórz wersję EPUB książki.
"{name}" is not an e-book or a manuscript.|„{name}“ ist kein E-Book und kein Manuskript.|« {name} » n’est ni un e-book ni un manuscrit.|«{name}» no es un libro electrónico ni un manuscrito.|„{name}“ není e-kniha ani rukopis.|Plik „{name}” nie jest e-bookiem ani manuskryptem.
Create or open a book first, then add pictures.|Erstelle oder öffne zuerst ein Buch und füge dann Bilder hinzu.|Créez ou ouvrez d’abord un livre, puis ajoutez des images.|Crea o abre primero un libro y luego añade imágenes.|Nejprve vytvořte nebo otevřete knihu a pak přidejte obrázky.|Najpierw utwórz lub otwórz książkę, a potem dodaj obrazy.
E-books and manuscripts|E-Books und Manuskripte|E-books et manuscrits|Libros electrónicos y manuscritos|E-knihy a rukopisy|E-booki i manuskrypty
The book could not be saved: {msg}|Das Buch konnte nicht gespeichert werden: {msg}|Le livre n’a pas pu être enregistré : {msg}|No se pudo guardar el libro: {msg}|Knihu se nepodařilo uložit: {msg}|Nie udało się zapisać książki: {msg}
Add pictures|Bilder hinzufügen|Ajouter des images|Añadir imágenes|Přidat obrázky|Dodaj obrazy
Add pictures…|Bilder hinzufügen…|Ajouter des images…|Añadir imágenes…|Přidat obrázky…|Dodaj obrazy…
A book needs at least one page.|Ein Buch braucht mindestens eine Seite.|Un livre a besoin d’au moins une page.|Un libro necesita al menos una página.|Kniha potřebuje alespoň jednu stránku.|Książka musi mieć co najmniej jedną stronę.
"{name}" deleted|„{name}“ gelöscht|« {name} » supprimé|«{name}» eliminado|„{name}“ odstraněno|Usunięto „{name}”
Put the cursor where the new page should begin.|Setze den Cursor dorthin, wo die neue Seite beginnen soll.|Placez le curseur là où la nouvelle page doit commencer.|Coloca el cursor donde debe empezar la nueva página.|Umístěte kurzor tam, kde má začít nová stránka.|Ustaw kursor tam, gdzie ma się zacząć nowa strona.
Split page|Seite teilen|Diviser la page|Dividir página|Rozdělit stránku|Podziel stronę
Merge pages|Seiten verbinden|Fusionner les pages|Unir páginas|Sloučit stránky|Połącz strony
Design cover…|Cover gestalten…|Créer la couverture…|Diseñar portada…|Navrhnout obálku…|Zaprojektuj okładkę…
Design cover|Cover gestalten|Créer la couverture|Diseñar portada|Navrhnout obálku|Zaprojektuj okładkę
New chapter after this|Neues Kapitel danach|Nouveau chapitre après celui-ci|Nuevo capítulo después de este|Nová kapitola za touto|Nowy rozdział po tym
Merge with the page above|Mit der Seite darüber verbinden|Fusionner avec la page précédente|Unir con la página anterior|Sloučit s předchozí stránkou|Połącz z poprzednią stroną
Show in the contents|Im Inhaltsverzeichnis zeigen|Afficher dans la table des matières|Mostrar en el índice|Zobrazit v obsahu|Pokaż w spisie treści
Cover|Cover|Couverture|Portada|Obálka|Okładka
This picture is now the cover.|Dieses Bild ist jetzt das Cover.|Cette image est maintenant la couverture.|Esta imagen es ahora la portada.|Tento obrázek je nyní obálkou.|Ten obraz jest teraz okładką.
Replace picture|Bild ersetzen|Remplacer l’image|Sustituir imagen|Nahradit obrázek|Zastąp obraz
"{name}" is used in the book. The places that use it will stay empty.|„{name}“ wird im Buch verwendet. Diese Stellen bleiben dann leer.|« {name} » est utilisé dans le livre. Les endroits concernés resteront vides.|«{name}» se usa en el libro. Los lugares donde aparece quedarán vacíos.|„{name}“ se v knize používá. Tato místa zůstanou prázdná.|Plik „{name}” jest używany w książce. Te miejsca pozostaną puste.
This is not a font that e-readers can use.|Diese Schrift können E-Reader nicht verwenden.|Cette police ne peut pas être utilisée par les liseuses.|Los lectores electrónicos no pueden usar esta fuente.|Toto písmo čtečky neumějí použít.|Czytniki nie obsługują tej czcionki.
Add font|Schrift hinzufügen|Ajouter une police|Añadir fuente|Přidat písmo|Dodaj czcionkę
Font added. Make sure its licence allows use in e-books.|Schrift hinzugefügt. Prüfe, ob ihre Lizenz die Nutzung in E-Books erlaubt.|Police ajoutée. Vérifiez que sa licence autorise l’utilisation dans les e-books.|Fuente añadida. Comprueba que su licencia permita el uso en libros electrónicos.|Písmo přidáno. Ověřte, že licence dovoluje použití v e-knihách.|Dodano czcionkę. Sprawdź, czy licencja pozwala na użycie w e-bookach.
As the design says|Wie im Design|Selon le design|Según el diseño|Podle vzhledu|Zgodnie z projektem
Insert table…|Tabelle einfügen…|Insérer un tableau…|Insertar tabla…|Vložit tabulku…|Wstaw tabelę…
Insert row above|Zeile darüber einfügen|Insérer une ligne au-dessus|Insertar fila encima|Vložit řádek nad|Wstaw wiersz powyżej
Insert row below|Zeile darunter einfügen|Insérer une ligne en dessous|Insertar fila debajo|Vložit řádek pod|Wstaw wiersz poniżej
Insert column left|Spalte links einfügen|Insérer une colonne à gauche|Insertar columna a la izquierda|Vložit sloupec vlevo|Wstaw kolumnę z lewej
Insert column right|Spalte rechts einfügen|Insérer une colonne à droite|Insertar columna a la derecha|Vložit sloupec vpravo|Wstaw kolumnę z prawej
Delete row|Zeile löschen|Supprimer la ligne|Eliminar fila|Odstranit řádek|Usuń wiersz
Delete column|Spalte löschen|Supprimer la colonne|Eliminar columna|Odstranit sloupec|Usuń kolumnę
Delete table|Tabelle löschen|Supprimer le tableau|Eliminar tabla|Odstranit tabulku|Usuń tabelę
EPUB e-book|EPUB-E-Book|E-book EPUB|Libro EPUB|E-kniha EPUB|E-book EPUB
One web page (HTML)|Eine Webseite (HTML)|Une page web (HTML)|Una página web (HTML)|Jedna webová stránka (HTML)|Jedna strona WWW (HTML)
Plain text|Nur Text|Texte brut|Texto sin formato|Prostý text|Zwykły tekst
Cover picture (JPG)|Coverbild (JPG)|Image de couverture (JPG)|Imagen de portada (JPG)|Obrázek obálky (JPG)|Obraz okładki (JPG)
Page size and print options…|Seitengröße und Druckoptionen…|Format de page et options d’impression…|Tamaño de página y opciones de impresión…|Velikost stránky a možnosti tisku…|Rozmiar strony i opcje druku…
Picture…|Bild…|Image…|Imagen…|Obrázek…|Obraz…
Link…|Link…|Lien…|Enlace…|Odkaz…|Link…
Footnote|Fußnote|Note de bas de page|Nota al pie|Poznámka pod čarou|Przypis
Scene break|Szenenwechsel|Changement de scène|Cambio de escena|Předěl scény|Przerwa między scenami
Page break|Seitenumbruch|Saut de page|Salto de página|Konec stránky|Podział strony
Special character…|Sonderzeichen…|Caractère spécial…|Carácter especial…|Speciální znak…|Znak specjalny…
Import manuscript…|Manuskript importieren…|Importer un manuscrit…|Importar manuscrito…|Importovat rukopis…|Importuj manuskrypt…
Import manuscript|Manuskript importieren|Importer un manuscrit|Importar manuscrito|Importovat rukopis|Importuj manuskrypt
Find and replace|Suchen und ersetzen|Rechercher et remplacer|Buscar y reemplazar|Najít a nahradit|Znajdź i zamień
Write|Schreiben|Écrire|Escribir|Psát|Pisanie
Reading preview|Lesevorschau|Aperçu de lecture|Vista de lectura|Náhled čtení|Podgląd czytania
Paragraph style|Absatzformat|Style de paragraphe|Estilo de párrafo|Styl odstavce|Styl akapitu
Small caps|Kapitälchen|Petites capitales|Versalitas|Kapitálky|Kapitaliki
Numbered list|Nummerierte Liste|Liste numérotée|Lista numerada|Číslovaný seznam|Lista numerowana
Book|Buch|Livre|Libro|Kniha|Książka
New chapter|Neues Kapitel|Nouveau chapitre|Nuevo capítulo|Nová kapitola|Nowy rozdział
Split page at the cursor|Seite am Cursor teilen|Diviser la page au curseur|Dividir la página en el cursor|Rozdělit stránku u kurzoru|Podziel stronę w miejscu kursora
Title, author and details|Titel, Autor und Details|Titre, auteur et détails|Título, autor y detalles|Název, autor a podrobnosti|Tytuł, autor i szczegóły
Table of contents|Inhaltsverzeichnis|Table des matières|Índice|Obsah|Spis treści
Book design|Buchdesign|Design du livre|Diseño del libro|Vzhled knihy|Wygląd książki
Own styles (CSS)|Eigene Stile (CSS)|Styles personnels (CSS)|Estilos propios (CSS)|Vlastní styly (CSS)|Własne style (CSS)
Check book…|Buch prüfen…|Vérifier le livre…|Revisar libro…|Zkontrolovat knihu…|Sprawdź książkę…
Check book|Buch prüfen|Vérifier le livre|Revisar libro|Zkontrolovat knihu|Sprawdź książkę
Picture descriptions…|Bildbeschreibungen…|Descriptions des images…|Descripciones de imágenes…|Popisy obrázků…|Opisy obrazów…
Picture descriptions|Bildbeschreibungen|Descriptions des images|Descripciones de imágenes|Popisy obrázků|Opisy obrazów
Make pictures smaller…|Bilder verkleinern…|Réduire les images…|Reducir imágenes…|Zmenšit obrázky…|Zmniejsz obrazy…
Make pictures smaller|Bilder verkleinern|Réduire les images|Reducir imágenes|Zmenšit obrázky|Zmniejsz obrazy
About E-book Studio|Über E-book Studio|À propos d’E-book Studio|Acerca de E-book Studio|O aplikaci E-book Studio|O E-book Studio
Insert picture|Bild einfügen|Insérer une image|Insertar imagen|Vložit obrázek|Wstaw obraz
Write and edit|Schreiben und bearbeiten|Écrire et modifier|Escribir y editar|Psát a upravovat|Pisz i edytuj
Edit the markup|Quelltext bearbeiten|Modifier le code source|Editar el código|Upravit zdrojový kód|Edytuj kod źródłowy
See the book as on an e-reader|Das Buch wie auf einem E-Reader ansehen|Voir le livre comme sur une liseuse|Ver el libro como en un lector electrónico|Zobrazit knihu jako ve čtečce|Zobacz książkę jak na czytniku
The target of this link does not exist.|Das Ziel dieses Links gibt es nicht.|La cible de ce lien n’existe pas.|El destino de este enlace no existe.|Cíl tohoto odkazu neexistuje.|Cel tego linku nie istnieje.
Use as cover|Als Cover verwenden|Utiliser comme couverture|Usar como portada|Použít jako obálku|Użyj jako okładki
Open link|Link öffnen|Ouvrir le lien|Abrir enlace|Otevřít odkaz|Otwórz link
Edit link…|Link bearbeiten…|Modifier le lien…|Editar enlace…|Upravit odkaz…|Edytuj link…
Your browser only allows pasting with {key}.|Dein Browser erlaubt das Einfügen nur mit {key}.|Votre navigateur n’autorise le collage qu’avec {key}.|Tu navegador solo permite pegar con {key}.|Váš prohlížeč dovoluje vkládání jen pomocí {key}.|Twoja przeglądarka pozwala wklejać tylko skrótem {key}.
{n} words in the book|{n} Wörter im Buch|{n} mots dans le livre|{n} palabras en el libro|{n} slov v knize|{n} słów w książce
Page {n} of {m}|Seite {n} von {m}|Page {n} sur {m}|Página {n} de {m}|Stránka {n} z {m}|Strona {n} z {m}
Chapter title|Kapiteltitel|Titre de chapitre|Título de capítulo|Název kapitoly|Tytuł rozdziału
Subheading|Zwischenüberschrift|Sous-titre de section|Subsección|Podnadpis|Śródtytuł
An e-book editor that runs entirely in your browser. Your books are opened, edited and saved on this computer and are never uploaded anywhere.|Ein E-Book-Editor, der vollständig in deinem Browser läuft. Deine Bücher werden auf diesem Computer geöffnet, bearbeitet und gespeichert und nie hochgeladen.|Un éditeur d’e-books qui fonctionne entièrement dans votre navigateur. Vos livres sont ouverts, modifiés et enregistrés sur cet ordinateur et ne sont jamais envoyés.|Un editor de libros electrónicos que funciona por completo en tu navegador. Tus libros se abren, editan y guardan en este ordenador y nunca se suben.|Editor e-knih, který běží celý ve vašem prohlížeči. Knihy se otevírají, upravují a ukládají v tomto počítači a nikam se neodesílají.|Edytor e-booków, który działa w całości w przeglądarce. Książki są otwierane, edytowane i zapisywane na tym komputerze i nigdy nie są nigdzie wysyłane.
It reads EPUB 2 and EPUB 3 and writes EPUB 3 files that also open on older e-readers.|Es liest EPUB 2 und EPUB 3 und schreibt EPUB-3-Dateien, die sich auch auf älteren E-Readern öffnen lassen.|Il lit les formats EPUB 2 et EPUB 3 et écrit des fichiers EPUB 3 qui s’ouvrent aussi sur les anciennes liseuses.|Lee EPUB 2 y EPUB 3 y guarda archivos EPUB 3 que también se abren en lectores antiguos.|Čte EPUB 2 i EPUB 3 a ukládá soubory EPUB 3, které otevřou i starší čtečky.|Czyta EPUB 2 i EPUB 3, a zapisuje pliki EPUB 3, które otwierają też starsze czytniki.
Built with fflate, marked and the fonts Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins and Great Vibes. Works offline once loaded.|Erstellt mit fflate, marked und den Schriften Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins und Great Vibes. Funktioniert nach dem ersten Laden offline.|Réalisé avec fflate, marked et les polices Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins et Great Vibes. Fonctionne hors ligne après le premier chargement.|Hecho con fflate, marked y las fuentes Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins y Great Vibes. Funciona sin conexión una vez cargado.|Vytvořeno s fflate, marked a písmy Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins a Great Vibes. Po načtení funguje i offline.|Zbudowano z użyciem fflate, marked i czcionek Source Serif, IBM Plex Sans, Abril Fatface, Bebas Neue, DM Serif Display, Poppins i Great Vibes. Po wczytaniu działa offline.
Write, edit and publish EPUB e-books. Everything happens on your computer; nothing is uploaded.|EPUB-E-Books schreiben, bearbeiten und veröffentlichen. Alles passiert auf deinem Computer, nichts wird hochgeladen.|Écrivez, modifiez et publiez des e-books EPUB. Tout se passe sur votre ordinateur, rien n’est envoyé.|Escribe, edita y publica libros EPUB. Todo ocurre en tu ordenador; no se sube nada.|Pište, upravujte a publikujte e-knihy EPUB. Vše probíhá ve vašem počítači, nic se neodesílá.|Pisz, edytuj i publikuj e-booki EPUB. Wszystko dzieje się na Twoim komputerze, nic nie jest wysyłane.
Drop an EPUB, Word, Markdown or text file here|Zieh eine EPUB-, Word-, Markdown- oder Textdatei hierher|Déposez ici un fichier EPUB, Word, Markdown ou texte|Suelta aquí un archivo EPUB, Word, Markdown o de texto|Přetáhněte sem soubor EPUB, Word, Markdown nebo textový soubor|Upuść tu plik EPUB, Word, Markdown lub tekstowy
or|oder|ou|o|nebo|lub
Not saved yet|Noch nicht gespeichert|Pas encore enregistré|Aún sin guardar|Zatím neuloženo|Jeszcze niezapisane
These books were open when the window closed. Nothing is lost.|Diese Bücher waren offen, als das Fenster geschlossen wurde. Nichts ist verloren.|Ces livres étaient ouverts à la fermeture de la fenêtre. Rien n’est perdu.|Estos libros estaban abiertos cuando se cerró la ventana. No se ha perdido nada.|Tyto knihy byly otevřené, když se okno zavřelo. Nic se neztratilo.|Te książki były otwarte, gdy okno zostało zamknięte. Nic nie przepadło.
Discard|Verwerfen|Abandonner|Descartar|Zahodit|Odrzuć
Discard draft|Entwurf verwerfen|Abandonner le brouillon|Descartar borrador|Zahodit koncept|Odrzuć szkic
Delete the unsaved version of "{name}"?|Die nicht gespeicherte Version von „{name}“ löschen?|Supprimer la version non enregistrée de « {name} » ?|¿Eliminar la versión sin guardar de «{name}»?|Odstranit neuloženou verzi „{name}“?|Usunąć niezapisaną wersję „{name}”?
Write a new e-book|Ein neues E-Book schreiben|Écrire un nouvel e-book|Escribir un libro nuevo|Napsat novou e-knihu|Napisz nowy e-book
Novel, guide or poetry, with ready-made pages|Roman, Ratgeber oder Lyrik, mit fertigen Seiten|Roman, guide ou poésie, avec des pages prêtes|Novela, guía o poesía, con páginas preparadas|Román, příručka nebo poezie s připravenými stránkami|Powieść, poradnik lub poezja z gotowymi stronami
Edit an EPUB file|EPUB-Datei bearbeiten|Modifier un fichier EPUB|Editar un archivo EPUB|Upravit soubor EPUB|Edytuj plik EPUB
Change text, pictures, chapters and design|Text, Bilder, Kapitel und Design ändern|Changez textes, images, chapitres et design|Cambia texto, imágenes, capítulos y diseño|Změňte text, obrázky, kapitoly i vzhled|Zmień tekst, obrazy, rozdziały i wygląd
Word to EPUB|Word in EPUB|Word en EPUB|De Word a EPUB|Word do EPUB|Word na EPUB
Headings become chapters, footnotes and pictures stay|Überschriften werden Kapitel, Fußnoten und Bilder bleiben|Les titres deviennent des chapitres, notes et images restent|Los títulos pasan a capítulos; notas e imágenes se conservan|Z nadpisů budou kapitoly, poznámky a obrázky zůstanou|Nagłówki stają się rozdziałami, przypisy i obrazy zostają
Markdown or text to EPUB|Markdown oder Text in EPUB|Markdown ou texte en EPUB|De Markdown o texto a EPUB|Markdown nebo text do EPUB|Markdown lub tekst na EPUB
Also web pages, several files at once|Auch Webseiten, mehrere Dateien auf einmal|Pages web aussi, plusieurs fichiers à la fois|También páginas web, varios archivos a la vez|Také webové stránky, více souborů najednou|Także strony WWW, wiele plików naraz
Design a book cover|Buchcover gestalten|Créer une couverture de livre|Diseñar una portada|Navrhnout obálku knihy|Zaprojektuj okładkę książki
Eight layouts with your own picture and colours|Acht Layouts mit eigenem Bild und eigenen Farben|Huit mises en page avec votre image et vos couleurs|Ocho diseños con tu imagen y tus colores|Osm rozvržení s vlastním obrázkem a barvami|Osiem układów z własnym obrazem i kolorami
EPUB to PDF|EPUB in PDF|EPUB en PDF|De EPUB a PDF|EPUB do PDF|EPUB na PDF
In book format with page numbers|Im Buchformat mit Seitenzahlen|Au format livre avec numéros de page|En formato de libro con números de página|V knižním formátu s čísly stránek|W formacie książkowym z numerami stron
Edit title, author and cover|Titel, Autor und Cover ändern|Modifier titre, auteur et couverture|Editar título, autor y portada|Upravit název, autora a obálku|Zmień tytuł, autora i okładkę
Fix the details your e-reader shows|Korrigiere, was dein E-Reader anzeigt|Corrigez ce que votre liseuse affiche|Corrige los datos que muestra tu lector|Opravte údaje, které čtečka zobrazuje|Popraw dane, które pokazuje czytnik
Check an EPUB|EPUB prüfen|Vérifier un EPUB|Revisar un EPUB|Zkontrolovat EPUB|Sprawdź EPUB
Find broken links, missing pictures and descriptions|Finde kaputte Links, fehlende Bilder und Beschreibungen|Trouvez liens rompus, images et descriptions absentes|Encuentra enlaces rotos, imágenes y descripciones que faltan|Najděte nefunkční odkazy, chybějící obrázky a popisy|Znajdź złe linki, brakujące obrazy i opisy
Your books never leave this device: no upload, no account, works offline.|Deine Bücher verlassen dieses Gerät nie: kein Upload, kein Konto, funktioniert offline.|Vos livres ne quittent jamais cet appareil : aucun envoi, aucun compte, fonctionne hors ligne.|Tus libros nunca salen de este dispositivo: sin subidas, sin cuenta, funciona sin conexión.|Vaše knihy nikdy neopustí toto zařízení: žádné nahrávání, žádný účet, funguje offline.|Twoje książki nigdy nie opuszczają tego urządzenia: bez wysyłania, bez konta, działa offline.
Recent books|Zuletzt geöffnete Bücher|Livres récents|Libros recientes|Nedávné knihy|Ostatnie książki
Drop a book, a manuscript or pictures|Buch, Manuskript oder Bilder hier ablegen|Déposez un livre, un manuscrit ou des images|Suelta un libro, un manuscrito o imágenes|Pusťte knihu, rukopis nebo obrázky|Upuść książkę, manuskrypt lub obrazy
Drop a book or a manuscript to open it|Buch oder Manuskript zum Öffnen hier ablegen|Déposez un livre ou un manuscrit pour l’ouvrir|Suelta un libro o un manuscrito para abrirlo|Pusťte knihu nebo rukopis pro otevření|Upuść książkę lub manuskrypt, aby otworzyć
The book has no title.|Das Buch hat keinen Titel.|Le livre n’a pas de titre.|El libro no tiene título.|Kniha nemá název.|Książka nie ma tytułu.
The language code "{lang}" is not valid.|Der Sprachcode „{lang}“ ist ungültig.|Le code de langue « {lang} » n’est pas valide.|El código de idioma «{lang}» no es válido.|Kód jazyka „{lang}“ není platný.|Kod języka „{lang}” jest nieprawidłowy.
No author is given.|Es ist kein Autor angegeben.|Aucun auteur n’est indiqué.|No se indica ningún autor.|Není uveden autor.|Nie podano autora.
A description helps readers find the book in shops and libraries.|Eine Beschreibung hilft Lesern, das Buch in Shops und Bibliotheken zu finden.|Une description aide les lecteurs à trouver le livre en librairie et en bibliothèque.|Una descripción ayuda a encontrar el libro en tiendas y bibliotecas.|Popis pomáhá čtenářům najít knihu v obchodech a knihovnách.|Opis pomaga czytelnikom znaleźć książkę w sklepach i bibliotekach.
The ISBN {isbn} is not valid (wrong check digit or length).|Die ISBN {isbn} ist ungültig (falsche Prüfziffer oder Länge).|L’ISBN {isbn} n’est pas valide (clé ou longueur incorrecte).|El ISBN {isbn} no es válido (dígito de control o longitud incorrectos).|ISBN {isbn} není platné (chybná kontrolní číslice nebo délka).|ISBN {isbn} jest nieprawidłowy (zła cyfra kontrolna lub długość).
The book has no cover picture.|Das Buch hat kein Coverbild.|Le livre n’a pas d’image de couverture.|El libro no tiene imagen de portada.|Kniha nemá obrázek obálky.|Książka nie ma obrazu okładki.
The markup of "{name}" is broken.|Der Quelltext von „{name}“ ist fehlerhaft.|Le code source de « {name} » est incorrect.|El código de «{name}» está dañado.|Zdrojový kód „{name}“ je poškozený.|Kod źródłowy strony „{name}” jest uszkodzony.
"{name}" is empty.|„{name}“ ist leer.|« {name} » est vide.|«{name}» está vacío.|„{name}“ je prázdná.|Strona „{name}” jest pusta.
In "{name}" the heading "{h}" skips a level.|In „{name}“ überspringt die Überschrift „{h}“ eine Ebene.|Dans « {name} », le titre « {h} » saute un niveau.|En «{name}», el título «{h}» se salta un nivel.|V „{name}“ nadpis „{h}“ přeskakuje úroveň.|Na stronie „{name}” nagłówek „{h}” pomija poziom.
"{name}" has no heading.|„{name}“ hat keine Überschrift.|« {name} » n’a pas de titre.|«{name}» no tiene título.|„{name}“ nemá nadpis.|Strona „{name}” nie ma nagłówka.
A picture in "{name}" is loaded from the internet: {url}|Ein Bild in „{name}“ wird aus dem Internet geladen: {url}|Une image de « {name} » est chargée depuis internet : {url}|Una imagen de «{name}» se carga desde internet: {url}|Obrázek v „{name}“ se načítá z internetu: {url}|Obraz na stronie „{name}” jest wczytywany z internetu: {url}
A picture in "{name}" is missing: {url}|Ein Bild in „{name}“ fehlt: {url}|Une image de « {name} » est introuvable : {url}|Falta una imagen en «{name}»: {url}|V „{name}“ chybí obrázek: {url}|Na stronie „{name}” brakuje obrazu: {url}
The link "{t}" in "{name}" has an unusual address.|Der Link „{t}“ in „{name}“ hat eine ungewöhnliche Adresse.|Le lien « {t} » dans « {name} » a une adresse inhabituelle.|El enlace «{t}» en «{name}» tiene una dirección inusual.|Odkaz „{t}“ v „{name}“ má neobvyklou adresu.|Link „{t}” na stronie „{name}” ma nietypowy adres.
The link "{t}" in "{name}" leads to a page that does not exist.|Der Link „{t}“ in „{name}“ führt zu einer Seite, die es nicht gibt.|Le lien « {t} » dans « {name} » mène à une page qui n’existe pas.|El enlace «{t}» en «{name}» lleva a una página que no existe.|Odkaz „{t}“ v „{name}“ vede na stránku, která neexistuje.|Link „{t}” na stronie „{name}” prowadzi do strony, która nie istnieje.
The link "{t}" in "{name}" leads to a place that does not exist.|Der Link „{t}“ in „{name}“ führt zu einer Stelle, die es nicht gibt.|Le lien « {t} » dans « {name} » mène à un endroit qui n’existe pas.|El enlace «{t}» en «{name}» lleva a un lugar que no existe.|Odkaz „{t}“ v „{name}“ vede na místo, které neexistuje.|Link „{t}” na stronie „{name}” prowadzi do miejsca, które nie istnieje.
A page has no name for the contents.|Eine Seite hat keinen Namen für das Inhaltsverzeichnis.|Une page n’a pas de nom pour la table des matières.|Una página no tiene nombre para el índice.|Stránka nemá název pro obsah.|Strona nie ma nazwy do spisu treści.
Pictures without a description for blind readers: {n}|Bilder ohne Beschreibung für blinde Leser: {n}|Images sans description pour les lecteurs aveugles : {n}|Imágenes sin descripción para lectores ciegos: {n}|Obrázky bez popisu pro nevidomé čtenáře: {n}|Obrazy bez opisu dla niewidomych czytelników: {n}
The table of contents is empty.|Das Inhaltsverzeichnis ist leer.|La table des matières est vide.|El índice está vacío.|Obsah je prázdný.|Spis treści jest pusty.
An entry of the contents has no text.|Ein Eintrag im Inhaltsverzeichnis hat keinen Text.|Une entrée de la table des matières n’a pas de texte.|Una entrada del índice no tiene texto.|Položka obsahu nemá text.|Pozycja spisu treści nie ma tekstu.
The contents entry "{t}" leads to a page that does not exist.|Der Inhaltseintrag „{t}“ führt zu einer Seite, die es nicht gibt.|L’entrée « {t} » de la table des matières mène à une page qui n’existe pas.|La entrada «{t}» del índice lleva a una página que no existe.|Položka obsahu „{t}“ vede na stránku, která neexistuje.|Pozycja „{t}” w spisie treści prowadzi do strony, która nie istnieje.
The contents entry "{t}" leads to a place that does not exist.|Der Inhaltseintrag „{t}“ führt zu einer Stelle, die es nicht gibt.|L’entrée « {t} » de la table des matières mène à un endroit qui n’existe pas.|La entrada «{t}» del índice lleva a un lugar que no existe.|Položka obsahu „{t}“ vede na místo, které neexistuje.|Pozycja „{t}” w spisie treści prowadzi do miejsca, które nie istnieje.
The picture {name} is very large ({mb} MB).|Das Bild {name} ist sehr groß ({mb} MB).|L’image {name} est très volumineuse ({mb} Mo).|La imagen {name} es muy grande ({mb} MB).|Obrázek {name} je velmi velký ({mb} MB).|Obraz {name} jest bardzo duży ({mb} MB).
Pictures that are not used anywhere: {n}|Bilder, die nirgends verwendet werden: {n}|Images qui ne sont utilisées nulle part : {n}|Imágenes que no se usan en ningún sitio: {n}|Nikde nepoužité obrázky: {n}|Nigdzie nieużywane obrazy: {n}
This was an EPUB 2 book. It is saved as EPUB 3, which all current e-readers open.|Das war ein EPUB-2-Buch. Es wird als EPUB 3 gespeichert, das alle aktuellen E-Reader öffnen.|C’était un livre EPUB 2. Il est enregistré en EPUB 3, que toutes les liseuses actuelles ouvrent.|Era un libro EPUB 2. Se guarda como EPUB 3, que abren todos los lectores actuales.|Toto byla kniha EPUB 2. Uloží se jako EPUB 3, který otevřou všechny současné čtečky.|To była książka EPUB 2. Zostanie zapisana jako EPUB 3, który otwierają wszystkie współczesne czytniki.
Chapter (XHTML)|Kapitel (XHTML)|Chapitre (XHTML)|Capítulo (XHTML)|Kapitola (XHTML)|Rozdział (XHTML)
This page is made automatically.|Diese Seite entsteht automatisch.|Cette page est créée automatiquement.|Esta página se crea automáticamente.|Tato stránka se vytváří automaticky.|Ta strona powstaje automatycznie.
Not saved yet, fix the markup first. Line {n}: {msg}|Noch nicht übernommen, korrigiere erst den Quelltext. Zeile {n}: {msg}|Pas encore pris en compte, corrigez d’abord le code. Ligne {n} : {msg}|Aún sin aplicar, corrige antes el código. Línea {n}: {msg}|Zatím neuloženo, nejdřív opravte kód. Řádek {n}: {msg}|Jeszcze nie zapisano, najpierw popraw kod. Wiersz {n}: {msg}
tags do not match|Tags passen nicht zusammen|les balises ne correspondent pas|las etiquetas no coinciden|značky si neodpovídají|znaczniki do siebie nie pasują
Styles are applied to the whole book.|Stile gelten für das ganze Buch.|Les styles s’appliquent à tout le livre.|Los estilos se aplican a todo el libro.|Styly platí pro celou knihu.|Style obowiązują w całej książce.
Valid XHTML|Gültiges XHTML|XHTML valide|XHTML válido|Platné XHTML|Poprawny XHTML
Edit styles|Stile bearbeiten|Modifier les styles|Editar estilos|Upravit styly|Edycja stylów
Edit code|Code bearbeiten|Modifier le code|Editar código|Upravit kód|Edycja kodu
Source Serif|Source Serif|Source Serif|Source Serif|Source Serif|Source Serif
Abril Fatface|Abril Fatface|Abril Fatface|Abril Fatface|Abril Fatface|Abril Fatface
Great Vibes|Great Vibes|Great Vibes|Great Vibes|Great Vibes|Great Vibes
Classic frame|Klassischer Rahmen|Cadre classique|Marco clásico|Klasický rám|Klasyczna ramka
Full picture|Ganzes Bild|Pleine image|Imagen completa|Celý obrázek|Cały obraz
Picture above|Bild oben|Image en haut|Imagen arriba|Obrázek nahoře|Obraz u góry
Big letters|Große Schrift|Grandes lettres|Letras grandes|Velká písmena|Duże litery
Night|Nacht|Nuit|Noche|Noc|Noc
Soft|Sanft|Doux|Suave|Jemná|Delikatna
Part|Teil|Partie|Parte|Část|Część
Chapter|Kapitel|Chapitre|Capítulo|Kapitola|Rozdział
Small heading|Kleine Überschrift|Petit titre|Título pequeño|Malý nadpis|Mały nagłówek
No indent|Ohne Einzug|Sans retrait|Sin sangría|Bez odsazení|Bez wcięcia
Lead paragraph|Einleitungsabsatz|Chapeau|Párrafo de entrada|Úvodní odstavec|Akapit wstępny
Verse|Vers|Vers|Verso|Verš|Wiersz
Box|Kasten|Encadré|Recuadro|Rámeček|Ramka
Preformatted|Vorformatiert|Préformaté|Preformateado|Předformátovaný|Preformatowany
Translator|Übersetzung|Traduction|Traducción|Překlad|Tłumaczenie
Illustrator|Illustration|Illustration|Ilustración|Ilustrace|Ilustracje
Photographer|Fotografie|Photographie|Fotografía|Fotografie|Fotografie
Narrator|Sprecher|Narration|Narración|Vypravěč|Lektor
Contributor|Mitwirkung|Contribution|Colaboración|Spolupráce|Współpraca
This page shows the cover. Design one here or use your own picture.|Diese Seite zeigt das Cover. Gestalte hier eines oder nimm ein eigenes Bild.|Cette page affiche la couverture. Créez-en une ici ou utilisez votre propre image.|Esta página muestra la portada. Diseña una aquí o usa tu propia imagen.|Tato stránka zobrazuje obálku. Navrhněte ji zde nebo použijte vlastní obrázek.|Ta strona pokazuje okładkę. Zaprojektuj ją tutaj lub użyj własnego obrazu.
Use a picture…|Bild verwenden…|Utiliser une image…|Usar una imagen…|Použít obrázek…|Użyj obrazu…
This page is made from the table of contents. Change the entries in the sidebar under Contents.|Diese Seite entsteht aus dem Inhaltsverzeichnis. Ändere die Einträge in der Seitenleiste unter Inhalt.|Cette page est créée à partir de la table des matières. Modifiez les entrées dans la barre latérale, sous Sommaire.|Esta página se crea a partir del índice. Cambia las entradas en la barra lateral, en Contenido.|Tato stránka vzniká z obsahu. Položky změníte v postranním panelu v části Obsah.|Ta strona powstaje ze spisu treści. Pozycje zmienisz na pasku bocznym w sekcji Spis treści.
Open contents|Inhalt öffnen|Ouvrir le sommaire|Abrir contenido|Otevřít obsah|Otwórz spis treści
You are editing the markup. Switch to Write for formatting tools.|Du bearbeitest den Quelltext. Wechsle zu „Schreiben“ für die Formatierung.|Vous modifiez le code source. Passez à « Écrire » pour les outils de mise en forme.|Estás editando el código. Cambia a «Escribir» para ver las herramientas de formato.|Upravujete zdrojový kód. Nástroje formátování najdete v režimu Psát.|Edytujesz kod źródłowy. Przejdź do trybu „Pisanie”, aby formatować tekst.
This is how e-readers show the book. Switch to Write to edit it.|So zeigen E-Reader das Buch. Wechsle zu „Schreiben“, um es zu bearbeiten.|Voici le livre tel qu’une liseuse l’affiche. Passez à « Écrire » pour le modifier.|Así muestran el libro los lectores electrónicos. Cambia a «Escribir» para editarlo.|Takto knihu zobrazí čtečky. Upravit ji můžete v režimu Psát.|Tak książkę pokazują czytniki. Przejdź do trybu „Pisanie”, aby ją edytować.
Superscript|Hochgestellt|Exposant|Superíndice|Horní index|Indeks górny
Subscript|Tiefgestellt|Indice|Subíndice|Dolní index|Indeks dolny
Kind of page|Art der Seite|Type de page|Tipo de página|Druh stránky|Rodzaj strony
{n} words, about {m} min to read|{n} Wörter, etwa {m} Min. Lesezeit|{n} mots, environ {m} min de lecture|{n} palabras, unos {m} min de lectura|{n} slov, asi {m} min čtení|{n} słów, około {m} min czytania
What does the picture show?|Was ist auf dem Bild zu sehen?|Que montre l’image ?|¿Qué muestra la imagen?|Co je na obrázku?|Co przedstawia obraz?
Only decoration, no description needed|Nur Schmuck, keine Beschreibung nötig|Simple décoration, aucune description nécessaire|Solo decoración, no necesita descripción|Jen dekorace, popis není potřeba|Tylko ozdoba, opis niepotrzebny
Picture|Bild|Image|Imagen|Obrázek|Obraz
Description for blind readers|Beschreibung für blinde Leser|Description pour les lecteurs aveugles|Descripción para lectores ciegos|Popis pro nevidomé čtenáře|Opis dla niewidomych czytelników
Caption|Bildunterschrift|Légende|Pie de imagen|Popisek|Podpis
Full|Voll|Pleine|Completo|Plná|Pełna
As in the file|Wie in der Datei|Comme dans le fichier|Como en el archivo|Jako v souboru|Jak w pliku
Keep the styles this book came with|Die mitgelieferten Stile des Buchs behalten|Conserver les styles d’origine du livre|Conservar los estilos originales del libro|Ponechat původní styly knihy|Zachowaj oryginalne style książki
Edit own styles (CSS)…|Eigene Stile (CSS) bearbeiten…|Modifier les styles personnels (CSS)…|Editar estilos propios (CSS)…|Upravit vlastní styly (CSS)…|Edytuj własne style (CSS)…
Choosing another design replaces the look of the whole book. You can always come back.|Ein anderes Design ersetzt das Aussehen des ganzen Buchs. Du kannst jederzeit zurückwechseln.|Choisir un autre design remplace l’apparence de tout le livre. Vous pouvez toujours revenir en arrière.|Elegir otro diseño cambia el aspecto de todo el libro. Siempre puedes volver.|Jiný vzhled změní podobu celé knihy. Kdykoli se můžete vrátit.|Inny projekt zmienia wygląd całej książki. Zawsze możesz wrócić.
Add your own font…|Eigene Schrift hinzufügen…|Ajouter votre police…|Añadir tu propia fuente…|Přidat vlastní písmo…|Dodaj własną czcionkę…
Separate paragraphs by|Absätze trennen durch|Séparer les paragraphes par|Separar párrafos con|Oddělit odstavce|Oddzielaj akapity
Spacing|Abstand|Espace|Espacio|Mezerou|Odstępem
Indent|Einzug|Retrait|Sangría|Odsazením|Wcięciem
Text alignment|Textausrichtung|Alignement du texte|Alineación del texto|Zarovnání textu|Wyrównanie tekstu
Chapter openings|Kapitelanfänge|Débuts de chapitre|Inicios de capítulo|Začátky kapitol|Początki rozdziałów
Title position|Position des Titels|Position du titre|Posición del título|Umístění názvu|Położenie tytułu
Large first letter (drop cap)|Großer Anfangsbuchstabe (Initiale)|Grande première lettre (lettrine)|Primera letra grande (capitular)|Velké první písmeno (iniciála)|Duża pierwsza litera (inicjał)
Details|Details|Détails|Detalles|Podrobnosti|Szczegóły
Blank space|Leerraum|Espace vide|Espacio en blanco|Prázdné místo|Puste miejsce
Readers can still change font and size on their device.|Leser können Schrift und Größe auf ihrem Gerät weiterhin ändern.|Les lecteurs peuvent toujours changer la police et la taille sur leur appareil.|Los lectores pueden cambiar la fuente y el tamaño en su dispositivo.|Čtenáři si mohou písmo a velikost změnit ve svém zařízení.|Czytelnicy nadal mogą zmienić czcionkę i rozmiar na swoim urządzeniu.
Book details|Buchdetails|Détails du livre|Detalles del libro|Údaje o knize|Dane książki
No cover yet|Noch kein Cover|Pas encore de couverture|Aún sin portada|Zatím bez obálky|Brak okładki
This ISBN is not valid.|Diese ISBN ist ungültig.|Cet ISBN n’est pas valide.|Este ISBN no es válido.|Toto ISBN není platné.|Ten ISBN jest nieprawidłowy.
Crime, Berlin, 1920s|Krimi, Berlin, 1920er|Policier, Paris, années 1920|Policíaca, Madrid, años 20|Detektivka, Praha, 20. léta|Kryminał, Warszawa, lata 20.
Title and people|Titel und Personen|Titre et personnes|Título y personas|Název a osoby|Tytuł i osoby
Author and others|Autor und weitere|Auteur et autres|Autor y otros|Autor a další|Autor i inni
Add a person|Person hinzufügen|Ajouter une personne|Añadir persona|Přidat osobu|Dodaj osobę
For shops and libraries|Für Shops und Bibliotheken|Pour les librairies et bibliothèques|Para tiendas y bibliotecas|Pro obchody a knihovny|Dla sklepów i bibliotek
Publisher|Verlag|Éditeur|Editorial|Nakladatel|Wydawca
Publication date|Erscheinungsdatum|Date de publication|Fecha de publicación|Datum vydání|Data wydania
Rights|Rechte|Droits|Derechos|Práva|Prawa
ISBN|ISBN|ISBN|ISBN|ISBN|ISBN
Reading direction|Leserichtung|Sens de lecture|Dirección de lectura|Směr čtení|Kierunek czytania
Left to right|Von links nach rechts|De gauche à droite|De izquierda a derecha|Zleva doprava|Od lewej do prawej
Right to left|Von rechts nach links|De droite à gauche|De derecha a izquierda|Zprava doleva|Od prawej do lewej
Printed pages, about|Druckseiten, etwa|Pages imprimées, environ|Páginas impresas, aprox.|Tištěných stran, asi|Stron w druku, około
Reading time, about|Lesezeit, etwa|Temps de lecture, environ|Tiempo de lectura, aprox.|Doba čtení, asi|Czas czytania, około
{n} min|{n} Min.|{n} min|{n} min|{n} min|{n} min
{n} h|{n} Std.|{n} h|{n} h|{n} h|{n} h
Pictures|Bilder|Images|Imágenes|Obrázky|Obrazy
Book title|Buchtitel|Titre du livre|Título del libro|Název knihy|Tytuł książki
Contents|Inhalt|Sommaire|Contenido|Obsah|Spis treści
Start of the text|Textbeginn|Début du texte|Comienzo del texto|Začátek textu|Początek tekstu
Guide|Übersicht|Guide|Guía|Průvodce|Przewodnik
Untitled book|Unbenanntes Buch|Livre sans titre|Libro sin título|Kniha bez názvu|Książka bez tytułu
Page {n} of {m} in this chapter|Seite {n} von {m} in diesem Kapitel|Page {n} sur {m} dans ce chapitre|Página {n} de {m} de este capítulo|Stránka {n} z {m} v této kapitole|Strona {n} z {m} w tym rozdziale
Pictures and files|Bilder und Dateien|Images et fichiers|Imágenes y archivos|Obrázky a soubory|Obrazy i pliki
Add a page|Seite hinzufügen|Ajouter une page|Añadir una página|Přidat stránku|Dodaj stronę
(no text)|(kein Text)|(sans texte)|(sin texto)|(bez textu)|(brak tekstu)
Text in the contents|Text im Inhaltsverzeichnis|Texte dans la table des matières|Texto en el índice|Text v obsahu|Tekst w spisie treści
Edit contents|Inhaltsverzeichnis bearbeiten|Modifier la table des matières|Editar índice|Upravit obsah|Edycja spisu treści
Move out a level|Eine Ebene höher|Monter d’un niveau|Subir un nivel|O úroveň výš|Poziom wyżej
Move in a level|Eine Ebene tiefer|Descendre d’un niveau|Bajar un nivel|O úroveň níž|Poziom niżej
Remove entry|Eintrag entfernen|Retirer l’entrée|Quitar entrada|Odebrat položku|Usuń pozycję
Chapters only|Nur Kapitel|Chapitres seulement|Solo capítulos|Jen kapitoly|Tylko rozdziały
Chapters and headings|Kapitel und Überschriften|Chapitres et titres|Capítulos y títulos|Kapitoly a nadpisy|Rozdziały i nagłówki
Chapters, headings and subheadings|Kapitel, Überschriften und Zwischenüberschriften|Chapitres, titres et sous-titres|Capítulos, títulos y subtítulos|Kapitoly, nadpisy a podnadpisy|Rozdziały, nagłówki i śródtytuły
Contents depth|Tiefe des Inhaltsverzeichnisses|Profondeur de la table des matières|Profundidad del índice|Hloubka obsahu|Głębokość spisu treści
Build automatically from the headings|Automatisch aus den Überschriften erstellen|Créer automatiquement à partir des titres|Crear automáticamente a partir de los títulos|Vytvářet automaticky z nadpisů|Twórz automatycznie z nagłówków
Automatic contents|Automatisches Inhaltsverzeichnis|Table des matières automatique|Índice automático|Automatický obsah|Automatyczny spis treści
Edit contents by hand|Inhaltsverzeichnis von Hand bearbeiten|Modifier la table des matières à la main|Editar el índice a mano|Upravovat obsah ručně|Ręczna edycja spisu treści
No entries yet. Give your chapters headings and they appear here.|Noch keine Einträge. Gib deinen Kapiteln Überschriften, dann erscheinen sie hier.|Aucune entrée. Donnez des titres à vos chapitres et ils apparaîtront ici.|Aún no hay entradas. Pon títulos a tus capítulos y aparecerán aquí.|Zatím žádné položky. Dejte kapitolám nadpisy a objeví se zde.|Brak pozycji. Nadaj rozdziałom nagłówki, a pojawią się tutaj.
Untick the box to change the text, order or levels by hand.|Entferne das Häkchen, um Text, Reihenfolge oder Ebenen von Hand zu ändern.|Décochez la case pour modifier le texte, l’ordre ou les niveaux à la main.|Desmarca la casilla para cambiar el texto, el orden o los niveles a mano.|Chcete-li text, pořadí nebo úrovně měnit ručně, zrušte zaškrtnutí.|Odznacz pole, aby ręcznie zmienić tekst, kolejność lub poziomy.
Add the current page|Aktuelle Seite hinzufügen|Ajouter la page actuelle|Añadir la página actual|Přidat aktuální stránku|Dodaj bieżącą stronę
Show the contents as a page in the book|Inhaltsverzeichnis als Seite im Buch zeigen|Afficher la table des matières comme page du livre|Mostrar el índice como página del libro|Zobrazit obsah jako stránku v knize|Pokaż spis treści jako stronę w książce
Insert at the cursor|Am Cursor einfügen|Insérer au curseur|Insertar en el cursor|Vložit na místo kurzoru|Wstaw w miejscu kursora
Save picture…|Bild speichern…|Enregistrer l’image…|Guardar imagen…|Uložit obrázek…|Zapisz obraz…
not used|nicht verwendet|non utilisée|sin usar|nepoužito|nieużywany
No pictures yet.|Noch keine Bilder.|Pas encore d’images.|Aún no hay imágenes.|Zatím žádné obrázky.|Brak obrazów.
Other files|Andere Dateien|Autres fichiers|Otros archivos|Další soubory|Inne pliki
Save file…|Datei speichern…|Enregistrer le fichier…|Guardar archivo…|Uložit soubor…|Zapisz plik…
Find in the whole book|Im ganzen Buch suchen|Rechercher dans tout le livre|Buscar en todo el libro|Hledat v celé knize|Szukaj w całej książce
Replaced: {n}|Ersetzt: {n}|Remplacements : {n}|Reemplazos: {n}|Nahrazeno: {n}|Zamieniono: {n}
Title page|Titelseite|Page de titre|Portadilla|Titulní strana|Strona tytułowa
Copyright page|Impressumsseite|Page de copyright|Página de derechos|Copyrightová stránka|Strona redakcyjna
Dedication|Widmung|Dédicace|Dedicatoria|Věnování|Dedykacja
Epigraph|Motto|Épigraphe|Epígrafe|Motto|Motto
Foreword|Geleitwort|Avant-propos|Prólogo de otro autor|Slovo úvodem|Słowo wstępne
Preface|Vorwort|Préface|Prefacio|Předmluva|Przedmowa
Introduction|Einleitung|Introduction|Introducción|Úvod|Wstęp
Prologue|Prolog|Prologue|Prólogo|Prolog|Prolog
Epilogue|Epilog|Épilogue|Epílogo|Epilog|Epilog
Afterword|Nachwort|Postface|Posfacio|Doslov|Posłowie
Acknowledgements|Danksagung|Remerciements|Agradecimientos|Poděkování|Podziękowania
About the author|Über den Autor|À propos de l’auteur|Sobre el autor|O autorovi|O autorze
Glossary|Glossar|Glossaire|Glosario|Slovníček|Słowniczek
Bibliography|Literaturverzeichnis|Bibliographie|Bibliografía|Literatura|Bibliografia
Appendix|Anhang|Annexe|Apéndice|Příloha|Dodatek
Other page|Andere Seite|Autre page|Otra página|Jiná stránka|Inna strona
Before the text|Vor dem Text|Avant le texte|Antes del texto|Před textem|Przed tekstem
Main text|Haupttext|Texte principal|Texto principal|Hlavní text|Tekst główny
After the text|Nach dem Text|Après le texte|Después del texto|Za textem|Po tekście
Copyright © {year}|Copyright © {year}|Copyright © {year}|Copyright © {year}|Copyright © {year}|Copyright © {year}
All rights reserved. No part of this book may be reproduced or shared without permission of the author, except for brief quotations in reviews.|Alle Rechte vorbehalten. Kein Teil dieses Buches darf ohne Erlaubnis des Autors vervielfältigt oder verbreitet werden, ausgenommen kurze Zitate in Rezensionen.|Tous droits réservés. Aucune partie de ce livre ne peut être reproduite ou diffusée sans l’autorisation de l’auteur, sauf de brèves citations dans des critiques.|Todos los derechos reservados. Ninguna parte de este libro puede reproducirse ni difundirse sin permiso del autor, salvo citas breves en reseñas.|Všechna práva vyhrazena. Žádná část této knihy nesmí být rozmnožována ani šířena bez svolení autora, s výjimkou krátkých citací v recenzích.|Wszelkie prawa zastrzeżone. Żadna część tej książki nie może być powielana ani rozpowszechniana bez zgody autora, z wyjątkiem krótkich cytatów w recenzjach.
First edition|Erste Auflage|Première édition|Primera edición|První vydání|Wydanie pierwsze
For …|Für …|Pour …|Para …|Pro …|Dla …
A quotation that sets the mood of the book.|Ein Zitat, das auf das Buch einstimmt.|Une citation qui donne le ton du livre.|Una cita que marca el tono del libro.|Citát, který naladí na knihu.|Cytat, który wprowadza w nastrój książki.
— Name of the author|— Name des Autors|— Nom de l’auteur|— Nombre del autor|— Jméno autora|— Imię i nazwisko autora
Part {n}|Teil {n}|Partie {n}|Parte {n}|Část {n}|Część {n}
Chapter {n}|Kapitel {n}|Chapitre {n}|Capítulo {n}|Kapitola {n}|Rozdział {n}
Term|Begriff|Terme|Término|Pojem|Pojęcie
What it means.|Was er bedeutet.|Ce qu’il signifie.|Lo que significa.|Co znamená.|Co oznacza.
Novel|Roman|Roman|Novela|Román|Powieść
Title page, copyright, dedication and numbered chapters|Titelseite, Impressum, Widmung und nummerierte Kapitel|Page de titre, copyright, dédicace et chapitres numérotés|Portadilla, derechos, dedicatoria y capítulos numerados|Titulní strana, copyright, věnování a číslované kapitoly|Strona tytułowa, prawa, dedykacja i numerowane rozdziały
Non-fiction|Sachbuch|Documentaire|No ficción|Naučná kniha|Literatura faktu
Visible contents, introduction, parts and chapters|Sichtbares Inhaltsverzeichnis, Einleitung, Teile und Kapitel|Table des matières visible, introduction, parties et chapitres|Índice visible, introducción, partes y capítulos|Viditelný obsah, úvod, části a kapitoly|Widoczny spis treści, wstęp, części i rozdziały
Poetry or stories|Gedichte oder Erzählungen|Poésie ou nouvelles|Poesía o relatos|Poezie nebo povídky|Poezja lub opowiadania
Epigraph, contents and one page per piece|Motto, Inhalt und eine Seite pro Text|Épigraphe, sommaire et une page par texte|Epígrafe, contenido y una página por texto|Motto, obsah a stránka pro každý text|Motto, spis treści i strona na każdy utwór
Empty book|Leeres Buch|Livre vide|Libro vacío|Prázdná kniha|Pusta książka
Just a cover and the first chapter|Nur ein Cover und das erste Kapitel|Juste une couverture et le premier chapitre|Solo una portada y el primer capítulo|Jen obálka a první kapitola|Tylko okładka i pierwszy rozdział
Serif text, centred titles, indented paragraphs|Serifenschrift, zentrierte Titel, eingezogene Absätze|Texte à empattements, titres centrés, paragraphes en retrait|Texto con serifa, títulos centrados, párrafos con sangría|Patkové písmo, nadpisy na střed, odsazené odstavce|Pismo szeryfowe, tytuły na środku, akapity z wcięciem
Drop caps and small-cap chapter openings|Initialen und Kapitälchen am Kapitelanfang|Lettrines et petites capitales en début de chapitre|Capitulares y versalitas al inicio del capítulo|Iniciály a kapitálky na začátku kapitol|Inicjały i kapitaliki na początku rozdziałów
Clean sans-serif with space between paragraphs|Klare serifenlose Schrift mit Abstand zwischen Absätzen|Police sans empattement et espace entre les paragraphes|Letra sin serifa con espacio entre párrafos|Čisté bezpatkové písmo s mezerami mezi odstavci|Proste pismo bezszeryfowe z odstępami między akapitami
Fine lines and wide, airy headings|Feine Linien und weite, luftige Überschriften|Lignes fines et titres larges et aérés|Líneas finas y títulos amplios y ligeros|Jemné linky a vzdušné nadpisy|Cienkie linie i szerokie, lekkie nagłówki
Textbook|Lehrbuch|Manuel|Manual|Učebnice|Podręcznik
Clear heading levels for guides and non-fiction|Klare Überschriftenebenen für Ratgeber und Sachbücher|Niveaux de titres clairs pour guides et documentaires|Niveles de títulos claros para guías y ensayos|Jasné úrovně nadpisů pro příručky a naučné knihy|Wyraźne poziomy nagłówków do poradników i literatury faktu
Poetry|Lyrik|Poésie|Poesía|Poezie|Poezja
Narrow text with plenty of white space|Schmaler Text mit viel Weißraum|Texte étroit avec beaucoup d’espace blanc|Texto estrecho con mucho espacio en blanco|Úzký text se spoustou bílého místa|Wąski tekst z dużą ilością światła
Reader’s own font|Schrift des Lesegeräts|Police de la liseuse|Fuente del lector|Písmo čtečky|Czcionka czytnika
Language of the book|Sprache des Buchs|Langue du livre|Idioma del libro|Jazyk knihy|Język książki
Reading the manuscript…|Manuskript wird gelesen…|Lecture du manuscrit…|Leyendo el manuscrito…|Načítání rukopisu…|Wczytywanie manuskryptu…
Old .doc files cannot be read. Save the document as .docx in Word first.|Alte .doc-Dateien lassen sich nicht lesen. Speichere das Dokument in Word zuerst als .docx.|Les anciens fichiers .doc ne peuvent pas être lus. Enregistrez d’abord le document en .docx dans Word.|Los archivos .doc antiguos no se pueden leer. Guarda antes el documento como .docx en Word.|Staré soubory .doc nelze načíst. Nejdřív dokument uložte ve Wordu jako .docx.|Starych plików .doc nie można odczytać. Najpierw zapisz dokument w Wordzie jako .docx.
"{name}" could not be read.|„{name}“ konnte nicht gelesen werden.|« {name} » n’a pas pu être lu.|No se pudo leer «{name}».|„{name}“ se nepodařilo načíst.|Nie udało się odczytać „{name}”.
Automatically|Automatisch|Automatiquement|Automáticamente|Automaticky|Automatycznie
At every main heading (level 1)|Bei jeder Hauptüberschrift (Ebene 1)|À chaque titre principal (niveau 1)|En cada título principal (nivel 1)|U každého hlavního nadpisu (úroveň 1)|Przy każdym głównym nagłówku (poziom 1)
At headings of level 1 and 2|Bei Überschriften der Ebenen 1 und 2|Aux titres de niveau 1 et 2|En los títulos de nivel 1 y 2|U nadpisů úrovně 1 a 2|Przy nagłówkach poziomu 1 i 2
At page breaks|Bei Seitenumbrüchen|Aux sauts de page|En los saltos de página|U konců stránek|Przy podziałach stron
Do not split|Nicht teilen|Ne pas diviser|No dividir|Nerozdělovat|Nie dziel
Chapters found: {n}|Gefundene Kapitel: {n}|Chapitres trouvés : {n}|Capítulos encontrados: {n}|Nalezené kapitoly: {n}|Znalezione rozdziały: {n}
New book|Neues Buch|Nouveau livre|Libro nuevo|Nová kniha|Nowa książka
Add to the open book|Zum offenen Buch hinzufügen|Ajouter au livre ouvert|Añadir al libro abierto|Přidat do otevřené knihy|Dodaj do otwartej książki
Start a new chapter|Neues Kapitel beginnen|Commencer un nouveau chapitre|Empezar un capítulo nuevo|Začít novou kapitolu|Zaczynaj nowy rozdział
Chapters imported: {n}|Importierte Kapitel: {n}|Chapitres importés : {n}|Capítulos importados: {n}|Importované kapitoly: {n}|Zaimportowane rozdziały: {n}
Change picture…|Bild ändern…|Changer l’image…|Cambiar imagen…|Změnit obrázek…|Zmień obraz…
Choose picture…|Bild auswählen…|Choisir une image…|Elegir imagen…|Vybrat obrázek…|Wybierz obraz…
Remove picture|Bild entfernen|Retirer l’image|Quitar imagen|Odebrat obrázek|Usuń obraz
Size of the title|Größe des Titels|Taille du titre|Tamaño del título|Velikost názvu|Rozmiar tytułu
Use this cover|Dieses Cover verwenden|Utiliser cette couverture|Usar esta portada|Použít tuto obálku|Użyj tej okładki
For all e-readers, phones and book shops, including Kindle (KDP and Send to Kindle)|Für alle E-Reader, Handys und Buchshops, auch Kindle (KDP und Send to Kindle)|Pour toutes les liseuses, téléphones et librairies, y compris Kindle (KDP et Send to Kindle)|Para todos los lectores, móviles y tiendas, también Kindle (KDP y Send to Kindle)|Pro všechny čtečky, telefony a obchody včetně Kindle (KDP a Send to Kindle)|Dla wszystkich czytników, telefonów i księgarni, także Kindle (KDP i Send to Kindle)
PDF or print|PDF oder Druck|PDF ou impression|PDF o impresión|PDF nebo tisk|PDF lub druk
Pages in book format, made with the print dialog of your browser|Seiten im Buchformat, erstellt über den Druckdialog deines Browsers|Pages au format livre, via la boîte d’impression de votre navigateur|Páginas en formato de libro, con el diálogo de impresión del navegador|Stránky v knižním formátu přes tiskové okno prohlížeče|Strony w formacie książkowym, przez okno drukowania przeglądarki
The whole book in a single file that opens in every browser|Das ganze Buch in einer Datei, die sich in jedem Browser öffnen lässt|Tout le livre dans un seul fichier lisible par tous les navigateurs|Todo el libro en un solo archivo que se abre en cualquier navegador|Celá kniha v jediném souboru, který otevře každý prohlížeč|Cała książka w jednym pliku, który otworzy każda przeglądarka
Plain text with simple markup; with pictures as a ZIP|Text mit einfacher Auszeichnung, mit Bildern als ZIP|Texte avec un balisage simple ; en ZIP s’il y a des images|Texto con marcas sencillas; con imágenes, en ZIP|Text s jednoduchým značením, s obrázky jako ZIP|Tekst z prostymi znacznikami; z obrazami jako ZIP
Only the words|Nur die Wörter|Seulement les mots|Solo las palabras|Jen slova|Tylko słowa
1600 × 2560 pixels, as book shops ask for|1600 × 2560 Pixel, wie Buchshops es verlangen|1600 × 2560 pixels, comme le demandent les librairies|1600 × 2560 píxeles, como piden las tiendas|1600 × 2560 pixelů, jak žádají obchody|1600 × 2560 pikseli, jak wymagają księgarnie
This book has no cover yet.|Dieses Buch hat noch kein Cover.|Ce livre n’a pas encore de couverture.|Este libro aún no tiene portada.|Tato kniha zatím nemá obálku.|Ta książka nie ma jeszcze okładki.
Errors found by the book check: {n}. Shops may reject the file.|Fehler bei der Buchprüfung: {n}. Shops könnten die Datei ablehnen.|Erreurs trouvées par la vérification : {n}. Les librairies pourraient refuser le fichier.|Errores encontrados en la revisión: {n}. Las tiendas podrían rechazar el archivo.|Chyby nalezené kontrolou: {n}. Obchody mohou soubor odmítnout.|Błędy znalezione przy sprawdzaniu: {n}. Księgarnie mogą odrzucić plik.
View details|Details ansehen|Voir les détails|Ver detalles|Zobrazit podrobnosti|Zobacz szczegóły
Export e-book|E-Book exportieren|Exporter l’e-book|Exportar libro|Exportovat e-knihu|Eksportuj e-book
With cover|Mit Cover|Avec couverture|Con portada|S obálkou|Z okładką
Your browser’s print window opens next. Choose “Save as PDF” there to get a file, and switch off its own headers and footers.|Als Nächstes öffnet sich das Druckfenster deines Browsers. Wähle dort „Als PDF speichern“ für eine Datei und schalte seine Kopf- und Fußzeilen aus.|La fenêtre d’impression de votre navigateur va s’ouvrir. Choisissez « Enregistrer au format PDF » pour obtenir un fichier et désactivez ses en-têtes et pieds de page.|A continuación se abre la ventana de impresión del navegador. Elige «Guardar como PDF» para obtener un archivo y desactiva sus encabezados y pies de página.|Poté se otevře tiskové okno prohlížeče. Pro soubor zvolte „Uložit jako PDF“ a vypněte jeho záhlaví a zápatí.|Następnie otworzy się okno drukowania przeglądarki. Wybierz „Zapisz jako PDF”, aby otrzymać plik, i wyłącz jej nagłówki i stopki.
Errors to fix before you publish: {n}|Vor dem Veröffentlichen zu behebende Fehler: {n}|Erreurs à corriger avant de publier : {n}|Errores que corregir antes de publicar: {n}|Chyby k opravě před vydáním: {n}|Błędy do poprawienia przed publikacją: {n}
Ready to publish. Suggestions: {n}|Bereit zum Veröffentlichen. Vorschläge: {n}|Prêt à publier. Suggestions : {n}|Listo para publicar. Sugerencias: {n}|Připraveno k vydání. Návrhy: {n}|Gotowe do publikacji. Sugestie: {n}
Everything looks good|Alles sieht gut aus|Tout est en ordre|Todo está bien|Vše vypadá dobře|Wszystko wygląda dobrze
Accessibility: {a} of {b} pictures have a description. The result is written into the file, as the European Accessibility Act asks of shops.|Barrierefreiheit: {a} von {b} Bildern haben eine Beschreibung. Das Ergebnis steht in der Datei, wie es der European Accessibility Act von Shops verlangt.|Accessibilité : {a} images sur {b} ont une description. Le résultat est inscrit dans le fichier, comme l’acte européen sur l’accessibilité le demande aux librairies.|Accesibilidad: {a} de {b} imágenes tienen descripción. El resultado se escribe en el archivo, como la Ley Europea de Accesibilidad exige a las tiendas.|Přístupnost: popis má {a} z {b} obrázků. Výsledek se zapíše do souboru, jak to od obchodů vyžaduje evropský akt o přístupnosti.|Dostępność: opis ma {a} z {b} obrazów. Wynik jest zapisywany w pliku, czego Europejski akt o dostępności wymaga od sklepów.
Accessibility details are written into the file automatically.|Angaben zur Barrierefreiheit werden automatisch in die Datei geschrieben.|Les informations d’accessibilité sont inscrites automatiquement dans le fichier.|Los datos de accesibilidad se escriben automáticamente en el archivo.|Údaje o přístupnosti se do souboru zapisují automaticky.|Informacje o dostępności są zapisywane w pliku automatycznie.
Book check|Buchprüfung|Vérification du livre|Revisión del libro|Kontrola knihy|Sprawdzanie książki
This book has no pictures in the text.|Dieses Buch hat keine Bilder im Text.|Ce livre n’a pas d’images dans le texte.|Este libro no tiene imágenes en el texto.|Tato kniha nemá v textu žádné obrázky.|Ta książka nie ma obrazów w tekście.
Decoration|Schmuck|Décoration|Decoración|Dekorace|Ozdoba
This book has no pictures.|Dieses Buch hat keine Bilder.|Ce livre n’a pas d’images.|Este libro no tiene imágenes.|Tato kniha nemá žádné obrázky.|Ta książka nie ma obrazów.
Gentle|Leicht|Légère|Suave|Mírné|Łagodne
Up to 2400 pixels, best quality|Bis 2400 Pixel, beste Qualität|Jusqu’à 2400 pixels, meilleure qualité|Hasta 2400 píxeles, la mejor calidad|Do 2400 pixelů, nejlepší kvalita|Do 2400 pikseli, najlepsza jakość
Up to 1600 pixels, right for e-readers and tablets|Bis 1600 Pixel, passend für E-Reader und Tablets|Jusqu’à 1600 pixels, idéal pour liseuses et tablettes|Hasta 1600 píxeles, ideal para lectores y tabletas|Do 1600 pixelů, vhodné pro čtečky a tablety|Do 1600 pikseli, odpowiednie dla czytników i tabletów
Up to 1000 pixels, for sending by e-mail|Bis 1000 Pixel, zum Versenden per E-Mail|Jusqu’à 1000 pixels, pour l’envoi par e-mail|Hasta 1000 píxeles, para enviar por correo|Do 1000 pixelů, pro odeslání e-mailem|Do 1000 pikseli, do wysyłania e-mailem
no change|keine Änderung|aucun changement|sin cambios|beze změny|bez zmian
Pictures now: {n}|Bilder jetzt: {n}|Images actuelles : {n}|Imágenes ahora: {n}|Obrázky nyní: {n}|Obrazy teraz: {n}
Making pictures smaller…|Bilder werden verkleinert…|Réduction des images…|Reduciendo imágenes…|Zmenšování obrázků…|Zmniejszanie obrazów…
The pictures are already small enough.|Die Bilder sind schon klein genug.|Les images sont déjà assez petites.|Las imágenes ya son lo bastante pequeñas.|Obrázky už jsou dost malé.|Obrazy są już wystarczająco małe.
Pictures: {a} → {b}|Bilder: {a} → {b}|Images : {a} → {b}|Imágenes: {a} → {b}|Obrázky: {a} → {b}|Obrazy: {a} → {b}
Place in the book|Stelle im Buch|Endroit du livre|Lugar del libro|Místo v knize|Miejsce w książce
First row is a heading|Erste Zeile ist Überschrift|La première ligne est un en-tête|La primera fila es encabezado|První řádek je záhlaví|Pierwszy wiersz to nagłówek
Rows|Zeilen|Lignes|Filas|Řádky|Wiersze
Non-breaking space|Geschütztes Leerzeichen|Espace insécable|Espacio de no separación|Nezlomitelná mezera|Twarda spacja
Soft hyphen|Weiches Trennzeichen|Trait d’union conditionnel|Guion opcional|Měkký spojovník|Miękki łącznik
Narrow space|Schmales Leerzeichen|Espace fine|Espacio fino|Úzká mezera|Wąska spacja
Special characters|Sonderzeichen|Caractères spéciaux|Caracteres especiales|Speciální znaky|Znaki specjalne
"{name}" is not a picture that can be read.|„{name}“ ist kein lesbares Bild.|« {name} » n’est pas une image lisible.|«{name}» no es una imagen que se pueda leer.|„{name}“ není čitelný obrázek.|„{name}” nie jest obrazem, który można odczytać.
Start writing…|Schreib los…|Commencez à écrire…|Empieza a escribir…|Začněte psát…|Zacznij pisać…
Edit picture|Bild bearbeiten|Modifier l’image|Editar imagen|Upravit obrázek|Edycja obrazu
Delete picture|Bild löschen|Supprimer l’image|Eliminar imagen|Odstranit obrázek|Usuń obraz
Insert character|Zeichen einfügen|Insérer un caractère|Insertar carácter|Vložit znak|Wstaw znak
Insert row|Zeile einfügen|Insérer une ligne|Insertar fila|Vložit řádek|Wstaw wiersz
Edit table|Tabelle bearbeiten|Modifier le tableau|Editar tabla|Upravit tabulku|Edycja tabeli
E-reader|E-Reader|Liseuse|Lector electrónico|Čtečka|Czytnik
Phone|Handy|Téléphone|Móvil|Telefon|Telefon
Volume|Band|Tome|Volumen|Díl|Tom
Editor|Herausgeber|Direction|Edición|Editor|Redakcja
Open recent|Zuletzt geöffnet|Ouvrir un livre récent|Abrir reciente|Otevřít nedávné|Otwórz ostatnie
"""
S = {}
for line in TABLE.strip().splitlines():
    if line.startswith("# "):
        continue
    key, *values = line.split("|")
    assert len(values) == len(LANGS), line
    assert key not in S, f"twice: {key}"
    S[key] = values

ROOT = Path(__file__).resolve().parent.parent
for i, lang in enumerate(LANGS):
    lines = [f"// E-book Studio · {lang} (generated by tests/i18n_src.py)", "export default {"]
    lines += [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v[i], ensure_ascii=False)}," for k, v in S.items()]
    (ROOT / "js" / f"i18n-{lang}.js").write_text("\n".join([*lines, "};"]) + "\n", encoding="utf-8")
print(len(S), "strings x", len(LANGS), "languages")
