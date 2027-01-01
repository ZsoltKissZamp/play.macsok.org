# play.macsok.org – ingyenes asztalfoglalás QR-kóddal

Terv, 2026-12-07 (2. változat, a válaszok alapján). Kiindulás: a Sevent stackje (React + Vite + TS, Hono + MySQL, Plesk Node 21, GitHub Actions → `deploy` ág).

## Mi valósult meg másképp (2026-12-31)

A szakaszok a döntéseket az eredeti szövegükkel őrzik. Ahol a megvalósítás eltér tőlük, ott ez a táblázat és a kód az irányadó.

| Szakasz | A terv | A megvalósítás |
| --- | --- | --- |
| 3., 6.6 | Az asztal QR-kódja a `/t/<qrToken>` címre visz | `/?t=<token>` (8. szakasz 6. pont); az app onnan nyitja meg az asztal oldalát |
| 4.8, 6.4, 7. | A hibajelentésnek állapota van (új, vizsgálva, javítva), a felhasználóhoz megjegyzés és figyelmeztetés írható | A hibajelzés naplóbejegyzés, állapot nélkül; a felhasználó tiltható |
| 4.8, 8. | A szabályzat az admin felületén szerkeszthető | A szöveg a fordítások között van, a verziója `RULES_VERSION` |
| 5., 7. | Később geolokáció | Nincs (8. szakasz 5. pont) |
| 6.1 | Közös ellenőrzés a zod csomaggal | Saját ellenőrzés a `shared/` szabályaiban és a végpontokban |
| 6.1 | A szerver néhány fájl (`app.ts`, `db.ts`, `booking.ts`…) | `server/app/`, `server/storage/`, `server/mail/`, `server/push/`; a foglalás szabályai a `shared/logic/` mappában |
| 6.2 | Négy nyelv | 16 nyelv |
| 6.3 | A jelszó argon2id-vel, vagy belépőlink e-mailben | A jelszó scrypt-tel (`server/auth.ts`), és Google-belépés; belépőlink nincs |
| 6.3, 6.4 | A munkamenetek a `sessions` táblában | Aláírt süti, tábla nélkül; a `sessionVersion` növelése mindenhonnan kiléptet, 180 nap után magától lejár |
| 6.4 | Külön tábla minden fogalomnak | Néhány `play_…` tábla, bennük JSON-dokumentumokkal: egy helyszín az asztalaival, foglalásaival és soraival együtt egy dokumentum (`server/storage/schema.ts`) |
| 6.4 | Nem kell időzített feladat | Az állapotok lekéréskor számolódnak, de a futó szerver óránként takarít és emlékeztetőt küld (`server/app/context/chores.ts`) |
| 6.5 | A végpontok listája | A teljes, tesztelt lista a `tests/api/endpoints.ts`; a foglalás műveletei a `/api/t/:qr/…` címeken vannak |
| 6.6 | A profil a `/me`, a helyszín kezelése az `/admin/…` alatt | `/profile` és `/me/stats`; a helyszínt a saját oldala Kezelés fülén kezelik; az útvonalak a `src/app/App.tsx`-ben |
| 8. | A napló megőrzése 12 hónap (javaslat) | 730 nap (`LOG_RETENTION_DAYS`) |
| 11. | Levelek a `server/mail.ts`-ben, `/api/cron?key=…` | `server/mail/`, és a kulcs a fejlécben utazik (24. szakasz) |
| 22.6 | 135 kB korlát a fő csomagra | Mért méret 5% ráhagyással (`tests/size.mjs`) |
| 23. | 137 végpont | A szám változik; teszt ellenőrzi, hogy minden végpont szerepel a listában |

## 1. Cél

Regisztrált játékos a helyszínen beszkenneli az asztal QR-kódját, látja, hogy szabad-e, és ha igen, **ingyen** lefoglalja fél vagy egy órára (hosszabbítható). A labdát a pultnál kapja meg a foglalás felmutatásával, és lejáratkor visszaviszi. Előre csak **szándékot** lehet jelezni („18:00 körül jövök”), ez nem foglal le semmit: **mindig az kapja az asztalt, aki már ott van.**

A rendszer lényege, hogy minden percről és minden labdáról tudjuk, kinél volt – ez a vandalizmus elleni fő védelem.

## 2. Alapelvek (döntések)

| Döntés | Következmény |
| --- | --- |
| Ingyenes | Nincs fizetés, kredit, számlázás. |
| Labdát a pult adja ki, lejáratkor vissza kell adni | Van **pult szerepkör** és pult-nézet: kiadva / visszaadva. Vissza nem adott labda = figyelmeztetés a játékosnak. |
| Foglalni csak a helyszínen lehet | Foglalás csak QR-szkennelésből indulhat. Nincs időpontra foglalás. |
| Előre csak szándék | A szándék **soha nem blokkol** asztalt; tájékoztató jellegű. |
| Aki ott van, az kapja | A helyszínen lévő, sorban álló játékos elsőbbséget kap a hosszabbítással szemben is. |

## 3. Fogalmak

| Fogalom | Leírás |
| --- | --- |
| **Helyszín** (location) | Fizikai hely (kocsma, klub). Név, cím, nyitvatartás, felelős(ök), pultosok. |
| **Asztal** (table) | Egy helyszínhez tartozik, egy állandó QR-kóddal: `https://play.macsok.org/t/<qrToken>`. |
| **Foglalás** (booking) | Játékos + asztal + kezdés + vége. 30 vagy 60 perc, hosszabbítható. Ide kötjük a labdát is. |
| **Szándék** (intent) | „Ekkor körül jövök ide (esetleg erre az asztalra).” Nem foglal; mások látják. |
| **Sor** (queue) | A helyszínen lévő játékosok, akik egy asztalra várnak. Csak QR-szkenneléssel lehet beállni – így biztos, hogy ott vannak. |
| **Szabályzat** (rules) | Verziózott használati szabályzat; regisztráció után, az első használat előtt pontonként kötelező elfogadni, új verziónál újra. |
| **Hibajelentés** (report) | Fotó + leírás egy asztalról; foglalás elején és bármikor beküldhető. |

### Asztal státuszai

- **Szabad** – nincs futó foglalás, nincs zárolva, a helyszín nyitva van. (Ha van sor, a sor elején álló kap rá 3 percet – ld. 4.4.)
- **Foglalt** – van futó foglalás. Mindenki látja, meddig tart, és hányan várnak rá.
- **Zárolt** – admin/helyszínfelelős zárolta (javítás, rendezvény, sérülés), indoklással.
- (+ **Zárva** – nyitvatartáson kívül.)

A státuszt **nem tároljuk**, hanem lekéréskor számoljuk a foglalásokból, a sorból és a zárolásból → nincs szükség cronra.

## 4. Felhasználói folyamatok

### 4.1 Regisztráció (egyszer)
1. Név, e-mail, jelszó **vagy** e-mailes belépőlink. E-mail megerősítés kötelező a foglaláshoz.
2. **Szabályzat** képernyő: rövid, ikonos pontok, mindegyik mellett külön pipa:
   - Nem görbítjük, nem rángatjuk a rudakat (és ha a klub így akarja: nincs pörgetés).
   - Nem rugdossuk, nem toljuk, nem ülünk / támaszkodunk rá.
   - Nem teszünk italt, poharat, telefont, ételt az asztalra; nem öntünk bele semmit.
   - A labdát nem dobáljuk, nem ütjük ki szándékosan, nem visszük el.
   - **A labdát a pultnál kapod, és a foglalás végén vissza kell vinni a pulthoz.**
   - Nem állítunk semmit az asztalon (lábak, gumik, rudak, csavarok).
   - Ha sérülést látsz, **játék előtt** jelezd – különben a te foglalásodhoz kötjük.
   - Rongálás vagy vissza nem adott labda esetén a fiók letiltható, a kár megtéríthető.
3. Mentjük: `user_id`, `rules_version`, időbélyeg, IP.

### 4.2 Szándék előre (otthonról is)
1. A főoldalon / helyszín oldalon: **„Jövök”** → helyszín, kb. időpont (pl. 18:00, ±30 perc ablak), opcionálisan asztal és játékosszám.
2. A helyszín és az asztalok oldalán látszik: „18:00 körül 2 játékos jelezte, hogy jön.” Ebből mindenki láthatja, mikor lesz forgalom.
3. A szándék **semmit nem foglal**. Ha az illető megérkezik, ugyanúgy szkennel, mint bárki más; ha az asztal foglalt, beáll a sorba.
4. A szándék magától lejár az ablak végén; a játékos törölheti. Egy játékosnak egyszerre max. 1 aktív szándéka lehet.
5. (Opcionális, 2. fázis) Visszajelzés: ha valaki rendszeresen jelez, de nem jön (nem szkennel a helyszínen), a szándékai halványabban / „nem megbízható” jelzéssel látszanak.

### 4.3 QR-szkennelés → foglalás
1. A telefon kamerája megnyitja a `/t/<qrToken>` oldalt (nem kell app).
2. Bejelentkezés nélkül is látszik: helyszín, asztal, **státusz**, mikor szabadul, hányan várnak. A jelzett szándékok („ki jön”) csak belépve (ld. 10.).
3. **Szabad** asztal, bejelentkezve (és nincs előtte senki a sorban):
   - „Rendben van az asztal?” → *Igen* / *Hibát jelzek* (fotó).
   - **30 perc** / **60 perc** → **foglalási kérés**. A kérés lefoglalja az asztalt, amíg a pult dönt róla, de legfeljebb `confirmMin` percig (alapból 10; az admin 2–30 perc között állíthatja). Utána magától lejár.
4. Kérés után a **„Mutasd ezt a pultnál”** képernyő: név, asztal, időtartam, **QR-kód** (`https://play.macsok.org/?c=<token>`), 4 jegyű tartalék kód, élő óra, hogy ne lehessen képernyőképpel csalni. A pultos a pult-nézetben beolvassa a kódot, és:
   - **Jóváhagyja** → ekkor indul az óra, és egyben a labda is kiadva. Jóváhagyáskor újra ellenőrizzük a tiltást és a labdatartozást.
   - **Elutasítja** indokkal (nincs itt / labdatartozás / asztal nem használható / egyéb) → az asztal szabad, vagy a sorban következőé; a játékos látja az indokot.
   - A játékos maga is visszavonhatja a kérést. A QR-kód egyszer használható, és csak az adott helyszín pultján érvényes.
5. **Foglalt**, és az övé: visszaszámláló, **Hosszabbítás**, **Befejezés most**, **Hibát jelzek**.
6. **Foglalt**, és nem az övé: **„Beállok a sorba”** → látja a helyét a sorban és a várható időt.
7. **Zárolt**: indok, várható feloldás.

### 4.4 Sor – „aki ott van, az kapja”
- Sorba állni csak az asztal QR-kódjának szkennelésével lehet (= a játékos a helyszínen van). Egyszerre csak egy sorban állhat, és nem lehet aktív foglalása.
- Amikor az asztal felszabadul (lejárat vagy korai befejezés), a sor elején álló kap **3 percet**, hogy az oldalon megnyomja a „Foglalom” gombot (közben újra megerősíti, hogy ott van). Ha nem teszi, kiesik, és a következő jön. Ha a sor üres, bárki foglalhat.
- Sorban állás 30 perc után magától lejár, ha nem frissíti (újraszkennelés) – így nem marad bent, aki hazament.
- A szándék itt nem számít: aki jelezte, hogy jön, de nincs ott, nem előzhet meg senkit.

### 4.5 Hosszabbítás
- Csak a foglalás utolsó ~10 percében.
- **Csak ha senki nem áll sorban az asztalra** (az ott lévőé az elsőbbség).
- Nem ütközhet zárolással / zárási idővel.
- Opcionális max. összidő egyben (pl. 2 óra), helyszínenként állítható.
- Egy játékosnak egyszerre egy aktív foglalása lehet.
  2026-12-29: több helyszínen is. Ha két helyszínen egyszerre kért asztalt, a jóváhagyáskor derül ki: a második pult
  üzenetet kap, hogy máshol már fut foglalása. Ha a két pult ugyanabban a pillanatban hagyja jóvá, legfeljebb az
  egyik foglalás indul el, a visszavont kérés újra vár.

### 4.6 Befejezés és labda vissza
- Lejáratkor az asztal szabad lesz (számolt státusz), korai befejezéskor azonnal.
- Lejárat előtt 5 perccel figyelmeztetés az oldalon (később push): „Vidd vissza a labdát a pulthoz.”
- A pultos a pult-nézetben: **Labda visszaadva**. Ezzel zárul le a foglalás teljesen.
- Ha a lejárat után X perccel (pl. 15) sincs visszaadva: a foglalás „labda tartozás” állapotú, a pult-nézetben pirosan látszik, a játékos **nem foglalhat újat**, amíg rendezve nincs (a pultos vagy admin rendezi: visszahozta / elveszett → figyelmeztetés vagy tiltás).

### 4.7 Pult-nézet (pultos szerepkör)
Tableten vagy a pultos telefonján, egyetlen képernyő a helyszín összes asztalával:
- **QR beolvasása**: a pult eszközének kamerájával (BarcodeDetector, ahol nincs: jsQR). A beolvasott kérésnél látszik a név, az asztal, az időtartam, az állapot-ellenőrzés és az esetleges tartozás → **Jóváhagyom – labda kiadva** / **Elutasítom**. Ha a pult eszköze sima kameraalkalmazással nyitja meg a linket, ugyanide jut.
- **Jóváhagyásra vár** lista: kamera nélkül a játékos 4 jegyű kódjával lehet jóváhagyni, vagy elutasítani.
- Asztalonként: állapot (szabad / jóváhagyásra vár / foglalt / felajánlva / zárolt / zárva), ki foglalja, meddig, labda kint van-e, hányan várnak.
- Gomb: **Labda visszaadva** (a kiadás a jóváhagyással történik).
- Lista: lejárt, de vissza nem adott labdák.
- Gyors akciók: foglalás lezárása (pl. elment a játékos), asztal zárolása („kiömlött rá valami”) feloldásig vagy 15 / 30 / 60 / 120 percre. Zárolás a függő kérést is visszavonja.
- A pultos belépése: saját fiók `bar` szerepkörrel az adott helyszínhez, vagy egy helyszínhez kötött, hosszan élő „pult eszköz” belépés (nyitott kérdés).

### 4.8 Admin / helyszínfelelős
- Helyszínek, asztalok, pultosok kezelése; **QR-matrica nyomtatása** (asztalonként QR + név + szabálykivonat).
- Asztal zárolása/feloldása indoklással (időzítve is).
- Élő nézet (a pult-nézet bővített változata) és **napló**: adott asztal adott időpontjában ki játszott, kinél volt a labda.
- Hibajelentések kezelése (új → vizsgálva → javítva), a kapcsolódó foglalásokkal.
- Felhasználók: megjegyzés, figyelmeztetés, ideiglenes / végleges tiltás.
- Szabályzat szerkesztése → új verzió.

## 5. Visszaélések elleni védelem

| Kockázat | Megoldás |
| --- | --- |
| Lefotózott QR-ral otthonról foglal / áll sorba | Egyszerre 1 foglalás vagy 1 sorhely; a sorhely lejár; a labdát személyesen kell felvenni a pultnál. Ha nem veszi fel 10 percen belül, a pultos lezárhatja a foglalást. Később: geolokáció. |
| Szándékkal „foglal” | A szándék semmit nem blokkol. |
| Fake fiókok | E-mail megerősítés; később telefonos ellenőrzés vagy admin-jóváhagyás. |
| Rongálás | Szabályzat + állapot-ellenőrzés foglaláskor + teljes napló + tiltás. |
| Labda nem jön vissza | Labda a foglaláshoz kötve; tartozás → nem foglalhat; figyelmeztetés/tiltás. |
| Asztal végtelen tartása | Hosszabbítás csak üres sornál, max. összidő. |
| Ketten egyszerre foglalnak | Tranzakció + `SELECT … FOR UPDATE` az asztal sorára. |

## 6. Technikai felépítés

### 6.1 Repo és deploy
- Külön repo (mint a macsok.org), a Sevent mintájára:
  ```
  src/          React frontend (Vite)
  server/       Hono app (app.ts, main.ts, db.ts, auth.ts, mail.ts, booking.ts)
  shared/       közös típusok + validáció (zod)
  ```
- Build: `vite build` → `dist/`, `esbuild server/main.ts` → `dist-server/app.js`; GitHub Actions → `deploy` ág → Plesk (Node 21.7.3). Egy Node app szolgálja ki az API-t és a statikus fájlokat.
- MySQL/MariaDB a Plesken; fejlesztéshez és tesztekhez memóriás `Storage`, mint a Seventben.

### 6.2 Mi jön át a Seventből
Hono szerver váz, `Storage` absztrakció (memória + MySQL), vitest-es API-tesztek, `qrcode-generator`, i18n (hu forrás, ro, en, de), telefonos elrendezés, deploy workflow.

### 6.3 Ami más, mint a Seventben
- **Kell bejelentkezés** (személyhez kell kötni az asztalt és a labdát). E-mail + jelszó (argon2id) és/vagy e-mailes belépőlink; `httpOnly` + `Secure` + `SameSite=Lax` cookie, szerveroldali `sessions` tábla. E-mail a Plesk SMTP-n (nodemailer).
- Nincs offline / IndexedDB: a szerver az egyetlen igazság.
- Szerepkörök: nem regisztrált, `user`, `bar` (helyszínekhez rendelve), `admin` (ld. 10.).
- Élő frissítés: a táblázatos nézetek (pult, asztal-oldal) 5–10 mp-enként lekérdeznek; SSE később, ha kell.

### 6.4 Adatbázis (vázlat)

```sql
users(id, name, email UNIQUE, password_hash NULL, email_verified_at,
      is_superadmin BOOL, status ENUM('active','warned','banned'), banned_until NULL, created_at)
sessions(id, user_id, token_hash, expires_at, created_at)
email_tokens(id, user_id, kind ENUM('verify','login','reset'), token_hash, expires_at)

rules_versions(id, version INT, lang, body_md, published_at)
rules_acceptances(user_id, rules_version, accepted_at, ip)          -- PK(user_id, rules_version)

locations(id, name, address, lat, lng, timezone DEFAULT 'Europe/Bucharest',
          opening_hours JSON, settings JSON)  -- hosszabbítási ablak, max. összidő, sor-türelmi idő, labda-határidő
location_staff(location_id, user_id, role ENUM('bar','admin'))

tables(id, location_id, name, qr_token UNIQUE, active BOOL,
       locked BOOL, lock_reason NULL, locked_until NULL, locked_by NULL)

bookings(id, table_id, user_id, starts_at, ends_at, ended_at NULL, condition_ok BOOL,
         ball_out_at NULL, ball_out_by NULL, ball_back_at NULL, ball_back_by NULL,
         ball_status ENUM('none','out','back','overdue','lost') DEFAULT 'none',
         created_at, INDEX(table_id, ends_at), INDEX(user_id, ends_at))
booking_events(id, booking_id, kind ENUM('create','extend','end','ball_out','ball_back','staff_end'),
               minutes NULL, at, by_user)

queue_entries(id, table_id, user_id, joined_at, refreshed_at, offered_at NULL,
              status ENUM('waiting','offered','taken','expired','left'))
intents(id, location_id, table_id NULL, user_id, around_at, window_min, players NULL,
        status ENUM('active','arrived','expired','cancelled'), created_at)

reports(id, table_id, user_id, booking_id NULL, kind ENUM('damage','dirty','missing_ball','other'),
        text, photo_path NULL, status ENUM('new','checking','fixed','rejected'), created_at)
user_notes(id, user_id, admin_id, kind ENUM('note','warning','ban'), text, created_at)
```

Időpontok UTC-ben, megjelenítéskor a helyszín időzónájában. Az `overdue` és a lejárt sor/szándék szintén lekéréskor számolódik (nem kell cron).

**Pontosítva (2026-12-30):** a helyszín időzónája a nyitvatartásáé; ha nincs neki, a szerveré (`TIME_ZONE`). **2027-01-01:** a helyszínnek saját időzónája van (`LocationDoc.tz`): az új helyszín a létrehozója böngészőjéét kapja, és a Kezelés → Adatok részben átállítható. A nyitvatartáséval mindig azonos, és a nyitvatartás törlése után is megmarad. Átállításkor a nyitvatartás órái maradnak, az események pillanata nem változik, csak más órát mutat. A szerveré azoké marad, amelyeknek egyik sincs. Ebben jelenik meg és ebben értendő beíráskor minden helyszínhez kötött időpont az appban, a levelekben és az értesítésekben. Ha a készülék órája mást mutat, az időpont mögött ott a zóna (pl. „19:00 EET”). Az események leveleiben és értesítéseiben mindig ott van (2027-01-01), mert a szerver nem tudja, hol olvassák. Ami nem helyszínhez kötött (például a regisztráció ideje az adminnál), a készülék ideje szerint látszik.

### 6.5 API (Hono)

```
POST /api/auth/register | login | logout ;  GET /api/auth/verify?token=
GET  /api/me                          + szabályzat-elfogadás hiányzik-e, labda-tartozás
GET  /api/rules/current ; POST /api/rules/accept {version}

GET  /api/locations                   + élő összesítés (szabad asztalok, szándékok)
GET  /api/locations/:id               asztalok státusza, sorok, szándékok
POST /api/intents                     {locationId, tableId?, aroundAt, players?}
DELETE /api/intents/:id

GET  /api/t/:qrToken                  asztal + számolt státusz + sor + saját foglalás/sorhely
POST /api/t/:qrToken/book             {minutes: 30|60, conditionOk, reportId?}
POST /api/t/:qrToken/queue            beállás / frissítés (csak szkennelésből)
DELETE /api/queue/:id
POST /api/bookings/:id/extend         {minutes: 30|60}
POST /api/bookings/:id/end
POST /api/reports                     multipart (fotó ≤ 2 MB, szerveren átméretezve)

# pult
GET  /api/bar/:locationId             élő nézet
POST /api/bar/bookings/:id/ball-out | ball-back | ball-lost | end
POST /api/bar/tables/:id/lock

# admin
CRUD /api/admin/locations, /tables, /staff
POST /api/admin/tables/:id/lock|unlock
GET  /api/admin/tables/:id/history?from=&to=
GET/PATCH /api/admin/reports
POST /api/admin/users/:id/note|warn|ban|unban
POST /api/admin/rules
GET  /api/admin/locations/:id/qr-sheet
```

Rate limit a belépésre, foglalásra, sorba állásra.

### 6.6 Frontend oldalak

```
/                    saját foglalás / sorhely / szándék, vagy „Szkenneld be az asztal QR-kódját” + helyszínek
/l/:locationId       helyszín: asztalok élőben, szándékok, „Jövök” gomb
/t/:qrToken          asztal-oldal (a QR ide visz) – a legfontosabb képernyő
/login /register /verify /rules
/me                  profil, előzmények, nyelv
/bar/:locationId     pult-nézet
/admin/...           helyszínek, asztalok, személyzet, napló, jelentések, felhasználók, QR-nyomtatás
```

Mobil-first, nagy gombok, színkód: zöld szabad, piros foglalt, sárga „sorban állónak felajánlva”, szürke zárolt. Visszaszámláló a kliensen, a szerver ideje a mérvadó (`serverNow` minden válaszban). PWA-ként telepíthető. Bejelentkezés nélkül a `/t/…` oldalon látszik a státusz, a gomb belépésre visz, majd vissza ugyanerre az asztalra.

## 7. Ütemezés

**1. fázis – MVP**
- Repo, váz, deploy, séma + migrációk.
- Regisztráció, e-mail megerősítés, belépés, szabályzat-kapu.
- Asztal-oldal: státusz, foglalás 30/60, állapot-ellenőrzés, hosszabbítás, befejezés, „Mutasd a pultnál” kártya.
- Sor (beállás szkenneléssel, 3 perces felajánlás, hosszabbítás tiltása sornál).
- Pult-nézet: labda kiadva/visszaadva, tartozások.
- Szándék jelzése és megjelenítése.
- Admin: helyszín/asztal/személyzet, zárolás, QR-nyomtatás, napló.
- Tesztek: ütközések, sor-logika, hosszabbítási szabályok, labda-tartozás, státuszszámítás.

**2. fázis**
- Hibajelentés fotóval + admin kezelés, figyelmeztetés/tiltás munkafolyamat.
- Web push (lejárat előtt, sorban: „te jössz”). **Kész**, meccshíváshoz és eseményekhez is.
- Szándék-megbízhatóság, geolokációs ellenőrzés.
- Statisztika: kihasználtság asztalonként/órára, szándékok vs. tényleges érkezés.

**3. fázis (ha kell)**
- Sevent-integráció: versenyhez az asztalok automatikus zárolása.

## 8. Döntések (2026-12-07, 3. kör)

1. **Asztalhasználat csak nyitott pultnál.** A pult-nézetben van „Pult nyitva / zárva” kapcsoló. Zárt pultnál minden asztal „Zárva”, foglalni és sorba állni nem lehet; zárásnál a futó foglalások véget érnek, a sor kiürül, a kint lévő labdák tartozásként megmaradnak.
2. ~~**Közös pult-fiók helyszínenként.**~~ Felváltotta a név szerinti pultos fiók (10.).
3. **Szándék csak helyszínre:** kezdési idő + tervezett időtartam (30 perc / 1 óra / másfél / 2 óra).
4. **A pultos is zárolhat** asztalt (indoklással).
5. Geolokáció nem kell; a jelenlétet a pultnál felvett labda bizonyítja.
6. A QR-kód linkje `https://play.macsok.org/?t=<token>` – így a webszerver beállításától függetlenül mindig a főoldalra érkezik.

### Még később eldöntendő
- Több játékos megadása egy foglalásban (2v2).
- Napló megőrzési ideje (javaslat: 12 hónap).
- Szabályzat szerkesztése adminfelületről (az MVP-ben a szabályzat a kódban van, verziószámmal).

## 9. Döntések (2026-12-09): pult-jóváhagyás QR-kóddal

1. A foglalás kéréssel indul; **a pult jóváhagyása egyben a labda kiadása**, és az óra is ekkor indul (nem a kéréskor).
2. **Hosszabbításhoz nem kell** pult-jóváhagyás (a labda már kint van); a sor-szabály marad.
3. A kérés **lefoglalja az asztalt**, érvényessége helyszínenként állítható (`confirmMin`, 2–30 perc, alapból 10). A régi `pickupMin` („nem vette fel a labdát”) megszűnt.
4. Ha a sorból felajánlott asztalra tett kérést a pult elutasítja, a játékos **elveszíti a helyét**: az asztal a következőé.
5. Kamera nélkül a listából is jóvá lehet hagyni, **de csak a játékos 4 jegyű kódjával**.
6. A zárolásnak lehet **időzített feloldása** (15 / 30 / 60 / 120 perc), vagy marad feloldásig.
7. ~~A „pult account” a pult-kulcsos eszköz.~~ Felváltotta a név szerinti pultos fiók (10.).

## 10. Döntések (2026-12-09): négy felhasználótípus

| Típus | Mit lát / tehet |
| --- | --- |
| **Nem regisztrált** | Helyszínek, asztalok állapota. A „ki jön” lista és darabszám **nem** látszik. |
| **Felhasználó** (`user`) | Foglal, sorba áll, jelzi, hogy jön, látja, ki jön. |
| **Pultos** (`bar`) | Mint a felhasználó, plusz a hozzárendelt helyszínek pult-nézete: QR-jóváhagyás, labdák, zárolás, pult nyitása/zárása. |
| **Admin** (`admin`) | Mindent kezel: helyszínek, asztalok, beállítások, napló, felhasználók; szerepkört ad (pultos helyszínekkel, admin). |

1. A szerepköröket az admin felület **Felhasználók** oldalán kezeljük – nincs külön aldomain (egy app, egy belépés; a jogosultságot úgyis a szerver ellenőrzi).
2. **Egy, globális admin** szerepkör; a helyszínenkénti admin megszűnt. Az `ADMIN_EMAILS` adminjai mindig adminok, a felületről nem fokozhatók le és nem tilthatók; saját szerepkörét senki nem módosíthatja (nem zárhatja ki magát).
3. **Csak név szerinti pultos fiókok**: a közös pult-kulcs megszűnt. A napló név szerint rögzíti, ki hagyta jóvá a kérést, ki vette vissza a labdát.
4. Átállás: a régi helyszín-adminok és pult-kulcsok a deploy után nem működnek; az adminnak a Felhasználók oldalon kell kiosztania a pultos és admin szerepköröket.
5. **Új helyszín pultossal vagy anélkül**: létrehozáskor megadható egy regisztrált felhasználó (e-mail), aki pultos szerepkört kap a helyszínhez; admin is megadható (szerepkört nem kap, minden pultot kezel), és üresen is hagyható. Az asztalok darabszáma is megadható (#1, #2…, legfeljebb 30). Az admin helyszín-oldalán látszik, kik a pultosai.
6. **A „Pult” gomb csak a pultosé**: az ő pultjához visz (több helyszín esetén választó oldalra). Az adminnak nincs pult gombja; a szerver továbbra is engedi, hogy szükség esetén belépjen a pultba.
7. **Publikus / nem publikus helyszín** (admin állítja, a helyszín oldalán). Nem publikus helyszín csak az adminoknak és a hozzárendelt pultosoknak létezik: listában, helyszín-oldalon, asztal-QR-linken és foglalásnál is; mindenki másnak „nem található”. Új helyszín alapból nem publikus (előbb beállítható, kinyomtathatók a matricák), a korábbi helyszínek publikusak maradnak.

## 11. Események és versenyek (terv, 2026-12-09)

**Alapelv.** Az esemény a Playben él, a versenyei (sorsolás, meccsek, eredmények) az esemény dokumentumán belül. Belépni csak Play-fiókkal lehet; a jogosultság a Play szerepköreiből jön (admin, a helyszín pultosa, résztvevő, néző). A Sevent versenymotorja (`src/engine`) változatlanul átkerül `shared/engine/` alá; a `feature/qr_code_support` ágból a szinkron (műveletek, a szerver ugyanazzal a motorral alkalmazza, offline sor) és az élő nézet jön át, kulcsok helyett Play-jogosultsággal. A sevent.macsok.org marad a helyi, offline eszköz (`main` ág).

**Esemény.** Típus (verseny / klubest-edzés / bajnoki forduló / zártkörű / egyéb), név, leírás, díjazás, nevezési díj (szöveg), kezdés–vége, jelentkezési határidő, asztalok, előkészítés (alapból 30 perc), létszám (felette várólista), formátum (egyéni / páros / DYP, Sevent-rendszer), hozzáférés (nyílt / meghívásos; nem publikus helyszínen mindig meghívásos), szervező, állapot (piszkozat → közzétéve → lezárva / lemondva), résztvevők (jelentkezett / várólista / meghívott / lemondta / törölve; pár; megjelent-e), később a versenyek és a végeredmény.

**Szabályok.**
- Szervezhet: admin bárhol, pultos a saját helyszínén.
- Nyílt jelentkezés azonnali, létszám felett várólista; lemondáskor a várólista első tagja automatikusan bekerül. Pár opcionálisan jelölhető, kölcsönös megerősítéssel; pár nélkül a verseny sorsol.
  2027-01-01: a szervező eseményenként állítja, hogy a határidő után jelentkezhet-e még új játékos,
  az esemény végéig. Alapból nem, és a korábbi eseményeknél sem. A létszám, a várólista és a meghívás
  szabályai ilyenkor is érvényesek; a helyszínen megjelentet a szervező kikapcsolva is felveheti (`lateSignup`).
- Meghívás csak regisztrált felhasználóknak (kereső, e-mail, meghívólink és meghívó-QR).
  2026-12-29: a kereső névrészletre vagy a teljes e-mail-címre ad találatot. A cím egy részletére
  nem, mert abból betűnként ki lehetne olvasni mások címét. Piszkozatnál nem keres, és
  felhasználónként 10 perc alatt 300 keresés után várni kell.
- Az esemény asztalai az előkészítés kezdetétől a végéig „Zárolt – Rendezvény”; foglalás csak akkor jöhet létre (és hosszabbítás csak addig), ha előtte véget ér. Számolt állapot, cron nélkül.
- Nem publikus helyszín rejtve marad; a meghívottak csak az eseményt látják.

**Az esemény QR-kódja** (`/?e=<esemény>`, nyomtatható plakát): előtte az esemény oldala és jelentkezés; a versenynapon a bejelentkezési ablakban (alapból 60 perccel a kezdés előtt) „Itt vagyok”, mint az asztal-QR-nál; a verseny alatt élő nézet (saját meccs és asztal, tabella, saját eredmény beírása); utána végeredmény. Meghívásos eseménynél csak a jogosultaknak nyílik meg; külön meghívó-QR veszi fel a meghívottak közé.

**Versenynap.** Jelenlét QR-ral vagy a pultnál pipálva → a szervező vagy a pult a bejelentkezettekkel indítja a versenyt (Sevent-varázsló, az esemény asztalaival) → élő szinkron. Eredményt a szervező és a pult bármelyik meccshez, a játékos a saját meccséhez írhat; eltérő beírásnál vitatott, a szervező dönt; minden név szerint naplózva.

**E-mailek.** Meghívó, visszaigazolás, várólistáról bekerülés, módosítás/lemondás, emlékeztető 24 órával előtte (a szerver óránként magától, `server/app/context/chores.ts`; kívülről a titkos `/api/cron` is indítja).

**Fázisok.**
1. Esemény-alap: adatmodell, szerkesztés, közzététel, nyílt jelentkezés várólistával és párokkal, asztalzárolás és foglalási korlát, esemény oldala, esemény-QR és nyomtatható plakát. **Kész (2026-12-09):** `shared/events.ts` (szabályok, tiszta függvények), `play_event_docs` tábla / `playEvents` a JSON-fájlban, `/api/events…` végpontok, az esemény foglalása a helyszín dokumentumában (`eventHolds`: az asztal „Zárolt – Rendezvény”, a foglalás és a hosszabbítás csak az előkészítés előtt érhet véget), esemény oldala (`/e/:id`, `/?e=`), plakát, űrlap (a Pult-nézetből és az esemény oldaláról), listák a Főoldalon, a Helyszínen és a Pultnál.
2. Meghívás és e-mail: meghívás regisztráltaknak, meghívólink és meghívó-QR, levelek, emlékeztető. **Kész (2026-12-09):** meghívott állapot (`invited`, `invitedAt`), meghívás név vagy e-mail alapján, meghívólink titokkal (`inviteToken`, újragenerálható), meghívó-plakát, levelek a `server/mail.ts`-ben (meghívó, jelentkezés, várólista, bekerülés, módosítás, lemondás, emlékeztető), `GET /api/cron?key=CRON_SECRET` (Plesk „URL abrufen”, óránként).
3. Versenynap I.: bejelentkezés QR-ral, jelenléti lista a pultnál, a motor átköltöztetése, versenyvarázsló. **Kész (2026-12-09):** „Itt vagyok” az esemény QR-oldalán (`CHECKIN_MIN` = 60 perccel a kezdés előtt a végéig), a szervező pipálja a jelenlévőket és felveszi a helyszínen jelentkezőket (létszám felett is); a Sevent-motor `shared/engine/` alatt (a tesztjeivel), `Tournament.eventId`, a versenyek az esemény dokumentumában (`PlayEvent.tournaments`); varázsló (`/e/:id/tournament/new`: a jelenlévők, az esemény párjai és asztalai előre kitöltve) és versenyoldal (`/e/:id/t/:tid`: körök / ágrajz, tabella / helyezések, a saját meccs kiemelve). A 4. fázisból előre hozva: a szervező és a pult beírja az eredményt, következő kör, lezárás, asztalok módosítása.
4. Versenynap II.: szinkron, élő nézet, eredménybeírás jogosultsággal, vitatott eredmény, ágrajz és tabella. **Kész (2026-12-09):** a játékos a saját, futó meccse eredményét beírhatja (`POST …/tournaments/:tid/report`); amíg az ellenfél nem válaszol, javíthatja. Ha az ellenfél ugyanazt írja be, az eredmény megerősített; ha mást, vitatott: az első beírás marad, a szervezőnél „Vitatott eredmények” kártya jelenik meg (bármelyik fél változatát elfogadhatja, vagy maga ír be másikat), és amíg van vitatott meccs, nem indul a következő kör. A szervező vagy a pult beírása mindig végleges. A beírásokat `PlayEvent.matchReports` tárolja; a meccssorok alatt jelzés: ki rögzítette, megerősítve, vitatott, megerősítésre vár. „A meccsed” kártya a versenyoldalon és az esemény oldalán (asztal, ellenfél, megerősítés). Szinkron: az esemény verziója (`updatedAt`) minden módosításkor szigorúan nő; a nézet 4 másodpercenként `?v=<verzió>` kéréssel kérdez, és változatlan állapotnál csak `{unchanged:true}` jön vissza. A Sevent feature-ágának offline műveletsorát nem vettük át: itt a szerver az egyetlen igazságforrás, a pult és a játékosok online vannak.
5. Archívum és rendrakás (a Sevent `main` ágáról az árva `dist-server/app.js` törlése; a `feature/qr_code_support` ág archívumként marad). **Kész (2026-12-09):** a lezárt versenyek dobogója (`podiumOf`: 1–3. hely; kieséses ágrajznál a közös 3. hely is, csoportos lebonyolításnál nincs) az esemény oldalán és a listákban. Archívum: `/events/past` (helyszínre szűrve `?l=<helyszín>`), a véget ért események a legújabbal kezdve, 20-asával lapozva (`GET /api/events?past=1&before=<kezdés>`), a versenyek dobogójával; link a Főoldal, a Helyszín és a Pult eseménylistája alatt. A közelgő lista és az emlékeztető-cron már csak a kezdési időablakot olvassa (`listPlayEvents` szűrővel, MySQL-ben a `starts_at` indexen), nem az összes eseményt. Sevent: az árva `dist-server/app.js` törölve, `dist-server/` a `.gitignore`-ban; a README a Playre mutat. A motor két példányban él (Sevent `src/engine`, Play `shared/engine`); javítást mindkettőbe át kell vinni.


## 12. Helyszín-admin (döntések, 2026-12-09) – kész

A 10/2. pontban megszüntetett helyszínenkénti admin visszatér, de név szerinti fiókkal, és csak a globális admin jelölheti ki.

| Típus | Mit tehet |
| --- | --- |
| **Admin** (globális) | Mint eddig; ő jelöli ki és veszi el a helyszín-admint (a helyszín admin-oldalán, e-mail-címmel). |
| **Helyszín-admin** | Csak a saját helyszínén: események; pultosok ki-/visszavonása e-mail-címmel; név, cím, publikus-e, szabályok; asztalok (új, átnevezés, ki/be, új QR, matricák); képek; napló; belép a pultba. |
| **Pultos**, **felhasználó** | Változatlan. |

Csak a globális admin: helyszín létrehozása, törlése, visszaállítása; helyszín-admin kijelölése; admin szerepkör; tiltás; más profilképének törlése; a teljes felhasználólista.

1. **Adat**: `User.managerOf: Id[]` (mint a `barOf`); a szerepkör (user/bar/admin) független tőle, így valaki az egyik helyszínen helyszín-admin, a másikon pultos lehet. Admin nem lehet helyszín-admin (neki minden jár).
2. **A pultosok továbbra is szervezhetnek eseményt** a saját helyszínükön.
3. **Pultos jog kiadása**: a helyszín-admin pontos e-mail-címmel ad hozzá pultost (felhasználólistát nem lát). Ha az illető másutt már pultos, csak ez a helyszín kerül a listájához; ha elveszti az utolsót, visszakerül felhasználónak.
4. **Egy helyszínnek több helyszín-adminja** is lehet.
5. **A publikus/nem publikus kapcsolót** a helyszín-admin is állíthatja.
6. **Határok**: helyszín-admin nem nyúlhat adminhoz és (a saját helyszínén) helyszín-adminhoz, magát sem; tiltott felhasználó semmit nem kaphat; törölt helyszínen a helyszín-admin jogai szünetelnek. Minden változás naplózva.
7. **Felület**: a helyszín-admin a fejlécben „Kezelés” gombot kap (több helyszínnél választó), amely a meglévő admin helyszín-oldalra visz; a globális részek (törlés, helyszín-adminok) csak az adminnak látszanak. A helyszín-admin a pultba is beléphet (a „Pult” gomb neki is megjelenik).

## 13. Saját helyszín minden felhasználónak, hivatalos jóváhagyással (döntések, 2026-12-10) – kész

**Cél.** Bármelyik regisztrált felhasználó létrehozhat magának egy helyszínt (pl. garázs, iroda, klub), és rögtön helyszín-adminként kezeli: asztalok, QR-matricák, pult, meghívásos események. Ahhoz, hogy a helyszín **hivatalos** legyen (publikus, mindenki látja a listában), egy globális admin jóváhagyása kell.

**Alapelv.** A „hivatalos” egy új jelző a helyszínen, a „publikus” mellett: publikus csak hivatalos helyszín lehet. Amíg nincs jóváhagyás, a saját helyszín pontosan úgy működik, mint ma egy nem publikus helyszín (10/7.): csak a kezelői, a pultosai és a meghívottak látják, az eseményei meghívásosak. Így a spam és a visszaélés nem jut el a nyilvánossághoz, a felhasználó viszont nem vár semmire.

### 13.1 Állapotok

| Állapot | Ki látja | Publikus lehet? | Események |
| --- | --- | --- | --- |
| **Saját** (`none`) | kezelők, pultosok, meghívottak, adminok | nem | csak meghívásos |
| **Jóváhagyásra vár** (`pending`) | mint fent; az adminoknál a várólistán | nem | csak meghívásos |
| **Elutasítva** (`rejected`) | mint fent; a tulajdonos látja az indoklást | nem | csak meghívásos |
| **Hivatalos** (`approved`) | a `public` kapcsoló szerint, mint ma | igen | nyílt vagy meghívásos |

Átmenetek: `none → pending` (kérés) · `pending → approved | rejected` (admin) · `rejected → pending` (újrakérés) · `approved → none` (az admin visszavonja; a helyszín nem publikus lesz).

### 13.2 Szabályok

1. **Ki hozhat létre**: megerősített e-mail-című, nem tiltott felhasználó (pultos és helyszín-admin is). Az admin továbbra is az admin felületen hoz létre helyszínt, az azonnal hivatalos.
2. **Egy fő, egy saját helyszín**: legfeljebb egy nem törölt helyszín, amelynek ő a létrehozója (`createdBy`), a hivatalos is beleszámít. Többet csak az admin adhat (ő hozza létre, és kinevezi helyszín-adminnak).
3. **A létrehozó helyszín-admin lesz** (`managerOf` + `createdBy`), a 12. pont minden jogával: asztalok, matricák, képek, szabályok, napló, pultosok, kitiltás, események, pult. További helyszín-admint továbbra is csak a globális admin nevezhet ki.
4. **Korlátok a jóváhagyásig**: legfeljebb 10 asztal (hivatalosként 30, mint ma); a `public` kapcsoló tiltva (`err_not_official`); az esemény hozzáférése mindig meghívásos (ez ma is így van a nem publikus helyszínen). A képek korlátja változatlan.
5. **Jóváhagyás kérése**: a helyszín bármelyik kezelője kérheti, rövid üzenettel (mi ez a hely, ki üzemelteti). Feltétel: van neve, címe és legalább egy asztala. Elutasítás után 24 óra múlva kérhető újra.
6. **Admin döntés**: jóváhagyás (opcionálisan rögtön publikussá is teszi, egy pipával), vagy elutasítás kötelező indoklással. A hivatalos státuszt később vissza is vonhatja indoklással: ekkor a helyszín nem publikus lesz, a nyílt események meghívásosként maradnak meg (ugyanúgy, mint amikor ma az admin kikapcsolja a publikus kapcsolót).
7. **Módosítás jóváhagyás után**: név- és címváltoztatás nem veszi el a hivatalos státuszt, de naplózva van, és az adminok az Admin oldalon „Változott hivatalos helyszínek” alatt látják (utólagos ellenőrzés).
8. **Törlés**: a tulajdonos törölheti a saját, nem hivatalos helyszínét (soft delete, ugyanazokkal a feltételekkel: közelgő közzétett esemény nélkül), és utána létrehozhat egy újat. Ha az admin törli (visszaélés miatt), az beleszámít a korlátba: ugyanaz a felhasználó nem hozhat létre újat, amíg az admin vissza nem állítja vagy véglegesen el nem dönti. A hivatalos helyszínt továbbra is csak az admin törölheti.
9. **Meglévő helyszínek**: ahol a mező hiányzik, az hivatalosnak számít (mind admin hozta létre), adatmigráció nem kell.
10. **Naplózás**: `location_create`, `location_request`, `location_approve`, `location_reject`, `location_revoke`, `location_delete` (a tulajdonosé is), név szerint.

### 13.3 Adatmodell

```ts
// LocationDoc
createdBy?: Id;                       // a saját helyszín létrehozója; admin által létrehozottnál hiányzik
official?: {                          // hiányzik = hivatalos (régi és admin-helyszín)
  state: 'none' | 'pending' | 'approved' | 'rejected';
  note?: string;                      // a kérés üzenete
  requestedAt?: number; requestedBy?: Id;
  decidedAt?: number; decidedBy?: Id;
  reason?: string;                    // elutasítás / visszavonás indoka
};
```

Segédfüggvény a `shared/` alatt: `isOfficial(doc)` (`!doc.official || doc.official.state === 'approved'`), `ownLocationCount(docs, userId)`, `maxTables(doc)`. MySQL-ben nem kell új oszlop: a helyszín dokumentum JSON-ban van. A várólistához az admin a helyszíneket úgyis betölti.

### 13.4 API

| Végpont | Ki | Mit |
| --- | --- | --- |
| `POST /api/locations` | felhasználó | `{name, address, tables}` → saját helyszín, `official.state='none'`, `managerOf` bővül |
| `POST /api/admin/locations/:id/official-request` | a helyszín kezelője | `{note}` → `pending`, levél az adminoknak |
| `POST /api/admin/locations/:id/official` | admin | `{decision: 'approve' \| 'reject' \| 'revoke', reason?, public?}` → levél a tulajdonosnak |
| `POST /api/admin/locations/:id/delete` | admin, **vagy** a tulajdonos nem hivatalos helyszínen | mint ma |
| `PATCH /api/admin/locations/:id` | mint ma | `public: true` csak hivatalos helyszínen |
| `GET /api/admin/locations?official=pending` | admin | a várólista (tulajdonos neve, e-mail-címe, létrehozás, asztalok, képek, események száma, üzenet) |

A `/api/me` válaszába kerül: `ownLocationId?` és `canCreateLocation`, hogy a felület tudja, mit mutasson.

### 13.5 Felület

- **Helyszínek oldal alja és Profil**: „Saját helyszín létrehozása” gomb (ha még nincs), rövid magyarázattal: „Rögtön használhatod meghívásos eseményekre; nyilvános akkor lesz, ha egy admin jóváhagyja.” Űrlap: név, cím, asztalok száma (1–10).
- **Létrehozás után** a meglévő helyszín-kezelő oldalra visz (a „Kezelés” gomb ettől kezdve megjelenik). Az oldal tetején állapotdoboz:
  - Saját: „Nem hivatalos – csak te és a meghívottak látják” + „Hivatalos jóváhagyás kérése” (üzenetmezővel).
  - Jóváhagyásra vár: dátum, a beküldött üzenet.
  - Elutasítva: az indoklás + „Újra kérem” (24 óra után).
  - Hivatalos: zöld jelvény; a publikus kapcsoló ettől kezdve aktív.
- **„Nem hivatalos” címke** a helyszín és az eseményei oldalán, valamint a meghívó-plakáton, hogy a meghívott tudja, nem egy ellenőrzött klubról van szó.
- **Admin oldal**: „Jóváhagyásra vár (n)” kártya a tetején (számláló a fejléc Admin gombján is). Soronként: helyszín, cím, tulajdonos, üzenet, asztalok és képek száma, link a helyszín oldalára; „Jóváhagyás” (+ „publikus is legyen” pipa) és „Elutasítás” (kötelező indoklás). Alatta „Változott hivatalos helyszínek” (13.2/7.).
- **Levelek** (12 nyelven, a `server/mail.ts`-ben): `location_request` az adminoknak; `location_approved`, `location_rejected`, `location_revoked` a tulajdonosnak.

### 13.6 Visszaélések ellen

A saját helyszín a jóváhagyásig nem nyilvános, így a fő kockázat a meghívó-spam és a sértő név. Ez ellen: csak megerősített e-mail-cím; egy helyszín fejenként; az admin által törölt helyszín beleszámít a korlátba; a tiltott felhasználó saját helyszíne a tiltással együtt szünetel (a kezelő jogai a 12/6. szerint); a meglévő meghívási korlátok érvényesek; az admin bármelyik saját helyszínt átnevezheti, visszavonhatja, törölheti.

### 13.7 Fázisok

1. **Szabályok és adat**: `official`, `createdBy`, `isOfficial`, korlát, asztalkorlát, a `public` tiltása, átmenetek a `shared/` alatt; unit tesztek.
2. **API**: a fenti végpontok, jogosultság (tulajdonos, kezelő, admin), napló, `/api/me` mezők; API tesztek (második helyszín elutasítva, 11. asztal elutasítva, publikus tiltva, jóváhagyás után engedve, admin-törlés beleszámít, tulajdonos-törlés nem).
3. **Felület**: létrehozás, állapotdoboz, kérés, „Nem hivatalos” címke.
4. **Admin és levelek**: várólista, döntés, visszavonás, változott hivatalosak, négy levél 12 nyelven.
5. **Dokumentáció**: README állapot, 10. és 12. pont kiegészítése.

### 13.7b Pult a jóváhagyásig (2026-12-10)

Nem hivatalos saját helyszínhez a helyszín-admin nem adhat pultost (`err_bar_not_official`): a pultot maga kezeli. Jóváhagyás után adhat; az admin bármikor adhat. Visszavonáskor a meglévő pultosok maradnak (az admin dönt róluk).

### 13.7c Események a jóváhagyásig (2026-12-12)

Nem hivatalos helyszín eseménye csak piszkozat lehet (korábban meghívásosként közzétehető volt): a közzététel és a lemondott esemény újranyitása `err_event_not_official`, az adminnak is (előbb a helyszínt hagyja jóvá). A már közzétett események futnak tovább, szerkeszthetők, lezárhatók és lemondhatók.

### 13.8 Döntések (2026-12-10: a javaslatok szerint)

- Hivatalos helyszín után hozhat-e még egy saját helyszínt? **Javaslat: nem**, a további helyszínt az admin hozza létre.
- Ki kapcsolja publikusra a jóváhagyott helyszínt? **Javaslat:** az admin a jóváhagyáskor dönt (pipa), utána a helyszín-admin kapcsolja, mint ma.
- Asztalkorlát a jóváhagyásig: **10** (elég egy garázsnak, de nem lehet vele tömegesen QR-t gyártani).
- A tulajdonos kinevezhet-e további helyszín-admint? **Javaslat: nem** (marad az adminé, 12. pont); pultost igen.

**Kész (2026-12-10):** szabályok a `shared/location/official.ts`-ben (tesztek: `tests/location/official.test.ts`), `LocationDoc.createdBy` és `official`, `POST /api/locations`, `…/official-request`, `…/official` (`approve` / `reject` / `revoke` / `ack`), a tulajdonos törölheti a nem hivatalos helyszínét, a `public` és a 10 asztal korlátja, levelek (`officialRequestMailText` magyarul az `ADMIN_EMAILS` címekre, `locationMailText` 12 nyelven a tulajdonosnak), napló (`location_create`, `location_request`, `location_approve`, `location_reject`, `location_revoke`). Felület: „Saját helyszín létrehozása” a Helyszínek és a Kezelés oldal alján (`/new-location`), „Hivatalos jóváhagyás” doboz a helyszín kezelőoldalán, „Nem hivatalos” címke a helyszín, az esemény oldalán és a plakáton, az Admin oldalon „Jóváhagyásra vár” és „Változott hivatalos helyszínek”. Eltérés a tervtől: a hivatalos helyszín asztalszáma nincs korlátozva (ma sincs; a 30 csak a létrehozáskor egyszerre készíthető asztalok száma).

## 14. Sportágak és asztal-adatok (2026-12-10)

**1. kör – kész:** `Table.sport` (`SPORTS`: foosball, table_tennis, teqball, billiards, darts, air_hockey, other; hiányzó = csocsó), `model`, `equipment` (`{name, count}`, legfeljebb 10 tétel), `note`; szabályok a `shared/location/tableInfo.ts`-ben (márkajavaslatok sportáganként), a `PATCH/POST …/tables` fogadja; a `TableView` és a `LocationSummary.sports` mutatja. A foglalás, a pult és a versenyek változatlanok.

**2. kör – ötletek:** sportágra szűrés a helyszínlistán; a DYP csak csocsónál.

**Szövegek sportág szerint – kész (2026-12-12):** „labda” vagy „felszerelés” az asztal sportága szerint, a közös játék góljai csak gólos sportágnál. A használati szabályzat és a jogi szövegek még mindenhol „labdát” írnak (módosításuk új elfogadást kér mindenkitől).

**Versenyek sportága – kész (2026-12-12):** `Tournament.sport` (hiányzó = csocsó) a verseny asztalaiból, alapszabályok és mértékegység a `shared/engine/sports.ts`-ben, `MatchSettings.winBy` (2: a szett a célpontszámnál vagy azon túl pontosan két ponttal ér véget, a szerver is ellenőrzi). Futó verseny és foglaláson belüli verseny folytatása csak azonos sportágú asztalon.

## 15. Asztaltípus-katalógus (2026-12-10) – kész

Az asztal típusa (`Table.model`) nem szabad szöveg, hanem a sportág katalógusából választható. **Beépített** (nem törölhető, `shared/location/tableTypes.ts`): csocsó – Garlando, Bonzini, Tornado, Leonhart; ping-pong – Butterfly; teqball – Teqball; biliárd – Brunswick; darts – Winmau; léghoki – Dynamo. **Kérés:** ha nincs a listában, a helyszín-admin az asztal „Részletek” űrlapjáról kéri (sportág, márka, modell, megjegyzés; `POST /api/table-types` a helyszínével; legfeljebb 5 függő kérés), az adminok levelet kapnak. **Admin:** az Admin oldal „Sportágak” fülén jóváhagyja vagy indoklással elutasítja (`POST /api/admin/table-types/:id`), maga is felvehet típust, és kiveheti a hozzáadottakat (`DELETE`; a beállított asztalok megtartják a címkét). Tárolás: `play_table_types` (MySQL) / `tableTypes` a JSON-fájlban. Az asztal mentésekor a szerver ellenőrzi, hogy a típus a sportág katalógusában van-e (a meglévő, változatlan címke maradhat). A kérő a döntést a helyszín oldalán látja („Kért asztaltípusok”, az indoklással); levelet nem kap.

A helyszín-admin törlése csak soft delete (az adatok megmaradnak, csak admin állíthatja vissza; teszt: „a local admin's delete is only a soft delete”).


## 16. Közös játék foglaláskor: csatlakozás, statisztikás játék, lokális játékos (2026-12-10) – kész

**Cél.** A sima felhasználók ne csak asztalt foglaljanak, hanem együtt is játsszanak, és a játékaik (nem csak a versenymeccsek) bekerüljenek a statisztikájukba.

### 16.1 Csatlakozás egy „Jövök” szándékhoz

- A helyszín „Ki jön?” listájában minden szándék mellett **„Csatlakoznék”** gomb (belépett, nem tiltott, a helyszínen nem kitiltott felhasználónak; a sajátjánál nem).
- A szándék alatt látszik, kik csatlakoznának (csak belépve, mint ma a lista). A csatlakozás visszavonható; a szándék lejártával vagy törlésével megszűnik.
- Semmit nem foglal le; legfeljebb 7 csatlakozó szándékonként. Új adat: `Intent.joiners: {userId, userName, at}[]`.

### 16.2 Foglaláskor: statisztikás játék és formátum

- A foglalási kérésnél (és utána a futó foglalásnál is) pipa: **„Statisztikás játék”**, és ha be van pipálva, formátum: **egyéni (1–1)**, **páros (2–2)** vagy **DYP** (sorsolt párok, játékonként újrasorsolva).
- Új adat a foglaláson: `Booking.game?: { format: 'singles' | 'doubles' | 'dyp' }`.

### 16.3 Játék indítása a labda átvétele után

- Amikor a pult jóváhagyta a foglalást (labda kiadva), a foglaló asztal-oldalán megjelenik a **„Játék”** kártya.
- **Ki játszhat:**
  - **regisztrált játékos**, aki **ott van**: beszkenneli ugyanannak az asztalnak a QR-kódját, és megnyomja a „Beszállok” gombot. A szándékhoz csatlakozók külön kiemelve látszanak („Csatlakozott hozzád”). Így senkit nem lehet a tudta nélkül statisztikába írni;
  - **lokális játékos**: a foglaló beír egy becenevet. Nem fiók, mindenhol „lokális” jelvénnyel látszik, és az értékeit sehova nem számoljuk.
- **Felállás:** egyéni/páros esetén a foglaló állítja össze a két oldalt; DYP-nél az app sorsol a jelenlévőkből, és minden játék után újrasorsol (aki kimaradt, az a következőben elsőbbséget kap).
- **Eredmény:** gólok oldalanként (pl. 10–7). Beírhatja a foglaló vagy bármelyik regisztrált résztvevő.
  2026-12-29: ugyanaz a beküldés kétszer (megszakadt kapcsolat, dupla koppintás) egy meccs. A böngésző azonosítót
  ad hozzá, erről ismeri fel a szerver; két külön beküldés azonos eredménnyel továbbra is két meccs.

### 16.4 Mi számít a statisztikába

- A **regisztrált** játékosoknak: lejátszott játék, győzelem / vereség / döntetlen, rúgott és kapott gól (csapatgól, mint a versenyeknél), külön „Szabad játékok” blokkban a statisztika oldalon (a versenymeccsektől elkülönítve), és az összesítő „utoljára játszott” is ebből frissül.
- A **lokális** játékosnak semmi nem számít, és sehol nem jelenik meg listában (csak az adott játék sorában).
- **Megerősítés** (eldöntendő, 16.7/1.): ha az ellenfél oldalon van regisztrált játékos, ő megerősíti vagy vitatja; vitatott játék nem számít.

### 16.5 Adat és tárolás

- Új tároló: `play_games` (MySQL) / `games` a JSON-fájlban, mert a foglalások pár óra után kitisztulnak a helyszín dokumentumából, a játékoknak meg kell maradniuk.
- `Game = { id, locationId, tableId, bookingId, format, at, sides: [Player[], Player[]], score: [n, n], reportedBy, confirmedBy?, disputed? }`, ahol `Player = { userId } | { local: string }`.
- Napló: `game_start`, `game_result`, `game_confirm`, `intent_join`.

### 16.6 Adatvédelem

- A lokális becenév harmadik személy adata: csak a játék soránál látszik, és 30 nap után „Lokális játékos”-ra cseréljük (a cron).
- Fióktörléskor a játékaiban a neve helyére „Törölt játékos” kerül; a többiek statisztikája megmarad.

### 16.7 Eldöntendő (javaslattal)

1. **Ki erősíti meg az eredményt?** Javaslat: ha az ellenfél oldalon van regisztrált játékos, ő; ha csak lokális ellenfél van, a játék számít, de csak „lejátszott” és gól, győzelemként / vereségként nem (különben egy lokális „ellenféllel” győzelmeket lehetne gyártani).
2. **Jelenlét:** a regisztrált játékos maga szkenneli be az asztal QR-kódját és „Beszállok” (javaslat), vagy elég, ha a foglaló kiválasztja a csatlakozók közül?
3. **Pontszám:** szabad gólszám, vagy a helyszín beállítása szerinti célig (pl. 5 / 10 gól)? Javaslat: szabad, alapértelmezett cél 10.

### 16.8 Fázisok

1. Csatlakozás a szándékhoz (adat, végpontok, „Ki jön?” lista).
2. Foglalás: statisztikás játék és formátum.
3. Játék: „Beszállok”, lokális játékos, felállás, DYP-sorsolás, eredmény, megerősítés; `play_games`.
4. Statisztika: „Szabad játékok” blokk; adatvédelmi takarítás; fióktörlés.
5. Fordítások (12 nyelv), README.

**Kész (2026-12-10):** szabályok a `shared/games/games.ts`-ben (tesztek: `tests/games/games.test.ts`), játékok külön tárolva (`play_games` tábla, fejlesztéskor a JSON-fájlban), végpontok: `…/intents/:id/join`, `/api/t/:qr/game` (`GET`/`PATCH`, `join`, `locals`, `players/:key`, `results`), `/api/games/:id/confirm`, `DELETE /api/games/:id`, `/api/me/games`. A statisztika új „Szabad játékok” kártyája; a lokális becenevek 30 nap után törlődnek (cron); fióktörléskor a játékok névtelenítve maradnak, az adatexport tartalmazza őket. Felület: csatlakozás a helyszín szándéklistájában, a foglalásnál „Statisztikás játék” + formátum, az asztal oldalán a játékkártya (beszállás, lokális játékos, új játék, DYP-sorsolás, eredmény), a kezdőlapon a megerősítésre váró játékok.

## 17. Honnan jött a felhasználó (2026-12-10) – kész

Kérdés: meg lehet-e őrizni, melyik linkről jött az új felhasználó (asztal QR-kódja, esemény linkje, vagy csak megnyitotta az appot)?

Döntések:
- A böngésző az első megnyitáskor megjegyzi a forrást (helyi tárolás, `macsok.source`): asztal QR-kódja (`?t=`), esemény linkje (`?e=`, meghívóval vagy anélkül), foglalási kód (`?c=`), vagy közvetlenül. Az első forrás marad meg; a későbbi linkek nem írják felül. A megerősítő és a jelszó-visszaállító link nem számít forrásnak.
- A regisztráció (jelszóval és Google-lel is) elküldi; a szerver az azonosítókat keresi ki hozzá (helyszín, asztal, esemény), és a felhasználóhoz menti (`User.source`). Soha nem a linket: a meghívókulcs titok, csak az, hogy volt meghívó.
- Az admin a Felhasználók oldalon felhasználónként látja („Érkezett: …”), a Kezelés oldalon összesítve (utolsó 30 nap / összes, fajtánként és helyszínenként).
- A `register` naplóbejegyzés is tartalmazza a forrás fajtáját és a helyszínt. Az adatexportban benne van; fióktörléskor a felhasználóval együtt törlődik.
- A korábbi felhasználóknál ismeretlen. Az adatkezelési tájékoztató (hu, ro, en) kiegészült; a `TERMS_VERSION` nem változott (nem kell újra elfogadni).

**Kész (2026-12-10):** `shared/account/source.ts` (tesztek: `tests/account/source.test.ts`), `src/app/source.ts`, a `POST /api/auth/register` `source` mezője, a `GET /api/auth/google/start` `src` paramétere (a Google-süti viszi tovább), `AdminUserView.source`, `GET /api/admin/signups?days=`.

## 18. Előzetes esemény és „Érdekel” (2026-12-10) – kész

Kérés: publikus piszkozatra „Érdekel”-t lehessen nyomni, és közzétételkor automatikusan jelentkezzen, aki érdeklődött.

Döntések:
- A szervező a piszkozatnál bekapcsolhatja: „Előzetesként mutatom” (`PlayEvent.announced`). Csak nyílt eseménynél (publikus helyszínen); ha az esemény meghívásossá válik, az előzetes és az érdeklődők törlődnek. Az előzetes látszik a listákban és a saját oldalán („Előzetes” címke, QR-kód és plakát), de nem zárolja az asztalokat.
- „Érdekel”: regisztrált, megerősített, nem tiltott (a helyszínen sem) felhasználó, visszavonható; legfeljebb 500 érdeklődő. A számot mindenki látja, a neveket csak a bejelentkezettek.
- Közzétételkor az érdeklődők az érdeklődés sorrendjében jelentkeznek (létszám felett várólista); aki nem jelentkezhet (pl. nem fogadta el a szabályzatot), levelet kap, hogy jelentkezzen maga. Levelek: „Megnyílt, és bekerültél”, „Megnyílt – várólistán vagy”, „Megnyílt a jelentkezés” (12 nyelven). Az érdeklődők listája ezután törlődik.
- Lemondott előzetes: az érdeklődők levelet kapnak.
- Napló: `event_interest`, `event_uninterest`, `event_announce`; az automatikus jelentkezés `event_join` `auto: true`-val. Fióktörléskor az érdeklődés törlődik; az adatexport tartalmazza.

**Kész (2026-12-10):** szabályok a `shared/events.ts`-ben (`setAnnounced`, `addInterest`, `removeInterest`, `signUpInterested`), `POST`/`DELETE /api/events/:id/interest`, `PATCH /api/events/:id` `announced` mezője, felület az esemény oldalán és a listakártyán.

**Kiegészítés (2026-12-11): „Nem jönnek” lista a szervezőknek.** Az esemény oldalán a szervezők (admin, a helyszín pultosai és helyszín-adminjai) külön kártyán látják, ki lépett vissza, ki lépett le a várólistáról, ki utasította el a meghívót, és kit vettek le a listáról, időponttal (`Participant.leftAt`, `leftFrom`; a korábbi visszalépéseknél az idő hiányzik). A játékosok nem látják.

## 19. Közös meccssor, szünet, halasztás; verseny foglaláson belül (2026-12-12) – kész

Kérés: egy eseményen belül több verseny is futhasson ugyanazon az asztalon, és ha valakinek ki kell mennie, jöhessen előre egy másik meccs.

Döntések:
- Egy esemény összes futó versenye egy közös sorból kap asztalt: a felszabaduló asztalra az első játszható meccs kerül. A versenyek felváltva jönnek. Aki játszik, azt máshová nem hívja a rendszer.
- „Szünetet kérek” (5, 10, 15 perc, „Visszajöttem”): közben a játékos meccsei hátrébb kerülnek. A már kiírt meccse visszamegy a sor elejére, kivéve, ha valamelyik fél már beírta az eredményt.
- Korlátok: játékosonként és versenyenként 2 saját szünet (a szervező által adott nem számít bele). Egy meccs legfeljebb 3 „kört” (kör: a verseny minden asztala egyszer), vagy 15 percet csúszhat, utána az övé a következő szabad asztal, és a hiányzó neve pirossal látszik. Automatikus kiesés vagy gépi vereség nincs.
- A szervező: „Később” (egy hellyel hátrébb; asztalról a következő játszható meccs jön helyette), „Most ez jön” (előre, akkor is, ha valaki szüneten van).
- Fordulós rendszernél csak az aktuális forduló meccsei vannak a sorban, kieséses rendszernél csak azok, ahol mindkét fél ismert. DYP-párba nem ugrik be helyettes.
- A szüneteket nem naplózzuk, és az utolsó futó verseny lezárásakor törlődnek.

**Kész (2026-12-12):** `shared/events/playQueue.ts` (tesztek: `tests/events/playQueue.test.ts`), a szerver minden eseményváltozás után lefuttatja (`changeEvent`), a lejárt szünetet az első lekérés zárja le. Végpontok: `POST`/`DELETE /api/events/:id/break`, `…/participants/:uid/break`, `POST /api/events/:id/queue`. Felület: `src/ui/PlayQueue.tsx` az esemény és a verseny oldalán.

### 19.1 Verseny foglaláson belül (2. fázis)

- A foglaló az asztal oldalán, a játékkártyán indít versenyt (akár többet is), amíg a foglalás fut. Ő a szervező; a résztvevők a játékba beszálltak és a felvett lokális játékosok (legfeljebb 8 fő, mint a játéknál). Csak a lefoglalt asztalon folyik.
- A versenyek egy rejtett eseményben vannak (`PlayEvent.booking`), így a versenyoldal, a meccssor, a szünet és a statisztika ugyanaz. Egyetlen listában sem szerepel, csak a játékosai és a helyszín pultja / adminjai látják; az esemény szervezői műveletei (szerkesztés, meghívás, jelentkezés) nem érhetők el rajta.
- A foglaló által beírt eredmény végleges. Lokális ellenfél ellen egy beírás elég, és a meccs nem számít a statisztikába (mint a 16.4-ben).
- A foglalás lejártakor az asztal felszabadul, a verseny megmarad. A foglaló 24 órán belül ugyanazon a helyszínen egy új foglalásnál folytathatja, akár másik asztalon.
- A lokális becenevek 30 nap után innen is törlődnek (cron).

**Kész (2026-12-12):** `shared/games/cup.ts`, `POST /api/t/:qr/game/cup` (`resume: true`: folytatás), `GameRes.cup` / `resumable`, `Booking.cupId`; felület: a játékkártya „Versenyek” része és a verseny gyűjtőoldala (`CupPage`).

## 20. Nyitvatartás (2026-12-12) – kész

- `LocationDoc.hours` (nem kötelező): hét nap, naponta egy idősáv vagy zárva, időzónával (a helyszínéé; ha nincs neki, aki beállítja, annak a böngészőjéé) és `auto` kapcsolóval. Ha a zárás nem későbbi a nyitásnál, másnapra szól; azonos idő: egész nap.
- `auto`: a pult a váltás utáni első kérésnél nyit vagy zár (a `/api/cron` is ilyen), a naplóban `system` néven, a váltás idejével. Csak a beállítás utáni váltások számítanak, és csak ha azóta kézzel nem nyitottak vagy zártak. A zárás ugyanaz, mint a kézi: a futó foglalások véget érnek, a sorok kiürülnek.
- Ünnepnap, kivételes nap nincs: ilyenkor kézzel kell zárni vagy nyitni.

## 21. Saját sportágak és lapozás (2026-12-13) – kész

**Sportágak:** a beépített hét (`SPORTS`) mellé az admin újat vehet fel az Admin oldal „Sportágak” fülén: név (2–40 karakter, minden nyelven ugyanaz) és ikon a `SPORT_ICON_CHOICES` listából. Azonosítója `x_…`, tárolás: `play_sports` (MySQL) / `sports` a JSON-fájlban; a kliens a `/api/me` válaszában kapja (`MeRes.sports`, `useSports()`). Mindenhol választható, ahol a beépítettek: asztal, új helyszín, szűrő, verseny. A versenyszabályai az „Egyéb” alapszabályai, a pult „felszerelést” ad ki hozzá. Végpontok: `POST /api/admin/sports`, `PATCH` és `DELETE /api/admin/sports/:id`. Törölni csak akkor lehet, ha egyetlen asztalé sem (a rejtett asztalok és a törölt helyszínek is számítanak); a törölt neve a régi versenyeknél megmarad.

**Asztaltípusok:** a sportág kártyáján vehetők fel; a hozzáadottak átnevezhetők (`PATCH /api/admin/table-types/:id`), és a velük jelölt asztalok címkéje is átíródik. A beépítettek nem módosíthatók.

**Lapozás** (`Pager.tsx`): felhasználók, látogatók és visszajelzések alapból 5, a helyszín naplója 25 soronként; 5 / 10 / 25 / 50 választható.

## 22. Optimalizálás (terv, 2026-12-14)

**Kiindulás (mérve, 2026-12-14, az `a1a9064` élő változaton):** az app nem lassú, a fájlok tömörítve és egy évre gyorsítótárazva mennek ki, a szerver a hálózattal együtt kb. 0,1 mp alatt válaszol. Nyereség az indulás sorrendjében, az adatbázisnál és a fölösleges lekéréseknél van.

| Mit | Most | Cél |
|---|---|---|
| Kezdőlap első megnyitása, lassú 4G (150 ms, 1,6 Mbit, 4× lassított processzor) | 2,1 mp | 1,6 mp alatt |
| Ugyanez gyors 4G-n (40 ms, 10 Mbit) | 0,73 mp | 0,6 mp alatt |
| Induláskor letöltött kód (gzip): fő csomag + nyelv + stílus | 131 + 20 + 9 kB | 150 kB alatt |
| Beolvasott felhasználók egy helyszín admin oldalához | mind (legfeljebb 10 000) | csak az érintettek |
| Adatbázis-műveletek egy esemény vagy verseny lekérésénél | 5, ebből 2 ismétlés | 3 |
| 32 fős verseny válasza | 21 kB, tömörítetlenül | 4 kB |

Javítás (2026-12-14): a két betöltési idő a főcím megjelenésének rosszul mért ideje (a Playwright ritkuló időközönként néz rá, ezért fél másodperces lépcsőkben mért). Az oldal saját órájával mérve az élő kezdőlap az első kör után lassú 4G-n 1,6 mp; az utolsó kérés 1,95 helyett 1,76 mp-nél ér véget. Ezentúl így mérünk.

### 22.1 Első kör: kis munka, biztos nyereség

1. **Párhuzamos indulás.** Most sorban várnak egymásra: fő csomag → nyelvi fájl → `/api/me` → a lista. A `main.tsx` indítsa el a `/api/me` kérést a nyelvi fájllal egyszerre, ne az első kirajzolás után. Becsült nyereség lassú 4G-n 0,2–0,3 mp.
2. **Tömörített API-válaszok.** A JSON-t az Apache most nem tömöríti (a HTML-t, a JS-t és a CSS-t igen). Hono `compress` az `/api/*`-ra, 1 kB felett; a képekre nem.
3. **Helyszín admin oldala:** az `adminRes` minden megnyitáskor és minden mentéskor az összes felhasználót beolvassa, hogy megtalálja a pultosokat és a helyi adminokat. Helyette új tárolóművelet (`listStaff(locationId)`), amely csak őket adja vissza.
4. **Dupla beolvasás:** az esemény és a verseny lekérése kétszer kéri el ugyanazt az eseményt és helyszínt. A már betöltöttet kell továbbadni.
5. **Nevek egyenként:** a `names()` hibajelentésenként külön lekérést indít. Helyette egy `getUsers(ids)`.

**Kész (2026-12-14):** mind az öt. Új tárolóműveletek: `getUsers(ids)` és `usersOfLocation(locationId)` (a `listStaff` helyett); ezeket használja a látogatók listája, a ranglista, a levelek és az értesítések küldése is. Az esemény és a verseny lekérése 5 helyett 3 adatbázis-művelet. A tömörítés a `middleware.ts`-ben van, 1 kB-tól, csak JSON-ra. Az olvasások számát a `tests/api/queries.test.ts` őrzi. A `/api/health` a futó kiadást is megmondja (`version`, a kiadáskor írt `version.txt`-ből).

### 22.2 Második kör: kevesebb ismétlődő kérés

6. **„Nem változott” válasz mindenhol.** A verseny- és a kivetítőoldal már tudja (`unchanged`); ugyanez kell az eseményhez, a pulthoz, az asztalhoz és a helyszínhez. Egységesen, ETag-gel és 304-gyel, nem végpontonként külön megoldással.
7. **A `usePoll` ne rajzoljon újra,** ha a válasz ugyanaz, és hálózati hiba után ritkuló időközzel próbálkozzon (most változatlan ütemben kérdez tovább).
8. **Nyelvi fájl előtöltése:** a szerver helyett a build tegyen az `index.html` mellé egy kis külön szkriptet, amely a mentett vagy a böngésző szerinti nyelv fájlját a fő csomaggal egyszerre kéri. (Beágyazott szkriptet a biztonsági fejléc nem enged.) Becsült nyereség lassú 4G-n 0,3 mp.

**Kész (2026-12-14):** a 6. és a 7.

- Minden `GET` JSON-válasz kap `ETag`-et (a `serverNow` nélkül számolva), és ha a böngésző ugyanazt már ismeri, 304-et; a szerver ideje a `Server-Now` fejlécben jön. Az `api()` ilyenkor ugyanazt az objektumot adja vissza, így a React nem rajzol újra. Ami az órától függ a felületen, az `useNow`-t használjon, ne a lekérdezésre hagyatkozzon. A verseny és a kivetítő `unchanged` válasza megmaradt: ott a szerver a számolást is megspórolja.
- `usePoll`: elérhetetlen szervernél ritkuló kérések, legfeljebb percenként; visszatérő hálózatnál azonnal. Egyszerre egy kérés fut, és az elkésett régi válasz nem írja felül az újat.
- A 8. (nyelvi fájl előtöltése) kipróbálva és elvetve: lassú 4G-n 0,09 mp-et nyert, gyorson 0,05 mp-et vesztett.

### 22.3 Harmadik kör: csak ha a mérés indokolja

9. **Fő csomag bontása.** Kipróbálva: az esemény-, az asztal- és a helyszínoldal külön töltése csak 12 kB-ot hoz (131 → 119 kB), mert a nagy része a React (kb. 210 kB tömörítetlenül). További kb. 10 kB lehet a QR-rajzoló és a versenymotor leválasztása. Hátránya, hogy ezeknek az oldalaknak az első megnyitása egy letöltéssel hosszabb, éppen a QR-kód beolvasása után.
10. **Játékok helyszín szerint:** a `listGames` a JSON szövegében keres (`LIKE`). Kb. 10 000 játékig elég, utána `location_id` oszlop és index kell.
11. **Felhasználók keresése:** a `LIKE '%…%'` végigolvassa a táblát. Néhány ezer felhasználóig nem gond.

### 22.4 Amit a tárhelyen kell megnézni (kód nélkül)

- **HTTP/2:** az élő oldal HTTP/1.1-en válaszol. A Pleskben bekapcsolható lehet, a tárhelytől függ.
- **Látogatói IP-cím (megnézve 2026-12-14, rendben: a naplóban látogatónként különböző nyilvános címek vannak):** a kéréskorlát (`authLimit`, `mailLimit`) az `X-Forwarded-For` utolsó elemére épül, és nginxet feltételez a szerver előtt; az élő oldal fejléce viszont Apache-ot mutat. Ha a cím hibás, vagy mindenki egy közös korlátot kap, vagy a korlát megkerülhető. Ellenőrzés: a Profil → „Adataim letöltése” fájlban a legutóbbi `terms_accept` vagy `rules_accept` sor `ip` mezője a saját nyilvános címed-e. 

### 22.5 Amit nem érdemes

- React cseréje kisebb könyvtárra: kb. 50 kB nyereség, cserébe minden oldal újratesztelése.
- Offline működés a service workerrel: foglalni úgysem lehet kapcsolat nélkül, a beragadt régi változat viszont valós veszély.
- Élő kapcsolat (WebSocket) a lekérdezés helyett: a tárhely leállítja a tétlen szervert, és a mostani forgalomnál nincs haszna.

### 22.6 Hogyan mérjük

Minden kör előtt és után ugyanaz a mérés, a számok ide kerülnek. A CI-ben két korlát: a fő csomag legfeljebb 135 kB gzip, a gyakori lekérések adatbázis-műveleteinek száma tesztben rögzítve (`tests/api/queries.test.ts`), így a visszaromlás kiderül.

**Módosítva (2026-12-30):** a fő csomag időközben 147 kB lett, és a 135 kB-os korlát ellenőrzése nem készült el. Mostantól a `npm run size` méri a kész csomagokat, a CI-ben is, a böngészős tesztek előtt. A korlát a mai méret 5% ráhagyással: induláskor 154,4 kB JS és 13,2 kB CSS, a külön töltött fájlokra a `tests/size.mjs` szerint. Emelni csak indoklással lehet, amely ide kerül. A 135 kB célnak megmarad, korlátnak nem.

**Módosítva (2026-12-31):** a versenyindító varázsló külön töltődik, mert csak a szervezőnek kell. Aki egy versenyt megnéz, 11,4 kB helyett 6,3 kB-ot tölt le. A két fájl korlátja: 6,7 kB és 7,3 kB (varázsló).

**Módosítva (2027-01-01):** az induló csomag 149 kB-ról 126 kB lett, a korlátja 132 kB. Az esemény oldala, plakátja és űrlapja külön töltődik; a versenymotor és a versenyek nézetei két állandó miatt kerültek bele, ezek máshol vannak, és teszt figyeli, hogy ne jöjjenek vissza (`tests/ui/imports.test.ts`). A 22.3 9. pontjában leírt hátrány, a letöltés a QR-kód beolvasása után, az esemény linkjénél elmarad: az oldala már induláskor, a nyelvvel együtt töltődik (`loadAhead`). A `tournament` nevű fájlok korlátja 7,3 kB, mert a nézetek az induló csomagból ide kerültek. Lassú hálózaton (200 kB/s, tömörítés nélkül) az asztal oldala 4,0 helyett 3,5 másodperc alatt jelent meg, az eseményé változatlanul 4,0.

## 23. Teljes tesztlefedettség (terv, 2026-12-14)

**Kiindulás (mérve, 2026-12-14):** 227 egység- és API-teszt, 34 böngészős teszt, mind sikeres.

| Rész | Mi méri | Sorok | Elágazások |
|---|---|---|---|
| `shared/` (szabályok) | vitest | 97% | 88% |
| `server/` | vitest | 87% | 79% |
| ebből `storage/mysql.ts` (**az éles adatbázis**) | – | **0%** | **0%** |
| `src/` (felület) | Playwright | 68% | 55% |

A legnagyobb hiány nem a százalékokban van: a tesztek a memóriás tárolóval futnak, az éles MySQL-réteget egyetlen teszt sem érinti.

**Mit jelent itt a „teljes”:** `shared/` és `server/` 100% sor és 95% elágazás; `src/` 90% sor és 80% elágazás. A felületen a 100% drága és keveset ér: a maradék jellemzően hálózati hibák és ritka böngészők ága. Ahol egy sor szándékosan kimarad, ott megjegyzés mondja meg, miért. A fordítások és a jogi szövegek nem számítanak bele.

### 23.1 Mérés és korlát (ez az első)

- `npm run coverage`: vitest (`@vitest/coverage-v8`) a `shared/` és a `server/` mappára.
- `npm run coverage:e2e`: a böngészős tesztek lefedettsége a forrásfájlokra visszavetítve (`monocart-coverage-reports`). **Kész:** saját fordítást használ a `coverage/` mappában, a kiadandó `dist/`-hez nem nyúl; a fordítások és a jogi szövegek nem számítanak bele. Kézzel futtatjuk, a CI-ben nincs.
- A CI-ben alsó korlát a mindenkori értéken; csak felfelé mozdulhat. Ami alá esik, nem kerül ki élesre.

### 23.2 Az éles adatbázis (a legfontosabb)

- Közös tesztsor a két tárolóra (`tests/storage/contract.ts`): a `Storage` minden műveletére ugyanaz az elvárás a `memory.ts`-nél és a `mysql.ts`-nél.
- Külön a MySQL-re: két egyidejű foglalás ugyanarra az asztalra (csak az egyik sikerülhet), tranzakció visszagörgetése hibánál, régi séma frissítése (`google_sub`), ékezet, emoji, `%` és `_` a keresésben, foglalt e-mail-cím, a gyorsítótár két szerverfolyamatnál.
- Az API-tesztek egyszer MySQL-lel is lefutnak.
- A CI-ben MariaDB-konténer, az élessel azonos főverzióval; helyben csak megadott `TEST_DB_*` változókkal fut, különben jól láthatóan kimarad. Soha nem az éles adatbázison.

**Kész (2026-12-14):** `tests/storage/contract.ts` (mindkét tárolón), `tests/storage/storage.test.ts`, `npm run test:db` és `npm run coverage` (`tests/db.mjs`), a CI-ben is. `mysql.ts`: 99% sor, 96% elágazás; a szerver együtt 95% / 85%. MariaDB 10.6-on (az élő főverziója), 10.11-en és MySQL 8.4-en is sikeres. A talált és javított hibák:

- Két helyszín egyidejű létrehozása (vagy asztalaik egyidejű módosítása) holtpontra futott, az egyik kérés 500-at kapott. Most csak a változott QR-kódok sorai íródnak.
- Az e-mail-címeknél az `é` és az `e` egyformának számított: az egyik cím megtalálta a másik fiókját. Most betűre pontos (`utf8mb4_bin`), a QR-kódoknál is; a meglévő táblákat a szerver az első induláskor alakítja át.
- Két egyszerre induló szerverfolyamat közül az egyik leállhatott az új oszlop létrehozásánál.
- Üres `kinds` szűrőre a MySQL a teljes naplót adta vissza. A memóriás tároló pedig az azonos idejű naplósorokat fordított sorrendben adta.

A 23.1-ből hátravan: a böngészős tesztek lefedettségének mérése (`coverage:e2e`).

### 23.3 A szerver hiányzó ágai

- **Teljesen teszteletlen műveletek:** foglalás befejezése és asztal feloldása a pultnál, szándék visszavonása, partner választása eseményre, verseny törlése és újranyitása, szervező által lezárt szünet, kilépés a játékból, a megerősítő levél újraküldése, `server/main.ts` indulása (hiányzó vagy rövid `SESSION_SECRET`), SMTP-küldés (`mail/send.ts`).
- **Hibás bemenet** táblázatos tesztekkel: rossz név, e-mail, jelszó, kép, ismeretlen művelet → a megfelelő hibakulcs, soha nem 500.
- **Jogosultsági mátrix:** mind a 137 végpont × vendég, játékos, tiltott, pultos, másik helyszín pultosa, helyi admin, admin. Egy táblázat mondja meg, ki mit kap; új végpont nem maradhat ki belőle (a teszt az app útvonalait sorolja fel).
- **Kieső szolgáltatás:** levél, push vagy Google nem válaszol → a művelet akkor is sikerül, a hiba a naplóba kerül.
- **Személyes adat:** az adatletöltés minden fajta adatot tartalmaz, a fióktörlés után a név sehol nem marad.

**Kész (2026-12-14):** `server/`: 99,8% sor, 95,1% elágazás. Összesen 615 vitest-teszt, kb. 30 másodperc. A maradék sorok két egyszerre érkező kérés vagy megtelt gyorsítótár ágai.

- `tests/api/endpoints.ts`: mind a 137 végpont, egy működő kéréssel és azzal, hogy nyolcféle szereplő mit kap rá. `access.test.ts` végigkérdezi; új végpont csak ide felvéve mehet át.
- `tests/api/badInput.test.ts`: ugyanezek rossz törzzsel, mezőnként rossz értékkel, rossz azonosítóval.
- `operations.test.ts`, `rest.test.ts`, `outages.test.ts`, `personalData.test.ts`, `tests/server/` (indulás, SMTP, push, statikus fájlok).

A talált és javított hibák:

- `null` törzsre több mint 50 végpont 500-at adott.
- Nyelvnek bármilyen szöveget elfogadott; egy `__proto__` értéktől a neki szóló levél, és vele más művelete (például a meghívás) is 500-zal állt le.
- A terv visszavonása és a „Mégsem jövök” rejtett vagy törölt helyszínen is kiadta a helyszín adatait annak, aki nem láthatja.
- Fióktörlés után a név megmaradt a törölt helyszíneken, és a páros versenyeken, ha a játékos közben nevet váltott.
- Az adatletöltésből hiányzott: csatlakozás más tervéhez, saját helyszín és kérelme, pultos és helyi admin szerep helyszínei, tiltás oka, asztaltípus-kérések.
- A pultnál kétszer megnyomott „Befejezés” kétszer került a naplóba.
- A Google szokatlan válasza (`null`) 500-at adott.
- A szerver által kiszolgált fájlok nem kapták meg a hosszú gyorsítótárazást (élesben az Apache adja, ott nem látszott).

### 23.4 A szabályok (`shared/`)

- A hiányzó ágak: `location/ranking.ts` (38% elágazás), `engine/result.ts`, `engine/standings.ts` (holtversenyek), `events/interest.ts`, `events/tournaments.ts`, `engine/modes/rounds.ts`.
- **Véletlen versenyek:** minden lebonyolítási rendszer 2–64 résztvevővel, rögzített kezdőértékkel végigjátszva. Mindig véget ér, senki nem játszik önmaga ellen, a helyezések hiánytalanok.
- **Véletlen foglalási sorozatok:** egy asztalon soha nincs két futó foglalás, senkinek nincs több a megengedettnél.
- Óraátállítás (március, október) a nyitvatartásnál, az emlékeztetőnél és a versenyidőnél.

**Kész (2026-12-14):** `shared/`: 100% sor, 97,2% elágazás. Összesen 707 vitest-teszt. A maradék ágak védőágak (például törölt asztal neve helyett „?”).

- `tests/engine/random.test.ts`: mind a kilenc rendszer, minden párosítási móddal, 2–64 résztvevővel, közben javított eredményekkel és asztalcserével.
- `tests/logic/random.test.ts`: véletlen esték két helyszínen (foglalás, pult, várólista, zárolás, zárás, esemény).
- `tests/events/random.test.ts`: véletlen versenynapok: három verseny közös asztalokon, szünettel, előre hívott és elhalasztott meccsel.
- `tests/location/clockChange.test.ts`: nyitvatartás nyolc időzónában az óraátállítások körül, emlékeztető, 23 és 25 órás nap.
- A ritka ágak: `rules.test.ts` az `engine`, `events`, `location` és `logic` mappában, `ranking.test.ts`, `games/cup.test.ts`.

A talált és javított hibák:

- Visszavont eredmény után a meccs a régi asztalára került akkor is, ha ott már másik ment, vagy a játékosa máshol játszott.
- Svájci rendszer, páratlan létszám: ha már mindenki pihent egyszer, utána mindig az utolsó helyezett pihent.
- Rögzített pároknál ugyanaz a játékos két párban is szerepelhetett.
- Várólista: ha valaki kilépett vagy lejárt a helye, a következő ideje a múltból számolódott, így rövidebb lett vagy el is veszett.
- Várólista: a „Feloldás” egy nem zárolt asztalon elölről kezdte a sorra kerülést (és a naplóba is bekerült).
- Aki egy helyszínen foglalt, egy másikon a sorban maradt.
- Az emlékeztető után egy napnál későbbre halasztott eseményről nem ment új emlékeztető.
- Admin napló: az óraátállítás napján egy óra hiányzott vagy többletként látszott; éjfél után a „ma” még az előző nap volt.

### 23.5 A felület

Böngészős tesztek fontossági sorrendben; zárójelben a mostani elágazás-lefedettség:

1. **Asztal és játék:** statisztikás játék indítása, csatlakozás, lokális játékos, eredmény és megerősítés (`GameCard` 0%, `NewGame` 0%).
2. **Pult:** elutasítás indokkal, zárolás, elveszett felszerelés, kóddal jóváhagyás (`dialogs` 6%, `entry` 0%).
3. **Esemény:** jelentkezés, várólista, partner, lemondás, meghívólink, „Érdekel” (`signup` 13%).

   **Az 1–3. pont kész:** 14 új böngészős teszt (`game`, `bar`, `signup`). Elágazások most: `GameCard` 92%, `NewGame` 90%, `dialogs` 69%, `entry` 77%, `signup` 75%. A `src/` egésze ugyanazzal a mérővel a 35 régi teszttel 60% sor / 56% elágazás volt, a 49-cel 69% / 65%. A becsült 78% / 67%-tól a sorok elmaradnak: a hiány nagy része a 4–6. pont oldalain van.

   Talált és javított hiba: ha a pultos egy már felhasznált vagy érvénytelen QR-kódot nyitott meg a telefonja kamerájával, az app azt írta, hogy a kódot a pultos olvassa be. Hálózati hibánál ugyanez történt. Most a valódi okot írja ki.

4. **Admin:** felhasználó tiltása és szerepe (`UserDialog` 0%), helyszín jóváhagyása (`OfficialBox` 0%), látogatók, napló, kihasználtság.
5. **Fiók:** regisztráció a levélben kapott linkkel, jelszócsere, adatletöltés, fióktörlés (`Auth` 24%, `Profile` 21%).
6. **QR-olvasó** hamis kameraképpel (`Scanner` 0%), visszajelzés képpel, jogi oldalak.

   **A 4–6. pont kész:** 13 új böngészős teszt (`account`, `admin`, `scanner`). A `src/` most 85% sor / 79% elágazás; a kitűzött 90% / 80%-tól a sorok még elmaradnak.

Mellettük (**kész**: `look.e2e.ts`, `tests/ui/words.test.ts`, WebKit a CI-ben):

- **Segédfüggvények** vitesttel, böngésző nélkül: `links.ts`, `format.ts`, `words.ts`, `labels.ts`.
- **Mind a 16 nyelv** telefonméretben a fő oldalakon: nem lóg ki semmi, nincs hiányzó szöveg. (A négy új nyelvnél kézzel már megtörtént.)
- **Akadálymentesség:** `axe` a fő oldalakon világos és sötét témában.
- **Safari (WebKit)** a foglalás és a pult tesztjeire, mert az iPhone-os játékosok ezt használják; a többi marad Chromiumon. A QR-olvasó sem fut WebKiten, mert ott az utánzott kamera képe néha megáll. **2026-12-31:** a játék, a jelentkezés és a verseny tesztjei is futnak rajta (TEST-003).

Az akadálymentességi teszt hibákat talált, javítva: a halvány szöveg a világos és a Tornado témában nem volt elég kontrasztos; a játék formátumának, játékosainak és pontszámának mezői név nélkül voltak a képernyőolvasóknak; az egyenes kieséses ágrajzot billentyűzettel nem lehetett görgetni.

### 23.6 A kiadás után

- A `health.yml` mellé kiadás utáni ellenőrzés az élő oldalon, csak olvasással: a kezdőlap betölt, az új fájlok kint vannak, az admin végpontok 401-et adnak. **Kész:** `tests/live.mjs`, a `deploy.yml` végén fut. Az élesben futó verzióra 15 percet vár. A mostani élő oldalon kézzel kipróbálva; a CI-ben az első feltöltéskor fut először.

### 23.7 Ütemezés

| Kör | Tartalom | Becsült új teszt | Várható eredmény |
|---|---|---|---|
| 1 | 23.1 mérés és korlát, 23.2 MySQL | 40 | az éles adatbázis lefedve |
| 2 | 23.3 szerver | 60, plusz a mátrix | `server/` 100% / 95% |
| 3 | 23.4 szabályok | 35 | `shared/` 100% / 95% |
| 4 | 23.5 1–3. pont | 14 böngészős (kész) | `src/` 69% / 65% |
| 5 | 23.5 többi, 23.6 | 20 böngészős, 5 egységteszt (kész) | `src/` 85% / 79% |

A 69 böngészős teszt egymás után kb. 7 perc, ezért a CI-ben párhuzamosan futnak: két részben Chromiumon (2,5 és 4 perc) és külön WebKiten.

**2026-12-31:** a 113 teszt már 11 perc, ezért Chromiumon három rész van: a `look.e2e.ts` (4,5 perc) külön, a többi kettéosztva. A tesztek a PR-en futnak; a kiadás csak akkor futtatja újra őket, ha a `main` fájljai eltérnek attól, amit a PR tesztelt.

### 23.8 A két terv sorrendje

1. Az IP-cím ellenőrzése (22.4) – kész.
2. 23. 1. köre: a MySQL-tesztek védik a 22.1 adatbázis-módosításait – kész.
3. 22.1 – kész.
4. 23. 2. és 3. köre – kész.
5. 22.2 – kész; 23. 4. és 5. köre – kész.

## 24. Döntések (2026-12-29)

- **A nyilvános tornák neveinek belépés nélkül is látszaniuk kell** a versenyoldalon és a kivetítőn. A működés ma is ilyen; az adatvédelmi tájékoztató szövegét kell hozzá igazítani. Teendő: PRIV-001.
- **Az esemény kezdetével a futó foglalás lejár, az asztal az eseményé.** A kezdet itt az asztal lefoglalásának kezdete, az előkészítési idővel együtt, ahogy az új foglalásoknál ma is. **Kész (2026-12-30):** közzétételkor, vagy ha a közzétett eseményt előbbre hozzák, a belenyúló foglalás vége a lefoglalás kezdete lesz (azonnal kezdődő eseménynél rögtön lejár). A szervezőt az app előtte megkérdezi, a játékos értesítést kap, a naplóba „Foglalás rövidítve” kerül. Ha az eseményt később hátrébb teszik, a foglalás nem hosszabbodik vissza magától.
- **A hibákról elég a napi levél (2026-12-30).** Admin oldal később jöhet hozzá. A feljegyzés a naplótáblába kerül (`problem`), név, e-mail-cím, QR- és meghívókulcs nélkül. Teendő: OPS-005.
- **A megkezdett fióktörlés mindig befejeződik (2026-12-31).** A törlés első lépése egy jelölés a fiókon: ettől a fiók azonnal lezárul, belépni többé nem lehet. Ha utána bármi megszakad, a felhasználó akkor is sikeres választ kap, és a maradékot az óránkénti kör törli. Teendő: DATA-009.
- **A belépés 180 nap után a szerveren is lejár (2026-12-31),** és használat közben nem újul meg: így egy lemásolt süti sem él tovább, és a tájékoztató szövege is pontos marad. A korábbi, lejárat nélküli sütiket a szerver 2027. augusztus 1-jéig fogadja el; addigra a böngészők maguktól eldobják őket. Utána az elfogadásuk kivehető a kódból (`ENDLESS_UNTIL`, `server/auth.ts`). Teendő: SEC-004.
- **Az `/api/cron` kulcsa fejlécben utazik (2026-12-31),** nem a címben, mert a címek a webszerver naplójába kerülnek. A régi, `?key=` formát a szerver átmenet nélkül elutasítja: az óránkénti kört magától is elvégzi, így egy elavult külső hívás miatt nem marad el semmi. Teendő: SEC-005.
- **A foglalás és a naplósora együtt íródik (2026-12-31).** Ha a napló nem írható, a művelet sem történik meg, és a felhasználó hibát kap; a napló kárigény alapja is lehet, ezért hiányos nem lehet. Ez a foglalás teljes útjára, a sorra, a tervekre és a pult műveleteire igaz (`updateLocation`, `logWith`). A jóváhagyás kivétel: a két helyszínen egyszerre adott jóváhagyás egyikét a szerver visszavonja, és az nem kerül a naplóba, ezért a naplósor a jóváhagyás után íródik, és ha nem sikerül, a szerver a jóváhagyást visszavonja. Teendő: DATA-008. **2027-01-01:** ugyanígy egyszerre íródik a regisztráció, a feltételek és a szabályzat elfogadása, a szerepkörök és a tiltások, az új saját helyszín és a hivatalos jóváhagyás, a képek, az események, a jelentkezések, a meccsek és a játékok eredménye. A hibafotó a bejelentés előtt íródik: ha nem menthető, a foglalás vagy a bejelentés sem jön létre, és ha az nem sikerül, a fotó törlődik. Ugyanígy a sportágak és az asztaltípusok változása is. Külön íródik továbbra is a foglalás jóváhagyása (a fenti ok miatt).
- **A belépés korlátja (2026-12-31):** egy IP-címről 10 perc alatt 20 próbálkozás, egy fiókhoz bárhonnan összesen 100 (addig 20 volt, így egy idegen kizárhatta a tulajdonost). Az elutasítás ugyanannyi ideig tart akkor is, ha nincs ilyen fiók. A regisztráció továbbra is megmondja, ha a cím foglalt: ez a valódi felhasználónak segít. Teendő: SEC-003.
- **Egy hálózatról többen is beléphetnek (2026-12-31):** egy versenyen mindenki a helyszín wifijén, egy IP-címről jön, és a 20-as korlát a huszonegyedik játékost megállította. Egy IP-címről 10 perc alatt 100 belépés és 100 regisztráció mehet, de naponta legfeljebb 300 új fiók, mert mindegyik levelet küld a beírt címre. Egy fiókot egy IP-címről továbbra is 20-szor lehet próbálni, és az elfelejtett jelszó korlátja is 20 maradt.
- **Aki már benne van, befejezheti (2027-01-01):** ha egy asztalt kikapcsolnak vagy a helyszínét elrejtik, az asztal oldala annak nyílik meg, aki foglalta, belépett a játékába, vagy a sorában áll; másnak nem. Kikapcsolt asztalnál hosszabbítani és újra foglalni nem lehet, a sorból csak kilépni. Elrejtett helyszínen a nekik szóló asztal a megszokott módon működik: a sorban álló a sorára kerülve foglalhat, mert a helyét még az elrejtés előtt kapta, és a kérését a pult úgyis jóváhagyja (`takesPartAt`).
- **Aki sorban áll, teljes sorra kerülési időt kap (2027-01-01),** akkor is, ha az asztal a tervezettnél hamarabb szabadul fel: az eseményt lemondják, lezárják, elhalasztják vagy másik asztalra teszik, illetve ha egy kikapcsolt asztalt visszakapcsolnak. Az idő ettől a pillanattól számít (`unlockedAt`). Korábban az előző játék végétől számított, így a várakozó sora úgy telt le, hogy nem is foglalhatott.
- **A gazdátlan képet az óránkénti kör törli (2027-01-01):** a kép előbb tárolódik, mint amihez tartozik, ezért ha a szerver a kettő között leáll, semmi sem hivatkozik rá. A kör az egy óránál régebbi, de egy hétnél fiatalabb képeket nézi át; a törölt helyszín képei megmaradnak, mert az visszaállítható.
- **Az el nem ment levelet a szerver újra próbálja (2027-01-01):** ha a levelezőszerver nem érhető el, vagy azt válaszolja, hogy most nem, a levél 1, majd 5, majd 20 perc múlva újra indul; ez együtt is kevesebb, mint a jelszó-visszaállító link egy órája. A végleges elutasítást (rossz cím, hibás belépés) nem ismétli. A várakozó levél csak a memóriában van: a szerver leállásakor elvész, cserébe a levelek szövege és a bennük lévő linkek nem kerülnek az adatbázisba.
- **A meccset gombbal kell elindítani (2027-01-01):** a versenyben a játékosok csak az indítás után írhatják be az eredményt. Indítani olyan meccset lehet, amelynek van asztala; bármelyik játékosa vagy a szervező megteheti, és az első koppintás számít. Az óra az első beírt eredményig megy, ez a meccs játékideje (`startedAt`, `endedAt`). A szervező indítás nélkül is beírhat eredményt, ekkor nincs játékidő, és az órát újra is indíthatja. A korábban indított versenyekre ez nem vonatkozik (`startsByButton`).
- **Dupla kiesésnél az alsó ágnak saját szabálya lehet (2027-01-01):** külön állítható, hány gólig és hány nyert szettig megy egy meccs (`settings.lower`), például a felső ágon 2 szett 5 gólig, az alsón 1 szett 7 gólig. A döntő és a visszavágó a felső ág szabálya szerint megy. Alapból a két ág szabálya azonos.
- **Az esemény típusa dönti el, hová számítanak a meccsei (2027-01-01):** korábban a típus csak felirat volt, és minden meccs egy közös ranglistába került. Most a **Verseny** a nagy ranglista, a **Klubest**, a **Gyakorlás** (új típus) és az **Egyéb** külön ranglistát kap. A foglalások visszaigazolt játékai és versenyei az Egyéb ranglistába kerültek. A régi eseményekre is ez vonatkozik, a tárolt típusuk szerint.
  - Gyakorlásnál, zártkörű és egyéb eseménynél a szervező kikapcsolhatja a statisztikát (`inStats`), ekkor a meccsek a játékosok saját statisztikájába sem számítanak; alapból számítanak.
  - A zártkörű esemény egyik ranglistában sincs benne, csak a játékosok saját statisztikájában. A liga-forduló ugyanígy, amíg a ligának nincs saját táblázata.
  - Liga-fordulót addig csak admin hozhat létre; a meglévőt a szervezője szerkesztheti.
  - Ha az esemény nem ad meg lebonyolítást, a varázsló ezt ajánlja: klubestnél és gyakorlásnál Monster DYP, liga-fordulónál körmérkőzés, másnál svájci rendszer.
- **Saját asztaltípus jelentkezéskor (2027-01-01):** ha az esemény asztalai között egy sportágból többféle típus van, a szervező bekapcsolhatja, hogy a jelentkezők válasszanak (`tableChoice`). Alapból ki. A „Mindegy” is választás, és a játékos később is módosíthatja.
  - A meccs olyan asztalra kerül, amelyet legalább az egyik fél választott; ha egyik sem választott, bármelyikre. Párosban a pár bármelyik tagjának választása számít. Ha ilyen asztal nem szabad, a meccs vár rá, akkor is, ha más asztal üres.
  - A szervező a „Most ez jön” gombbal más típusú asztalra is hívhatja, ha a választottak közül egy sem szabad.
  - Az egyenes és a dupla kiesés döntőjében, ha több nyert szettig megy és a két fél mást választott, a szettek felváltva mennek a két fél asztalán. A meccs mindkét asztalt lefoglalja (`otherTableId`), az első szett az ágrajzon elöl álló fél asztalán megy.
  - Az asztalok típusát a verseny indításkor eltárolja (`tableModels`), ezért a korábban indított versenyekre ez nem vonatkozik.
  - Ha egy admin átnevez egy típust a katalógusban, a játékosok korábbi választása és a futó versenyek is az új nevet kapják (`renameTableModel`).
- **Új versenyrendszer, a Fix pozíciók (2027-01-01):** páros játék, amelyben a verseny mondja meg, ki melyik helyen játszik: az asztal bal vagy jobb oldalán, elöl vagy hátul (`shared/engine/modes/fixedPositions.ts`). Mindenki pontosan egyszer játszik mind a négy helyen, tehát 4 meccset, és összesen annyi meccs van, ahány játékos.
  - Legalább 4 játékos kell, a számuk nem muszáj, hogy néggyel osztható legyen. Csak csocsóasztalon megy.
  - A társ lehet minden meccsen új (alapból ez), sorsolt vagy kézzel választott állandó pár; az állandó pár két tagja helyet cserél. Új társnál a motor a lehető legkevesebbszer hozza össze ugyanazokat. Négy játékosnál egy körben mindenkinek csak kétféle társa lehet, ha mindenki minden helyen egyszer játszik.
  - Minden meccs az indításkor elkészül. A varázslóban kérhető, hogy mindenki 2–4-szer játsszon minden helyen; futó versenyhez újabb kör nem adható.
  - Az elsőnek írt pár áll a bal oldalon, a páron belül az elsőnek írt játékos van elöl (`Side.front`). A játékos a saját meccsénél szöveggel is látja a helyét. Mivel az oldal adott, a pénzfeldobás itt mindig a kezdésről szól.

A teendők leírása: [app-excellence-audit/15_PRIORITIZED_MASTER_BACKLOG.md](app-excellence-audit/15_PRIORITIZED_MASTER_BACKLOG.md).
