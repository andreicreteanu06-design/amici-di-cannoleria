# Amici di Cannoleria

## Platformă digitală de fidelizare pentru Cannoleria Titulescu

**Amici di Cannoleria** este o platformă web prin care clienții restaurantului își pot folosi un card digital de fidelitate, iar echipa restaurantului poate acorda ștampile și recompense. Proprietarul va putea configura programul și urmări activitatea într-un panou administrativ.

Proiectul este conceput inițial pentru **o singură locație: Cannoleria Titulescu, București**. Clienții îl vor putea accesa de pe telefon, fără să instaleze o aplicație din App Store sau Google Play.

> **Stadiu actual: în dezvoltare, înainte de pilot.** Interfața, fluxurile principale și logica de fidelitate au fost construite și testate local. Platforma nu este încă lansată și nu procesează înscrieri, SMS-uri sau tranzacții reale. Pentru activarea într-un restaurant este necesară configurarea proiectului Supabase al clientului, completarea informațiilor oficiale și aprobarea regulilor programului.

---

## Ce va putea face platforma

### 1. Pentru clienții Cannoleria

Clientul va putea folosi telefonul pentru a se înscrie și pentru a-și accesa cardul digital.

- Își creează cont folosind numele și numărul de telefon.
- Confirmă numărul printr-un cod primit prin SMS.
- Primește un card digital cu un cod QR personal.
- Poate vedea ștampilele acumulate, progresul către recompensă, recompensele disponibile și istoricul recent.
- Își poate schimba codul QR dacă este necesar.
- Poate consulta și modifica opțiunea separată de comunicări de marketing.

Adresa de e-mail este opțională. Acceptarea termenilor programului și luarea la cunoștință a informării de confidențialitate sunt separate de acordul opțional pentru marketing.

### 2. Pentru angajați

Interfața pentru personal este gândită pentru utilizare rapidă la tejghea, de pe telefon sau tabletă.

- Angajatul se autentifică în contul său.
- Scanează codul QR al clientului sau introduce codul manual.
- Poate căuta un client după numărul de telefon, în condițiile stabilite în aplicație.
- Acordă o ștampilă după verificarea clientului și a regulilor programului.
- Înregistrează folosirea unei recompense.
- Consultă activitatea recentă a locației.

**Scanarea codului QR nu acordă automat o ștampilă.** Angajatul verifică mai întâi cardul, iar acordarea ștampilei sau folosirea recompensei este o acțiune separată.

### 3. Pentru proprietar

Panoul proprietarului reunește instrumentele de administrare a programului.

- Configurează regulile programului de fidelitate.
- Adaugă și gestionează recompensele.
- Verifică și aprobă programul înainte de activare.
- Consultă clienții, soldurile și istoricul operațiunilor.
- Blochează sau reactivează un client.
- Poate genera un cod QR nou pentru un client.
- Poate anula o ștampilă, un bonus de înscriere sau o recompensă înregistrată greșit, cu justificare.
- Gestionează accesul angajaților și poate trimite un link pentru resetarea parolei.
- Consultă statistici privind înscrierile, activitatea, ștampilele și recompensele.

Programul nu pornește cu reguli comerciale inventate de dezvoltator. **Proprietarul decide valorile și recompensele**, apoi aprobă programul. Până la configurare și aprobare, programul rămâne în starea de ciornă, iar acordarea ștampilelor este dezactivată.

---

## Cum funcționează, pe scurt

1. **Clientul se înscrie** și își verifică numărul de telefon prin SMS.
2. **Primește cardul digital** și îl prezintă la vizitele următoare.
3. **Angajatul identifică acel card** prin QR, cod manual sau căutare după telefon.
4. **Platforma verifică regulile** și înregistrează ștampila sau folosirea recompensei.
5. **Clientul vede progresul** actualizat pe cardul său.
6. **Proprietarul administrează programul** și urmărește activitatea în panoul său.

Soldul nu este modificat direct din interfață. Operațiunile sunt înregistrate într-un istoric de tranzacții, iar corecțiile se adaugă ca operațiuni separate, păstrând istoricul inițial.

---

## Ce este construit și ce mai trebuie făcut

| Componentă | Stadiu |
| --- | --- |
| Interfața publică și paginile de înregistrare/autentificare | Construite; autentificarea reală necesită Supabase |
| Cardul digital cu QR, progres și istoric | Construit; necesită conectarea la Supabase pentru date reale |
| Interfața angajaților: identificare, ștampile și recompense | Construită și testată local; necesită autentificare și bază de date reale |
| Panoul proprietarului: program, recompense, clienți și statistici | Construit și testat local; necesită Supabase real |
| Corectarea operațiunilor de fidelitate | Construită și testată local |
| Protecții de acces și reguli de securitate | Implementate în cod și verificate prin teste locale și CI; necesită verificare suplimentară în mediul găzduit |
| Aplicație web instalabilă (PWA) | Pregătită; nu este o aplicație nativă |
| Apple Wallet și Google Wallet | Planificate, nu implementate |
| Notificări și campanii de marketing | Planificate, nu implementate |
| Funcționalități AI | Planificate pentru o etapă ulterioară, nu implementate |

### Ce înseamnă „testat local”

Proiectul are teste automate pentru logica bazei de date, validări, drepturi de acces și interfețe. Testele locale folosesc PostgreSQL de test și un înlocuitor pentru serviciile Supabase. GitHub Actions verifică automat codul la modificări.

Aceste verificări sunt utile pentru calitatea codului, dar **nu înlocuiesc testarea cu un proiect Supabase real**. Până la conectarea proiectului clientului nu sunt validate livrarea efectivă a SMS-urilor, autentificarea găzduită, e-mailurile de resetare a parolei sau comportamentul pe infrastructura finală.

---

## Ce este necesar din partea restaurantului

Pentru a pregăti pilotul, sunt necesare următoarele informații și decizii:

1. **Contul Supabase al clientului** – proiectul de bază de date și autentificare va fi creat și deținut de client.
2. **Regulile programului de fidelitate** – pragul de ștampile, condiția de acordare, recompensele, costul lor în ștampile, eventualele limite și perioade de valabilitate.
3. **Materialele oficiale de brand** – logo vectorial, culori, fonturi și variantele necesare pentru interfață și pictograma aplicației.
4. **Textele aprobate** – termenii programului și informarea de confidențialitate, revizuite de persoana responsabilă sau de consultantul juridic.
5. **Configurarea SMS și e-mail** – alegerea și configurarea furnizorilor, limitele de utilizare și costurile.
6. **Persoana de contact pentru confidențialitate** – adresa la care clienții pot trimite solicitări privind datele lor.
7. **Conturile și accesul operațional** – cine va administra platforma și ce angajați vor avea acces.

Nicio regulă comercială, recompensă, perioadă de păstrare a datelor sau campanie nu va fi activată fără decizia și aprobarea clientului.

---

## Date personale și confidențialitate

Platforma este proiectată să colecteze doar informațiile necesare funcționării programului: nume, număr de telefon, opțional e-mail, istoricul ștampilelor și recompenselor, precum și opțiunile de consimțământ.

- Numărul de telefon este verificat prin SMS în fluxul prevăzut.
- Acordul pentru marketing este opțional și separat de înscriere.
- Clientul își poate retrage acordul pentru marketing din profil.
- Codul QR nu conține numele sau numărul de telefon al clientului.
- Angajații și proprietarul au acces în funcție de rol.
- Operațiunile importante sunt înregistrate în jurnalul de audit.

**Documentele juridice nu sunt încă aprobate**, iar procedurile complete pentru exportul automat, rectificarea și ștergerea/anonymizarea datelor trebuie finalizate înainte de lansare. Detaliile și punctele care necesită decizie sunt documentate în [GDPR.md](docs/GDPR.md). Acest rezumat nu înlocuiește informarea juridică și consultanța de specialitate.

---

## Ce nu face parte din versiunea actuală

Pentru a avea așteptări corecte, următoarele funcționalități nu sunt disponibile în versiunea actuală:

- Carduri Apple Wallet sau Google Wallet.
- Aplicație nativă Android ori iOS.
- Înregistrarea ștampilelor fără conexiune la internet sau sincronizarea ulterioară.
- Integrare cu casa de marcat/POS și calculul vânzărilor.
- Campanii automate prin SMS, e-mail sau WhatsApp.
- Oferte, recomandări de produse sau asistent AI.
- Automatizări de retenție și segmentare avansată a clienților.

Acestea pot fi analizate și prioritizate ulterior, după validarea versiunii de bază și după ce restaurantul furnizează informațiile și aprobările necesare.

---

## Tehnologie și administrare

Platforma este o aplicație web mobilă construită cu Next.js, TypeScript și Supabase. Este proiectată pentru găzduire web, nu pentru distribuire prin magazinele de aplicații.

Codul sursă este păstrat într-un repository GitHub privat, iar verificările automate rulează prin GitHub Actions. Accesul la repository este separat de accesul la conturile și datele operaționale ale restaurantului.

Documentația tehnică detaliată este disponibilă în folderul [docs](docs/), inclusiv:
- [Arhitectura aplicației](docs/ARCHITECTURE.md)
- [Configurarea Supabase](docs/SUPABASE-SETUP.md)
- [Interfața pentru clienți](docs/CUSTOMER.md)
- [Interfața angajaților](docs/STAFF.md)
- [Panoul proprietarului](docs/ADMIN.md)
- [Date personale și consimțământ](docs/GDPR.md)
- [Planul Apple Wallet și Google Wallet](docs/WALLET.md)

---

## Următorul obiectiv

Următoarea etapă importantă este configurarea proiectului Supabase deținut de client, aplicarea migrărilor bazei de date, configurarea autentificării și SMS-urilor, apoi testarea fluxurilor reale cu reprezentanții restaurantului.

**Pilotul va putea fi considerat pregătit pentru lansare numai după configurarea infrastructurii, aprobarea regulilor și documentelor, testarea cu utilizatori reali și acceptarea rezultatului de către client.**
