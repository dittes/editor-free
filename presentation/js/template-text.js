// template-text.js
// The sample text of the templates in the other five languages.
// One line per text: English = German | French | Spanish | Czech | Polish.
// Amounts and months are written the way the language does it, without a line here.

import { LANG } from '../../shared/i18n.js';

const COLUMNS = ['de', 'fr', 'es', 'cs', 'pl'];

const TEXT = `
Energy dashboards for small businesses · Seed round 2027 = Energie-Dashboards für kleine Unternehmen · Seed-Runde 2027 | Suivi de l’énergie pour les petites entreprises · Levée d’amorçage 2027 | Control de energía para pequeñas empresas · Ronda semilla 2027 | Přehled o energii pro malé firmy · Seed kolo 2027 | Kontrola energii dla małych firm · Runda seed 2027
Open with the one-line pitch. Keep it under 15 seconds. = Mit dem Pitch in einem Satz beginnen. Unter 15 Sekunden bleiben. | Commencez par le pitch en une phrase. Moins de 15 secondes. | Empieza con el pitch en una frase. Menos de 15 segundos. | Začněte jednou větou. Do 15 sekund. | Zacznij od jednego zdania. Poniżej 15 sekund.
The problem = Das Problem | Le problème | El problema | Problém | Problem
is what small businesses overpay on energy. = zahlen kleine Unternehmen zu viel für Energie. | de trop payés par les petites entreprises pour l’énergie. | pagan de más las pequeñas empresas por la energía. | přeplácejí malé firmy za energii. | tyle za dużo płacą małe firmy za energię.
Too late = Zu spät | Trop tard | Demasiado tarde | Příliš pozdě | Za późno
Bills arrive monthly, long after the waste happened. = Rechnungen kommen monatlich, lange nach der Verschwendung. | Les factures arrivent chaque mois, bien après le gaspillage. | Las facturas llegan cada mes, mucho después del derroche. | Účty chodí měsíčně, dlouho po plýtvání. | Rachunki przychodzą co miesiąc, długo po stratach.
Too complex = Zu kompliziert | Trop complexe | Demasiado complejo | Příliš složité | Zbyt złożone
Existing tools are built for factories, not cafés and shops. = Bestehende Werkzeuge sind für Fabriken gemacht, nicht für Cafés und Läden. | Les outils actuels visent les usines, pas les cafés ni les boutiques. | Las herramientas actuales son para fábricas, no para cafés y tiendas. | Dnešní nástroje jsou pro továrny, ne pro kavárny a obchody. | Obecne narzędzia są dla fabryk, nie dla kawiarni i sklepów.
Tell the story of a real customer: the bakery that paid for ovens running all weekend. = Die Geschichte eines echten Kunden erzählen: die Bäckerei, deren Öfen das ganze Wochenende liefen. | Racontez un vrai client : la boulangerie dont les fours ont tourné tout le week-end. | Cuenta un caso real: la panadería con los hornos encendidos todo el fin de semana. | Vyprávějte příběh skutečného zákazníka: pekárna, kde pece běžely celý víkend. | Opowiedz o prawdziwym kliencie: piekarni, w której piece działały cały weekend.
Our solution = Unsere Lösung | Notre solution | Nuestra solución | Naše řešení | Nasze rozwiązanie
See it = Sehen | Voir | Ver | Vidět | Zobacz
Sensors clipped on in 10 minutes = Sensoren in 10 Minuten angebracht | Capteurs posés en 10 minutes | Sensores instalados en 10 minutos | Senzory připnuté za 10 minut | Czujniki założone w 10 minut
Live dashboard on any phone = Live-Dashboard auf jedem Handy | Tableau de bord en direct sur mobile | Panel en directo en el móvil | Živý přehled v mobilu | Podgląd na żywo w telefonie
Alerts when something is left running = Hinweis, wenn etwas weiterläuft | Alerte si un appareil reste allumé | Avisos si algo queda encendido | Upozornění, když něco zůstane běžet | Alert, gdy coś zostanie włączone
Save it = Sparen | Économiser | Ahorrar | Ušetřit | Oszczędzaj
Weekly savings report = Wöchentlicher Sparbericht | Rapport d’économies hebdomadaire | Informe semanal de ahorro | Týdenní přehled úspor | Cotygodniowy raport oszczędności
Tariff comparison built in = Tarifvergleich eingebaut | Comparateur de tarifs intégré | Comparador de tarifas incluido | Vestavěné srovnání tarifů | Wbudowane porównanie taryf
Works with any utility = Mit jedem Versorger nutzbar | Compatible avec tous les fournisseurs | Funciona con cualquier compañía | Funguje s každým dodavatelem | Działa z każdym dostawcą
Show the dashboard while you walk through the steps. = Das Dashboard zeigen, während Sie die Schritte erklären. | Montrez le tableau de bord en expliquant les étapes. | Muestra el panel mientras explicas los pasos. | Ukažte přehled, zatímco procházíte kroky. | Pokaż panel, omawiając kolejne kroki.
A large, underserved market = Ein großer, vernachlässigter Markt | Un grand marché mal servi | Un mercado grande y desatendido | Velký a opomíjený trh | Duży, zaniedbany rynek
Total addressable market = Gesamtmarkt | Marché total | Mercado total | Celkový trh | Cały rynek
Serviceable market, 5 countries = Erreichbarer Markt, 5 Länder | Marché accessible, 5 pays | Mercado accesible, 5 países | Dostupný trh, 5 zemí | Dostępny rynek, 5 krajów
Small businesses in the EU = Kleine Unternehmen in der EU | Petites entreprises dans l’UE | Pequeñas empresas en la UE | Malé firmy v EU | Małe firmy w UE
Energy is the third-largest fixed cost for shops, cafés and studios, and nobody is helping them manage it. = Energie ist der drittgrößte Fixkostenblock für Läden, Cafés und Studios, und niemand hilft ihnen dabei. | L’énergie est le troisième coût fixe des boutiques, cafés et studios, et personne ne les aide à le maîtriser. | La energía es el tercer mayor coste fijo de tiendas, cafés y estudios, y nadie les ayuda a gestionarlo. | Energie je třetí největší fixní náklad obchodů, kaváren a studií a nikdo jim s ní nepomáhá. | Energia to trzeci największy koszt stały sklepów, kawiarni i studiów, a nikt im w tym nie pomaga.
TAM from the EU small business census; SAM is the five launch markets. = Gesamtmarkt aus der EU-Statistik; erreichbar sind die fünf Startmärkte. | Marché total : statistiques de l’UE ; marché accessible : les cinq pays de lancement. | Mercado total: estadística de la UE; accesible: los cinco países de lanzamiento. | Celkový trh podle statistiky EU; dostupný je pět prvních zemí. | Cały rynek według statystyk UE; dostępny to pięć pierwszych krajów.
Product = Produkt | Produit | Producto | Produkt | Produkt
A sensor kit, an app and a weekly report. Customers see savings within the first month, and the kit pays for itself in under a quarter. = Sensoren, eine App und ein Wochenbericht. Kunden sparen im ersten Monat, und das Set macht sich in unter drei Monaten bezahlt. | Des capteurs, une appli et un rapport hebdomadaire. Les économies se voient dès le premier mois et le kit est rentabilisé en moins d’un trimestre. | Sensores, una app y un informe semanal. El ahorro se nota el primer mes y el kit se paga en menos de un trimestre. | Sada senzorů, aplikace a týdenní přehled. Úspory jsou vidět první měsíc a sada se zaplatí do čtvrt roku. | Czujniki, aplikacja i cotygodniowy raport. Oszczędności widać w pierwszym miesiącu, a zestaw zwraca się w niecały kwartał.
Replace the drawing with a photo or a screenshot of your product. = Die Zeichnung durch ein Foto oder einen Screenshot Ihres Produkts ersetzen. | Remplacez le dessin par une photo ou une capture de votre produit. | Sustituye el dibujo por una foto o captura de tu producto. | Nahraďte kresbu fotkou nebo snímkem svého produktu. | Zastąp rysunek zdjęciem lub zrzutem ekranu produktu.
Business model = Geschäftsmodell | Modèle économique | Modelo de negocio | Obchodní model | Model biznesowy
Plan = Tarif | Offre | Plan | Tarif | Plan
Price = Preis | Prix | Precio | Cena | Cena
Includes = Enthalten | Contenu | Incluye | Obsahuje | Zawiera
€19 / month = 19 € / Monat | 19 € / mois | 19 € / mes | 19 € / měsíc | 19 € / miesiąc
€49 / month = 49 € / Monat | 49 € / mois | 49 € / mes | 49 € / měsíc | 49 € / miesiąc
€39 / site = 39 € / Standort | 39 € / site | 39 € / local | 39 € / pobočka | 39 € / lokal
3 sensors, app, alerts = 3 Sensoren, App, Hinweise | 3 capteurs, appli, alertes | 3 sensores, app, avisos | 3 senzory, aplikace, upozornění | 3 czujniki, aplikacja, alerty
10 sensors, reports, tariff check = 10 Sensoren, Berichte, Tarifprüfung | 10 capteurs, rapports, tarifs | 10 sensores, informes, tarifas | 10 senzorů, přehledy, tarify | 10 czujników, raporty, taryfy
Multi-site = Mehrere Standorte | Multisite | Varios locales | Více poboček | Wiele lokali
Everything plus central view = Alles plus zentrale Übersicht | Tout, plus une vue centrale | Todo y una vista central | Vše a společný přehled | Wszystko i wspólny podgląd
Hardware sold at cost; 82% gross margin on subscriptions. = Hardware zum Selbstkostenpreis; 82 % Rohmarge bei Abos. | Matériel à prix coûtant ; 82 % de marge brute sur les abonnements. | Equipos a precio de coste; 82 % de margen bruto en suscripciones. | Hardware za nákupní cenu; hrubá marže předplatného 82 %. | Sprzęt po kosztach; 82% marży brutto na abonamentach.
Pricing is per location. Most customers have one or two. = Der Preis gilt pro Standort. Die meisten Kunden haben ein oder zwei. | Prix par site. La plupart des clients en ont un ou deux. | Precio por local. La mayoría tiene uno o dos. | Cena je za pobočku. Většina zákazníků má jednu nebo dvě. | Cena za lokal. Większość klientów ma jeden lub dwa.
Traction = Wachstum | Croissance | Crecimiento | Růst | Wzrost
Paying locations = Zahlende Standorte | Sites payants | Locales de pago | Platící pobočky | Płacące lokale
Locations = Standorte | Sites | Locales | Pobočky | Lokale
Monthly churn = Kündigungen pro Monat | Résiliations par mois | Bajas al mes | Odchody za měsíc | Rezygnacje miesięcznie
Growth is organic so far: 70% of sign-ups come from referrals. = Das Wachstum ist bisher organisch: 70 % kommen über Empfehlungen. | Croissance organique : 70 % des inscriptions viennent de recommandations. | Crecimiento orgánico: el 70 % llega por recomendación. | Růst je zatím organický: 70 % přichází na doporučení. | Wzrost jest organiczny: 70% z poleceń.
Competition = Wettbewerb | Concurrence | Competencia | Konkurence | Konkurencja
Utility apps = Apps der Versorger | Applis des fournisseurs | Apps de compañías | Aplikace dodavatelů | Aplikacje dostawców
Industrial EMS = Industriesysteme | Systèmes industriels | Sistemas industriales | Průmyslové systémy | Systemy przemysłowe
Setup time = Einrichtung | Installation | Instalación | Instalace | Instalacja
10 minutes = 10 Minuten | 10 minutes | 10 minutos | 10 minut | 10 minut
None = Keine | Aucune | Ninguna | Žádná | Brak
Weeks = Wochen | Semaines | Semanas | Týdny | Tygodnie
Live data = Live-Daten | Données en direct | Datos en directo | Živá data | Dane na żywo
Yes = Ja | Oui | Sí | Ano | Tak
No = Nein | Non | No | Ne | Nie
From €19 = Ab 19 € | Dès 19 € | Desde 19 € | Od 19 € | Od 19 €
Free = Kostenlos | Gratuit | Gratis | Zdarma | Za darmo
€500+ = ab 500 € | 500 € et plus | 500 € o más | od 500 € | od 500 €
Be honest about competitors; investors know them. = Ehrlich über Wettbewerber sprechen; Investoren kennen sie. | Soyez honnête sur les concurrents ; les investisseurs les connaissent. | Sé honesto con la competencia; los inversores la conocen. | O konkurenci mluvte otevřeně; investoři ji znají. | Mów szczerze o konkurencji; inwestorzy ją znają.
Team = Team | Équipe | Equipo | Tým | Zespół
CTO · IoT, 12 years = CTO · IoT, 12 Jahre | CTO · IoT, 12 ans | CTO · IoT, 12 años | CTO · IoT, 12 let | CTO · IoT, 12 lat
Growth · built SMB sales at Holded = Wachstum · Vertrieb bei Holded aufgebaut | Croissance · ventes PME chez Holded | Crecimiento · ventas a pymes en Holded | Růst · budovala prodej v Holded | Wzrost · budowała sprzedaż w Holded
Mention the advisors if asked. = Berater auf Nachfrage nennen. | Citez les conseillers si on vous le demande. | Menciona a los asesores si preguntan. | Poradce zmiňte na dotaz. | O doradcach wspomnij na pytanie.
Raising €1.5M to reach 5,000 locations = Wir suchen 1,5 Mio. € für 5.000 Standorte | Nous levons 1,5 M€ pour atteindre 5 000 sites | Buscamos 1,5 M€ para llegar a 5000 locales | Hledáme 1,5 mil. € na 5 000 poboček | Szukamy 1,5 mln € na 5000 lokali
18 months of runway · hello@brightloop.example = 18 Monate Laufzeit · hello@brightloop.example | 18 mois d’avance · hello@brightloop.example | 18 meses de margen · hello@brightloop.example | Vystačí na 18 měsíců · hello@brightloop.example | Wystarczy na 18 miesięcy · hello@brightloop.example
End on the ask. Pause, then open for questions. = Mit der Bitte enden. Pause, dann Fragen. | Terminez sur la demande. Pause, puis questions. | Termina con la petición. Pausa y preguntas. | Skončete žádostí. Pauza, pak dotazy. | Zakończ prośbą. Pauza, potem pytania.
Website Relaunch Proposal = Angebot: neue Website | Proposition : refonte du site web | Propuesta: nuevo sitio web | Nabídka: nový web | Oferta: nowa strona WWW
Prepared for Nordwind AG · March 2027 = Für die Nordwind AG · März 2027 | Pour Nordwind AG · mars 2027 | Para Nordwind AG · marzo de 2027 | Pro Nordwind AG · březen 2027 | Dla Nordwind AG · marzec 2027
Thank them for the briefing call. = Für das Vorgespräch danken. | Remerciez pour l’appel de cadrage. | Agradece la llamada previa. | Poděkujte za úvodní hovor. | Podziękuj za rozmowę wstępną.
Executive summary = Das Wichtigste in Kürze | L’essentiel | Resumen | Shrnutí | Podsumowanie
A faster, accessible website that turns visitors into leads. = Eine schnellere, barrierefreie Website, die aus Besuchern Anfragen macht. | Un site plus rapide et accessible qui transforme les visiteurs en contacts. | Un sitio más rápido y accesible que convierte visitas en contactos. | Rychlejší a přístupný web, který z návštěvníků dělá poptávky. | Szybsza, dostępna strona, która zmienia odwiedzających w klientów.
weeks from start to launch = Wochen vom Start bis live | semaines du départ au lancement | semanas hasta el lanzamiento | týdnů od startu po spuštění | tygodni od startu do publikacji
people, the same team throughout = Personen, durchgehend dasselbe Team | personnes, la même équipe du début à la fin | personas, siempre el mismo equipo | lidé, po celou dobu stejný tým | osoby, cały czas ten sam zespół
milestones at a fixed price = Meilensteine zum Festpreis | étapes à prix fixe | hitos a precio cerrado | milníky za pevnou cenu | etapy w stałej cenie
Keep this slide short; details follow. = Kurz halten; Details folgen. | Restez bref ; les détails suivent. | Sé breve; los detalles vienen después. | Stručně; podrobnosti následují. | Krótko; szczegóły dalej.
Scope = Umfang | Périmètre | Alcance | Rozsah | Zakres
Included = Enthalten | Inclus | Incluido | Zahrnuto | W cenie
Design system and 20 page templates = Designsystem und 20 Seitenvorlagen | Design system et 20 modèles de page | Sistema de diseño y 20 plantillas | Design systém a 20 šablon stránek | System projektowy i 20 szablonów
Moving 300 pages to the new CMS = Umzug von 300 Seiten ins neue CMS | Migration de 300 pages vers le nouveau CMS | Migración de 300 páginas al nuevo CMS | Přesun 300 stránek do nového CMS | Przeniesienie 300 stron do nowego CMS
Accessibility to WCAG 2.2 AA = Barrierefreiheit nach WCAG 2.2 AA | Accessibilité WCAG 2.2 AA | Accesibilidad WCAG 2.2 AA | Přístupnost podle WCAG 2.2 AA | Dostępność według WCAG 2.2 AA
Not included = Nicht enthalten | Non inclus | No incluido | Nezahrnuto | Poza zakresem
Copywriting for new pages = Texte für neue Seiten | Rédaction des nouvelles pages | Textos de páginas nuevas | Texty nových stránek | Teksty nowych stron
Paid advertising = Bezahlte Werbung | Publicité payante | Publicidad de pago | Placená reklama | Płatna reklama
Hosting costs = Hosting-Kosten | Frais d’hébergement | Costes de alojamiento | Náklady na hosting | Koszty hostingu
Timeline = Zeitplan | Calendrier | Calendario | Harmonogram | Harmonogram
Discover = Verstehen | Découvrir | Descubrir | Poznání | Analiza
Weeks 1–2: interviews, analytics, sitemap = Woche 1–2: Interviews, Analyse, Sitemap | Semaines 1–2 : entretiens, analyse, plan du site | Semanas 1–2: entrevistas, análisis, mapa web | Týden 1–2: rozhovory, analýza, mapa webu | Tydz. 1–2: wywiady, analiza, mapa strony
Design = Design | Design | Diseño | Design | Projekt
Weeks 3–6: design system, key pages = Woche 3–6: Designsystem, wichtige Seiten | Semaines 3–6 : design system, pages clés | Semanas 3–6: sistema de diseño, páginas clave | Týden 3–6: design systém, hlavní stránky | Tydz. 3–6: system projektowy, główne strony
Build = Umsetzung | Réaliser | Construir | Tvorba | Budowa
Weeks 7–11: templates, migration = Woche 7–11: Vorlagen, Umzug | Semaines 7–11 : modèles, migration | Semanas 7–11: plantillas, migración | Týden 7–11: šablony, přesun | Tydz. 7–11: szablony, migracja
Launch = Start | Lancement | Lanzamiento | Spuštění | Start
Week 12: QA, go-live, training = Woche 12: Test, Livegang, Schulung | Semaine 12 : tests, mise en ligne, formation | Semana 12: pruebas, publicación, formación | Týden 12: testy, spuštění, školení | Tydz. 12: testy, publikacja, szkolenie
Each phase ends with a review meeting. = Jede Phase endet mit einem Abnahmetermin. | Chaque phase se termine par une revue. | Cada fase termina con una revisión. | Každá fáze končí schůzkou. | Każdy etap kończy spotkanie.
Investment = Kosten | Budget | Inversión | Cena | Koszt
Phase = Phase | Phase | Fase | Fáze | Etap
Effort = Aufwand | Charge | Esfuerzo | Rozsah | Nakład
8 days = 8 Tage | 8 jours | 8 días | 8 dní | 8 dni
20 days = 20 Tage | 20 jours | 20 días | 20 dní | 20 dni
30 days = 30 Tage | 30 jours | 30 días | 30 dní | 30 dni
58 days = 58 Tage | 58 jours | 58 días | 58 dní | 58 dni
Build & migrate = Umsetzung und Umzug | Réalisation et migration | Construcción y migración | Tvorba a přesun | Budowa i migracja
Total = Gesamt | Total | Total | Celkem | Razem
Payment in three instalments at each milestone. Prices excl. VAT. = Zahlung in drei Raten je Meilenstein. Preise zzgl. MwSt. | Paiement en trois fois, à chaque étape. Prix hors TVA. | Pago en tres plazos, uno por hito. Precios sin IVA. | Platba ve třech splátkách podle milníků. Ceny bez DPH. | Płatność w trzech ratach po etapach. Ceny bez VAT.
Next steps = Nächste Schritte | Prochaines étapes | Próximos pasos | Další kroky | Kolejne kroki
Confirm scope and start date = Umfang und Starttermin bestätigen | Confirmer le périmètre et la date de début | Confirmar alcance y fecha de inicio | Potvrdit rozsah a termín začátku | Potwierdzić zakres i datę startu
Sign the agreement = Vertrag unterschreiben | Signer le contrat | Firmar el contrato | Podepsat smlouvu | Podpisać umowę
Kick-off workshop in week 1 = Kick-off-Workshop in Woche 1 | Atelier de lancement en semaine 1 | Taller de inicio en la semana 1 | Úvodní workshop v 1. týdnu | Warsztat startowy w 1. tygodniu
Propose a date for the kick-off before leaving the room. = Noch im Raum einen Kick-off-Termin vorschlagen. | Proposez une date de lancement avant de partir. | Propón una fecha de inicio antes de salir. | Navrhněte termín ještě před odchodem. | Zaproponuj termin, zanim wyjdziesz.
Q3 2027 Business Review = Quartalsbericht Q3 2027 | Bilan du T3 2027 | Informe del T3 de 2027 | Výsledky za Q3 2027 | Wyniki za III kw. 2027
Key results, trends and goals for Q4 = Ergebnisse, Trends und Ziele für Q4 | Résultats, tendances et objectifs du T4 | Resultados, tendencias y objetivos del T4 | Výsledky, trendy a cíle pro Q4 | Wyniki, trendy i cele na IV kw.
Key metrics = Kennzahlen | Chiffres clés | Cifras clave | Klíčová čísla | Kluczowe liczby
Revenue · +12% = Umsatz · +12 % | Chiffre d’affaires · +12 % | Ingresos · +12 % | Tržby · +12 % | Przychody · +12%
Gross margin · +2 pts = Rohmarge · +2 Pkt. | Marge brute · +2 pts | Margen bruto · +2 p. | Hrubá marže · +2 b. | Marża brutto · +2 pkt
New customers · +18% = Neukunden · +18 % | Nouveaux clients · +18 % | Clientes nuevos · +18 % | Noví zákazníci · +18 % | Nowi klienci · +18%
All numbers compared with Q2. = Alle Zahlen im Vergleich zu Q2. | Chiffres comparés au T2. | Cifras comparadas con el T2. | Vše ve srovnání s Q2. | Wszystko w porównaniu z II kw.
Revenue by month = Umsatz nach Monat | Chiffre d’affaires par mois | Ingresos por mes | Tržby podle měsíců | Przychody miesięczne
Revenue (€M) = Umsatz (Mio. €) | Chiffre d’affaires (M€) | Ingresos (M€) | Tržby (mil. €) | Przychody (mln €)
September was the strongest month on record. = Der September war der bisher stärkste Monat. | Septembre a été le meilleur mois de l’histoire. | Septiembre fue el mejor mes hasta ahora. | Září bylo zatím nejsilnější měsíc. | Wrzesień był najlepszym miesiącem w historii.
Results by region = Ergebnisse nach Region | Résultats par région | Resultados por región | Výsledky podle regionů | Wyniki według regionów
Region = Region | Région | Región | Region | Region
Revenue = Umsatz | CA | Ingresos | Tržby | Przychody
Growth = Wachstum | Croissance | Crecimiento | Růst | Wzrost
Share = Anteil | Part | Cuota | Podíl | Udział
Nordics = Nordeuropa | Pays nordiques | Nórdicos | Severské země | Kraje nordyckie
CEE = Osteuropa | Europe de l’Est | Europa del Este | Střední Evropa | Europa Środkowa
Highlights and lowlights = Gutes und Schlechtes | Points forts et points faibles | Lo bueno y lo malo | Co se povedlo a co ne | Sukcesy i trudności
Went well = Gut gelaufen | Ce qui a marché | Fue bien | Povedlo se | Udało się
Nordics grew 21% = Nordeuropa um 21 % gewachsen | Pays nordiques : +21 % | Los nórdicos crecieron un 21 % | Severské země rostly o 21 % | Kraje nordyckie: wzrost o 21%
Churn fell to 1.6% = Kündigungen auf 1,6 % gesunken | Résiliations en baisse à 1,6 % | Las bajas cayeron al 1,6 % | Odchody klesly na 1,6 % | Rezygnacje spadły do 1,6%
Self-serve onboarding launched = Einrichtung ohne Hilfe gestartet | Inscription en libre-service lancée | Alta autónoma lanzada | Spuštěna samoobslužná registrace | Ruszyło samodzielne wdrożenie
Needs work = Zu verbessern | À améliorer | Por mejorar | Ke zlepšení | Do poprawy
Enterprise deals slipped = Großaufträge verschoben | Grands contrats repoussés | Se retrasaron grandes contratos | Velké zakázky se posunuly | Duże umowy się opóźniły
Support backlog in August = Rückstand im Support im August | Retard du support en août | Atasco en soporte en agosto | Zpoždění podpory v srpnu | Zaległości wsparcia w sierpniu
Hiring behind plan = Einstellungen hinter Plan | Recrutement en retard | Contrataciones con retraso | Nábor za plánem | Rekrutacja opóźniona
Goals for Q4 = Ziele für Q4 | Objectifs du T4 | Objetivos del T4 | Cíle pro Q4 | Cele na IV kwartał
Revenue €5.3M = Umsatz 5,3 Mio. € | Chiffre d’affaires de 5,3 M€ | Ingresos de 5,3 M€ | Tržby 5,3 mil. € | Przychody 5,3 mln €
Close three enterprise deals = Drei Großaufträge abschließen | Signer trois grands contrats | Cerrar tres grandes contratos | Uzavřít tři velké zakázky | Zamknąć trzy duże umowy
Cut first response time to 4 hours = Erste Antwort in 4 Stunden | Première réponse en 4 heures | Primera respuesta en 4 horas | První odpověď do 4 hodin | Pierwsza odpowiedź w 4 godziny
Hire 6 engineers = 6 Entwickler einstellen | Recruter 6 ingénieurs | Contratar a 6 ingenieros | Najmout 6 vývojářů | Zatrudnić 6 inżynierów
Ask each owner to confirm their goal. = Alle Zuständigen ihr Ziel bestätigen lassen. | Chaque responsable confirme son objectif. | Pide a cada responsable que confirme su objetivo. | Každý ať potvrdí svůj cíl. | Poproś każdego o potwierdzenie celu.
Introducing Aurora = Das ist Aurora | Voici Aurora | Presentamos Aurora | Představujeme Auroru | Przedstawiamy Aurorę
The calmest way to run your day = Der ruhigste Weg durch den Tag | La façon la plus sereine de gérer sa journée | La forma más tranquila de llevar tu día | Nejklidnější způsob, jak řídit den | Najspokojniejszy sposób na dzień
Lights down. Let the title breathe for a moment. = Licht aus. Den Titel kurz wirken lassen. | Lumières éteintes. Laissez respirer le titre. | Luces abajo. Deja respirar el título. | Zhasnout. Nechte titulek působit. | Zgaś światła. Daj tytułowi chwilę.
Your calendar should work for you, not the other way around. = Der Kalender soll für Sie arbeiten, nicht umgekehrt. | Votre agenda doit travailler pour vous, pas l’inverse. | Tu calendario debe trabajar para ti, no al revés. | Kalendář má pracovat pro vás, ne naopak. | Kalendarz ma pracować dla ciebie, nie odwrotnie.
Why we built Aurora = Warum es Aurora gibt | Pourquoi Aurora | Por qué creamos Aurora | Proč vznikla Aurora | Dlaczego powstała Aurora
What is new = Was ist neu | Les nouveautés | Novedades | Co je nového | Co nowego
Focus blocks = Fokuszeiten | Plages de concentration | Bloques de concentración | Čas na soustředění | Czas na skupienie
Aurora protects deep work and moves meetings around it. = Aurora schützt konzentrierte Arbeit und legt Termine darum herum. | Aurora protège le travail de fond et place les réunions autour. | Aurora protege el trabajo profundo y mueve las reuniones. | Aurora chrání soustředěnou práci a schůzky skládá kolem ní. | Aurora chroni czas skupienia i układa spotkania wokół niego.
Smart agenda = Kluge Agenda | Agenda malin | Agenda inteligente | Chytrý program | Mądry plan dnia
One view of tasks, meetings and travel time. = Aufgaben, Termine und Wege auf einen Blick. | Tâches, réunions et trajets en une seule vue. | Tareas, reuniones y trayectos en una vista. | Úkoly, schůzky a cesty na jednom místě. | Zadania, spotkania i dojazdy w jednym widoku.
Daily brief = Tagesüberblick | Résumé du jour | Resumen diario | Denní přehled | Poranny skrót
A 30-second summary every morning. = Jeden Morgen in 30 Sekunden informiert. | Un résumé de 30 secondes chaque matin. | Un resumen de 30 segundos cada mañana. | Každé ráno shrnutí za 30 sekund. | Co rano podsumowanie w 30 sekund.
One sentence per feature; demo comes next. = Ein Satz pro Funktion; die Demo folgt. | Une phrase par nouveauté ; la démo suit. | Una frase por función; luego la demo. | Jedna věta na funkci; pak ukázka. | Jedno zdanie na funkcję; potem demo.
Where time goes today = Wohin die Zeit heute geht | Où passe le temps aujourd’hui | En qué se va el tiempo hoy | Kam dnes mizí čas | Na co dziś idzie czas
Meetings = Besprechungen | Réunions | Reuniones | Schůzky | Spotkania
Email = E-Mail | E-mails | Correo | E-maily | E-maile
Deep work = Konzentrierte Arbeit | Travail de fond | Trabajo profundo | Soustředěná práce | Praca w skupieniu
Admin = Verwaltung | Administratif | Gestiones | Administrativa | Administracja
Hours = Stunden | Heures | Horas | Hodiny | Godziny
Knowledge workers spend only 28% of their week on focused work. Aurora doubles it. = Nur 28 % der Woche bleiben für konzentrierte Arbeit. Aurora verdoppelt das. | Seuls 28 % de la semaine vont au travail de fond. Aurora double ce temps. | Solo el 28 % de la semana es trabajo profundo. Aurora lo duplica. | Jen 28 % týdne zbývá na soustředěnou práci. Aurora to zdvojnásobí. | Tylko 28% tygodnia to praca w skupieniu. Aurora to podwaja.
Pricing = Preise | Tarifs | Precios | Ceny | Cennik
For personal use = Für private Nutzung | Usage personnel | Para uso personal | Pro osobní použití | Do użytku osobistego
Pro, per month = Pro, im Monat | Pro, par mois | Pro, al mes | Pro, za měsíc | Pro, miesięcznie
Teams, per seat = Teams, pro Person | Équipes, par personne | Equipos, por persona | Týmy, za osobu | Zespoły, za osobę
Available today. = Ab heute verfügbar. | Disponible dès aujourd’hui. | Disponible hoy. | Dostupné ode dneška. | Dostępna od dziś.
aurora.example · iOS, Android, web = aurora.example · iOS, Android, Web | aurora.example · iOS, Android, web | aurora.example · iOS, Android, web | aurora.example · iOS, Android, web | aurora.example · iOS, Android, WWW
Thank the team; invite to the demo area. = Dem Team danken; zur Demo einladen. | Remerciez l’équipe ; invitez à la démo. | Agradece al equipo; invita a la demo. | Poděkujte týmu; pozvěte na ukázku. | Podziękuj zespołowi; zaproś na demo.
Product designer · Selected work 2024–2027 = Produktdesign · Ausgewählte Arbeiten 2024–2027 | Design produit · Travaux choisis 2024–2027 | Diseño de producto · Trabajos 2024–2027 | Produktový design · Vybrané práce 2024–2027 | Projektowanie produktów · Wybrane prace 2024–2027
About me = Über mich | À propos | Sobre mí | O mně | O mnie
I design calm, useful software for complex work: logistics, health and finance. = Ich gestalte ruhige, nützliche Software für komplexe Arbeit: Logistik, Gesundheit und Finanzen. | Je conçois des logiciels clairs et utiles pour des métiers complexes : logistique, santé, finance. | Diseño software claro y útil para trabajos complejos: logística, salud y finanzas. | Navrhuji klidný a užitečný software pro složitou práci: logistiku, zdravotnictví a finance. | Projektuję spokojne, użyteczne programy do złożonej pracy: logistyka, zdrowie i finanse.
9 years in product design = 9 Jahre Produktdesign | 9 ans de design produit | 9 años en diseño de producto | 9 let v produktovém designu | 9 lat w projektowaniu
Led design at two scale-ups = Designleitung in zwei Wachstumsfirmen | Direction du design dans deux scale-ups | Dirección de diseño en dos scale-ups | Vedení designu ve dvou firmách | Kierowanie projektowaniem w dwóch firmach
Speaker at design conferences = Vorträge auf Designkonferenzen | Interventions en conférences de design | Charlas en congresos de diseño | Přednášky na konferencích | Wystąpienia na konferencjach
Case study: Freightly = Fallstudie: Freightly | Étude de cas : Freightly | Caso: Freightly | Případová studie: Freightly | Studium przypadku: Freightly
Redesigned the dispatcher app used by 3,000 trucking companies. Fewer clicks, fewer errors, happier dispatchers. = Neue Gestaltung der Dispositions-App von 3.000 Speditionen. Weniger Klicks, weniger Fehler, zufriedenere Menschen. | Refonte de l’appli de répartition de 3 000 transporteurs. Moins de clics, moins d’erreurs, plus de satisfaction. | Rediseño de la app que usan 3000 empresas de transporte. Menos clics, menos errores, más satisfacción. | Nová podoba aplikace pro 3 000 dopravců. Méně kliknutí, méně chyb, spokojenější dispečeři. | Nowa aplikacja dla 3000 firm transportowych. Mniej kliknięć, mniej błędów, więcej zadowolenia.
Replace the drawing with a screenshot, before and after. = Die Zeichnung durch Screenshots ersetzen, vorher und nachher. | Remplacez le dessin par des captures avant et après. | Sustituye el dibujo por capturas de antes y después. | Nahraďte kresbu snímky před a po. | Zastąp rysunek zrzutami ekranu przed i po.
Process = Vorgehen | Méthode | Proceso | Postup | Proces
Listen = Zuhören | Écouter | Escuchar | Poslouchat | Słuchać
20 interviews and 2 days of shadowing = 20 Gespräche und 2 Tage vor Ort | 20 entretiens et 2 jours d’observation | 20 entrevistas y 2 días de observación | 20 rozhovorů a 2 dny pozorování | 20 wywiadów i 2 dni obserwacji
Frame = Ordnen | Cadrer | Enfocar | Pojmenovat | Ująć
Journey maps and the top 5 pain points = Abläufe und die 5 größten Hürden | Parcours et 5 principaux points de friction | Recorridos y los 5 mayores problemas | Mapy cest a 5 hlavních potíží | Mapy podróży i 5 głównych problemów
Prototype = Testen | Prototyper | Prototipar | Vyzkoušet | Prototyp
Weekly tests with real dispatchers = Wöchentliche Tests mit Disponenten | Tests hebdomadaires avec les utilisateurs | Pruebas semanales con usuarios | Týdenní testy s dispečery | Cotygodniowe testy z użytkownikami
Ship = Liefern | Livrer | Lanzar | Spustit | Wdrożyć
Staged rollout with metrics = Schrittweise Einführung mit Messung | Déploiement progressif et mesuré | Lanzamiento gradual y medido | Postupné spuštění s měřením | Stopniowe wdrożenie z pomiarem
Results = Ergebnisse | Résultats | Resultados | Výsledky | Wyniki
Time to dispatch a load = Zeit pro Disposition | Temps par affectation | Tiempo por envío | Čas na zadání nákladu | Czas zlecenia ładunku
Booking errors = Buchungsfehler | Erreurs de réservation | Errores de reserva | Chyby v objednávkách | Błędy rezerwacji
NPS points in 6 months = NPS-Punkte in 6 Monaten | points de NPS en 6 mois | puntos de NPS en 6 meses | bodů NPS za 6 měsíců | punktów NPS w 6 miesięcy
Let’s work together. = Arbeiten wir zusammen. | Travaillons ensemble. | Trabajemos juntos. | Pojďme spolupracovat. | Pracujmy razem.
Data Storytelling = Mit Daten erzählen | Raconter avec les données | Contar con datos | Vyprávění s daty | Opowiadanie danymi
A hands-on workshop · 3 hours = Praxis-Workshop · 3 Stunden | Atelier pratique · 3 heures | Taller práctico · 3 horas | Praktický workshop · 3 hodiny | Warsztat praktyczny · 3 godziny
Agenda = Programm | Programme | Programa | Program | Program
Why stories beat dashboards = Warum Geschichten besser wirken als Dashboards | Pourquoi une histoire vaut mieux qu’un tableau | Por qué una historia gana a un panel | Proč příběh porazí tabulku | Dlaczego historia wygrywa z tabelą
Choosing the right chart = Das passende Diagramm wählen | Choisir le bon graphique | Elegir el gráfico adecuado | Jak vybrat správný graf | Wybór właściwego wykresu
Exercise: one slide, one message = Übung: eine Folie, eine Aussage | Exercice : une diapo, un message | Ejercicio: una diapositiva, un mensaje | Cvičení: jeden snímek, jedno sdělení | Ćwiczenie: jeden slajd, jeden przekaz
Feedback round = Feedbackrunde | Tour de retours | Ronda de comentarios | Zpětná vazba | Runda opinii
Recap and resources = Zusammenfassung und Material | Bilan et ressources | Resumen y recursos | Shrnutí a materiály | Podsumowanie i materiały
Point out the breaks: 10 minutes after part 2. = Auf Pausen hinweisen: 10 Minuten nach Teil 2. | Annoncez les pauses : 10 minutes après la partie 2. | Avisa de las pausas: 10 minutos tras la parte 2. | Připomeňte přestávky: 10 minut po části 2. | Zapowiedz przerwy: 10 minut po części 2.
By the end you will be able to = Danach können Sie | À la fin, vous saurez | Al final sabrás | Na konci budete umět | Po warsztacie potrafisz
State the one message of a chart = die eine Aussage eines Diagramms benennen | dire le message d’un graphique | decir el mensaje de un gráfico | říct hlavní sdělení grafu | nazwać przekaz wykresu
Pick a chart type that fits the data = ein Diagramm wählen, das zu den Daten passt | choisir un graphique adapté aux données | elegir un gráfico que encaje con los datos | vybrat graf, který sedí k datům | dobrać wykres do danych
Remove clutter that hides the message = Überflüssiges weglassen | retirer ce qui cache le message | quitar lo que tapa el mensaje | odstranit, co sdělení zakrývá | usunąć to, co zasłania przekaz
Present numbers with confidence = Zahlen sicher vortragen | présenter des chiffres avec assurance | presentar cifras con seguridad | s jistotou představit čísla | pewnie przedstawić liczby
Part 2: Choosing the right chart = Teil 2: Das passende Diagramm wählen | Partie 2 : choisir le bon graphique | Parte 2: elegir el gráfico adecuado | Část 2: jak vybrat správný graf | Część 2: wybór właściwego wykresu
Comparison, trend, share or relationship? = Vergleich, Verlauf, Anteil oder Zusammenhang? | Comparaison, tendance, part ou relation ? | ¿Comparación, tendencia, cuota o relación? | Srovnání, trend, podíl, nebo vztah? | Porównanie, trend, udział czy zależność?
Exercise = Übung | Exercice | Ejercicio | Cvičení | Ćwiczenie
1 · Pick a dataset = 1 · Daten wählen | 1 · Choisir des données | 1 · Elige datos | 1 · Vyberte data | 1 · Wybierz dane
Use your own data or one of the three sample files on the shared drive. = Eigene Daten oder eine der drei Beispieldateien auf dem gemeinsamen Laufwerk. | Vos données ou l’un des trois fichiers d’exemple partagés. | Tus datos o uno de los tres archivos de ejemplo compartidos. | Vlastní data nebo jeden ze tří ukázkových souborů. | Własne dane lub jeden z trzech plików przykładowych.
2 · Make one slide = 2 · Eine Folie bauen | 2 · Faire une diapo | 2 · Haz una diapositiva | 2 · Vytvořte snímek | 2 · Zrób jeden slajd
One chart, one headline that states the message. 15 minutes. = Ein Diagramm, eine Überschrift mit der Aussage. 15 Minuten. | Un graphique, un titre qui dit le message. 15 minutes. | Un gráfico y un título con el mensaje. 15 minutos. | Jeden graf, jeden nadpis se sdělením. 15 minut. | Jeden wykres, jeden nagłówek z przekazem. 15 minut.
Give 15 minutes. Walk around and help. = 15 Minuten geben. Herumgehen und helfen. | Laissez 15 minutes. Passez aider. | Da 15 minutos. Pasea y ayuda. | Dejte 15 minut. Obcházejte a pomáhejte. | Daj 15 minut. Chodź i pomagaj.
Recap = Zusammenfassung | Bilan | Resumen | Shrnutí | Podsumowanie
Remember = Merken | À retenir | Recuerda | Zapamatujte si | Zapamiętaj
One message per slide = Eine Aussage pro Folie | Un message par diapo | Un mensaje por diapositiva | Jedno sdělení na snímek | Jeden przekaz na slajd
The headline is the message = Die Überschrift ist die Aussage | Le titre est le message | El título es el mensaje | Nadpis je sdělení | Nagłówek to przekaz
Highlight, don’t decorate = Hervorheben, nicht verzieren | Souligner, pas décorer | Destacar, no decorar | Zvýrazňovat, nezdobit | Wyróżniaj, nie ozdabiaj
Questions? = Fragen? | Des questions ? | ¿Preguntas? | Otázky? | Pytania?
Slides and files: workshop.example = Folien und Dateien: workshop.example | Diapos et fichiers : workshop.example | Diapositivas y archivos: workshop.example | Snímky a soubory: workshop.example | Slajdy i pliki: workshop.example
Write to me any time = Schreiben Sie mir jederzeit | Écrivez-moi quand vous voulez | Escríbeme cuando quieras | Napište mi kdykoli | Pisz w każdej chwili
Platform Roadmap 2027 = Plattform-Roadmap 2027 | Feuille de route 2027 | Hoja de ruta 2027 | Plán platformy 2027 | Plan platformy 2027
Milestones, phases and owners = Meilensteine, Phasen und Zuständige | Étapes, phases et responsables | Hitos, fases y responsables | Milníky, fáze a odpovědnosti | Kamienie milowe, etapy i osoby
Milestones = Meilensteine | Étapes clés | Hitos | Milníky | Kamienie milowe
Kick-off and team setup = Kick-off und Teamaufbau | Lancement et équipe | Inicio y equipo | Start a sestavení týmu | Start i zespół
New data model live = Neues Datenmodell live | Nouveau modèle de données | Nuevo modelo de datos | Nový datový model | Nowy model danych
Public API beta = Öffentliche API (Beta) | API publique en bêta | API pública en beta | Veřejné API (beta) | Publiczne API (beta)
Mobile app 2.0 = Mobile App 2.0 | Appli mobile 2.0 | App móvil 2.0 | Mobilní aplikace 2.0 | Aplikacja mobilna 2.0
General availability = Für alle verfügbar | Disponible pour tous | Disponible para todos | Dostupné všem | Dostępne dla wszystkich
Dates are targets; risks on the next slide. = Termine sind Ziele; Risiken folgen. | Dates visées ; risques plus loin. | Fechas orientativas; luego los riesgos. | Termíny jsou cílové; rizika následují. | Terminy docelowe; ryzyka dalej.
Phases and owners = Phasen und Zuständige | Phases et responsables | Fases y responsables | Fáze a odpovědnosti | Etapy i osoby
Owner = Zuständig | Responsable | Responsable | Odpovídá | Odpowiada
Dates = Zeitraum | Dates | Fechas | Termín | Termin
Status = Status | Statut | Estado | Stav | Status
Foundation = Grundlage | Fondations | Base | Základy | Podstawy
Platform team = Plattform-Team | Équipe plateforme | Equipo de plataforma | Tým platformy | Zespół platformy
On track = Im Plan | Dans les temps | En plazo | Podle plánu | Zgodnie z planem
Integrations = Integrationen | Intégrations | Integraciones | Integrace | Integracje
Mobile = Mobil | Mobile | Móvil | Mobil | Mobile
Apps team = App-Team | Équipe applis | Equipo de apps | Tým aplikací | Zespół aplikacji
At risk = Gefährdet | À risque | En riesgo | Ohroženo | Zagrożone
Product & marketing = Produkt und Marketing | Produit et marketing | Producto y marketing | Produkt a marketing | Produkt i marketing
Planned = Geplant | Prévu | Previsto | Plánováno | Planowane
Risks and mitigations = Risiken und Gegenmaßnahmen | Risques et parades | Riesgos y medidas | Rizika a opatření | Ryzyka i działania
Risks = Risiken | Risques | Riesgos | Rizika | Ryzyka
Two open senior roles = Zwei offene Senior-Stellen | Deux postes seniors à pourvoir | Dos puestos sénior sin cubrir | Dvě volná seniorní místa | Dwa wolne stanowiska
Vendor contract renewal in May = Vertragsverlängerung im Mai | Contrat fournisseur à renouveler en mai | Renovación con el proveedor en mayo | Prodloužení smlouvy v květnu | Odnowienie umowy w maju
Data migration complexity = Aufwendiger Datenumzug | Migration des données complexe | Migración de datos compleja | Složitý přesun dat | Złożona migracja danych
Mitigations = Gegenmaßnahmen | Parades | Medidas | Opatření | Działania
Contractors for Q1 = Externe Hilfe für Q1 | Prestataires au T1 | Apoyo externo en el T1 | Externisté na Q1 | Wsparcie z zewnątrz w I kw.
Start renewal talks in February = Gespräche ab Februar | Négocier dès février | Negociar desde febrero | Jednat už od února | Rozmowy od lutego
Dry runs on a copy every sprint = Probeläufe mit einer Kopie in jedem Sprint | Essais sur une copie à chaque sprint | Ensayos con una copia en cada sprint | Zkoušky na kopii každý sprint | Próby na kopii w każdym sprincie
Approve the roadmap this week = Roadmap diese Woche freigeben | Valider la feuille de route cette semaine | Aprobar la hoja de ruta esta semana | Schválit plán tento týden | Zatwierdzić plan w tym tygodniu
Publish it on the wiki = Im Wiki veröffentlichen | La publier sur le wiki | Publicarla en la wiki | Zveřejnit ho na wiki | Opublikować go w wiki
Review it every month with everyone = Jeden Monat gemeinsam prüfen | La revoir chaque mois avec tous | Revisarla cada mes con todos | Každý měsíc ho společně projít | Co miesiąc omawiać go z zespołem
Prague · 14–15 October · 600 makers, 40 talks = Prag · 14.–15. Oktober · 600 Teilnehmende, 40 Vorträge | Prague · 14–15 octobre · 600 participants, 40 conférences | Praga · 14 y 15 de octubre · 600 asistentes, 40 charlas | Praha · 14.–15. října · 600 účastníků, 40 přednášek | Praga · 14–15 października · 600 uczestników, 40 prelekcji
Why attend = Warum dabei sein | Pourquoi venir | Por qué venir | Proč přijít | Dlaczego warto
Learn = Lernen | Apprendre | Aprender | Učit se | Ucz się
Talks from teams shipping at scale, no sales pitches. = Vorträge aus der Praxis, keine Verkaufsshow. | Des équipes de terrain, pas de discours commercial. | Charlas de equipos reales, sin publicidad. | Přednášky z praxe, žádná reklama. | Prelekcje praktyków, bez reklam.
Meet = Treffen | Rencontrer | Conocer | Potkat se | Poznaj ludzi
Hallway track, workshops and a community dinner. = Gespräche, Workshops und ein gemeinsames Abendessen. | Échanges, ateliers et dîner commun. | Encuentros, talleres y una cena juntos. | Rozhovory, workshopy a společná večeře. | Rozmowy, warsztaty i wspólna kolacja.
Make = Machen | Créer | Crear | Tvořit | Twórz
Hack day with mentors and prizes. = Hack-Tag mit Mentoren und Preisen. | Journée de hack avec mentors et prix. | Día de hack con mentores y premios. | Hackovací den s mentory a cenami. | Dzień hakowania z mentorami i nagrodami.
Speakers = Vortragende | Intervenants | Ponentes | Řečníci | Prelegenci
Staff engineer = Softwareentwicklung | Ingénierie | Ingeniería | Vývoj | Inżynieria
Founder = Gründung | Fondation | Fundación | Založení firmy | Założenie firmy
Design lead = Designleitung | Direction du design | Dirección de diseño | Vedení designu | Szef designu
Schedule = Ablauf | Programme | Horario | Program | Program
Time = Zeit | Heure | Hora | Čas | Godzina
Day 1 = Tag 1 | Jour 1 | Día 1 | Den 1 | Dzień 1
Day 2 = Tag 2 | Jour 2 | Día 2 | Den 2 | Dzień 2
Opening keynote = Eröffnungsvortrag | Conférence d’ouverture | Charla inaugural | Úvodní přednáška | Wykład otwierający
Workshops = Workshops | Ateliers | Talleres | Workshopy | Warsztaty
Talks: platforms = Vorträge: Plattformen | Conférences : plateformes | Charlas: plataformas | Přednášky: platformy | Prelekcje: platformy
Talks: product = Vorträge: Produkt | Conférences : produit | Charlas: producto | Přednášky: produkt | Prelekcje: produkt
Talks: data = Vorträge: Daten | Conférences : données | Charlas: datos | Přednášky: data | Prelekcje: dane
Hack day = Hack-Tag | Journée de hack | Día de hack | Hackovací den | Dzień hakowania
Community dinner = Gemeinsames Abendessen | Dîner commun | Cena juntos | Společná večeře | Wspólna kolacja
Awards = Preisverleihung | Remise des prix | Premios | Předání cen | Nagrody
The venue = Der Ort | Le lieu | El lugar | Místo konání | Miejsce
A restored factory hall 10 minutes from the centre. Step-free access, quiet room and childcare on request. = Eine restaurierte Fabrikhalle, 10 Minuten vom Zentrum. Stufenloser Zugang, Ruheraum und Kinderbetreuung auf Anfrage. | Une usine rénovée à 10 minutes du centre. Accès sans marches, salle calme et garde d’enfants sur demande. | Una fábrica restaurada a 10 minutos del centro. Acceso sin escalones, sala tranquila y guardería a petición. | Obnovená tovární hala 10 minut od centra. Bezbariérový přístup, tichá místnost a hlídání dětí na požádání. | Odnowiona hala fabryczna 10 minut od centrum. Wejście bez schodów, cichy pokój i opieka nad dziećmi na życzenie.
Get your ticket = Jetzt Ticket sichern | Prenez votre billet | Consigue tu entrada | Kupte si vstupenku | Kup bilet
Early bird until 31 July · buildsummit.example = Frühbucherpreis bis 31. Juli · buildsummit.example | Tarif réduit jusqu’au 31 juillet · buildsummit.example | Precio reducido hasta el 31 de julio · buildsummit.example | Zvýhodněná cena do 31. července · buildsummit.example | Niższa cena do 31 lipca · buildsummit.example
Register now = Jetzt anmelden | S’inscrire | Inscríbete | Registrovat se | Zapisz się
Show the QR code on the screen if the venue has one. = Falls vorhanden, den QR-Code zeigen. | Affichez le QR code s’il y en a un. | Muestra el código QR si hay uno. | Pokud máte QR kód, ukažte ho. | Pokaż kod QR, jeśli go masz.
`;

const col = COLUMNS.indexOf(LANG);
let table = null;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = m => new Intl.DateTimeFormat(LANG, { month: 'short' }).format(new Date(2027, MONTHS.indexOf(m), 1));
const UNIT = { M: { de: 'Mio.', cs: 'mil.', pl: 'mln', fr: 'M', es: 'M' }, B: { de: 'Mrd.', cs: 'mld.', pl: 'mld', fr: 'Md', es: 'mil M' } };

/** €4.8M, 1,240, 1.8% and months in the language's own form. */
function special(s) {
  const m = /^(€?)(\d[\d,]*(?:\.\d+)?)([MB]?)(%?)$/.exec(s);
  if (m) {
    const n = new Intl.NumberFormat(LANG).format(+m[2].replace(/,/g, ''));
    const unit = m[3] ? ` ${UNIT[m[3]][LANG]}` : '';
    return `${n}${unit}${m[1] ? (unit && 'fres'.includes(LANG) ? '€' : ' €') : ''}${m[4] ? (LANG === 'pl' ? '%' : ' %') : ''}`;
  }
  const parts = s.split(' – ');
  if (parts.every(p => MONTHS.includes(p))) return parts.map(month).join(' – ');
  return null;
}

export function templateText(s) {
  if (col < 0 || !s) return s;
  table ||= new Map(TEXT.trim().split('\n').map(l => { const i = l.indexOf(' = '); return [l.slice(0, i), l.slice(i + 3).split(' | ')]; }));
  return table.get(s)?.[col] ?? special(s) ?? s;
}

/** Puts a freshly built deck into the visitor's language. */
export function translateDeck(deck) {
  if (col < 0) return deck;
  const T = templateText;
  for (const s of deck.slides) {
    s.notes = T(s.notes);
    for (const o of s.objects) {
      const before = o.paras?.[0].runs[0].t.length;
      for (const p of o.paras || []) for (const r of p.runs) r.t = T(r.t);
      // Big numbers grow in other languages (€6.2B, 6,2 Mrd. €): keep them on one line
      const now = o.paras?.[0].runs[0].t.length;
      if (o.size >= 40 && before < 6 && now > 6) o.size = Math.round(o.size * Math.max(0.6, 6.5 / now));
      if (o.rows) o.rows = o.rows.map(r => r.map(c => T(c)));
      if (o.type === 'chart') { o.title = T(o.title); o.data.categories = o.data.categories.map(T); o.data.series.forEach(x => { x.name = T(x.name); }); }
    }
  }
  return deck;
}
