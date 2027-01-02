"""Resumes in typical layouts for the import test: each case is (name, HTML, expected result).

The HTML is printed to a PDF and read back by the app. Expected: profile fields, and per section type
the entries as (title, company, place, start, end, number of bullets). None = not checked.
"""
BASE = '''@page{size:A4;margin:16mm}body{font:10.5pt/1.4 Arial,"Liberation Sans",sans-serif;margin:0}h1{margin:0;font-size:22pt}h2{font-size:13pt;margin:14pt 0 4pt}
ul{margin:2pt 0;padding-left:14pt}p{margin:2pt 0}.r{display:flex;justify-content:space-between}.g{display:grid;grid-template-columns:42mm 1fr;margin-bottom:7pt}.e{margin-bottom:8pt}.m{color:#666}'''


def doc(body, css=''):
    return f'<!doctype html><meta charset="utf-8"><style>{BASE}{css}</style><body>{body}'


def ul(*items):
    return '<ul>' + ''.join(f'<li>{i}</li>' for i in items) + '</ul>'


LINKEDIN = doc('''<div class=c><aside><h3>Contact</h3><div>maria.lopez@example.com</div><div>www.linkedin.com/in/marialopez<br>(LinkedIn)</div>
<h3>Top Skills</h3><div>Financial Modeling</div><div>Forecasting</div><div>Stakeholder Management</div><h3>Languages</h3><div>Spanish (Native or Bilingual)</div><div>English (Full Professional)</div>
<h3>Certifications</h3><div>Chartered Financial Analyst</div><div>Scrum Master I</div></aside><main><h1>Maria Lopez</h1><div>Finance Director at Orchard Foods</div><div class=m>Madrid, Community of Madrid, Spain</div>
<h2>Summary</h2><p>I help food companies plan their money. Fifteen years in finance, ten of them leading teams in three countries.</p>
<h2>Experience</h2>
<div class=e><div class=o>Orchard Foods</div><div class=d>6 years 2 months</div><div class=t>Finance Director</div><div class=d>March 2021 - Present (4 years 1 month)</div><div class=m>Madrid, Spain</div><p>Lead a team of fourteen people and own the yearly budget of 90 million euros.</p>
<div class=t style="margin-top:9pt">Finance Manager</div><div class=d>February 2019 - February 2021 (2 years 1 month)</div><div class=m>Madrid, Spain</div><p>Built the monthly forecast that the board still uses today.</p></div>
<div class=e><div class=o>Banco Azul</div><div class=t>Senior Analyst</div><div class=d>June 2014 - January 2019 (4 years 8 months)</div><div class=m>Barcelona, Spain</div><p>Rated loans for small companies.</p></div>
<div class=e><div class=o>Molino Partners</div><div class=t>Intern</div><div class=d>September 2013 - May 2014 (9 months)</div></div>
<h2>Education</h2><div class=e><div class=o>Universidad Carlos III de Madrid</div><div>Master's degree, Finance · (2012 - 2013)</div></div><div class=e><div class=o>Universidad de Sevilla</div><div>Bachelor's degree, Economics · (2008 - 2012)</div></div></main></div>''',
 '.c{display:grid;grid-template-columns:52mm 1fr;gap:9mm}aside{font-size:9.5pt}h3{font-size:11.5pt;margin:12pt 0 4pt}h2{font-weight:400;font-size:15pt}.o{font-size:12pt}.t{font-size:11.5pt}')

EUROPASS = doc('''<h1>Jana Nováková</h1><div>Date of birth: 04/05/1990 | Nationality: Czech | Phone: (+420) 601234567 | Email: jana.novakova@example.com</div>
<h2>WORK EXPERIENCE</h2><div class=e><div class=m>01/03/2020 – CURRENT Brno, Czechia</div><div><b>PROJECT COORDINATOR</b> MORAVIA BUILD S.R.O.</div>''' + ul('Plan the work of five building sites', 'Report to the city every month') + '''</div>
<div class=e><div class=m>01/09/2015 – 28/02/2020 Ostrava, Czechia</div><div><b>OFFICE ASSISTANT</b> STEEL TRADE A.S.</div>''' + ul('Kept the records of 400 suppliers') + '''</div>
<h2>EDUCATION AND TRAINING</h2><div class=e><div class=m>2012 – 2015 Brno, Czechia</div><div><b>MASTER OF ECONOMICS</b> Masaryk University</div></div>
<h2>LANGUAGE SKILLS</h2><div>Mother tongue(s): CZECH</div>''', 'h2{border-bottom:1px solid #999;color:#25408f}')

FR = doc('''<h1>Élodie Marchand</h1><div>Chargée de communication</div><div>12 rue des Lilas, 69003 Lyon – 06 12 34 56 78 – elodie.marchand@example.fr</div>
<h2>Expériences professionnelles</h2>
<div class=e><b>Depuis septembre 2021</b> – <b>Chargée de communication</b>, Atelier Rivage, Lyon''' + ul('Gestion du site et des réseaux sociaux', 'Organisation de douze évènements par an') + '''</div>
<div class=e><b>Janvier 2018 à août 2021</b> – <b>Assistante marketing</b>, Groupe Solène, Paris''' + ul('Rédaction de la lettre mensuelle', 'Suivi du budget publicitaire') + '''</div>
<h2>Formation</h2><div class=e><b>2015 – 2017</b> – <b>Master Communication</b>, Université Lyon 2</div><div class=e><b>2012 – 2015</b> – <b>Licence Lettres modernes</b>, Université de Bourgogne</div>
<h2>Compétences</h2><div>Rédaction, Photoshop, WordPress, Gestion de projet</div><h2>Langues</h2><div>Français : langue maternelle</div><div>Anglais : courant (C1)</div><h2>Centres d'intérêt</h2><div>Voile, photographie</div>''')

ES = doc('''<div class=c><main><h1>Diego Herrera</h1><div>Técnico de mantenimiento</div>
<h2>EXPERIENCIA LABORAL</h2><div class=e><b>Técnico de mantenimiento</b><div>Hoteles Brisa | Málaga</div><div class=m>mayo de 2019 – actualidad</div>''' + ul('Mantenimiento de tres hoteles con 600 habitaciones y de sus piscinas durante todo el año', 'Formación de dos aprendices') + '''</div>
<div class=e><b>Ayudante de electricista</b><div>Instalaciones Vega | Granada</div><div class=m>enero de 2016 – abril de 2019</div>''' + ul('Instalaciones en viviendas nuevas') + '''</div>
<h2>FORMACIÓN</h2><div class=e><b>Grado medio en Electricidad</b><div>Instituto Politécnico Sur</div><div class=m>2013 – 2015</div></div></main>
<aside><h2>CONTACTO</h2><div>diego.herrera@example.es</div><div>+34 600 123 456</div><div>Málaga, España</div><h2>HABILIDADES</h2><div>Electricidad</div><div>Fontanería</div><div>Climatización</div><h2>IDIOMAS</h2><div>Español – nativo</div><div>Inglés – intermedio (B1)</div></aside></div>''',
 '.c{display:grid;grid-template-columns:1fr 50mm;gap:10mm}')

CS = doc('''<h1>Tomáš Dvořák</h1><div>tomas.dvorak@example.cz, +420 777 123 456, Praha</div><h2>Pracovní zkušenosti</h2>
<div class=g><div>od 2020</div><div><b>Vedoucí skladu</b><br>Logistika Morava s.r.o., Olomouc''' + ul('Řízení dvaceti lidí ve třech směnách') + '''</div></div>
<div class=g><div>2016 – 2020</div><div><b>Skladník</b><br>Obchod Sever a.s., Praha''' + ul('Příjem a výdej zboží', 'Práce se systémem SAP') + '''</div></div>
<div class=g><div>2014 – 2016</div><div><b>Řidič</b><br>Doprava Novák, Praha</div></div>
<h2>Vzdělání</h2><div class=g><div>2010 – 2014</div><div><b>Maturita, obor Logistika</b><br>Střední škola dopravní, Praha</div></div>
<h2>Jazyky</h2><div class=g><div>Čeština</div><div>rodilý mluvčí</div></div><div class=g><div>Angličtina</div><div>B2</div></div>''')

PL = doc('''<h1 style="text-align:center">AGNIESZKA WÓJCIK</h1><div style="text-align:center">Kraków | 501 234 567 | agnieszka.wojcik@example.pl</div><h2>DOŚWIADCZENIE ZAWODOWE</h2>
<div class=e><div class=r><b>Biuro Rachunkowe Lumen Sp. z o.o.</b><b>marzec 2019 – obecnie</b></div><i>Główna księgowa</i><p>Prowadzę księgi dwudziestu firm i odpowiadam za roczne sprawozdania oraz kontakt z urzędem skarbowym w Krakowie.</p></div>
<div class=e><div class=r><b>Fabryka Mebli Dąb S.A.</b><b>lipiec 2014 – luty 2019</b></div><i>Specjalista ds. płac</i><p>Naliczałam płace dla 300 osób.</p></div>
<h2>WYKSZTAŁCENIE</h2><div class=e><div class=r><b>Uniwersytet Ekonomiczny w Krakowie</b><b>2009 – 2014</b></div><i>Magister, Rachunkowość</i></div>
<h2>UMIEJĘTNOŚCI</h2><div>Excel, Symfonia, prawo podatkowe</div>''')

DE = doc('''<h1 style="font-weight:400">Lebenslauf</h1><h2>Persönliche Daten</h2><div class=g><div>Name</div><div>Kerstin Albrecht</div></div><div class=g><div>Geburtsdatum</div><div>12.04.1986</div></div><div class=g><div>Anschrift</div><div>Gartenweg 4, 50667 Köln</div></div><div class=g><div>Telefon</div><div>0221 1234567</div></div><div class=g><div>E-Mail</div><div>k.albrecht@example.de</div></div>
<h2>Berufspraxis</h2><div class=g><div>seit 04/2018</div><div>Pflegedienstleitung, Klinikum Rheinblick, Köln''' + ul('Verantwortung für 45 Mitarbeitende') + '''</div></div>
<div class=g><div>08/2011 – 03/2018</div><div>Gesundheits- und Krankenpflegerin, St. Anna Krankenhaus, Bonn''' + ul('Stationsarbeit in der Chirurgie', 'Anleitung von Auszubildenden') + '''</div></div>
<h2>Schulbildung</h2><div class=g><div>2008 – 2011</div><div>Ausbildung zur Krankenpflegerin, Pflegeschule Bonn</div></div><div class=g><div>1999 – 2008</div><div>Abitur, Goethe-Gymnasium, Bonn</div></div>
<h2>EDV-Kenntnisse</h2><div>MS Office, SAP, Vivendi</div><h2>Hobbys</h2><div>Chorgesang, Wandern</div>''')

GROUP = doc('''<h1>Sam Okafor</h1><div>sam.okafor@example.com | 020 7946 0123 | Leeds, UK</div><h2>Professional Experience</h2>
<div class=e><div class=r><b>Kestrel Energy plc</b><span>2016 – 2024</span></div><div class=r><i>Head of Operations</i><span>Jan 2021 – Mar 2024</span></div>''' + ul('Ran eight wind farms with 120 people', 'Cut unplanned stops by 40 %') +
 '''<div class=r><i>Operations Manager</i><span>Jul 2016 – Dec 2020</span></div>''' + ul('Set up the control room') + '''</div>
<div class=e><div class=r><b>Harbour Logistics</b><span>2012 – 2016</span></div><div class=r><i>Shift Supervisor</i><span>Feb 2012 – Jun 2016</span></div>''' + ul('Led a team of 15') + '''</div>
<h2>Education &amp; Training</h2><div class=e><div class=r><b>University of Hull</b><span>2008 – 2011</span></div><i>BEng Mechanical Engineering</i></div>
<h2>Interests</h2><div>Fell running, pottery</div>''')

PLAIN = doc('''<div>TAYLOR REED</div><div>taylor.reed@example.com</div><div>555-201-3344</div><br><div>OBJECTIVE</div><div>A store role with room to grow.</div><br><div>EXPERIENCE</div><div>Cashier, Green Grocer, Portland, OR</div><div>June 2021 - Present</div><div>- Served 200 customers a day</div><div>- Trained new staff</div><br>
<div>Barista, Copper Cup, Portland, OR</div><div>May 2019 - May 2021</div><div>- Opened the shop at 6 am</div><br><div>EDUCATION</div><div>High School Diploma, Lincoln High School</div><div>2015 - 2019</div><br><div>SKILLS</div><div>Cash handling, Teamwork, Spanish</div>''', 'body{font-family:"Courier New","Liberation Mono",monospace;font-size:10pt}')

LONG = doc('<div class=c><aside><h2>CONTACT</h2><div>ruth.adeyemi@example.com</div><div>+44 7700 900123</div><div>Bristol, UK</div><h2>SKILLS</h2>' + ''.join(f'<div>{x}</div>' for x in ('Negotiation', 'Contract law', 'SAP Ariba', 'Cost control')) +
 '</aside><main><h1>Ruth Adeyemi</h1><div>Head of Purchasing</div><h2>WORK HISTORY</h2>' + ''.join(f'<div class=e><b>{t}</b><div class=r><span>{o}, {l}</span><span>{a} - {b}</span></div>' + ul(*(f'Bought goods for {n} plants and kept the yearly spend below the budget that had been agreed with the board of the company', f'Worked with {n * 7} suppliers', 'Wrote the rules for new contracts')) + '</div>'
 for n, (t, o, l, a, b) in enumerate([('Head of Purchasing', 'Avon Castings', 'Bristol', '05/2019', 'Present'), ('Purchasing Manager', 'Severn Glass', 'Cardiff', '02/2015', '04/2019'), ('Senior Buyer', 'Mendip Foods', 'Bath', '09/2012', '01/2015'), ('Buyer', 'Tamar Paper', 'Plymouth', '06/2010', '08/2012'), ('Junior Buyer', 'Exe Textiles', 'Exeter', '03/2008', '05/2010'), ('Purchasing Assistant', 'Dart Marine', 'Torquay', '07/2006', '02/2008'), ('Office Junior', 'Wye Timber', 'Hereford', '08/2004', '06/2006')], 3)) +
 '<h2>EDUCATION</h2><div class=e><b>BA Business Studies</b><div class=r><span>University of Bath, Bath</span><span>2001 - 2004</span></div></div></main></div>', '.c{display:grid;grid-template-columns:48mm 1fr;gap:8mm}aside{background:#eef}')

CANVA = doc("""<div style="text-align:center"><h1 style="letter-spacing:6pt;font-weight:400">LENA VOGT</h1><div style="letter-spacing:3pt">FOTOGRAFIN</div></div>
<div class=c><aside><h3>KONTAKT</h3><div>lena.vogt@example.de</div><div>+49 170 5551234</div><div>Hamburg</div><h3>SPRACHEN</h3><div>Deutsch (Muttersprache)</div><div>Dänisch (B2)</div><h3>SOFTWARE</h3><div>Lightroom</div><div>Capture One</div></aside>
<main><h3>ÜBER MICH</h3><p>Ich fotografiere Menschen bei der Arbeit, am liebsten in Werkstätten und auf Schiffen.</p><h3>BERUFSERFAHRUNG</h3>
<div class=e><b>FREIE FOTOGRAFIN</b><div>Selbstständig | 2018 – heute</div><p>Aufträge für Magazine und Verlage</p></div><div class=e><b>FOTOASSISTENTIN</b><div>Studio Nordlicht | 2015 – 2018</div><p>Lichtaufbau und Bildbearbeitung</p></div>
<h3>AUSBILDUNG</h3><div class=e><b>AUSBILDUNG ZUR FOTOGRAFIN</b><div>Studio Hansen | 2012 – 2015</div></div></main></div>""", '.c{display:grid;grid-template-columns:1fr 1.6fr;gap:12mm;margin-top:10mm}h3{letter-spacing:3pt;font-size:11pt;margin:12pt 0 4pt}')

SHORT = doc("""<h1>Mo Farrell</h1><div>mo.farrell@example.com • 07700 900456 • Dublin, Ireland</div><h2>Employment</h2>
<div class=e><b>The Anchor Theatre</b>, Dublin<br><i>Stage hand</i>, 2021 to present<p>Built sets for 30 shows</p><p>Looked after the sound desk</p></div>
<div class=e><b>Liffey Events</b>, Dublin<br><i>Rigger</i>, 2018 to 2021<p>Put up stages and lights</p></div>
<div class=e><b>Corner Café</b>, Cork<br><i>Barkeeper</i>, 2016 to 2018<p>Ran the late shift</p></div>
<h2>Projects</h2><div class=e><b>Mobile puppet stage</b><p>Designed a stage that fits on a bicycle.</p></div><div class=e><b>Community light show</b><p>Led ten volunteers.</p></div>
<h2>Awards</h2><div>Young Technician of the Year, 2022</div><div>Cork Arts Prize, 2017</div>""")

ACADEMIC = doc("""<h1>Dr. Ines Calder</h1><div>Institute of Marine Biology, Harbour Road 3, Aberdeen</div><div>ines.calder@example.org</div><h2>Academic appointments</h2>
<div class=g><div>2020–present</div><div>Lecturer in Marine Ecology, University of Aberdeen</div></div><div class=g><div>2017–2020</div><div>Postdoctoral Researcher, University of Bergen</div></div>
<h2>Education</h2><div class=g><div>2013–2017</div><div>PhD Marine Biology, University of St Andrews</div></div><div class=g><div>2009–2013</div><div>BSc Biology, University of Glasgow</div></div>
<h2>Publications</h2><div class=g><div>2022</div><div>Kelp forests in cold water. Journal of Sea Life 14</div></div><div class=g><div>2019</div><div>Counting crabs from drones. Ocean Notes 7</div></div>""")

CASES = [
    ('LinkedIn profile', LINKEDIN, {'fullName': 'Maria Lopez', 'title': 'Finance Director at Orchard Foods', 'email': 'maria.lopez@example.com'}, {
        'experience': [('Finance Director', 'Orchard Foods', 'Madrid, Spain', 'March 2021', 'Present', 1), ('Finance Manager', 'Orchard Foods', 'Madrid, Spain', 'February 2019', 'February 2021', 1), ('Senior Analyst', 'Banco Azul', 'Barcelona, Spain', 'June 2014', 'January 2019', 1), ('Intern', 'Molino Partners', '', 'September 2013', 'May 2014', 0)],
        'education': [("Master's degree, Finance", 'Universidad Carlos III de Madrid', '', '2012', '2013', 0), ("Bachelor's degree, Economics", 'Universidad de Sevilla', '', '2008', '2012', 0)],
        'skills': ['Financial Modeling', 'Forecasting', 'Stakeholder Management'], 'languages': ['Spanish', 'English'], 'certifications': ['Chartered Financial Analyst', 'Scrum Master I']}),
    ('Europass', EUROPASS, {'fullName': 'Jana Nováková', 'email': 'jana.novakova@example.com', 'phone': '(+420) 601234567'}, {
        'experience': [('PROJECT COORDINATOR', 'MORAVIA BUILD S.R.O.', 'Brno, Czechia', '01/03/2020', 'CURRENT', 2), ('OFFICE ASSISTANT', 'STEEL TRADE A.S.', 'Ostrava, Czechia', '01/09/2015', '28/02/2020', 1)],
        'education': [('MASTER OF ECONOMICS', 'Masaryk University', 'Brno, Czechia', '2012', '2015', 0)], 'languages': ['CZECH']}),
    ('French, dates first in one line', FR, {'fullName': 'Élodie Marchand', 'title': 'Chargée de communication', 'phone': '06 12 34 56 78'}, {
        'experience': [('Chargée de communication', 'Atelier Rivage', 'Lyon', 'septembre 2021', 'Present', 2), ('Assistante marketing', 'Groupe Solène', 'Paris', 'Janvier 2018', 'août 2021', 2)],
        'education': [('Master Communication', 'Université Lyon 2', '', '2015', '2017', 0), ('Licence Lettres modernes', 'Université de Bourgogne', '', '2012', '2015', 0)],
        'skills': ['Rédaction', 'Photoshop', 'WordPress', 'Gestion de projet'], 'languages': ['Français', 'Anglais']}),
    ('Spanish, narrow column on the right', ES, {'fullName': 'Diego Herrera', 'title': 'Técnico de mantenimiento', 'location': 'Málaga, España'}, {
        'experience': [('Técnico de mantenimiento', 'Hoteles Brisa', 'Málaga', 'mayo de 2019', 'actualidad', 2), ('Ayudante de electricista', 'Instalaciones Vega', 'Granada', 'enero de 2016', 'abril de 2019', 1)],
        'education': [('Grado medio en Electricidad', 'Instituto Politécnico Sur', '', '2013', '2015', 0)], 'skills': ['Electricidad', 'Fontanería', 'Climatización'], 'languages': ['Español', 'Inglés']}),
    ('Czech, dates in the left column', CS, {'fullName': 'Tomáš Dvořák', 'phone': '+420 777 123 456'}, {
        'experience': [('Vedoucí skladu', 'Logistika Morava s.r.o.', 'Olomouc', '2020', 'Present', 1), ('Skladník', 'Obchod Sever a.s.', 'Praha', '2016', '2020', 2), ('Řidič', 'Doprava Novák', 'Praha', '2014', '2016', 0)],
        'education': [('Maturita, obor Logistika', 'Střední škola dopravní', 'Praha', '2010', '2014', 0)], 'languages': ['Čeština', 'Angličtina']}),
    ('Polish, company first', PL, {'fullName': 'Agnieszka Wójcik', 'phone': '501 234 567', 'location': 'Kraków'}, {
        'experience': [('Główna księgowa', 'Biuro Rachunkowe Lumen Sp. z o.o.', '', 'marzec 2019', 'obecnie', 1), ('Specjalista ds. płac', 'Fabryka Mebli Dąb S.A.', '', 'lipiec 2014', 'luty 2019', 1)],
        'education': [('Magister, Rachunkowość', 'Uniwersytet Ekonomiczny w Krakowie', '', '2009', '2014', 0)], 'skills': ['Excel', 'Symfonia', 'prawo podatkowe']}),
    ('German table', DE, {'fullName': 'Kerstin Albrecht', 'email': 'k.albrecht@example.de', 'phone': '0221 1234567', 'location': 'Gartenweg 4, 50667 Köln'}, {
        'experience': [('Pflegedienstleitung', 'Klinikum Rheinblick', 'Köln', '04/2018', 'Present', 1), ('Gesundheits- und Krankenpflegerin', 'St. Anna Krankenhaus', 'Bonn', '08/2011', '03/2018', 2)],
        'education': [('Ausbildung zur Krankenpflegerin', 'Pflegeschule Bonn', '', '2008', '2011', 0), ('Abitur', 'Goethe-Gymnasium', 'Bonn', '1999', '2008', 0)], 'skills': ['MS Office', 'SAP', 'Vivendi']}),
    ('Several jobs in one company', GROUP, {'fullName': 'Sam Okafor', 'location': 'Leeds, UK'}, {
        'experience': [('Head of Operations', 'Kestrel Energy plc', '', 'Jan 2021', 'Mar 2024', 2), ('Operations Manager', 'Kestrel Energy plc', '', 'Jul 2016', 'Dec 2020', 1), ('Shift Supervisor', 'Harbour Logistics', '', 'Feb 2012', 'Jun 2016', 1)],
        'education': [('BEng Mechanical Engineering', 'University of Hull', '', '2008', '2011', 0)]}),
    ('Typewriter, no bold text', PLAIN, {'fullName': 'Taylor Reed', 'email': 'taylor.reed@example.com', 'phone': '555-201-3344'}, {
        'experience': [('Cashier', 'Green Grocer', 'Portland, OR', 'June 2021', 'Present', 2), ('Barista', 'Copper Cup', 'Portland, OR', 'May 2019', 'May 2021', 1)],
        'education': [('High School Diploma', 'Lincoln High School', '', '2015', '2019', 0)], 'skills': ['Cash handling', 'Teamwork', 'Spanish']}),
    ('Two pages with a side column', LONG, {'fullName': 'Ruth Adeyemi', 'title': 'Head of Purchasing', 'phone': '+44 7700 900123', 'location': 'Bristol, UK'}, {
        'experience': [(t, o, l, a, b, 3) for t, o, l, a, b in [('Head of Purchasing', 'Avon Castings', 'Bristol', '05/2019', 'Present'), ('Purchasing Manager', 'Severn Glass', 'Cardiff', '02/2015', '04/2019'), ('Senior Buyer', 'Mendip Foods', 'Bath', '09/2012', '01/2015'), ('Buyer', 'Tamar Paper', 'Plymouth', '06/2010', '08/2012'), ('Junior Buyer', 'Exe Textiles', 'Exeter', '03/2008', '05/2010'), ('Purchasing Assistant', 'Dart Marine', 'Torquay', '07/2006', '02/2008'), ('Office Junior', 'Wye Timber', 'Hereford', '08/2004', '06/2006')]],
        'education': [('BA Business Studies', 'University of Bath', 'Bath', '2001', '2004', 0)], 'skills': ['Negotiation', 'Contract law', 'SAP Ariba', 'Cost control']}),
    ('Spaced letters and capitals', CANVA, {'fullName': 'Lena Vogt', 'title': 'FOTOGRAFIN', 'location': 'Hamburg', 'phone': '+49 170 5551234'}, {
        'experience': [('FREIE FOTOGRAFIN', 'Selbstständig', '', '2018', 'heute', 1), ('FOTOASSISTENTIN', 'Studio Nordlicht', '', '2015', '2018', 1)],
        'education': [('AUSBILDUNG ZUR FOTOGRAFIN', 'Studio Hansen', '', '2012', '2015', 0)], 'languages': ['Deutsch', 'Dänisch']}),
    ('Short lines without bullets', SHORT, {'fullName': 'Mo Farrell', 'location': 'Dublin, Ireland', 'phone': '07700 900456'}, {
        'experience': [('Stage hand', 'The Anchor Theatre', 'Dublin', '2021', 'present', 2), ('Rigger', 'Liffey Events', 'Dublin', '2018', '2021', 1), ('Barkeeper', 'Corner Café', 'Cork', '2016', '2018', 1)],
        'projects': ['Mobile puppet stage', 'Community light show'], 'custom': ['Young Technician of the Year', 'Cork Arts Prize']}),
    ('Academic', ACADEMIC, {'fullName': 'Dr. Ines Calder', 'email': 'ines.calder@example.org'}, {
        'experience': [('Lecturer in Marine Ecology', 'University of Aberdeen', '', '2020', 'present', 0), ('Postdoctoral Researcher', 'University of Bergen', '', '2017', '2020', 0)],
        'education': [('PhD Marine Biology', 'University of St Andrews', '', '2013', '2017', 0), ('BSc Biology', 'University of Glasgow', '', '2009', '2013', 0)]}),
]


def differences(data, profile, sections):
    """What the app read differently from what the resume says."""
    out = [f'{k}: {data["profile"][k]!r} instead of {v!r}' for k, v in profile.items() if data['profile'][k] != v]
    for kind, want in sections.items():
        items = [i for s in data['sections'] if s['type'] == kind for i in s['items']]
        if want and isinstance(want[0], str): got = [i['title'] for i in items]
        else: got = [(i['title'], i['org'], i['location'], i['start'], i['end'], len([b for b in i['bullets'] if b])) for i in items]
        if got != want: out.append(f'{kind}:\n      read     {got}\n      expected {want}')
    return out
