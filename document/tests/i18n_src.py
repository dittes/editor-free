#!/usr/bin/env python3
"""Source of Document Studio's translation tables. Run it to regenerate js/i18n-<lang>.js.

  python3 tests/i18n_src.py

One line per text: English | de | fr | es | cs | pl. German uses the informal "du".
"""
from pathlib import Path
import json

LANGS = ["de", "fr", "es", "cs", "pl"]
TABLE = r"""
# Files
New document|Neues Dokument|Nouveau document|Nuevo documento|Nový dokument|Nowy dokument
{n} pictures could not be found. Open the file together with its pictures to include them.|{n} Bilder wurden nicht gefunden. Öffne die Datei zusammen mit ihren Bildern, um sie zu übernehmen.|{n} images sont introuvables. Ouvrez le fichier avec ses images pour les inclure.|No se encontraron {n} imágenes. Abre el archivo junto con sus imágenes para incluirlas.|Počet nenalezených obrázků: {n}. Otevřete soubor spolu s obrázky, aby se vložily.|Nie znaleziono obrazów: {n}. Otwórz plik razem z obrazami, aby je dołączyć.
"{name}" is an old .doc file or protected with a password. Save it as .docx without a password in Word or LibreOffice first.|„{name}“ ist eine alte .doc-Datei oder mit einem Passwort geschützt. Speichere sie zuerst in Word oder LibreOffice als .docx ohne Passwort.|« {name} » est un ancien fichier .doc ou est protégé par un mot de passe. Enregistrez-le d’abord en .docx sans mot de passe dans Word ou LibreOffice.|«{name}» es un archivo .doc antiguo o está protegido con contraseña. Guárdalo primero como .docx sin contraseña en Word o LibreOffice.|„{name}“ je starý soubor .doc nebo je chráněný heslem. Nejprve ho ve Wordu nebo LibreOffice uložte jako .docx bez hesla.|„{name}” to stary plik .doc lub plik chroniony hasłem. Zapisz go najpierw w programie Word lub LibreOffice jako .docx bez hasła.
"{name}" is an OpenDocument file. Save it as .docx in LibreOffice first.|„{name}“ ist eine OpenDocument-Datei. Speichere sie zuerst in LibreOffice als .docx.|« {name} » est un fichier OpenDocument. Enregistrez-le d’abord en .docx dans LibreOffice.|«{name}» es un archivo OpenDocument. Guárdalo primero como .docx en LibreOffice.|„{name}“ je soubor OpenDocument. Nejprve ho v LibreOffice uložte jako .docx.|„{name}” to plik OpenDocument. Zapisz go najpierw jako .docx w LibreOffice.
"{name}" is not a Word document.|„{name}“ ist kein Word-Dokument.|« {name} » n’est pas un document Word.|«{name}» no es un documento de Word.|„{name}“ není dokument Wordu.|„{name}” nie jest dokumentem programu Word.
PDF files open in PDF Studio, which you find in the menu at the top left.|PDF-Dateien öffnest du in PDF Studio, das du im Menü oben links findest.|Les fichiers PDF s’ouvrent dans PDF Studio, dans le menu en haut à gauche.|Los archivos PDF se abren en PDF Studio, que está en el menú de arriba a la izquierda.|Soubory PDF se otevírají v PDF Studiu, které najdete v nabídce vlevo nahoře.|Pliki PDF otwiera PDF Studio, które znajdziesz w menu w lewym górnym rogu.
"{name}" is not a text document.|„{name}“ ist kein Textdokument.|« {name} » n’est pas un document texte.|«{name}» no es un documento de texto.|„{name}“ není textový dokument.|„{name}” nie jest dokumentem tekstowym.
Text documents|Textdokumente|Documents texte|Documentos de texto|Textové dokumenty|Dokumenty tekstowe
"{name}" could not be read as a picture.|„{name}“ konnte nicht als Bild gelesen werden.|Impossible de lire « {name} » comme image.|No se pudo leer «{name}» como imagen.|„{name}“ nelze načíst jako obrázek.|Nie można odczytać „{name}” jako obrazu.
The document could not be saved: {msg}|Das Dokument konnte nicht gespeichert werden: {msg}|Impossible d’enregistrer le document : {msg}|No se pudo guardar el documento: {msg}|Dokument nelze uložit: {msg}|Nie można zapisać dokumentu: {msg}
Word document|Word-Dokument|Document Word|Documento de Word|Dokument Wordu|Dokument Word
Word document (DOCX)|Word-Dokument (DOCX)|Document Word (DOCX)|Documento de Word (DOCX)|Dokument Wordu (DOCX)|Dokument Word (DOCX)
Web page (HTML)|Webseite (HTML)|Page web (HTML)|Página web (HTML)|Webová stránka (HTML)|Strona WWW (HTML)
New…|Neu…|Nouveau…|Nuevo…|Nový…|Nowy…
# Review
Track changes|Änderungen verfolgen|Suivre les modifications|Control de cambios|Sledovat změny|Śledź zmiany
Changes are tracked|Änderungen werden verfolgt|Les modifications sont suivies|Los cambios se registran|Změny se sledují|Zmiany są śledzone
Changes are no longer tracked|Änderungen werden nicht mehr verfolgt|Les modifications ne sont plus suivies|Los cambios ya no se registran|Změny se už nesledují|Zmiany nie są już śledzone
Delete all comments|Alle Kommentare löschen|Supprimer tous les commentaires|Eliminar todos los comentarios|Smazat všechny komentáře|Usuń wszystkie komentarze
All comments in this document will be deleted.|Alle Kommentare in diesem Dokument werden gelöscht.|Tous les commentaires de ce document seront supprimés.|Se eliminarán todos los comentarios de este documento.|Všechny komentáře v tomto dokumentu budou smazány.|Wszystkie komentarze w tym dokumencie zostaną usunięte.
Comment…|Kommentar…|Commentaire…|Comentario…|Komentář…|Komentarz…
Add comment|Kommentar hinzufügen|Ajouter un commentaire|Añadir comentario|Přidat komentář|Dodaj komentarz
Edit comment|Kommentar bearbeiten|Modifier le commentaire|Editar comentario|Upravit komentář|Edytuj komentarz
Delete comment|Kommentar löschen|Supprimer le commentaire|Eliminar comentario|Smazat komentář|Usuń komentarz
Accept change|Änderung annehmen|Accepter la modification|Aceptar cambio|Přijmout změnu|Zaakceptuj zmianę
Reject change|Änderung ablehnen|Refuser la modification|Rechazar cambio|Odmítnout změnu|Odrzuć zmianę
Comments and changes|Kommentare und Änderungen|Commentaires et modifications|Comentarios y cambios|Komentáře a změny|Komentarze i zmiany
Review|Überprüfen|Révision|Revisión|Revize|Recenzja
Accept all changes|Alle Änderungen annehmen|Accepter toutes les modifications|Aceptar todos los cambios|Přijmout všechny změny|Zaakceptuj wszystkie zmiany
Reject all changes|Alle Änderungen ablehnen|Refuser toutes les modifications|Rechazar todos los cambios|Odmítnout všechny změny|Odrzuć wszystkie zmiany
Your name…|Dein Name…|Votre nom…|Tu nombre…|Vaše jméno…|Twoje imię…
No comments or tracked changes. Select text and click the plus to comment on it.|Keine Kommentare oder verfolgten Änderungen. Markiere Text und klicke auf das Plus, um ihn zu kommentieren.|Aucun commentaire ni modification suivie. Sélectionnez du texte et cliquez sur le plus pour le commenter.|No hay comentarios ni cambios registrados. Selecciona texto y haz clic en el signo más para comentarlo.|Žádné komentáře ani sledované změny. Vyberte text a klikněte na plus, chcete-li ho okomentovat.|Brak komentarzy i śledzonych zmian. Zaznacz tekst i kliknij plus, aby go skomentować.
Unknown|Unbekannt|Inconnu|Desconocido|Neznámý|Nieznany
Reply|Antworten|Répondre|Responder|Odpovědět|Odpowiedz
Resolve comment|Kommentar erledigen|Marquer comme résolu|Resolver comentario|Vyřešit komentář|Oznacz komentarz jako rozwiązany
Reopen|Wieder öffnen|Rouvrir|Reabrir|Znovu otevřít|Otwórz ponownie
Resolve|Erledigt|Résoudre|Resolver|Vyřešit|Rozwiąż
Deleted|Gelöscht|Supprimé|Eliminado|Smazáno|Usunięto
Accept|Annehmen|Accepter|Aceptar|Přijmout|Akceptuj
Reject|Ablehnen|Refuser|Rechazar|Odmítnout|Odrzuć
Added by {name}|Hinzugefügt von {name}|Ajouté par {name}|Añadido por {name}|Přidal(a) {name}|Dodane przez {name}
Deleted by {name}|Gelöscht von {name}|Supprimé par {name}|Eliminado por {name}|Smazal(a) {name}|Usunięte przez {name}
Comments can only be added to the main text.|Kommentare gehen nur im Haupttext.|Les commentaires ne sont possibles que dans le texte principal.|Solo se pueden añadir comentarios en el texto principal.|Komentáře lze přidávat jen do hlavního textu.|Komentarze można dodawać tylko do tekstu głównego.
Name shown on comments and changes|Name, der bei Kommentaren und Änderungen steht|Nom affiché sur les commentaires et modifications|Nombre que aparece en comentarios y cambios|Jméno u komentářů a změn|Imię widoczne przy komentarzach i zmianach
# Search
Previous hit|Vorheriger Treffer|Résultat précédent|Resultado anterior|Předchozí výskyt|Poprzednie trafienie
Next hit|Nächster Treffer|Résultat suivant|Resultado siguiente|Další výskyt|Następne trafienie
{n} hits|{n} Treffer|{n} résultats|{n} resultados|Výskyty: {n}|Trafienia: {n}
Nothing found|Nichts gefunden|Aucun résultat|No se encontró nada|Nic nenalezeno|Nic nie znaleziono
{n} replaced|{n} ersetzt|{n} remplacements|{n} reemplazos|Nahrazeno: {n}|Zamieniono: {n}
Headings show up here. Give a line the style "Heading 1" to start a chapter.|Hier erscheinen die Überschriften. Gib einer Zeile das Format „Überschrift 1“, um ein Kapitel zu beginnen.|Les titres apparaissent ici. Donnez à une ligne le style « Titre 1 » pour commencer un chapitre.|Aquí aparecen los encabezados. Da a una línea el estilo «Encabezado 1» para empezar un capítulo.|Tady se zobrazují nadpisy. Kapitolu začnete tak, že řádku dáte styl „Nadpis 1“.|Tutaj pojawiają się nagłówki. Nadaj wierszowi styl „Nagłówek 1”, aby rozpocząć rozdział.
# Pictures
Resize picture|Bildgröße ändern|Redimensionner l’image|Cambiar tamaño de la imagen|Změnit velikost obrázku|Zmień rozmiar obrazu
Picture description|Bildbeschreibung|Description de l’image|Descripción de la imagen|Popis obrázku|Opis obrazu
In the line of text|In der Textzeile|Dans la ligne de texte|En la línea de texto|V řádku textu|W wierszu tekstu
Left, text flows around|Links, Text fließt herum|À gauche, texte autour|Izquierda, con texto alrededor|Vlevo, text obtéká|Po lewej, tekst wokół
Right, text flows around|Rechts, Text fließt herum|À droite, texte autour|Derecha, con texto alrededor|Vpravo, text obtéká|Po prawej, tekst wokół
On its own line|In einer eigenen Zeile|Sur sa propre ligne|En su propia línea|Na vlastním řádku|W osobnym wierszu
In front of the text|Vor dem Text|Devant le texte|Delante del texto|Před textem|Przed tekstem
Behind the text|Hinter dem Text|Derrière le texte|Detrás del texto|Za textem|Za tekstem
Text flow|Textfluss|Habillage du texte|Ajuste del texto|Obtékání textu|Zawijanie tekstu
From the left|Von links|Depuis la gauche|Desde la izquierda|Zleva|Od lewej
From the top|Von oben|Depuis le haut|Desde arriba|Shora|Od góry
Move picture|Bild verschieben|Déplacer l’image|Mover imagen|Přesunout obrázek|Przenieś obraz
Rotate picture|Bild drehen|Faire pivoter l’image|Girar imagen|Otočit obrázek|Obróć obraz
Screen readers read this text aloud.|Screenreader lesen diesen Text vor.|Les lecteurs d’écran lisent ce texte à voix haute.|Los lectores de pantalla leen este texto en voz alta.|Čtečky obrazovky tento text předčítají.|Czytniki ekranu odczytują ten tekst na głos.
Crop picture|Bild zuschneiden|Rogner l’image|Recortar imagen|Oříznout obrázek|Przytnij obraz
Whole picture|Ganzes Bild|Image entière|Imagen completa|Celý obrázek|Cały obraz
# Pages
Page numbers at the bottom|Seitenzahlen unten|Numéros de page en bas|Números de página abajo|Čísla stránek dole|Numery stron na dole
Page numbers at the top|Seitenzahlen oben|Numéros de page en haut|Números de página arriba|Čísla stránek nahoře|Numery stron u góry
Page 1 of 9|Seite 1 von 9|Page 1 sur 9|Página 1 de 9|Stránka 1 z 9|Strona 1 z 9
Remove page numbers|Seitenzahlen entfernen|Supprimer les numéros de page|Quitar los números de página|Odstranit čísla stránek|Usuń numery stron
Section break|Abschnittswechsel|Saut de section|Salto de sección|Konec oddílu|Podział sekcji
On a new page|Auf einer neuen Seite|Sur une nouvelle page|En una página nueva|Na nové stránce|Na nowej stronie
On the same page|Auf derselben Seite|Sur la même page|En la misma página|Na stejné stránce|Na tej samej stronie
Whole page|Ganze Seite|Page entière|Página completa|Celá stránka|Cała strona
Page size and margins|Seitengröße und Ränder|Taille de page et marges|Tamaño de página y márgenes|Velikost stránky a okraje|Rozmiar strony i marginesy
Narrow|Schmal|Étroites|Estrechos|Úzké|Wąskie
Wide|Breit|Larges|Anchos|Široké|Szerokie
DIN letter|DIN-Brief|Lettre DIN|Carta DIN|Dopis DIN|List DIN
Change all sections|Alle Abschnitte ändern|Modifier toutes les sections|Cambiar todas las secciones|Změnit všechny oddíly|Zmień wszystkie sekcje
This document has {n} sections with their own page settings.|Dieses Dokument hat {n} Abschnitte mit eigenen Seiteneinstellungen.|Ce document a {n} sections avec leurs propres réglages de page.|Este documento tiene {n} secciones con su propia configuración de página.|Počet oddílů s vlastním nastavením stránky: {n}.|Liczba sekcji z własnymi ustawieniami strony: {n}.
Own size|Eigene Größe|Taille personnalisée|Tamaño propio|Vlastní velikost|Własny rozmiar
Own margins|Eigene Ränder|Marges personnalisées|Márgenes propios|Vlastní okraje|Własne marginesy
Line between the columns|Linie zwischen den Spalten|Ligne entre les colonnes|Línea entre las columnas|Čára mezi sloupci|Linia między kolumnami
Header and footer|Kopf- und Fußzeile|En-tête et pied de page|Encabezado y pie de página|Záhlaví a zápatí|Nagłówek i stopka
Edit header|Kopfzeile bearbeiten|Modifier l’en-tête|Editar encabezado|Upravit záhlaví|Edytuj nagłówek
Edit footer|Fußzeile bearbeiten|Modifier le pied de page|Editar pie de página|Upravit zápatí|Edytuj stopkę
Double-click to add a header|Doppelklicken, um eine Kopfzeile hinzuzufügen|Double-cliquez pour ajouter un en-tête|Haz doble clic para añadir un encabezado|Dvojklikem přidáte záhlaví|Kliknij dwukrotnie, aby dodać nagłówek
Double-click to add a footer|Doppelklicken, um eine Fußzeile hinzuzufügen|Double-cliquez pour ajouter un pied de page|Haz doble clic para añadir un pie de página|Dvojklikem přidáte zápatí|Kliknij dwukrotnie, aby dodać stopkę
Press Esc or double-click the page to go back to the text|Mit Esc oder einem Klick auf die Seite geht es zurück zum Text|Appuyez sur Échap ou cliquez sur la page pour revenir au texte|Pulsa Esc o haz clic en la página para volver al texto|Klávesou Esc nebo kliknutím na stránku se vrátíte k textu|Naciśnij Esc lub kliknij stronę, aby wrócić do tekstu
Different on the first page|Erste Seite anders|Première page différente|Diferente en la primera página|Jiné na první stránce|Inne na pierwszej stronie
First page|Erste Seite|Première page|Primera página|První stránka|Pierwsza strona
Different on odd and even pages|Gerade und ungerade Seiten anders|Pages paires et impaires différentes|Diferente en páginas pares e impares|Jiné na sudých a lichých stránkách|Inne na stronach parzystych i nieparzystych
Odd and even pages|Gerade und ungerade Seiten|Pages paires et impaires|Páginas pares e impares|Sudé a liché stránky|Strony parzyste i nieparzyste
First page number|Erste Seitenzahl|Premier numéro de page|Primer número de página|První číslo stránky|Numer pierwszej strony
Distance from the edge|Abstand vom Rand|Distance du bord|Distancia del borde|Vzdálenost od okraje|Odległość od krawędzi
Remove page break|Seitenumbruch entfernen|Supprimer le saut de page|Quitar salto de página|Odstranit konec stránky|Usuń podział strony
Remove section break|Abschnittswechsel entfernen|Supprimer le saut de section|Quitar salto de sección|Odstranit konec oddílu|Usuń podział sekcji
# Text and paragraphs
Centred|Zentriert|Centré|Centrado|Na střed|Do środka
Justified|Blocksatz|Justifié|Justificado|Do bloku|Wyjustowany
Start again at 1|Neu bei 1 beginnen|Recommencer à 1|Empezar de nuevo en 1|Začít znovu od 1|Zacznij od nowa od 1
Continue the list above|Liste darüber fortsetzen|Continuer la liste précédente|Continuar la lista anterior|Pokračovat v seznamu výše|Kontynuuj listę powyżej
Endnote|Endnote|Note de fin|Nota final|Vysvětlivka|Przypis końcowy
Formatting marks|Formatierungszeichen|Marques de mise en forme|Marcas de formato|Formátovací značky|Znaki formatowania
All caps|Großbuchstaben|Tout en majuscules|Todo en mayúsculas|Všechna velká|Wersaliki
Paste without formatting|Ohne Formatierung einfügen|Coller sans mise en forme|Pegar sin formato|Vložit bez formátování|Wklej bez formatowania
Own colour|Eigene Farbe|Couleur personnalisée|Color propio|Vlastní barva|Własny kolor
No highlight|Keine Hervorhebung|Pas de surlignage|Sin resaltado|Bez zvýraznění|Bez wyróżnienia
Several styles|Mehrere Formate|Plusieurs styles|Varios estilos|Více stylů|Kilka stylów
Update contents|Verzeichnis aktualisieren|Mettre à jour le sommaire|Actualizar índice|Aktualizovat obsah|Aktualizuj spis treści
Correct spelling|Rechtschreibung korrigieren|Corriger l’orthographe|Corregir ortografía|Opravit pravopis|Popraw pisownię
Automatic list|Automatische Liste|Liste automatique|Lista automática|Automatický seznam|Lista automatyczna
Automatic link|Automatischer Link|Lien automatique|Enlace automático|Automatický odkaz|Link automatyczny
End list|Liste beenden|Terminer la liste|Terminar lista|Ukončit seznam|Zakończ listę
New paragraph|Neuer Absatz|Nouveau paragraphe|Párrafo nuevo|Nový odstavec|Nowy akapit
Insert field|Feld einfügen|Insérer un champ|Insertar campo|Vložit pole|Wstaw pole
Formatting|Formatierung|Mise en forme|Formato|Formátování|Formatowanie
Restart numbering|Nummerierung neu beginnen|Recommencer la numérotation|Reiniciar numeración|Číslovat znovu|Numeruj od nowa
Continue numbering|Nummerierung fortsetzen|Continuer la numérotation|Continuar numeración|Pokračovat v číslování|Kontynuuj numerację
Single|Einfach|Simple|Sencillo|Jednoduché|Pojedyncze
Double|Doppelt|Double|Doble|Dvojité|Podwójne
Other…|Andere…|Autre…|Otro…|Jiné…|Inne…
First line|Erste Zeile|Première ligne|Primera línea|První řádek|Pierwszy wiersz
Left indent|Einzug links|Retrait à gauche|Sangría izquierda|Odsazení zleva|Wcięcie z lewej
Right indent|Einzug rechts|Retrait à droite|Sangría derecha|Odsazení zprava|Wcięcie z prawej
Space before|Abstand davor|Espace avant|Espacio antes|Mezera před|Odstęp przed
Space after|Abstand danach|Espace après|Espacio después|Mezera za|Odstęp po
Keep with next paragraph|Beim nächsten Absatz halten|Garder avec le paragraphe suivant|Mantener con el párrafo siguiente|Svázat s následujícím odstavcem|Trzymaj z następnym akapitem
Keep lines together|Zeilen zusammenhalten|Garder les lignes ensemble|Mantener las líneas juntas|Svázat řádky|Trzymaj wiersze razem
Start on a new page|Auf neuer Seite beginnen|Commencer sur une nouvelle page|Empezar en una página nueva|Začít na nové stránce|Zacznij na nowej stronie
Borders…|Rahmen…|Bordures…|Bordes…|Ohraničení…|Krawędzie…
Line below|Linie unten|Ligne en dessous|Línea debajo|Čára pod|Linia poniżej
Line above|Linie oben|Ligne au-dessus|Línea encima|Čára nad|Linia powyżej
Lines above and below|Linien oben und unten|Lignes au-dessus et en dessous|Líneas encima y debajo|Čáry nad a pod|Linie powyżej i poniżej
Bar on the left|Balken links|Barre à gauche|Barra a la izquierda|Pruh vlevo|Pasek po lewej
Round bullets|Runde Punkte|Puces rondes|Viñetas redondas|Kulaté odrážky|Okrągłe punktory
Check marks|Häkchen|Coches|Marcas de verificación|Zaškrtnutí|Znaczniki
Check boxes|Kästchen|Cases à cocher|Casillas|Políčka|Pola wyboru
1. a. i.|1. a. i.|1. a. i.|1. a. i.|1. a. i.|1. a. i.
1) a) i)|1) a) i)|1) a) i)|1) a) i)|1) a) i)|1) a) i)
A. 1. a.|A. 1. a.|A. 1. a.|A. 1. a.|A. 1. a.|A. 1. a.
I. A. 1.|I. A. 1.|I. A. 1.|I. A. 1.|I. A. 1.|I. A. 1.
# Styles
New style…|Neues Format…|Nouveau style…|Nuevo estilo…|Nový styl…|Nowy styl…
Edit style…|Format bearbeiten…|Modifier le style…|Editar estilo…|Upravit styl…|Edytuj styl…
Match to selection|An Auswahl anpassen|Adapter à la sélection|Ajustar a la selección|Přizpůsobit výběru|Dopasuj do zaznaczenia
New style|Neues Format|Nouveau style|Nuevo estilo|Nový styl|Nowy styl
Name of the style|Name des Formats|Nom du style|Nombre del estilo|Název stylu|Nazwa stylu
There is already a style with this name.|Es gibt schon ein Format mit diesem Namen.|Un style porte déjà ce nom.|Ya existe un estilo con este nombre.|Styl s tímto názvem už existuje.|Styl o tej nazwie już istnieje.
Change style|Format ändern|Modifier le style|Cambiar estilo|Změnit styl|Zmień styl
Delete style|Format löschen|Supprimer le style|Eliminar estilo|Smazat styl|Usuń styl
Edit style "{name}"|Format „{name}“ bearbeiten|Modifier le style « {name} »|Editar estilo «{name}»|Upravit styl „{name}“|Edytuj styl „{name}”
This is how the text looks with this style.|So sieht der Text mit diesem Format aus.|Voici le texte avec ce style.|Así se ve el texto con este estilo.|Takto vypadá text s tímto stylem.|Tak wygląda tekst w tym stylu.
As before|Wie bisher|Comme avant|Como antes|Jako dosud|Jak dotąd
Heading {n}|Überschrift {n}|Titre {n}|Encabezado {n}|Nadpis {n}|Nagłówek {n}
Normal text|Standardtext|Texte normal|Texto normal|Běžný text|Zwykły tekst
No spacing|Ohne Abstand|Sans espacement|Sin espaciado|Bez mezer|Bez odstępów
Intense quote|Intensives Zitat|Citation intense|Cita destacada|Výrazný citát|Cytat wyróżniony
List paragraph|Listenabsatz|Paragraphe de liste|Párrafo de lista|Odstavec seznamu|Akapit listy
Footnote text|Fußnotentext|Texte de note|Texto de nota al pie|Text poznámky pod čarou|Tekst przypisu
Contents heading|Verzeichnisüberschrift|Titre du sommaire|Título del índice|Nadpis obsahu|Nagłówek spisu treści
Emphasis|Betont|Accentuation|Énfasis|Zdůraznění|Wyróżnienie
Changes fonts and colours of all styles at once.|Ändert Schriften und Farben aller Formate auf einmal.|Change d’un coup les polices et couleurs de tous les styles.|Cambia de una vez las fuentes y los colores de todos los estilos.|Změní najednou písma a barvy všech stylů.|Zmienia naraz czcionki i kolory wszystkich stylów.
Classic blue|Klassisch blau|Bleu classique|Azul clásico|Klasická modrá|Klasyczny niebieski
Academic|Akademisch|Universitaire|Académico|Akademický|Akademicki
Modern teal|Modern petrol|Sarcelle moderne|Turquesa moderno|Moderní petrolejová|Nowoczesny morski
Berry|Beere|Baies|Frutos rojos|Bobulová|Jagodowy
As in the template|Wie in der Vorlage|Comme dans le modèle|Como en la plantilla|Podle šablony|Jak w szablonie
# Tables
All lines|Alle Linien|Toutes les lignes|Todas las líneas|Všechny čáry|Wszystkie linie
Outer border|Außenrahmen|Bordure extérieure|Borde exterior|Vnější ohraničení|Obramowanie zewnętrzne
Inner lines|Innere Linien|Lignes intérieures|Líneas interiores|Vnitřní čáry|Linie wewnętrzne
Row above|Zeile darüber|Ligne au-dessus|Fila encima|Řádek nad|Wiersz powyżej
Row below|Zeile darunter|Ligne en dessous|Fila debajo|Řádek pod|Wiersz poniżej
Column left|Spalte links|Colonne à gauche|Columna a la izquierda|Sloupec vlevo|Kolumna z lewej
Column right|Spalte rechts|Colonne à droite|Columna a la derecha|Sloupec vpravo|Kolumna z prawej
Split cell|Zelle teilen|Fractionner la cellule|Dividir celda|Rozdělit buňku|Podziel komórkę
Even columns|Spalten gleich breit|Colonnes égales|Igualar columnas|Stejně široké sloupce|Równe kolumny
Select table|Tabelle auswählen|Sélectionner le tableau|Seleccionar tabla|Vybrat tabulku|Zaznacz tabelę
Cell colour|Zellfarbe|Couleur de cellule|Color de celda|Barva buňky|Kolor komórki
Repeat the first row on every page|Erste Zeile auf jeder Seite wiederholen|Répéter la première ligne sur chaque page|Repetir la primera fila en cada página|Opakovat první řádek na každé stránce|Powtarzaj pierwszy wiersz na każdej stronie
Add row|Zeile hinzufügen|Ajouter une ligne|Añadir fila|Přidat řádek|Dodaj wiersz
Add column|Spalte hinzufügen|Ajouter une colonne|Añadir columna|Přidat sloupec|Dodaj kolumnę
Cell|Zelle|Cellule|Celda|Buňka|Komórka
# Document
Not set|Nicht festgelegt|Non défini|Sin definir|Nenastaveno|Nie ustawiono
Characters without spaces|Zeichen ohne Leerzeichen|Caractères sans espaces|Caracteres sin espacios|Znaky bez mezer|Znaki bez spacji
Language of the text|Sprache des Textes|Langue du texte|Idioma del texto|Jazyk textu|Język tekstu
Content kept from Word|Aus Word übernommener Inhalt|Contenu conservé de Word|Contenido conservado de Word|Obsah zachovaný z Wordu|Zawartość zachowana z Worda
Embedded object|Eingebettetes Objekt|Objet incorporé|Objeto incrustado|Vložený objekt|Osadzony obiekt
Kept from the original file. It is saved unchanged.|Aus der Originaldatei übernommen. Wird unverändert gespeichert.|Conservé du fichier d’origine. Enregistré sans changement.|Conservado del archivo original. Se guarda sin cambios.|Zachováno z původního souboru. Uloží se beze změny.|Zachowane z oryginalnego pliku. Zostanie zapisane bez zmian.
About Document Studio|Über Document Studio|À propos de Document Studio|Acerca de Document Studio|O aplikaci Document Studio|O programie Document Studio
Paragraph and page|Absatz und Seite|Paragraphe et page|Párrafo y página|Odstavec a stránka|Akapit i strona
A word processor that runs entirely in your browser. Your documents are opened, edited and saved on this computer and are never uploaded anywhere.|Eine Textverarbeitung, die ganz in deinem Browser läuft. Deine Dokumente werden auf diesem Computer geöffnet, bearbeitet und gespeichert und nie hochgeladen.|Un traitement de texte qui fonctionne entièrement dans votre navigateur. Vos documents sont ouverts, modifiés et enregistrés sur cet ordinateur et ne sont jamais envoyés.|Un procesador de textos que funciona por completo en tu navegador. Tus documentos se abren, editan y guardan en este equipo y nunca se suben a ningún sitio.|Textový editor, který běží celý ve vašem prohlížeči. Dokumenty se otevírají, upravují a ukládají v tomto počítači a nikdy se nikam nenahrávají.|Edytor tekstu działający w całości w przeglądarce. Dokumenty są otwierane, edytowane i zapisywane na tym komputerze i nigdy nie są nigdzie wysyłane.
Parts of a Word file that cannot be edited here, such as charts and formulas, are kept and saved unchanged.|Teile einer Word-Datei, die hier nicht bearbeitet werden können, etwa Diagramme und Formeln, bleiben erhalten und werden unverändert gespeichert.|Les parties d’un fichier Word qui ne peuvent pas être modifiées ici, comme les graphiques et les formules, sont conservées et enregistrées sans changement.|Las partes de un archivo de Word que no se pueden editar aquí, como gráficos y fórmulas, se conservan y se guardan sin cambios.|Části souboru Word, které zde nelze upravit, například grafy a vzorce, zůstanou zachovány a uloží se beze změny.|Części pliku Word, których nie można tu edytować, np. wykresy i wzory, są zachowywane i zapisywane bez zmian.
Built with pdf-lib, fontkit, fflate, marked and the fonts Carlito, Caladea, Liberation, Gelasio, Inter and DejaVu, which stand in for the usual Office fonts. Works offline once loaded.|Erstellt mit pdf-lib, fontkit, fflate, marked und den Schriften Carlito, Caladea, Liberation, Gelasio, Inter und DejaVu, die für die üblichen Office-Schriften einspringen. Funktioniert nach dem Laden auch offline.|Conçu avec pdf-lib, fontkit, fflate, marked et les polices Carlito, Caladea, Liberation, Gelasio, Inter et DejaVu, qui remplacent les polices Office courantes. Fonctionne hors ligne une fois chargé.|Creado con pdf-lib, fontkit, fflate, marked y las fuentes Carlito, Caladea, Liberation, Gelasio, Inter y DejaVu, que sustituyen a las fuentes habituales de Office. Funciona sin conexión una vez cargado.|Vytvořeno s pdf-lib, fontkit, fflate, marked a písmy Carlito, Caladea, Liberation, Gelasio, Inter a DejaVu, která zastupují běžná písma Office. Po načtení funguje offline.|Zbudowano z użyciem pdf-lib, fontkit, fflate, marked oraz czcionek Carlito, Caladea, Liberation, Gelasio, Inter i DejaVu, które zastępują typowe czcionki Office. Po załadowaniu działa offline.
# Start
Open, edit and write Word documents. Everything happens on your computer; nothing is uploaded.|Word-Dokumente öffnen, bearbeiten und schreiben. Alles passiert auf deinem Computer, nichts wird hochgeladen.|Ouvrez, modifiez et rédigez des documents Word. Tout se passe sur votre ordinateur, rien n’est envoyé.|Abre, edita y escribe documentos de Word. Todo ocurre en tu equipo; no se sube nada.|Otevírejte, upravujte a pište dokumenty Word. Vše se děje ve vašem počítači, nic se nenahrává.|Otwieraj, edytuj i pisz dokumenty Word. Wszystko dzieje się na Twoim komputerze, nic nie jest wysyłane.
Drop a Word, Markdown, web page or text file here|Word-, Markdown-, Web- oder Textdatei hier ablegen|Déposez ici un fichier Word, Markdown, web ou texte|Suelta aquí un archivo de Word, Markdown, web o texto|Přetáhněte sem soubor Word, Markdown, webovou stránku nebo text|Upuść tutaj plik Word, Markdown, stronę WWW lub tekst
These documents were open when the window closed. Nothing is lost.|Diese Dokumente waren offen, als das Fenster geschlossen wurde. Nichts ist verloren.|Ces documents étaient ouverts à la fermeture de la fenêtre. Rien n’est perdu.|Estos documentos estaban abiertos al cerrarse la ventana. No se ha perdido nada.|Tyto dokumenty byly otevřené, když se okno zavřelo. Nic se neztratilo.|Te dokumenty były otwarte, gdy zamknięto okno. Nic nie przepadło.
Edit a Word file|Word-Datei bearbeiten|Modifier un fichier Word|Editar un archivo de Word|Upravit soubor Word|Edytuj plik Word
Text, tables, pictures, comments and tracked changes|Text, Tabellen, Bilder, Kommentare und Änderungen|Texte, tableaux, images, commentaires et modifications|Texto, tablas, imágenes, comentarios y cambios|Text, tabulky, obrázky, komentáře a změny|Tekst, tabele, obrazy, komentarze i zmiany
Word to PDF|Word in PDF|Word en PDF|Word a PDF|Word do PDF|Word na PDF
Real text, links and bookmarks|Echter Text, Links und Lesezeichen|Vrai texte, liens et signets|Texto real, enlaces y marcadores|Skutečný text, odkazy a záložky|Prawdziwy tekst, linki i zakładki
Write a letter|Brief schreiben|Écrire une lettre|Escribir una carta|Napsat dopis|Napisz list
Business letter with address and reference line|Geschäftsbrief mit Anschrift und Betreff|Lettre commerciale avec adresse et objet|Carta comercial con dirección y asunto|Obchodní dopis s adresou a předmětem|List biznesowy z adresem i tematem
Write a report|Bericht schreiben|Rédiger un rapport|Escribir un informe|Napsat zprávu|Napisz raport
With title page, contents and page numbers|Mit Titelseite, Inhalt und Seitenzahlen|Avec page de titre, sommaire et numéros|Con portada, índice y números de página|S titulní stranou, obsahem a čísly stránek|Ze stroną tytułową, spisem treści i numerami
Write an invoice|Rechnung schreiben|Rédiger une facture|Escribir una factura|Napsat fakturu|Napisz fakturę
Table of items, total and bank details|Positionen, Summe und Bankverbindung|Postes, total et coordonnées bancaires|Conceptos, total y datos bancarios|Položky, součet a bankovní spojení|Pozycje, suma i dane bankowe
Write an essay|Hausarbeit schreiben|Rédiger une dissertation|Escribir un ensayo|Napsat esej|Napisz esej
With footnotes, quotations and references|Mit Fußnoten, Zitaten und Quellen|Avec notes, citations et sources|Con notas, citas y referencias|S poznámkami, citacemi a zdroji|Z przypisami, cytatami i źródłami
Markdown to Word|Markdown in Word|Markdown en Word|Markdown a Word|Markdown do Wordu|Markdown na Word
Also web pages and plain text|Auch Webseiten und reiner Text|Aussi pages web et texte brut|También páginas web y texto sin formato|Také webové stránky a prostý text|Także strony WWW i zwykły tekst
All templates|Alle Vorlagen|Tous les modèles|Todas las plantillas|Všechny šablony|Wszystkie szablony
Minutes, notice, cancellation and more|Protokoll, Aushang, Kündigung und mehr|Compte rendu, affiche, résiliation, etc.|Acta, aviso, cancelación y más|Zápis, oznámení, výpověď a další|Protokół, ogłoszenie, wypowiedzenie i inne
Your documents never leave this device: no upload, no account, works offline.|Deine Dokumente verlassen dieses Gerät nie: kein Upload, kein Konto, funktioniert offline.|Vos documents ne quittent jamais cet appareil : pas d’envoi, pas de compte, fonctionne hors ligne.|Tus documentos nunca salen de este dispositivo: sin subidas, sin cuenta, funciona sin conexión.|Vaše dokumenty nikdy neopustí toto zařízení: žádné nahrávání, žádný účet, funguje offline.|Twoje dokumenty nigdy nie opuszczają tego urządzenia: bez wysyłania, bez konta, działa offline.
Drop a document to open it, or a picture to insert it|Dokument zum Öffnen oder Bild zum Einfügen ablegen|Déposez un document pour l’ouvrir ou une image pour l’insérer|Suelta un documento para abrirlo o una imagen para insertarla|Přetáhněte dokument k otevření nebo obrázek k vložení|Upuść dokument, aby go otworzyć, lub obraz, aby go wstawić
Drop a document to open it|Dokument zum Öffnen ablegen|Déposez un document pour l’ouvrir|Suelta un documento para abrirlo|Přetáhněte dokument k otevření|Upuść dokument, aby go otworzyć
# Dialogs
Edit link|Link bearbeiten|Modifier le lien|Editar enlace|Upravit odkaz|Edytuj link
Insert link|Link einfügen|Insérer un lien|Insertar enlace|Vložit odkaz|Wstaw link
Web address or e-mail|Webadresse oder E-Mail|Adresse web ou e-mail|Dirección web o correo|Webová adresa nebo e-mail|Adres WWW lub e-mail
Enter a web address.|Gib eine Webadresse ein.|Saisissez une adresse web.|Escribe una dirección web.|Zadejte webovou adresu.|Wpisz adres WWW.
Punctuation|Satzzeichen|Ponctuation|Puntuación|Interpunkce|Interpunkcja
Currency and numbers|Währung und Zahlen|Monnaies et nombres|Moneda y números|Měny a čísla|Waluty i liczby
Mathematics|Mathematik|Mathématiques|Matemáticas|Matematika|Matematyka
Arrows and shapes|Pfeile und Formen|Flèches et formes|Flechas y formas|Šipky a tvary|Strzałki i kształty
Letters|Buchstaben|Lettres|Letras|Písmena|Litery
Greek|Griechisch|Grec|Griego|Řecká písmena|Greckie
Non-breaking hyphen|Geschützter Bindestrich|Trait d’union insécable|Guion de no separación|Nezlomitelný spojovník|Twardy łącznik
Text of the note|Text der Anmerkung|Texte de la note|Texto de la nota|Text poznámky|Tekst przypisu
The document has pictures, so it was saved as a ZIP with the text and the pictures.|Das Dokument enthält Bilder und wurde deshalb als ZIP mit Text und Bildern gespeichert.|Le document contient des images ; il a donc été enregistré en ZIP avec le texte et les images.|El documento tiene imágenes, así que se guardó como ZIP con el texto y las imágenes.|Dokument obsahuje obrázky, proto byl uložen jako ZIP s textem a obrázky.|Dokument zawiera obrazy, więc zapisano go jako ZIP z tekstem i obrazami.
Looks the same everywhere; for sending and printing|Sieht überall gleich aus, zum Verschicken und Drucken|Identique partout, pour envoyer et imprimer|Se ve igual en todas partes; para enviar e imprimir|Všude vypadá stejně, k odeslání a tisku|Wszędzie wygląda tak samo, do wysłania i druku
One file with all pictures for the web|Eine Datei mit allen Bildern fürs Web|Un fichier avec toutes les images pour le web|Un archivo con todas las imágenes para la web|Jeden soubor se všemi obrázky pro web|Jeden plik ze wszystkimi obrazami do internetu
For notes, wikis and GitHub|Für Notizen, Wikis und GitHub|Pour notes, wikis et GitHub|Para notas, wikis y GitHub|Pro poznámky, wiki a GitHub|Do notatek, wiki i GitHuba
Only the text|Nur der Text|Seulement le texte|Solo el texto|Jen text|Tylko tekst
# Templates
Business letter|Geschäftsbrief|Lettre commerciale|Carta comercial|Obchodní dopis|List biznesowy
Report|Bericht|Rapport|Informe|Zpráva|Raport
Meeting minutes|Besprechungsprotokoll|Compte rendu de réunion|Acta de reunión|Zápis z porady|Protokół ze spotkania
Essay|Hausarbeit|Dissertation|Ensayo|Esej|Esej
Cancellation letter|Kündigung|Lettre de résiliation|Carta de cancelación|Výpověď smlouvy|Wypowiedzenie umowy
Notice|Aushang|Affiche|Aviso|Oznámení|Ogłoszenie
Street 1|Straße 1|1 rue Exemple|Calle 1|Ulice 1|Ulica 1
12345 City|12345 Ort|75000 Ville|28000 Ciudad|123 45 Město|00-000 Miasto
Contact person|Ansprechperson|Interlocuteur|Persona de contacto|Kontaktní osoba|Osoba kontaktowa
Subject of the letter|Betreff des Briefes|Objet de la lettre|Asunto de la carta|Předmět dopisu|Temat listu
Dear Sir or Madam,|Sehr geehrte Damen und Herren,|Madame, Monsieur,|Estimados señores:|Vážení,|Szanowni Państwo,
In the first paragraph, say briefly why you are writing. Refer to an earlier conversation, an advert or an order number if there is one.|Sag im ersten Absatz kurz, warum du schreibst. Beziehe dich auf ein Gespräch, eine Anzeige oder eine Bestellnummer, falls es sie gibt.|Dans le premier paragraphe, dites brièvement pourquoi vous écrivez. Mentionnez un échange, une annonce ou un numéro de commande s’il y en a un.|En el primer párrafo, explica brevemente por qué escribes. Menciona una conversación, un anuncio o un número de pedido si lo hay.|V prvním odstavci krátce uveďte, proč píšete. Odkažte na předchozí rozhovor, inzerát nebo číslo objednávky, pokud existuje.|W pierwszym akapicie napisz krótko, dlaczego piszesz. Odwołaj się do rozmowy, ogłoszenia lub numeru zamówienia, jeśli istnieje.
Use the second paragraph for the details. Keep sentences short and put the most important point first.|Im zweiten Absatz stehen die Einzelheiten. Schreib kurze Sätze und stell das Wichtigste an den Anfang.|Le deuxième paragraphe donne les détails. Faites des phrases courtes et commencez par l’essentiel.|Usa el segundo párrafo para los detalles. Escribe frases cortas y pon primero lo más importante.|Druhý odstavec patří podrobnostem. Pište krátké věty a začněte tím nejdůležitějším.|Drugi akapit przeznacz na szczegóły. Pisz krótkimi zdaniami i zacznij od najważniejszego.
Close with what should happen next and by when.|Schreib zum Schluss, was als Nächstes bis wann passieren soll.|Terminez par la suite attendue et l’échéance.|Termina con lo que debe ocurrir después y para cuándo.|Na závěr napište, co se má stát dál a do kdy.|Na koniec napisz, co ma się wydarzyć i do kiedy.
Kind regards|Mit freundlichen Grüßen|Cordialement|Atentamente|S pozdravem|Z poważaniem
Project report|Projektbericht|Rapport de projet|Informe del proyecto|Zpráva o projektu|Raport z projektu
A subtitle that says what it is about|Ein Untertitel, der sagt, worum es geht|Un sous-titre qui dit de quoi il s’agit|Un subtítulo que dice de qué trata|Podtitul, který říká, o co jde|Podtytuł, który mówi, o co chodzi
Sum up the most important results in a few sentences. Many readers only read this page.|Fasse die wichtigsten Ergebnisse in wenigen Sätzen zusammen. Viele lesen nur diese Seite.|Résumez les principaux résultats en quelques phrases. Beaucoup ne lisent que cette page.|Resume los resultados más importantes en pocas frases. Mucha gente solo lee esta página.|Shrňte nejdůležitější výsledky v několika větách. Mnozí čtou jen tuto stránku.|Podsumuj najważniejsze wyniki w kilku zdaniach. Wiele osób czyta tylko tę stronę.
Starting point|Ausgangslage|Point de départ|Punto de partida|Výchozí stav|Punkt wyjścia
Describe why the project was started and what it was meant to achieve.|Beschreibe, warum das Projekt gestartet wurde und was es erreichen sollte.|Décrivez pourquoi le projet a été lancé et ce qu’il devait apporter.|Describe por qué se inició el proyecto y qué debía lograr.|Popište, proč projekt začal a čeho měl dosáhnout.|Opisz, dlaczego rozpoczęto projekt i co miał osiągnąć.
Goals|Ziele|Objectifs|Objetivos|Cíle|Cele
First goal|Erstes Ziel|Premier objectif|Primer objetivo|První cíl|Pierwszy cel
Second goal|Zweites Ziel|Deuxième objectif|Segundo objetivo|Druhý cíl|Drugi cel
Third goal|Drittes Ziel|Troisième objectif|Tercer objetivo|Třetí cíl|Trzeci cel
Results|Ergebnisse|Résultats|Resultados|Výsledky|Wyniki
Present the results and support them with numbers.|Stelle die Ergebnisse vor und belege sie mit Zahlen.|Présentez les résultats et appuyez-les par des chiffres.|Presenta los resultados y apóyalos con cifras.|Představte výsledky a doložte je čísly.|Przedstaw wyniki i poprzyj je liczbami.
Item|Posten|Poste|Concepto|Položka|Pozycja
Planned|Geplant|Prévu|Previsto|Plán|Plan
Actual|Tatsächlich|Réel|Real|Skutečnost|Faktycznie
Costs|Kosten|Coûts|Costes|Náklady|Koszty
{n} weeks|{n} Wochen|{n} semaines|{n} semanas|{n} týdnů|{n} tygodni
Outlook|Ausblick|Perspectives|Perspectivas|Výhled|Perspektywy
What are the next steps, and who takes care of them?|Was sind die nächsten Schritte, und wer kümmert sich darum?|Quelles sont les prochaines étapes, et qui s’en charge ?|¿Cuáles son los próximos pasos y quién se encarga?|Jaké jsou další kroky a kdo je zajistí?|Jakie są kolejne kroki i kto się nimi zajmie?
Tax number|Steuernummer|Numéro fiscal|NIF|DIČ|NIP
Invoice number|Rechnungsnummer|Numéro de facture|Número de factura|Číslo faktury|Numer faktury
Service period|Leistungszeitraum|Période de prestation|Periodo del servicio|Období plnění|Okres usługi
Quantity|Menge|Quantité|Cantidad|Množství|Ilość
Price|Preis|Prix|Precio|Cena|Cena
Amount|Betrag|Montant|Importe|Částka|Kwota
Consulting|Beratung|Conseil|Consultoría|Konzultace|Konsultacje
Total|Summe|Total|Total|Celkem|Razem
Please transfer the amount within 14 days to the account below.|Bitte überweisen Sie den Betrag innerhalb von 14 Tagen auf das unten genannte Konto.|Merci de virer le montant sous 14 jours sur le compte indiqué ci-dessous.|Transfiera el importe en un plazo de 14 días a la cuenta indicada abajo.|Částku prosím uhraďte do 14 dnů na níže uvedený účet.|Prosimy o przelew kwoty w ciągu 14 dni na poniższe konto.
Thank you for your order!|Vielen Dank für Ihren Auftrag!|Merci pour votre commande !|¡Gracias por su pedido!|Děkujeme za vaši objednávku!|Dziękujemy za zamówienie!
Place|Ort|Lieu|Lugar|Místo|Miejsce
Meeting room 1|Besprechungsraum 1|Salle de réunion 1|Sala de reuniones 1|Zasedací místnost 1|Sala konferencyjna 1
Names of the participants|Namen der Teilnehmenden|Noms des participants|Nombres de los participantes|Jména účastníků|Nazwiska uczestników
Minutes by|Protokoll|Rédaction|Acta redactada por|Zapsal(a)|Protokół
Agenda|Tagesordnung|Ordre du jour|Orden del día|Program|Porządek obrad
Review of the last meeting|Rückblick auf die letzte Besprechung|Retour sur la dernière réunion|Repaso de la última reunión|Ohlédnutí za minulou poradou|Omówienie ostatniego spotkania
Current status|Aktueller Stand|État actuel|Estado actual|Aktuální stav|Stan obecny
Next steps|Nächste Schritte|Prochaines étapes|Próximos pasos|Další kroky|Kolejne kroki
Decisions|Beschlüsse|Décisions|Decisiones|Rozhodnutí|Decyzje
Write down what was decided, in one sentence per decision.|Halte fest, was beschlossen wurde, mit einem Satz je Beschluss.|Notez ce qui a été décidé, une phrase par décision.|Anota lo que se decidió, una frase por decisión.|Zapište, co bylo rozhodnuto, jednu větu na rozhodnutí.|Zapisz, co postanowiono, po jednym zdaniu na decyzję.
Task|Aufgabe|Tâche|Tarea|Úkol|Zadanie
Who|Wer|Qui|Quién|Kdo|Kto
By when|Bis wann|Pour quand|Para cuándo|Do kdy|Do kiedy
Prepare the offer|Angebot vorbereiten|Préparer l’offre|Preparar la oferta|Připravit nabídku|Przygotować ofertę
Book the room|Raum buchen|Réserver la salle|Reservar la sala|Rezervovat místnost|Zarezerwować salę
Next meeting|Nächste Besprechung|Prochaine réunion|Próxima reunión|Příští porada|Następne spotkanie
Title of the essay|Titel der Hausarbeit|Titre de la dissertation|Título del ensayo|Název eseje|Tytuł eseju
Course, semester|Seminar, Semester|Cours, semestre|Asignatura, semestre|Kurz, semestr|Kurs, semestr
Introduce the topic, ask your question and say how you are going to answer it.|Führe in das Thema ein, stelle deine Frage und sag, wie du sie beantwortest.|Présentez le sujet, posez votre question et dites comment vous allez y répondre.|Presenta el tema, plantea tu pregunta y di cómo vas a responderla.|Uveďte téma, položte otázku a řekněte, jak na ni odpovíte.|Wprowadź temat, postaw pytanie i powiedz, jak na nie odpowiesz.
Main part|Hauptteil|Développement|Desarrollo|Hlavní část|Rozwinięcie
Develop one thought per paragraph. Back up claims with sources; add them as footnotes with Insert > Footnote.|Entwickle einen Gedanken pro Absatz. Belege Aussagen mit Quellen und füge sie über Einfügen > Fußnote hinzu.|Développez une idée par paragraphe. Appuyez vos affirmations par des sources, à ajouter en notes avec Insertion > Note de bas de page.|Desarrolla una idea por párrafo. Respalda lo que afirmas con fuentes; añádelas como notas con Insertar > Nota al pie.|V každém odstavci rozvíjejte jednu myšlenku. Tvrzení doložte zdroji, přidáte je přes Vložit > Poznámka pod čarou.|Rozwijaj jedną myśl w akapicie. Twierdzenia poprzyj źródłami, dodając je przez Wstaw > Przypis.
A longer quotation is set apart like this.|Ein längeres Zitat wird so abgesetzt.|Une citation plus longue est mise à part comme ceci.|Una cita más larga se separa así.|Delší citát se odděluje takto.|Dłuższy cytat wyróżnia się w ten sposób.
Conclusion|Fazit|Conclusion|Conclusión|Závěr|Zakończenie
Answer the question from the introduction and name what remains open.|Beantworte die Frage aus der Einleitung und nenne, was offen bleibt.|Répondez à la question de l’introduction et indiquez ce qui reste ouvert.|Responde a la pregunta de la introducción y señala lo que queda abierto.|Odpovězte na otázku z úvodu a uveďte, co zůstává otevřené.|Odpowiedz na pytanie ze wstępu i wskaż, co pozostaje otwarte.
References|Literatur|Bibliographie|Bibliografía|Literatura|Bibliografia
Last name, first name: Title. Place, year.|Nachname, Vorname: Titel. Ort, Jahr.|Nom, prénom : Titre. Lieu, année.|Apellido, nombre: Título. Lugar, año.|Příjmení, jméno: Název. Místo, rok.|Nazwisko, imię: Tytuł. Miejsce, rok.
Cancellation of my contract, customer number 000000|Kündigung meines Vertrags, Kundennummer 000000|Résiliation de mon contrat, numéro client 000000|Cancelación de mi contrato, número de cliente 000000|Výpověď mé smlouvy, zákaznické číslo 000000|Wypowiedzenie umowy, numer klienta 000000
I hereby cancel the contract named above as of the next possible date.|hiermit kündige ich den oben genannten Vertrag zum nächstmöglichen Zeitpunkt.|Je résilie par la présente le contrat mentionné ci-dessus à la prochaine échéance possible.|Por la presente cancelo el contrato indicado arriba en la próxima fecha posible.|tímto vypovídám výše uvedenou smlouvu k nejbližšímu možnému datu.|niniejszym wypowiadam wskazaną wyżej umowę z najbliższym możliwym terminem.
Please confirm the cancellation and the date on which the contract ends in writing.|Bitte bestätigen Sie mir die Kündigung und das Datum des Vertragsendes schriftlich.|Merci de confirmer par écrit la résiliation et la date de fin du contrat.|Confirmen por escrito la cancelación y la fecha en que termina el contrato.|Potvrďte mi prosím písemně výpověď a datum ukončení smlouvy.|Proszę o pisemne potwierdzenie wypowiedzenia oraz daty zakończenia umowy.
I also withdraw any permission to collect payments from my account as of that date.|Eine erteilte Einzugsermächtigung widerrufe ich zu diesem Zeitpunkt.|Je révoque également à cette date toute autorisation de prélèvement sur mon compte.|También retiro a partir de esa fecha cualquier autorización de cobro en mi cuenta.|K tomuto datu také odvolávám souhlas s inkasem z mého účtu.|Z tym dniem cofam również zgodę na pobieranie opłat z mojego konta.
Summer party|Sommerfest|Fête d’été|Fiesta de verano|Letní slavnost|Letni festyn
Everyone is welcome!|Alle sind herzlich eingeladen!|Tout le monde est bienvenu !|¡Todo el mundo es bienvenido!|Všichni jsou vítáni!|Zapraszamy wszystkich!
Saturday, 3 pm|Samstag, 15 Uhr|Samedi, 15 h|Sábado, 15:00|Sobota, 15:00|Sobota, 15:00
In the courtyard|Im Innenhof|Dans la cour|En el patio|Na dvoře|Na dziedzińcu
There will be barbecue, cake and music. Please bring your own plates and good spirits.|Es gibt Gegrilltes, Kuchen und Musik. Bitte bringt eigenes Geschirr und gute Laune mit.|Au programme : grillades, gâteaux et musique. Apportez vos couverts et votre bonne humeur.|Habrá barbacoa, tarta y música. Trae tus platos y buen humor.|Čeká vás grilování, koláče a hudba. Vezměte si vlastní talíře a dobrou náladu.|Będzie grill, ciasto i muzyka. Zabierzcie własne talerze i dobry humor.
Questions? Call 0123 456789.|Fragen? Ruf an: 0123 456789.|Des questions ? Appelez le 01 23 45 67 89.|¿Preguntas? Llama al 912 345 678.|Dotazy? Volejte 123 456 789.|Pytania? Zadzwoń: 123 456 789.
Headings will appear here.|Hier erscheinen die Überschriften.|Les titres apparaîtront ici.|Aquí aparecerán los encabezados.|Tady se objeví nadpisy.|Tutaj pojawią się nagłówki.
# Shared with the other apps
Header|Kopfzeile|En-tête|Encabezado|Záhlaví|Nagłówek
Open recent|Zuletzt geöffnet|Ouvrir un document récent|Abrir reciente|Otevřít nedávné|Otwórz ostatnie
Your name|Dein Name|Votre nom|Tu nombre|Vaše jméno|Twoje imię
Summary|Zusammenfassung|Résumé|Resumen|Shrnutí|Podsumowanie
Present|Anwesend|Présents|Asistentes|Přítomni|Obecni
Spacing|Abstand|Espacement|Espaciado|Mezery|Odstępy
Indent|Einzug|Retrait|Sangría|Odsazení|Wcięcie
Outline|Gliederung|Plan|Esquema|Osnova|Konspekt
Dashes|Striche|Tirets|Guiones|Pomlčky|Kreski
Subject|Thema|Sujet|Asunto|Předmět|Temat
Name|Name|Nom|Nombre|Jméno|Imię
Caption|Beschriftung|Légende|Pie de imagen|Titulek|Podpis
Highlight|Hervorhebung|Surlignage|Resaltado|Zvýraznění|Wyróżnienie
Vertical position|Senkrechte Ausrichtung|Position verticale|Posición vertical|Svislá poloha|Pozycja pionowa
Normal|Normal|Normal|Normal|Normální|Normalnie
Title|Titel|Titre|Título|Název|Tytuł
Subtitle|Untertitel|Sous-titre|Subtítulo|Podtitul|Podtytuł
Quote|Zitat|Citation|Cita|Citát|Cytat
Code|Code|Code|Código|Kód|Kod
Footer|Fußzeile|Pied de page|Pie de página|Zápatí|Stopka
Strong|Stark|Forte|Fuerte|Silné|Mocne
Black and white|Schwarzweiß|Noir et blanc|Blanco y negro|Černobílé|Czarno-białe
Book|Buch|Livre|Libro|Kniha|Książka
Warm|Warm|Chaud|Cálido|Teplé|Ciepły
Top|Oben|Haut|Arriba|Nahoře|Góra
Bottom|Unten|Bas|Abajo|Dole|Dół
Left|Links|Gauche|Izquierda|Vlevo|Lewo
Right|Rechts|Droite|Derecha|Vpravo|Prawo
Link|Link|Lien|Enlace|Odkaz|Link
Chart|Diagramm|Graphique|Gráfico|Graf|Wykres
Formula|Formel|Formule|Fórmula|Vzorec|Formuła
Shape|Form|Forme|Forma|Tvar|Kształt
Text box|Textfeld|Zone de texte|Cuadro de texto|Textové pole|Pole tekstowe
Picture|Bild|Image|Imagen|Obrázek|Obraz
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
Delete|Löschen|Supprimer|Eliminar|Smazat|Usuń
Author|Autor|Auteur|Autor|Autor|Autor
Design|Design|Design|Diseño|Vzhled|Wygląd
Replace picture|Bild ersetzen|Remplacer l’image|Sustituir imagen|Nahradit obrázek|Zastąp obraz
No borders|Kein Rahmen|Aucune bordure|Sin bordes|Bez ohraničení|Bez krawędzi
Undo: {what}|Rückgängig: {what}|Annulé : {what}|Deshecho: {what}|Zpět: {what}|Cofnięto: {what}
Redo: {what}|Wiederholt: {what}|Rétabli : {what}|Rehecho: {what}|Znovu: {what}|Ponowiono: {what}
Font|Schrift|Police|Fuente|Písmo|Czcionka
Alignment|Ausrichtung|Alignement|Alineación|Zarovnání|Wyrównanie
Line spacing|Zeilenabstand|Interligne|Interlineado|Řádkování|Interlinia
Increase indent|Einzug vergrößern|Augmenter le retrait|Aumentar sangría|Zvětšit odsazení|Zwiększ wcięcie
Decrease indent|Einzug verkleinern|Diminuer le retrait|Reducir sangría|Zmenšit odsazení|Zmniejsz wcięcie
Insert table…|Tabelle einfügen…|Insérer un tableau…|Insertar tabla…|Vložit tabulku…|Wstaw tabelę…
Merge cells|Zellen verbinden|Fusionner les cellules|Combinar celdas|Sloučit buňky|Scal komórki
Delete row|Zeile löschen|Supprimer la ligne|Eliminar fila|Odstranit řádek|Usuń wiersz
Delete column|Spalte löschen|Supprimer la colonne|Eliminar columna|Odstranit sloupec|Usuń kolumnę
Delete table|Tabelle löschen|Supprimer le tableau|Eliminar tabla|Odstranit tabulku|Usuń tabelę
Markdown|Markdown|Markdown|Markdown|Markdown|Markdown
Plain text|Nur Text|Texte brut|Texto sin formato|Prostý text|Zwykły tekst
Picture…|Bild…|Image…|Imagen…|Obrázek…|Obraz…
Table…|Tabelle…|Tableau…|Tabla…|Tabulka…|Tabela…
Link…|Link…|Lien…|Enlace…|Odkaz…|Link…
Footnote|Fußnote|Note de bas de page|Nota al pie|Poznámka pod čarou|Przypis
Table of contents|Inhaltsverzeichnis|Table des matières|Índice|Obsah|Spis treści
Page numbers|Seitenzahlen|Numéros de page|Números de página|Čísla stránek|Numery stron
Page break|Seitenumbruch|Saut de page|Salto de página|Konec stránky|Podział strony
Date and time|Datum und Uhrzeit|Date et heure|Fecha y hora|Datum a čas|Data i godzina
Special character…|Sonderzeichen…|Caractère spécial…|Carácter especial…|Speciální znak…|Znak specjalny…
File|Datei|Fichier|Archivo|Soubor|Plik
New from template|Neu aus Vorlage|Nouveau à partir d’un modèle|Nuevo desde plantilla|Nový ze šablony|Nowy z szablonu
Open…|Öffnen…|Ouvrir…|Abrir…|Otevřít…|Otwórz…
Save as…|Speichern unter…|Enregistrer sous…|Guardar como…|Uložit jako…|Zapisz jako…
Export…|Exportieren…|Exporter…|Exportar…|Exportovat…|Eksportuj…
Edit|Bearbeiten|Édition|Editar|Úpravy|Edycja
Undo|Rückgängig|Annuler|Deshacer|Zpět|Cofnij
Redo|Wiederholen|Rétablir|Rehacer|Znovu|Ponów
Select all|Alles auswählen|Tout sélectionner|Seleccionar todo|Vybrat vše|Zaznacz wszystko
Find and replace|Suchen und ersetzen|Rechercher et remplacer|Buscar y reemplazar|Najít a nahradit|Znajdź i zamień
Language|Sprache|Langue|Idioma|Jazyk|Język
View|Ansicht|Affichage|Ver|Zobrazení|Widok
Zoom in|Vergrößern|Zoom avant|Acercar|Přiblížit|Powiększ
Zoom out|Verkleinern|Zoom arrière|Alejar|Oddálit|Pomniejsz
Actual size|Originalgröße|Taille réelle|Tamaño real|Skutečná velikost|Rzeczywisty rozmiar
Fit width|Seitenbreite|Pleine largeur|Ajustar al ancho|Na šířku|Dopasuj szerokość
Sidebar|Seitenleiste|Barre latérale|Barra lateral|Postranní panel|Panel boczny
Properties panel|Eigenschaften|Panneau des propriétés|Panel de propiedades|Panel vlastností|Panel właściwości
Theme|Design|Thème|Tema|Motiv|Motyw
Light|Hell|Clair|Claro|Světlý|Jasny
Dark|Dunkel|Sombre|Oscuro|Tmavý|Ciemny
Same as system|Wie das System|Comme le système|Igual que el sistema|Podle systému|Jak w systemie
Full screen|Vollbild|Plein écran|Pantalla completa|Celá obrazovka|Pełny ekran
Insert|Einfügen|Insertion|Insertar|Vložit|Wstaw
Format|Format|Format|Formato|Formát|Format
Paragraph style|Absatzformat|Style de paragraphe|Estilo de párrafo|Styl odstavce|Styl akapitu
Bold|Fett|Gras|Negrita|Tučné|Pogrubienie
Italic|Kursiv|Italique|Cursiva|Kurzíva|Kursywa
Underline|Unterstreichen|Souligner|Subrayar|Podtržení|Podkreślenie
Strikethrough|Durchgestrichen|Barré|Tachado|Přeškrtnutí|Przekreślenie
Superscript|Hochgestellt|Exposant|Superíndice|Horní index|Indeks górny
Subscript|Tiefgestellt|Indice|Subíndice|Dolní index|Indeks dolny
Small caps|Kapitälchen|Petites capitales|Versalitas|Kapitálky|Kapitaliki
Larger text|Größerer Text|Texte plus grand|Texto más grande|Větší text|Większy tekst
Smaller text|Kleinerer Text|Texte plus petit|Texto más pequeño|Menší text|Mniejszy tekst
Bulleted list|Aufzählung|Liste à puces|Lista con viñetas|Seznam s odrážkami|Lista punktowana
Numbered list|Nummerierte Liste|Liste numérotée|Lista numerada|Číslovaný seznam|Lista numerowana
Table|Tabelle|Tableau|Tabla|Tabulka|Tabela
Clear formatting|Formatierung entfernen|Effacer la mise en forme|Quitar formato|Vymazat formátování|Wyczyść formatowanie
Help|Hilfe|Aide|Ayuda|Nápověda|Pomoc
Keyboard shortcuts|Tastenkürzel|Raccourcis clavier|Atajos de teclado|Klávesové zkratky|Skróty klawiaturowe
Imprint|Impressum|Mentions légales|Aviso legal|Tiráž|Nota prawna
Privacy|Datenschutz|Confidentialité|Privacidad|Ochrana soukromí|Prywatność
Cut|Ausschneiden|Couper|Cortar|Vyjmout|Wytnij
Copy|Kopieren|Copier|Copiar|Kopírovat|Kopiuj
Paste|Einfügen|Coller|Pegar|Vložit|Wklej
Your browser only allows pasting with {key}.|Dein Browser erlaubt das Einfügen nur mit {key}.|Votre navigateur n’autorise le collage qu’avec {key}.|Tu navegador solo permite pegar con {key}.|Váš prohlížeč dovoluje vkládání jen pomocí {key}.|Twoja przeglądarka pozwala wklejać tylko skrótem {key}.
Font size|Schriftgröße|Taille de police|Tamaño de fuente|Velikost písma|Rozmiar czcionki
Menu|Menü|Menu|Menú|Nabídka|Menu
Open|Öffnen|Ouvrir|Abrir|Otevřít|Otwórz
Text colour|Textfarbe|Couleur du texte|Color del texto|Barva textu|Kolor tekstu
Insert picture|Bild einfügen|Insérer une image|Insertar imagen|Vložit obrázek|Wstaw obraz
Insert table|Tabelle einfügen|Insérer un tableau|Insertar tabla|Vložit tabulku|Wstaw tabelę
Automatic|Automatisch|Automatique|Automático|Automaticky|Automatycznie
The target of this link does not exist.|Das Ziel dieses Links gibt es nicht.|La cible de ce lien n’existe pas.|El destino de este enlace no existe.|Cíl tohoto odkazu neexistuje.|Cel tego linku nie istnieje.
Replace…|Ersetzen…|Remplacer…|Reemplazar…|Nahradit…|Zastąp…
Crop…|Zuschneiden…|Rogner…|Recortar…|Oříznout…|Przytnij…
Original size|Originalgröße|Taille d’origine|Tamaño original|Původní velikost|Oryginalny rozmiar
Open link|Link öffnen|Ouvrir le lien|Abrir enlace|Otevřít odkaz|Otwórz link
Edit link…|Link bearbeiten…|Modifier le lien…|Editar enlace…|Upravit odkaz…|Edytuj link…
Your files are processed on this computer and are never uploaded.|Deine Dateien werden auf diesem Computer verarbeitet und nie hochgeladen.|Vos fichiers sont traités sur cet ordinateur et ne sont jamais envoyés.|Tus archivos se procesan en este equipo y nunca se suben.|Vaše soubory se zpracovávají v tomto počítači a nikdy se nenahrávají.|Twoje pliki są przetwarzane na tym komputerze i nigdy nie są wysyłane.
Offline · private|Offline · privat|Hors ligne · privé|Sin conexión · privado|Offline · soukromé|Offline · prywatnie
{n} words|{n} Wörter|{n} mots|{n} palabras|Slova: {n}|Słowa: {n}
Page {n} of {m}|Seite {n} von {m}|Page {n} sur {m}|Página {n} de {m}|Stránka {n} z {m}|Strona {n} z {m}
Light mode|Heller Modus|Mode clair|Modo claro|Světlý režim|Tryb jasny
Dark mode|Dunkler Modus|Mode sombre|Modo oscuro|Tmavý režim|Tryb ciemny
Document|Dokument|Document|Documento|Dokument|Dokument
Save as|Speichern unter|Enregistrer sous|Guardar como|Uložit jako|Zapisz jako
Export|Exportieren|Exporter|Exportar|Exportovat|Eksportuj
Print|Drucken|Imprimer|Imprimir|Tisk|Drukuj
Text|Text|Texte|Texto|Text|Tekst
Heading 1|Überschrift 1|Titre 1|Encabezado 1|Nadpis 1|Nagłówek 1
Heading 2|Überschrift 2|Titre 2|Encabezado 2|Nadpis 2|Nagłówek 2
Heading 3|Überschrift 3|Titre 3|Encabezado 3|Nadpis 3|Nagłówek 3
Comment|Kommentar|Commentaire|Comentario|Komentář|Komentarz
This file is no longer available. Open it again from your computer.|Diese Datei ist nicht mehr verfügbar. Öffne sie erneut von deinem Computer.|Ce fichier n'est plus disponible. Rouvrez-le depuis votre ordinateur.|Este archivo ya no está disponible. Vuelve a abrirlo desde tu equipo.|Tento soubor už není k dispozici. Otevřete ho znovu z počítače.|Ten plik nie jest już dostępny. Otwórz go ponownie z komputera.
or|oder|ou|o|nebo|lub
Not saved yet|Noch nicht gespeichert|Pas encore enregistré|Aún sin guardar|Zatím neuloženo|Jeszcze niezapisane
Discard|Verwerfen|Abandonner|Descartar|Zahodit|Odrzuć
Discard draft|Entwurf verwerfen|Abandonner le brouillon|Descartar borrador|Zahodit koncept|Odrzuć szkic
Delete the unsaved version of "{name}"?|Die nicht gespeicherte Version von „{name}“ löschen?|Supprimer la version non enregistrée de « {name} » ?|¿Eliminar la versión sin guardar de «{name}»?|Odstranit neuloženou verzi „{name}“?|Usunąć niezapisaną wersję „{name}”?
Recent documents|Zuletzt verwendet|Documents récents|Documentos recientes|Nedávné dokumenty|Ostatnie dokumenty
Clear list|Liste leeren|Vider la liste|Vaciar la lista|Vymazat seznam|Wyczyść listę
Remove from list|Aus der Liste entfernen|Retirer de la liste|Quitar de la lista|Odebrat ze seznamu|Usuń z listy
Create|Erstellen|Créer|Crear|Vytvořit|Utwórz
Address|Adresse|Adresse|Dirección|Adresa|Adres
Remove link|Link entfernen|Supprimer le lien|Quitar enlace|Odstranit odkaz|Usuń link
First row is a header|Erste Zeile ist eine Kopfzeile|La première ligne est un en-tête|La primera fila es un encabezado|První řádek je záhlaví|Pierwszy wiersz to nagłówek
Rows|Zeilen|Lignes|Filas|Řádky|Wiersze
Columns|Spalten|Colonnes|Columnas|Sloupce|Kolumny
Non-breaking space|Geschütztes Leerzeichen|Espace insécable|Espacio de no separación|Nezlomitelná mezera|Twarda spacja
Soft hyphen|Weiches Trennzeichen|Trait d’union conditionnel|Guion opcional|Měkký spojovník|Miękki łącznik
Special characters|Sonderzeichen|Caractères spéciaux|Caracteres especiales|Speciální znaky|Znaki specjalne
Add|Hinzufügen|Ajouter|Añadir|Přidat|Dodaj
Size|Größe|Taille|Tamaño|Velikost|Rozmiar
Crop|Zuschneiden|Rogner|Recortar|Oříznout|Przytnij
Creating PDF…|PDF wird erstellt …|Création du PDF…|Creando PDF…|Vytváří se PDF…|Tworzenie PDF…
The export failed: {msg}|Der Export ist fehlgeschlagen: {msg}|L'export a échoué : {msg}|La exportación falló: {msg}|Export selhal: {msg}|Eksport nie powiódł się: {msg}
Blank document|Leeres Dokument|Document vierge|Documento en blanco|Prázdný dokument|Pusty dokument
Invoice|Rechnung|Facture|Factura|Faktura|Faktura
Untitled|Unbenannt|Sans titre|Sin título|Bez názvu|Bez tytułu
Your Name|Dein Name|Votre nom|Tu nombre|Vaše jméno|Imię i nazwisko
Company|Firma|Entreprise|Empresa|Společnost|Firma
Contents|Inhalt|Sommaire|Contenido|Obsah|Spis treści
Duration|Dauer|Durée|Duración|Délka|Czas trwania
Date|Datum|Date|Fecha|Datum|Data
Description|Beschreibung|Description|Descripción|Popis|Opis
Tasks|Aufgaben|Tâches|Tareas|Úkoly|Zadania
Introduction|Einleitung|Introduction|Introducción|Úvod|Wstęp
Row|Zeile|Ligne|Fila|Řádek|Wiersz
Header row|Kopfzeile|Ligne d’en-tête|Fila de encabezado|Řádek záhlaví|Wiersz nagłówka
Borders|Rahmen|Bordures|Bordes|Ohraničení|Krawędzie
Column width|Spaltenbreite|Largeur de colonne|Ancho de columna|Šířka sloupce|Szerokość kolumny
Letter|Letter (US)|Letter (US)|Carta (EE. UU.)|Letter (USA)|Letter (USA)
Legal|Legal (US)|Legal (US)|Legal (EE. UU.)|Legal (USA)|Legal (USA)
Page|Seite|Page|Página|Stránka|Strona
More|Mehr|Plus|Más|Více|Więcej
No colour|Keine Farbe|Aucune couleur|Sin color|Bez barvy|Bez koloru
Characters|Zeichen|Caractères|Caracteres|Znaky|Znaki
Paragraph|Absatz|Paragraphe|Párrafo|Odstavec|Akapit
Background|Hintergrund|Arrière-plan|Fondo|Pozadí|Tło
Box|Kasten|Encadré|Recuadro|Rámeček|Ramka
Apply|Anwenden|Appliquer|Aplicar|Použít|Zastosuj
What does the picture show?|Was ist auf dem Bild zu sehen?|Que montre l’image ?|¿Qué muestra la imagen?|Co je na obrázku?|Co przedstawia obraz?
Keep proportions|Proportionen beibehalten|Conserver les proportions|Mantener proporciones|Zachovat poměr stran|Zachowaj proporcje
Width|Breite|Largeur|Ancho|Šířka|Szerokość
Height|Höhe|Hauteur|Alto|Výška|Wysokość
Position|Position|Position|Posición|Umístění|Położenie
Rotation|Drehung|Rotation|Rotación|Otočení|Obrót
Middle|Mitte|Milieu|Centro|Uprostřed|Środek
Margins|Ränder|Marges|Márgenes|Okraje|Marginesy
Page size|Seitengröße|Taille de page|Tamaño de página|Velikost stránky|Rozmiar strony
Paper|Papier|Papier|Papel|Papír|Papier
Orientation|Ausrichtung|Orientation|Orientación|Orientace|Orientacja
Portrait|Hochformat|Portrait|Vertical|Na výšku|Pionowa
Landscape|Querformat|Paysage|Horizontal|Na šířku|Pozioma
Page numbers…|Seitenzahlen…|Numéros de page…|Números de página…|Čísla stránek…|Numery stron…
Details|Details|Détails|Detalles|Podrobnosti|Szczegóły
Heading|Überschrift|Titre|Encabezado|Nadpis|Nagłówek
Statistics|Statistik|Statistiques|Estadísticas|Statistika|Statystyka
Pages|Seiten|Pages|Páginas|Stránky|Strony
Words|Wörter|Mots|Palabras|Slova|Słowa
Paragraphs|Absätze|Paragraphes|Párrafos|Odstavce|Akapity
Reading time|Lesezeit|Temps de lecture|Tiempo de lectura|Doba čtení|Czas czytania
{n} min|{n} Min.|{n} min|{n} min|{n} min|{n} min
Keywords|Stichwörter|Mots-clés|Palabras clave|Klíčová slova|Słowa kluczowe
Search|Suchen|Rechercher|Buscar|Hledat|Szukaj
Added|Hinzugefügt|Ajouté|Añadido|Přidáno|Dodano
Find|Suchen|Rechercher|Buscar|Najít|Znajdź
Replace with|Ersetzen durch|Remplacer par|Reemplazar por|Nahradit čím|Zamień na
Match case|Groß-/Kleinschreibung beachten|Respecter la casse|Distinguir mayúsculas|Rozlišovat velikost písmen|Uwzględniaj wielkość liter
Whole words|Ganze Wörter|Mots entiers|Palabras completas|Celá slova|Całe wyrazy
Replace|Ersetzen|Remplacer|Reemplazar|Nahradit|Zamień
Replace all|Alle ersetzen|Tout remplacer|Reemplazar todo|Nahradit vše|Zamień wszystko
Typing|Eingabe|Saisie|Escritura|Psaní|Pisanie
Line break|Zeilenumbruch|Saut de ligne|Salto de línea|Zalomení řádku|Podział wiersza
Move text|Text verschieben|Déplacer le texte|Mover texto|Přesunout text|Przenieś tekst
Ctrl|Strg|Ctrl|Ctrl|Ctrl|Ctrl
Shift|Umschalt|Maj|Mayús|Shift|Shift
# More templates
Job application|Bewerbungsschreiben|Lettre de motivation|Carta de presentación|Motivační dopis|List motywacyjny
Application for the position of (job title)|Bewerbung als (Stellenbezeichnung)|Candidature au poste de (intitulé du poste)|Candidatura al puesto de (nombre del puesto)|Žádost o pracovní pozici (název pozice)|Aplikacja na stanowisko (nazwa stanowiska)
Start with what draws you to this job and this company. One concrete reason says more than general praise.|Beginne damit, was dich an dieser Stelle und an diesem Unternehmen reizt. Ein konkreter Grund sagt mehr als allgemeines Lob.|Commencez par ce qui vous attire dans ce poste et cette entreprise. Une raison concrète vaut mieux que des éloges généraux.|Empieza por lo que te atrae de este puesto y de esta empresa. Un motivo concreto dice más que un elogio general.|Začněte tím, co vás na této pozici a firmě láká. Jeden konkrétní důvod řekne víc než obecná chvála.|Zacznij od tego, co przyciąga Cię do tej pracy i firmy. Jeden konkretny powód mówi więcej niż ogólne pochwały.
Then show what you bring along: two or three experiences or results that match the advert, with numbers if you have them.|Zeige dann, was du mitbringst: zwei oder drei Erfahrungen oder Erfolge, die zur Anzeige passen, wenn möglich mit Zahlen.|Montrez ensuite ce que vous apportez : deux ou trois expériences ou résultats en lien avec l’annonce, chiffrés si possible.|Muestra después lo que aportas: dos o tres experiencias o logros que encajen con el anuncio, con cifras si las tienes.|Pak ukažte, co nabízíte: dvě nebo tři zkušenosti či výsledky, které odpovídají inzerátu, nejlépe s čísly.|Potem pokaż, co wnosisz: dwa lub trzy doświadczenia albo wyniki pasujące do ogłoszenia, najlepiej z liczbami.
Add how you work and what your future team can expect from you. A short example makes it believable.|Ergänze, wie du arbeitest und was dein künftiges Team von dir erwarten kann. Ein kurzes Beispiel macht es glaubwürdig.|Ajoutez votre façon de travailler et ce que votre future équipe peut attendre de vous. Un court exemple rend cela crédible.|Añade cómo trabajas y qué puede esperar de ti tu futuro equipo. Un ejemplo breve lo hace creíble.|Doplňte, jak pracujete a co od vás může budoucí tým čekat. Krátký příklad tomu dodá důvěryhodnost.|Dodaj, jak pracujesz i czego może się po Tobie spodziewać przyszły zespół. Krótki przykład doda wiarygodności.
I could start on (date). My salary expectation is (amount) per year.|Ich könnte zum (Datum) beginnen. Meine Gehaltsvorstellung liegt bei (Betrag) brutto im Jahr.|Je suis disponible à partir du (date). Mes prétentions salariales sont de (montant) brut par an.|Podría incorporarme el (fecha). Mi expectativa salarial es de (importe) brutos al año.|Nastoupit mohu (datum). Moje představa o mzdě je (částka) hrubého měsíčně.|Mogę rozpocząć pracę (data). Moje oczekiwania finansowe to (kwota) brutto miesięcznie.
I look forward to meeting you in person.|Ich freue mich auf ein persönliches Gespräch.|Je serais ravi(e) de vous rencontrer lors d’un entretien.|Será un placer conocerles en una entrevista.|Těším se na osobní setkání.|Z przyjemnością spotkam się z Państwem na rozmowie.
Enclosed: CV, references|Anlagen: Lebenslauf, Zeugnisse|Pièces jointes : CV, certificats de travail|Adjuntos: currículum, referencias|Přílohy: životopis, reference|Załączniki: CV, referencje
Service contract|Dienstleistungsvertrag|Contrat de prestation de services|Contrato de servicios|Smlouva o poskytování služeb|Umowa o świadczenie usług
This template is a starting point and does not replace legal advice. Delete this line before you use it.|Diese Vorlage ist ein Ausgangspunkt und ersetzt keine Rechtsberatung. Lösche diese Zeile, bevor du den Vertrag verwendest.|Ce modèle est un point de départ et ne remplace pas un conseil juridique. Supprimez cette ligne avant de l’utiliser.|Esta plantilla es un punto de partida y no sustituye el asesoramiento legal. Borra esta línea antes de usarla.|Tato šablona je jen výchozí bod a nenahrazuje právní poradenství. Před použitím tento řádek smažte.|Ten szablon to punkt wyjścia i nie zastępuje porady prawnej. Usuń ten wiersz przed użyciem.
Client|Auftraggeber|Client|Cliente|Objednatel|Zleceniodawca
Name or company|Name oder Firma|Nom ou entreprise|Nombre o empresa|Jméno nebo firma|Nazwisko lub firma
Contractor|Auftragnehmer|Prestataire|Proveedor|Poskytovatel|Zleceniobiorca
The client and the contractor agree on the following:|Auftraggeber und Auftragnehmer vereinbaren Folgendes:|Le client et le prestataire conviennent de ce qui suit :|El cliente y el proveedor acuerdan lo siguiente:|Objednatel a poskytovatel se dohodli takto:|Zleceniodawca i zleceniobiorca ustalają, co następuje:
Services|Leistungen|Prestations|Servicios|Služby|Usługi
The contractor provides these services for the client:|Der Auftragnehmer erbringt für den Auftraggeber folgende Leistungen:|Le prestataire fournit au client les prestations suivantes :|El proveedor presta al cliente los siguientes servicios:|Poskytovatel poskytne objednateli tyto služby:|Zleceniobiorca świadczy na rzecz zleceniodawcy następujące usługi:
First service|Erste Leistung|Première prestation|Primer servicio|První služba|Pierwsza usługa
Second service|Zweite Leistung|Deuxième prestation|Segundo servicio|Druhá služba|Druga usługa
Start and end|Beginn und Ende|Début et fin|Inicio y fin|Začátek a konec|Rozpoczęcie i zakończenie
The contract starts on (date) and ends on (date). Either side can end it earlier in writing with four weeks’ notice.|Der Vertrag beginnt am (Datum) und endet am (Datum). Beide Seiten können ihn vorher schriftlich mit einer Frist von vier Wochen kündigen.|Le contrat commence le (date) et se termine le (date). Chaque partie peut y mettre fin plus tôt par écrit, avec un préavis de quatre semaines.|El contrato comienza el (fecha) y termina el (fecha). Cualquiera de las partes puede rescindirlo antes por escrito con cuatro semanas de antelación.|Smlouva začíná dne (datum) a končí dne (datum). Každá strana ji může dříve písemně vypovědět se čtyřtýdenní výpovědní lhůtou.|Umowa zaczyna obowiązywać (data) i kończy się (data). Każda ze stron może ją wcześniej wypowiedzieć na piśmie z czterotygodniowym okresem wypowiedzenia.
Payment|Vergütung|Rémunération|Pago|Odměna|Wynagrodzenie
The client pays {price} per hour plus VAT. Invoices are sent at the end of each month and are due within 14 days.|Der Auftraggeber zahlt {price} pro Stunde zuzüglich Mehrwertsteuer. Rechnungen werden am Monatsende gestellt und sind innerhalb von 14 Tagen fällig.|Le client paie {price} par heure, hors TVA. Les factures sont émises en fin de mois et payables sous 14 jours.|El cliente paga {price} por hora más IVA. Las facturas se emiten a final de mes y vencen a los 14 días.|Objednatel platí {price} za hodinu bez DPH. Faktury se vystavují na konci měsíce a jsou splatné do 14 dnů.|Zleceniodawca płaci {price} za godzinę plus VAT. Faktury są wystawiane na koniec miesiąca i płatne w ciągu 14 dni.
Working together|Zusammenarbeit|Collaboration|Colaboración|Spolupráce|Współpraca
The client provides all information and access that the work needs in good time. The contractor works with due care and reports problems at once.|Der Auftraggeber stellt alle nötigen Informationen und Zugänge rechtzeitig bereit. Der Auftragnehmer arbeitet sorgfältig und meldet Probleme sofort.|Le client fournit à temps toutes les informations et tous les accès nécessaires. Le prestataire travaille avec soin et signale aussitôt les problèmes.|El cliente facilita a tiempo toda la información y los accesos necesarios. El proveedor trabaja con diligencia y comunica los problemas de inmediato.|Objednatel včas poskytne všechny potřebné informace a přístupy. Poskytovatel pracuje s náležitou péčí a problémy hlásí ihned.|Zleceniodawca w odpowiednim czasie zapewnia wszystkie potrzebne informacje i dostępy. Zleceniobiorca pracuje z należytą starannością i niezwłocznie zgłasza problemy.
Rights to the results|Rechte an den Ergebnissen|Droits sur les résultats|Derechos sobre los resultados|Práva k výsledkům|Prawa do rezultatów
Once everything is paid, the client may use the results without limits in time, place or purpose.|Nach vollständiger Bezahlung darf der Auftraggeber die Ergebnisse zeitlich, räumlich und inhaltlich unbeschränkt nutzen.|Après paiement intégral, le client peut utiliser les résultats sans limite de durée, de lieu ni d’usage.|Una vez pagado todo, el cliente puede usar los resultados sin límite de tiempo, lugar ni finalidad.|Po úplném zaplacení smí objednatel výsledky užívat bez časového, územního a věcného omezení.|Po pełnej zapłacie zleceniodawca może korzystać z rezultatów bez ograniczeń co do czasu, miejsca i celu.
Confidentiality|Vertraulichkeit|Confidentialité|Confidencialidad|Mlčenlivost|Poufność
Both sides keep confidential what they learn about each other’s business. This also applies after the contract has ended.|Beide Seiten behandeln vertraulich, was sie über das Geschäft der anderen Seite erfahren. Das gilt auch nach Vertragsende.|Les deux parties gardent confidentiel ce qu’elles apprennent sur l’activité de l’autre. Cela reste valable après la fin du contrat.|Ambas partes tratan como confidencial lo que conozcan del negocio de la otra. Esto se aplica también una vez terminado el contrato.|Obě strany zachovávají mlčenlivost o tom, co se dozvědí o činnosti druhé strany. To platí i po skončení smlouvy.|Obie strony zachowują w poufności to, czego dowiedzą się o działalności drugiej strony. Obowiązuje to także po zakończeniu umowy.
Liability|Haftung|Responsabilité|Responsabilidad|Odpovědnost|Odpowiedzialność
Liability follows the law.|Für die Haftung gelten die gesetzlichen Vorschriften.|La responsabilité est régie par la loi.|La responsabilidad se rige por la ley.|Odpovědnost se řídí zákonem.|Odpowiedzialność określają przepisy prawa.
Final provisions|Schlussbestimmungen|Dispositions finales|Disposiciones finales|Závěrečná ustanovení|Postanowienia końcowe
Changes to this contract must be made in writing. If one provision is invalid, the others remain in force.|Änderungen dieses Vertrags bedürfen der Schriftform. Ist eine Bestimmung unwirksam, bleiben die übrigen gültig.|Toute modification de ce contrat doit être faite par écrit. Si une clause est nulle, les autres restent valables.|Los cambios de este contrato deben hacerse por escrito. Si una disposición no es válida, las demás siguen vigentes.|Změny této smlouvy musí být písemné. Je-li některé ustanovení neplatné, ostatní zůstávají v platnosti.|Zmiany umowy wymagają formy pisemnej. Jeśli jedno postanowienie jest nieważne, pozostałe zachowują moc.
Place, date|Ort, Datum|Lieu, date|Lugar, fecha|Místo, datum|Miejscowość, data
Signature|Unterschrift|Signature|Firma|Podpis|Podpis
Meeting agenda|Tagesordnung|Ordre du jour|Orden del día|Program schůzky|Porządek spotkania
Welcome and goals for today|Begrüßung und Ziele für heute|Accueil et objectifs du jour|Bienvenida y objetivos de hoy|Uvítání a dnešní cíle|Powitanie i cele na dziś
First topic|Erstes Thema|Premier sujet|Primer tema|První téma|Pierwszy temat
Break|Pause|Pause|Pausa|Přestávka|Przerwa
Second topic|Zweites Thema|Deuxième sujet|Segundo tema|Druhé téma|Drugi temat
Decisions and next steps|Beschlüsse und nächste Schritte|Décisions et prochaines étapes|Decisiones y próximos pasos|Rozhodnutí a další kroky|Decyzje i kolejne kroki
Any other business|Sonstiges|Divers|Ruegos y preguntas|Různé|Sprawy różne
Time|Uhrzeit|Heure|Hora|Čas|Godzina
Led by|Leitung|Animation|Dirige|Vede|Prowadzi
Participants|Teilnehmende|Participants|Participantes|Účastníci|Uczestnicy
Goal of the meeting|Ziel der Besprechung|Objectif de la réunion|Objetivo de la reunión|Cíl schůzky|Cel spotkania
Say in one sentence what should be decided or finished at the end.|Sage in einem Satz, was am Ende entschieden oder fertig sein soll.|Dites en une phrase ce qui doit être décidé ou terminé à la fin.|Di en una frase qué debe quedar decidido o terminado al final.|Jednou větou napište, co má být na konci rozhodnuto nebo hotovo.|Napisz w jednym zdaniu, co na koniec ma być ustalone lub gotowe.
Schedule|Ablauf|Déroulement|Programa|Program|Przebieg
Topic|Thema|Sujet|Tema|Téma|Temat
Please prepare|Bitte vorbereiten|À préparer|Preparación previa|Prosíme připravit|Prosimy przygotować
Read the report on the current status|Den Bericht zum aktuellen Stand lesen|Lire le rapport sur la situation actuelle|Leer el informe sobre la situación actual|Přečíst zprávu o aktuálním stavu|Przeczytać raport o bieżącym stanie
Bring your own questions and suggestions|Eigene Fragen und Vorschläge mitbringen|Apporter ses questions et suggestions|Traer preguntas y propuestas propias|Přinést vlastní dotazy a návrhy|Przygotować własne pytania i propozycje
Notes|Notizen|Notes|Notas|Poznámky|Notatki
Certificate|Zertifikat|Certificat|Certificado|Certifikát|Certyfikat
of successful participation|über die erfolgreiche Teilnahme|de réussite|de aprovechamiento|o úspěšném absolvování|pomyślnego ukończenia
This is to certify that|Hiermit wird bestätigt, dass|Nous certifions que|Se certifica que|Tímto se potvrzuje, že|Niniejszym zaświadcza się, że
First name Last name|Vorname Nachname|Prénom Nom|Nombre Apellidos|Jméno Příjmení|Imię Nazwisko
has successfully completed the course “(title)” from (date) to (date).|den Kurs „(Titel)“ vom (Datum) bis (Datum) erfolgreich abgeschlossen hat.|a suivi avec succès la formation « (titre) » du (date) au (date).|ha completado con éxito el curso «(título)» del (fecha) al (fecha).|úspěšně absolvoval(a) kurz „(název)“ od (datum) do (datum).|ukończył(a) z powodzeniem kurs „(tytuł)” w dniach od (data) do (data).
Congratulations on this achievement!|Herzlichen Glückwunsch zu diesem Erfolg!|Félicitations pour cette réussite !|¡Enhorabuena por este logro!|Gratulujeme k tomuto úspěchu!|Gratulujemy tego osiągnięcia!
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
    lines = [f"// Document Studio · {lang} (generated by tests/i18n_src.py)", "export default {"]
    lines += [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v[i], ensure_ascii=False)}," for k, v in S.items()]
    (ROOT / "js" / f"i18n-{lang}.js").write_text("\n".join([*lines, "};"]) + "\n", encoding="utf-8")
print(len(S), "strings x", len(LANGS), "languages")
