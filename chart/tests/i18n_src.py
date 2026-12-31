#!/usr/bin/env python3
"""Source of Chart Studio's translation tables. Run it to regenerate js/i18n-<lang>.js.

  python3 tests/i18n_src.py

One line per string: English | de | fr | es | cs | pl. German uses the informal "du".
"""
from pathlib import Path
import json, re

LANGS = ["de", "fr", "es", "cs", "pl"]
SAME = []
S = r"""
Price|Preis|Prix|Precio|Cena|Cena
Columns and lines|Säulen und Linien|Colonnes et lignes|Columnas y líneas|Sloupce a čáry|Kolumny i linie
Radar|Netz|Radar|Radar|Paprskový|Radar
A radar needs between 3 and 24 corners.|Ein Netzdiagramm braucht 3 bis 24 Ecken.|Un radar a besoin de 3 à 24 sommets.|Un radar necesita entre 3 y 24 vértices.|Paprskový graf potřebuje 3 až 24 vrcholů.|Radar wymaga od 3 do 24 wierzchołków.
Target|Ziel|Objectif|Objetivo|Cíl|Cel
Target line at|Ziellinie bei|Ligne d’objectif à|Línea de objetivo en|Cílová čára na|Linia celu na
Name of the line|Name der Linie|Nom de la ligne|Nombre de la línea|Název čáry|Nazwa linii
Shapes or corners|Formen oder Ecken|Formes ou sommets|Formas o vértices|Tvary nebo vrcholy|Kształty lub wierzchołki
One shape for each|Eine Form für jede|Une forme pour chaque|Una forma para cada|Jeden tvar pro každé|Jeden kształt dla każdej
Second axis for the lines|Zweite Achse für die Linien|Second axe pour les lignes|Segundo eje para las líneas|Druhá osa pro čáry|Druga oś dla linii
Drawn as a line. Click for columns.|Als Linie gezeichnet. Klick für Säulen.|Tracé en ligne. Cliquez pour des colonnes.|Dibujado como línea. Clic para columnas.|Kresleno čárou. Kliknutím sloupce.|Rysowane linią. Kliknij, aby zmienić na kolumny.
Drawn as columns. Click for a line.|Als Säulen gezeichnet. Klick für eine Linie.|Tracé en colonnes. Cliquez pour une ligne.|Dibujado como columnas. Clic para una línea.|Kresleno sloupci. Kliknutím čára.|Rysowane kolumnami. Kliknij, aby zmienić na linię.
Line|Linie|Ligne|Línea|Čára|Linia
"{a}" and "{b}" are measured differently, so columns and a line each get their own axis.|„{a}“ und „{b}“ werden unterschiedlich gemessen, deshalb haben Säulen und Linie je eine eigene Achse.|« {a} » et « {b} » n’ont pas la même mesure : colonnes et ligne ont chacune leur axe.|«{a}» y «{b}» se miden de forma distinta, así que las columnas y la línea tienen su propio eje.|„{a}“ a „{b}“ se měří jinak, proto mají sloupce a čára vlastní osu.|„{a}” i „{b}” mają różne miary, więc kolumny i linia mają osobne osie.
Profiles: {x}|Profile: {x}|Profils : {x}|Perfiles: {x}|Profily: {x}|Profile: {x}
A few entries with several values each: every shape is one profile.|Wenige Einträge mit mehreren Werten: Jede Form ist ein Profil.|Peu d’entrées avec plusieurs valeurs : chaque forme est un profil.|Pocas entradas con varios valores: cada forma es un perfil.|Několik položek s více hodnotami: každý tvar je jeden profil.|Kilka pozycji z wieloma wartościami: każdy kształt to jeden profil.
{x} compared|{x} im Vergleich|{x} : comparaison|{x}: comparación|{x}: srovnání|{x}: porównanie
Every column is rated on the same points, so the shapes show strengths and weaknesses.|Jede Spalte wird nach denselben Punkten bewertet, so zeigen die Formen Stärken und Schwächen.|Chaque colonne est notée sur les mêmes critères : les formes montrent forces et faiblesses.|Cada columna se valora con los mismos criterios: las formas muestran puntos fuertes y débiles.|Každý sloupec je hodnocen podle stejných kritérií, tvary tak ukazují silné a slabé stránky.|Każda kolumna jest oceniana według tych samych kryteriów, a kształty pokazują mocne i słabe strony.
Rain and temperature|Regen und Temperatur|Pluie et température|Lluvia y temperatura|Déšť a teplota|Deszcz i temperatura
Rain|Regen|Pluie|Lluvia|Déšť|Deszcz
Temperature|Temperatur|Température|Temperatura|Teplota|Temperatura
Two phones compared|Zwei Handys im Vergleich|Deux téléphones comparés|Dos teléfonos comparados|Srovnání dvou telefonů|Porównanie dwóch telefonów
Feature|Merkmal|Critère|Aspecto|Vlastnost|Cecha
Model A|Modell A|Modèle A|Modelo A|Model A|Model A
Model B|Modell B|Modèle B|Modelo B|Model B|Model B
Camera|Kamera|Appareil photo|Cámara|Fotoaparát|Aparat
Battery|Akku|Batterie|Batería|Baterie|Bateria
Screen|Bildschirm|Écran|Pantalla|Displej|Ekran
Speed|Tempo|Vitesse|Velocidad|Rychlost|Szybkość
Repair|Reparatur|Réparation|Reparación|Opravitelnost|Naprawa
Discard all|Alle verwerfen|Tout supprimer|Descartar todo|Zahodit vše|Odrzuć wszystko
Unsaved charts from your last visit|Nicht gespeicherte Diagramme vom letzten Besuch|Graphiques non enregistrés de votre dernière visite|Gráficos sin guardar de tu última visita|Neuložené grafy z minulé návštěvy|Niezapisane wykresy z ostatniej wizyty
"{name}" could not be opened. The file may be damaged.|"{name}" konnte nicht geöffnet werden. Die Datei ist vielleicht beschädigt.|Impossible d’ouvrir « {name} ». Le fichier est peut-être endommagé.|No se pudo abrir "{name}". Puede que el archivo esté dañado.|Soubor „{name}“ se nepodařilo otevřít. Možná je poškozený.|Nie udało się otworzyć „{name}”. Plik może być uszkodzony.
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
Language|Sprache|Langue|Idioma|Jazyk|Język
Theme|Farbschema|Thème|Tema|Motiv|Motyw
Light|Hell|Clair|Claro|Světlé|Jasny
Dark|Dunkel|Sombre|Oscuro|Tmavé|Ciemny
Same as system|Wie im System|Comme le système|Igual que el sistema|Podle systému|Jak w systemie
Light mode|Heller Modus|Mode clair|Modo claro|Světlý režim|Tryb jasny
Dark mode|Dunkler Modus|Mode sombre|Modo oscuro|Tmavý režim|Tryb ciemny
Full screen|Vollbild|Plein écran|Pantalla completa|Celá obrazovka|Pełny ekran
Sidebar|Seitenleiste|Barre latérale|Barra lateral|Postranní panel|Panel boczny
Properties panel|Eigenschaften|Panneau des propriétés|Panel de propiedades|Panel vlastností|Panel właściwości
Keyboard shortcuts|Tastenkürzel|Raccourcis clavier|Atajos de teclado|Klávesové zkratky|Skróty klawiszowe
Clear list|Liste leeren|Vider la liste|Vaciar lista|Vymazat seznam|Wyczyść listę
Remove from list|Aus der Liste entfernen|Retirer de la liste|Quitar de la lista|Odebrat ze seznamu|Usuń z listy
or|oder|ou|o|nebo|lub
Offline · private|Offline · privat|Hors ligne · privé|Sin conexión · privado|Offline · soukromé|Offline · prywatnie
Your files are processed on this computer and are never uploaded.|Deine Dateien werden auf diesem Computer verarbeitet und nie hochgeladen.|Vos fichiers sont traités sur cet ordinateur et ne sont jamais envoyés.|Tus archivos se procesan en este ordenador y nunca se suben.|Vaše soubory se zpracovávají v tomto počítači a nikam se nenahrávají.|Twoje pliki są przetwarzane na tym komputerze i nigdy nie są wysyłane.
This file is no longer available. Open it again from your computer.|Diese Datei ist nicht mehr verfügbar. Öffne sie erneut von deinem Computer.|Ce fichier n’est plus disponible. Ouvrez-le à nouveau depuis votre ordinateur.|Este archivo ya no está disponible. Ábrelo de nuevo desde tu ordenador.|Tento soubor už není dostupný. Otevřete ho znovu z počítače.|Ten plik nie jest już dostępny. Otwórz go ponownie z komputera.
Your browser does not allow copying here.|Dein Browser erlaubt hier kein Kopieren.|Votre navigateur n’autorise pas la copie ici.|Tu navegador no permite copiar aquí.|Váš prohlížeč zde nedovoluje kopírování.|Twoja przeglądarka nie pozwala tu kopiować.
light|hell|clair|claro|světlá|jasny
dark|dunkel|foncé|oscuro|tmavá|ciemny
Bold|Kräftig|Vif|Atrevido|Výrazné|Wyraziste
Picture (PNG)|Bild (PNG)|Image (PNG)|Imagen (PNG)|Obrázek (PNG)|Obraz (PNG)
Suggestions|Vorschläge|Suggestions|Sugerencias|Návrhy|Propozycje
Chart|Diagramm|Graphique|Gráfico|Graf|Wykres
Table|Tabelle|Tableau|Tabla|Tabulka|Tabela
Tables|Tabellen|Tableaux|Tablas|Tabulky|Tabele
New table|Neue Tabelle|Nouveau tableau|Nueva tabla|Nová tabulka|Nowa tabela
No table was found in "{name}".|In „{name}“ wurde keine Tabelle gefunden.|Aucun tableau trouvé dans « {name} ».|No se encontró ninguna tabla en «{name}».|V souboru „{name}“ nebyla nalezena žádná tabulka.|W „{name}” nie znaleziono żadnej tabeli.
Category|Kategorie|Catégorie|Categoría|Kategorie|Kategoria
Value|Wert|Valeur|Valor|Hodnota|Wartość
Values|Werte|Valeurs|Valores|Hodnoty|Wartości
made-up example data|erfundene Beispieldaten|données d’exemple fictives|datos de ejemplo inventados|smyšlená ukázková data|zmyślone dane przykładowe
Which sheet?|Welches Blatt?|Quelle feuille ?|¿Qué hoja?|Který list?|Który arkusz?
Sheet|Blatt|Feuille|Hoja|List|Arkusz
The file has {n} sheets with values. You can change the sheet later in the table.|Die Datei hat {n} Blätter mit Werten. Du kannst das Blatt später in der Tabelle wechseln.|Le fichier contient {n} feuilles avec des valeurs. Vous pourrez changer de feuille plus tard dans le tableau.|El archivo tiene {n} hojas con valores. Podrás cambiar de hoja más tarde en la tabla.|Soubor má {n} listů s hodnotami. List můžete později změnit v tabulce.|Plik ma arkusze z wartościami: {n}. Arkusz możesz później zmienić w tabeli.
Open|Öffnen|Ouvrir|Abrir|Otevřít|Otwórz
Reading the table…|Tabelle wird gelesen…|Lecture du tableau…|Leyendo la tabla…|Načítání tabulky…|Odczytywanie tabeli…
"{name}" is protected with a password. Save a copy without it first.|„{name}“ ist mit einem Passwort geschützt. Speichere zuerst eine Kopie ohne Passwort.|« {name} » est protégé par un mot de passe. Enregistrez d’abord une copie sans mot de passe.|«{name}» está protegido con contraseña. Guarda antes una copia sin ella.|Soubor „{name}“ je chráněn heslem. Nejprve uložte kopii bez hesla.|Plik „{name}” jest chroniony hasłem. Najpierw zapisz kopię bez hasła.
"{name}" could not be opened. Use CSV, Excel, OpenDocument or JSON files.|„{name}“ konnte nicht geöffnet werden. Nutze CSV-, Excel-, OpenDocument- oder JSON-Dateien.|Impossible d’ouvrir « {name} ». Utilisez des fichiers CSV, Excel, OpenDocument ou JSON.|No se pudo abrir «{name}». Usa archivos CSV, Excel, OpenDocument o JSON.|Soubor „{name}“ se nepodařilo otevřít. Použijte soubory CSV, Excel, OpenDocument nebo JSON.|Nie udało się otworzyć „{name}”. Użyj plików CSV, Excel, OpenDocument lub JSON.
Pasted table|Eingefügte Tabelle|Tableau collé|Tabla pegada|Vložená tabulka|Wklejona tabela
Copied|Kopiert|Copié|Copiado|Zkopírováno|Skopiowano
Choose a chart|Diagramm wählen|Choisir un graphique|Elegir un gráfico|Vybrat graf|Wybór wykresu
Kind of chart|Diagrammart|Type de graphique|Tipo de gráfico|Druh grafu|Rodzaj wykresu
Look|Stil|Style|Estilo|Vzhled|Styl
Looks|Stile|Styles|Estilos|Vzhledy|Style
Change sheet|Blatt wechseln|Changer de feuille|Cambiar de hoja|Změnit list|Zmiana arkusza
Insert row|Zeile einfügen|Insérer une ligne|Insertar fila|Vložit řádek|Wstaw wiersz
Insert column|Spalte einfügen|Insérer une colonne|Insertar columna|Vložit sloupec|Wstaw kolumnę
Only tables with up to {n} rows can be swapped.|Nur Tabellen mit bis zu {n} Zeilen lassen sich tauschen.|Seuls les tableaux de {n} lignes au plus peuvent être transposés.|Solo se pueden intercambiar tablas de hasta {n} filas.|Prohodit lze jen tabulky s nejvýše {n} řádky.|Zamienić można tylko tabele do {n} wierszy.
Swap rows and columns|Zeilen und Spalten tauschen|Échanger lignes et colonnes|Intercambiar filas y columnas|Prohodit řádky a sloupce|Zamień wiersze i kolumny
Copy picture|Bild kopieren|Copier l’image|Copiar imagen|Kopírovat obrázek|Kopiuj obraz
Paste a table…|Tabelle einfügen…|Coller un tableau…|Pegar una tabla…|Vložit tabulku…|Wklej tabelę…
Paste a table|Tabelle einfügen|Coller un tableau|Pegar una tabla|Vložit tabulku|Wklej tabelę
Examples|Beispiele|Exemples|Ejemplos|Ukázky|Przykłady
Use the best suggestion|Besten Vorschlag nehmen|Utiliser la meilleure suggestion|Usar la mejor sugerencia|Použít nejlepší návrh|Użyj najlepszej propozycji
About Chart Studio|Über Chart Studio|À propos de Chart Studio|Acerca de Chart Studio|O aplikaci Chart Studio|O programie Chart Studio
{n} rows × {m} columns|{n} Zeilen × {m} Spalten|{n} lignes × {m} colonnes|{n} filas × {m} columnas|{n} řádků × {m} sloupců|wiersze: {n} × kolumny: {m}
Enter|Enter|Entrée|Intro|Enter|Enter
Edit cell|Zelle bearbeiten|Modifier la cellule|Editar celda|Upravit buňku|Edytuj komórkę
Empty the cell|Zelle leeren|Vider la cellule|Vaciar la celda|Vyprázdnit buňku|Wyczyść komórkę
Paste cells|Zellen einfügen|Coller des cellules|Pegar celdas|Vložit buňky|Wklej komórki
Copy cell|Zelle kopieren|Copier la cellule|Copiar celda|Kopírovat buňku|Kopiuj komórkę
Next cell|Nächste Zelle|Cellule suivante|Celda siguiente|Další buňka|Następna komórka
First cell|Erste Zelle|Première cellule|Primera celda|První buňka|Pierwsza komórka
Last cell|Letzte Zelle|Dernière cellule|Última celda|Poslední buňka|Ostatnia komórka
Turns tables into finished charts and maps, entirely in your browser. Your numbers stay on this computer.|Macht aus Tabellen fertige Diagramme und Karten, ganz in deinem Browser. Deine Zahlen bleiben auf diesem Computer.|Transforme des tableaux en graphiques et en cartes prêts à l’emploi, entièrement dans votre navigateur. Vos chiffres restent sur cet ordinateur.|Convierte tablas en gráficos y mapas terminados, todo en tu navegador. Tus números se quedan en este ordenador.|Promění tabulky v hotové grafy a mapy, celé ve vašem prohlížeči. Vaše čísla zůstávají v tomto počítači.|Zamienia tabele w gotowe wykresy i mapy, w całości w przeglądarce. Twoje liczby zostają na tym komputerze.
Maps and cities: Natural Earth (public domain). Built with SheetJS, pdf-lib and the Inter font. Works offline once loaded.|Karten und Städte: Natural Earth (gemeinfrei). Gebaut mit SheetJS, pdf-lib und der Schrift Inter. Funktioniert nach dem Laden auch offline.|Cartes et villes : Natural Earth (domaine public). Conçu avec SheetJS, pdf-lib et la police Inter. Fonctionne hors ligne une fois chargé.|Mapas y ciudades: Natural Earth (dominio público). Creado con SheetJS, pdf-lib y la fuente Inter. Funciona sin conexión una vez cargado.|Mapy a města: Natural Earth (volné dílo). Vytvořeno s pomocí SheetJS, pdf-lib a písma Inter. Po načtení funguje i offline.|Mapy i miasta: Natural Earth (domena publiczna). Zbudowano z użyciem SheetJS, pdf-lib i kroju Inter. Po wczytaniu działa offline.
Drop in a table and choose from finished charts. Everything happens on your computer; nothing is uploaded.|Zieh eine Tabelle hinein und wähle aus fertigen Diagrammen. Alles passiert auf deinem Computer, nichts wird hochgeladen.|Déposez un tableau et choisissez parmi des graphiques déjà prêts. Tout se passe sur votre ordinateur, rien n’est envoyé.|Suelta una tabla y elige entre gráficos terminados. Todo ocurre en tu ordenador; no se sube nada.|Přetáhněte sem tabulku a vyberte si z hotových grafů. Vše probíhá ve vašem počítači, nic se nikam nenahrává.|Upuść tabelę i wybierz jeden z gotowych wykresów. Wszystko dzieje się na Twoim komputerze, nic nie jest wysyłane.
Drop a CSV or Excel file here|CSV- oder Excel-Datei hierher ziehen|Déposez ici un fichier CSV ou Excel|Suelta aquí un archivo CSV o Excel|Sem přetáhněte soubor CSV nebo Excel|Upuść tutaj plik CSV lub Excel
Type in numbers|Zahlen eintippen|Saisir des chiffres|Escribir números|Zadat čísla|Wpisz liczby
Start with an empty table|Mit einer leeren Tabelle beginnen|Commencer avec un tableau vide|Empezar con una tabla vacía|Začít s prázdnou tabulkou|Zacznij od pustej tabeli
Make a map|Karte erstellen|Créer une carte|Crear un mapa|Vytvořit mapu|Utwórz mapę
Countries, states and cities, coloured by value|Länder, Bundesländer und Städte, nach Wert gefärbt|Pays, régions et villes, colorés selon leur valeur|Países, regiones y ciudades, coloreados según su valor|Země, kraje a města obarvené podle hodnoty|Kraje, regiony i miasta w kolorach według wartości
Project timeline|Projektplan|Planning de projet|Calendario de proyecto|Časový plán projektu|Harmonogram projektu
Tasks with start and end as a Gantt chart|Aufgaben mit Anfang und Ende als Gantt-Diagramm|Tâches avec début et fin en diagramme de Gantt|Tareas con inicio y fin como diagrama de Gantt|Úkoly se začátkem a koncem jako Ganttův diagram|Zadania z początkiem i końcem jako wykres Gantta
Flow diagram|Flussdiagramm|Diagramme de flux|Diagrama de flujos|Diagram toků|Diagram przepływów
Where energy, money or people go|Wohin Energie, Geld oder Menschen fließen|Où vont l’énergie, l’argent ou les personnes|Adónde van la energía, el dinero o las personas|Kam putuje energie, peníze nebo lidé|Dokąd płyną energia, pieniądze lub ludzie
Try it with an example|Mit einem Beispiel ausprobieren|Essayer avec un exemple|Pruébalo con un ejemplo|Vyzkoušejte na ukázce|Wypróbuj na przykładzie
Recent tables|Zuletzt verwendete Tabellen|Tableaux récents|Tablas recientes|Nedávné tabulky|Ostatnie tabele
Your tables never leave this device: no upload, no account, works offline.|Deine Tabellen verlassen dieses Gerät nie: kein Upload, kein Konto, funktioniert offline.|Vos tableaux ne quittent jamais cet appareil : pas d’envoi, pas de compte, fonctionne hors ligne.|Tus tablas nunca salen de este dispositivo: sin subidas, sin cuenta, funciona sin conexión.|Vaše tabulky nikdy neopustí toto zařízení: žádné nahrávání, žádný účet, funguje offline.|Twoje tabele nigdy nie opuszczają tego urządzenia: bez wysyłania, bez konta, działa offline.
Drop a table|Tabelle ablegen|Déposez un tableau|Suelta una tabla|Přetáhněte tabulku|Upuść tabelę
Copy a table with several cells first.|Kopiere zuerst eine Tabelle mit mehreren Zellen.|Copiez d’abord un tableau de plusieurs cellules.|Copia primero una tabla con varias celdas.|Nejprve zkopírujte tabulku s více buňkami.|Najpierw skopiuj tabelę z kilkoma komórkami.
Source|Quelle|Source|Fuente|Zdroj|Źródło
Number of rows|Anzahl der Zeilen|Nombre de lignes|Número de filas|Počet řádků|Liczba wierszy
No values to draw. Choose another column.|Keine Werte zum Zeichnen. Wähle eine andere Spalte.|Aucune valeur à représenter. Choisissez une autre colonne.|No hay valores que dibujar. Elige otra columna.|Žádné hodnoty k vykreslení. Vyberte jiný sloupec.|Brak wartości do narysowania. Wybierz inną kolumnę.
{n} smaller entries are not shown.|{n} kleinere Einträge sind nicht zu sehen.|{n} entrées plus petites ne sont pas affichées.|No se muestran {n} entradas más pequeñas.|Nezobrazené menší položky: {n}.|Niepokazane mniejsze pozycje: {n}.
Negative values cannot be shown as parts of a whole.|Negative Werte lassen sich nicht als Teile eines Ganzen zeigen.|Les valeurs négatives ne peuvent pas être des parts d’un tout.|Los valores negativos no se pueden mostrar como partes de un todo.|Záporné hodnoty nelze zobrazit jako části celku.|Wartości ujemnych nie można pokazać jako części całości.
Sum|Summe|Somme|Suma|Součet|Suma
Total|Summe|Total|Total|Celkem|Suma
Average|Durchschnitt|Moyenne|Media|Průměr|Średnia
Median|Median|Médiane|Mediana|Medián|Mediana
Largest|Größter Wert|Maximum|Máximo|Největší|Największa
Smallest|Kleinster Wert|Minimum|Mínimo|Nejmenší|Najmniejsza
Upper quarter from|Oberes Viertel ab|Quart supérieur dès|Cuarto superior desde|Horní čtvrtina od|Górna ćwiartka od
Lower quarter to|Unteres Viertel bis|Quart inférieur jusqu’à|Cuarto inferior hasta|Dolní čtvrtina do|Dolna ćwiartka do
Outlier|Ausreißer|Valeur aberrante|Valor atípico|Odlehlá hodnota|Wartość odstająca
This chart needs a column with days.|Dieses Diagramm braucht eine Spalte mit Tagen.|Ce graphique a besoin d’une colonne de jours.|Este gráfico necesita una columna con días.|Tento graf potřebuje sloupec se dny.|Ten wykres wymaga kolumny z dniami.
Only the last six years are shown.|Nur die letzten sechs Jahre sind zu sehen.|Seules les six dernières années sont affichées.|Solo se muestran los últimos seis años.|Zobrazeno je jen posledních šest let.|Pokazano tylko ostatnie sześć lat.
This chart needs a column with numbers.|Dieses Diagramm braucht eine Spalte mit Zahlen.|Ce graphique a besoin d’une colonne de nombres.|Este gráfico necesita una columna con números.|Tento graf potřebuje sloupec s čísly.|Ten wykres wymaga kolumny z liczbami.
This chart needs two columns with numbers.|Dieses Diagramm braucht zwei Spalten mit Zahlen.|Ce graphique a besoin de deux colonnes de nombres.|Este gráfico necesita dos columnas con números.|Tento graf potřebuje dva sloupce s čísly.|Ten wykres wymaga dwóch kolumn z liczbami.
This chart needs two text columns: from and to.|Dieses Diagramm braucht zwei Textspalten: von und nach.|Ce graphique a besoin de deux colonnes de texte : origine et destination.|Este gráfico necesita dos columnas de texto: origen y destino.|Tento graf potřebuje dva textové sloupce: odkud a kam.|Ten wykres wymaga dwóch kolumn tekstowych: skąd i dokąd.
This chart needs a start date and an end date.|Dieses Diagramm braucht ein Anfangs- und ein Enddatum.|Ce graphique a besoin d’une date de début et d’une date de fin.|Este gráfico necesita una fecha de inicio y una de fin.|Tento graf potřebuje datum začátku a datum konce.|Ten wykres wymaga daty początku i daty końca.
This chart needs two points in time or two columns to compare.|Dieses Diagramm braucht zwei Zeitpunkte oder zwei Spalten zum Vergleichen.|Ce graphique a besoin de deux moments ou de deux colonnes à comparer.|Este gráfico necesita dos momentos o dos columnas que comparar.|Tento graf potřebuje dva časové body nebo dva sloupce k porovnání.|Ten wykres wymaga dwóch momentów lub dwóch kolumn do porównania.
This chart needs a column with countries, states or cities.|Dieses Diagramm braucht eine Spalte mit Ländern, Bundesländern oder Städten.|Ce graphique a besoin d’une colonne de pays, de régions ou de villes.|Este gráfico necesita una columna con países, regiones o ciudades.|Tento graf potřebuje sloupec se zeměmi, kraji nebo městy.|Ten wykres wymaga kolumny z krajami, regionami lub miastami.
This chart needs cities, or columns with latitude and longitude.|Dieses Diagramm braucht Städte oder Spalten mit Breiten- und Längengrad.|Ce graphique a besoin de villes ou de colonnes de latitude et de longitude.|Este gráfico necesita ciudades o columnas con latitud y longitud.|Tento graf potřebuje města nebo sloupce se zeměpisnou šířkou a délkou.|Ten wykres wymaga miast albo kolumn z szerokością i długością geograficzną.
No known countries, states or cities found in "{name}".|In „{name}“ wurden keine bekannten Länder, Bundesländer oder Städte gefunden.|Aucun pays, région ou ville connu dans « {name} ».|No se encontraron países, regiones ni ciudades conocidos en «{name}».|Ve sloupci „{name}“ nejsou žádné známé země, kraje ani města.|W „{name}” nie znaleziono znanych krajów, regionów ani miast.
Not found on the map: {names}|Nicht auf der Karte gefunden: {names}|Introuvables sur la carte : {names}|No encontrados en el mapa: {names}|Na mapě nenalezeno: {names}|Nie znaleziono na mapie: {names}
Loading the maps…|Karten werden geladen…|Chargement des cartes…|Cargando los mapas…|Načítání map…|Wczytywanie map…
Number of values|Anzahl der Werte|Nombre de valeurs|Número de valores|Počet hodnot|Liczba wartości
No value|Kein Wert|Aucune valeur|Sin valor|Bez hodnoty|Brak wartości
(empty)|(leer)|(vide)|(vacío)|(prázdné)|(puste)
{n} of {m} points are shown.|{n} von {m} Punkten sind zu sehen.|{n} points sur {m} sont affichés.|Se muestran {n} de {m} puntos.|Zobrazeno {n} z {m} bodů.|Pokazano {n} z {m} punktów.
Other|Andere|Autres|Otros|Ostatní|Inne
Other ({n})|Andere ({n})|Autres ({n})|Otros ({n})|Ostatní ({n})|Inne ({n})
Trend line|Trendlinie|Ligne de tendance|Línea de tendencia|Trendová čára|Linia trendu
Increase|Zunahme|Hausse|Aumento|Nárůst|Wzrost
Decrease|Abnahme|Baisse|Descenso|Pokles|Spadek
Running total|Zwischenstand|Cumul|Acumulado|Průběžný součet|Suma bieżąca
Of the first step|Vom ersten Schritt|De la première étape|Del primer paso|Z prvního kroku|Z pierwszego kroku
Of the step before|Vom Schritt davor|De l’étape précédente|Del paso anterior|Z předchozího kroku|Z poprzedniego kroku
{n} flows that lead back in a circle are not shown.|{n} Flüsse, die im Kreis zurückführen, sind nicht zu sehen.|{n} flux qui reviennent en boucle ne sont pas affichés.|No se muestran {n} flujos que vuelven en círculo.|Nezobrazené toky vedoucí zpět v kruhu: {n}.|Niepokazane przepływy wracające w koło: {n}.
Row {n}|Zeile {n}|Ligne {n}|Fila {n}|Řádek {n}|Wiersz {n}
Column {n}|Spalte {n}|Colonne {n}|Columna {n}|Sloupec {n}|Kolumna {n}
1 day|1 Tag|1 jour|1 día|1 den|1 dzień
{n} days|{n} Tage|{n} jours|{n} días|{n} dní|{n} dni
Duration|Dauer|Durée|Duración|Doba trvání|Czas trwania
Change|Veränderung|Variation|Cambio|Změna|Zmiana
Name|Name|Nom|Nombre|Název|Nazwa
Columns|Spalten|Colonnes|Columnas|Sloupce|Kolumny
Stacked columns|Gestapelte Säulen|Colonnes empilées|Columnas apiladas|Skládané sloupce|Kolumny skumulowane
Columns to 100 %|Säulen bis 100 %|Colonnes à 100 %|Columnas al 100 %|Sloupce do 100 %|Kolumny do 100%
Bars|Balken|Barres|Barras|Pruhy|Słupki poziome
Stacked bars|Gestapelte Balken|Barres empilées|Barras apiladas|Skládané pruhy|Słupki poziome skumulowane
Bars to 100 %|Balken bis 100 %|Barres à 100 %|Barras al 100 %|Pruhy do 100 %|Słupki poziome do 100%
Lines|Linien|Courbes|Líneas|Čáry|Linie
Areas|Flächen|Aires|Áreas|Plochy|Obszary
Before and after|Vorher und nachher|Avant et après|Antes y después|Před a po|Przed i po
Ring|Ring|Anneau|Anillo|Prstenec|Pierścień
Pie|Kreis|Camembert|Circular|Koláč|Kołowy
Treemap|Kachelbild (Treemap)|Treemap|Mapa de rectángulos (treemap)|Stromová mapa (treemap)|Mapa drzewa (treemap)
Points|Punkte|Points|Puntos|Body|Punkty
Bubbles|Blasen|Bulles|Burbujas|Bubliny|Bąbelki
Heatmap|Heatmap|Carte de chaleur|Mapa de calor|Teplotní mapa|Mapa ciepła
Histogram|Histogramm|Histogramme|Histograma|Histogram|Histogram
Box plot|Boxplot|Boîte à moustaches|Diagrama de caja|Krabicový graf|Wykres pudełkowy
Calendar|Kalender|Calendrier|Calendario|Kalendář|Kalendarz
Waterfall|Wasserfall|Cascade|Cascada|Vodopád|Kaskadowy
Funnel|Trichter|Entonnoir|Embudo|Trychtýř|Lejek
Flows (Sankey)|Flüsse (Sankey)|Flux (Sankey)|Flujos (Sankey)|Toky (Sankey)|Przepływy (Sankey)
Timeline (Gantt)|Zeitplan (Gantt)|Planning (Gantt)|Cronograma (Gantt)|Časová osa (Gantt)|Harmonogram (Gantt)
Map: areas|Karte: Flächen|Carte : zones|Mapa: áreas|Mapa: plochy|Mapa: obszary
Map: circles|Karte: Kreise|Carte : cercles|Mapa: círculos|Mapa: kruhy|Mapa: okręgi
Presentation 16:9|Präsentation 16:9|Présentation 16:9|Presentación 16:9|Prezentace 16:9|Prezentacja 16:9
Square 1:1|Quadrat 1:1|Carré 1:1|Cuadrado 1:1|Čtverec 1:1|Kwadrat 1:1
Portrait 4:5|Hochformat 4:5|Portrait 4:5|Vertical 4:5|Na výšku 4:5|Pionowy 4:5
Story 9:16|Story 9:16|Story 9:16|Historia 9:16|Story 9:16|Relacja 9:16
A4 landscape|A4 quer|A4 paysage|A4 horizontal|A4 na šířku|A4 poziomo
A4 portrait|A4 hoch|A4 portrait|A4 vertical|A4 na výšku|A4 pionowo
Wide 5:2|Breit 5:2|Large 5:2|Ancho 5:2|Široký 5:2|Szeroki 5:2
Show the values as a table|Werte als Tabelle zeigen|Afficher les valeurs dans un tableau|Mostrar los valores en una tabla|Zobrazit hodnoty jako tabulku|Pokaż wartości jako tabelę
World|Welt|Monde|Mundo|Svět|Świat
Europe|Europa|Europe|Europa|Evropa|Europa
Germany|Deutschland|Allemagne|Alemania|Německo|Niemcy
Austria|Österreich|Autriche|Austria|Rakousko|Austria
Switzerland|Schweiz|Suisse|Suiza|Švýcarsko|Szwajcaria
United States|Vereinigte Staaten|États-Unis|Estados Unidos|Spojené státy|Stany Zjednoczone
France|Frankreich|France|Francia|Francie|Francja
Spain|Spanien|Espagne|España|Španělsko|Hiszpania
Italy|Italien|Italie|Italia|Itálie|Włochy
Poland|Polen|Pologne|Polonia|Polsko|Polska
Czechia|Tschechien|Tchéquie|Chequia|Česko|Czechy
Horizontal axis|Waagerechte Achse|Axe horizontal|Eje horizontal|Vodorovná osa|Oś pozioma
Vertical axis|Senkrechte Achse|Axe vertical|Eje vertical|Svislá osa|Oś pionowa
Split by|Aufteilen nach|Répartir selon|Dividir por|Rozdělit podle|Podziel według
Rows|Zeilen|Lignes|Filas|Řádky|Wiersze
Row|Zeile|Ligne|Fila|Řádek|Wiersz
Column|Spalte|Colonne|Columna|Sloupec|Kolumna
One line for each|Eine Linie je|Une courbe par|Una línea por cada|Jedna čára pro každé|Jedna linia na każde
One area for each|Eine Fläche je|Une aire par|Un área por cada|Jedna plocha pro každé|Jeden obszar na każde
One box for each|Eine Box je|Une boîte par|Una caja por cada|Jedna krabice pro každé|Jedno pudełko na każde
Parts|Teile|Parts|Partes|Části|Części
Size|Größe|Taille|Tamaño|Velikost|Rozmiar
Groups|Gruppen|Groupes|Grupos|Skupiny|Grupy
Colour|Farbe|Couleur|Color|Barva|Kolor
Day|Tag|Jour|Día|Den|Dzień
Size of the points|Größe der Punkte|Taille des points|Tamaño de los puntos|Velikost bodů|Rozmiar punktów
Size of the circles|Größe der Kreise|Taille des cercles|Tamaño de los círculos|Velikost kruhů|Rozmiar okręgów
Names|Namen|Noms|Nombres|Názvy|Nazwy
Steps|Schritte|Étapes|Pasos|Kroky|Kroki
From|Von|Origine|Origen|Odkud|Skąd
To|Nach|Destination|Destino|Kam|Dokąd
Width of the bands|Breite der Bänder|Largeur des bandes|Ancho de las bandas|Šířka pásů|Szerokość wstęg
Tasks|Aufgaben|Tâches|Tareas|Úkoly|Zadania
Start|Start|Début|Inicio|Začátek|Początek
End|Ende|Fin|Fin|Konec|Koniec
Points in time|Zeitpunkte|Moments|Momentos|Časové body|Momenty
Places|Orte|Lieux|Lugares|Místa|Miejsca
Cities or names|Städte oder Namen|Villes ou noms|Ciudades o nombres|Města nebo názvy|Miasta lub nazwy
Latitude|Breitengrad|Latitude|Latitud|Zeměpisná šířka|Szerokość geograficzna
Longitude|Längengrad|Longitude|Longitud|Zeměpisná délka|Długość geograficzna
Write the values|Werte anschreiben|Écrire les valeurs|Escribir los valores|Vypsat hodnoty|Wypisz wartości
Grid lines|Gitterlinien|Quadrillage|Líneas de cuadrícula|Mřížka|Linie siatki
Start at zero|Bei null beginnen|Commencer à zéro|Empezar en cero|Začínat od nuly|Zacznij od zera
Soft curves|Weiche Kurven|Courbes lissées|Curvas suaves|Hladké křivky|Gładkie krzywe
Points on the lines|Punkte auf den Linien|Points sur les courbes|Puntos en las líneas|Body na čarách|Punkty na liniach
Mark the average|Durchschnitt markieren|Marquer la moyenne|Marcar la media|Vyznačit průměr|Zaznacz średnią
Bar for the total|Balken für die Summe|Barre pour le total|Barra para el total|Sloupec s celkovým součtem|Słupek z sumą
Join steps with the same name|Gleichnamige Stufen verbinden|Relier les étapes de même nom|Unir pasos con el mismo nombre|Spojit kroky se stejným názvem|Połącz kroki o tej samej nazwie
Colours|Farben|Couleurs|Colores|Barvy|Kolory
Texts|Texte|Textes|Textos|Texty|Teksty
Display|Anzeige|Affichage|Visualización|Zobrazení|Wyświetlanie
Add values|Werte hinzufügen|Ajouter des valeurs|Añadir valores|Přidat hodnoty|Dodaj wartości
Choose values|Werte wählen|Choisir des valeurs|Elegir valores|Vybrat hodnoty|Wybierz wartości
Change columns|Spalten ändern|Changer les colonnes|Cambiar columnas|Změnit sloupce|Zmiana kolumn
Add all|Alle hinzufügen|Tout ajouter|Añadir todos|Přidat vše|Dodaj wszystkie
Remove|Entfernen|Retirer|Quitar|Odebrat|Usuń
and {n} more|und {n} weitere|et {n} de plus|y {n} más|a další: {n}|i jeszcze {n}
Without values, the rows are counted.|Ohne Werte werden die Zeilen gezählt.|Sans valeurs, les lignes sont comptées.|Sin valores se cuentan las filas.|Bez hodnot se počítají řádky.|Bez wartości liczone są wiersze.
None|Keine|Aucun|Ninguno|Žádné|Brak
Choose…|Wählen…|Choisir…|Elegir…|Vybrat…|Wybierz…
Columns along the axis|Spalten entlang der Achse|Colonnes le long de l’axe|Columnas a lo largo del eje|Sloupce podél osy|Kolumny wzdłuż osi
Several rows for one entry|Mehrere Zeilen je Eintrag|Plusieurs lignes par entrée|Varias filas por entrada|Více řádků pro jednu položku|Kilka wierszy na pozycję
Automatic: {what}|Automatisch: {what}|Automatique : {what}|Automático: {what}|Automaticky: {what}|Automatycznie: {what}
Automatic|Automatisch|Automatique|Automático|Automaticky|Automatycznie
Change calculation|Berechnung ändern|Changer le calcul|Cambiar el cálculo|Změnit výpočet|Zmiana obliczenia
Group dates by|Daten zusammenfassen nach|Regrouper les dates par|Agrupar fechas por|Seskupit data podle|Grupuj daty według
Week|Woche|Semaine|Semana|Týden|Tydzień
Month|Monat|Mois|Mes|Měsíc|Miesiąc
Quarter|Quartal|Trimestre|Trimestre|Čtvrtletí|Kwartał
Year|Jahr|Année|Año|Rok|Rok
Map|Karte|Carte|Mapa|Mapa|Mapa
Change map|Karte wechseln|Changer de carte|Cambiar el mapa|Změnit mapu|Zmiana mapy
As in the table|Wie in der Tabelle|Comme dans le tableau|Como en la tabla|Jako v tabulce|Jak w tabeli
By start date|Nach Startdatum|Par date de début|Por fecha de inicio|Podle data začátku|Według daty początku
By middle value|Nach dem mittleren Wert|Par valeur médiane|Por valor central|Podle střední hodnoty|Według wartości środkowej
Largest first|Größte zuerst|Les plus grands d’abord|Mayores primero|Od největších|Od największych
Smallest first|Kleinste zuerst|Les plus petits d’abord|Menores primero|Od nejmenších|Od najmniejszych
By name|Nach Name|Par nom|Por nombre|Podle názvu|Według nazwy
Order|Reihenfolge|Ordre|Orden|Pořadí|Kolejność
Change order|Reihenfolge ändern|Changer l’ordre|Cambiar el orden|Změnit pořadí|Zmiana kolejności
Show only the largest|Nur die größten zeigen|N’afficher que les plus grands|Mostrar solo los mayores|Zobrazit jen největší|Pokaż tylko największe
All|Alle|Tous|Todos|Vše|Wszystkie
Highlight|Hervorheben|Mettre en avant|Destacar|Zvýraznit|Wyróżnij
Stop highlighting|Nicht mehr hervorheben|Ne plus mettre en avant|Dejar de destacar|Zrušit zvýraznění|Usuń wyróżnienie
Nothing|Nichts|Rien|Nada|Nic|Nic
Number of bars|Anzahl der Balken|Nombre de barres|Número de barras|Počet sloupců|Liczba słupków
Palette|Farbpalette|Palette|Paleta|Paleta|Paleta
Change colours|Farben ändern|Changer les couleurs|Cambiar los colores|Změnit barvy|Zmiana kolorów
Colour of {name}|Farbe von {name}|Couleur de {name}|Color de {name}|Barva: {name}|Kolor: {name}
Change colour|Farbe ändern|Changer la couleur|Cambiar el color|Změnit barvu|Zmiana koloru
Original colours|Ursprüngliche Farben|Couleurs d’origine|Colores originales|Původní barvy|Pierwotne kolory
Original colour|Ursprüngliche Farbe|Couleur d’origine|Color original|Původní barva|Pierwotny kolor
Transparent background|Durchsichtiger Hintergrund|Fond transparent|Fondo transparente|Průhledné pozadí|Przezroczyste tło
Edit text|Text bearbeiten|Modifier le texte|Editar texto|Upravit text|Edycja tekstu
Title|Titel|Titre|Título|Nadpis|Tytuł
Subtitle|Untertitel|Sous-titre|Subtítulo|Podnadpis|Podtytuł
e.g. annual report 2025|z. B. Jahresbericht 2025|p. ex. rapport annuel 2025|p. ej. informe anual 2025|např. výroční zpráva 2025|np. raport roczny 2025
Title of the horizontal axis|Titel der waagerechten Achse|Titre de l’axe horizontal|Título del eje horizontal|Název vodorovné osy|Tytuł osi poziomej
Title of the vertical axis|Titel der senkrechten Achse|Titre de l’axe vertical|Título del eje vertical|Název svislé osy|Tytuł osi pionowej
Text size|Textgröße|Taille du texte|Tamaño del texto|Velikost textu|Rozmiar tekstu
Title position|Position des Titels|Position du titre|Posición del título|Umístění nadpisu|Położenie tytułu
Left|Links|Gauche|Izquierda|Vlevo|Z lewej
Centre|Mitte|Centre|Centro|Střed|Środek
Change axis|Achse ändern|Changer l’axe|Cambiar el eje|Změnit osu|Zmiana osi
Legend|Legende|Légende|Leyenda|Legenda|Legenda
Top|Oben|En haut|Arriba|Nahoře|U góry
Right|Rechts|À droite|Derecha|Vpravo|Z prawej
Bottom|Unten|En bas|Abajo|Dole|U dołu
Steps of colour|Farbabstufung|Paliers de couleur|Escala de color|Odstupňování barev|Stopnie koloru
Five groups|Fünf Gruppen|Cinq groupes|Cinco grupos|Pět skupin|Pięć grup
Flowing|Fließend|Continue|Continua|Plynulé|Płynne
Axis from|Achse von|Axe de|Eje desde|Osa od|Oś od
Axis to|Achse bis|Axe à|Eje hasta|Osa do|Oś do
Decimal places|Nachkommastellen|Décimales|Decimales|Desetinná místa|Miejsca po przecinku
Change size|Größe ändern|Changer la taille|Cambiar el tamaño|Změnit velikost|Zmiana rozmiaru
Format|Format|Format|Formato|Formát|Format
Own size|Eigene Größe|Taille personnalisée|Tamaño propio|Vlastní velikost|Własny rozmiar
Width|Breite|Largeur|Ancho|Šířka|Szerokość
Height|Höhe|Hauteur|Alto|Výška|Wysokość
Online shop sales|Umsatz im Onlineshop|Ventes de la boutique en ligne|Ventas de la tienda en línea|Tržby e-shopu|Sprzedaż w sklepie internetowym
Product group|Produktgruppe|Groupe de produits|Grupo de productos|Skupina výrobků|Grupa produktów
Revenue|Umsatz|Recettes|Ingresos|Tržby|Przychód
Shoes|Schuhe|Chaussures|Zapatos|Boty|Buty
Jackets|Jacken|Vestes|Chaquetas|Bundy|Kurtki
Bags|Taschen|Sacs|Bolsos|Tašky|Torby
Accessories|Accessoires|Accessoires|Accesorios|Doplňky|Akcesoria
Population of Europe|Bevölkerung Europas|Population de l’Europe|Población de Europa|Obyvatelstvo Evropy|Ludność Europy
Country|Land|Pays|País|Země|Kraj
Population|Bevölkerung|Population|Población|Počet obyvatel|Ludność
Where the money goes|Wohin das Geld geht|Où va l’argent|Adónde va el dinero|Kam jdou peníze|Na co idą pieniądze
Area|Bereich|Domaine|Ámbito|Oblast|Obszar
Item|Posten|Poste|Concepto|Položka|Pozycja
Amount|Betrag|Montant|Importe|Částka|Kwota
Living|Wohnen|Logement|Vivienda|Bydlení|Mieszkanie
Rent|Miete|Loyer|Alquiler|Nájem|Czynsz
Electricity and gas|Strom und Gas|Électricité et gaz|Luz y gas|Elektřina a plyn|Prąd i gaz
Internet and phone|Internet und Telefon|Internet et téléphone|Internet y teléfono|Internet a telefon|Internet i telefon
Furniture|Möbel|Meubles|Muebles|Nábytek|Meble
Food|Essen|Alimentation|Comida|Jídlo|Jedzenie
Groceries|Lebensmittel|Courses|Compra|Potraviny|Zakupy spożywcze
Restaurants|Restaurants|Restaurants|Restaurantes|Restaurace|Restauracje
Coffee|Kaffee|Café|Café|Káva|Kawa
Mobility|Mobilität|Mobilité|Movilidad|Doprava|Dojazdy
Car|Auto|Voiture|Coche|Auto|Samochód
Train|Bahn|Train|Tren|Vlak|Pociąg
Bicycle|Fahrrad|Vélo|Bicicleta|Kolo|Rower
Leisure|Freizeit|Loisirs|Ocio|Volný čas|Czas wolny
Holidays|Urlaub|Vacances|Vacaciones|Dovolená|Wakacje
Sports|Sport|Sport|Deporte|Sport|Sport
Books and films|Bücher und Filme|Livres et films|Libros y cine|Knihy a filmy|Książki i filmy
Savings|Sparen|Épargne|Ahorro|Spoření|Oszczędności
Emergency fund|Notgroschen|Fonds de secours|Fondo de emergencia|Železná rezerva|Fundusz awaryjny
Old-age provision|Altersvorsorge|Retraite|Jubilación|Penzijní spoření|Emerytura
From revenue to profit|Vom Umsatz zum Gewinn|Des recettes au bénéfice|De los ingresos al beneficio|Od tržeb k zisku|Od przychodu do zysku
Materials|Material|Matériel|Materiales|Materiál|Materiały
Staff|Personal|Personnel|Personal|Mzdy|Personel
Marketing|Marketing|Marketing|Marketing|Marketing|Marketing
Subsidies|Zuschüsse|Subventions|Subvenciones|Dotace|Dotacje
Taxes|Steuern|Impôts|Impuestos|Daně|Podatki
Energy flows|Energieflüsse|Flux d’énergie|Flujos de energía|Toky energie|Przepływy energii
Wind|Wind|Vent|Viento|Vítr|Wiatr
Electricity|Strom|Électricité|Electricidad|Elektřina|Prąd
Sun|Sonne|Soleil|Sol|Slunce|Słońce
Gas|Gas|Gaz|Gas|Plyn|Gaz
Coal|Kohle|Charbon|Carbón|Uhlí|Węgiel
Heating|Wärme|Chauffage|Calefacción|Teplo|Ciepło
Oil|Öl|Pétrole|Petróleo|Ropa|Ropa
Transport|Verkehr|Transports|Transporte|Doprava|Transport
Households|Haushalte|Ménages|Hogares|Domácnosti|Gospodarstwa domowe
Industry|Industrie|Industrie|Industria|Průmysl|Przemysł
Project plan|Projektplan|Plan de projet|Plan de proyecto|Plán projektu|Plan projektu
Task|Aufgabe|Tâche|Tarea|Úkol|Zadanie
Team|Team|Équipe|Equipo|Tým|Zespół
Interviews|Interviews|Entretiens|Entrevistas|Rozhovory|Wywiady
Research|Recherche|Recherche|Investigación|Výzkum|Badania
Concept|Konzept|Concept|Concepto|Koncept|Koncepcja
Wireframes|Wireframes|Wireframes|Wireframes|Wireframy|Makiety
Design|Design|Design|Diseño|Design|Projektowanie
Visual design|Visuelles Design|Design visuel|Diseño visual|Vizuální design|Projekt graficzny
Prototype|Prototyp|Prototype|Prototipo|Prototyp|Prototyp
Development|Entwicklung|Développement|Desarrollo|Vývoj|Rozwój
User test|Nutzertest|Test utilisateur|Prueba con usuarios|Uživatelský test|Test z użytkownikami
Implementation|Umsetzung|Réalisation|Implementación|Realizace|Wdrożenie
Texts and translations|Texte und Übersetzungen|Textes et traductions|Textos y traducciones|Texty a překlady|Teksty i tłumaczenia
Content|Inhalte|Contenu|Contenido|Obsah|Treści
Launch|Start der Website|Lancement|Lanzamiento|Spuštění|Premiera
From visit to purchase|Vom Besuch zum Kauf|De la visite à l’achat|De la visita a la compra|Od návštěvy k nákupu|Od wizyty do zakupu
Step|Schritt|Étape|Paso|Krok|Krok
People|Personen|Personnes|Personas|Lidé|Osoby
Visited the shop|Shop besucht|Boutique visitée|Visitaron la tienda|Navštívili obchod|Odwiedzili sklep
Viewed a product|Produkt angesehen|Produit consulté|Vieron un producto|Prohlédli si výrobek|Obejrzeli produkt
Added to basket|In den Warenkorb gelegt|Ajouté au panier|Añadieron al carrito|Přidali do košíku|Dodali do koszyka
Started checkout|Kasse begonnen|Commande commencée|Iniciaron el pago|Přešli k pokladně|Przeszli do kasy
Paid|Bezahlt|Payé|Pagaron|Zaplatili|Zapłacili
Test results by class|Testergebnisse nach Klasse|Résultats de test par classe|Resultados de examen por clase|Výsledky testů podle tříd|Wyniki testu według klas
Class|Klasse|Classe|Clase|Třída|Klasa
Steps per day|Schritte pro Tag|Pas par jour|Pasos por día|Kroky za den|Kroki dziennie
Date|Datum|Date|Fecha|Datum|Data
Visitors by hour|Besucher nach Uhrzeit|Visiteurs par heure|Visitantes por hora|Návštěvníci podle hodin|Goście według godzin
Weekday|Wochentag|Jour de la semaine|Día de la semana|Den v týdnu|Dzień tygodnia
Monday|Montag|Lundi|Lunes|Pondělí|Poniedziałek
Tuesday|Dienstag|Mardi|Martes|Úterý|Wtorek
Wednesday|Mittwoch|Mercredi|Miércoles|Středa|Środa
Thursday|Donnerstag|Jeudi|Jueves|Čtvrtek|Czwartek
Friday|Freitag|Vendredi|Viernes|Pátek|Piątek
Saturday|Samstag|Samedi|Sábado|Sobota|Sobota
Sunday|Sonntag|Dimanche|Domingo|Neděle|Niedziela
Flats: size and rent|Wohnungen: Größe und Miete|Appartements : surface et loyer|Pisos: tamaño y alquiler|Byty: velikost a nájem|Mieszkania: wielkość i czynsz
Floor area|Wohnfläche|Surface habitable|Superficie útil|Podlahová plocha|Powierzchnia mieszkania
District|Stadtteil|Quartier|Barrio|Čtvrť|Dzielnica
North|Nord|Nord|Norte|Sever|Północ
Harbour|Hafen|Port|Puerto|Přístav|Port
Branches by city|Filialen nach Stadt|Succursales par ville|Sucursales por ciudad|Pobočky podle měst|Oddziały według miast
City|Stadt|Ville|Ciudad|Město|Miasto
Customers|Kunden|Clients|Clientes|Zákazníci|Klienci
Opens in a new tab. Replace the numbers with your own in the table.|Öffnet sich in einem neuen Tab. Ersetze die Zahlen in der Tabelle durch deine eigenen.|S’ouvre dans un nouvel onglet. Remplacez les chiffres par les vôtres dans le tableau.|Se abre en una pestaña nueva. Sustituye los números por los tuyos en la tabla.|Otevře se na nové kartě. Čísla v tabulce nahraďte svými.|Otwiera się w nowej karcie. Zastąp liczby w tabeli własnymi.
Suggestions appear as soon as the table holds values.|Vorschläge erscheinen, sobald die Tabelle Werte enthält.|Les suggestions apparaissent dès que le tableau contient des valeurs.|Las sugerencias aparecen en cuanto la tabla contiene valores.|Návrhy se objeví, jakmile budou v tabulce hodnoty.|Propozycje pojawią się, gdy w tabeli będą wartości.
{y} by {x}|{y} nach {x}|{y} par {x}|{y} por {x}|{y} podle: {x}|{y} według: {x}
Number of entries by {x}|Anzahl der Einträge nach {x}|Nombre d’entrées par {x}|Número de entradas por {x}|Počet položek podle: {x}|Liczba pozycji według: {x}
Timeline|Zeitplan|Planning|Cronograma|Časová osa|Harmonogram
Every row has a start and an end, so bars along a timeline show what happens when.|Jede Zeile hat Anfang und Ende. Balken auf einer Zeitachse zeigen, was wann passiert.|Chaque ligne a un début et une fin : des barres sur une frise montrent ce qui se passe et quand.|Cada fila tiene un inicio y un fin, así que las barras en una línea de tiempo muestran qué pasa y cuándo.|Každý řádek má začátek a konec, pruhy na časové ose tak ukážou, co se kdy děje.|Każdy wiersz ma początek i koniec, więc paski na osi czasu pokazują, co i kiedy się dzieje.
Connections|Verbindungen|Liaisons|Conexiones|Spojení|Połączenia
The rows lead from one place to the next, so bands show how much flows where.|Die Zeilen führen von einer Stelle zur nächsten. Bänder zeigen, wie viel wohin fließt.|Les lignes mènent d’un point à l’autre : des bandes montrent combien va où.|Las filas llevan de un punto a otro, así que las bandas muestran cuánto fluye y adónde.|Řádky vedou z jednoho místa na druhé, pásy tak ukážou, kolik kam proudí.|Wiersze prowadzą z miejsca na miejsce, więc wstęgi pokazują, ile dokąd płynie.
Two groups with an amount: bands show how they connect.|Zwei Gruppen mit einem Betrag: Bänder zeigen, wie sie zusammenhängen.|Deux groupes et un montant : des bandes montrent leurs liens.|Dos grupos con una cantidad: las bandas muestran cómo se relacionan.|Dvě skupiny s množstvím: pásy ukážou, jak spolu souvisejí.|Dwie grupy z ilością: wstęgi pokazują, jak się łączą.
Where: {y}|Wo: {y}|Où : {y}|Dónde: {y}|Kde: {y}|Gdzie: {y}
Locations|Standorte|Emplacements|Ubicaciones|Polohy|Lokalizacje
Latitude and longitude put every row on the map.|Breiten- und Längengrad setzen jede Zeile auf die Karte.|Latitude et longitude placent chaque ligne sur la carte.|La latitud y la longitud sitúan cada fila en el mapa.|Zeměpisná šířka a délka umístí každý řádek na mapu.|Szerokość i długość geograficzna umieszczają każdy wiersz na mapie.
"{x}" holds cities, so circles on a map show where the large values are.|„{x}“ enthält Städte. Kreise auf einer Karte zeigen, wo die großen Werte liegen.|« {x} » contient des villes : des cercles sur une carte montrent où sont les grandes valeurs.|«{x}» contiene ciudades, así que los círculos en un mapa muestran dónde están los valores altos.|Sloupec „{x}“ obsahuje města, kruhy na mapě tak ukážou, kde jsou velké hodnoty.|„{x}” zawiera miasta, więc okręgi na mapie pokazują, gdzie są duże wartości.
"{x}" holds places on this map: {map}. Colour shows the pattern at a glance.|„{x}“ enthält Orte auf dieser Karte: {map}. Farbe zeigt das Muster auf einen Blick.|« {x} » contient des lieux de cette carte : {map}. La couleur montre la répartition d’un coup d’œil.|«{x}» contiene lugares de este mapa: {map}. El color muestra el patrón de un vistazo.|Sloupec „{x}“ obsahuje místa z této mapy: {map}. Barva ukáže rozložení na první pohled.|„{x}” zawiera miejsca z tej mapy: {map}. Kolor pokazuje układ na pierwszy rzut oka.
{y} over time|{y} im Zeitverlauf|{y} au fil du temps|{y} a lo largo del tiempo|{y} v čase|{y} w czasie
Time runs from {a} to {b}, so lines show the trend and let you compare the columns.|Die Zeit läuft von {a} bis {b}. Linien zeigen den Trend und machen die Spalten vergleichbar.|Le temps va de {a} à {b} : des courbes montrent la tendance et comparent les colonnes.|El tiempo va de {a} a {b}, así que las líneas muestran la tendencia y comparan las columnas.|Čas běží od {a} do {b}, čáry tak ukážou vývoj a porovnají sloupce.|Czas biegnie od {a} do {b}, więc linie pokazują trend i pozwalają porównać kolumny.
The columns add up, so stacked bars show the total and what it is made of.|Die Spalten ergeben zusammen ein Ganzes. Gestapelte Balken zeigen die Summe und ihre Teile.|Les colonnes s’additionnent : des barres empilées montrent le total et sa composition.|Las columnas se suman, así que las barras apiladas muestran el total y de qué se compone.|Sloupce se sčítají, skládané sloupce tak ukážou celek i jeho části.|Kolumny się sumują, więc skumulowane słupki pokazują całość i jej części.
Make-up|Zusammensetzung|Composition|Composición|Složení|Skład
Shares of the whole show how the mix shifts over time.|Anteile am Ganzen zeigen, wie sich die Mischung mit der Zeit verschiebt.|Les parts du total montrent comment la répartition évolue.|Las partes del total muestran cómo cambia la mezcla con el tiempo.|Podíly na celku ukážou, jak se složení mění v čase.|Udziały w całości pokazują, jak skład zmienia się w czasie.
Only a few points in time, so bars side by side compare them directly.|Nur wenige Zeitpunkte: Balken nebeneinander vergleichen sie direkt.|Peu de moments : des barres côte à côte les comparent directement.|Solo unos pocos momentos, así que las barras contiguas los comparan directamente.|Jen několik časových bodů, sloupce vedle sebe je porovnají přímo.|Tylko kilka momentów, więc słupki obok siebie porównują je bezpośrednio.
Time runs from {a} to {b}: one line for each entry in "{s}" compares their trends.|Die Zeit läuft von {a} bis {b}: Eine Linie je Eintrag in „{s}“ vergleicht die Trends.|Le temps va de {a} à {b} : une courbe par entrée de « {s} » compare leurs tendances.|El tiempo va de {a} a {b}: una línea por cada entrada de «{s}» compara sus tendencias.|Čas běží od {a} do {b}: jedna čára pro každou položku ve sloupci „{s}“ porovná jejich vývoj.|Czas biegnie od {a} do {b}: jedna linia na każdą pozycję w „{s}” porównuje ich trendy.
The parts in "{s}" add up, so a stack shows the total and what it is made of.|Die Teile in „{s}“ ergeben ein Ganzes. Ein Stapel zeigt die Summe und ihre Teile.|Les parts de « {s} » s’additionnent : un empilement montre le total et sa composition.|Las partes de «{s}» se suman, así que una pila muestra el total y de qué se compone.|Části ve sloupci „{s}“ se sčítají, skládaný graf tak ukáže celek i jeho části.|Części w „{s}” się sumują, więc wykres skumulowany pokazuje całość i jej części.
Time runs from {a} to {b}, so a line shows the trend.|Die Zeit läuft von {a} bis {b}. Eine Linie zeigt den Trend.|Le temps va de {a} à {b} : une courbe montre la tendance.|El tiempo va de {a} a {b}, así que una línea muestra la tendencia.|Čas běží od {a} do {b}, čára tak ukáže vývoj.|Czas biegnie od {a} do {b}, więc linia pokazuje trend.
With few points in time, bars make single periods easy to compare.|Bei wenigen Zeitpunkten lassen sich einzelne Zeiträume mit Balken gut vergleichen.|Avec peu de moments, des barres permettent de comparer facilement les périodes.|Con pocos momentos, las barras permiten comparar bien los periodos.|Při malém počtu časových bodů se jednotlivá období dobře porovnají sloupci.|Przy niewielu momentach słupki ułatwiają porównanie okresów.
{y}, day by day|{y}, Tag für Tag|{y}, jour par jour|{y}, día a día|{y}, den po dni|{y}, dzień po dniu
There is a value for most days, so a calendar shows weekdays, seasons and gaps.|Fast jeder Tag hat einen Wert. Ein Kalender zeigt Wochentage, Jahreszeiten und Lücken.|Presque chaque jour a une valeur : un calendrier montre les jours de la semaine, les saisons et les manques.|Casi todos los días tienen un valor, así que un calendario muestra días de la semana, temporadas y huecos.|Většina dnů má hodnotu, kalendář tak ukáže dny v týdnu, roční období i mezery.|Większość dni ma wartość, więc kalendarz pokazuje dni tygodnia, pory roku i luki.
"{s}" has too many entries for lines, so colour shows them all in one grid.|„{s}“ hat zu viele Einträge für Linien. Farbe zeigt alle in einem Raster.|« {s} » a trop d’entrées pour des courbes : la couleur les montre toutes dans une grille.|«{s}» tiene demasiadas entradas para líneas, así que el color las muestra todas en una cuadrícula.|Sloupec „{s}“ má na čáry příliš mnoho položek, barva je ukáže všechny v jedné mřížce.|„{s}” ma za dużo pozycji na linie, więc kolor pokazuje je wszystkie w jednej siatce.
Number of entries over time|Anzahl der Einträge im Zeitverlauf|Nombre d’entrées au fil du temps|Número de entradas a lo largo del tiempo|Počet položek v čase|Liczba pozycji w czasie
There are dates but no amounts, so this counts the rows for each period.|Es gibt Daten, aber keine Beträge. Deshalb werden die Zeilen je Zeitraum gezählt.|Il y a des dates mais pas de montants : les lignes sont comptées par période.|Hay fechas pero no cantidades, así que se cuentan las filas de cada periodo.|Jsou tu data, ale žádná množství, proto se počítají řádky za každé období.|Są daty, ale brak ilości, więc liczone są wiersze w każdym okresie.
{x} from {a} to {b}|{x} von {a} bis {b}|{x} de {a} à {b}|{x} de {a} a {b}|{x} od {a} do {b}|{x} od {a} do {b}
The columns are years, so lines show how each row develops.|Die Spalten sind Jahre. Linien zeigen, wie sich jede Zeile entwickelt.|Les colonnes sont des années : des courbes montrent l’évolution de chaque ligne.|Las columnas son años, así que las líneas muestran cómo evoluciona cada fila.|Sloupce jsou roky, čáry tak ukážou vývoj každého řádku.|Kolumny to lata, więc linie pokazują rozwój każdego wiersza.
{a} and {b} compared|{a} und {b} im Vergleich|{a} et {b} comparés|{a} y {b} comparados|Porovnání: {a} a {b}|Porównanie: {a} i {b}
Two values for each row: the slope shows who gained and who lost.|Zwei Werte je Zeile: Die Steigung zeigt, wer gewonnen und wer verloren hat.|Deux valeurs par ligne : la pente montre qui a gagné et qui a perdu.|Dos valores por fila: la pendiente muestra quién ganó y quién perdió.|Dvě hodnoty na řádek: sklon ukáže, kdo si polepšil a kdo ztratil.|Dwie wartości na wiersz: nachylenie pokazuje, kto zyskał, a kto stracił.
First and last year side by side show who gained and who lost.|Erstes und letztes Jahr nebeneinander zeigen, wer gewonnen und wer verloren hat.|La première et la dernière année côte à côte montrent qui a gagné et qui a perdu.|El primer y el último año juntos muestran quién ganó y quién perdió.|První a poslední rok vedle sebe ukážou, kdo si polepšil a kdo ztratil.|Pierwszy i ostatni rok obok siebie pokazują, kto zyskał, a kto stracił.
Several values for each entry stand side by side, so you can compare them.|Mehrere Werte je Eintrag stehen nebeneinander und lassen sich vergleichen.|Plusieurs valeurs par entrée côte à côte, pour les comparer.|Varios valores por entrada, uno junto a otro, para compararlos.|Více hodnot pro každou položku stojí vedle sebe a lze je porovnat.|Kilka wartości na pozycję stoi obok siebie, więc można je porównać.
Make-up by {x}|Zusammensetzung nach {x}|Composition par {x}|Composición por {x}|Složení podle: {x}|Skład według: {x}
Bars of equal length compare the mix, whatever the size.|Gleich lange Balken vergleichen die Mischung, egal wie groß die Summe ist.|Des barres de même longueur comparent la répartition, quelle que soit la taille.|Barras de igual longitud comparan la mezcla, sea cual sea el tamaño.|Stejně dlouhé pruhy porovnají složení bez ohledu na velikost.|Paski równej długości porównują skład bez względu na wielkość.
A grid of numbers is hard to read; colour shows the high and low spots at once.|Ein Zahlenraster liest sich schwer. Farbe zeigt Höhen und Tiefen sofort.|Une grille de nombres se lit mal ; la couleur montre tout de suite les hauts et les bas.|Una cuadrícula de números cuesta de leer; el color muestra al instante los altos y los bajos.|Mřížka čísel se špatně čte, barva ukáže vysoká a nízká místa okamžitě.|Siatkę liczb trudno się czyta, a kolor od razu pokazuje wysokie i niskie miejsca.
Spread of the values|Streuung der Werte|Dispersion des valeurs|Dispersión de los valores|Rozptyl hodnot|Rozrzut wartości
Boxes show the typical value and the spread of each column.|Boxen zeigen den typischen Wert und die Streuung jeder Spalte.|Des boîtes montrent la valeur typique et la dispersion de chaque colonne.|Las cajas muestran el valor típico y la dispersión de cada columna.|Krabice ukážou typickou hodnotu a rozptyl každého sloupce.|Pudełka pokazują typową wartość i rozrzut każdej kolumny.
{y} step by step|{y} Schritt für Schritt|{y} étape par étape|{y} paso a paso|{y} krok za krokem|{y} krok po kroku
Gains and losses follow each other, so steps show how the total comes about.|Gewinne und Verluste folgen aufeinander. Stufen zeigen, wie die Summe entsteht.|Gains et pertes se suivent : des paliers montrent comment se forme le total.|Las ganancias y las pérdidas se suceden, así que los escalones muestran cómo se llega al total.|Zisky a ztráty následují za sebou, stupně tak ukážou, jak vznikl součet.|Zyski i straty następują po sobie, więc stopnie pokazują, jak powstaje suma.
Each step is smaller than the one before, so a funnel shows where people drop out.|Jeder Schritt ist kleiner als der davor. Ein Trichter zeigt, wo Leute abspringen.|Chaque étape est plus petite que la précédente : un entonnoir montre où l’on perd du monde.|Cada paso es menor que el anterior, así que un embudo muestra dónde se pierde gente.|Každý krok je menší než předchozí, trychtýř tak ukáže, kde lidé odpadají.|Każdy krok jest mniejszy od poprzedniego, więc lejek pokazuje, gdzie ludzie rezygnują.
The average for each entry in "{x}", in order of size.|Der Durchschnitt je Eintrag in „{x}“, nach Größe sortiert.|La moyenne de chaque entrée de « {x} », par ordre de grandeur.|La media de cada entrada de «{x}», por orden de tamaño.|Průměr každé položky ve sloupci „{x}“ seřazený podle velikosti.|Średnia dla każdej pozycji w „{x}”, według wielkości.
"{x}" has a natural order, which the bars keep.|„{x}“ hat eine natürliche Reihenfolge, die Balken behalten sie bei.|« {x} » a un ordre naturel, que les barres respectent.|«{x}» tiene un orden natural, que las barras respetan.|Sloupec „{x}“ má přirozené pořadí, které graf zachová.|„{x}” ma naturalną kolejność, którą słupki zachowują.
The largest entries first; the rest is added up as "Other".|Die größten Einträge zuerst, der Rest ist als „Andere“ zusammengefasst.|Les plus grandes entrées d’abord ; le reste est regroupé dans « Autres ».|Las entradas mayores primero; el resto se suma como «Otros».|Největší položky jsou první, zbytek je sečten jako „Ostatní“.|Najpierw największe pozycje, reszta zsumowana jako „Inne”.
One value for each entry in "{x}", in order of size.|Ein Wert je Eintrag in „{x}“, nach Größe sortiert.|Une valeur par entrée de « {x} », par ordre de grandeur.|Un valor por cada entrada de «{x}», por orden de tamaño.|Jedna hodnota pro každou položku ve sloupci „{x}“ seřazená podle velikosti.|Jedna wartość na każdą pozycję w „{x}”, według wielkości.
The shares add up to 100 %, so a ring shows the parts of the whole.|Die Anteile ergeben 100 %. Ein Ring zeigt die Teile des Ganzen.|Les parts totalisent 100 % : un anneau montre les parts du tout.|Las partes suman el 100 %, así que un anillo muestra las partes del todo.|Podíly dávají dohromady 100 %, prstenec tak ukáže části celku.|Udziały sumują się do 100%, więc pierścień pokazuje części całości.
A few parts of one whole fit into a ring.|Wenige Teile eines Ganzen passen gut in einen Ring.|Quelques parts d’un tout tiennent bien dans un anneau.|Unas pocas partes de un todo caben en un anillo.|Několik částí jednoho celku se vejde do prstence.|Kilka części jednej całości mieści się w pierścieniu.
Many parts of one whole: the area shows the share of each.|Viele Teile eines Ganzen: Die Fläche zeigt den Anteil.|De nombreuses parts d’un tout : la surface montre la part de chacune.|Muchas partes de un todo: el área muestra la proporción de cada una.|Mnoho částí jednoho celku: plocha ukáže podíl každé z nich.|Wiele części jednej całości: pole pokazuje udział każdej z nich.
{y}: spread by {x}|{y}: Streuung nach {x}|{y} : dispersion par {x}|{y}: dispersión por {x}|{y}: rozptyl podle: {x}|{y}: rozrzut według: {x}
Several values for each entry: boxes show the typical value, the spread and outliers.|Mehrere Werte je Eintrag: Boxen zeigen den typischen Wert, die Streuung und Ausreißer.|Plusieurs valeurs par entrée : des boîtes montrent la valeur typique, la dispersion et les valeurs aberrantes.|Varios valores por entrada: las cajas muestran el valor típico, la dispersión y los valores atípicos.|Více hodnot pro každou položku: krabice ukážou typickou hodnotu, rozptyl a odlehlé hodnoty.|Kilka wartości na pozycję: pudełka pokazują typową wartość, rozrzut i wartości odstające.
Every entry in "{a}" belongs to one group in "{b}", so nested areas show both levels.|Jeder Eintrag in „{a}“ gehört zu einer Gruppe in „{b}“. Verschachtelte Flächen zeigen beide Ebenen.|Chaque entrée de « {a} » appartient à un groupe de « {b} » : des surfaces imbriquées montrent les deux niveaux.|Cada entrada de «{a}» pertenece a un grupo de «{b}», así que las áreas anidadas muestran ambos niveles.|Každá položka ve sloupci „{a}“ patří do jedné skupiny ve sloupci „{b}“, vnořené plochy tak ukážou obě úrovně.|Każda pozycja w „{a}” należy do jednej grupy w „{b}”, więc zagnieżdżone pola pokazują oba poziomy.
Two groups at once: bars side by side compare "{b}" within "{a}".|Zwei Gruppen zugleich: Balken nebeneinander vergleichen „{b}“ innerhalb von „{a}“.|Deux groupes à la fois : des barres côte à côte comparent « {b} » au sein de « {a} ».|Dos grupos a la vez: las barras contiguas comparan «{b}» dentro de «{a}».|Dvě skupiny najednou: sloupce vedle sebe porovnají „{b}“ v rámci „{a}“.|Dwie grupy naraz: słupki obok siebie porównują „{b}” w ramach „{a}”.
Two groups at once: stacks show "{b}" within "{a}".|Zwei Gruppen zugleich: Stapel zeigen „{b}“ innerhalb von „{a}“.|Deux groupes à la fois : des empilements montrent « {b} » au sein de « {a} ».|Dos grupos a la vez: las pilas muestran «{b}» dentro de «{a}».|Dvě skupiny najednou: skládané sloupce ukážou „{b}“ v rámci „{a}“.|Dwie grupy naraz: słupki skumulowane pokazują „{b}” w ramach „{a}”.
Two groups make a grid; colour shows where the high values meet.|Zwei Gruppen ergeben ein Raster. Farbe zeigt, wo sich hohe Werte treffen.|Deux groupes forment une grille ; la couleur montre où se croisent les valeurs élevées.|Dos grupos forman una cuadrícula; el color muestra dónde coinciden los valores altos.|Dvě skupiny tvoří mřížku, barva ukáže, kde se setkávají vysoké hodnoty.|Dwie grupy tworzą siatkę, a kolor pokazuje, gdzie spotykają się wysokie wartości.
How often each entry in "{x}" occurs.|Wie oft jeder Eintrag in „{x}“ vorkommt.|Fréquence de chaque entrée de « {x} ».|Con qué frecuencia aparece cada entrada de «{x}».|Jak často se která položka ve sloupci „{x}“ vyskytuje.|Jak często występuje każda pozycja w „{x}”.
{a} and {b}|{a} und {b}|{a} et {b}|{a} y {b}|{a} a {b}|{a} i {b}
"{a}" and "{b}" rise together; every point is one row.|„{a}“ und „{b}“ steigen gemeinsam. Jeder Punkt ist eine Zeile.|« {a} » et « {b} » augmentent ensemble ; chaque point est une ligne.|«{a}» y «{b}» suben a la vez; cada punto es una fila.|„{a}“ a „{b}“ rostou společně, každý bod je jeden řádek.|„{a}” i „{b}” rosną razem, a każdy punkt to jeden wiersz.
When "{a}" rises, "{b}" falls; every point is one row.|Wenn „{a}“ steigt, sinkt „{b}“. Jeder Punkt ist eine Zeile.|Quand « {a} » augmente, « {b} » baisse ; chaque point est une ligne.|Cuando «{a}» sube, «{b}» baja; cada punto es una fila.|Když „{a}“ roste, „{b}“ klesá, každý bod je jeden řádek.|Gdy „{a}” rośnie, „{b}” spada, a każdy punkt to jeden wiersz.
Every point is one row, so you see whether "{a}" and "{b}" are related.|Jeder Punkt ist eine Zeile. So siehst du, ob „{a}“ und „{b}“ zusammenhängen.|Chaque point est une ligne : vous voyez si « {a} » et « {b} » sont liés.|Cada punto es una fila, así ves si «{a}» y «{b}» están relacionados.|Každý bod je jeden řádek, uvidíte tak, zda „{a}“ a „{b}“ spolu souvisejí.|Każdy punkt to jeden wiersz, więc widać, czy „{a}” i „{b}” są powiązane.
Distribution of {y}|Verteilung: {y}|Distribution : {y}|Distribución: {y}|Rozdělení: {y}|Rozkład: {y}
Many single values: this shows which ones are common and which are rare.|Viele einzelne Werte: So siehst du, welche häufig und welche selten sind.|De nombreuses valeurs isolées : on voit lesquelles sont fréquentes et lesquelles sont rares.|Muchos valores sueltos: así se ve cuáles son frecuentes y cuáles raros.|Mnoho jednotlivých hodnot: ukáže se, které jsou časté a které vzácné.|Wiele pojedynczych wartości: widać, które są częste, a które rzadkie.
One column of numbers, shown row by row.|Eine Spalte mit Zahlen, Zeile für Zeile gezeigt.|Une colonne de nombres, ligne par ligne.|Una columna de números, fila por fila.|Jeden sloupec čísel zobrazený řádek po řádku.|Jedna kolumna liczb, wiersz po wierszu.
Leave out row|Zeile weglassen|Exclure la ligne|Omitir fila|Vynechat řádek|Pominięcie wiersza
Use this row again|Zeile wieder verwenden|Réutiliser cette ligne|Volver a usar esta fila|Znovu použít tento řádek|Użyj ponownie tego wiersza
Leave out of the chart|Im Diagramm weglassen|Exclure du graphique|Omitir en el gráfico|Vynechat z grafu|Pomiń na wykresie
Insert row above|Zeile darüber einfügen|Insérer une ligne au-dessus|Insertar fila encima|Vložit řádek nad|Wstaw wiersz powyżej
Insert row below|Zeile darunter einfügen|Insérer une ligne en dessous|Insertar fila debajo|Vložit řádek pod|Wstaw wiersz poniżej
Delete row|Zeile löschen|Supprimer la ligne|Eliminar fila|Smazat řádek|Usuń wiersz
Name of the column|Name der Spalte|Nom de la colonne|Nombre de la columna|Název sloupce|Nazwa kolumny
Rename column|Spalte umbenennen|Renommer la colonne|Cambiar nombre de columna|Přejmenovat sloupec|Zmiana nazwy kolumny
Change column type|Spaltenart ändern|Changer le type de colonne|Cambiar tipo de columna|Změnit typ sloupce|Zmiana typu kolumny
Recognise by itself|Selbst erkennen|Reconnaître automatiquement|Reconocer automáticamente|Rozpoznat automaticky|Rozpoznaj automatycznie
Numbers|Zahlen|Nombres|Números|Čísla|Liczby
Dates|Datumsangaben|Dates|Fechas|Data|Daty
Text|Text|Texte|Texto|Text|Tekst
Insert column on the left|Spalte links einfügen|Insérer une colonne à gauche|Insertar columna a la izquierda|Vložit sloupec vlevo|Wstaw kolumnę z lewej
Insert column on the right|Spalte rechts einfügen|Insérer une colonne à droite|Insertar columna a la derecha|Vložit sloupec vpravo|Wstaw kolumnę z prawej
Delete column|Spalte löschen|Supprimer la colonne|Eliminar columna|Smazat sloupec|Usuń kolumnę
Not a value of this column, so it is left out|Passt nicht zu dieser Spalte und wird weggelassen|Ne correspond pas à cette colonne et est ignoré|No corresponde a esta columna, así que se omite|Neodpovídá tomuto sloupci, proto se vynechá|Nie pasuje do tej kolumny, więc jest pomijane
Paste|Einfügen|Coller|Pegar|Vložit|Wklej
Classic|Klassisch|Classique|Clásico|Klasická|Klasyczna
Printing ink|Druckfarbe|Encre d’imprimerie|Tinta de imprenta|Tiskařská čerň|Farba drukarska
Fresh|Frisch|Frais|Fresco|Svěží|Świeża
Earth|Erde|Terre|Tierra|Země|Ziemia
Berry|Beere|Baies|Bayas|Lesní plody|Jagody
Neon|Neon|Néon|Neón|Neon|Neon
Colour-blind safe|Bei Farbschwäche gut lesbar|Adapté au daltonisme|Apto para daltónicos|Vhodná pro barvoslepé|Przyjazna dla daltonistów
Clean|Klar|Épuré|Limpio|Čistý|Czysty
Newspaper|Zeitung|Journal|Periódico|Noviny|Gazeta
Soft|Sanft|Doux|Suave|Jemný|Łagodny
Blush|Rosé|Rosé|Rosado|Růžový|Różowy
Desert|Wüste|Désert|Desierto|Poušť|Pustynia
Plain|Schlicht|Sobre|Sobrio|Prostý|Prosty
Night|Nacht|Nuit|Noche|Noc|Noc
For documents, slides and messages.|Für Dokumente, Folien und Nachrichten.|Pour les documents, les diapositives et les messages.|Para documentos, diapositivas y mensajes.|Pro dokumenty, prezentace a zprávy.|Do dokumentów, slajdów i wiadomości.
Vector graphic (SVG)|Vektorgrafik (SVG)|Image vectorielle (SVG)|Gráfico vectorial (SVG)|Vektorová grafika (SVG)|Grafika wektorowa (SVG)
Sharp at any size. For websites, Figma, Illustrator and Inkscape. The font is inside.|In jeder Größe scharf. Für Websites, Figma, Illustrator und Inkscape. Die Schrift ist enthalten.|Net à toutes les tailles. Pour les sites web, Figma, Illustrator et Inkscape. La police est incluse.|Nítido en cualquier tamaño. Para sitios web, Figma, Illustrator e Inkscape. La fuente va incluida.|Ostrá v každé velikosti. Pro weby, Figmu, Illustrator a Inkscape. Písmo je uvnitř.|Ostra w każdym rozmiarze. Do stron internetowych, Figmy, Illustratora i Inkscape. Krój pisma jest w środku.
PDF|PDF|PDF|PDF|PDF|PDF
Sharp shapes and text you can select, ready to print.|Scharfe Formen und auswählbarer Text, druckfertig.|Formes nettes et texte sélectionnable, prêt à imprimer.|Formas nítidas y texto seleccionable, listo para imprimir.|Ostré tvary a text, který lze označit, připraveno k tisku.|Ostre kształty i tekst, który można zaznaczyć, gotowe do druku.
Interactive web page (HTML)|Interaktive Webseite (HTML)|Page web interactive (HTML)|Página web interactiva (HTML)|Interaktivní webová stránka (HTML)|Interaktywna strona (HTML)
One file that opens in any browser, also without internet: values on hover, a legend that highlights, and a table to sort.|Eine Datei, die sich in jedem Browser öffnet, auch ohne Internet: Werte beim Darüberfahren, eine Legende zum Hervorheben und eine sortierbare Tabelle.|Un fichier qui s’ouvre dans tout navigateur, même sans internet : valeurs au survol, légende qui met en avant et tableau à trier.|Un archivo que se abre en cualquier navegador, incluso sin internet: valores al pasar el ratón, una leyenda que destaca y una tabla ordenable.|Jeden soubor, který se otevře v každém prohlížeči i bez internetu: hodnoty po najetí myší, zvýrazňování v legendě a řaditelná tabulka.|Jeden plik, który otworzy się w każdej przeglądarce, także bez internetu: wartości po najechaniu, legenda z wyróżnianiem i tabela do sortowania.
Small picture (WebP)|Kleines Bild (WebP)|Petite image (WebP)|Imagen pequeña (WebP)|Malý obrázek (WebP)|Mały obraz (WebP)
For websites: much smaller than PNG.|Für Websites: viel kleiner als PNG.|Pour les sites web : bien plus léger que le PNG.|Para sitios web: mucho más ligera que PNG.|Pro weby: mnohem menší než PNG.|Do stron internetowych: znacznie mniejszy niż PNG.
Values in the chart (CSV)|Werte im Diagramm (CSV)|Valeurs du graphique (CSV)|Valores del gráfico (CSV)|Hodnoty v grafu (CSV)|Wartości z wykresu (CSV)
The numbers behind the chart as a table, after adding up and sorting.|Die Zahlen hinter dem Diagramm als Tabelle, zusammengezählt und sortiert.|Les chiffres du graphique sous forme de tableau, additionnés et triés.|Los números del gráfico en forma de tabla, sumados y ordenados.|Čísla z grafu jako tabulka, po sečtení a seřazení.|Liczby z wykresu jako tabela, po zsumowaniu i posortowaniu.
There is no chart yet.|Es gibt noch kein Diagramm.|Il n’y a pas encore de graphique.|Todavía no hay ningún gráfico.|Zatím tu není žádný graf.|Nie ma jeszcze wykresu.
The picture is on the clipboard.|Das Bild ist in der Zwischenablage.|L’image est dans le presse-papiers.|La imagen está en el portapapeles.|Obrázek je ve schránce.|Obraz jest w schowku.
Export chart|Diagramm exportieren|Exporter le graphique|Exportar gráfico|Exportovat graf|Eksport wykresu
Copy the cells in Excel, Google Sheets, a web page or an email and paste them here. Commas, semicolons, tabs and Markdown tables are recognised.|Kopiere die Zellen in Excel, Google Sheets, einer Webseite oder E-Mail und füge sie hier ein. Kommas, Semikolons, Tabs und Markdown-Tabellen werden erkannt.|Copiez les cellules depuis Excel, Google Sheets, une page web ou un e-mail et collez-les ici. Virgules, points-virgules, tabulations et tableaux Markdown sont reconnus.|Copia las celdas de Excel, Google Sheets, una página web o un correo y pégalas aquí. Se reconocen comas, puntos y comas, tabuladores y tablas Markdown.|Zkopírujte buňky z Excelu, Google Sheets, webové stránky nebo e-mailu a vložte je sem. Rozpoznají se čárky, středníky, tabulátory i tabulky Markdown.|Skopiuj komórki z Excela, Arkuszy Google, strony lub e-maila i wklej je tutaj. Rozpoznawane są przecinki, średniki, tabulatory i tabele Markdown.
Month;Revenue\nJanuary;1200\nFebruary;1350|Monat;Umsatz\nJanuar;1200\nFebruar;1350|Mois;Recettes\nJanvier;1200\nFévrier;1350|Mes;Ingresos\nEnero;1200\nFebrero;1350|Měsíc;Tržby\nLeden;1200\nÚnor;1350|Miesiąc;Przychód\nStyczeń;1200\nLuty;1350
Show charts|Diagramme zeigen|Afficher les graphiques|Mostrar gráficos|Zobrazit grafy|Pokaż wykresy
dates with time|Datum mit Uhrzeit|dates avec heure|fechas con hora|data s časem|daty z godziną
dates|Datumsangaben|dates|fechas|data|daty
weeks|Wochen|semaines|semanas|týdny|tygodnie
months|Monate|mois|meses|měsíce|miesiące
quarters|Quartale|trimestres|trimestres|čtvrtletí|kwartały
years|Jahre|années|años|roky|lata
empty|leer|vide|vacía|prázdný|pusta
latitude|Breitengrad|latitude|latitud|zeměpisná šířka|szerokość geogr.
longitude|Längengrad|longitude|longitud|zeměpisná délka|długość geogr.
running number|laufende Nummer|numéro d’ordre|número correlativo|pořadové číslo|numer porządkowy
shares|Anteile|parts|porcentajes|podíly|udziały
amounts|Mengen|quantités|cantidades|množství|ilości
amounts in {unit}|Mengen in {unit}|quantités en {unit}|cantidades en {unit}|množství v {unit}|ilości w {unit}
cities|Städte|villes|ciudades|města|miasta
places: {map}|Orte: {map}|lieux : {map}|lugares: {map}|místa: {map}|miejsca: {map}
categories in order|geordnete Kategorien|catégories ordonnées|categorías ordenadas|seřazené kategorie|uporządkowane kategorie
{n} categories|{n} Kategorien|{n} catégories|{n} categorías|kategorie: {n}|kategorie: {n}
names|Namen|noms|nombres|názvy|nazwy
text|Text|texte|texto|text|tekst
Best match|Passt am besten|Meilleur choix|La mejor opción|Nejlepší volba|Najlepsze dopasowanie
What your table can show|Das kann deine Tabelle zeigen|Ce que votre tableau peut montrer|Lo que tu tabla puede mostrar|Co může vaše tabulka ukázat|Co może pokazać Twoja tabela
{n} rows were read. This is how the columns were understood; click one to change it.|{n} Zeilen gelesen. So wurden die Spalten verstanden; klick eine an, um das zu ändern.|{n} lignes lues. Voici comment les colonnes ont été comprises ; cliquez sur l’une d’elles pour la modifier.|Se leyeron {n} filas. Así se entendieron las columnas; haz clic en una para cambiarla.|Načtené řádky: {n}. Takto byly sloupce pochopeny, kliknutím je změníte.|Odczytane wiersze: {n}. Tak zrozumiano kolumny; kliknij jedną, aby to zmienić.
There is nothing to draw yet. Enter some values in the table.|Es gibt noch nichts zu zeichnen. Trag ein paar Werte in die Tabelle ein.|Il n’y a encore rien à dessiner. Saisissez quelques valeurs dans le tableau.|Todavía no hay nada que dibujar. Escribe algunos valores en la tabla.|Zatím není co kreslit. Zadejte do tabulky nějaké hodnoty.|Nie ma jeszcze czego rysować. Wpisz kilka wartości do tabeli.
Open the table|Tabelle öffnen|Ouvrir le tableau|Abrir la tabla|Otevřít tabulku|Otwórz tabelę
Add a title|Titel hinzufügen|Ajouter un titre|Añadir un título|Přidat nadpis|Dodaj tytuł
{n} left out|{n} weggelassen|{n} exclues|{n} omitidas|vynecháno: {n}|pominięto: {n}
Natural Earth, 2019|Natural Earth, 2019|Natural Earth, 2019|Natural Earth, 2019|Natural Earth, 2019|Natural Earth, 2019
Alt|Alt|Alt|Alt|Alt|Alt
"""

ROOT = Path(__file__).resolve().parent.parent
table = {k: [k] * 5 for k in SAME}
for line in filter(None, map(str.strip, S.split("\n"))):
    key, *tr = [c.strip().replace("\\n", "\n") for c in line.split("|")]
    assert len(tr) == 5 and all(tr), line
    assert key not in table, f"twice: {key}"
    for v in tr:
        assert set(re.findall(r"\{\w+\}", key)) == set(re.findall(r"\{\w+\}", v)), line
    table[key] = tr
for i, lang in enumerate(LANGS):
    lines = [f"// Chart Studio · {lang} (generated by tests/i18n_src.py)", "export default {"]
    lines += [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v[i], ensure_ascii=False)}," for k, v in table.items()]
    lines.append("};")
    (ROOT / "js" / f"i18n-{lang}.js").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(len(table), "strings x", len(LANGS), "languages")
