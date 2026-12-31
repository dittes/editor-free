#!/usr/bin/env python3
"""Source of Color Studio's translation tables. Run it to regenerate js/i18n-<lang>.js.

  python3 tests/i18n_src.py

One line per string: English | de | fr | es | cs | pl. German uses the informal "du".
"""
from pathlib import Path
import json, re

LANGS = ["de", "fr", "es", "cs", "pl"]
SAME = ["HEX", "RGB", "HSL", "HSB", "OKLCH", "LAB", "CMYK", "JSON", "SVG", "1 px", "5 px", "11 px"]
S = """
Privacy|Datenschutz|Confidentialité|Privacidad|Ochrana soukromí|Prywatność
Imprint|Impressum|Mentions légales|Aviso legal|Tiráž|Nota prawna
Space|Leertaste|Espace|Espacio|Mezerník|Spacja
Home key|Pos1|Début|Inicio|Home|Home
End key|Ende|Fin|Fin|End|End
Ctrl|Strg|Ctrl|Ctrl|Ctrl|Ctrl
Del|Entf|Suppr|Supr|Del|Del
Shift|Umschalt|Maj|Mayús|Shift|Shift
Custom colour|Eigene Farbe|Couleur personnalisée|Color personalizado|Vlastní barva|Własny kolor
No colour|Keine Farbe|Aucune couleur|Sin color|Bez barvy|Bez koloru
OK|OK|OK|Aceptar|OK|OK
Close|Schließen|Fermer|Cerrar|Zavřít|Zamknij
Cancel|Abbrechen|Annuler|Cancelar|Zrušit|Anuluj
Save|Speichern|Enregistrer|Guardar|Uložit|Zapisz
Save changes?|Änderungen speichern?|Enregistrer les modifications ?|¿Guardar los cambios?|Uložit změny?|Zapisać zmiany?
Do you want to save the changes to "{name}" before closing?|Möchtest du die Änderungen an „{name}“ vor dem Schließen speichern?|Voulez-vous enregistrer les modifications de « {name} » avant de fermer ?|¿Quieres guardar los cambios en «{name}» antes de cerrar?|Chcete před zavřením uložit změny v „{name}“?|Czy zapisać zmiany w „{name}” przed zamknięciem?
Don't save|Nicht speichern|Ne pas enregistrer|No guardar|Neukládat|Nie zapisuj
Menu|Menü|Menu|Menú|Nabídka|Menu
File|Datei|Fichier|Archivo|Soubor|Plik
Edit|Bearbeiten|Édition|Editar|Úpravy|Edycja
View|Ansicht|Affichage|Ver|Zobrazení|Widok
Help|Hilfe|Aide|Ayuda|Nápověda|Pomoc
Open|Öffnen|Ouvrir|Abrir|Otevřít|Otwórz
Open…|Öffnen…|Ouvrir…|Abrir…|Otevřít…|Otwórz…
Open recent|Zuletzt geöffnet|Ouvrir un fichier récent|Abrir reciente|Otevřít nedávné|Otwórz ostatnie
Save as|Speichern unter|Enregistrer sous|Guardar como|Uložit jako|Zapisz jako
Save as…|Speichern unter…|Enregistrer sous…|Guardar como…|Uložit jako…|Zapisz jako…
Saved|Gespeichert|Enregistré|Guardado|Uloženo|Zapisano
Saved as {name}|Gespeichert als {name}|Enregistré sous {name}|Guardado como {name}|Uloženo jako {name}|Zapisano jako {name}
Export|Exportieren|Exporter|Exportar|Exportovat|Eksportuj
Export…|Exportieren…|Exporter…|Exportar…|Exportovat…|Eksportuj…
Exporting…|Wird exportiert…|Exportation…|Exportando…|Exportuje se…|Eksportowanie…
The export failed: {msg}|Der Export ist fehlgeschlagen: {msg}|L’exportation a échoué : {msg}|La exportación ha fallado: {msg}|Export se nezdařil: {msg}|Eksport nie powiódł się: {msg}
Download|Herunterladen|Télécharger|Descargar|Stáhnout|Pobierz
Undo|Rückgängig|Annuler l’action|Deshacer|Zpět|Cofnij
Redo|Wiederholen|Rétablir|Rehacer|Znovu|Ponów
Undo: {what}|Rückgängig: {what}|Annulé : {what}|Deshecho: {what}|Zpět: {what}|Cofnięto: {what}
Redo: {what}|Wiederholt: {what}|Rétabli : {what}|Rehecho: {what}|Znovu: {what}|Ponowiono: {what}
Copy|Kopieren|Copier|Copiar|Kopírovat|Kopiuj
Language|Sprache|Langue|Idioma|Jazyk|Język
Theme|Farbschema|Thème|Tema|Motiv|Motyw
Light|Hell|Clair|Claro|Světlé|Jasny
Dark|Dunkel|Sombre|Oscuro|Tmavé|Ciemny
Same as system|Wie im System|Comme le système|Igual que el sistema|Podle systému|Jak w systemie
Light mode|Heller Modus|Mode clair|Modo claro|Světlý režim|Tryb jasny
Dark mode|Dunkler Modus|Mode sombre|Modo oscuro|Tmavý režim|Tryb ciemny
Toggle dark mode|Hell/Dunkel umschalten|Basculer le mode sombre|Cambiar modo oscuro|Přepnout tmavý režim|Przełącz tryb ciemny
Full screen|Vollbild|Plein écran|Pantalla completa|Celá obrazovka|Pełny ekran
Sidebar|Seitenleiste|Barre latérale|Barra lateral|Postranní panel|Panel boczny
Properties panel|Eigenschaften|Panneau des propriétés|Panel de propiedades|Panel vlastností|Panel właściwości
Keyboard shortcuts|Tastenkürzel|Raccourcis clavier|Atajos de teclado|Klávesové zkratky|Skróty klawiszowe
About Color Studio|Über Color Studio|À propos de Color Studio|Acerca de Color Studio|O aplikaci Color Studio|O Color Studio
Clear list|Liste leeren|Vider la liste|Vaciar lista|Vymazat seznam|Wyczyść listę
Remove from list|Aus der Liste entfernen|Retirer de la liste|Quitar de la lista|Odebrat ze seznamu|Usuń z listy
or|oder|ou|o|nebo|lub
Offline · private|Offline · privat|Hors ligne · privé|Sin conexión · privado|Offline · soukromé|Offline · prywatnie
Your files are processed on this computer and are never uploaded.|Deine Dateien werden auf diesem Computer verarbeitet und nie hochgeladen.|Vos fichiers sont traités sur cet ordinateur et ne sont jamais envoyés.|Tus archivos se procesan en este ordenador y nunca se suben.|Vaše soubory se zpracovávají v tomto počítači a nikam se nenahrávají.|Twoje pliki są przetwarzane na tym komputerze i nigdy nie są wysyłane.
This file is no longer available. Open it again from your computer.|Diese Datei ist nicht mehr verfügbar. Öffne sie erneut von deinem Computer.|Ce fichier n’est plus disponible. Ouvrez-le à nouveau depuis votre ordinateur.|Este archivo ya no está disponible. Ábrelo de nuevo desde tu ordenador.|Tento soubor už není dostupný. Otevřete ho znovu z počítače.|Ten plik nie jest już dostępny. Otwórz go ponownie z komputera.
"{name}" could not be opened. The file may be damaged.|„{name}“ konnte nicht geöffnet werden. Die Datei ist möglicherweise beschädigt.|Impossible d’ouvrir « {name} ». Le fichier est peut-être endommagé.|No se pudo abrir «{name}». El archivo puede estar dañado.|Soubor „{name}“ se nepodařilo otevřít. Může být poškozený.|Nie udało się otworzyć „{name}”. Plik może być uszkodzony.
"{name}" could not be opened. Use JPG, PNG, WebP, AVIF or SVG pictures.|„{name}“ konnte nicht geöffnet werden. Verwende Bilder als JPG, PNG, WebP, AVIF oder SVG.|Impossible d’ouvrir « {name} ». Utilisez des images JPG, PNG, WebP, AVIF ou SVG.|No se pudo abrir «{name}». Usa imágenes JPG, PNG, WebP, AVIF o SVG.|Soubor „{name}“ se nepodařilo otevřít. Použijte obrázky JPG, PNG, WebP, AVIF nebo SVG.|Nie udało się otworzyć „{name}”. Użyj obrazów JPG, PNG, WebP, AVIF lub SVG.
No colours found in "{name}".|Keine Farben in „{name}“ gefunden.|Aucune couleur trouvée dans « {name} ».|No se han encontrado colores en «{name}».|V souboru „{name}“ nebyly nalezeny žádné barvy.|Nie znaleziono kolorów w „{name}”.
{m} colours found, the first {n} were taken.|{m} Farben gefunden, die ersten {n} wurden übernommen.|{m} couleurs trouvées, les {n} premières ont été reprises.|{m} colores encontrados; se han tomado los primeros {n}.|Nalezeno barev: {m}, převzato prvních {n}.|Znalezione kolory: {m}, użyto pierwszych {n}.
{n} colours read from "{name}".|{n} Farben aus „{name}“ gelesen.|{n} couleurs lues dans « {name} ».|{n} colores leídos de «{name}».|Načteno barev ze souboru „{name}“: {n}.|Kolory wczytane z „{name}”: {n}.
{n} colours added|{n} Farben hinzugefügt|{n} couleurs ajoutées|{n} colores añadidos|Přidáno barev: {n}|Dodane kolory: {n}
{n} colours|{n} Farben|{n} couleurs|{n} colores|Barvy: {n}|Kolory: {n}
1 colour|1 Farbe|1 couleur|1 color|1 barva|1 kolor
Palettes and pictures|Paletten und Bilder|Palettes et images|Paletas e imágenes|Palety a obrázky|Palety i obrazy
A palette holds up to {n} colours.|Eine Palette fasst bis zu {n} Farben.|Une palette contient jusqu’à {n} couleurs.|Una paleta admite hasta {n} colores.|Paleta pojme nejvýše {n} barev.|Paleta mieści do {n} kolorów.
Copied: {text}|Kopiert: {text}|Copié : {text}|Copiado: {text}|Zkopírováno: {text}|Skopiowano: {text}
Added: {text}|Hinzugefügt: {text}|Ajouté : {text}|Añadido: {text}|Přidáno: {text}|Dodano: {text}
Your browser does not allow copying here.|Dein Browser erlaubt hier kein Kopieren.|Votre navigateur n’autorise pas la copie ici.|Tu navegador no permite copiar aquí.|Váš prohlížeč zde nedovoluje kopírování.|Twoja przeglądarka nie pozwala tu kopiować.
Your browser cannot pick colours from the screen. Open a picture instead.|Dein Browser kann keine Farben vom Bildschirm aufnehmen. Öffne stattdessen ein Bild.|Votre navigateur ne peut pas prélever de couleurs à l’écran. Ouvrez plutôt une image.|Tu navegador no puede tomar colores de la pantalla. Abre una imagen.|Váš prohlížeč neumí snímat barvy z obrazovky. Otevřete místo toho obrázek.|Twoja przeglądarka nie potrafi pobierać kolorów z ekranu. Otwórz zamiast tego obraz.

Palette|Palette|Palette|Paleta|Paleta|Paleta
New palette|Neue Palette|Nouvelle palette|Nueva paleta|Nová paleta|Nowa paleta
Shared palette|Geteilte Palette|Palette partagée|Paleta compartida|Sdílená paleta|Udostępniona paleta
Colour|Farbe|Couleur|Color|Barva|Kolor
Wheel|Farbkreis|Cercle|Círculo|Kruh|Koło
Picture|Bild|Image|Imagen|Obrázek|Obraz
Shades|Abstufungen|Nuances|Tonos|Odstíny|Odcienie
Contrast|Kontrast|Contraste|Contraste|Kontrast|Kontrast
Gradient|Verlauf|Dégradé|Degradado|Přechod|Gradient
Preview|Vorschau|Aperçu|Vista previa|Náhled|Podgląd
Mix|Mischen|Mélanger|Mezclar|Míchat|Mieszaj
Mix new colours|Neue Farben mischen|Mélanger de nouvelles couleurs|Mezclar colores nuevos|Namíchat nové barvy|Wymieszaj nowe kolory
Harmony|Harmonie|Harmonie|Armonía|Harmonie|Harmonia
Base|Grundfarbe|Base|Base|Základ|Baza
Complementary|Komplementär|Complémentaire|Complementario|Doplňková|Dopełniająca
Analogous|Analog|Analogue|Análogo|Analogická|Analogiczna
Triadic|Triadisch|Triadique|Tríada|Triáda|Triada
Split complementary|Geteilt komplementär|Complémentaire divisée|Complementario dividido|Dělená doplňková|Rozszczepiona dopełniająca
Tetradic|Tetradisch|Tétradique|Tétrada|Tetráda|Tetrada
Square|Quadratisch|Carré|Cuadrado|Čtverec|Kwadrat
Monochromatic|Monochrom|Monochrome|Monocromático|Monochromatická|Monochromatyczna
Free (each colour on its own)|Frei (jede Farbe für sich)|Libre (chaque couleur à part)|Libre (cada color por separado)|Volně (každá barva zvlášť)|Swobodnie (każdy kolor osobno)
Hue|Farbton|Teinte|Tono|Odstín|Barwa
Base hue|Grundfarbton|Teinte de base|Tono base|Základní odstín|Barwa bazowa
Saturation|Sättigung|Saturation|Saturación|Sytost|Nasycenie
Lightness|Helligkeit|Luminosité|Luminosidad|Světlost|Jasność
Colourfulness|Buntheit|Intensité|Intensidad|Barevnost|Intensywność
Number of colours|Anzahl der Farben|Nombre de couleurs|Número de colores|Počet barev|Liczba kolorów
Angle|Winkel|Angle|Ángulo|Úhel|Kąt
Colour wheel|Farbkreis|Cercle chromatique|Círculo cromático|Barevný kruh|Koło barw
Screen (RGB)|Bildschirm (RGB)|Écran (RGB)|Pantalla (RGB)|Obrazovka (RGB)|Ekran (RGB)
Paint (RYB)|Malfarben (RYB)|Peinture (RYB)|Pintura (RYB)|Malířský (RYB)|Farby (RYB)
Red|Rot|Rouge|Rojo|Červená|Czerwony
Green|Grün|Vert|Verde|Zelená|Zielony
Blue|Blau|Bleu|Azul|Modrá|Niebieski
Yellow|Gelb|Jaune|Amarillo|Žlutá|Żółty
Orange|Orange|Orange|Naranja|Oranžová|Pomarańczowy
Pink|Rosa|Rose|Rosa|Růžová|Różowy
Purple|Violett|Violet|Violeta|Fialová|Fioletowy
Magenta|Magenta|Magenta|Magenta|Purpurová|Magenta
Brown|Braun|Marron|Marrón|Hnědá|Brązowy
Beige|Beige|Beige|Beige|Béžová|Beżowy
Olive|Olivgrün|Olive|Oliva|Olivová|Oliwkowy
Lime|Limettengrün|Citron vert|Lima|Limetková|Limonkowy
Turquoise|Türkis|Turquoise|Turquesa|Tyrkysová|Turkusowy
Sky blue|Himmelblau|Bleu ciel|Azul cielo|Blankytná|Błękitny
Grey|Grau|Gris|Gris|Šedá|Szary
White|Weiß|Blanc|Blanco|Bílá|Biały
Black|Schwarz|Noir|Negro|Černá|Czarny
pale|blass|pâle|pálido|bledá|blady
light|hell|clair|claro|světlá|jasny
dark|dunkel|foncé|oscuro|tmavá|ciemny
Add colour|Farbe hinzufügen|Ajouter une couleur|Añadir color|Přidat barvu|Dodaj kolor
Add matching colour|Passende Farbe hinzufügen|Ajouter une couleur assortie|Añadir color a juego|Přidat ladící barvu|Dodaj pasujący kolor
Add to palette|Zur Palette|Ajouter à la palette|Añadir a la paleta|Přidat do palety|Dodaj do palety
Remove|Entfernen|Retirer|Quitar|Odebrat|Usuń
Remove colour|Farbe entfernen|Retirer la couleur|Quitar color|Odebrat barvu|Usuń kolor
Duplicate|Duplizieren|Dupliquer|Duplicar|Duplikovat|Duplikuj
Duplicate colour|Farbe duplizieren|Dupliquer la couleur|Duplicar color|Duplikovat barvu|Duplikuj kolor
Lock|Sperren|Verrouiller|Bloquear|Zamknout|Zablokuj
Unlock|Entsperren|Déverrouiller|Desbloquear|Odemknout|Odblokuj
Lock colour|Farbe sperren|Verrouiller la couleur|Bloquear color|Zamknout barvu|Zablokuj kolor
Keep when mixing new colours|Beim Mischen behalten|Garder lors du mélange|Conservar al mezclar|Zachovat při míchání|Zachowaj przy mieszaniu
All colours are locked. Unlock one to mix new colours.|Alle Farben sind gesperrt. Entsperre eine, um neu zu mischen.|Toutes les couleurs sont verrouillées. Déverrouillez-en une pour mélanger.|Todos los colores están bloqueados. Desbloquea uno para mezclar.|Všechny barvy jsou zamčené. Pro míchání jednu odemkněte.|Wszystkie kolory są zablokowane. Odblokuj jeden, aby mieszać.
Move colour|Farbe verschieben|Déplacer la couleur|Mover color|Přesunout barvu|Przesuń kolor
Move left|Nach links|Vers la gauche|Mover a la izquierda|Posunout doleva|Przesuń w lewo
Move right|Nach rechts|Vers la droite|Mover a la derecha|Posunout doprava|Przesuń w prawo
Select a colour|Farbe auswählen|Sélectionner une couleur|Seleccionar un color|Vybrat barvu|Wybierz kolor
Copy colour|Farbe kopieren|Copier la couleur|Copiar color|Kopírovat barvu|Kopiuj kolor
Copy all colours|Alle Farben kopieren|Copier toutes les couleurs|Copiar todos los colores|Kopírovat všechny barvy|Kopiuj wszystkie kolory
Copy colours as|Farben kopieren als|Copier les couleurs en|Copiar colores como|Kopírovat barvy jako|Kopiuj kolory jako
Copy link to this palette|Link zu dieser Palette kopieren|Copier le lien de cette palette|Copiar enlace a esta paleta|Kopírovat odkaz na paletu|Kopiuj link do tej palety
Paste colours|Farben einfügen|Coller des couleurs|Pegar colores|Vložit barvy|Wklej kolory
Paste colours or a picture|Farben oder ein Bild einfügen|Coller des couleurs ou une image|Pegar colores o una imagen|Vložit barvy nebo obrázek|Wklej kolory lub obraz
Pasted picture|Eingefügtes Bild|Image collée|Imagen pegada|Vložený obrázek|Wklejony obraz
Pick a colour from the screen|Farbe vom Bildschirm aufnehmen|Prélever une couleur à l’écran|Tomar un color de la pantalla|Nabrat barvu z obrazovky|Pobierz kolor z ekranu
Sort by lightness|Nach Helligkeit sortieren|Trier par luminosité|Ordenar por luminosidad|Seřadit podle světlosti|Sortuj według jasności
Sort by hue|Nach Farbton sortieren|Trier par teinte|Ordenar por tono|Seřadit podle odstínu|Sortuj według barwy
Sort colours|Farben sortieren|Trier les couleurs|Ordenar colores|Seřadit barvy|Sortuj kolory
Adjust base colour|Grundfarbe anpassen|Ajuster la couleur de base|Ajustar el color base|Upravit základní barvu|Dostosuj kolor bazowy
Turn the wheel|Farbkreis drehen|Tourner le cercle|Girar el círculo|Otočit kruh|Obróć koło
Edit colour|Farbe bearbeiten|Modifier la couleur|Editar color|Upravit barvu|Edytuj kolor
Rename colour|Farbe umbenennen|Renommer la couleur|Cambiar nombre del color|Přejmenovat barvu|Zmień nazwę koloru
Move sample|Messpunkt verschieben|Déplacer le point|Mover la muestra|Přesunout vzorek|Przesuń próbkę
Use palette|Palette übernehmen|Utiliser la palette|Usar paleta|Použít paletu|Użyj palety
Fix contrast|Kontrast korrigieren|Corriger le contraste|Corregir contraste|Opravit kontrast|Popraw kontrast
Gradient angle|Verlaufswinkel|Angle du dégradé|Ángulo del degradado|Úhel přechodu|Kąt gradientu
Gradient type|Verlaufsart|Type de dégradé|Tipo de degradado|Typ přechodu|Typ gradientu
Smooth gradient|Weicher Verlauf|Dégradé doux|Degradado suave|Plynulý přechod|Płynny gradient

From one colour|Aus einer Farbe|À partir d’une couleur|A partir de un color|Z jedné barvy|Z jednego koloru
Enter one colour and choose a matching palette.|Gib eine Farbe ein und wähle eine passende Palette.|Saisissez une couleur et choisissez une palette assortie.|Introduce un color y elige una paleta a juego.|Zadejte jednu barvu a vyberte ladící paletu.|Podaj jeden kolor i wybierz pasującą paletę.
Not a colour yet. Try #9AE92B, rgb(154 233 43) or teal.|Noch keine Farbe. Versuche #9AE92B, rgb(154 233 43) oder teal.|Ce n’est pas encore une couleur. Essayez #9AE92B, rgb(154 233 43) ou teal.|Aún no es un color. Prueba #9AE92B, rgb(154 233 43) o teal.|To zatím není barva. Zkuste #9AE92B, rgb(154 233 43) nebo teal.|To jeszcze nie kolor. Spróbuj #9AE92B, rgb(154 233 43) lub teal.
Choose a colour|Farbe wählen|Choisir une couleur|Elegir un color|Vybrat barvu|Wybierz kolor
Interface set|Oberflächen-Set|Jeu pour interface|Conjunto de interfaz|Sada pro rozhraní|Zestaw interfejsu
Main, second and accent colour with light and dark neutrals|Haupt-, Zweit- und Akzentfarbe mit hellem und dunklem Neutralton|Couleur principale, secondaire et d’accent avec neutres clair et foncé|Color principal, secundario y de acento con neutros claro y oscuro|Hlavní, druhá a zvýrazňující barva se světlou a tmavou neutrální|Kolor główny, drugi i akcent z jasnym i ciemnym neutralnym
Tints and shades|Helle und dunkle Töne|Teintes claires et foncées|Tonos claros y oscuros|Světlé a tmavé tóny|Jasne i ciemne tony
Pastel|Pastell|Pastel|Pastel|Pastelové|Pastelowe
Muted|Gedämpft|Sourd|Apagado|Tlumené|Stonowane
Rich and dark|Satt und dunkel|Riche et sombre|Intenso y oscuro|Syté a tmavé|Głębokie i ciemne
Dark with a highlight|Dunkel mit Glanzpunkt|Sombre avec un éclat|Oscuro con un toque de luz|Tmavé se zvýrazněním|Ciemne z akcentem
Hue journey|Farbtonreise|Voyage de teintes|Viaje de tonos|Cesta odstínů|Podróż przez barwy
Sample palettes|Beispielpaletten|Exemples de palettes|Paletas de muestra|Ukázkové palety|Przykładowe palety
Named colours|Benannte Farben|Couleurs nommées|Colores con nombre|Pojmenované barvy|Nazwane kolory
My palettes|Meine Paletten|Mes palettes|Mis paletas|Moje palety|Moje palety
All|Alle|Toutes|Todas|Všechny|Wszystkie
Nature|Natur|Nature|Naturaleza|Příroda|Natura
Warm|Warm|Chaud|Cálido|Teplé|Ciepłe
Cool|Kühl|Froid|Frío|Chladné|Chłodne
Bold|Kräftig|Vif|Atrevido|Výrazné|Wyraziste
Retro|Retro|Rétro|Retro|Retro|Retro
Interface|Oberfläche|Interface|Interfaz|Rozhraní|Interfejs
Search|Suchen|Rechercher|Buscar|Hledat|Szukaj
Search, e.g. blue|Suchen, z. B. blue|Rechercher, p. ex. blue|Buscar, p. ej. blue|Hledat, např. blue|Szukaj, np. blue
The colour names every browser knows. Click one to add it.|Die Farbnamen, die jeder Browser kennt. Klicke auf eine Farbe, um sie hinzuzufügen.|Les noms de couleur que tous les navigateurs connaissent. Cliquez pour ajouter.|Los nombres de color que conoce todo navegador. Haz clic en uno para añadirlo.|Názvy barev, které zná každý prohlížeč. Kliknutím barvu přidáte.|Nazwy kolorów znane każdej przeglądarce. Kliknij, aby dodać.
Nothing found.|Nichts gefunden.|Aucun résultat.|Sin resultados.|Nic nenalezeno.|Nic nie znaleziono.
Keep the open palette|Offene Palette merken|Garder la palette ouverte|Guardar la paleta abierta|Uchovat otevřenou paletu|Zachowaj otwartą paletę
Keep in My palettes|In „Meine Paletten“ merken|Garder dans Mes palettes|Guardar en Mis paletas|Uchovat v Moje palety|Zachowaj w Moje palety
Your collection stays in this browser. Save a file to keep a palette for good.|Deine Sammlung bleibt in diesem Browser. Speichere eine Datei, um eine Palette dauerhaft zu behalten.|Votre collection reste dans ce navigateur. Enregistrez un fichier pour garder une palette durablement.|Tu colección se queda en este navegador. Guarda un archivo para conservar una paleta para siempre.|Vaše sbírka zůstává v tomto prohlížeči. Pro trvalé uchování paletu uložte do souboru.|Twoja kolekcja zostaje w tej przeglądarce. Zapisz plik, aby zachować paletę na stałe.
No palettes yet|Noch keine Paletten|Aucune palette pour l’instant|Aún no hay paletas|Zatím žádné palety|Brak palet
Added to My palettes|Zu „Meine Paletten“ hinzugefügt|Ajoutée à Mes palettes|Añadida a Mis paletas|Přidáno do Moje palety|Dodano do Moje palety
This palette is already in your collection.|Diese Palette ist schon in deiner Sammlung.|Cette palette est déjà dans votre collection.|Esta paleta ya está en tu colección.|Tato paleta už ve sbírce je.|Ta paleta jest już w kolekcji.
Open or create a palette first.|Öffne oder erstelle zuerst eine Palette.|Ouvrez ou créez d’abord une palette.|Abre o crea primero una paleta.|Nejprve otevřete nebo vytvořte paletu.|Najpierw otwórz lub utwórz paletę.

Colours from a picture|Farben aus einem Bild|Couleurs d’une image|Colores de una imagen|Barvy z obrázku|Kolory z obrazu
Colours from a picture…|Farben aus einem Bild…|Couleurs d’une image…|Colores de una imagen…|Barvy z obrázku…|Kolory z obrazu…
Colours from the picture|Farben aus dem Bild|Couleurs de l’image|Colores de la imagen|Barvy z obrázku|Kolory z obrazu
Finding the colours…|Farben werden gesucht…|Recherche des couleurs…|Buscando los colores…|Hledají se barvy…|Wyszukiwanie kolorów…
Drop a picture here|Lege hier ein Bild ab|Déposez une image ici|Suelta aquí una imagen|Přetáhněte sem obrázek|Upuść tutaj obraz
or click to choose one, or paste it with the keyboard|oder klicke, um eines auszuwählen, oder füge es per Tastatur ein|ou cliquez pour en choisir une, ou collez-la au clavier|o haz clic para elegir una, o pégala con el teclado|nebo klikněte a vyberte ho, případně ho vložte klávesnicí|lub kliknij, aby wybrać, albo wklej z klawiatury
Try an example picture|Probiere ein Beispielbild|Essayez une image d’exemple|Prueba una imagen de ejemplo|Vyzkoušejte ukázkový obrázek|Wypróbuj przykładowy obraz
Desert sunset|Wüste am Abend|Coucher de soleil au désert|Atardecer en el desierto|Západ slunce v poušti|Zachód słońca na pustyni
Harbour|Hafen|Port|Puerto|Přístav|Port
Flower meadow|Blumenwiese|Prairie fleurie|Prado de flores|Rozkvetlá louka|Kwietna łąka
Fruit bowl|Obstschale|Coupe de fruits|Frutero|Mísa ovoce|Misa owoców
Mood|Stimmung|Ambiance|Ambiente|Nálada|Nastrój
Balanced|Ausgewogen|Équilibré|Equilibrado|Vyvážené|Zrównoważony
Largest areas|Größte Flächen|Plus grandes surfaces|Áreas más grandes|Největší plochy|Największe obszary
Vivid|Leuchtend|Éclatant|Vivo|Živé|Żywy
Sample size|Messfeld|Zone prélevée|Área de muestra|Velikost vzorku|Wielkość próbki
Other picture…|Anderes Bild…|Autre image…|Otra imagen…|Jiný obrázek…|Inny obraz…
Drag a ring to another spot, or click the picture to add a colour.|Ziehe einen Ring an eine andere Stelle oder klicke ins Bild, um eine Farbe hinzuzufügen.|Faites glisser un anneau ailleurs, ou cliquez sur l’image pour ajouter une couleur.|Arrastra un anillo a otro punto o haz clic en la imagen para añadir un color.|Přetáhněte kroužek jinam, nebo kliknutím do obrázku přidejte barvu.|Przeciągnij pierścień w inne miejsce lub kliknij obraz, aby dodać kolor.

Eleven steps from very light to very dark for every colour. The ring marks your colour. Click a step to copy it.|Elf Stufen von sehr hell bis sehr dunkel für jede Farbe. Der Ring zeigt deine Farbe. Klicke auf eine Stufe, um sie zu kopieren.|Onze niveaux, de très clair à très foncé, pour chaque couleur. L’anneau marque votre couleur. Cliquez sur un niveau pour le copier.|Once pasos de muy claro a muy oscuro para cada color. El anillo marca tu color. Haz clic en un paso para copiarlo.|Jedenáct stupňů od velmi světlého po velmi tmavý pro každou barvu. Kroužek označuje vaši barvu. Kliknutím stupeň zkopírujete.|Jedenaście stopni od bardzo jasnego do bardzo ciemnego dla każdego koloru. Pierścień oznacza twój kolor. Kliknij stopień, aby go skopiować.
Checks whether text is readable, following the web accessibility rules (WCAG 2).|Prüft nach den Regeln für barrierefreie Websites (WCAG 2), ob Text lesbar ist.|Vérifie si le texte est lisible selon les règles d’accessibilité du web (WCAG 2).|Comprueba si el texto se lee bien según las reglas de accesibilidad web (WCAG 2).|Kontroluje čitelnost textu podle pravidel přístupnosti webu (WCAG 2).|Sprawdza, czy tekst jest czytelny według zasad dostępności stron (WCAG 2).
All combinations|Alle Kombinationen|Toutes les combinaisons|Todas las combinaciones|Všechny kombinace|Wszystkie kombinacje
Rows are text colours, columns are backgrounds. Click a field to see it above.|Zeilen sind Textfarben, Spalten sind Hintergründe. Klicke auf ein Feld, um es oben zu sehen.|Les lignes sont les couleurs du texte, les colonnes les fonds. Cliquez sur une case pour la voir au-dessus.|Las filas son colores de texto y las columnas, fondos. Haz clic en un campo para verlo arriba.|Řádky jsou barvy textu, sloupce pozadí. Kliknutím na pole ho zobrazíte nahoře.|Wiersze to kolory tekstu, kolumny to tła. Kliknij pole, aby zobaczyć je powyżej.
Colour vision|Farbsehen|Vision des couleurs|Visión del color|Barevné vidění|Widzenie barw
How the palette looks to people who see colours differently.|So sieht die Palette für Menschen aus, die Farben anders sehen.|Voici la palette pour les personnes qui voient les couleurs autrement.|Así ven la paleta las personas que perciben los colores de otra forma.|Jak paletu vidí lidé, kteří vnímají barvy jinak.|Tak widzą paletę osoby, które inaczej postrzegają kolory.
Large headline|Große Überschrift|Grand titre|Titular grande|Velký nadpis|Duży nagłówek
This is how normal text reads in these two colours. Short lines and good contrast make it easy on the eyes.|So liest sich normaler Text in diesen beiden Farben. Kurze Zeilen und guter Kontrast schonen die Augen.|Voici un texte normal dans ces deux couleurs. Des lignes courtes et un bon contraste reposent les yeux.|Así se lee un texto normal en estos dos colores. Las líneas cortas y un buen contraste cansan menos la vista.|Takto se čte běžný text v těchto dvou barvách. Krátké řádky a dobrý kontrast šetří oči.|Tak czyta się zwykły tekst w tych dwóch kolorach. Krótkie wiersze i dobry kontrast nie męczą oczu.
Button|Schaltfläche|Bouton|Botón|Tlačítko|Przycisk
Text|Text|Texte|Texto|Text|Tekst
Background|Hintergrund|Fond|Fondo|Pozadí|Tło
Swap|Tauschen|Inverser|Intercambiar|Prohodit|Zamień
Excellent|Sehr gut|Excellent|Excelente|Výborné|Doskonały
Good|Gut|Bon|Bueno|Dobré|Dobry
Large text only|Nur großer Text|Grand texte seulement|Solo texto grande|Jen velký text|Tylko duży tekst
Too low|Zu gering|Trop faible|Insuficiente|Příliš nízký|Za niski
Normal text|Normaler Text|Texte normal|Texto normal|Běžný text|Zwykły tekst
Large text (from 24 px)|Großer Text (ab 24 px)|Grand texte (dès 24 px)|Texto grande (desde 24 px)|Velký text (od 24 px)|Duży tekst (od 24 px)
Icons and borders|Symbole und Rahmen|Icônes et bordures|Iconos y bordes|Ikony a okraje|Ikony i obramowania
Change to {hex} to pass|Zum Bestehen auf {hex} ändern|Passer à {hex} pour réussir|Cambiar a {hex} para aprobar|Změnit na {hex}, aby vyhověl|Zmień na {hex}, aby spełnić
Full colour vision|Volles Farbsehen|Vision complète|Visión completa|Plné barevné vidění|Pełne widzenie barw
Red-blind (protanopia)|Rotblind (Protanopie)|Sans rouge (protanopie)|Sin rojo (protanopia)|Bez červené (protanopie)|Bez czerwieni (protanopia)
Green-blind (deuteranopia)|Grünblind (Deuteranopie)|Sans vert (deutéranopie)|Sin verde (deuteranopia)|Bez zelené (deuteranopie)|Bez zieleni (deuteranopia)
Blue-blind (tritanopia)|Blaublind (Tritanopie)|Sans bleu (tritanopie)|Sin azul (tritanopia)|Bez modré (tritanopie)|Bez błękitu (tritanopia)
No colour (achromatopsia)|Farbenblind (Achromatopsie)|Sans couleur (achromatopsie)|Sin color (acromatopsia)|Bez barev (achromatopsie)|Bez barw (achromatopsja)
Hard to tell apart: {list}|Schwer zu unterscheiden: {list}|Difficiles à distinguer : {list}|Difíciles de distinguir: {list}|Těžko rozlišitelné: {list}|Trudne do odróżnienia: {list}
All colours stay distinct|Alle Farben bleiben unterscheidbar|Toutes les couleurs restent distinctes|Todos los colores se distinguen|Všechny barvy zůstávají rozlišitelné|Wszystkie kolory są rozróżnialne
Type|Art|Type|Tipo|Typ|Typ
Linear|Linear|Linéaire|Lineal|Lineární|Liniowy
Radial|Radial|Radial|Radial|Kruhový|Promienisty
Conic|Konisch|Conique|Cónico|Kuželový|Stożkowy
Smooth blending without grey middle|Weich mischen, ohne graue Mitte|Fondu doux, sans milieu gris|Mezcla suave sin centro gris|Plynulé míchání bez šedého středu|Płynne mieszanie bez szarego środka
Copy CSS|CSS kopieren|Copier le CSS|Copiar CSS|Kopírovat CSS|Kopiuj CSS
Save as picture…|Als Bild speichern…|Enregistrer en image…|Guardar como imagen…|Uložit jako obrázek…|Zapisz jako obraz…
Save gradient as picture|Verlauf als Bild speichern|Enregistrer le dégradé en image|Guardar degradado como imagen|Uložit přechod jako obrázek|Zapisz gradient jako obraz
Size|Größe|Taille|Tamaño|Velikost|Rozmiar
File type|Dateityp|Type de fichier|Tipo de archivo|Typ souboru|Typ pliku
Desktop 1920 × 1080|Desktop 1920 × 1080|Bureau 1920 × 1080|Escritorio 1920 × 1080|Plocha 1920 × 1080|Pulpit 1920 × 1080
4K 3840 × 2160|4K 3840 × 2160|4K 3840 × 2160|4K 3840 × 2160|4K 3840 × 2160|4K 3840 × 2160
Phone 1170 × 2532|Handy 1170 × 2532|Téléphone 1170 × 2532|Móvil 1170 × 2532|Telefon 1170 × 2532|Telefon 1170 × 2532
Square 1080 × 1080|Quadrat 1080 × 1080|Carré 1080 × 1080|Cuadrado 1080 × 1080|Čtverec 1080 × 1080|Kwadrat 1080 × 1080
Link preview 1200 × 630|Linkvorschau 1200 × 630|Aperçu de lien 1200 × 630|Vista de enlace 1200 × 630|Náhled odkazu 1200 × 630|Podgląd linku 1200 × 630

Your palette on typical designs.|Deine Palette in typischen Entwürfen.|Votre palette sur des designs courants.|Tu paleta en diseños habituales.|Vaše paleta na typických návrzích.|Twoja paleta w typowych projektach.
Swap roles|Rollen tauschen|Échanger les rôles|Cambiar papeles|Prohodit role|Zamień role
Products|Produkte|Produits|Productos|Produkty|Produkty
Prices|Preise|Tarifs|Precios|Ceny|Ceny
About us|Über uns|À propos|Nosotros|O nás|O nas
Sign in|Anmelden|Connexion|Entrar|Přihlásit|Zaloguj
Bring your ideas to light|Bring deine Ideen ans Licht|Mettez vos idées en lumière|Saca tus ideas a la luz|Dejte svým nápadům světlo|Rozświetl swoje pomysły
Lamps made by hand from paper, wood and a little patience.|Handgemachte Lampen aus Papier, Holz und etwas Geduld.|Des lampes faites main en papier, en bois et avec un peu de patience.|Lámparas hechas a mano con papel, madera y un poco de paciencia.|Ručně vyráběné lampy z papíru, dřeva a trochy trpělivosti.|Lampy robione ręcznie z papieru, drewna i odrobiny cierpliwości.
Shop now|Jetzt kaufen|Acheter|Comprar|Koupit|Kup teraz
Learn more|Mehr erfahren|En savoir plus|Saber más|Zjistit více|Dowiedz się więcej
Paper|Papier|Papier|Papel|Papír|Papier
Wood|Holz|Bois|Madera|Dřevo|Drewno
Glass|Glas|Verre|Vidrio|Sklo|Szkło
from {price}|ab {price}|dès {price}|desde {price}|od {price}|od {price}
Good morning|Guten Morgen|Bonjour|Buenos días|Dobré ráno|Dzień dobry
Today|Heute|Aujourd’hui|Hoy|Dnes|Dzisiaj
Walk|Spazieren gehen|Se promener|Pasear|Procházka|Spacer
Water the plants|Blumen gießen|Arroser les plantes|Regar las plantas|Zalít květiny|Podlać kwiaty
Call grandma|Oma anrufen|Appeler mamie|Llamar a la abuela|Zavolat babičce|Zadzwonić do babci
Open air|Open Air|Plein air|Al aire libre|Pod širým nebem|Pod gołym niebem
Summer festival|Sommerfest|Festival d’été|Festival de verano|Letní festival|Letni festiwal
Visitors|Besucher|Visiteurs|Visitantes|Návštěvníci|Odwiedzający
Design|Design|Design|Diseño|Design|Projektowanie

Name|Name|Nom|Nombre|Název|Nazwa
Adjust|Anpassen|Ajuster|Ajustar|Upravit|Dostosuj
Values|Werte|Valeurs|Valores|Hodnoty|Wartości
Readability|Lesbarkeit|Lisibilité|Legibilidad|Čitelnost|Czytelność
Close relatives|Nahe Verwandte|Proches parentes|Parientes cercanos|Blízké barvy|Bliscy krewni
White text|Weißer Text|Texte blanc|Texto blanco|Bílý text|Biały tekst
Black text|Schwarzer Text|Texte noir|Texto negro|Černý text|Czarny tekst
Use this colour|Diese Farbe verwenden|Utiliser cette couleur|Usar este color|Použít tuto barvu|Użyj tego koloru

Export palette|Palette exportieren|Exporter la palette|Exportar paleta|Exportovat paletu|Eksportuj paletę
Colour format|Farbformat|Format de couleur|Formato de color|Formát barev|Format koloru
With all shades from 50 to 950|Mit allen Abstufungen von 50 bis 950|Avec toutes les nuances de 50 à 950|Con todos los tonos de 50 a 950|Se všemi odstíny od 50 do 950|Ze wszystkimi odcieniami od 50 do 950
CSS variables|CSS-Variablen|Variables CSS|Variables CSS|Proměnné CSS|Zmienne CSS
SCSS variables|SCSS-Variablen|Variables SCSS|Variables SCSS|Proměnné SCSS|Zmienne SCSS
Tailwind CSS theme|Tailwind-CSS-Theme|Thème Tailwind CSS|Tema de Tailwind CSS|Motiv Tailwind CSS|Motyw Tailwind CSS
Design tokens|Design-Tokens|Design tokens (JSON)|Tokens de diseño|Design tokeny|Tokeny projektowe
Plain list|Einfache Liste|Liste simple|Lista simple|Prostý seznam|Zwykła lista
GIMP, Inkscape and Krita (.gpl)|GIMP, Inkscape und Krita (.gpl)|GIMP, Inkscape et Krita (.gpl)|GIMP, Inkscape y Krita (.gpl)|GIMP, Inkscape a Krita (.gpl)|GIMP, Inkscape i Krita (.gpl)
Adobe Swatch Exchange (.ase)|Adobe Swatch Exchange (.ase)|Adobe Swatch Exchange (.ase)|Adobe Swatch Exchange (.ase)|Adobe Swatch Exchange (.ase)|Adobe Swatch Exchange (.ase)
Adobe swatches (.ase)|Adobe-Farbfelder (.ase)|Nuancier Adobe (.ase)|Muestras de Adobe (.ase)|Vzorník Adobe (.ase)|Próbki Adobe (.ase)
Procreate palette (.swatches)|Procreate-Palette (.swatches)|Palette Procreate (.swatches)|Paleta de Procreate (.swatches)|Paleta Procreate (.swatches)|Paleta Procreate (.swatches)
For Procreate on the iPad. It holds up to 30 colours.|Für Procreate auf dem iPad. Sie fasst bis zu 30 Farben.|Pour Procreate sur iPad. Elle contient jusqu'à 30 couleurs.|Para Procreate en el iPad. Admite hasta 30 colores.|Pro Procreate na iPadu. Pojme až 30 barev.|Dla Procreate na iPadzie. Mieści do 30 kolorów.
Unsaved palettes from your last visit|Nicht gespeicherte Paletten vom letzten Besuch|Palettes non enregistrées de votre dernière visite|Paletas sin guardar de tu última visita|Neuložené palety z poslední návštěvy|Niezapisane palety z ostatniej wizyty
Discard all|Alle verwerfen|Tout supprimer|Descartar todo|Zahodit vše|Odrzuć wszystko
Photoshop swatches (.aco)|Photoshop-Farbfelder (.aco)|Nuancier Photoshop (.aco)|Muestras de Photoshop (.aco)|Vzorník Photoshopu (.aco)|Próbki Photoshopa (.aco)
Picture (PNG)|Bild (PNG)|Image (PNG)|Imagen (PNG)|Obrázek (PNG)|Obraz (PNG)
Picture of the palette (PNG)|Bild der Palette (PNG)|Image de la palette (PNG)|Imagen de la paleta (PNG)|Obrázek palety (PNG)|Obraz palety (PNG)
Swatch sheet (SVG)|Farbkarte (SVG)|Planche de couleurs (SVG)|Carta de colores (SVG)|Vzorkovnice (SVG)|Karta kolorów (SVG)
Swatch sheet (PDF)|Farbkarte (PDF)|Planche de couleurs (PDF)|Carta de colores (PDF)|Vzorkovnice (PDF)|Karta kolorów (PDF)
For Photoshop, Illustrator, InDesign and Affinity.|Für Photoshop, Illustrator, InDesign und Affinity.|Pour Photoshop, Illustrator, InDesign et Affinity.|Para Photoshop, Illustrator, InDesign y Affinity.|Pro Photoshop, Illustrator, InDesign a Affinity.|Do Photoshopa, Illustratora, InDesigna i Affinity.
For the Swatches panel of Photoshop.|Für das Bedienfeld „Farbfelder“ in Photoshop.|Pour le panneau Nuancier de Photoshop.|Para el panel Muestras de Photoshop.|Pro panel Vzorník ve Photoshopu.|Do panelu Próbki w Photoshopie.
A clean sheet with all colours and their codes, to share or paste into a document.|Eine Übersicht aller Farben mit Codes, zum Teilen oder Einfügen in ein Dokument.|Une planche nette avec toutes les couleurs et leurs codes, à partager ou à coller dans un document.|Una hoja limpia con todos los colores y sus códigos, para compartir o pegar en un documento.|Přehled všech barev s kódy ke sdílení nebo vložení do dokumentu.|Przejrzysta karta ze wszystkimi kolorami i kodami, do udostępnienia lub wklejenia do dokumentu.
Vector sheet for Figma, Illustrator or Inkscape.|Vektorgrafik für Figma, Illustrator oder Inkscape.|Planche vectorielle pour Figma, Illustrator ou Inkscape.|Hoja vectorial para Figma, Illustrator o Inkscape.|Vektorový list pro Figmu, Illustrator nebo Inkscape.|Karta wektorowa do Figmy, Illustratora lub Inkscape’a.
A4 page to print or send.|A4-Seite zum Drucken oder Verschicken.|Page A4 à imprimer ou à envoyer.|Página A4 para imprimir o enviar.|Stránka A4 k tisku nebo odeslání.|Strona A4 do druku lub wysłania.

Find colours that go together. Everything happens on your computer; nothing is uploaded.|Finde Farben, die zusammenpassen. Alles passiert auf deinem Computer, nichts wird hochgeladen.|Trouvez des couleurs qui vont ensemble. Tout se passe sur votre ordinateur, rien n’est envoyé.|Encuentra colores que combinan. Todo ocurre en tu ordenador; no se sube nada.|Najděte barvy, které k sobě ladí. Vše se děje ve vašem počítači, nic se nenahrává.|Znajdź kolory, które do siebie pasują. Wszystko dzieje się na twoim komputerze, nic nie jest wysyłane.
Drop a picture here to get its colours|Lege hier ein Bild ab, um seine Farben zu erhalten|Déposez une image ici pour obtenir ses couleurs|Suelta aquí una imagen para obtener sus colores|Přetáhněte sem obrázek a získejte jeho barvy|Upuść tutaj obraz, aby poznać jego kolory
Drop a picture or a palette file|Bild oder Palettendatei ablegen|Déposez une image ou un fichier de palette|Suelta una imagen o un archivo de paleta|Přetáhněte obrázek nebo soubor palety|Upuść obraz lub plik palety
Complementary, analogous, triadic and more harmonies|Komplementär, analog, triadisch und weitere Harmonien|Complémentaire, analogue, triadique et autres harmonies|Complementarios, análogos, tríadas y más armonías|Doplňkové, analogické, triády a další harmonie|Dopełniające, analogiczne, triady i inne harmonie
Palettes from one colour|Paletten aus einer Farbe|Palettes à partir d’une couleur|Paletas a partir de un color|Palety z jedné barvy|Palety z jednego koloru
Enter a hex code and choose from 14 matching palettes|Hex-Code eingeben und aus 14 passenden Paletten wählen|Saisissez un code hex et choisissez parmi 14 palettes assorties|Introduce un código hex y elige entre 14 paletas a juego|Zadejte hex kód a vyberte ze 14 ladících palet|Podaj kod hex i wybierz z 14 pasujących palet
Main colours of a photo, and any spot you click|Die Hauptfarben eines Fotos und jede Stelle, die du anklickst|Les couleurs principales d’une photo et chaque point cliqué|Los colores principales de una foto y cualquier punto que pulses|Hlavní barvy fotky a každé místo, na které kliknete|Główne kolory zdjęcia i każde kliknięte miejsce
48 ready-made palettes from nature to retro|48 fertige Paletten von Natur bis Retro|48 palettes prêtes, de la nature au rétro|48 paletas listas, de naturaleza a retro|48 hotových palet od přírody po retro|48 gotowych palet od natury po retro
Eleven steps from 50 to 950 for every colour|Elf Stufen von 50 bis 950 für jede Farbe|Onze niveaux de 50 à 950 pour chaque couleur|Once pasos de 50 a 950 para cada color|Jedenáct stupňů od 50 do 950 pro každou barvu|Jedenaście stopni od 50 do 950 dla każdego koloru
Contrast checker|Kontrastprüfer|Vérificateur de contraste|Comprobador de contraste|Kontrola kontrastu|Sprawdzanie kontrastu
Readable text, WCAG levels and colour blindness|Lesbarer Text, WCAG-Stufen und Farbenblindheit|Texte lisible, niveaux WCAG et daltonisme|Texto legible, niveles WCAG y daltonismo|Čitelný text, úrovně WCAG a barvoslepost|Czytelny tekst, poziomy WCAG i daltonizm
Gradient maker|Verlaufsgenerator|Créateur de dégradés|Creador de degradados|Tvorba přechodů|Kreator gradientów
Linear, radial and conic, as CSS or picture|Linear, radial und konisch, als CSS oder Bild|Linéaire, radial et conique, en CSS ou en image|Lineal, radial y cónico, como CSS o imagen|Lineární, kruhový a kuželový, jako CSS nebo obrázek|Liniowe, promieniste i stożkowe, jako CSS lub obraz
Palette preview|Palettenvorschau|Aperçu de palette|Vista previa de paleta|Náhled palety|Podgląd palety
See your colours on a website, app and poster|Sieh deine Farben auf Website, App und Plakat|Voyez vos couleurs sur un site, une appli et une affiche|Mira tus colores en una web, una app y un cartel|Podívejte se na barvy na webu, v aplikaci a na plakátu|Zobacz kolory na stronie, w aplikacji i na plakacie
Start with a sample|Mit einem Beispiel beginnen|Commencer avec un exemple|Empieza con una muestra|Začněte ukázkou|Zacznij od przykładu
Show all|Alle zeigen|Tout afficher|Ver todas|Zobrazit vše|Pokaż wszystkie
Recent palettes|Letzte Paletten|Palettes récentes|Paletas recientes|Nedávné palety|Ostatnie palety
Your pictures and palettes never leave this device: no upload, no account, works offline.|Deine Bilder und Paletten verlassen dieses Gerät nie: kein Upload, kein Konto, funktioniert offline.|Vos images et palettes ne quittent jamais cet appareil : pas d’envoi, pas de compte, fonctionne hors ligne.|Tus imágenes y paletas nunca salen de este dispositivo: sin subidas, sin cuenta, funciona sin conexión.|Vaše obrázky a palety nikdy neopustí toto zařízení: bez nahrávání, bez účtu, funguje offline.|Twoje obrazy i palety nigdy nie opuszczają tego urządzenia: bez wysyłania, bez konta, działa offline.
Find colours, build palettes and check them, entirely in your browser. Pictures and palettes stay on this computer.|Farben finden, Paletten bauen und prüfen, vollständig in deinem Browser. Bilder und Paletten bleiben auf diesem Computer.|Trouvez des couleurs, créez des palettes et vérifiez-les, entièrement dans votre navigateur. Images et palettes restent sur cet ordinateur.|Encuentra colores, crea paletas y compruébalas, todo en tu navegador. Las imágenes y paletas se quedan en este ordenador.|Hledejte barvy, tvořte a kontrolujte palety, vše ve vašem prohlížeči. Obrázky i palety zůstávají v tomto počítači.|Znajduj kolory, twórz palety i sprawdzaj je, wszystko w przeglądarce. Obrazy i palety zostają na tym komputerze.
Colour maths in OKLab, contrast after WCAG 2, colour vision after Machado, Oliveira and Fernandes. Built with pdf-lib and the DejaVu font. Works offline once loaded.|Farbberechnung in OKLab, Kontrast nach WCAG 2, Farbsehen nach Machado, Oliveira und Fernandes. Mit pdf-lib und der Schrift DejaVu. Funktioniert nach dem Laden offline.|Calcul des couleurs en OKLab, contraste selon WCAG 2, vision des couleurs selon Machado, Oliveira et Fernandes. Réalisé avec pdf-lib et la police DejaVu. Fonctionne hors ligne une fois chargé.|Cálculo del color en OKLab, contraste según WCAG 2, visión del color según Machado, Oliveira y Fernandes. Creado con pdf-lib y la fuente DejaVu. Funciona sin conexión una vez cargado.|Výpočty barev v OKLab, kontrast podle WCAG 2, barevné vidění podle Machada, Oliveiry a Fernandese. Používá pdf-lib a písmo DejaVu. Po načtení funguje offline.|Obliczenia barw w OKLab, kontrast według WCAG 2, widzenie barw według Machado, Oliveiry i Fernandesa. Zbudowane z pdf-lib i czcionką DejaVu. Po wczytaniu działa offline.

Forest floor|Waldboden|Sous-bois|Suelo del bosque|Lesní půda|Leśne runo
Tide pool|Gezeitentümpel|Mare d’estran|Poza de marea|Přílivová tůň|Basen pływowy
Lavender field|Lavendelfeld|Champ de lavande|Campo de lavanda|Levandulové pole|Pole lawendy
Desert morning|Wüstenmorgen|Matin au désert|Mañana en el desierto|Ráno v poušti|Poranek na pustyni
Mountain lake|Bergsee|Lac de montagne|Lago de montaña|Horské jezero|Górskie jezioro
Mushroom|Pilz|Champignon|Seta|Houba|Grzyb
Campfire|Lagerfeuer|Feu de camp|Hoguera|Táborák|Ognisko
Apricot jam|Aprikosenmarmelade|Confiture d’abricot|Mermelada de albaricoque|Meruňková marmeláda|Dżem morelowy
Spice market|Gewürzmarkt|Marché aux épices|Mercado de especias|Trh s kořením|Targ przypraw
Rose garden|Rosengarten|Roseraie|Rosaleda|Růžová zahrada|Ogród różany
Autumn walk|Herbstspaziergang|Balade d’automne|Paseo de otoño|Podzimní procházka|Jesienny spacer
Peach sorbet|Pfirsichsorbet|Sorbet à la pêche|Sorbete de melocotón|Broskvový sorbet|Sorbet brzoskwiniowy
Fjord|Fjord|Fjord|Fiordo|Fjord|Fiord
Mint tea|Minztee|Thé à la menthe|Té de menta|Mátový čaj|Herbata miętowa
Winter sky|Winterhimmel|Ciel d’hiver|Cielo de invierno|Zimní nebe|Zimowe niebo
Glacier|Gletscher|Glacier|Glaciar|Ledovec|Lodowiec
Blue hour|Blaue Stunde|Heure bleue|Hora azul|Modrá hodinka|Niebieska godzina
Eucalyptus|Eukalyptus|Eucalyptus|Eucalipto|Eukalyptus|Eukaliptus
Macarons|Macarons|Macarons|Macarons|Makronky|Makaroniki
Cotton candy|Zuckerwatte|Barbe à papa|Algodón de azúcar|Cukrová vata|Wata cukrowa
Spring chick|Frühlingsküken|Poussin de printemps|Pollito de primavera|Jarní kuřátko|Wiosenne kurczątko
Baby room|Babyzimmer|Chambre de bébé|Cuarto del bebé|Dětský pokojík|Pokój dziecięcy
Sea glass|Meerglas|Verre de mer|Vidrio de mar|Mořské sklo|Szkło morskie
Ice cream van|Eiswagen|Camion de glaces|Furgoneta de helados|Zmrzlinářský vůz|Budka z lodami
Pop art|Pop-Art|Pop art|Arte pop|Pop-art|Pop-art
Street party|Straßenfest|Fête de rue|Fiesta callejera|Pouliční slavnost|Festyn uliczny
Tropical fruit|Tropenfrüchte|Fruits tropicaux|Fruta tropical|Tropické ovoce|Owoce tropikalne
Arcade|Spielhalle|Salle d’arcade|Recreativos|Herna|Salon gier
Sports day|Sportfest|Journée sportive|Día del deporte|Sportovní den|Dzień sportu
Primary school|Grundschule|École primaire|Escuela primaria|Základní škola|Szkoła podstawowa
Diner|American Diner|Diner américain|Cafetería americana|Americký bufet|Amerykański bar
Vinyl|Schallplatte|Vinyle|Vinilo|Vinyl|Winyl
Travel poster|Reiseplakat|Affiche de voyage|Cartel de viajes|Cestovní plakát|Plakat podróżniczy
Bathroom tiles|Badezimmerfliesen|Carrelage de salle de bain|Azulejos de baño|Koupelnové kachličky|Kafelki w łazience
Seventies living room|Siebziger-Wohnzimmer|Salon des années 70|Salón de los setenta|Obývák ze sedmdesátých let|Salon z lat 70.
Typewriter|Schreibmaschine|Machine à écrire|Máquina de escribir|Psací stroj|Maszyna do pisania
Night train|Nachtzug|Train de nuit|Tren nocturno|Noční vlak|Nocny pociąg
Neon alley|Neongasse|Ruelle au néon|Callejón de neón|Neonová ulička|Neonowy zaułek
Espresso bar|Espressobar|Bar à espresso|Bar de café|Espresso bar|Bar espresso
Deep sea|Tiefsee|Grand fond marin|Mar profundo|Hlubina moře|Głębia morza
Velvet curtain|Samtvorhang|Rideau de velours|Telón de terciopelo|Sametová opona|Aksamitna kurtyna
Graphite|Graphit|Graphite|Grafito|Grafit|Grafit
Clear blue|Klares Blau|Bleu clair et net|Azul nítido|Čistá modrá|Czysty błękit
Fresh green|Frisches Grün|Vert frais|Verde fresco|Svěží zelená|Świeża zieleń
Friendly violet|Freundliches Violett|Violet amical|Violeta amable|Přívětivá fialová|Przyjazny fiolet
Warm shop|Warmer Laden|Boutique chaleureuse|Tienda cálida|Útulný obchod|Ciepły sklep
Calm clinic|Ruhige Praxis|Clinique sereine|Clínica tranquila|Klidná ordinace|Spokojna klinika
Newsroom|Nachrichtenredaktion|Salle de rédaction|Redacción|Redakce|Redakcja
"""

ROOT = Path(__file__).resolve().parent.parent
table = {k: [k] * 5 for k in SAME}
for line in filter(None, map(str.strip, S.split("\n"))):
    key, *tr = [c.strip() for c in line.split("|")]
    assert len(tr) == 5 and all(tr), line
    assert key not in table, f"twice: {key}"
    for v in tr:
        assert set(re.findall(r"\{\w+\}", key)) == set(re.findall(r"\{\w+\}", v)), line
    table[key] = tr
for i, lang in enumerate(LANGS):
    lines = [f"// Color Studio · {lang} (generated by tests/i18n_src.py)", "export default {"]
    lines += [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v[i], ensure_ascii=False)}," for k, v in table.items()]
    lines.append("};")
    (ROOT / "js" / f"i18n-{lang}.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(table), "strings x", len(LANGS), "languages")
