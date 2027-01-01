#!/usr/bin/env python3
"""Source of Invoice Studio's translation tables. Run it to regenerate js/i18n-<lang>.js.

  python3 tests/i18n_src.py

One line per text: English | de | fr | es | cs | pl. German uses the informal "du".
The words printed on documents are in js/labels.js, as they follow the document's language.
"""
from pathlib import Path
import json

LANGS = ["de", "fr", "es", "cs", "pl"]
TABLE = r"""
# Documents
Invoice|Rechnung|Facture|Factura|Faktura|Faktura
Quote|Angebot|Devis|Presupuesto|Nabídka|Oferta
Credit note|Rechnungs­korrektur|Avoir|Factura rectificativa|Dobropis|Faktura korygująca
New invoice…|Neue Rechnung…|Nouvelle facture…|Nueva factura…|Nová faktura…|Nowa faktura…
New quote…|Neues Angebot…|Nouveau devis…|Nuevo presupuesto…|Nová nabídka…|Nowa oferta…
New credit note…|Neue Rechnungskorrektur…|Nouvel avoir…|Nueva factura rectificativa…|Nový dobropis…|Nowa faktura korygująca…
Invoice created|Rechnung erstellt|Facture créée|Factura creada|Faktura vytvořena|Utworzono fakturę
Quote created|Angebot erstellt|Devis créé|Presupuesto creado|Nabídka vytvořena|Utworzono ofertę
Credit note created|Rechnungskorrektur erstellt|Avoir créé|Factura rectificativa creada|Dobropis vytvořen|Utworzono fakturę korygującą
Create invoice from this quote|Rechnung aus diesem Angebot erstellen|Créer une facture à partir de ce devis|Crear factura a partir de este presupuesto|Vytvořit fakturu z této nabídky|Utwórz fakturę z tej oferty
Create credit note for this invoice|Rechnungskorrektur zu dieser Rechnung erstellen|Créer un avoir pour cette facture|Crear factura rectificativa de esta factura|Vytvořit dobropis k této faktuře|Utwórz korektę tej faktury
Duplicate with a new number|Mit neuer Nummer duplizieren|Dupliquer avec un nouveau numéro|Duplicar con un número nuevo|Duplikovat s novým číslem|Duplikuj z nowym numerem
Document language|Sprache des Dokuments|Langue du document|Idioma del documento|Jazyk dokumentu|Język dokumentu
Change language|Sprache ändern|Changer la langue|Cambiar idioma|Změnit jazyk|Zmień język
Invoices (PDF, XML, JSON)|Rechnungen (PDF, XML, JSON)|Factures (PDF, XML, JSON)|Facturas (PDF, XML, JSON)|Faktury (PDF, XML, JSON)|Faktury (PDF, XML, JSON)
Open or create a document first.|Öffne oder erstelle zuerst ein Dokument.|Ouvrez ou créez d’abord un document.|Abre o crea primero un documento.|Nejprve otevřete nebo vytvořte dokument.|Najpierw otwórz lub utwórz dokument.
Drop an invoice to open it, or a picture to use as your logo.|Lege eine Rechnung ab, um sie zu öffnen, oder ein Bild, um es als Logo zu verwenden.|Déposez une facture pour l’ouvrir, ou une image pour en faire votre logo.|Suelta una factura para abrirla o una imagen para usarla como logo.|Přetáhněte sem fakturu k otevření nebo obrázek, který chcete použít jako logo.|Upuść fakturę, aby ją otworzyć, lub obraz, aby użyć go jako logo.
# Start screen
Write invoices and quotes with your logo and send them as PDF or e-invoice. Everything happens on your computer; nothing is uploaded.|Schreibe Rechnungen und Angebote mit deinem Logo und verschicke sie als PDF oder E-Rechnung. Alles passiert auf deinem Computer, nichts wird hochgeladen.|Rédigez des factures et des devis avec votre logo et envoyez-les en PDF ou en facture électronique. Tout se passe sur votre ordinateur, rien n’est envoyé en ligne.|Escribe facturas y presupuestos con tu logo y envíalos como PDF o factura electrónica. Todo ocurre en tu equipo; no se sube nada.|Pište faktury a nabídky se svým logem a posílejte je jako PDF nebo elektronickou fakturu. Vše probíhá ve vašem počítači, nic se nenahrává.|Twórz faktury i oferty ze swoim logo i wysyłaj je jako PDF lub e-fakturę. Wszystko dzieje się na Twoim komputerze, nic nie jest wysyłane.
Drop an invoice here (PDF, XML or JSON)|Rechnung hier ablegen (PDF, XML oder JSON)|Déposez une facture ici (PDF, XML ou JSON)|Suelta aquí una factura (PDF, XML o JSON)|Přetáhněte sem fakturu (PDF, XML nebo JSON)|Upuść tutaj fakturę (PDF, XML lub JSON)
With VAT, your logo and a QR code for payment|Mit Umsatzsteuer, deinem Logo und QR-Code zum Bezahlen|Avec TVA, votre logo et un code QR de paiement|Con IVA, tu logo y un código QR para pagar|S DPH, vaším logem a QR kódem pro platbu|Z VAT, Twoim logo i kodem QR do płatności
Becomes an invoice with one click|Wird mit einem Klick zur Rechnung|Devient une facture en un clic|Se convierte en factura con un clic|Jedním kliknutím se změní na fakturu|Jednym kliknięciem staje się fakturą
Correct or cancel an invoice|Eine Rechnung berichtigen oder stornieren|Corriger ou annuler une facture|Corregir o anular una factura|Opravit nebo stornovat fakturu|Popraw lub anuluj fakturę
Read an e-invoice|E-Rechnung lesen|Lire une facture électronique|Leer una factura electrónica|Přečíst elektronickou fakturu|Odczytaj e-fakturę
PDF with the e-invoice inside, for companies|PDF mit eingebetteter E-Rechnung, für Firmen|PDF contenant la facture électronique, pour les entreprises|PDF con la factura electrónica dentro, para empresas|PDF s vloženou elektronickou fakturou, pro firmy|PDF z e-fakturą w środku, dla firm
For public authorities in Germany|Für Behörden in Deutschland|Pour les administrations en Allemagne|Para organismos públicos en Alemania|Pro úřady v Německu|Dla urzędów w Niemczech
About e-invoices|Über E-Rechnungen|À propos des factures électroniques|Acerca de las facturas electrónicas|O elektronických fakturách|O e-fakturach
What they are and who has to send them|Was sie sind und wer sie verschicken muss|Ce que c’est et qui doit en envoyer|Qué son y quién debe enviarlas|Co to je a kdo je musí posílat|Czym są i kto musi je wysyłać
Offline · private: your invoices never leave this computer. No account, no upload.|Offline · privat: Deine Rechnungen verlassen diesen Computer nie. Kein Konto, kein Upload.|Hors ligne · privé : vos factures ne quittent jamais cet ordinateur. Sans compte ni envoi.|Sin conexión · privado: tus facturas nunca salen de este equipo. Sin cuenta ni subidas.|Offline · soukromé: vaše faktury nikdy neopustí tento počítač. Bez účtu, bez nahrávání.|Offline · prywatnie: Twoje faktury nigdy nie opuszczają tego komputera. Bez konta, bez wysyłania.
or|oder|ou|o|nebo|lub
# Templates
Bold|Kräftig|Audacieux|Llamativa|Výrazná|Wyrazisty
Classic|Klassisch|Classique|Clásica|Klasická|Klasyczny
Stripe|Streifen|Bande|Franja|Pruh|Pasek
Business letter, logo on the right|Geschäftsbrief, Logo rechts|Lettre commerciale, logo à droite|Carta comercial, logo a la derecha|Obchodní dopis, logo vpravo|List handlowy, logo po prawej
Accent strip and filled table header|Farbstreifen und gefüllter Tabellenkopf|Bandeau de couleur et en-tête de tableau plein|Banda de color y cabecera de tabla rellena|Barevný pruh a vyplněné záhlaví tabulky|Kolorowy pasek i wypełniony nagłówek tabeli
Large title in a coloured header|Großer Titel in farbigem Kopf|Grand titre dans un en-tête coloré|Título grande en una cabecera de color|Velký nadpis v barevném záhlaví|Duży tytuł w kolorowym nagłówku
Serif type, centred logo, fine lines|Serifenschrift, Logo in der Mitte, feine Linien|Police à empattements, logo centré, lignes fines|Letra con serifa, logo centrado, líneas finas|Patkové písmo, logo uprostřed, jemné linky|Pismo szeryfowe, logo na środku, cienkie linie
Plenty of white, almost no lines|Viel Weiß, fast keine Linien|Beaucoup de blanc, presque aucune ligne|Mucho blanco, casi sin líneas|Hodně bílé, téměř žádné linky|Dużo bieli, prawie bez linii
Coloured edge and striped rows|Farbiger Rand und gestreifte Zeilen|Bord coloré et lignes alternées|Borde de color y filas alternas|Barevný okraj a pruhované řádky|Kolorowa krawędź i wiersze w paski
Small type for many items|Kleine Schrift für viele Positionen|Petits caractères pour de nombreuses lignes|Letra pequeña para muchos conceptos|Malé písmo pro mnoho položek|Małe pismo dla wielu pozycji
# Items
Item|Position|Ligne|Concepto|Položka|Pozycja
Items|Positionen|Lignes|Conceptos|Položky|Pozycje
Item {n}|Position {n}|Ligne {n}|Concepto {n}|Položka {n}|Pozycja {n}
Add item|Position hinzufügen|Ajouter une ligne|Añadir concepto|Přidat položku|Dodaj pozycję
Add item below|Position darunter hinzufügen|Ajouter une ligne en dessous|Añadir concepto debajo|Přidat položku pod|Dodaj pozycję poniżej
Duplicate item|Position duplizieren|Dupliquer la ligne|Duplicar concepto|Duplikovat položku|Duplikuj pozycję
Delete item|Position löschen|Supprimer la ligne|Eliminar concepto|Smazat položku|Usuń pozycję
Move item|Position verschieben|Déplacer la ligne|Mover concepto|Přesunout položku|Przenieś pozycję
Item deleted|Position gelöscht|Ligne supprimée|Concepto eliminado|Položka smazána|Usunięto pozycję
Item or service|Artikel oder Leistung|Article ou prestation|Artículo o servicio|Zboží nebo služba|Towar lub usługa
Details (optional)|Details (optional)|Détails (facultatif)|Detalles (opcional)|Podrobnosti (nepovinné)|Szczegóły (opcjonalnie)
Article number|Artikelnummer|Référence de l’article|Referencia del artículo|Číslo zboží|Numer artykułu
Unit|Einheit|Unité|Unidad|Jednotka|Jednostka
Unit price|Einzelpreis|Prix unitaire|Precio unitario|Cena za jednotku|Cena jednostkowa
Discount in %|Rabatt in %|Remise en %|Descuento en %|Sleva v %|Rabat w %
Edit field|Feld bearbeiten|Modifier le champ|Editar campo|Upravit pole|Edytuj pole
# Panel
Type|Art|Type|Tipo|Typ|Typ
Number|Nummer|Numéro|Número|Číslo|Numer
Name|Name|Nom|Nombre|Název|Nazwa
Your company|Deine Firma|Votre entreprise|Tu empresa|Vaše firma|Twoja firma
Payment|Zahlung|Paiement|Pago|Platba|Płatność
VAT, discount, shipping|Umsatzsteuer, Rabatt, Versand|TVA, remise, livraison|IVA, descuento, envío|DPH, sleva, doprava|VAT, rabat, wysyłka
Due date|Fällig am|Échéance|Vencimiento|Datum splatnosti|Termin płatności
Valid until|Gültig bis|Valable jusqu’au|Válido hasta|Platí do|Ważna do
Date of supply|Leistungsdatum|Date de prestation|Fecha de prestación|Datum plnění|Data dostawy lub usługi
On one day|An einem Tag|En un jour|En un día|V jeden den|W jednym dniu
Over a period|In einem Zeitraum|Sur une période|Durante un período|V průběhu období|W pewnym okresie
Not stated|Keine Angabe|Non indiquée|Sin indicar|Neuvedeno|Nie podano
Order number|Bestellnummer|Numéro de commande|Número de pedido|Číslo objednávky|Numer zamówienia
Contract number|Vertragsnummer|Numéro de contrat|Número de contrato|Číslo smlouvy|Numer umowy
Leitweg-ID or customer’s reference|Leitweg-ID oder Referenz des Kunden|Leitweg-ID ou référence du client|Leitweg-ID o referencia del cliente|Leitweg-ID nebo reference zákazníka|Leitweg-ID lub numer referencyjny klienta
German public authorities give you a Leitweg-ID, for example 04011000-12345-03.|Behörden nennen dir eine Leitweg-ID, zum Beispiel 04011000-12345-03.|Les administrations allemandes vous donnent une Leitweg-ID, par exemple 04011000-12345-03.|Los organismos públicos alemanes te dan una Leitweg-ID, por ejemplo 04011000-12345-03.|Německé úřady vám sdělí Leitweg-ID, například 04011000-12345-03.|Niemieckie urzędy podają Leitweg-ID, na przykład 04011000-12345-03.
Corrects invoice|Berichtigt Rechnung|Corrige la facture|Rectifica la factura|Opravuje fakturu|Koryguje fakturę
Dated|Vom|Du|Con fecha|Ze dne|Z dnia
Currency|Währung|Devise|Moneda|Měna|Waluta
Change currency|Währung ändern|Changer la devise|Cambiar moneda|Změnit měnu|Zmień walutę
Terms|Bedingungen|Conditions|Condiciones|Podmínky|Warunki
Closing text|Schlusstext|Texte de fin|Texto final|Závěrečný text|Tekst końcowy
Choose customer|Kunden wählen|Choisir un client|Elegir cliente|Vybrat zákazníka|Wybierz klienta
Choose customer…|Kunden wählen…|Choisir un client…|Elegir cliente…|Vybrat zákazníka…|Wybierz klienta…
Save customer|Kunden speichern|Enregistrer le client|Guardar cliente|Uložit zákazníka|Zapisz klienta
Customer saved|Kunde gespeichert|Client enregistré|Cliente guardado|Zákazník uložen|Zapisano klienta
Customer updated|Kunde aktualisiert|Client mis à jour|Cliente actualizado|Zákazník aktualizován|Zaktualizowano klienta
Save product|Produkt speichern|Enregistrer le produit|Guardar producto|Uložit produkt|Zapisz produkt
Product saved|Produkt gespeichert|Produit enregistré|Producto guardado|Produkt uložen|Zapisano produkt
Product updated|Produkt aktualisiert|Produit mis à jour|Producto actualizado|Produkt aktualizován|Zaktualizowano produkt
Enter a name first.|Gib zuerst einen Namen ein.|Saisissez d’abord un nom.|Escribe primero un nombre.|Nejprve zadejte název.|Najpierw wpisz nazwę.
No saved customers yet|Noch keine Kunden gespeichert|Aucun client enregistré|Aún no hay clientes guardados|Zatím žádní uložení zákazníci|Brak zapisanych klientów
Customer number|Kundennummer|Numéro de client|Número de cliente|Číslo zákazníka|Numer klienta
Street and number|Straße und Hausnummer|Rue et numéro|Calle y número|Ulice a číslo|Ulica i numer
Address line 2|Adresszusatz|Complément d’adresse|Dirección, línea 2|Druhý řádek adresy|Druga linia adresu
Postcode|PLZ|Code postal|Código postal|PSČ|Kod pocztowy
City|Ort|Ville|Ciudad|Město|Miasto
Country|Land|Pays|País|Země|Kraj
VAT ID|USt-IdNr.|N° de TVA|NIF-IVA|DIČ (VAT ID)|NIP UE
Tax number|Steuernummer|Numéro fiscal|Número fiscal|Daňové číslo|Numer podatkowy
Register court|Registergericht|Tribunal du registre|Registro mercantil|Rejstříkový soud|Sąd rejestrowy
Register number|Registernummer|Numéro de registre|Número de registro|Číslo v rejstříku|Numer w rejestrze
Management|Geschäftsführung|Direction|Dirección de la empresa|Vedení firmy|Zarząd
e.g. HRB 12345|z. B. HRB 12345|p. ex. HRB 12345|p. ej. HRB 12345|např. HRB 12345|np. HRB 12345
Your details are remembered in this browser for the next document.|Deine Angaben merkt sich dieser Browser für das nächste Dokument.|Vos données sont mémorisées dans ce navigateur pour le prochain document.|Tus datos se guardan en este navegador para el próximo documento.|Vaše údaje si tento prohlížeč zapamatuje pro další dokument.|Twoje dane zostaną zapamiętane w tej przeglądarce na potrzeby kolejnego dokumentu.
VAT|Umsatzsteuer|TVA|IVA|DPH|VAT
VAT in %|USt. in %|TVA en %|IVA en %|DPH v %|VAT w %
Change VAT|Steuersatz ändern|Changer la TVA|Cambiar IVA|Změnit DPH|Zmień VAT
Normal VAT|Normale Umsatzsteuer|TVA normale|IVA normal|Běžné DPH|Zwykły VAT
Small business (§ 19 UStG)|Kleinunternehmer (§ 19 UStG)|Petite entreprise (§ 19 UStG)|Pequeña empresa (§ 19 UStG)|Malý podnik (§ 19 UStG)|Mały przedsiębiorca (§ 19 UStG)
Reverse charge|Reverse Charge (Steuerschuld beim Kunden)|Autoliquidation|Inversión del sujeto pasivo|Přenesená daňová povinnost|Odwrotne obciążenie
Supply within the EU|Lieferung innerhalb der EU|Livraison dans l’UE|Entrega dentro de la UE|Dodání v rámci EU|Dostawa wewnątrz UE
Export outside the EU|Ausfuhr aus der EU|Exportation hors de l’UE|Exportación fuera de la UE|Vývoz mimo EU|Eksport poza UE
Exempt for another reason|Aus anderem Grund steuerfrei|Exonéré pour une autre raison|Exento por otro motivo|Osvobozeno z jiného důvodu|Zwolnienie z innego powodu
Reason|Grund|Motif|Motivo|Důvod|Powód
Reason printed on the document|Hinweis auf dem Dokument|Mention sur le document|Motivo indicado en el documento|Důvod uvedený na dokumentu|Powód podany na dokumencie
VAT for all items|Steuersatz für alle Positionen|TVA pour toutes les lignes|IVA para todos los conceptos|DPH pro všechny položky|VAT dla wszystkich pozycji
Discount on the total|Rabatt auf die Summe|Remise sur le total|Descuento sobre el total|Sleva z celkové částky|Rabat od sumy
Shipping|Versand|Livraison|Envío|Doprava|Wysyłka
VAT on shipping|USt. auf Versand|TVA sur la livraison|IVA del envío|DPH z dopravy|VAT od wysyłki
Already paid|Bereits gezahlt|Déjà payé|Ya pagado|Již uhrazeno|Już zapłacono
Other rate|Anderer Satz|Autre taux|Otro tipo|Jiná sazba|Inna stawka
Other rate…|Anderer Satz…|Autre taux…|Otro tipo…|Jiná sazba…|Inna stawka…
No VAT…|Keine Umsatzsteuer…|Pas de TVA…|Sin IVA…|Bez DPH…|Bez VAT…
Payment by|Zahlung per|Paiement par|Pago por|Způsob platby|Sposób płatności
Bank transfer|Überweisung|Virement|Transferencia|Bankovní převod|Przelew
Cash|Bar|Espèces|Efectivo|Hotovost|Gotówka
Online payment service|Online-Bezahldienst|Service de paiement en ligne|Servicio de pago en línea|Online platební služba|Serwis płatności online
Bank|Bank|Banque|Banco|Banka|Bank
Account holder|Kontoinhaber|Titulaire du compte|Titular de la cuenta|Majitel účtu|Właściciel konta
Valid IBAN|Gültige IBAN|IBAN valide|IBAN válido|Platný IBAN|Prawidłowy IBAN
QR code for banking apps|QR-Code für Banking-Apps|Code QR pour les applis bancaires|Código QR para apps bancarias|QR kód pro bankovní aplikace|Kod QR dla aplikacji bankowych
Shown on euro invoices with a valid IBAN.|Erscheint auf Rechnungen in Euro mit gültiger IBAN.|Affiché sur les factures en euros avec un IBAN valide.|Aparece en facturas en euros con un IBAN válido.|Zobrazí se na fakturách v eurech s platným IBAN.|Widoczny na fakturach w euro z prawidłowym IBAN.
Early payment discount in %|Skonto in %|Escompte en %|Descuento por pronto pago en %|Skonto v %|Skonto w %
Within days|Innerhalb von Tagen|Délai en jours|Plazo en días|Do kolika dnů|W ciągu ilu dni
Change design|Design ändern|Modifier le design|Cambiar diseño|Změnit vzhled|Zmień wygląd
Logo…|Logo…|Logo…|Logo…|Logo…|Logo…
Replace logo…|Logo ersetzen…|Remplacer le logo…|Reemplazar logo…|Nahradit logo…|Zamień logo…
Number the items|Positionen nummerieren|Numéroter les lignes|Numerar los conceptos|Číslovat položky|Numeruj pozycje
Company details at the bottom of the page|Firmenangaben am Seitenende|Coordonnées de l’entreprise en bas de page|Datos de la empresa al pie de página|Údaje o firmě v zápatí|Dane firmy na dole strony
Fold marks|Falzmarken|Repères de pliage|Marcas de plegado|Značky pro přeložení|Znaczniki składania
Line for the customer’s signature|Linie für die Unterschrift des Kunden|Ligne pour la signature du client|Línea para la firma del cliente|Řádek pro podpis zákazníka|Linia na podpis klienta
Back to the document|Zurück zum Dokument|Retour au document|Volver al documento|Zpět na dokument|Wróć do dokumentu
Total {sum}|Summe {sum}|Total {sum}|Total {sum}|Celkem {sum}|Razem {sum}
Payment terms|Zahlungsbedingungen|Conditions de paiement|Condiciones de pago|Platební podmínky|Warunki płatności
Invoice number|Rechnungsnummer|Numéro de facture|Número de factura|Číslo faktury|Numer faktury
Period|Zeitraum|Période|Período|Období|Okres
# E-invoice and numbers
E-invoice|E-Rechnung|Facture électronique|Factura electrónica|E-faktura|E-faktura
E-invoice (ZUGFeRD)|E-Rechnung (ZUGFeRD)|Facture électronique (ZUGFeRD)|Factura electrónica (ZUGFeRD)|E-faktura (ZUGFeRD)|E-faktura (ZUGFeRD)
E-invoice (XRechnung)|E-Rechnung (XRechnung)|Facture électronique (XRechnung)|Factura electrónica (XRechnung)|E-faktura (XRechnung)|E-faktura (XRechnung)
E-invoice (ZUGFeRD, PDF)…|E-Rechnung (ZUGFeRD, PDF)…|Facture électronique (ZUGFeRD, PDF)…|Factura electrónica (ZUGFeRD, PDF)…|E-faktura (ZUGFeRD, PDF)…|E-faktura (ZUGFeRD, PDF)…
E-invoice (XRechnung, XML)…|E-Rechnung (XRechnung, XML)…|Facture électronique (XRechnung, XML)…|Factura electrónica (XRechnung, XML)…|E-faktura (XRechnung, XML)…|E-faktura (XRechnung, XML)…
PDF without e-invoice|PDF ohne E-Rechnung|PDF sans facture électronique|PDF sin factura electrónica|PDF bez e-faktury|PDF bez e-faktury
Change e-invoice format|Format der E-Rechnung ändern|Changer le format de la facture électronique|Cambiar formato de la factura electrónica|Změnit formát e-faktury|Zmień format e-faktury
Export e-invoice…|E-Rechnung exportieren…|Exporter la facture électronique…|Exportar factura electrónica…|Exportovat e-fakturu…|Eksportuj e-fakturę…
Export PDF…|PDF exportieren…|Exporter en PDF…|Exportar PDF…|Exportovat PDF…|Eksportuj PDF…
None|Keine|Aucune|Ninguna|Žádná|Brak
Invoice numbers…|Rechnungsnummern…|Numéros de facture…|Números de factura…|Čísla faktur…|Numery faktur…
Invoice numbers|Rechnungsnummern|Numéros de facture|Números de factura|Čísla faktur|Numery faktur
Next invoice: {no}|Nächste Rechnung: {no}|Prochaine facture : {no}|Próxima factura: {no}|Další faktura: {no}|Następna faktura: {no}
Next quote: {no}|Nächstes Angebot: {no}|Prochain devis : {no}|Próximo presupuesto: {no}|Další nabídka: {no}|Następna oferta: {no}
Next credit note: {no}|Nächste Rechnungskorrektur: {no}|Prochain avoir : {no}|Próxima rectificativa: {no}|Další dobropis: {no}|Następna korekta: {no}
Change…|Ändern…|Modifier…|Cambiar…|Změnit…|Zmień…
New documents get these numbers and count up from there. You can write them any way you like, for example 2026-0042 or R1001.|Neue Dokumente bekommen diese Nummern und zählen von dort aus weiter. Du kannst sie schreiben, wie du möchtest, zum Beispiel 2026-0042 oder R1001.|Les nouveaux documents reçoivent ces numéros et la suite continue à partir de là. Écrivez-les comme vous voulez, par exemple 2026-0042 ou R1001.|Los documentos nuevos reciben estos números y siguen contando a partir de ellos. Puedes escribirlos como quieras, por ejemplo 2026-0042 o R1001.|Nové dokumenty dostanou tato čísla a řada pokračuje od nich. Můžete je psát libovolně, například 2026-0042 nebo R1001.|Nowe dokumenty otrzymają te numery, a kolejne będą liczone od nich. Możesz je zapisać dowolnie, na przykład 2026-0042 lub R1001.
The number has to contain a digit, so it can count up.|Die Nummer muss eine Ziffer enthalten, damit sie weiterzählen kann.|Le numéro doit contenir un chiffre pour pouvoir augmenter.|El número debe contener una cifra para poder seguir contando.|Číslo musí obsahovat číslici, aby se mohlo zvyšovat.|Numer musi zawierać cyfrę, aby można było liczyć dalej.
This number is already used. The next free one is taken.|Diese Nummer ist schon vergeben. Es wird die nächste freie genommen.|Ce numéro est déjà utilisé. Le prochain numéro libre sera pris.|Este número ya está usado. Se tomará el siguiente libre.|Toto číslo je již použité. Použije se další volné.|Ten numer jest już użyty. Zostanie użyty następny wolny.
Then {a}, {b} …|Danach {a}, {b} …|Puis {a}, {b} …|Después {a}, {b} …|Poté {a}, {b} …|Potem {a}, {b} …
Start at 1 again each new year|Jedes Jahr wieder bei 1 beginnen|Recommencer à 1 chaque année|Empezar de nuevo en 1 cada año|Každý rok začít znovu od 1|Co roku zaczynaj znowu od 1
Works when the number contains the year.|Das geht, wenn die Nummer das Jahr enthält.|Fonctionne si le numéro contient l’année.|Funciona si el número contiene el año.|Funguje, pokud číslo obsahuje rok.|Działa, gdy numer zawiera rok.
Numbers saved|Nummern gespeichert|Numéros enregistrés|Números guardados|Čísla uložena|Zapisano numery
# Contacts
Customers|Kunden|Clients|Clientes|Zákazníci|Klienci
Products and services|Produkte und Leistungen|Produits et prestations|Productos y servicios|Produkty a služby|Produkty i usługi
Customers and products|Kunden und Produkte|Clients et produits|Clientes y productos|Zákazníci a produkty|Klienci i produkty
Customers and products loaded|Kunden und Produkte geladen|Clients et produits chargés|Clientes y productos cargados|Zákazníci a produkty načteny|Wczytano klientów i produkty
Save a customer in the panel on the right to use them again.|Speichere einen Kunden im rechten Bereich, um ihn wieder zu verwenden.|Enregistrez un client dans le panneau de droite pour le réutiliser.|Guarda un cliente en el panel derecho para volver a usarlo.|Uložte zákazníka v panelu vpravo a použijte ho znovu.|Zapisz klienta w panelu po prawej, aby użyć go ponownie.
Select an item and save it to use it again.|Wähle eine Position und speichere sie, um sie wieder zu verwenden.|Sélectionnez une ligne et enregistrez-la pour la réutiliser.|Selecciona un concepto y guárdalo para volver a usarlo.|Vyberte položku a uložte ji pro další použití.|Zaznacz pozycję i zapisz ją, aby użyć jej ponownie.
Use in this document|In diesem Dokument verwenden|Utiliser dans ce document|Usar en este documento|Použít v tomto dokumentu|Użyj w tym dokumencie
Add to this document|Zu diesem Dokument hinzufügen|Ajouter à ce document|Añadir a este documento|Přidat do tohoto dokumentu|Dodaj do tego dokumentu
Save backup…|Sicherung speichern…|Enregistrer une sauvegarde…|Guardar copia…|Uložit zálohu…|Zapisz kopię…
Load backup…|Sicherung laden…|Charger une sauvegarde…|Cargar copia…|Načíst zálohu…|Wczytaj kopię…
Saved only in this browser. Clearing its data deletes the lists, so keep a backup.|Nur in diesem Browser gespeichert. Wenn du seine Daten löschst, sind die Listen weg. Speichere daher eine Sicherung.|Enregistré uniquement dans ce navigateur. Effacer ses données supprime les listes : gardez une sauvegarde.|Guardado solo en este navegador. Si borras sus datos se pierden las listas, así que guarda una copia.|Uloženo pouze v tomto prohlížeči. Vymazáním jeho dat se seznamy smažou, proto si uložte zálohu.|Zapisane tylko w tej przeglądarce. Usunięcie jej danych kasuje listy, dlatego zachowaj kopię.
# Export
Export e-invoice|E-Rechnung exportieren|Exporter une facture électronique|Exportar factura electrónica|Exportovat elektronickou fakturu|Eksportuj e-fakturę
PDF with the e-invoice inside. Readable for everyone, fits most companies.|PDF mit eingebetteter E-Rechnung. Für alle lesbar, passt für die meisten Firmen.|PDF contenant la facture électronique. Lisible par tous, convient à la plupart des entreprises.|PDF con la factura electrónica dentro. Lo puede leer cualquiera y sirve para la mayoría de las empresas.|PDF s vloženou elektronickou fakturou. Přečte ho každý, hodí se pro většinu firem.|PDF z e-fakturą w środku. Czytelny dla każdego, pasuje większości firm.
XML file without a page to look at. For public authorities in Germany.|XML-Datei ohne sichtbare Seite. Für Behörden in Deutschland.|Fichier XML sans page à regarder. Pour les administrations en Allemagne.|Archivo XML sin página visible. Para organismos públicos en Alemania.|Soubor XML bez viditelné stránky. Pro úřady v Německu.|Plik XML bez widocznej strony. Dla urzędów w Niemczech.
Only the page, no e-invoice.|Nur die Seite, keine E-Rechnung.|La page seule, sans facture électronique.|Solo la página, sin factura electrónica.|Pouze stránka, bez elektronické faktury.|Tylko strona, bez e-faktury.
Syntax|Syntax|Syntaxe|Sintaxis|Syntaxe|Składnia
Lets you open the PDF here again and keep editing. Leave it out if the recipient should not have it.|Damit kannst du das PDF hier wieder öffnen und weiterbearbeiten. Lass es weg, wenn der Empfänger die Daten nicht bekommen soll.|Permet de rouvrir le PDF ici et de continuer à le modifier. Décochez si le destinataire ne doit pas recevoir ces données.|Permite volver a abrir el PDF aquí y seguir editando. Desactívalo si el destinatario no debe recibir estos datos.|Umožní PDF zde znovu otevřít a dál upravovat. Vynechte, pokud příjemce data nemá dostat.|Pozwala ponownie otworzyć PDF tutaj i dalej go edytować. Wyłącz, jeśli odbiorca nie powinien dostać tych danych.
This format needs a few more details:|Für dieses Format fehlen noch Angaben:|Ce format nécessite encore quelques informations :|Este formato necesita algunos datos más:|Tento formát vyžaduje ještě několik údajů:|Ten format wymaga jeszcze kilku danych:
You can export now. Please check:|Du kannst exportieren. Bitte prüfe noch:|Vous pouvez exporter. Veuillez vérifier :|Ya puedes exportar. Comprueba lo siguiente:|Můžete exportovat. Zkontrolujte prosím:|Możesz eksportować. Sprawdź jeszcze:
Everything needed is there.|Alles Nötige ist da.|Tout le nécessaire est présent.|Está todo lo necesario.|Vše potřebné je vyplněno.|Wszystko, co potrzebne, jest na miejscu.
The file could not be created: {msg}|Die Datei konnte nicht erstellt werden: {msg}|Impossible de créer le fichier : {msg}|No se pudo crear el archivo: {msg}|Soubor nelze vytvořit: {msg}|Nie można utworzyć pliku: {msg}
# Check
Nothing is missing.|Es fehlt nichts.|Rien ne manque.|No falta nada.|Nic nechybí.|Niczego nie brakuje.
Complete|Vollständig|Complet|Completo|Kompletní|Kompletne
Ready to export|Bereit zum Export|Prêt à exporter|Listo para exportar|Připraveno k exportu|Gotowe do eksportu
To complete|Noch zu ergänzen|À compléter|Por completar|K doplnění|Do uzupełnienia
1 detail missing|1 Angabe fehlt|1 information manquante|Falta 1 dato|Chybí 1 údaj|Brakuje 1 informacji
{n} details missing|{n} Angaben fehlen|{n} informations manquantes|Faltan {n} datos|Chybějící údaje: {n}|Brakujące informacje: {n}
Needed on every invoice|Pflicht auf jeder Rechnung|Obligatoire sur toute facture|Obligatorio en toda factura|Povinné na každé faktuře|Wymagane na każdej fakturze
For e-invoices|Für E-Rechnungen|Pour les factures électroniques|Para facturas electrónicas|Pro elektronické faktury|Dla e-faktur
Only for XRechnung|Nur für XRechnung|Uniquement pour XRechnung|Solo para XRechnung|Pouze pro XRechnung|Tylko dla XRechnung
Public authorities in Germany ask for XRechnung. For companies, ZUGFeRD is enough.|Behörden verlangen XRechnung. Für Firmen reicht ZUGFeRD.|Les administrations allemandes demandent XRechnung. Pour les entreprises, ZUGFeRD suffit.|Los organismos públicos alemanes piden XRechnung. Para empresas basta ZUGFeRD.|Německé úřady vyžadují XRechnung. Pro firmy stačí ZUGFeRD.|Niemieckie urzędy wymagają XRechnung. Dla firm wystarczy ZUGFeRD.
This check covers the rules most invoices meet. It is no tax advice.|Diese Prüfung deckt die Regeln für die meisten Rechnungen ab. Sie ist keine Steuerberatung.|Cette vérification couvre les règles de la plupart des factures. Elle ne remplace pas un conseil fiscal.|Esta comprobación cubre las reglas de la mayoría de las facturas. No es asesoramiento fiscal.|Tato kontrola pokrývá pravidla pro většinu faktur. Není to daňové poradenství.|Ta kontrola obejmuje zasady dla większości faktur. Nie jest poradą podatkową.
Your company name is missing.|Der Name deiner Firma fehlt.|Le nom de votre entreprise manque.|Falta el nombre de tu empresa.|Chybí název vaší firmy.|Brakuje nazwy Twojej firmy.
Your address is incomplete.|Deine Adresse ist unvollständig.|Votre adresse est incomplète.|Tu dirección está incompleta.|Vaše adresa není úplná.|Twój adres jest niekompletny.
The customer’s name is missing.|Der Name des Kunden fehlt.|Le nom du client manque.|Falta el nombre del cliente.|Chybí název zákazníka.|Brakuje nazwy klienta.
The customer’s address is incomplete.|Die Adresse des Kunden ist unvollständig.|L’adresse du client est incomplète.|La dirección del cliente está incompleta.|Adresa zákazníka není úplná.|Adres klienta jest niekompletny.
The number is missing.|Die Nummer fehlt.|Le numéro manque.|Falta el número.|Chybí číslo.|Brakuje numeru.
You have already used this number for another document.|Du hast diese Nummer schon für ein anderes Dokument verwendet.|Vous avez déjà utilisé ce numéro pour un autre document.|Ya has usado este número en otro documento.|Toto číslo jste už použili pro jiný dokument.|Ten numer był już użyty w innym dokumencie.
The date is missing.|Das Datum fehlt.|La date manque.|Falta la fecha.|Chybí datum.|Brakuje daty.
There are no items yet.|Es gibt noch keine Positionen.|Il n’y a pas encore de lignes.|Aún no hay conceptos.|Zatím tu nejsou žádné položky.|Nie ma jeszcze żadnych pozycji.
Item {n} has no description.|Position {n} hat keine Beschreibung.|La ligne {n} n’a pas de description.|El concepto {n} no tiene descripción.|Položka {n} nemá popis.|Pozycja {n} nie ma opisu.
The quantity of item {n} is zero.|Die Menge von Position {n} ist null.|La quantité de la ligne {n} est nulle.|La cantidad del concepto {n} es cero.|Množství u položky {n} je nula.|Ilość w pozycji {n} wynosi zero.
The price of item {n} is zero.|Der Preis von Position {n} ist null.|Le prix de la ligne {n} est nul.|El precio del concepto {n} es cero.|Cena položky {n} je nula.|Cena w pozycji {n} wynosi zero.
The discount is higher than the total.|Der Rabatt ist höher als die Summe.|La remise dépasse le total.|El descuento supera el total.|Sleva je vyšší než celková částka.|Rabat jest wyższy niż suma.
These letters cannot be printed: {list}|Diese Zeichen können nicht gedruckt werden: {list}|Ces caractères ne peuvent pas être imprimés : {list}|Estos caracteres no se pueden imprimir: {list}|Tyto znaky nelze vytisknout: {list}|Tych znaków nie można wydrukować: {list}
Your tax number or VAT ID is missing.|Deine Steuernummer oder USt-IdNr. fehlt.|Votre numéro fiscal ou de TVA manque.|Falta tu número fiscal o NIF-IVA.|Chybí vaše daňové číslo nebo DIČ.|Brakuje Twojego numeru podatkowego lub NIP UE.
Your VAT ID does not look right.|Deine USt-IdNr. sieht nicht richtig aus.|Votre numéro de TVA semble incorrect.|Tu NIF-IVA no parece correcto.|Vaše DIČ nevypadá správně.|Twój NIP UE wygląda na nieprawidłowy.
The customer’s VAT ID does not look right.|Die USt-IdNr. des Kunden sieht nicht richtig aus.|Le numéro de TVA du client semble incorrect.|El NIF-IVA del cliente no parece correcto.|DIČ zákazníka nevypadá správně.|NIP UE klienta wygląda na nieprawidłowy.
The date of supply is missing.|Das Leistungsdatum fehlt.|La date de prestation manque.|Falta la fecha de prestación.|Chybí datum plnění.|Brakuje daty dostawy lub usługi.
The service period ends before it starts.|Der Leistungszeitraum endet, bevor er beginnt.|La période de prestation se termine avant de commencer.|El período de prestación termina antes de empezar.|Období plnění končí dříve, než začíná.|Okres świadczenia kończy się przed rozpoczęciem.
This kind of sale needs your VAT ID.|Diese Art von Umsatz braucht deine USt-IdNr.|Ce type de vente exige votre numéro de TVA.|Este tipo de venta requiere tu NIF-IVA.|Tento typ prodeje vyžaduje vaše DIČ.|Ten rodzaj sprzedaży wymaga Twojego NIP UE.
This kind of sale needs the customer’s VAT ID.|Diese Art von Umsatz braucht die USt-IdNr. des Kunden.|Ce type de vente exige le numéro de TVA du client.|Este tipo de venta requiere el NIF-IVA del cliente.|Tento typ prodeje vyžaduje DIČ zákazníka.|Ten rodzaj sprzedaży wymaga NIP UE klienta.
A supply within the EU needs a customer in another EU country.|Eine Lieferung innerhalb der EU braucht einen Kunden in einem anderen EU-Land.|Une livraison dans l’UE exige un client dans un autre pays de l’UE.|Una entrega dentro de la UE requiere un cliente en otro país de la UE.|Dodání v rámci EU vyžaduje zákazníka v jiné zemi EU.|Dostawa wewnątrz UE wymaga klienta w innym kraju UE.
An export needs a customer outside the EU.|Eine Ausfuhr braucht einen Kunden außerhalb der EU.|Une exportation exige un client hors de l’UE.|Una exportación requiere un cliente fuera de la UE.|Vývoz vyžaduje zákazníka mimo EU.|Eksport wymaga klienta spoza UE.
Say why no VAT is charged.|Gib an, warum keine Umsatzsteuer berechnet wird.|Indiquez pourquoi la TVA n’est pas facturée.|Indica por qué no se cobra IVA.|Uveďte, proč se neúčtuje DPH.|Podaj, dlaczego nie naliczono VAT.
An item has 0 % VAT. If the sale is exempt, choose the reason under “VAT”.|Eine Position hat 0 % Umsatzsteuer. Ist der Umsatz steuerfrei, wähle den Grund unter „Umsatzsteuer“.|Une ligne a 0 % de TVA. Si la vente est exonérée, choisissez le motif sous « TVA ».|Un concepto tiene 0 % de IVA. Si la venta está exenta, elige el motivo en «IVA».|Položka má 0 % DPH. Pokud je prodej osvobozený, vyberte důvod v části „DPH“.|Pozycja ma 0% VAT. Jeśli sprzedaż jest zwolniona, wybierz powód w sekcji „VAT”.
Name the invoice this document corrects.|Nenne die Rechnung, die dieses Dokument berichtigt.|Indiquez la facture que ce document corrige.|Indica la factura que rectifica este documento.|Uveďte fakturu, kterou tento dokument opravuje.|Podaj fakturę, którą koryguje ten dokument.
There is no due date.|Es fehlt ein Fälligkeitsdatum.|Il n’y a pas d’échéance.|No hay fecha de vencimiento.|Chybí datum splatnosti.|Brakuje terminu płatności.
The due date is before the invoice date.|Das Fälligkeitsdatum liegt vor dem Rechnungsdatum.|L’échéance précède la date de facture.|El vencimiento es anterior a la fecha de la factura.|Datum splatnosti je před datem faktury.|Termin płatności jest wcześniejszy niż data faktury.
More has been paid than the total.|Es wurde mehr gezahlt als die Gesamtsumme.|Le montant payé dépasse le total.|Se ha pagado más que el total.|Bylo zaplaceno více, než je celková částka.|Zapłacono więcej, niż wynosi suma.
There is no IBAN to pay to.|Es fehlt eine IBAN für die Zahlung.|Il manque un IBAN pour le paiement.|Falta un IBAN para el pago.|Chybí IBAN pro platbu.|Brakuje IBAN do płatności.
The IBAN is not valid.|Die IBAN ist ungültig.|L’IBAN n’est pas valide.|El IBAN no es válido.|IBAN není platný.|IBAN jest nieprawidłowy.
The BIC is not valid.|Der BIC ist ungültig.|Le BIC n’est pas valide.|El BIC no es válido.|BIC není platný.|BIC jest nieprawidłowy.
XRechnung needs an IBAN for bank transfers.|XRechnung braucht eine IBAN für Überweisungen.|XRechnung exige un IBAN pour les virements.|XRechnung requiere un IBAN para transferencias.|XRechnung vyžaduje IBAN pro bankovní převody.|XRechnung wymaga IBAN do przelewów.
XRechnung needs a contact person at your company.|XRechnung braucht eine Ansprechperson in deiner Firma.|XRechnung exige un interlocuteur dans votre entreprise.|XRechnung requiere una persona de contacto en tu empresa.|XRechnung vyžaduje kontaktní osobu ve vaší firmě.|XRechnung wymaga osoby kontaktowej w Twojej firmie.
XRechnung needs your phone number.|XRechnung braucht deine Telefonnummer.|XRechnung exige votre numéro de téléphone.|XRechnung requiere tu número de teléfono.|XRechnung vyžaduje vaše telefonní číslo.|XRechnung wymaga Twojego numeru telefonu.
XRechnung needs your e-mail address.|XRechnung braucht deine E-Mail-Adresse.|XRechnung exige votre adresse e-mail.|XRechnung requiere tu correo electrónico.|XRechnung vyžaduje vaši e-mailovou adresu.|XRechnung wymaga Twojego adresu e-mail.
XRechnung needs the customer’s postcode and city.|XRechnung braucht PLZ und Ort des Kunden.|XRechnung exige le code postal et la ville du client.|XRechnung requiere el código postal y la ciudad del cliente.|XRechnung vyžaduje PSČ a město zákazníka.|XRechnung wymaga kodu pocztowego i miasta klienta.
XRechnung needs a reference: the Leitweg-ID for public authorities, otherwise an order or customer number.|XRechnung braucht eine Referenz: bei Behörden die Leitweg-ID, sonst eine Bestell- oder Kundennummer.|XRechnung exige une référence : la Leitweg-ID pour les administrations, sinon un numéro de commande ou de client.|XRechnung requiere una referencia: la Leitweg-ID para organismos públicos; si no, un número de pedido o de cliente.|XRechnung vyžaduje referenci: u úřadů Leitweg-ID, jinak číslo objednávky nebo zákazníka.|XRechnung wymaga numeru referencyjnego: dla urzędów Leitweg-ID, w innych przypadkach numeru zamówienia lub klienta.
The check digits of the Leitweg-ID are wrong.|Die Prüfziffern der Leitweg-ID stimmen nicht.|Les chiffres de contrôle de la Leitweg-ID sont incorrects.|Los dígitos de control de la Leitweg-ID son incorrectos.|Kontrolní číslice Leitweg-ID nesouhlasí.|Cyfry kontrolne Leitweg-ID są nieprawidłowe.
XRechnung needs the customer’s e-mail address.|XRechnung braucht die E-Mail-Adresse des Kunden.|XRechnung exige l’adresse e-mail du client.|XRechnung requiere el correo electrónico del cliente.|XRechnung vyžaduje e-mailovou adresu zákazníka.|XRechnung wymaga adresu e-mail klienta.
# Opening
Opened with changes|Mit Änderungen geöffnet|Ouvert avec des modifications|Abierto con cambios|Otevřeno se změnami|Otwarto ze zmianami
“{name}” was made with another program. A few things are different here:|„{name}“ wurde mit einem anderen Programm erstellt. Einiges ist hier anders:|« {name} » a été créé avec un autre programme. Quelques points diffèrent ici :|«{name}» se creó con otro programa. Algunas cosas son distintas aquí:|„{name}“ byl vytvořen v jiném programu. Něco je zde jinak:|„{name}” utworzono w innym programie. Kilka rzeczy wygląda tu inaczej:
Attached files are not taken over: {list}|Angehängte Dateien werden nicht übernommen: {list}|Les pièces jointes ne sont pas reprises : {list}|Los archivos adjuntos no se conservan: {list}|Přiložené soubory se nepřevezmou: {list}|Załączone pliki nie zostaną przeniesione: {list}
Several surcharges were added up: {list}|Mehrere Zuschläge wurden zusammengezählt: {list}|Plusieurs suppléments ont été additionnés : {list}|Se han sumado varios recargos: {list}|Několik příplatků bylo sečteno: {list}|Zsumowano kilka dopłat: {list}
The amounts differ from the file: it says {a}, the items add up to {b}.|Die Beträge weichen von der Datei ab: Dort steht {a}, die Positionen ergeben {b}.|Les montants diffèrent du fichier : il indique {a}, les lignes donnent {b}.|Los importes difieren del archivo: indica {a}, los conceptos suman {b}.|Částky se liší od souboru: uvádí {a}, položky dávají {b}.|Kwoty różnią się od pliku: podano {a}, a pozycje dają {b}.
The file contains totals only, no items.|Die Datei enthält nur Summen, keine Positionen.|Le fichier ne contient que des totaux, aucune ligne.|El archivo solo contiene totales, sin conceptos.|Soubor obsahuje jen součty, žádné položky.|Plik zawiera tylko sumy, bez pozycji.
The invoice mixes taxed and tax-free items; the reason for the exemption is only kept as text.|Die Rechnung mischt steuerpflichtige und steuerfreie Positionen. Der Grund für die Befreiung bleibt nur als Text erhalten.|La facture mélange des lignes taxées et exonérées ; le motif d’exonération n’est conservé que sous forme de texte.|La factura mezcla conceptos con y sin impuestos; el motivo de la exención solo se conserva como texto.|Faktura kombinuje zdaněné a osvobozené položky; důvod osvobození zůstává jen jako text.|Faktura łączy pozycje opodatkowane i zwolnione; powód zwolnienia pozostaje tylko jako tekst.
The price of item {n} was worked out from its amount.|Der Preis von Position {n} wurde aus dem Betrag berechnet.|Le prix de la ligne {n} a été calculé à partir de son montant.|El precio del concepto {n} se ha calculado a partir de su importe.|Cena položky {n} byla vypočtena z její částky.|Cenę pozycji {n} obliczono na podstawie kwoty.
Units without a name are shown as their code: {list}|Einheiten ohne Namen erscheinen als Code: {list}|Les unités sans nom sont affichées par leur code : {list}|Las unidades sin nombre se muestran con su código: {list}|Jednotky bez názvu se zobrazují jako kód: {list}|Jednostki bez nazwy są pokazane jako kod: {list}
This PDF contains no e-invoice. Only PDFs from Invoice Studio and ZUGFeRD or Factur-X PDFs can be opened.|Dieses PDF enthält keine E-Rechnung. Es lassen sich nur PDFs aus Invoice Studio sowie ZUGFeRD- und Factur-X-PDFs öffnen.|Ce PDF ne contient pas de facture électronique. Seuls les PDF d’Invoice Studio et les PDF ZUGFeRD ou Factur-X peuvent être ouverts.|Este PDF no contiene ninguna factura electrónica. Solo se pueden abrir los PDF de Invoice Studio y los PDF ZUGFeRD o Factur-X.|Toto PDF neobsahuje elektronickou fakturu. Otevřít lze jen PDF z Invoice Studia a PDF ve formátu ZUGFeRD nebo Factur-X.|Ten PDF nie zawiera e-faktury. Można otworzyć tylko pliki PDF z Invoice Studio oraz PDF w formacie ZUGFeRD lub Factur-X.
This PDF is protected with a password.|Dieses PDF ist mit einem Passwort geschützt.|Ce PDF est protégé par un mot de passe.|Este PDF está protegido con contraseña.|Toto PDF je chráněno heslem.|Ten PDF jest chroniony hasłem.
This file is damaged.|Diese Datei ist beschädigt.|Ce fichier est endommagé.|Este archivo está dañado.|Tento soubor je poškozený.|Ten plik jest uszkodzony.
This is not an invoice.|Das ist keine Rechnung.|Ce n’est pas une facture.|Esto no es una factura.|Toto není faktura.|To nie jest faktura.
This is not an e-invoice after EN 16931.|Das ist keine E-Rechnung nach EN 16931.|Ce n’est pas une facture électronique selon EN 16931.|Esto no es una factura electrónica según EN 16931.|Toto není elektronická faktura podle EN 16931.|To nie jest e-faktura zgodna z EN 16931.
This is an invoice in the old ZUGFeRD 1.0 format, which cannot be opened.|Das ist eine Rechnung im alten Format ZUGFeRD 1.0, das sich nicht öffnen lässt.|C’est une facture à l’ancien format ZUGFeRD 1.0, qui ne peut pas être ouvert.|Es una factura en el antiguo formato ZUGFeRD 1.0, que no se puede abrir.|Toto je faktura ve starém formátu ZUGFeRD 1.0, který nelze otevřít.|To faktura w starym formacie ZUGFeRD 1.0, którego nie można otworzyć.
# Help
Keyboard shortcuts|Tastenkürzel|Raccourcis clavier|Atajos de teclado|Klávesové zkratky|Skróty klawiaturowe
An e-invoice carries its details as data, so the recipient’s software can read them. A plain PDF does not count as one.|Eine E-Rechnung enthält ihre Angaben als Daten, die das Programm des Empfängers lesen kann. Ein einfaches PDF zählt nicht dazu.|Une facture électronique contient ses informations sous forme de données que le logiciel du destinataire peut lire. Un simple PDF n’en est pas une.|Una factura electrónica lleva sus datos en un formato que el programa del destinatario puede leer. Un PDF normal no lo es.|Elektronická faktura obsahuje údaje jako data, která přečte program příjemce. Obyčejné PDF se za ni nepovažuje.|E-faktura zawiera swoje informacje jako dane, które odczyta program odbiorcy. Zwykły PDF nią nie jest.
A PDF with the data attached. It looks like any invoice and suits business customers. Factur-X is the French name of the same format.|Ein PDF mit angehängten Daten. Es sieht aus wie jede Rechnung und passt für Geschäftskunden. Factur-X ist der französische Name desselben Formats.|Un PDF auquel les données sont jointes. Il ressemble à toute autre facture et convient aux clients professionnels. Factur-X est le nom français du même format.|Un PDF con los datos adjuntos. Se ve como cualquier factura y sirve para clientes profesionales. Factur-X es el nombre francés del mismo formato.|PDF s připojenými daty. Vypadá jako každá jiná faktura a hodí se pro firemní zákazníky. Factur-X je francouzský název téhož formátu.|PDF z dołączonymi danymi. Wygląda jak każda faktura i pasuje dla klientów biznesowych. Factur-X to francuska nazwa tego samego formatu.
A data file without a page. Public authorities in Germany ask for it, together with their Leitweg-ID.|Eine reine Datendatei ohne Seite. Behörden verlangen sie zusammen mit ihrer Leitweg-ID.|Un fichier de données sans page. Les administrations allemandes le demandent, avec leur Leitweg-ID.|Un archivo de datos sin página. Lo piden los organismos públicos alemanes, junto con su Leitweg-ID.|Datový soubor bez stránky. Vyžadují ho německé úřady spolu se svým Leitweg-ID.|Plik z danymi bez strony. Wymagają go niemieckie urzędy razem ze swoim Leitweg-ID.
Who has to send them|Wer sie verschicken muss|Qui doit en envoyer|Quién debe enviarlas|Kdo je musí posílat|Kto musi je wysyłać
Exceptions include invoices to private customers, invoices up to 250 euros and invoices from small businesses under § 19 UStG. Every business has to be able to receive e-invoices since 2025.|Ausgenommen sind unter anderem Rechnungen an Privatpersonen, Rechnungen bis 250 Euro und Rechnungen von Kleinunternehmern nach § 19 UStG. Empfangen können muss E-Rechnungen seit 2025 jedes Unternehmen.|Les exceptions comprennent les factures aux particuliers, les factures jusqu’à 250 euros et celles des petites entreprises selon le § 19 UStG. Depuis 2025, toute entreprise doit pouvoir recevoir des factures électroniques.|Entre las excepciones están las facturas a particulares, las de hasta 250 euros y las de pequeñas empresas según el § 19 UStG. Desde 2025, todas las empresas deben poder recibir facturas electrónicas.|Výjimkou jsou mimo jiné faktury soukromým osobám, faktury do 250 eur a faktury malých podniků podle § 19 UStG. Přijímat elektronické faktury musí od roku 2025 umět každá firma.|Wyjątki obejmują między innymi faktury dla osób prywatnych, faktury do 250 euro oraz faktury małych przedsiębiorców według § 19 UStG. Od 2025 roku każda firma musi móc odbierać e-faktury.
About Invoice Studio|Über Invoice Studio|À propos d’Invoice Studio|Acerca de Invoice Studio|O aplikaci Invoice Studio|O programie Invoice Studio
Built with pdf-lib, fontkit and qrcodegen. Fonts: Inter, Source Serif 4, IBM Plex Sans and DejaVu Sans (open licences). Works offline once loaded.|Gebaut mit pdf-lib, fontkit und qrcodegen. Schriften: Inter, Source Serif 4, IBM Plex Sans und DejaVu Sans (offene Lizenzen). Funktioniert nach dem Laden auch offline.|Réalisé avec pdf-lib, fontkit et qrcodegen. Polices : Inter, Source Serif 4, IBM Plex Sans et DejaVu Sans (licences libres). Fonctionne hors ligne une fois chargé.|Creado con pdf-lib, fontkit y qrcodegen. Fuentes: Inter, Source Serif 4, IBM Plex Sans y DejaVu Sans (licencias abiertas). Funciona sin conexión una vez cargado.|Vytvořeno s pdf-lib, fontkit a qrcodegen. Písma: Inter, Source Serif 4, IBM Plex Sans a DejaVu Sans (otevřené licence). Po načtení funguje i offline.|Zbudowano z pdf-lib, fontkit i qrcodegen. Czcionki: Inter, Source Serif 4, IBM Plex Sans i DejaVu Sans (otwarte licencje). Po załadowaniu działa offline.
# Shared by all editors
Don't save|Nicht speichern|Ne pas enregistrer|No guardar|Neukládat|Nie zapisuj
Del|Entf|Suppr|Supr|Del|Del
"{name}" could not be opened: {msg}|„{name}“ konnte nicht geöffnet werden: {msg}|Impossible d’ouvrir « {name} » : {msg}|No se pudo abrir «{name}»: {msg}|„{name}“ nelze otevřít: {msg}|Nie można otworzyć „{name}”: {msg}
1 page|1 Seite|1 page|1 página|1 stránka|1 strona
Accent colour|Akzentfarbe|Couleur d’accent|Color de acento|Barva zvýraznění|Kolor akcentu
Actual size|Originalgröße|Taille réelle|Tamaño real|Skutečná velikost|Rzeczywisty rozmiar
Add logo|Logo hinzufügen|Ajouter un logo|Añadir logo|Přidat logo|Dodaj logo
Add logo…|Logo hinzufügen…|Ajouter un logo…|Añadir logo…|Přidat logo…|Dodaj logo…
Amount|Betrag|Montant|Importe|Částka|Kwota
Cancel|Abbrechen|Annuler|Cancelar|Zrušit|Anuluj
Change colour|Farbe ändern|Changer la couleur|Cambiar color|Změnit barvu|Zmień kolor
Change font|Schrift ändern|Changer la police|Cambiar fuente|Změnit písmo|Zmień czcionkę
Change page size|Seitengröße ändern|Changer le format de page|Cambiar tamaño de página|Změnit velikost stránky|Zmień rozmiar strony
Change template|Vorlage ändern|Changer de modèle|Cambiar plantilla|Změnit šablonu|Zmień szablon
Change type|Typ ändern|Modifier le type|Cambiar tipo|Změnit typ|Zmień typ
Check|Prüfen|Vérifier|Comprobar|Ověřit|Sprawdź
Clear list|Liste leeren|Vider la liste|Vaciar la lista|Vymazat seznam|Wyczyść listę
Click|Klick|Clic|Clic|Kliknutí|Kliknięcie
Close|Schließen|Fermer|Cerrar|Zavřít|Zamknij
Compact|Kompakt|Compact|Compacta|Kompaktní|Kompaktowy
Contact person|Ansprechperson|Interlocuteur|Persona de contacto|Kontaktní osoba|Osoba kontaktowa
Create|Erstellen|Créer|Crear|Vytvořit|Utwórz
Customer|Kunde|Client|Cliente|Zákazník|Klient
Dark|Dunkel|Sombre|Oscuro|Tmavý|Ciemny
Dark mode|Dunkler Modus|Mode sombre|Modo oscuro|Tmavý režim|Tryb ciemny
Date|Datum|Date|Fecha|Datum|Data
Delete|Löschen|Supprimer|Eliminar|Smazat|Usuń
Description|Beschreibung|Description|Descripción|Popis|Opis
Design|Design|Design|Diseño|Vzhled|Wygląd
Do you want to save the changes to "{name}" before closing?|Möchtest du die Änderungen an „{name}“ vor dem Schließen speichern?|Voulez-vous enregistrer les modifications de « {name} » avant de fermer ?|¿Quieres guardar los cambios en «{name}» antes de cerrar?|Chcete před zavřením uložit změny v „{name}“?|Czy zapisać zmiany w „{name}” przed zamknięciem?
Document|Dokument|Document|Documento|Dokument|Dokument
Drag to reorder|Ziehen zum Umsortieren|Glisser pour réordonner|Arrastra para reordenar|Přetažením změníte pořadí|Przeciągnij, aby zmienić kolejność
Drop to open|Ablegen zum Öffnen|Déposer pour ouvrir|Suelta para abrir|Pusťte pro otevření|Upuść, aby otworzyć
Duplicate|Duplizieren|Dupliquer|Duplicar|Duplikovat|Duplikuj
E-mail|E-Mail|E-mail|Correo|E-mail|E-mail
Edit|Bearbeiten|Édition|Editar|Úpravy|Edycja
Edit text|Text bearbeiten|Modifier le texte|Editar texto|Upravit text|Edytuj tekst
Edit text on the page|Text auf der Seite bearbeiten|Modifier le texte sur la page|Editar el texto en la página|Upravit text na stránce|Edytuj tekst na stronie
Editing|Bearbeiten|Édition|Edición|Úpravy|Edycja
Elegant|Elegant|Élégant|Elegante|Elegantní|Elegancki
Empty|Leer|Vide|Vacío|Prázdné|Pusty
Enter|Eingabe|Entrée|Intro|Enter|Enter
Escape|Esc|Échap|Esc|Esc|Esc
Export|Exportieren|Exporter|Exportar|Exportovat|Eksportuj
File|Datei|Fichier|Archivo|Soubor|Plik
File name|Dateiname|Nom du fichier|Nombre de archivo|Název souboru|Nazwa pliku
Finish editing|Bearbeitung beenden|Terminer la modification|Terminar de editar|Dokončit úpravy|Zakończ edycję
Fit page|Ganze Seite|Page entière|Ajustar página|Celá stránka|Dopasuj stronę
Fit width|Seitenbreite|Pleine largeur|Ajustar al ancho|Na šířku|Dopasuj szerokość
Font|Schrift|Police|Fuente|Písmo|Czcionka
Font size|Schriftgröße|Taille de police|Tamaño de fuente|Velikost písma|Rozmiar czcionki
Format|Format|Format|Formato|Formát|Format
From|Von|De|De|Od|Od
Full screen|Vollbild|Plein écran|Pantalla completa|Celá obrazovka|Pełny ekran
Help|Hilfe|Aide|Ayuda|Nápověda|Pomoc
Imprint|Impressum|Mentions légales|Aviso legal|Tiráž|Nota prawna
Include editable data|Bearbeitbare Daten einbetten|Inclure les données modifiables|Incluir datos editables|Přiložit upravitelná data|Dołącz dane do edycji
Introduction|Einleitung|Introduction|Introducción|Úvod|Wstęp
Language|Sprache|Langue|Idioma|Jazyk|Język
Light|Hell|Clair|Claro|Světlý|Jasny
Light mode|Heller Modus|Mode clair|Modo claro|Světlý režim|Tryb jasny
Logo size|Logogröße|Taille du logo|Tamaño del logo|Velikost loga|Rozmiar logo
Menu|Menü|Menu|Menú|Nabídka|Menu
Minimal|Minimal|Minimal|Minimalista|Minimalistická|Minimalistyczny
Modern|Modern|Moderne|Moderna|Moderní|Nowoczesny
Move down|Nach unten|Descendre|Bajar|Posunout dolů|Przenieś w dół
Move up|Nach oben|Monter|Subir|Posunout nahoru|Przenieś w górę
New document|Neues Dokument|Nouveau document|Nuevo documento|Nový dokument|Nowy dokument
Next field|Nächstes Feld|Champ suivant|Campo siguiente|Další pole|Następne pole
Next page|Nächste Seite|Page suivante|Página siguiente|Další stránka|Następna strona
Offline · private|Offline · privat|Hors ligne · privé|Sin conexión · privado|Offline · soukromé|Offline · prywatnie
Open|Öffnen|Ouvrir|Abrir|Otevřít|Otwórz
Open a file…|Datei öffnen …|Ouvrir un fichier…|Abrir un archivo…|Otevřít soubor…|Otwórz plik…
Open recent|Zuletzt geöffnet|Ouvrir un document récent|Abrir reciente|Otevřít nedávné|Otwórz ostatnie
Open…|Öffnen…|Ouvrir…|Abrir…|Otevřít…|Otwórz…
Page size|Seitengröße|Taille de page|Tamaño de página|Velikost stránky|Rozmiar strony
Page {n} of {total}|Seite {n} von {total}|Page {n} sur {total}|Página {n} de {total}|Stránka {n} z {total}|Strona {n} z {total}
Phone|Telefon|Téléphone|Teléfono|Telefon|Telefon
Preview|Vorschau|Aperçu|Vista previa|Náhled|Podgląd
Preview: exactly what the PDF will look like|Vorschau: genau so sieht das PDF aus|Aperçu : exactement l’aspect du PDF|Vista previa: exactamente como se verá el PDF|Náhled: přesně takto bude PDF vypadat|Podgląd: dokładnie tak będzie wyglądał PDF
Previous field|Vorheriges Feld|Champ précédent|Campo anterior|Předchozí pole|Poprzednie pole
Previous page|Vorherige Seite|Page précédente|Página anterior|Předchozí stránka|Poprzednia strona
Print|Drucken|Imprimer|Imprimir|Tisk|Drukuj
Privacy|Datenschutz|Confidentialité|Privacidad|Ochrana soukromí|Prywatność
Properties panel|Eigenschaften|Panneau des propriétés|Panel de propiedades|Panel vlastností|Panel właściwości
Quantity|Menge|Quantité|Cantidad|Množství|Ilość
Recent documents|Zuletzt verwendet|Documents récents|Documentos recientes|Nedávné dokumenty|Ostatnie dokumenty
Redo|Wiederholen|Rétablir|Rehacer|Znovu|Ponów
Redo: {what}|Wiederholt: {what}|Rétabli : {what}|Rehecho: {what}|Znovu: {what}|Ponowiono: {what}
Remove|Entfernen|Retirer|Quitar|Odebrat|Usuń
Remove from list|Aus der Liste entfernen|Retirer de la liste|Quitar de la lista|Odebrat ze seznamu|Usuń z listy
Remove logo|Logo entfernen|Retirer le logo|Quitar logo|Odebrat logo|Usuń logo
Same as system|Wie das System|Comme le système|Igual que el sistema|Podle systému|Jak w systemie
Save|Speichern|Enregistrer|Guardar|Uložit|Zapisz
Save as|Speichern unter|Enregistrer sous|Guardar como|Uložit jako|Zapisz jako
Save as…|Speichern unter…|Enregistrer sous…|Guardar como…|Uložit jako…|Zapisz jako…
Save changes?|Änderungen speichern?|Enregistrer les modifications ?|¿Guardar los cambios?|Uložit změny?|Zapisać zmiany?
Saved|Gespeichert|Enregistré|Guardado|Uloženo|Zapisano
Saved as {name}|Gespeichert als {name}|Enregistré sous {name}|Guardado como {name}|Uloženo jako {name}|Zapisano jako {name}
Saving…|Wird gespeichert …|Enregistrement…|Guardando…|Ukládá se…|Zapisywanie…
Search|Suchen|Rechercher|Buscar|Hledat|Szukaj
Sidebar|Seitenleiste|Barre latérale|Barra lateral|Postranní panel|Panel boczny
Template|Vorlage|Modèle|Plantilla|Šablona|Szablon
Templates|Vorlagen|Modèles|Plantillas|Šablony|Szablony
Theme|Design|Thème|Tema|Motiv|Motyw
This file is no longer available. Open it again from your computer.|Diese Datei ist nicht mehr verfügbar. Öffne sie erneut von deinem Computer.|Ce fichier n’est plus disponible. Rouvrez-le depuis votre ordinateur.|Este archivo ya no está disponible. Vuelve a abrirlo desde tu equipo.|Tento soubor už není k dispozici. Otevřete ho znovu z počítače.|Ten plik nie jest już dostępny. Otwórz go ponownie z komputera.
This picture could not be read.|Dieses Bild konnte nicht gelesen werden.|Impossible de lire cette image.|No se pudo leer esta imagen.|Tento obrázek nelze přečíst.|Nie można odczytać tego obrazu.
To|Bis|À|A|Do|Do
US Letter|US Letter|US Letter|Carta (EE. UU.)|US Letter|US Letter
Undo|Rückgängig|Annuler|Deshacer|Zpět|Cofnij
Undo: {what}|Rückgängig: {what}|Annulé : {what}|Deshecho: {what}|Zpět: {what}|Cofnięto: {what}
View|Ansicht|Affichage|Ver|Zobrazení|Widok
Website|Website|Site web|Sitio web|Web|Strona WWW
With example content|Mit Beispielinhalt|Avec un exemple de contenu|Con contenido de ejemplo|S ukázkovým obsahem|Z przykładową treścią
Your files are processed on this computer and are never uploaded.|Deine Dateien werden auf diesem Computer verarbeitet und nie hochgeladen.|Vos fichiers sont traités sur cet ordinateur et ne sont jamais envoyés.|Tus archivos se procesan en este equipo y nunca se suben.|Vaše soubory se zpracovávají v tomto počítači a nikdy se nenahrávají.|Twoje pliki są przetwarzane na tym komputerze i nigdy nie są wysyłane.
Zoom|Zoom|Zoom|Zoom|Lupa|Powiększenie
Zoom in|Vergrößern|Zoom avant|Acercar|Přiblížit|Powiększ
Zoom out|Verkleinern|Zoom arrière|Alejar|Oddálit|Pomniejsz
{n} pages|{n} Seiten|{n} pages|{n} páginas|Stránky: {n}|Strony: {n}
Space|Leertaste|Espace|Espacio|Mezerník|Spacja
Home key|Pos1|Début|Inicio|Home|Home
End key|Ende|Fin|Fin|End|End
Ctrl|Strg|Ctrl|Ctrl|Ctrl|Ctrl
Shift|Umschalt|Maj|Mayús|Shift|Shift
OK|OK|OK|Aceptar|OK|OK
# Overview and payment reminders
Payment reminder|Zahlungserinnerung|Rappel de paiement|Recordatorio de pago|Upomínka platby|Przypomnienie o płatności
Write a payment reminder|Zahlungserinnerung schreiben|Rédiger un rappel de paiement|Escribir un recordatorio de pago|Napsat upomínku platby|Napisz przypomnienie o płatności
This invoice is settled. Nothing is open.|Diese Rechnung ist beglichen. Es ist nichts offen.|Cette facture est réglée. Il ne reste rien à payer.|Esta factura está saldada. No queda nada pendiente.|Tato faktura je vyrovnaná. Nic nezbývá zaplatit.|Ta faktura jest rozliczona. Nic nie pozostało do zapłaty.
Payment reminder created|Zahlungserinnerung erstellt|Rappel de paiement créé|Recordatorio de pago creado|Upomínka platby vytvořena|Utworzono przypomnienie o płatności
Reminder|Mahnstufe|Rappel|Recordatorio|Upomínka|Przypomnienie
First|Erste|Premier|Primero|První|Pierwsze
Second|Zweite|Deuxième|Segundo|Druhá|Drugie
Last|Letzte|Dernier|Último|Poslední|Ostatnie
Pay by|Zahlbar bis|À payer avant le|Pagar antes del|Zaplatit do|Zapłacić do
Unpaid invoice|Offene Rechnung|Facture impayée|Factura sin pagar|Neuhrazená faktura|Nieopłacona faktura
Add a reminder fee|Mahngebühr hinzufügen|Ajouter des frais de rappel|Añadir gastos de reclamación|Přidat poplatek za upomínku|Dodaj opłatę za wezwanie
The number of the unpaid invoice is missing.|Die Nummer der offenen Rechnung fehlt.|Le numéro de la facture impayée manque.|Falta el número de la factura sin pagar.|Chybí číslo neuhrazené faktury.|Brakuje numeru nieopłaconej faktury.
Open and paid invoices|Offene und bezahlte Rechnungen|Factures impayées et payées|Facturas pendientes y pagadas|Neuhrazené a uhrazené faktury|Nieopłacone i opłacone faktury
Open and paid invoices…|Offene und bezahlte Rechnungen…|Factures impayées et payées…|Facturas pendientes y pagadas…|Neuhrazené a uhrazené faktury…|Nieopłacone i opłacone faktury…
See who still has to pay and write reminders|Sieh, wer noch zahlen muss, und schreibe Mahnungen|Voir qui doit encore payer et rédiger des rappels|Mira quién falta por pagar y escribe recordatorios|Zjistěte, kdo ještě nezaplatil, a napište upomínky|Sprawdź, kto jeszcze nie zapłacił, i napisz przypomnienia
Unpaid|Offen|Impayé|Pendiente|Neuhrazeno|Nieopłacone
Overdue|Überfällig|En retard|Vencido|Po splatnosti|Po terminie
Paid|Bezahlt|Payé|Pagado|Uhrazeno|Opłacone
Cancelled|Storniert|Annulé|Anulado|Stornováno|Anulowane
Quotes|Angebote|Devis|Presupuestos|Nabídky|Oferty
All|Alle|Tout|Todo|Vše|Wszystkie
All years|Alle Jahre|Toutes les années|Todos los años|Všechny roky|Wszystkie lata
Year|Jahr|Année|Año|Rok|Rok
Payment received|Zahlung eingegangen|Paiement reçu|Pago recibido|Platba přijata|Otrzymano płatność
Payment received…|Zahlung eingegangen…|Paiement reçu…|Pago recibido…|Platba přijata…|Otrzymano płatność…
Undo the payment|Zahlung zurücknehmen|Annuler le paiement|Anular el pago|Vrátit platbu zpět|Cofnij płatność
Invoice {no}, open: {sum}|Rechnung {no}, offen: {sum}|Facture {no}, reste dû : {sum}|Factura {no}, pendiente: {sum}|Faktura {no}, zbývá uhradit: {sum}|Faktura {no}, do zapłaty: {sum}
Paid on|Bezahlt am|Payé le|Pagado el|Uhrazeno dne|Opłacono dnia
Remove from the overview|Aus der Übersicht entfernen|Retirer de la liste|Quitar de la lista|Odebrat z přehledu|Usuń z przeglądu
{no} removed from the overview|{no} aus der Übersicht entfernt|{no} retiré de la liste|{no} quitado de la lista|{no} odebráno z přehledu|Usunięto {no} z przeglądu
1 day late|1 Tag überfällig|1 jour de retard|1 día de retraso|1 den po splatnosti|1 dzień po terminie
{n} days late|{n} Tage überfällig|{n} jours de retard|{n} días de retraso|Dnů po splatnosti: {n}|Dni po terminie: {n}
Due {date}|Fällig {date}|Échéance {date}|Vence {date}|Splatnost {date}|Termin {date}
Valid until {date}|Gültig bis {date}|Valable jusqu’au {date}|Válido hasta {date}|Platí do {date}|Ważna do {date}
Reminder {n} on {date}|{n}. Mahnung am {date}|Rappel {n} le {date}|Recordatorio {n} el {date}|{n}. upomínka {date}|Przypomnienie {n}: {date}
{sum} open|{sum} offen|reste {sum}|{sum} pendiente|zbývá {sum}|pozostaje {sum}
More|Mehr|Plus|Más|Více|Więcej
More for {no}|Mehr zu {no}|Plus pour {no}|Más para {no}|Více k {no}|Więcej: {no}
Net|Netto|HT|Neto|Bez DPH|Netto
Total|Gesamt|Total|Total|Celkem|Razem
Nothing here.|Hier ist nichts.|Rien ici.|Aquí no hay nada.|Nic tu není.|Nic tu nie ma.
Your invoices appear here as soon as you save, export or print them. You then see what is still open and can write reminders.|Deine Rechnungen erscheinen hier, sobald du sie speicherst, exportierst oder druckst. Dann siehst du, was noch offen ist, und kannst Mahnungen schreiben.|Vos factures apparaissent ici dès que vous les enregistrez, exportez ou imprimez. Vous voyez alors ce qui reste dû et pouvez rédiger des rappels.|Tus facturas aparecen aquí en cuanto las guardas, exportas o imprimes. Así ves lo que queda por cobrar y puedes escribir recordatorios.|Vaše faktury se zde objeví, jakmile je uložíte, exportujete nebo vytisknete. Pak uvidíte, co ještě není uhrazeno, a můžete psát upomínky.|Twoje faktury pojawią się tutaj, gdy je zapiszesz, wyeksportujesz lub wydrukujesz. Zobaczysz wtedy, co jest nieopłacone, i napiszesz przypomnienia.
Status|Status|État|Estado|Stav|Status
Invoices|Rechnungen|Factures|Facturas|Faktury|Faktury
Export table (CSV)…|Tabelle exportieren (CSV)…|Exporter le tableau (CSV)…|Exportar tabla (CSV)…|Exportovat tabulku (CSV)…|Eksportuj tabelę (CSV)…
1 open invoice, {sum}|1 offene Rechnung, {sum}|1 facture impayée, {sum}|1 factura pendiente, {sum}|1 neuhrazená faktura, {sum}|1 nieopłacona faktura, {sum}
{n} open invoices, {sum}|{n} offene Rechnungen, {sum}|{n} factures impayées, {sum}|{n} facturas pendientes, {sum}|Neuhrazené faktury: {n}, {sum}|Nieopłacone faktury: {n}, {sum}
1 is overdue|1 ist überfällig|1 en retard|1 vencida|1 po splatnosti|1 po terminie
{n} are overdue|{n} sind überfällig|{n} en retard|{n} vencidas|Po splatnosti: {n}|Po terminie: {n}
Show|Anzeigen|Afficher|Mostrar|Zobrazit|Pokaż
Custom colour|Eigene Farbe|Couleur personnalisée|Color personalizado|Vlastní barva|Własny kolor
Logo|Logo|Logo|Logo|Logo|Logo
# Poland and Belgium
Enter the exchange rate, so that the VAT can be stated in {cur}.|Gib den Wechselkurs ein, damit die Umsatzsteuer in {cur} angegeben werden kann.|Saisissez le taux de change pour indiquer la TVA en {cur}.|Introduce el tipo de cambio para indicar el IVA en {cur}.|Zadejte směnný kurz, aby bylo možné uvést DPH v {cur}.|Podaj kurs waluty, aby można było wykazać VAT w {cur}.
KSeF is for companies in Poland. Your country is set to another one.|KSeF ist für Firmen in Polen. Bei dir ist ein anderes Land eingestellt.|KSeF est destiné aux entreprises en Pologne. Votre pays est différent.|KSeF es para empresas de Polonia. Tienes configurado otro país.|KSeF je pro firmy v Polsku. Vy máte nastavenou jinou zemi.|KSeF jest dla firm w Polsce. U Ciebie ustawiony jest inny kraj.
KSeF needs your NIP, ten digits with a correct check digit.|KSeF braucht deine NIP, zehn Ziffern mit richtiger Prüfziffer.|KSeF exige votre NIP : dix chiffres avec une clé de contrôle correcte.|KSeF necesita tu NIP: diez cifras con el dígito de control correcto.|KSeF vyžaduje vaše NIP, deset číslic se správnou kontrolní číslicí.|KSeF wymaga Twojego numeru NIP: dziesięć cyfr z poprawną cyfrą kontrolną.
The customer’s NIP is not valid.|Die NIP des Kunden ist ungültig.|Le NIP du client n’est pas valide.|El NIP del cliente no es válido.|NIP zákazníka není platné.|NIP nabywcy jest nieprawidłowy.
Without a NIP the customer does not receive the invoice in KSeF. That is fine for private customers.|Ohne NIP bekommt der Kunde die Rechnung nicht in KSeF. Bei Privatkunden ist das in Ordnung.|Sans NIP, le client ne reçoit pas la facture dans KSeF. C’est normal pour un particulier.|Sin NIP, el cliente no recibe la factura en KSeF. Para particulares es correcto.|Bez NIP zákazník fakturu v KSeF neobdrží. U soukromých osob je to v pořádku.|Bez numeru NIP nabywca nie otrzyma faktury w KSeF. W przypadku konsumentów to normalne.
KSeF has no VAT rate of {rate} %.|KSeF kennt keinen Steuersatz von {rate} %.|KSeF ne connaît pas de taux de TVA de {rate} %.|KSeF no admite un tipo de IVA del {rate} %.|KSeF nezná sazbu DPH {rate} %.|W KSeF nie ma stawki VAT {rate}%.
An item has a negative quantity. KSeF expects a credit note for that.|Eine Position hat eine negative Menge. KSeF erwartet dafür eine Rechnungskorrektur.|Une ligne a une quantité négative. KSeF attend un avoir dans ce cas.|Una línea tiene cantidad negativa. KSeF espera para eso una factura rectificativa.|Položka má záporné množství. KSeF pro to očekává dobropis.|Pozycja ma ujemną ilość. KSeF wymaga w takim przypadku faktury korygującej.
KSeF does not accept an invoice before its date.|KSeF nimmt eine Rechnung nicht vor ihrem Datum an.|KSeF n’accepte pas une facture avant sa date.|KSeF no acepta una factura antes de su fecha.|KSeF nepřijme fakturu před jejím datem.|KSeF nie przyjmie faktury z datą przyszłą.
KSeF needs the date of the invoice you correct.|KSeF braucht das Datum der Rechnung, die du korrigierst.|KSeF exige la date de la facture corrigée.|KSeF necesita la fecha de la factura que corriges.|KSeF vyžaduje datum opravované faktury.|KSeF wymaga daty korygowanej faktury.
Enter the KSeF number of the invoice you correct, unless it was issued outside KSeF.|Gib die KSeF-Nummer der korrigierten Rechnung ein, außer sie wurde außerhalb von KSeF ausgestellt.|Saisissez le numéro KSeF de la facture corrigée, sauf si elle a été émise hors de KSeF.|Introduce el número KSeF de la factura que corriges, salvo que se emitiera fuera de KSeF.|Zadejte číslo KSeF opravované faktury, pokud nebyla vystavena mimo KSeF.|Podaj numer KSeF korygowanej faktury, chyba że wystawiono ją poza KSeF.
The KSeF number of the corrected invoice is not valid.|Die KSeF-Nummer der korrigierten Rechnung ist ungültig.|Le numéro KSeF de la facture corrigée n’est pas valide.|El número KSeF de la factura corregida no es válido.|Číslo KSeF opravované faktury není platné.|Numer KSeF korygowanej faktury jest nieprawidłowy.
This Peppol format is for companies in Belgium. Your country is set to another one.|Dieses Peppol-Format ist für Firmen in Belgien. Bei dir ist ein anderes Land eingestellt.|Ce format Peppol est destiné aux entreprises en Belgique. Votre pays est différent.|Este formato Peppol es para empresas de Bélgica. Tienes configurado otro país.|Tento formát Peppol je pro firmy v Belgii. Vy máte nastavenou jinou zemi.|Ten format Peppol jest dla firm w Belgii. U Ciebie ustawiony jest inny kraj.
Peppol needs your VAT number, ten digits with correct check digits.|Peppol braucht deine USt-IdNr., zehn Ziffern mit richtigen Prüfziffern.|Peppol exige votre numéro de TVA : dix chiffres avec une clé de contrôle correcte.|Peppol necesita tu NIF-IVA: diez cifras con dígitos de control correctos.|Peppol vyžaduje vaše DIČ, deset číslic se správnými kontrolními číslicemi.|Peppol wymaga Twojego numeru VAT: dziesięć cyfr z poprawnymi cyframi kontrolnymi.
Your Peppol ID is not valid.|Deine Peppol-ID ist ungültig.|Votre identifiant Peppol n’est pas valide.|Tu ID de Peppol no es válido.|Vaše Peppol ID není platné.|Twój identyfikator Peppol jest nieprawidłowy.
Peppol needs the customer’s VAT number.|Peppol braucht die USt-IdNr. des Kunden.|Peppol exige le numéro de TVA du client.|Peppol necesita el NIF-IVA del cliente.|Peppol vyžaduje DIČ zákazníka.|Peppol wymaga numeru VAT nabywcy.
Enter the customer’s Peppol ID, for example 0208:0123456749.|Gib die Peppol-ID des Kunden ein, zum Beispiel 0208:0123456749.|Saisissez l’identifiant Peppol du client, par exemple 0208:0123456749.|Introduce el ID de Peppol del cliente, por ejemplo 0208:0123456749.|Zadejte Peppol ID zákazníka, například 0208:0123456749.|Podaj identyfikator Peppol nabywcy, na przykład 0208:0123456749.
The customer’s Peppol ID is not valid.|Die Peppol-ID des Kunden ist ungültig.|L’identifiant Peppol du client n’est pas valide.|El ID de Peppol del cliente no es válido.|Peppol ID zákazníka není platné.|Identyfikator Peppol nabywcy jest nieprawidłowy.
If the customer gave you an order number or a reference, enter it.|Wenn der Kunde dir eine Bestellnummer oder Referenz genannt hat, trage sie ein.|Si le client vous a donné un numéro de commande ou une référence, saisissez-le.|Si el cliente te dio un número de pedido o una referencia, introdúcelo.|Pokud vám zákazník sdělil číslo objednávky nebo referenci, zadejte je.|Jeśli nabywca podał numer zamówienia lub referencję, wpisz je.
Germany|Deutschland|Allemagne|Alemania|Německo|Niemcy
Poland|Polen|Pologne|Polonia|Polsko|Polska
Belgium|Belgien|Belgique|Bélgica|Belgie|Belgia
The national system of Poland. The app writes the XML file in structure FA(3); you add it in the free Aplikacja Podatnika KSeF, which sends it and gives you its KSeF number. Customers abroad and private customers also need the QR code from that app on the page.|Das staatliche System in Polen. Die App schreibt die XML-Datei in der Struktur FA(3); du lädst sie in die kostenlose Aplikacja Podatnika KSeF, die sie verschickt und dir die KSeF-Nummer gibt. Kunden im Ausland und Privatkunden brauchen auf der Seite auch den QR-Code aus dieser App.|Le système national de la Pologne. L’application écrit le fichier XML selon la structure FA(3) ; vous l’ajoutez dans l’Aplikacja Podatnika KSeF, gratuite, qui l’envoie et vous donne son numéro KSeF. Pour les clients à l’étranger et les particuliers, la page doit aussi porter le code QR fourni par cette application.|El sistema nacional de Polonia. La aplicación escribe el archivo XML con la estructura FA(3); tú lo cargas en la Aplikacja Podatnika KSeF, gratuita, que lo envía y te da su número KSeF. Los clientes en el extranjero y los particulares necesitan además en la página el código QR de esa aplicación.|Státní systém v Polsku. Aplikace zapíše soubor XML ve struktuře FA(3); vy jej vložíte do bezplatné Aplikacja Podatnika KSeF, která jej odešle a přidělí mu číslo KSeF. Zákazníci v zahraničí a soukromé osoby potřebují na stránce také QR kód z této aplikace.|Krajowy system w Polsce. Aplikacja zapisuje plik XML w strukturze FA(3); dodajesz go w bezpłatnej Aplikacji Podatnika KSeF, która go wysyła i podaje numer KSeF. Faktury dla nabywców zagranicznych i konsumentów muszą też zawierać kod QR z tej aplikacji.
A network that carries e-invoices between companies, required in Belgium. The app writes the XML file; an accounting program or a Peppol service delivers it.|Ein Netzwerk, das E-Rechnungen zwischen Firmen überträgt, in Belgien vorgeschrieben. Die App schreibt die XML-Datei; ein Buchhaltungsprogramm oder ein Peppol-Dienst stellt sie zu.|Un réseau qui transporte les factures électroniques entre entreprises, obligatoire en Belgique. L’application écrit le fichier XML ; un logiciel de comptabilité ou un service Peppol le transmet.|Una red que transporta facturas electrónicas entre empresas, obligatoria en Bélgica. La aplicación escribe el archivo XML; un programa de contabilidad o un servicio Peppol lo entrega.|Síť, která přenáší elektronické faktury mezi firmami, v Belgii povinná. Aplikace zapíše soubor XML; doručí jej účetní program nebo služba Peppol.|Sieć, która przesyła e-faktury między firmami, wymagana w Belgii. Aplikacja zapisuje plik XML; dostarcza go program księgowy lub usługa Peppol.
Businesses with more than 800,000 euros of turnover in 2026 send e-invoices to other German businesses for sales from 1 January 2027, all others from 1 January 2028.|Unternehmen mit mehr als 800.000 Euro Umsatz im Jahr 2026 schicken anderen deutschen Unternehmen für Umsätze ab dem 1. Januar 2027 E-Rechnungen, alle anderen ab dem 1. Januar 2028.|Les entreprises dont le chiffre d’affaires 2026 dépasse 800 000 euros envoient des factures électroniques aux autres entreprises allemandes pour les ventes à partir du 1er janvier 2027, toutes les autres à partir du 1er janvier 2028.|Las empresas con más de 800 000 euros de facturación en 2026 envían facturas electrónicas a otras empresas alemanas por las ventas desde el 1 de enero de 2027; las demás, desde el 1 de enero de 2028.|Firmy s obratem nad 800 000 eur v roce 2026 posílají jiným německým firmám elektronické faktury za plnění od 1. ledna 2027, všechny ostatní od 1. ledna 2028.|Firmy z obrotem powyżej 800 000 euro w 2026 roku wysyłają innym firmom w Niemczech e-faktury za sprzedaż od 1 stycznia 2027, wszystkie pozostałe od 1 stycznia 2028.
Since 1 January 2027 all businesses issue their invoices to other businesses in KSeF, including the smallest. Invoices to private customers are voluntary there.|Seit dem 1. Januar 2027 stellen alle Unternehmen, auch die kleinsten, Rechnungen an andere Unternehmen in KSeF aus. Für Rechnungen an Privatkunden ist das freiwillig.|Depuis le 1er janvier 2027, toutes les entreprises, même les plus petites, émettent leurs factures aux autres entreprises dans KSeF. Pour les particuliers, c’est facultatif.|Desde el 1 de enero de 2027 todas las empresas, también las más pequeñas, emiten en KSeF sus facturas a otras empresas. Para particulares es voluntario.|Od 1. ledna 2027 vystavují všechny firmy, i ty nejmenší, faktury jiným firmám v KSeF. U soukromých osob je to dobrovolné.|Od 1 stycznia 2027 wszystkie firmy, także najmniejsze, wystawiają faktury dla innych firm w KSeF. Faktury dla konsumentów są tam dobrowolne.
Since 1 January 2026 companies registered for VAT send e-invoices to each other, usually through Peppol. A PDF alone is not enough.|Seit dem 1. Januar 2026 schicken sich umsatzsteuerlich registrierte Firmen E-Rechnungen, in der Regel über Peppol. Ein PDF allein reicht nicht.|Depuis le 1er janvier 2026, les entreprises assujetties à la TVA s’envoient des factures électroniques, en général via Peppol. Un PDF seul ne suffit pas.|Desde el 1 de enero de 2026 las empresas registradas a efectos del IVA se envían facturas electrónicas, normalmente por Peppol. Un PDF solo no basta.|Od 1. ledna 2026 si firmy registrované k DPH posílají elektronické faktury, zpravidla přes Peppol. Samotné PDF nestačí.|Od 1 stycznia 2026 firmy zarejestrowane do VAT wysyłają sobie e-faktury, zwykle przez Peppol. Sam plik PDF nie wystarcza.
As of January 2027, without guarantee. Ask your tax adviser if in doubt.|Stand Januar 2027, ohne Gewähr. Frag im Zweifel deine Steuerberatung.|État en janvier 2027, sans garantie. En cas de doute, demandez à votre conseiller fiscal.|Situación en enero de 2027, sin garantía. En caso de duda, consulta a tu asesor fiscal.|Stav k lednu 2027, bez záruky. V případě pochybností se zeptejte daňového poradce.|Stan na styczeń 2027, bez gwarancji. W razie wątpliwości zapytaj doradcę podatkowego.
Invoices, quotes and credit notes as PDF, ZUGFeRD, XRechnung, KSeF and Peppol files. Everything runs in your browser; nothing is uploaded.|Rechnungen, Angebote und Rechnungskorrekturen als PDF, ZUGFeRD, XRechnung, KSeF- und Peppol-Datei. Alles läuft in deinem Browser; nichts wird hochgeladen.|Factures, devis et avoirs en PDF, ZUGFeRD, XRechnung, KSeF et Peppol. Tout fonctionne dans votre navigateur ; rien n’est envoyé.|Facturas, presupuestos y facturas rectificativas en PDF, ZUGFeRD, XRechnung, KSeF y Peppol. Todo funciona en tu navegador; no se sube nada.|Faktury, nabídky a dobropisy jako PDF, ZUGFeRD, XRechnung, KSeF a Peppol. Vše běží ve vašem prohlížeči; nic se nenahrává.|Faktury, oferty i korekty jako PDF, ZUGFeRD, XRechnung, KSeF i Peppol. Wszystko działa w przeglądarce; nic nie jest wysyłane.
KSeF invoice (Poland)|KSeF-Rechnung (Polen)|Facture KSeF (Pologne)|Factura KSeF (Polonia)|Faktura KSeF (Polsko)|Faktura KSeF (Polska)
FA(3) file for the national system|FA(3)-Datei für das staatliche System|Fichier FA(3) pour le système national|Archivo FA(3) para el sistema nacional|Soubor FA(3) pro státní systém|Plik FA(3) do systemu krajowego
Peppol invoice (Belgium)|Peppol-Rechnung (Belgien)|Facture Peppol (Belgique)|Factura Peppol (Bélgica)|Faktura Peppol (Belgie)|Faktura Peppol (Belgia)
For companies in Belgium|Für Firmen in Belgien|Pour les entreprises en Belgique|Para empresas de Bélgica|Pro firmy v Belgii|Dla firm w Belgii
Show XRechnung, ZUGFeRD, Peppol and KSeF files as a page|XRechnung-, ZUGFeRD-, Peppol- und KSeF-Dateien als Seite anzeigen|Afficher les fichiers XRechnung, ZUGFeRD, Peppol et KSeF sous forme de page|Mostrar archivos XRechnung, ZUGFeRD, Peppol y KSeF como página|Zobrazit soubory XRechnung, ZUGFeRD, Peppol a KSeF jako stránku|Pokaż pliki XRechnung, ZUGFeRD, Peppol i KSeF jako stronę
E-invoice (KSeF, XML)…|E-Rechnung (KSeF, XML)…|Facture électronique (KSeF, XML)…|Factura electrónica (KSeF, XML)…|Elektronická faktura (KSeF, XML)…|E-faktura (KSeF, XML)…
E-invoice (Peppol, XML)…|E-Rechnung (Peppol, XML)…|Facture électronique (Peppol, XML)…|Factura electrónica (Peppol, XML)…|Elektronická faktura (Peppol, XML)…|E-faktura (Peppol, XML)…
XML file for the national system in Poland, structure FA(3).|XML-Datei für das staatliche System in Polen, Struktur FA(3).|Fichier XML pour le système national polonais, structure FA(3).|Archivo XML para el sistema nacional de Polonia, estructura FA(3).|Soubor XML pro státní systém v Polsku, struktura FA(3).|Plik XML do systemu krajowego w Polsce, struktura FA(3).
XML file for companies in Belgium, Peppol BIS Billing 3.0.|XML-Datei für Firmen in Belgien, Peppol BIS Billing 3.0.|Fichier XML pour les entreprises en Belgique, Peppol BIS Billing 3.0.|Archivo XML para empresas de Bélgica, Peppol BIS Billing 3.0.|Soubor XML pro firmy v Belgii, Peppol BIS Billing 3.0.|Plik XML dla firm w Belgii, Peppol BIS Billing 3.0.
This file is not sent yet. Sign in to the free Aplikacja Podatnika KSeF (ap.ksef.mf.gov.pl), choose “Wczytaj fakturę” and add it. Then enter the KSeF number you get in the panel under “E-invoice”.|Diese Datei ist noch nicht verschickt. Melde dich bei der kostenlosen Aplikacja Podatnika KSeF an (ap.ksef.mf.gov.pl), wähle „Wczytaj fakturę“ und füge sie hinzu. Trage danach die KSeF-Nummer, die du bekommst, rechts unter „E-Rechnung“ ein.|Ce fichier n’est pas encore envoyé. Connectez-vous à l’Aplikacja Podatnika KSeF, gratuite (ap.ksef.mf.gov.pl), choisissez « Wczytaj fakturę » et ajoutez-le. Saisissez ensuite le numéro KSeF obtenu dans le panneau, sous « Facture électronique ».|Este archivo aún no se ha enviado. Entra en la Aplikacja Podatnika KSeF, gratuita (ap.ksef.mf.gov.pl), elige «Wczytaj fakturę» y añádelo. Después escribe el número KSeF que recibas en el panel, en «Factura electrónica».|Tento soubor ještě není odeslaný. Přihlaste se do bezplatné Aplikacja Podatnika KSeF (ap.ksef.mf.gov.pl), zvolte „Wczytaj fakturę“ a vložte jej. Přidělené číslo KSeF pak zadejte v panelu v části „Elektronická faktura“.|Ten plik nie został jeszcze wysłany. Zaloguj się do bezpłatnej Aplikacji Podatnika KSeF (ap.ksef.mf.gov.pl), wybierz „Wczytaj fakturę” i dodaj plik. Otrzymany numer KSeF wpisz potem w panelu w części „E-faktura”.
This file is not sent yet. Add it to your accounting program or to a Peppol service, which delivers it to your customer. An e-mail is enough only if your customer agrees.|Diese Datei ist noch nicht verschickt. Füge sie in dein Buchhaltungsprogramm oder einen Peppol-Dienst ein, der sie deinem Kunden zustellt. Eine E-Mail reicht nur, wenn dein Kunde zustimmt.|Ce fichier n’est pas encore envoyé. Ajoutez-le dans votre logiciel de comptabilité ou un service Peppol, qui le transmet à votre client. Un e-mail ne suffit que si votre client est d’accord.|Este archivo aún no se ha enviado. Añádelo a tu programa de contabilidad o a un servicio Peppol, que lo entrega a tu cliente. Un correo solo basta si tu cliente está de acuerdo.|Tento soubor ještě není odeslaný. Vložte jej do účetního programu nebo do služby Peppol, která jej zákazníkovi doručí. E-mail stačí jen tehdy, když zákazník souhlasí.|Ten plik nie został jeszcze wysłany. Dodaj go do programu księgowego lub usługi Peppol, która dostarczy go nabywcy. E-mail wystarczy tylko za zgodą nabywcy.
Attach the page as PDF|Seite als PDF anhängen|Joindre la page en PDF|Adjuntar la página como PDF|Připojit stránku jako PDF|Dołącz stronę jako PDF
Small business|Kleinunternehmen|Petite entreprise|Pequeña empresa|Malý podnik|Mała firma (zwolnienie)
In Poland this is the NIP, ten digits.|In Polen ist das die NIP, zehn Ziffern.|En Pologne, c’est le NIP, dix chiffres.|En Polonia es el NIP, diez cifras.|V Polsku je to NIP, deset číslic.|W Polsce to NIP, dziesięć cyfr.
In Belgium this is the enterprise number, for example BE 0123.456.749.|In Belgien ist das die Unternehmensnummer, zum Beispiel BE 0123.456.749.|En Belgique, c’est le numéro d’entreprise, par exemple BE 0123.456.749.|En Bélgica es el número de empresa, por ejemplo BE 0123.456.749.|V Belgii je to číslo podniku, například BE 0123.456.749.|W Belgii to numer przedsiębiorstwa, na przykład BE 0123.456.749.
Exchange rate to PLN|Wechselkurs in PLN|Taux de change en PLN|Tipo de cambio a PLN|Směnný kurz na PLN|Kurs waluty do PLN
Exchange rate to EUR|Wechselkurs in EUR|Taux de change en EUR|Tipo de cambio a EUR|Směnný kurz na EUR|Kurs waluty do EUR
Average rate of the NBP from the last working day before the tax point or the invoice date.|Mittelkurs der NBP vom letzten Werktag vor dem Steuerzeitpunkt oder dem Rechnungsdatum.|Cours moyen de la NBP du dernier jour ouvré avant le fait générateur ou la date de facture.|Tipo medio del NBP del último día hábil anterior al devengo o a la fecha de la factura.|Střední kurz NBP z posledního pracovního dne před vznikem daňové povinnosti nebo datem faktury.|Kurs średni NBP z ostatniego dnia roboczego przed powstaniem obowiązku podatkowego lub datą wystawienia faktury.
The VAT also has to be stated in euros.|Die Umsatzsteuer muss auch in Euro angegeben sein.|La TVA doit aussi être indiquée en euros.|El IVA también debe indicarse en euros.|DPH musí být uvedena také v eurech.|VAT trzeba podać także w euro.
Your Peppol ID|Deine Peppol-ID|Votre identifiant Peppol|Tu ID de Peppol|Vaše Peppol ID|Twój identyfikator Peppol
The customer’s Peppol ID|Peppol-ID des Kunden|Identifiant Peppol du client|ID de Peppol del cliente|Peppol ID zákazníka|Identyfikator Peppol nabywcy
In Belgium the ID follows from the VAT number. Enter one only if it differs.|In Belgien ergibt sich die ID aus der USt-IdNr. Trage nur eine ein, wenn sie abweicht.|En Belgique, l’identifiant découle du numéro de TVA. N’en saisissez un que s’il diffère.|En Bélgica, el ID se deriva del NIF-IVA. Introduce uno solo si es distinto.|V Belgii se ID odvozuje z DIČ. Zadejte je, jen pokud se liší.|W Belgii identyfikator wynika z numeru VAT. Wpisz go tylko wtedy, gdy jest inny.
KSeF number|KSeF-Nummer|Numéro KSeF|Número KSeF|Číslo KSeF|Numer KSeF
KSeF number of the corrected invoice|KSeF-Nummer der korrigierten Rechnung|Numéro KSeF de la facture corrigée|Número KSeF de la factura corregida|Číslo KSeF opravované faktury|Numer KSeF korygowanej faktury
You get it once the file is in KSeF. It is printed on the page and carried over to a credit note.|Du bekommst sie, sobald die Datei in KSeF ist. Sie steht dann auf der Seite und wird in eine Rechnungskorrektur übernommen.|Vous l’obtenez dès que le fichier est dans KSeF. Il est imprimé sur la page et repris dans un avoir.|Lo recibes cuando el archivo está en KSeF. Se imprime en la página y pasa a una factura rectificativa.|Dostanete jej, jakmile je soubor v KSeF. Vytiskne se na stránku a převezme se do dobropisu.|Otrzymasz go, gdy plik znajdzie się w KSeF. Jest drukowany na stronie i przenoszony do korekty.
Split payment (mechanizm podzielonej płatności)|Geteilte Zahlung (mechanizm podzielonej płatności)|Paiement scindé (mechanizm podzielonej płatności)|Pago dividido (mechanizm podzielonej płatności)|Dělená platba (mechanizm podzielonej płatności)|Mechanizm podzielonej płatności
Needed above 15,000 zloty for goods and services of annex 15 of the Polish VAT act.|Nötig über 15.000 Złoty bei Waren und Leistungen aus Anhang 15 des polnischen Umsatzsteuergesetzes.|Requis au-delà de 15 000 zlotys pour les biens et services de l’annexe 15 de la loi polonaise sur la TVA.|Obligatorio a partir de 15 000 eslotis para bienes y servicios del anexo 15 de la ley polaca del IVA.|Povinné nad 15 000 zlotých u zboží a služeb z přílohy 15 polského zákona o DPH.|Wymagany powyżej 15 000 zł dla towarów i usług z załącznika nr 15 do ustawy o VAT.
Cash accounting (metoda kasowa)|Ist-Versteuerung (metoda kasowa)|TVA sur les encaissements (metoda kasowa)|Criterio de caja (metoda kasowa)|DPH z přijatých plateb (metoda kasowa)|Metoda kasowa
For KSeF|Für KSeF|Pour KSeF|Para KSeF|Pro KSeF|Do KSeF
The national system for invoices in Poland.|Das staatliche System für Rechnungen in Polen.|Le système national de facturation en Pologne.|El sistema nacional de facturas de Polonia.|Státní systém pro faktury v Polsku.|Krajowy system faktur w Polsce.
For Peppol|Für Peppol|Pour Peppol|Para Peppol|Pro Peppol|Do Peppol
The network that carries invoices between companies in Belgium.|Das Netzwerk, das Rechnungen zwischen Firmen in Belgien überträgt.|Le réseau qui transporte les factures entre entreprises en Belgique.|La red que transporta facturas entre empresas en Bélgica.|Síť, která přenáší faktury mezi firmami v Belgii.|Sieć, która przesyła faktury między firmami w Belgii.
# Repeating invoices
Repeating invoices|Wiederkehrende Rechnungen|Factures récurrentes|Facturas periódicas|Opakované faktury|Faktury cykliczne
Repeating invoices…|Wiederkehrende Rechnungen…|Factures récurrentes…|Facturas periódicas…|Opakované faktury…|Faktury cykliczne…
Repeating invoice|Wiederkehrende Rechnung|Facture récurrente|Factura periódica|Opakovaná faktura|Faktura cykliczna
Every month or year with a new number and date|Jeden Monat oder jedes Jahr mit neuer Nummer und neuem Datum|Chaque mois ou chaque année, avec un nouveau numéro et une nouvelle date|Cada mes o año con número y fecha nuevos|Každý měsíc nebo rok s novým číslem a datem|Co miesiąc lub co rok z nowym numerem i datą
Repeat this invoice…|Diese Rechnung wiederholen…|Répéter cette facture…|Repetir esta factura…|Opakovat tuto fakturu…|Powtarzaj tę fakturę…
Repeat invoice|Rechnung wiederholen|Répéter la facture|Repetir factura|Opakovat fakturu|Powtarzaj fakturę
Repeat every|Wiederholen alle|Répéter tous les|Repetir cada|Opakovat každé|Powtarzaj co
Weeks|Wochen|Semaines|Semanas|Týdny|Tygodnie
Months|Monate|Mois|Meses|Měsíce|Miesiące
Years|Jahre|Ans|Años|Roky|Lata
Unit of time|Zeiteinheit|Unité de temps|Unidad de tiempo|Jednotka času|Jednostka czasu
Next invoice on|Nächste Rechnung am|Prochaine facture le|Próxima factura el|Další faktura dne|Następna faktura dnia
Ends|Endet|Fin|Termina|Končí|Koniec
Never|Nie|Jamais|Nunca|Nikdy|Nigdy
On a date|An einem Datum|À une date|En una fecha|K datu|W określonym dniu
After a number of invoices|Nach einer Anzahl Rechnungen|Après un nombre de factures|Tras un número de facturas|Po počtu faktur|Po określonej liczbie faktur
Last day|Letzter Tag|Dernier jour|Último día|Poslední den|Ostatni dzień
Number of invoices|Anzahl der Rechnungen|Nombre de factures|Número de facturas|Počet faktur|Liczba faktur
Move months and dates in the texts on|Monate und Daten in den Texten weiterzählen|Avancer les mois et les dates dans les textes|Avanzar los meses y las fechas en los textos|Posouvat měsíce a data v textech|Przesuwaj miesiące i daty w tekstach
This invoice is the pattern for the next ones. Each gets a new number, and you check it before it goes out.|Diese Rechnung ist die Vorlage für die nächsten. Jede bekommt eine neue Nummer, und du prüfst sie, bevor sie rausgeht.|Cette facture sert de modèle aux suivantes. Chacune reçoit un nouveau numéro et vous la vérifiez avant l’envoi.|Esta factura es el modelo de las siguientes. Cada una recibe un número nuevo y tú la revisas antes de enviarla.|Tato faktura je vzorem pro další. Každá dostane nové číslo a před odesláním ji zkontrolujete.|Ta faktura jest wzorem dla następnych. Każda dostaje nowy numer, a Ty sprawdzasz ją przed wysłaniem.
To change items or prices, open the newest invoice of this series, edit it and choose “Repeat this invoice…” again.|Um Positionen oder Preise zu ändern, öffne die neueste Rechnung dieser Reihe, bearbeite sie und wähle noch einmal „Diese Rechnung wiederholen…“.|Pour changer les lignes ou les prix, ouvrez la facture la plus récente de cette série, modifiez-la et choisissez à nouveau « Répéter cette facture… ».|Para cambiar líneas o precios, abre la factura más reciente de esta serie, edítala y elige de nuevo «Repetir esta factura…».|Chcete-li změnit položky nebo ceny, otevřete nejnovější fakturu této řady, upravte ji a znovu zvolte „Opakovat tuto fakturu…“.|Aby zmienić pozycje lub ceny, otwórz najnowszą fakturę z tej serii, zmień ją i ponownie wybierz „Powtarzaj tę fakturę…”.
Next dates|Nächste Termine|Prochaines dates|Próximas fechas|Další termíny|Najbliższe terminy
Moves on in the text|Im Text ändert sich|Change dans le texte|Cambia en el texto|V textu se změní|W tekście zmieni się
No month or date found in the texts. Write one into an item, for example “{text}”, and it moves on by itself.|In den Texten steht kein Monat oder Datum. Schreib zum Beispiel „{text}“ in eine Position, dann zählt es von selbst weiter.|Aucun mois ni date dans les textes. Écrivez-en un dans une ligne, par exemple « {text} », et il avancera tout seul.|No hay ningún mes ni fecha en los textos. Escribe uno en una línea, por ejemplo «{text}», y avanzará solo.|V textech není žádný měsíc ani datum. Napište jej do položky, například „{text}“, a bude se posouvat sám.|W tekstach nie ma miesiąca ani daty. Wpisz je w pozycji, na przykład „{text}”, a będą przesuwać się same.
Enter the date of the next invoice.|Gib das Datum der nächsten Rechnung ein.|Saisissez la date de la prochaine facture.|Introduce la fecha de la próxima factura.|Zadejte datum další faktury.|Podaj datę następnej faktury.
Enter the last day.|Gib den letzten Tag ein.|Saisissez le dernier jour.|Introduce el último día.|Zadejte poslední den.|Podaj ostatni dzień.
The last day is before the next invoice.|Der letzte Tag liegt vor der nächsten Rechnung.|Le dernier jour précède la prochaine facture.|El último día es anterior a la próxima factura.|Poslední den je před další fakturou.|Ostatni dzień wypada przed następną fakturą.
This browser could not store the repeating invoice. Free some space or leave private browsing, then try again.|Dieser Browser konnte die wiederkehrende Rechnung nicht speichern. Schaffe Platz oder verlasse den privaten Modus und versuche es noch einmal.|Ce navigateur n’a pas pu enregistrer la facture récurrente. Libérez de l’espace ou quittez la navigation privée, puis réessayez.|Este navegador no pudo guardar la factura periódica. Libera espacio o sal del modo privado e inténtalo de nuevo.|Tento prohlížeč nemohl opakovanou fakturu uložit. Uvolněte místo nebo opusťte anonymní režim a zkuste to znovu.|Ta przeglądarka nie mogła zapisać faktury cyklicznej. Zwolnij miejsce lub wyjdź z trybu prywatnego i spróbuj ponownie.
Saved. The next invoice is due on {date}.|Gespeichert. Die nächste Rechnung kommt am {date}.|Enregistré. La prochaine facture est prévue le {date}.|Guardado. La próxima factura toca el {date}.|Uloženo. Další faktura je na řadě {date}.|Zapisano. Następna faktura: {date}.
The pattern of this repeating invoice is missing. Set it up again from an invoice.|Die Vorlage dieser wiederkehrenden Rechnung fehlt. Richte sie aus einer Rechnung neu ein.|Le modèle de cette facture récurrente manque. Recréez-la à partir d’une facture.|Falta el modelo de esta factura periódica. Vuelve a crearla desde una factura.|Vzor této opakované faktury chybí. Nastavte ji znovu z některé faktury.|Brakuje wzoru tej faktury cyklicznej. Ustaw ją ponownie na podstawie faktury.
Invoice created. Check it, then save or export it.|Rechnung erstellt. Prüfe sie, dann speichere oder exportiere sie.|Facture créée. Vérifiez-la, puis enregistrez-la ou exportez-la.|Factura creada. Revísala y luego guárdala o expórtala.|Faktura vytvořena. Zkontrolujte ji a pak uložte nebo exportujte.|Utworzono fakturę. Sprawdź ją, a potem zapisz lub wyeksportuj.
{n} invoices created. Check them, then save or export them.|{n} Rechnungen erstellt. Prüfe sie, dann speichere oder exportiere sie.|{n} factures créées. Vérifiez-les, puis enregistrez-les ou exportez-les.|{n} facturas creadas. Revísalas y luego guárdalas o expórtalas.|Vytvořené faktury: {n}. Zkontrolujte je a pak uložte nebo exportujte.|Utworzone faktury: {n}. Sprawdź je, a potem zapisz lub wyeksportuj.
Every week|Jede Woche|Chaque semaine|Cada semana|Každý týden|Co tydzień
Every {n} weeks|Alle {n} Wochen|Toutes les {n} semaines|Cada {n} semanas|Interval v týdnech: {n}|Co {n} tyg.
Every month|Jeden Monat|Chaque mois|Cada mes|Každý měsíc|Co miesiąc
Every {n} months|Alle {n} Monate|Tous les {n} mois|Cada {n} meses|Interval v měsících: {n}|Co {n} mies.
Every year|Jedes Jahr|Chaque année|Cada año|Každý rok|Co rok
Every {n} years|Alle {n} Jahre|Tous les {n} ans|Cada {n} años|Interval v letech: {n}|Co {n} lat(a)
Invoice for {name}|Rechnung an {name}|Facture pour {name}|Factura para {name}|Faktura pro {name}|Faktura dla {name}
Create it in Invoice Studio under “Repeating invoices”:|Erstelle sie in Invoice Studio unter „Wiederkehrende Rechnungen“:|Créez-la dans Invoice Studio sous « Factures récurrentes » :|Créala en Invoice Studio, en «Facturas periódicas»:|Vytvořte ji v Invoice Studiu v části „Opakované faktury“:|Utwórz ją w Invoice Studio w części „Faktury cykliczne”:
Continue|Fortsetzen|Reprendre|Reanudar|Pokračovat|Wznów
Pause|Pausieren|Mettre en pause|Pausar|Pozastavit|Wstrzymaj
Skip the next one|Die nächste auslassen|Sauter la prochaine|Omitir la próxima|Vynechat další|Pomiń następną
Add to your calendar…|In deinen Kalender eintragen…|Ajouter à votre calendrier…|Añadir a tu calendario…|Přidat do kalendáře…|Dodaj do kalendarza…
Repeating invoice deleted|Wiederkehrende Rechnung gelöscht|Facture récurrente supprimée|Factura periódica eliminada|Opakovaná faktura smazána|Usunięto fakturę cykliczną
Finished|Beendet|Terminée|Terminada|Ukončeno|Zakończona
Paused|Pausiert|En pause|En pausa|Pozastaveno|Wstrzymana
Due|Fällig|À créer|Pendiente|Na řadě|Do wystawienia
Active|Aktiv|Active|Activa|Aktivní|Aktywna
{n} invoices, since {date}|{n} Rechnungen, seit {date}|{n} factures, depuis le {date}|{n} facturas, desde el {date}|Faktury: {n}, od {date}|Faktury: {n}, od {date}
Next on {date}|Nächste am {date}|Prochaine le {date}|Próxima el {date}|Další {date}|Następna {date}
{n} left|noch {n}|{n} restantes|quedan {n}|zbývá {n}|pozostało {n}
until {date}|bis {date}|jusqu’au {date}|hasta el {date}|do {date}|do {date}
Create {n}|{n} erstellen|Créer {n}|Crear {n}|Vytvořit {n}|Utwórz {n}
Create now|Jetzt erstellen|Créer maintenant|Crear ahora|Vytvořit nyní|Utwórz teraz
Create the next invoice for {name}|Nächste Rechnung für {name} erstellen|Créer la prochaine facture pour {name}|Crear la próxima factura para {name}|Vytvořit další fakturu pro {name}|Utwórz następną fakturę dla {name}
Create all {n} due invoices|Alle {n} fälligen Rechnungen erstellen|Créer les {n} factures à émettre|Crear las {n} facturas pendientes|Vytvořit všechny faktury na řadě ({n})|Utwórz wszystkie należne faktury ({n})
Rent, maintenance, subscriptions: write the invoice once, then choose “Repeat this invoice…” in the Document menu. When the next one is due, it is ready with a new number and date.|Miete, Wartung, Abos: Schreib die Rechnung einmal und wähle dann im Menü Dokument „Diese Rechnung wiederholen…“. Wenn die nächste fällig ist, steht sie mit neuer Nummer und neuem Datum bereit.|Loyer, maintenance, abonnements : rédigez la facture une fois, puis choisissez « Répéter cette facture… » dans le menu Document. Quand vient la suivante, elle est prête avec un nouveau numéro et une nouvelle date.|Alquiler, mantenimiento, suscripciones: escribe la factura una vez y elige «Repetir esta factura…» en el menú Documento. Cuando toque la siguiente, estará lista con número y fecha nuevos.|Nájem, údržba, předplatné: napište fakturu jednou a v nabídce Dokument zvolte „Opakovat tuto fakturu…“. Až přijde čas na další, bude připravena s novým číslem a datem.|Czynsz, serwis, abonamenty: napisz fakturę raz, a potem w menu Dokument wybierz „Powtarzaj tę fakturę…”. Gdy przyjdzie czas na następną, będzie gotowa z nowym numerem i datą.
The app reminds you when you open it; it cannot send invoices by itself. Add a date to your calendar if you want a reminder there. Saved only in this browser, so keep a backup.|Die App erinnert dich, wenn du sie öffnest; sie kann Rechnungen nicht selbst verschicken. Trage einen Termin in deinen Kalender ein, wenn du dort erinnert werden willst. Nur in diesem Browser gespeichert, mach also eine Sicherung.|L’application vous le rappelle quand vous l’ouvrez ; elle ne peut pas envoyer de factures elle-même. Ajoutez une date à votre calendrier pour y recevoir un rappel. Enregistré uniquement dans ce navigateur : gardez une sauvegarde.|La aplicación te avisa cuando la abres; no puede enviar facturas por sí sola. Añade una fecha a tu calendario si quieres un aviso allí. Solo se guarda en este navegador, así que haz una copia de seguridad.|Aplikace vás upozorní, když ji otevřete; sama faktury neodesílá. Chcete-li připomínku v kalendáři, přidejte si tam termín. Uloženo jen v tomto prohlížeči, proto si zálohujte.|Aplikacja przypomina, gdy ją otworzysz; sama nie wysyła faktur. Dodaj termin do kalendarza, jeśli chcesz tam przypomnienie. Zapisane tylko w tej przeglądarce, więc rób kopię zapasową.
1 repeating invoice is due|1 wiederkehrende Rechnung ist fällig|1 facture récurrente à créer|1 factura periódica pendiente|1 opakovaná faktura je na řadě|1 faktura cykliczna do wystawienia
{n} repeating invoices are due|{n} wiederkehrende Rechnungen sind fällig|{n} factures récurrentes à créer|{n} facturas periódicas pendientes|Opakované faktury na řadě: {n}|Faktury cykliczne do wystawienia: {n}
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
    lines = [f"// Invoice Studio · {lang} (generated by tests/i18n_src.py)", "export default {"]
    lines += [f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v[i], ensure_ascii=False)}," for k, v in S.items()]
    (ROOT / "js" / f"i18n-{lang}.js").write_text("\n".join([*lines, "};"]) + "\n", encoding="utf-8")
print(len(S), "strings x", len(LANGS), "languages")
