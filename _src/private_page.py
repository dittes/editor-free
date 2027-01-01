"""The page that shows visitors how to check for themselves that their files stay on their device (/private-files/).

Only claim what the site really does. shared/tests/private.mjs checks it: every editor opens and saves a file with the
connection off, no request goes to another address, none carries data. If you add a service, a download or a
count, change the table here, the privacy page and the CSP in build.py too.
"""
import html

e = lambda s: html.escape(str(s), quote=True)
REPO = "https://github.com/dittes/editor-free"
COUNTER = "editor-free.goatcounter.com"

SLUGS = {"en": "private-files", "de": "dateien-bleiben-privat", "fr": "fichiers-prives", "es": "archivos-privados",
         "cs": "soukrome-soubory", "pl": "prywatne-pliki"}

# link: the link to this page in the editors is in shared/suite.js, with the same words
P = {
"en": {
    "link": "How to check this", "name": "Check that your files stay private",
    "title": "Check for Yourself That Your Files Stay Private | editor-free.com",
    "desc": "Two short tests show that editor-free.com never uploads your files: switch off the internet and keep working, or watch every connection in your browser.",
    "h1": "Check for yourself that your files stay with you",
    "lead": "Many online editors send your file to a server. The editors here work on your own device. You don't have to take our word for it: two short tests show it.",
    "t1": "Test 1: Switch off the internet", "t1p": "The simplest proof, on a computer or a phone. Without a connection, nothing can be uploaded. The editor keeps working anyway.",
    "pick": "Editor for the test", "s1": "Open the editor and wait until it is stored on your device.", "open": "Open {name}",
    "wait": "Not opened yet", "loading": "Being stored on your device. Come back to this page in a few seconds.", "ready": "{name} is stored on your device. You can go offline now.",
    "slow": "This is taking longer than usual. Keep the editor open for a moment. In a private window some browsers do not store anything, so use a normal window.",
    "s2": "Disconnect: turn on airplane mode, or switch off Wi-Fi and mobile data.", "on": "You are online", "off": "You are offline",
    "s3": "Go back to the editor. Open a file, change something and save it.", "s3p": "It works, because everything happens on your device. If you want to be strict, close the editor before you go online again.",
    "t2": "Test 2: Watch the connections", "t2p": "For a computer. Every browser can show each connection that a page makes.",
    "n1": "Open an editor and press F12, or Option + Command + I on a Mac. Choose the “Network” tab. In Safari, first turn on the features for web developers in the settings under “Advanced”.",
    "n2": "Open a file in the editor, work on it and save it. Each connection appears as a line.",
    "n3": "In Chrome, Edge or Firefox, type method:POST into the filter box. Uploads normally use this method. The list stays empty.",
    "see": "What you will see", "rows": [
        ["editor-free.com", "The editor itself: program, fonts and icons. They come to you."],
        [COUNTER, "The visitor count, one small request per page you open. It is explained below."],
        ["blob: / data:", "Not connections. This is how the browser passes your file around within the page."]],
    "net": "What does go over the network", "netp": "No website works without any connection. This is the complete list:", "items": [
        ["The editors come to you", "Your browser downloads the program from editor-free.com, which is hosted by GitHub. Like every web server, it sees your IP address."],
        ["AI models come to you as well", "Removing backgrounds or objects, automatic subtitles and text recognition need extra files, up to about 90 MB. They are downloaded from editor-free.com the first time you use the feature. Your photo, video or scan is not sent anywhere. Subtitle Studio can also translate with the translator built into your browser; the browser then gets the languages from its own maker, and your text stays on your device."],
        ["We count page views", "GoatCounter receives the address and title of our page, the page you came from and your screen size, and like every server your IP address and browser version. No cookies, no file names, no contents."],
        ["Addresses in your own pages", "If a web page or Markdown text that you open links to a picture on the internet, the preview in Website Studio or Text Studio loads it from there, as any browser would."]],
    "count_on": "Your visits are counted, without cookies.", "count_off": "Your visits are not counted in this browser.", "stop": "Don't count my visits", "start": "Count my visits again",
    "lock": "A lock you can read", "lockp": "Each editor page starts with an instruction to your browser: connections are allowed only to editor-free.com and to the visitor count. The browser itself blocks everything else. To see it, open an editor, show the page source (Ctrl + U, or Option + Command + U on a Mac) and look for “Content-Security-Policy”. In Website Studio and Text Studio the previews may also load pictures, fonts and scripts that your own pages link to.",
    "code": "The complete source code of this website is public, so anyone can read what it does.", "codeb": "Source code on GitHub",
    "other": "Try it with any other website", "otherp": "Both tests work everywhere. Open another online editor, disconnect and try to edit a file. If it stops working, your file is probably processed on a server. In the network view you can see it being sent.",
    "faq": [
        ["Could the page send my file later, when I am online again?", "The network test answers this: leave the network view open, reconnect and watch. No line with your file appears. If you close the editor before you reconnect, there is no open page left that could send anything."],
        ["Where are my recent files kept?", "In the storage of your browser, on your device only. “Clear list” on an editor's start page removes them. Do that on a shared computer, because others who use the same browser could see the list."],
        ["Why do I need the internet the first time?", "Because the editor has to get to your device. After that your browser keeps it, and it also opens without a connection."],
    ]},
"de": {
    "link": "So prüfst du das", "name": "Prüfen, dass Dateien privat bleiben",
    "title": "Prüf selbst, dass deine Dateien privat bleiben | editor-free.com",
    "desc": "Zwei kurze Tests zeigen, dass editor-free.com deine Dateien nie hochlädt: Internet ausschalten und weiterarbeiten, oder jede Verbindung im Browser ansehen.",
    "h1": "Prüf selbst, dass deine Dateien bei dir bleiben",
    "lead": "Viele Online-Editoren schicken deine Datei an einen Server. Die Editoren hier arbeiten auf deinem eigenen Gerät. Das musst du uns nicht glauben: Zwei kurze Tests zeigen es.",
    "t1": "Test 1: Internet ausschalten", "t1p": "Der einfachste Beweis, am Computer oder am Handy. Ohne Verbindung kann nichts hochgeladen werden. Der Editor arbeitet trotzdem weiter.",
    "pick": "Editor für den Test", "s1": "Öffne den Editor und warte, bis er auf deinem Gerät gespeichert ist.", "open": "{name} öffnen",
    "wait": "Noch nicht geöffnet", "loading": "Wird auf deinem Gerät gespeichert. Komm in ein paar Sekunden auf diese Seite zurück.", "ready": "{name} ist auf deinem Gerät gespeichert. Du kannst jetzt offline gehen.",
    "slow": "Das dauert länger als sonst. Lass den Editor noch einen Moment offen. In privaten Fenstern speichern manche Browser nichts, nimm deshalb ein normales Fenster.",
    "s2": "Trenn die Verbindung: Schalte den Flugmodus ein oder WLAN und mobile Daten aus.", "on": "Du bist online", "off": "Du bist offline",
    "s3": "Geh zurück zum Editor. Öffne eine Datei, ändere etwas und speichere sie.", "s3p": "Das klappt, weil alles auf deinem Gerät passiert. Wenn du es genau nehmen willst, schließ den Editor, bevor du wieder online gehst.",
    "t2": "Test 2: Verbindungen ansehen", "t2p": "Für den Computer. Jeder Browser kann alle Verbindungen anzeigen, die eine Seite aufbaut.",
    "n1": "Öffne einen Editor und drück F12, am Mac Option + Befehl + I. Wähle den Reiter „Netzwerk“. In Safari schaltest du vorher in den Einstellungen unter „Erweitert“ die Funktionen für Webentwickler ein.",
    "n2": "Öffne im Editor eine Datei, bearbeite sie und speichere sie. Jede Verbindung erscheint als Zeile.",
    "n3": "Tipp in Chrome, Edge oder Firefox method:POST in das Filterfeld. So werden Dateien normalerweise hochgeladen. Die Liste bleibt leer.",
    "see": "Das wirst du sehen", "rows": [
        ["editor-free.com", "Der Editor selbst: Programm, Schriften und Symbole. Sie kommen zu dir."],
        [COUNTER, "Die Besucherzählung, eine kleine Anfrage pro geöffneter Seite. Mehr dazu weiter unten."],
        ["blob: / data:", "Keine Verbindungen. So reicht der Browser deine Datei innerhalb der Seite weiter."]],
    "net": "Was wirklich übers Netz geht", "netp": "Ganz ohne Verbindung kommt keine Website aus. Das ist die vollständige Liste:", "items": [
        ["Die Editoren kommen zu dir", "Dein Browser lädt das Programm von editor-free.com herunter, gehostet bei GitHub. Wie jeder Webserver sieht er dabei deine IP-Adresse."],
        ["Auch die KI-Modelle kommen zu dir", "Hintergründe oder Objekte entfernen, automatische Untertitel und Texterkennung brauchen zusätzliche Dateien, bis etwa 90 MB. Sie werden beim ersten Benutzen von editor-free.com geladen. Dein Foto, Video oder Scan wird nirgendwohin geschickt. Subtitle Studio kann außerdem mit dem Übersetzer deines Browsers übersetzen; die Sprachen lädt der Browser dann von seinem Hersteller, dein Text bleibt auf deinem Gerät."],
        ["Wir zählen Seitenaufrufe", "GoatCounter erhält Adresse und Titel unserer Seite, die Seite, von der du kommst, und deine Bildschirmgröße, dazu wie jeder Server deine IP-Adresse und Browserversion. Keine Cookies, keine Dateinamen, keine Inhalte."],
        ["Adressen in deinen eigenen Seiten", "Wenn eine Webseite oder ein Markdown-Text, den du öffnest, auf ein Bild im Internet verweist, lädt die Vorschau in Website Studio oder Text Studio es von dort, wie jeder Browser."]],
    "count_on": "Deine Besuche werden gezählt, ohne Cookies.", "count_off": "Deine Besuche werden in diesem Browser nicht gezählt.", "stop": "Meine Besuche nicht zählen", "start": "Meine Besuche wieder zählen",
    "lock": "Ein Schloss, das du nachlesen kannst", "lockp": "Jede Editor-Seite beginnt mit einer Anweisung an deinen Browser: Verbindungen sind nur zu editor-free.com und zur Besucherzählung erlaubt. Alles andere blockiert der Browser selbst. So siehst du sie: Öffne einen Editor, zeig den Seitenquelltext an (Strg + U, am Mac Option + Befehl + U) und such nach „Content-Security-Policy“. In Website Studio und Text Studio darf die Vorschau zusätzlich Bilder, Schriften und Skripte laden, auf die deine eigenen Seiten verweisen.",
    "code": "Der komplette Quelltext dieser Website ist öffentlich. Jeder kann nachlesen, was sie tut.", "codeb": "Quelltext auf GitHub",
    "other": "Probier es mit jeder anderen Website", "otherp": "Beide Tests funktionieren überall. Öffne einen anderen Online-Editor, trenn die Verbindung und versuch, eine Datei zu bearbeiten. Geht es nicht weiter, wird deine Datei wahrscheinlich auf einem Server verarbeitet. In der Netzwerkansicht siehst du, wie sie verschickt wird.",
    "faq": [
        ["Könnte die Seite meine Datei später senden, wenn ich wieder online bin?", "Das beantwortet der Netzwerk-Test: Lass die Netzwerkansicht offen, verbinde dich wieder und schau zu. Es erscheint keine Zeile mit deiner Datei. Schließt du den Editor vor dem Verbinden, ist keine Seite mehr offen, die etwas senden könnte."],
        ["Wo liegen meine zuletzt geöffneten Dateien?", "Im Speicher deines Browsers, nur auf deinem Gerät. „Liste leeren“ auf der Startseite eines Editors entfernt sie. Mach das an einem gemeinsam genutzten Computer, denn wer denselben Browser benutzt, könnte die Liste sehen."],
        ["Warum brauche ich beim ersten Mal Internet?", "Weil der Editor erst auf dein Gerät kommen muss. Danach behält ihn dein Browser, und er öffnet sich auch ohne Verbindung."],
    ]},
"fr": {
    "link": "Comment le vérifier", "name": "Vérifier que vos fichiers restent privés",
    "title": "Vérifiez vous-même que vos fichiers restent privés | editor-free.com",
    "desc": "Deux tests rapides montrent qu’editor-free.com n’envoie jamais vos fichiers : coupez Internet et continuez, ou observez chaque connexion dans votre navigateur.",
    "h1": "Vérifiez vous-même que vos fichiers restent chez vous",
    "lead": "Beaucoup d’éditeurs en ligne envoient votre fichier à un serveur. Ceux-ci travaillent sur votre propre appareil. Inutile de nous croire sur parole : deux tests rapides le montrent.",
    "t1": "Test 1 : coupez Internet", "t1p": "La preuve la plus simple, sur ordinateur ou sur téléphone. Sans connexion, rien ne peut être envoyé. L’éditeur continue pourtant de fonctionner.",
    "pick": "Éditeur pour le test", "s1": "Ouvrez l’éditeur et attendez qu’il soit enregistré sur votre appareil.", "open": "Ouvrir {name}",
    "wait": "Pas encore ouvert", "loading": "Enregistrement sur votre appareil. Revenez sur cette page dans quelques secondes.", "ready": "{name} est enregistré sur votre appareil. Vous pouvez passer hors ligne.",
    "slow": "Cela prend plus de temps que d’habitude. Laissez l’éditeur ouvert encore un instant. Certains navigateurs n’enregistrent rien en navigation privée : utilisez une fenêtre normale.",
    "s2": "Déconnectez-vous : activez le mode avion, ou coupez le Wi-Fi et les données mobiles.", "on": "Vous êtes en ligne", "off": "Vous êtes hors ligne",
    "s3": "Revenez à l’éditeur. Ouvrez un fichier, modifiez-le et enregistrez-le.", "s3p": "Cela fonctionne, car tout se passe sur votre appareil. Pour être rigoureux, fermez l’éditeur avant de vous reconnecter.",
    "t2": "Test 2 : observez les connexions", "t2p": "Sur ordinateur. Tous les navigateurs peuvent afficher chaque connexion établie par une page.",
    "n1": "Ouvrez un éditeur et appuyez sur F12, ou Option + Commande + I sur Mac. Choisissez l’onglet « Réseau ». Dans Safari, activez d’abord les fonctionnalités pour les développeurs web dans les réglages, sous « Avancés ».",
    "n2": "Ouvrez un fichier dans l’éditeur, modifiez-le et enregistrez-le. Chaque connexion apparaît sur une ligne.",
    "n3": "Dans Chrome, Edge ou Firefox, tapez method:POST dans le champ de filtre. C’est la méthode habituelle pour envoyer un fichier. La liste reste vide.",
    "see": "Ce que vous verrez", "rows": [
        ["editor-free.com", "L’éditeur lui-même : programme, polices et icônes. Ils viennent à vous."],
        [COUNTER, "Le comptage des visites, une petite requête par page ouverte. Il est expliqué plus bas."],
        ["blob: / data:", "Ce ne sont pas des connexions. Le navigateur se transmet ainsi votre fichier à l’intérieur de la page."]],
    "net": "Ce qui passe vraiment par le réseau", "netp": "Aucun site ne fonctionne sans la moindre connexion. Voici la liste complète :", "items": [
        ["Les éditeurs viennent à vous", "Votre navigateur télécharge le programme depuis editor-free.com, hébergé par GitHub. Comme tout serveur web, il voit votre adresse IP."],
        ["Les modèles d’IA aussi", "Supprimer un arrière-plan ou un objet, créer des sous-titres automatiques et reconnaître du texte demandent des fichiers supplémentaires, jusqu’à environ 90 Mo. Ils sont téléchargés depuis editor-free.com à la première utilisation. Votre photo, vidéo ou scan n’est envoyé nulle part. Subtitle Studio peut aussi traduire avec le traducteur intégré à votre navigateur ; celui-ci récupère alors les langues auprès de son éditeur, et votre texte reste sur votre appareil."],
        ["Nous comptons les pages vues", "GoatCounter reçoit l’adresse et le titre de notre page, la page d’où vous venez et la taille de votre écran, ainsi que, comme tout serveur, votre adresse IP et la version de votre navigateur. Pas de cookies, pas de noms de fichiers, pas de contenu."],
        ["Les adresses dans vos propres pages", "Si une page web ou un texte Markdown que vous ouvrez renvoie à une image sur Internet, l’aperçu de Website Studio ou de Text Studio la charge depuis cette adresse, comme n’importe quel navigateur."]],
    "count_on": "Vos visites sont comptées, sans cookies.", "count_off": "Vos visites ne sont pas comptées dans ce navigateur.", "stop": "Ne pas compter mes visites", "start": "Compter à nouveau mes visites",
    "lock": "Un verrou que vous pouvez lire", "lockp": "Chaque page d’éditeur commence par une consigne à votre navigateur : seules les connexions à editor-free.com et au comptage des visites sont autorisées. Le navigateur bloque lui-même tout le reste. Pour la voir, ouvrez un éditeur, affichez le code source de la page (Ctrl + U, ou Option + Commande + U sur Mac) et cherchez « Content-Security-Policy ». Dans Website Studio et Text Studio, l’aperçu peut aussi charger les images, polices et scripts auxquels renvoient vos propres pages.",
    "code": "Le code source complet de ce site est public : chacun peut lire ce qu’il fait.", "codeb": "Code source sur GitHub",
    "other": "Essayez avec n’importe quel autre site", "otherp": "Les deux tests fonctionnent partout. Ouvrez un autre éditeur en ligne, coupez la connexion et essayez de modifier un fichier. S’il ne fonctionne plus, votre fichier est probablement traité sur un serveur. Dans la vue réseau, vous pouvez voir son envoi.",
    "faq": [
        ["La page pourrait-elle envoyer mon fichier plus tard, une fois reconnecté ?", "Le test du réseau y répond : laissez la vue réseau ouverte, reconnectez-vous et observez. Aucune ligne ne contient votre fichier. Si vous fermez l’éditeur avant de vous reconnecter, il ne reste aucune page ouverte qui pourrait envoyer quoi que ce soit."],
        ["Où sont conservés mes fichiers récents ?", "Dans le stockage de votre navigateur, uniquement sur votre appareil. « Vider la liste » sur la page d’accueil d’un éditeur les supprime. Faites-le sur un ordinateur partagé, car les autres utilisateurs du même navigateur pourraient voir la liste."],
        ["Pourquoi faut-il Internet la première fois ?", "Parce que l’éditeur doit d’abord arriver sur votre appareil. Ensuite, votre navigateur le conserve et il s’ouvre aussi sans connexion."],
    ]},
"es": {
    "link": "Cómo comprobarlo", "name": "Comprobar que tus archivos siguen siendo privados",
    "title": "Comprueba tú mismo que tus archivos son privados | editor-free.com",
    "desc": "Dos pruebas breves muestran que editor-free.com nunca sube tus archivos: apaga internet y sigue trabajando, o mira cada conexión en tu navegador.",
    "h1": "Comprueba tú mismo que tus archivos se quedan contigo",
    "lead": "Muchos editores en línea envían tu archivo a un servidor. Los de aquí trabajan en tu propio dispositivo. No tienes que creernos: dos pruebas breves lo demuestran.",
    "t1": "Prueba 1: apaga internet", "t1p": "La prueba más sencilla, en el ordenador o en el móvil. Sin conexión no se puede subir nada. Aun así, el editor sigue funcionando.",
    "pick": "Editor para la prueba", "s1": "Abre el editor y espera a que quede guardado en tu dispositivo.", "open": "Abrir {name}",
    "wait": "Aún no abierto", "loading": "Guardándose en tu dispositivo. Vuelve a esta página en unos segundos.", "ready": "{name} está guardado en tu dispositivo. Ya puedes desconectarte.",
    "slow": "Está tardando más de lo normal. Deja el editor abierto un momento más. En ventanas privadas algunos navegadores no guardan nada, así que usa una ventana normal.",
    "s2": "Desconéctate: activa el modo avión o apaga el wifi y los datos móviles.", "on": "Tienes conexión", "off": "No tienes conexión",
    "s3": "Vuelve al editor. Abre un archivo, cambia algo y guárdalo.", "s3p": "Funciona porque todo ocurre en tu dispositivo. Si quieres ser estricto, cierra el editor antes de volver a conectarte.",
    "t2": "Prueba 2: mira las conexiones", "t2p": "Para el ordenador. Todos los navegadores pueden mostrar cada conexión que hace una página.",
    "n1": "Abre un editor y pulsa F12, u Opción + Comando + I en un Mac. Elige la pestaña «Red». En Safari, activa antes las funciones para desarrolladores web en los ajustes, en «Avanzado».",
    "n2": "Abre un archivo en el editor, trabaja en él y guárdalo. Cada conexión aparece como una línea.",
    "n3": "En Chrome, Edge o Firefox, escribe method:POST en el campo de filtro. Es el método habitual para subir archivos. La lista se queda vacía.",
    "see": "Lo que verás", "rows": [
        ["editor-free.com", "El propio editor: programa, fuentes e iconos. Vienen hacia ti."],
        [COUNTER, "El recuento de visitas, una pequeña petición por cada página que abres. Se explica más abajo."],
        ["blob: / data:", "No son conexiones. Así pasa el navegador tu archivo de un sitio a otro dentro de la página."]],
    "net": "Lo que sí pasa por la red", "netp": "Ninguna web funciona sin conexión alguna. Esta es la lista completa:", "items": [
        ["Los editores vienen a ti", "Tu navegador descarga el programa de editor-free.com, alojado en GitHub. Como cualquier servidor web, ve tu dirección IP."],
        ["Los modelos de IA también", "Quitar fondos u objetos, crear subtítulos automáticos y reconocer texto necesitan archivos adicionales, de hasta unos 90 MB. Se descargan de editor-free.com la primera vez que usas la función. Tu foto, vídeo o escaneo no se envía a ningún sitio. Subtitle Studio también puede traducir con el traductor integrado en tu navegador; este descarga entonces los idiomas de su propio fabricante y tu texto se queda en tu dispositivo."],
        ["Contamos las páginas vistas", "GoatCounter recibe la dirección y el título de nuestra página, la página de la que vienes y el tamaño de tu pantalla y, como cualquier servidor, tu dirección IP y la versión del navegador. Sin cookies, sin nombres de archivo, sin contenidos."],
        ["Direcciones en tus propias páginas", "Si una página web o un texto Markdown que abres enlaza una imagen de internet, la vista previa de Website Studio o Text Studio la carga desde allí, como haría cualquier navegador."]],
    "count_on": "Tus visitas se cuentan, sin cookies.", "count_off": "Tus visitas no se cuentan en este navegador.", "stop": "No contar mis visitas", "start": "Volver a contar mis visitas",
    "lock": "Un candado que puedes leer", "lockp": "Cada página de editor empieza con una instrucción para tu navegador: solo se permiten conexiones a editor-free.com y al recuento de visitas. El propio navegador bloquea todo lo demás. Para verla, abre un editor, muestra el código fuente de la página (Ctrl + U, u Opción + Comando + U en un Mac) y busca «Content-Security-Policy». En Website Studio y Text Studio, la vista previa también puede cargar imágenes, fuentes y scripts que enlacen tus propias páginas.",
    "code": "El código fuente completo de esta web es público: cualquiera puede leer lo que hace.", "codeb": "Código fuente en GitHub",
    "other": "Pruébalo con cualquier otra web", "otherp": "Las dos pruebas funcionan en todas partes. Abre otro editor en línea, desconéctate e intenta editar un archivo. Si deja de funcionar, es probable que tu archivo se procese en un servidor. En la vista de red puedes ver cómo se envía.",
    "faq": [
        ["¿Podría la página enviar mi archivo más tarde, cuando vuelva a tener conexión?", "La prueba de la red lo responde: deja abierta la vista de red, vuelve a conectarte y observa. No aparece ninguna línea con tu archivo. Si cierras el editor antes de conectarte, no queda ninguna página abierta que pueda enviar algo."],
        ["¿Dónde se guardan mis archivos recientes?", "En el almacenamiento de tu navegador, solo en tu dispositivo. «Vaciar lista» en la página de inicio de un editor los elimina. Hazlo en un ordenador compartido, porque quien use el mismo navegador podría ver la lista."],
        ["¿Por qué necesito internet la primera vez?", "Porque el editor tiene que llegar a tu dispositivo. Después tu navegador lo conserva y también se abre sin conexión."],
    ]},
"cs": {
    "link": "Jak si to ověřit", "name": "Ověřit, že soubory zůstávají soukromé",
    "title": "Ověřte si sami, že vaše soubory zůstávají soukromé | editor-free.com",
    "desc": "Dva krátké testy ukážou, že editor-free.com vaše soubory nikdy nenahrává: vypněte internet a pracujte dál, nebo sledujte každé spojení v prohlížeči.",
    "h1": "Ověřte si sami, že vaše soubory zůstávají u vás",
    "lead": "Mnoho online editorů posílá váš soubor na server. Zdejší editory pracují přímo ve vašem zařízení. Nemusíte nám věřit: ukážou to dva krátké testy.",
    "t1": "Test 1: Vypněte internet", "t1p": "Nejjednodušší důkaz, na počítači i v telefonu. Bez připojení se nic nahrát nedá. Editor přesto pracuje dál.",
    "pick": "Editor pro test", "s1": "Otevřete editor a počkejte, až se uloží do vašeho zařízení.", "open": "Otevřít {name}",
    "wait": "Zatím neotevřeno", "loading": "Ukládá se do vašeho zařízení. Vraťte se na tuto stránku za několik sekund.", "ready": "{name} je uloženo ve vašem zařízení. Teď se můžete odpojit.",
    "slow": "Trvá to déle než obvykle. Nechte editor ještě chvíli otevřený. V anonymním okně některé prohlížeče nic neukládají, použijte proto běžné okno.",
    "s2": "Odpojte se: zapněte režim letadlo, nebo vypněte Wi-Fi a mobilní data.", "on": "Jste online", "off": "Jste offline",
    "s3": "Vraťte se do editoru. Otevřete soubor, něco změňte a uložte ho.", "s3p": "Funguje to, protože se vše děje ve vašem zařízení. Chcete-li být důslední, zavřete editor dřív, než se znovu připojíte.",
    "t2": "Test 2: Sledujte spojení", "t2p": "Pro počítač. Každý prohlížeč umí zobrazit všechna spojení, která stránka naváže.",
    "n1": "Otevřete editor a stiskněte F12, na Macu Option + Command + I. Zvolte kartu „Síť“ (Network). V Safari nejprve v nastavení v části „Pokročilé“ zapněte funkce pro webové vývojáře.",
    "n2": "Otevřete v editoru soubor, upravte ho a uložte. Každé spojení se objeví jako řádek.",
    "n3": "V prohlížeči Chrome, Edge nebo Firefox napište do pole filtru method:POST. Touto metodou se soubory obvykle nahrávají. Seznam zůstane prázdný.",
    "see": "Co uvidíte", "rows": [
        ["editor-free.com", "Samotný editor: program, písma a ikony. Přicházejí k vám."],
        [COUNTER, "Počítání návštěv, jeden malý požadavek na každou otevřenou stránku. Vysvětlení je níže."],
        ["blob: / data:", "Nejsou to spojení. Prohlížeč si tak předává váš soubor uvnitř stránky."]],
    "net": "Co po síti opravdu putuje", "netp": "Žádný web se neobejde úplně bez připojení. Toto je úplný seznam:", "items": [
        ["Editory přicházejí k vám", "Váš prohlížeč stáhne program z editor-free.com, který hostuje GitHub. Jako každý webový server vidí vaši IP adresu."],
        ["Modely AI také", "Odstranění pozadí nebo objektů, automatické titulky a rozpoznávání textu potřebují další soubory, až asi 90 MB. Stáhnou se z editor-free.com, když funkci použijete poprvé. Vaše fotka, video ani sken se nikam neposílají. Subtitle Studio umí také překládat překladačem vašeho prohlížeče; ten si jazyky stáhne od svého výrobce a váš text zůstane ve vašem zařízení."],
        ["Počítáme zobrazení stránek", "GoatCounter dostane adresu a název naší stránky, stránku, ze které přicházíte, a velikost obrazovky, a jako každý server také vaši IP adresu a verzi prohlížeče. Žádné cookies, žádné názvy souborů, žádný obsah."],
        ["Adresy ve vašich vlastních stránkách", "Pokud webová stránka nebo text Markdown, který otevřete, odkazuje na obrázek na internetu, náhled ve Website Studio nebo Text Studio ho odtud načte jako každý prohlížeč."]],
    "count_on": "Vaše návštěvy se počítají, bez cookies.", "count_off": "V tomto prohlížeči se vaše návštěvy nepočítají.", "stop": "Nepočítat moje návštěvy", "start": "Znovu počítat moje návštěvy",
    "lock": "Zámek, který si můžete přečíst", "lockp": "Každá stránka editoru začíná pokynem pro váš prohlížeč: povolená jsou jen spojení s editor-free.com a s počítáním návštěv. Vše ostatní zablokuje sám prohlížeč. Chcete-li ho vidět, otevřete editor, zobrazte zdrojový kód stránky (Ctrl + U, na Macu Option + Command + U) a vyhledejte „Content-Security-Policy“. Ve Website Studio a Text Studio smí náhled načítat i obrázky, písma a skripty, na které odkazují vaše vlastní stránky.",
    "code": "Celý zdrojový kód tohoto webu je veřejný. Každý si může přečíst, co dělá.", "codeb": "Zdrojový kód na GitHubu",
    "other": "Vyzkoušejte to na jakémkoli jiném webu", "otherp": "Oba testy fungují všude. Otevřete jiný online editor, odpojte se a zkuste upravit soubor. Pokud přestane fungovat, váš soubor se pravděpodobně zpracovává na serveru. V zobrazení sítě uvidíte, jak se odesílá.",
    "faq": [
        ["Nemohla by stránka můj soubor odeslat později, až budu zase online?", "Na to odpoví test se sítí: nechte zobrazení sítě otevřené, znovu se připojte a dívejte se. Žádný řádek s vaším souborem se neobjeví. Když editor zavřete ještě před připojením, nezůstane otevřená žádná stránka, která by mohla něco odeslat."],
        ["Kde jsou uložené moje poslední soubory?", "V úložišti vašeho prohlížeče, pouze ve vašem zařízení. Odstraní je „Vymazat seznam“ na úvodní stránce editoru. Udělejte to na sdíleném počítači, protože seznam by mohl vidět každý, kdo používá stejný prohlížeč."],
        ["Proč poprvé potřebuji internet?", "Protože se editor musí nejdřív dostat do vašeho zařízení. Prohlížeč si ho pak ponechá a otevře ho i bez připojení."],
    ]},
"pl": {
    "link": "Jak to sprawdzić", "name": "Sprawdź, że pliki pozostają prywatne",
    "title": "Sprawdź, że Twoje pliki pozostają prywatne | editor-free.com",
    "desc": "Dwa krótkie testy pokazują, że editor-free.com nigdy nie wysyła Twoich plików: wyłącz internet i pracuj dalej albo obejrzyj każde połączenie w przeglądarce.",
    "h1": "Sprawdź, że Twoje pliki zostają u Ciebie",
    "lead": "Wiele edytorów online wysyła plik na serwer. Te działają na Twoim urządzeniu. Nie musisz wierzyć nam na słowo: pokazują to dwa krótkie testy.",
    "t1": "Test 1: Wyłącz internet", "t1p": "Najprostszy dowód, na komputerze lub telefonie. Bez połączenia niczego nie da się wysłać. Edytor mimo to działa dalej.",
    "pick": "Edytor do testu", "s1": "Otwórz edytor i poczekaj, aż zapisze się na Twoim urządzeniu.", "open": "Otwórz {name}",
    "wait": "Jeszcze nie otwarto", "loading": "Trwa zapisywanie na urządzeniu. Wróć na tę stronę za kilka sekund.", "ready": "{name} jest już na Twoim urządzeniu. Możesz się rozłączyć.",
    "slow": "Trwa to dłużej niż zwykle. Zostaw edytor jeszcze przez chwilę otwarty. W oknie prywatnym niektóre przeglądarki niczego nie zapisują, użyj więc zwykłego okna.",
    "s2": "Rozłącz się: włącz tryb samolotowy albo wyłącz Wi-Fi i dane komórkowe.", "on": "Masz połączenie", "off": "Nie masz połączenia",
    "s3": "Wróć do edytora. Otwórz plik, zmień coś i zapisz go.", "s3p": "To działa, bo wszystko dzieje się na Twoim urządzeniu. Dla pewności zamknij edytor, zanim znowu się połączysz.",
    "t2": "Test 2: Obejrzyj połączenia", "t2p": "Na komputerze. Każda przeglądarka potrafi pokazać wszystkie połączenia strony.",
    "n1": "Otwórz edytor i naciśnij F12, a na Macu Option + Command + I. Wybierz kartę „Sieć” (Network). W Safari najpierw włącz w ustawieniach, w części „Zaawansowane”, funkcje dla twórców witryn.",
    "n2": "Otwórz plik w edytorze, popracuj nad nim i zapisz. Każde połączenie pojawia się jako wiersz.",
    "n3": "W Chrome, Edge lub Firefoksie wpisz w polu filtra method:POST. Tą metodą zwykle wysyła się pliki. Lista pozostaje pusta.",
    "see": "Co zobaczysz", "rows": [
        ["editor-free.com", "Sam edytor: program, czcionki i ikony. Trafiają do Ciebie."],
        [COUNTER, "Licznik odwiedzin, jedno małe żądanie na każdą otwartą stronę. Wyjaśnienie jest niżej."],
        ["blob: / data:", "To nie są połączenia. Tak przeglądarka przekazuje plik wewnątrz strony."]],
    "net": "Co naprawdę przechodzi przez sieć", "netp": "Żadna strona nie obejdzie się całkiem bez połączenia. Oto pełna lista:", "items": [
        ["Edytory trafiają do Ciebie", "Przeglądarka pobiera program z editor-free.com, hostowanego przez GitHub. Jak każdy serwer WWW, widzi on Twój adres IP."],
        ["Modele AI także", "Usuwanie tła lub obiektów, automatyczne napisy i rozpoznawanie tekstu wymagają dodatkowych plików, do około 90 MB. Są pobierane z editor-free.com przy pierwszym użyciu funkcji. Twoje zdjęcie, film ani skan nie są nigdzie wysyłane. Subtitle Studio może też tłumaczyć za pomocą tłumacza wbudowanego w przeglądarkę; przeglądarka pobiera wtedy języki od swojego producenta, a Twój tekst zostaje na Twoim urządzeniu."],
        ["Liczymy odsłony stron", "GoatCounter otrzymuje adres i tytuł naszej strony, stronę, z której przychodzisz, i rozmiar ekranu, a jak każdy serwer także Twój adres IP i wersję przeglądarki. Bez plików cookie, bez nazw plików, bez treści."],
        ["Adresy w Twoich własnych stronach", "Jeśli otwierana strona internetowa lub tekst Markdown odwołuje się do obrazu w internecie, podgląd w Website Studio lub Text Studio wczyta go stamtąd, jak każda przeglądarka."]],
    "count_on": "Twoje odwiedziny są liczone, bez plików cookie.", "count_off": "W tej przeglądarce Twoje odwiedziny nie są liczone.", "stop": "Nie licz moich odwiedzin", "start": "Znowu licz moje odwiedziny",
    "lock": "Blokada, którą można przeczytać", "lockp": "Każda strona edytora zaczyna się od polecenia dla przeglądarki: dozwolone są tylko połączenia z editor-free.com i z licznikiem odwiedzin. Całą resztę blokuje sama przeglądarka. Aby je zobaczyć, otwórz edytor, wyświetl źródło strony (Ctrl + U, na Macu Option + Command + U) i wyszukaj „Content-Security-Policy”. W Website Studio i Text Studio podgląd może też wczytywać obrazy, czcionki i skrypty, do których odwołują się Twoje własne strony.",
    "code": "Cały kod źródłowy tej witryny jest publiczny. Każdy może przeczytać, co robi.", "codeb": "Kod źródłowy na GitHubie",
    "other": "Wypróbuj to na dowolnej innej stronie", "otherp": "Oba testy działają wszędzie. Otwórz inny edytor online, rozłącz się i spróbuj edytować plik. Jeśli przestanie działać, Twój plik jest prawdopodobnie przetwarzany na serwerze. W widoku sieci zobaczysz, jak jest wysyłany.",
    "faq": [
        ["Czy strona mogłaby wysłać mój plik później, gdy znowu będę online?", "Odpowiada na to test sieci: zostaw widok sieci otwarty, połącz się ponownie i obserwuj. Nie pojawi się żaden wiersz z Twoim plikiem. Jeśli zamkniesz edytor przed połączeniem, nie zostanie żadna otwarta strona, która mogłaby coś wysłać."],
        ["Gdzie są przechowywane moje ostatnie pliki?", "W pamięci przeglądarki, tylko na Twoim urządzeniu. Usuwa je „Wyczyść listę” na stronie startowej edytora. Zrób to na współdzielonym komputerze, bo listę może zobaczyć każdy, kto używa tej samej przeglądarki."],
        ["Dlaczego za pierwszym razem potrzebuję internetu?", "Bo edytor musi najpierw trafić na Twoje urządzenie. Potem przeglądarka go zachowuje i otwiera się także bez połączenia."],
    ]},
}


def path(lang):
    return ("/" if lang == "en" else f"/{lang}/") + SLUGS[lang] + "/"


def link(lang, cls="check"):
    return f'<a class="{cls}" href="{path(lang)}">{e(P[lang]["link"])}</a>'


def check(langs, suite_js):
    ref = P["en"]
    for l in langs:
        assert set(P[l]) == set(ref), (l, set(P[l]) ^ set(ref))
        assert all(len(P[l][k]) == len(ref[k]) for k in ("rows", "items", "faq")), l
        assert f"'{path(l)[1:]}', '{P[l]['link']}'" in suite_js, (l, "shared/suite.js has other words or another address")


def body(lang, apps, icon):
    p = P[lang]
    options = "".join(f'<option value="{a["id"]}">{e(a["name"])}</option>' for a in apps)
    rows = "".join(f"<tr><th scope=\"row\"><code>{e(a)}</code></th><td>{e(b)}</td></tr>" for a, b in p["rows"])
    items = "".join(f"<div class=\"why-item\"><h3>{e(a)}</h3><p>{e(b)}</p></div>" for a, b in p["items"])
    faq = "".join(f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in p["faq"])
    n3 = e(p["n3"]).replace("method:POST", "<code>method:POST</code>")
    return f"""<main class="proof">
    <section class="hero">
      <h1>{e(p['h1'])}</h1>
      <p class="lead">{e(p['lead'])}</p>
    </section>

    <section class="proof-box" id="offline" data-loading="{e(p['loading'])}" data-ready="{e(p['ready'])}" data-slow="{e(p['slow'])}" data-open="{e(p['open'])}">
      <h2>{e(p['t1'])}</h2>
      <p>{e(p['t1p'])}</p>
      <ol class="steps">
        <li>{e(p['s1'])}
          <div class="proof-row"><select id="proofApp" aria-label="{e(p['pick'])}">{options}</select>
          <a class="btn primary" id="proofOpen" href="/pdf/?keep" target="_blank" rel="noopener">{e(p['open'].format(name='PDF Studio'))}</a></div>
          <p class="state" id="stateReady" role="status">{e(p['wait'])}</p></li>
        <li>{e(p['s2'])}
          <p class="state" id="stateNet" role="status" data-on="{e(p['on'])}" data-off="{e(p['off'])}">{e(p['on'])}</p></li>
        <li>{e(p['s3'])}
          <p>{e(p['s3p'])}</p></li>
      </ol>
    </section>

    <section class="proof-box" id="network">
      <h2>{e(p['t2'])}</h2>
      <p>{e(p['t2p'])}</p>
      <ol class="steps">
        <li>{e(p['n1'])}</li>
        <li>{e(p['n2'])}</li>
        <li>{n3}</li>
      </ol>
      <h3>{e(p['see'])}</h3>
      <table>{rows}</table>
    </section>

    <section class="why" id="what">
      <h2>{e(p['net'])}</h2>
      <p class="tasks-lead">{e(p['netp'])}</p>
      <div class="why-grid two">{items}</div>
      <p class="count" id="count" data-on="{e(p['count_on'])}" data-off="{e(p['count_off'])}" data-stop="{e(p['stop'])}" data-start="{e(p['start'])}" hidden><span role="status"></span> <button type="button" class="btn"></button></p>
    </section>

    <section class="proof-box" id="lock">
      <h2>{icon('lock', 22)} {e(p['lock'])}</h2>
      <p>{e(p['lockp'])}</p>
      <p>{e(p['code'])} <a href="{REPO}">{e(p['codeb'])}</a></p>
    </section>

    <section class="proof-box" id="others">
      <h2>{e(p['other'])}</h2>
      <p>{e(p['otherp'])}</p>
    </section>

    <section class="faq">
      {faq}
    </section>
  </main>"""
