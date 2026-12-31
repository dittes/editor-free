// samples.js
// The sample texts of the blocks, starter pages, e-mails and inserted elements in the
// language of the interface. blocks.js is written in English; localize() swaps the texts.
// One line per text: English, German, French, Spanish, Czech, Polish.

import { LANG } from './i18n.js';

const TEXTS = `
Features|Funktionen|Fonctionnalités|Características|Funkce|Funkcje
Pricing|Preise|Tarifs|Precios|Ceník|Cennik
FAQ|FAQ|FAQ|FAQ|FAQ|FAQ
Contact|Kontakt|Contact|Contacto|Kontakt|Kontakt
About|Über mich|À propos|Sobre mí|O mně|O mnie
Work|Arbeiten|Projets|Trabajos|Práce|Prace
Get started|Jetzt starten|Commencer|Empezar|Začít|Zacznij
Hire me|Anfragen|Me contacter|Contrátame|Spolupráce|Współpraca
New · Version 2.0|Neu · Version 2.0|Nouveau · Version 2.0|Novedad · Versión 2.0|Novinka · Verze 2.0|Nowość · Wersja 2.0
Build something people love|Etwas schaffen, das Menschen lieben|Créez quelque chose que les gens adorent|Crea algo que a la gente le encante|Vytvořte něco, co si lidé zamilují|Stwórz coś, co ludzie pokochają
A short sentence that explains what you offer and why it matters. Keep it clear and friendly.|Ein kurzer Satz, der sagt, was Sie anbieten und warum es zählt. Klar und freundlich.|Une phrase courte qui explique ce que vous proposez et pourquoi c’est utile. Restez clair et chaleureux.|Una frase corta que explique qué ofreces y por qué importa. Clara y cercana.|Krátká věta, která vysvětlí, co nabízíte a proč na tom záleží. Jasně a přátelsky.|Krótkie zdanie o tym, co oferujesz i dlaczego to ważne. Jasno i przyjaźnie.
Start for free|Kostenlos starten|Essayer gratuitement|Empieza gratis|Začít zdarma|Zacznij za darmo
See how it works|So funktioniert es|Voir comment ça marche|Mira cómo funciona|Jak to funguje|Zobacz, jak to działa
Designer &amp; developer|Design &amp; Entwicklung|Design &amp; développement|Diseño y desarrollo|Design a vývoj|Projektowanie i programowanie
Hi, I'm {name}. I design calm, useful things.|Hallo, ich bin {name}. Ich gestalte ruhige, nützliche Dinge.|Bonjour, je suis {name}. Je conçois des choses simples et utiles.|Hola, soy {name}. Diseño cosas sencillas y útiles.|Dobrý den, jmenuji se {name}. Navrhuji klidné a užitečné věci.|Cześć, nazywam się {name}. Projektuję spokojne, przydatne rzeczy.
I help small teams turn ideas into products people enjoy. Currently open for new projects.|Ich helfe kleinen Teams, aus Ideen Produkte zu machen, die Freude bereiten. Zurzeit offen für neue Projekte.|J’aide de petites équipes à transformer leurs idées en produits agréables à utiliser. Disponible pour de nouveaux projets.|Ayudo a equipos pequeños a convertir ideas en productos que gustan. Ahora acepto nuevos proyectos.|Pomáhám malým týmům měnit nápady v produkty, které lidi těší. Nyní mám volno pro nové projekty.|Pomagam małym zespołom zamieniać pomysły w produkty, które cieszą. Przyjmuję nowe projekty.
See my work|Meine Arbeiten ansehen|Voir mes projets|Ver mis trabajos|Prohlédnout práce|Zobacz moje prace
Contact me|Kontakt aufnehmen|Me contacter|Contáctame|Napište mi|Napisz do mnie
Everything you need, nothing you don't|Alles, was Sie brauchen, und nichts, was stört|Tout ce qu’il faut, rien de superflu|Todo lo que necesitas y nada que sobre|Vše, co potřebujete, a nic navíc|Wszystko, czego potrzebujesz, i nic zbędnego
Three reasons people choose us. Replace them with yours.|Drei Gründe, die für uns sprechen. Ersetzen Sie sie durch Ihre eigenen.|Trois raisons de nous choisir. Remplacez-les par les vôtres.|Tres razones para elegirnos. Cámbialas por las tuyas.|Tři důvody, proč si vybrat nás. Nahraďte je svými.|Trzy powody, by wybrać nas. Zastąp je własnymi.
Fast by default|Von Anfang an schnell|Rapide par nature|Rápido desde el principio|Rychlé od základu|Szybkość w standardzie
Pages load in a blink on every device, even on slow connections.|Seiten laden auf jedem Gerät im Nu, auch bei langsamer Verbindung.|Les pages se chargent en un clin d’œil sur tous les appareils, même avec une connexion lente.|Las páginas cargan al instante en cualquier dispositivo, incluso con una conexión lenta.|Stránky se na každém zařízení načtou okamžitě, i při pomalém připojení.|Strony wczytują się w mgnieniu oka na każdym urządzeniu, nawet przy wolnym łączu.
Private and secure|Privat und sicher|Privé et sûr|Privado y seguro|Soukromé a bezpečné|Prywatnie i bezpiecznie
Your data stays yours. No tracking, no surprises, no small print.|Ihre Daten bleiben Ihre Daten. Kein Tracking, keine Überraschungen, kein Kleingedrucktes.|Vos données restent les vôtres. Pas de pistage, pas de surprise, pas de petites lignes.|Tus datos siguen siendo tuyos. Sin rastreo, sin sorpresas, sin letra pequeña.|Vaše data zůstávají vaše. Žádné sledování, žádná překvapení, žádný drobný tisk.|Twoje dane pozostają twoje. Bez śledzenia, bez niespodzianek, bez drobnego druku.
Grows with you|Wächst mit Ihnen|Évolue avec vous|Crece contigo|Roste s vámi|Rośnie razem z tobą
Start small and add more when you need it. No migrations, no stress.|Klein anfangen und erweitern, wenn Sie mehr brauchen. Ohne Umzug, ohne Stress.|Commencez petit et ajoutez ce qu’il faut au bon moment. Sans migration, sans stress.|Empieza poco a poco y amplía cuando lo necesites. Sin migraciones, sin estrés.|Začněte v malém a přidávejte, až budete potřebovat. Bez stěhování, bez stresu.|Zacznij od małego i dodawaj, gdy potrzebujesz. Bez migracji, bez stresu.
Simple, honest pricing|Einfache, ehrliche Preise|Des tarifs simples et honnêtes|Precios sencillos y claros|Jednoduché a férové ceny|Proste, uczciwe ceny
Start free. Upgrade when you're ready.|Kostenlos starten. Später erweitern, wenn es passt.|Commencez gratuitement. Changez de formule quand vous voulez.|Empieza gratis. Amplía cuando quieras.|Začněte zdarma. Na vyšší tarif přejděte, až budete chtít.|Zacznij za darmo. Przejdź wyżej, kiedy zechcesz.
Starter|Start|Découverte|Inicial|Start|Start
/month|/Monat|/mois|/mes|/měsíc|/miesiąc
1 project|1 Projekt|1 projet|1 proyecto|1 projekt|1 projekt
Community support|Hilfe aus der Community|Aide de la communauté|Ayuda de la comunidad|Podpora komunity|Pomoc społeczności
Basic analytics|Einfache Statistik|Statistiques de base|Estadísticas básicas|Základní statistiky|Podstawowe statystyki
Choose Starter|Start wählen|Choisir Découverte|Elegir Inicial|Vybrat Start|Wybierz Start
Most popular|Am beliebtesten|Le plus choisi|El más popular|Nejoblíbenější|Najpopularniejszy
Pro|Pro|Pro|Pro|Pro|Pro
Unlimited projects|Unbegrenzt viele Projekte|Projets illimités|Proyectos ilimitados|Neomezené projekty|Projekty bez limitu
Priority support|Schnelle Hilfe|Assistance prioritaire|Asistencia prioritaria|Přednostní podpora|Pomoc priorytetowa
Advanced analytics|Ausführliche Statistik|Statistiques avancées|Estadísticas avanzadas|Podrobné statistiky|Rozbudowane statystyki
Choose Pro|Pro wählen|Choisir Pro|Elegir Pro|Vybrat Pro|Wybierz Pro
Team|Team|Équipe|Equipo|Tým|Zespół
Everything in Pro|Alles aus Pro|Tout ce qu’offre Pro|Todo lo de Pro|Vše z tarifu Pro|Wszystko z planu Pro
10 team members|10 Teammitglieder|10 membres d’équipe|10 miembros del equipo|10 členů týmu|10 członków zespołu
Single sign-on|Zentrale Anmeldung (SSO)|Connexion unique (SSO)|Inicio de sesión único|Jednotné přihlášení (SSO)|Logowanie jednokrotne (SSO)
Choose Team|Team wählen|Choisir Équipe|Elegir Equipo|Vybrat Tým|Wybierz Zespół
Testimonials|Kundenstimmen|Témoignages|Opiniones|Reference|Opinie
Loved by people like you|Das sagen unsere Kunden|Ils nous font confiance|Lo que dicen nuestros clientes|Co říkají naši zákazníci|Co mówią nasi klienci
“We launched in a weekend. It just works, and our customers noticed.”|„In einem Wochenende waren wir online. Es funktioniert einfach, und unsere Kunden haben es gemerkt.“|« Tout était en ligne en un week-end. Ça marche, et nos clients l’ont remarqué. »|«Lo lanzamos en un fin de semana. Funciona sin más, y nuestros clientes lo han notado».|„Spustili jsme to za víkend. Prostě to funguje a zákazníci si toho všimli.“|„Ruszyliśmy w jeden weekend. To po prostu działa, a nasi klienci to zauważyli”.
Founder, Brightside|Gründung, Brightside|Fondation, Brightside|Dirección, Brightside|Vedení, Brightside|Zarząd, Brightside
“The best tool we've adopted this year. Clear, quick and a joy to use.”|„Das beste Werkzeug, das wir dieses Jahr eingeführt haben. Klar, schnell und eine Freude.“|« Le meilleur outil que nous ayons adopté cette année. Clair, rapide et agréable. »|«La mejor herramienta que hemos adoptado este año. Clara, rápida y un placer de usar».|„Nejlepší nástroj, který jsme letos zavedli. Přehledný, rychlý a radost používat.“|„Najlepsze narzędzie, jakie wdrożyliśmy w tym roku. Przejrzyste, szybkie i przyjemne”.
Product lead, Northwind|Produktleitung, Northwind|Direction produit, Northwind|Dirección de producto, Northwind|Vedení produktu, Northwind|Dział produktu, Northwind
“Support answered in minutes. I didn't know software could feel this friendly.”|„Die Antwort kam nach wenigen Minuten. So freundlich kann Software sein.“|« Réponse en quelques minutes. Un logiciel peut donc être aussi chaleureux. »|«Respondieron en minutos. No sabía que un programa podía ser tan amable».|„Podpora odpověděla během pár minut. Software může být i takhle přátelský.“|„Odpowiedź przyszła po kilku minutach. Oprogramowanie też może być tak przyjazne”.
Designer, Studio Ro|Design, Studio Ro|Design, Studio Ro|Diseño, Studio Ro|Design, Studio Ro|Projektowanie, Studio Ro
Frequently asked questions|Häufige Fragen|Questions fréquentes|Preguntas frecuentes|Časté dotazy|Najczęstsze pytania
Is there a free plan?|Gibt es ein kostenloses Angebot?|Y a-t-il une formule gratuite ?|¿Hay un plan gratuito?|Existuje tarif zdarma?|Czy jest plan bezpłatny?
Yes. The Starter plan is free forever, with no credit card needed.|Ja. Start ist dauerhaft kostenlos, ganz ohne Kreditkarte.|Oui. La formule Découverte est gratuite pour toujours, sans carte bancaire.|Sí. El plan Inicial es gratis para siempre y no pide tarjeta.|Ano. Tarif Start je navždy zdarma a nepotřebujete platební kartu.|Tak. Plan Start jest bezpłatny na zawsze i nie wymaga karty.
Can I cancel at any time?|Kann ich jederzeit kündigen?|Puis-je résilier à tout moment ?|¿Puedo cancelar cuando quiera?|Mohu kdykoli skončit?|Czy mogę zrezygnować w każdej chwili?
Of course. You can cancel or change your plan with one click.|Natürlich. Sie können mit einem Klick kündigen oder wechseln.|Bien sûr. Un clic suffit pour résilier ou changer de formule.|Claro. Puedes cancelar o cambiar de plan con un clic.|Samozřejmě. Tarif zrušíte nebo změníte jedním kliknutím.|Oczywiście. Plan anulujesz lub zmienisz jednym kliknięciem.
Where is my data stored?|Wo werden meine Daten gespeichert?|Où sont stockées mes données ?|¿Dónde se guardan mis datos?|Kde jsou uložena moje data?|Gdzie są przechowywane moje dane?
Explain where and how you keep data safe. Short and clear answers build trust.|Erklären Sie, wo und wie Sie Daten schützen. Kurze, klare Antworten schaffen Vertrauen.|Expliquez où et comment vous protégez les données. Des réponses courtes et claires inspirent confiance.|Explica dónde y cómo proteges los datos. Las respuestas cortas y claras dan confianza.|Vysvětlete, kde a jak data chráníte. Krátké a jasné odpovědi budují důvěru.|Wyjaśnij, gdzie i jak chronisz dane. Krótkie i jasne odpowiedzi budują zaufanie.
Ready to get started?|Bereit loszulegen?|On commence ?|¿Empezamos?|Můžeme začít?|Zaczynamy?
Join thousands of happy customers. It takes less than a minute.|Schließen Sie sich tausenden zufriedenen Kunden an. Es dauert keine Minute.|Rejoignez des milliers de clients satisfaits. Cela prend moins d’une minute.|Únete a miles de clientes satisfechos. Tardas menos de un minuto.|Přidejte se k tisícům spokojených zákazníků. Nezabere to ani minutu.|Dołącz do tysięcy zadowolonych klientów. Zajmie to mniej niż minutę.
Create your account|Konto erstellen|Créer un compte|Crear una cuenta|Vytvořit účet|Załóż konto
Made with care. Built in your browser.|Mit Sorgfalt gemacht.|Fait avec soin.|Hecho con cuidado.|Vytvořeno s péčí.|Zrobione z troską.
© 2026 Brand. All rights reserved.|© 2026 Brand. Alle Rechte vorbehalten.|© 2026 Brand. Tous droits réservés.|© 2026 Brand. Todos los derechos reservados.|© 2026 Brand. Všechna práva vyhrazena.|© 2026 Brand. Wszelkie prawa zastrzeżone.
A heading for this section|Eine Überschrift für diesen Abschnitt|Un titre pour cette section|Un título para esta sección|Nadpis této části|Nagłówek tej sekcji
Write a few sentences here. Double-click any text to change it, and use the panel on the right to adjust spacing, colours and fonts.|Schreib hier ein paar Sätze. Mit einem Doppelklick änderst du jeden Text, rechts passt du Abstände, Farben und Schriften an.|Écrivez quelques phrases ici. Double-cliquez sur un texte pour le modifier et réglez les espacements, les couleurs et les polices à droite.|Escribe aquí unas frases. Haz doble clic en cualquier texto para cambiarlo y ajusta espacios, colores y fuentes a la derecha.|Napište sem pár vět. Dvojklikem změníte kterýkoli text, vpravo upravíte mezery, barvy a písma.|Napisz tu kilka zdań. Kliknij dwukrotnie dowolny tekst, aby go zmienić, a po prawej dostosuj odstępy, kolory i czcionki.
Short paragraphs are easier to read on phones. Use headings to break long pages into parts.|Kurze Absätze lesen sich auf dem Handy leichter. Überschriften gliedern lange Seiten.|Les paragraphes courts se lisent mieux sur téléphone. Des titres découpent les longues pages.|Los párrafos cortos se leen mejor en el móvil. Usa títulos para dividir las páginas largas.|Krátké odstavce se na telefonu čtou lépe. Dlouhé stránky rozdělte nadpisy.|Krótkie akapity łatwiej czyta się na telefonie. Długie strony podziel nagłówkami.
Selected work|Ausgewählte Arbeiten|Sélection de projets|Trabajos destacados|Vybrané práce|Wybrane prace
Recent projects|Aktuelle Projekte|Projets récents|Proyectos recientes|Nedávné projekty|Ostatnie projekty
Project one|Projekt eins|Projet un|Proyecto uno|První projekt|Projekt pierwszy
Project two|Projekt zwei|Projet deux|Proyecto dos|Druhý projekt|Projekt drugi
Project three|Projekt drei|Projet trois|Proyecto tres|Třetí projekt|Projekt trzeci
Project four|Projekt vier|Projet quatre|Proyecto cuatro|Čtvrtý projekt|Projekt czwarty
Branding · 2026|Markenauftritt · 2026|Identité de marque · 2026|Imagen de marca · 2026|Značka · 2026|Identyfikacja marki · 2026
Web design · 2025|Webdesign · 2025|Web design · 2025|Diseño web · 2025|Webdesign · 2025|Strona WWW · 2025
Illustration · 2025|Illustration · 2025|Illustration · 2025|Ilustración · 2025|Ilustrace · 2025|Ilustracja · 2025
App design · 2024|App-Design · 2024|Design d’application · 2024|Diseño de app · 2024|Design aplikace · 2024|Projekt aplikacji · 2024
Hi, nice to meet you|Hallo, schön, dass Sie da sind|Bonjour et bienvenue|Hola, me alegra que estés aquí|Dobrý den, těší mě|Cześć, miło cię poznać
Tell visitors who you are, what you do and what you care about.|Erzählen Sie, wer Sie sind, was Sie tun und was Ihnen wichtig ist.|Dites qui vous êtes, ce que vous faites et ce qui compte pour vous.|Cuenta quién eres, qué haces y qué te importa.|Řekněte návštěvníkům, kdo jste, co děláte a na čem vám záleží.|Opowiedz, kim jesteś, czym się zajmujesz i co jest dla ciebie ważne.
Add a second paragraph with a little more detail, such as clients you have worked with or how you like to work.|Ein zweiter Absatz bietet Platz für mehr: für wen Sie gearbeitet haben oder wie Sie gern arbeiten.|Ajoutez un second paragraphe avec plus de détails, par exemple vos clients ou votre façon de travailler.|Añade un segundo párrafo con más detalles, como los clientes con los que has trabajado o tu forma de trabajar.|Přidejte druhý odstavec s podrobnostmi, třeba pro koho jste pracovali nebo jak pracujete rádi.|Dodaj drugi akapit z większą liczbą szczegółów, na przykład o klientach lub o tym, jak lubisz pracować.
Get in touch|Kontakt aufnehmen|Me contacter|Ponte en contacto|Napište mi|Skontaktuj się
Portrait|Porträt|Portrait|Retrato|Portrét|Portret
Let's work together|Lassen Sie uns zusammenarbeiten|Travaillons ensemble|Trabajemos juntos|Pojďme spolupracovat|Pracujmy razem
Send a message and I'll reply within two working days.|Schreiben Sie mir, ich antworte innerhalb von zwei Werktagen.|Envoyez un message, je réponds sous deux jours ouvrés.|Envía un mensaje y responderé en dos días laborables.|Pošlete zprávu, odpovím do dvou pracovních dnů.|Wyślij wiadomość, odpowiem w ciągu dwóch dni roboczych.
Name|Name|Nom|Nombre|Jméno|Imię i nazwisko
E-mail|E-Mail|E-mail|Correo electrónico|E-mail|E-mail
Message|Nachricht|Message|Mensaje|Zpráva|Wiadomość
Send message|Nachricht senden|Envoyer le message|Enviar mensaje|Odeslat zprávu|Wyślij wiadomość
Your Name|Ihr Name|Votre nom|Tu nombre|Vaše jméno|Twoje imię
Designer, writer and coffee enthusiast. All my links in one place.|Gestalten, schreiben, Kaffee trinken. Alle meine Links an einem Ort.|Design, écriture et café. Tous mes liens au même endroit.|Diseño, textos y mucho café. Todos mis enlaces en un solo lugar.|Design, psaní a dobrá káva. Všechny mé odkazy na jednom místě.|Projekty, teksty i dobra kawa. Wszystkie moje linki w jednym miejscu.
My latest project|Mein neuestes Projekt|Mon dernier projet|Mi último proyecto|Můj nejnovější projekt|Mój najnowszy projekt
Read my blog|Mein Blog|Lire mon blog|Lee mi blog|Můj blog|Mój blog
Shop my prints|Meine Drucke kaufen|Acheter mes tirages|Compra mis láminas|Koupit mé tisky|Kup moje plakaty
Say hello|Hallo sagen|Dire bonjour|Saluda|Pozdravit|Przywitaj się
Profile picture|Profilbild|Photo de profil|Foto de perfil|Profilový obrázek|Zdjęcie profilowe
Coming soon|Demnächst|Bientôt|Próximamente|Již brzy|Już wkrótce
Something exciting is on its way|Etwas Spannendes ist unterwegs|Quelque chose de passionnant arrive|Algo emocionante está en camino|Chystá se něco zajímavého|Nadchodzi coś ekscytującego
{name} is coming soon|{name} kommt bald|{name} arrive bientôt|{name} llega pronto|{name} už brzy|{name} już wkrótce
We're putting the finishing touches on it. Leave your e-mail and be the first to know when we launch.|Wir sind beim Feinschliff. Hinterlassen Sie Ihre E-Mail-Adresse und erfahren Sie als Erste, wann es losgeht.|Nous mettons la dernière main. Laissez votre e-mail et soyez les premiers informés du lancement.|Estamos dando los últimos retoques. Deja tu correo y te avisaremos antes que a nadie.|Dolaďujeme poslední detaily. Nechte nám svůj e-mail a o spuštění se dozvíte jako první.|Dopracowujemy ostatnie szczegóły. Zostaw swój e-mail, a dowiesz się o starcie jako pierwsza osoba.
you@example.com|name@example.com|vous@example.com|tu@example.com|vy@example.com|ty@example.com
E-mail address|E-Mail-Adresse|Adresse e-mail|Dirección de correo|E-mailová adresa|Adres e-mail
Notify me|Benachrichtigen|Me prévenir|Avísame|Dejte mi vědět|Powiadom mnie
No spam. Unsubscribe at any time.|Kein Spam. Jederzeit abbestellbar.|Pas de spam. Désinscription à tout moment.|Sin spam. Date de baja cuando quieras.|Žádný spam. Odhlásit se můžete kdykoli.|Bez spamu. Wypiszesz się w każdej chwili.
{name} – Build something people love|{name} – Etwas schaffen, das Menschen lieben|{name} – Créez quelque chose que les gens adorent|{name} – Crea algo que a la gente le encante|{name} – Vytvořte něco, co si lidé zamilují|{name} – Stwórz coś, co ludzie pokochają
{name} helps you launch faster. Simple pricing, friendly support and everything you need to grow.|{name} bringt Sie schneller ans Ziel. Einfache Preise, freundliche Hilfe und alles, was Sie zum Wachsen brauchen.|{name} vous aide à démarrer plus vite. Tarifs simples, aide chaleureuse et tout ce qu’il faut pour grandir.|{name} te ayuda a empezar antes. Precios sencillos, atención cercana y todo lo necesario para crecer.|{name} vám pomůže začít rychleji. Jednoduché ceny, přátelská podpora a vše, co potřebujete k růstu.|{name} pomaga szybciej wystartować. Proste ceny, przyjazna pomoc i wszystko, czego trzeba do rozwoju.
{name} – Portfolio|{name} – Portfolio|{name} – Portfolio|{name} – Portafolio|{name} – Portfolio|{name} – Portfolio
Selected work, projects and contact details of {name}.|Ausgewählte Arbeiten, Projekte und Kontakt von {name}.|Travaux choisis, projets et coordonnées de {name}.|Trabajos destacados, proyectos y contacto de {name}.|{name}: vybrané práce, projekty a kontakt.|{name}: wybrane prace, projekty i kontakt.
{name} – Links|{name} – Links|{name} – Liens|{name} – Enlaces|{name} – Odkazy|{name} – Linki
All links of {name} in one place.|Alle Links von {name} an einem Ort.|Tous les liens de {name} au même endroit.|Todos los enlaces de {name} en un solo lugar.|{name}: všechny odkazy na jednom místě.|{name}: wszystkie linki w jednym miejscu.
{name} – Coming soon|{name} – Demnächst|{name} – Bientôt|{name} – Próximamente|{name} – Již brzy|{name} – Już wkrótce
{name} is launching soon. Sign up to be the first to know.|{name} startet bald. Tragen Sie sich ein und erfahren Sie es zuerst.|{name} arrive bientôt. Inscrivez-vous pour être informé en premier.|{name} llega pronto. Apúntate y te avisaremos primero.|{name} brzy začíná. Přihlaste se a dozvíte se to jako první.|{name} rusza wkrótce. Zapisz się, aby wiedzieć pierwszym.
Hero image|Titelbild|Image d’en-tête|Imagen principal|Úvodní obrázek|Zdjęcie główne
A heading for this part|Eine Überschrift für diesen Teil|Un titre pour cette partie|Un título para esta parte|Nadpis této části|Nagłówek tej części
Write your message here. Keep paragraphs short: most people read e-mails on their phones.|Schreib hier deine Nachricht. Halte die Absätze kurz: Die meisten lesen E-Mails auf dem Handy.|Écrivez votre message ici. Faites des paragraphes courts : la plupart des gens lisent leurs e-mails sur téléphone.|Escribe aquí tu mensaje. Usa párrafos cortos: la mayoría lee el correo en el móvil.|Sem napište svou zprávu. Odstavce ať jsou krátké: většina lidí čte e-maily na telefonu.|Napisz tu swoją wiadomość. Pisz krótkie akapity: większość osób czyta e-maile na telefonie.
Call to action|Mehr erfahren|En savoir plus|Más información|Zjistit více|Dowiedz się więcej
First point|Erster Punkt|Premier point|Primer punto|První bod|Punkt pierwszy
Something worth knowing, in one or two sentences.|Etwas Wissenswertes in ein, zwei Sätzen.|Une information utile, en une ou deux phrases.|Algo que vale la pena saber, en una o dos frases.|Něco, co stojí za to vědět, v jedné či dvou větách.|Coś, co warto wiedzieć, w jednym lub dwóch zdaniach.
Second point|Zweiter Punkt|Deuxième point|Segundo punto|Druhý bod|Punkt drugi
Another thing worth knowing, kept just as short.|Noch etwas Wissenswertes, genauso kurz.|Une autre information utile, tout aussi brève.|Otra cosa que vale la pena saber, igual de breve.|Další užitečná věc, stejně stručně.|Kolejna ważna rzecz, równie krótko.
Brand · 123 Example Street · 10115 Berlin|Brand · Musterstraße 12 · 10115 Berlin|Brand · 12 rue de l’Exemple · 75001 Paris|Brand · Calle Ejemplo 12 · 28001 Madrid|Brand · Ukázková 12 · 110 00 Praha|Brand · ul. Przykładowa 12 · 00-001 Warszawa
You get this e-mail because you signed up on our website.|Sie erhalten diese E-Mail, weil Sie sich auf unserer Website angemeldet haben.|Vous recevez cet e-mail parce que vous vous êtes inscrit sur notre site.|Recibes este correo porque te apuntaste en nuestra web.|Tento e-mail dostáváte, protože jste se přihlásili na našem webu.|Otrzymujesz ten e-mail, ponieważ zapisano ten adres na naszej stronie.
Unsubscribe|Abmelden|Se désinscrire|Darse de baja|Odhlásit odběr|Wypisz się
Welcome to {name}!|Willkommen bei {name}!|Bienvenue chez {name} !|¡Te damos la bienvenida a {name}!|{name} vás vítá!|{name} wita!
Big news: something new is here|Große Neuigkeiten: Es gibt etwas Neues|Grande nouvelle : il y a du nouveau|Gran noticia: hay algo nuevo|Velká novinka: máme něco nového|Ważna wiadomość: mamy coś nowego
Find out more|Mehr erfahren|En savoir plus|Más información|Zjistit více|Dowiedz się więcej
Our news this month|Unsere Neuigkeiten in diesem Monat|Nos nouvelles du mois|Nuestras novedades del mes|Naše novinky tohoto měsíce|Nasze wieści w tym miesiącu
Something new for you|Etwas Neues für Sie|Du nouveau pour vous|Algo nuevo para ti|Něco nového pro vás|Coś nowego dla ciebie
Welcome aboard!|Willkommen an Bord!|Bienvenue à bord !|¡Te damos la bienvenida!|Vítejte na palubě!|Witamy na pokładzie!
{subject} – a short preview line shown in the inbox.|{subject} – eine kurze Vorschauzeile für den Posteingang.|{subject} – une courte ligne d’aperçu affichée dans la boîte de réception.|{subject}: una breve línea de vista previa para la bandeja de entrada.|{subject} – krátký náhled zobrazený ve schránce.|{subject} – krótki podgląd widoczny w skrzynce.
New heading|Neue Überschrift|Nouveau titre|Título nuevo|Nový nadpis|Nowy nagłówek
New paragraph. Double-click to write your text.|Neuer Absatz. Doppelklicke, um deinen Text zu schreiben.|Nouveau paragraphe. Double-cliquez pour écrire votre texte.|Párrafo nuevo. Haz doble clic para escribir tu texto.|Nový odstavec. Dvojklikem napíšete svůj text.|Nowy akapit. Kliknij dwukrotnie, aby wpisać tekst.
Button|Button|Bouton|Botón|Tlačítko|Przycisk
First item|Erster Punkt|Premier élément|Primer elemento|První položka|Pierwszy element
Second item|Zweiter Punkt|Deuxième élément|Segundo elemento|Druhá položka|Drugi element
Third item|Dritter Punkt|Troisième élément|Tercer elemento|Třetí položka|Trzeci element
First column|Erste Spalte|Première colonne|Primera columna|První sloupec|Pierwsza kolumna
Some text for the first column.|Etwas Text für die erste Spalte.|Un peu de texte pour la première colonne.|Un poco de texto para la primera columna.|Text pro první sloupec.|Tekst do pierwszej kolumny.
Second column|Zweite Spalte|Deuxième colonne|Segunda columna|Druhý sloupec|Druga kolumna
Some text for the second column.|Etwas Text für die zweite Spalte.|Un peu de texte pour la deuxième colonne.|Un poco de texto para la segunda columna.|Text pro druhý sloupec.|Tekst do drugiej kolumny.
`;

const COLUMN = ['en', 'de', 'fr', 'es', 'cs', 'pl'].indexOf(LANG);
const TABLE = new Map(TEXTS.trim().split('\n').map(l => l.split('|')).map(c => [c[0], c[COLUMN] ?? c[0]]));

/** One sample text in the language of the interface; anything unknown stays as it is. */
export const sample = s => TABLE.get(s) ?? s;
export const hasSample = s => TABLE.has(s);

const swap = s => { const k = s.replace(/\s+/g, ' ').trim(); return TABLE.has(k) ? s.match(/^\s*/)[0] + TABLE.get(k) + s.match(/\s*$/)[0] : s; };

/** The sample texts in a piece of HTML: between tags, and in alt, placeholder and aria-label. */
export const localize = html => (COLUMN <= 0 ? html : html
  .replace(/(^|>)([^<>]+)(?=<|$)/g, (_, a, s) => a + swap(s))
  .replace(/\b(alt|placeholder|aria-label)="([^"]+)"/g, (_, a, s) => `${a}="${swap(s)}"`));
