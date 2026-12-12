# MACSOK Play – play.macsok.org

Ingyenes csocsóasztal-foglalás a helyszínen. A játékos beszkenneli az asztal QR-kódját, és ha az asztal szabad, lefoglalja 30 vagy 60 percre. A labdát a pultnál kapja meg, és a foglalás végén vissza kell vinnie. Előre csak jelezni lehet, hogy valaki jön; az asztalt mindig az kapja, aki már ott van. A terv és a döntések: [PLAN.md](PLAN.md).

Stack: React + Vite + TS (`src/`), Hono + MySQL szerver (`server/`), közös szabálylogika (`shared/`). Ugyanaz a felépítés, mint a Seventnél.

## Állapot: 1. fázis kész

- Regisztráció, e-mail-megerősítés, belépés, elfelejtett jelszó (scrypt-tel hash-elt jelszó, aláírt sütik).
- Szabályzat-kapu: pontonként kipipálandó, verziózott (`RULES_VERSION` a [shared/types/common.ts](shared/types/common.ts)-ben, a szöveg az `src/i18n/*` `rules_*` kulcsaiban).
- Asztal-oldal (`/?t=<token>`): státusz (szabad, jóváhagyásra vár, foglalt, felajánlva, zárolt, zárva), állapot-ellenőrzés hibajelzéssel, foglalási kérés 30/60 percre, hosszabbítás, befejezés.
- Pult-jóváhagyás: a kérés után a játékos telefonján QR-kód (`/?c=<token>`) és 4 jegyű kód jelenik meg, élő órával. A pult beolvassa és jóváhagyja: ekkor indul az óra, és ezzel a labda is kiadva. Vagy indokkal elutasítja. A kérés a helyszín beállításában megadott ideig (`confirmMin`, alapból 10 perc) él.
- Sor: csak QR-ról lehet beállni. Felszabaduláskor a sorban álló sorra kap néhány percet a foglalásra, és amíg valaki sorban áll, nem lehet hosszabbítani.
- Szándék („Jövök”): helyszín, kezdési idő és tervezett időtartam. Semmit nem foglal le. A „ki jön” listát (és a darabszámot) csak belépett felhasználó látja.
- Pult-nézet: QR-olvasó (kamera), jóváhagyásra váró kérések, asztalok állapota, pult nyitása és zárása, labda visszaadva / elveszett, lejárt labdák, foglalás lezárása, asztal zárolása (feloldásig vagy időre), hibajelzések. Vissza nem adott labdával a játékos nem foglalhat újat.
- Szerepkörök: **nem regisztrált** (asztalok állapota), **felhasználó** (játszik), **pultos** (a kijelölt helyszínek pult-nézetét is kezeli), **admin** (mindent kezel, szerepkört ad). Új helyszín létrehozásakor a pultos nem kötelező: lehet egy regisztrált felhasználó e-mail-címe (ő megkapja a pultos szerepkört), egy admin (neki nem kell szerepkör, minden pultot kezelhet) vagy üres. Az asztalok is megadhatók rögtön (darabszám, legfeljebb 30, és a közös sportáguk; nevük #1, #2…, utólag átnevezhetők). Az admin a Felhasználók oldalon tesz meg valakit pultossá (helyszínekkel) vagy adminná. A fejléc „Pult” gombja a pultosnak jelenik meg, és az ő pultjához visz (több helyszínnél választó oldalra); az admin a helyszín admin-oldaláról lép be bármelyik pultba. Az `ADMIN_EMAILS` adminjait és saját magát senki nem fokozhatja le, és nem tilthatja ki.
- Helyszín-admin (PLAN.md 12.): az admin a helyszín oldalán e-mail-cím alapján ad egy vagy több helyszín-admint (regisztrált, nem tiltott, nem admin felhasználót). Ő a fejléc „Kezelés” gombjával ugyanazt a helyszín-oldalt kapja: láthatóság, adatok, asztalok, QR-matricák, szabályok, napló, képek, események, a pult, és a pultosok hozzáadása / elvétele e-mail-cím alapján (az utolsó pult-jog elvételével a pultos újra felhasználó). Törölni nem tud, más helyszínhez, a Felhasználók oldalhoz és a helyszín-adminokhoz nem fér hozzá; önmagát és a helyszín másik helyszín-adminját nem módosíthatja. Törölt helyszínen a joga szünetel. Minden változás naplózva.
- Saját helyszín (PLAN.md 13.): minden megerősített, nem tiltott felhasználó létrehozhat egy saját helyszínt (`/new-location`), és rögtön a helyszín-adminja. Jóváhagyásig nem hivatalos: nem lehet publikus, eseménye csak piszkozat lehet (közzétenni a jóváhagyás után lehet), legfeljebb 10 asztala lehet, és „Nem hivatalos” címkét kap. A helyszín-admin üzenettel kéri a hivatalos jóváhagyást (az `ADMIN_EMAILS` levelet kapnak); az admin jóváhagyja (rögtön publikussá is teheti), indoklással elutasítja (egy nap múlva újra kérhető) vagy később visszavonja; a tulajdonos a nyelvén kap levelet. A tulajdonos törölheti a nem hivatalos helyszínét, és utána újat hozhat létre; az admin által törölt helyszín beleszámít a korlátba. A hivatalos saját helyszín név- vagy címváltozását az Admin oldal jelzi, amíg egy admin meg nem nézi.
- Közös játék (PLAN.md 16.): a „Jövök” szándékhoz más is csatlakozhat. Foglaláskor statisztikás játék kérhető (egyéni, páros vagy DYP); a labda átvétele után a foglaló a beszállt regisztrált játékosokkal (beszkennelik az asztalt, „Beszállok”) és lokális játékosokkal (csak becenév, „lokális” jelöléssel, sehova nem számít) rögzíti az eredményeket (alapból 10-ig). Az eredményt az ellenfél regisztrált játékosa erősíti meg; ha csak lokális ellenfél volt, a játék lejátszottként és gólokkal számít, győzelemként vagy vereségként nem.
- Honnan jött a felhasználó (PLAN.md 17.): a böngésző megjegyzi, honnan nyitották meg először az appot (asztal QR-kódja, esemény linkje, foglalási kód vagy közvetlenül), és a regisztráció elmenti. Az admin a Felhasználók oldalon felhasználónként, a Kezelés oldalon összesítve látja (utolsó 30 nap / összes, helyszínenként). A linket magát (és a meghívókulcsot) nem tároljuk.
- Felhasználó módosítása: az admin a Felhasználók oldalon a kártya „Szerkesztés” gombjával külön ablakban állítja a szerepkört (pultosnál a helyszíneket), törli a profilképet, tilt vagy old fel tiltást; a kártya csak mutatja ezeket.
- Felhasználó naplója: az admin a Felhasználók oldalon a kártya „Napló” gombjával megnézheti egy felhasználó eseményeit minden helyszínről (legújabb elöl, először 50, „Továbbiak” gombbal legfeljebb 1000; IP-cím nélkül).
- Asztalok adatai: sportág (csocsó, ping-pong, teqball, biliárd, darts, léghoki, egyéb; a régi asztalok csocsók), típus a sportág katalógusából (beépített: Garlando, Bonzini, Tornado, Leonhart, illetve sportáganként egy ismert márka; ami nincs benne, azt a helyszín-admin kéri, az admin jóváhagyja – PLAN.md 15.), felszerelés tételenként darabszámmal (pl. 2× Garlando Pro labda), megjegyzés. A helyszín-admin a helyszín oldalán az asztal „Részletek” gombjával állítja; a játékos a helyszín és az asztal oldalán látja, a helyszínkártyán a sportágak száma látszik, ha nem csak csocsó van.
- Helyszín láthatósága: az admin helyszínenként állítja, publikus-e. Nem publikus helyszínt (és az asztalait, QR-linkjeit) csak az adminok és a helyszín pultosai látják; új helyszín alapból nem publikus.
- A hosszú oldalak (helyszín kezelése, Admin, Pult, esemény, Profil) fülekre osztva; a visszajelzések és a felhasználók az Admin oldal, a QR-matricák és a képek a pult és a helyszín kezelőoldalának fülei (a régi címek oda visznek; nyomtatáskor csak a matricák látszanak); a nyitott fül a címben van (`?tab=`), a fülváltás nem dobja el a félig kitöltött űrlapot.
- A helyszínek címe a nevükből készül (`/l/teszt-klub`, ugyanígy `/bar/…` és `/admin/l/…`; azonos névnél `-2`, `-3`). Az azonosítós és az átnevezés előtti linkek is működnek, és az új címre váltanak. A meglévő helyszínek az első kérésnél kapják meg.
- Statisztika: a játékos látja azokat az asztalokat, amiken játszott (foglalás, közös játék, verseny), linkkel az asztal oldalára. Új QR-kód kiadása után a korábbi játékosok nem kapják meg az új linket.
- Nyitvatartás (nem kötelező, PLAN.md 20.): a helyszín kezelésénél naponta egy idősáv, éjfél után is; a helyszín oldalán mindenki látja. Kérhető, hogy a pult magától nyisson és zárjon; a kézi nyitás vagy zárás a következő váltásig érvényes.
- Sebesség: a ritkábban használt oldalak (admin, pult, verseny, profil, statisztika) az első megnyitáskor töltődnek le; a `public/assets` fájlok egy évig tárolhatók a böngészőben. Ha frissítés után egy nyitva maradt oldal már nem létező fájlt kér, az app magától újratölt. A helyszínek és események listájához a szerver csak a megváltozott sorokat olvassa be újra (`server/docCache.ts`, az `updated_at` alapján: aki kézzel ír az adatbázisba, növelje azt is). A listákból kapott dokumentum csak olvasható.
- Sportágankénti versenyek: a verseny a kiválasztott asztalok sportágát kapja (egy versenyhez egyféle), annak szokásos szabályaival (`shared/engine/sports.ts`; pl. ping-pong: 11 pont, 3 nyert szett, két pont különbség), a szervező átírhatja. Gól helyett pont, parti vagy leg; több szettnél a tabellán a szettkülönbség előbb számít a pontkülönbségnél (csocsónál marad a gólkülönbség). A statisztika góljaiba csak a csocsó és a léghoki számít.
- Új verseny utolsó lépése: becsült időtartam a meccsek, az asztalok és a szabályok alapján (`shared/engine/estimate.ts`). Egy meccs hossza, a vég nélküli rendszereknél a körök száma is átállítható; a becslés a versenyt nem korlátozza. Ha a becslés szerint az esemény (vagy a foglalás) vége után érne véget, figyelmeztet.
- Nézet tévére, kivetítőre (`/#/e/<id>/tv`, az esemény Versenyek fülén a szervezőnek gomb): ki melyik asztalon játszik, kik következnek, és a futó versenyek tabellája vagy ágrajza (több versenynél 15 másodpercenként váltva). Kezdés előtt az időpont és a jelentkezési QR-kód, a végén a dobogó. Magától frissül, a képernyőt ébren tartja; nyílt eseménynél belépés nélkül is megy, a szünetet kérők nevét nem mutatja.
- Értesítések (web push): a Profil oldalon, illetve sorban állás, futó foglalás és meccsre várás közben egy gombbal kapcsolható be, eszközönként (legfeljebb 5). Szól, ha a sorban állóra kerül a sor, 5 perccel a foglalás lejárta előtt, ha a meccse asztalt kap, és eseménynél meghívás, bekerülés, változás, lemondás és emlékeztető esetén. Kilépéskor az adott eszközön megszűnik, jelszócsere és tiltás után a régi eszközök nem kapnak többet. iPhone-on csak a főképernyőre kitett appból működik. Külön beállítás nem kell hozzá: a kulcs a `SESSION_SECRET`-ből készül; a szerver csak a böngészőgyártók szolgáltatásait hívja (`server/push/`), az üzenet titkosítva megy. A megjelenítés: `public/sw.js`.
- Hibajelzés képpel: az asztal oldalán a „Hibát jelzek” mellé egy fénykép is csatolható. A pult a Hibajelzések fülön, az adminok a naplóban látják, rajtuk kívül csak a beküldő nyithatja meg; a naplóbejegyzéssel együtt törlődik.
- Funkciók helyszínenként: a helyszín-admin a kezelőoldal Funkciók fülén kapcsolja (`shared/location/features.ts`); kikapcsoláskor az adatok megmaradnak.
  - Kihasználtság: mikor (nap és óra szerint) és melyik asztal foglalt, 7 / 30 / 90 napra, nevek nélkül. Az eseményre lezárt idő nincs benne. Alapból be.
  - Ranglista: ki nyert a helyszínen a legtöbbször (ebben a hónapban / összes), a versenymeccsekből és a visszaigazolt játékokból. Alapból ki; csak az szerepel rajta, aki kérte (Profil), és csak belépve látszik.
  - Rendkívüli nyitvatartás: ünnepnapok, szabadság, eltérő napok; a magától nyitó pult ezeket is követi. Alapból be.
  - Fénykép a foglalás előtti „Hibát látok” jelzéshez; a pult a kérésnél látja. Alapból be.
- Főoldal: ha a helyszíneken legalább kétféle sportág van, a lista sportágra szűrhető (`?sport=`, a „← Vissza” megtartja).
- Helyszín oldala: Asztalok (nyitvatartással, ranglistával), Események és „Ki jön?” fül. Aki szerkesztheti, annak „Módosítás”, aki a pultját kezelheti, annak „Pult” gomb. Az egyedi oldalakon (helyszín, asztal, esemény, verseny, pult, kezelés) „← Vissza” visz a szülőoldalra, vagy arra a listára, ahonnan megnyitották.
- Fejléc, ami éppen zajlik: akinek foglalása van (kért vagy futó), beszállt más játékába, vagy futó versenyen játszik, annak az első gomb oda visz („Foglalásom”, „Játékom”, „Versenyem”); ha több is van, akár egy helyszínen, „Most zajlik”, listával.
- Fejléc, ha épp nem zajlik semmi: aki közzétett, még véget nem ért eseményre jelentkezett (vagy várólistán van), annak az első gomb az „Eseményem”, ami egyből az eseményt nyitja (ott nincs „← Vissza”, csak ha listából nyitották meg); több eseménynél „Eseményeim”, listával.
- Események (PLAN.md 11., 1. fázis): az admin, a helyszín-admin vagy a helyszín pultosa eseményt hoz létre (a pult, a helyszín kezelőoldala vagy az Admin oldal „Események” fülén, ez utóbbin helyszínt választva) (típus, név, leírás, díjazás, nevezési díj, idő, jelentkezési határidő, asztalok, létszám, csapatforma, lebonyolítás, nyílt / meghívásos). Piszkozat → közzététel → lezárás / lemondás; a lemondott esemény a végéig újranyitható (ugyanaz a link, QR-kód és jelentkezők). Az admin törölheti is (Szervezés fül): eltűnik mindenhonnan, az eredményei nem számítanak a statisztikában és a ranglistán; az Admin oldal Események fülén visszaállítható. Nyílt jelentkezés azonnal, létszám felett várólista, visszalépéskor automatikus feljebb lépés; páros eseménynél kölcsönösen megerősített pár. Az esemény asztalai az előkészítés kezdetétől „Zárolt – Rendezvény”, előtte csak olyan foglalás jöhet létre, ami addig véget ér. Esemény oldala és QR-kódja (`/?e=<id>`), nyomtatható plakát.
- Esemény űrlapja három lépésben: alapadatok, időpont és asztalok, jelentkezés. A hibák a mezőnél jelennek meg; ugyanazt a szabályt (`shared/events/eventForm.ts`) használja a szerver is. Publikus helyszínen egy esemény legfeljebb 7 napos, máshol legfeljebb 24 órás; a többnapos esemény az asztalait végig foglalja, éjszaka is.
- Előzetes esemény (PLAN.md 18.): nyílt esemény piszkozatát a szervező előre megmutathatja; a játékosok „Érdekel”-t nyomhatnak, és közzétételkor automatikusan jelentkeznek (létszám felett várólistára), amiről levelet kapnak. Aki nem jelentkeztethető automatikusan, levelet kap, hogy jelentkezzen maga.
- Meghívás (2. fázis): a szervező regisztrált játékost név szerint vagy e-mail-címmel hív meg (a nem regisztrált címeket visszajelzi), illetve meghívólinket és meghívó-QR-t / meghívó-plakátot készít (`/?e=<id>&i=<titok>`; új link készítésekor a régi megszűnik). Meghívásos eseményre a meghívottak és a link birtokosai jelentkezhetnek; a meghívott elfogadhatja vagy visszautasíthatja. Levelek a játékos nyelvén: meghívó, jelentkezés / várólista visszaigazolása, várólistáról bekerülés, időpont-módosítás, lemondás, emlékeztető egy nappal előtte.
- Közös meccssor (PLAN.md 19.): egy eseményen több verseny futhat ugyanazokon az asztalokon; a felszabaduló asztalra a sor első játszható meccse kerül. A játékos rövid szünetet kérhet (5–15 perc), közben a meccsei hátrébb kerülnek, korlátozott ideig; a szervező „Később” / „Most ez jön” gombbal rendezi a sort.
- Verseny foglaláson belül (PLAN.md 19.1): a foglaló az asztal oldalán versenyt indíthat a játékba beszálltakkal és a lokális játékosokkal, a lefoglalt asztalon. Nyilvános listában nem szerepel; a foglalás lejárta után megmarad, és 24 órán belül egy új foglalásnál folytatható.
- Versenynap (3. fázis): „Itt vagyok” az esemény QR-oldalán (a kezdés előtt 60 perctől), jelenléti pipák és helyszíni felvétel a szervezőnek; versenyvarázsló a jelenlévőkkel (a Sevent nyolc versenyrendszere, a motor a [shared/engine](shared/engine) alatt), versenyoldal körökkel / ágrajzzal és tabellával. Eredményt a szervező és a pult ír be.
- Eredménybeírás (4. fázis): a játékos a saját meccse eredményét is beírhatja, az ellenfele megerősíti; eltérő beírásnál a meccs vitatott, és a szervező dönt (addig nem indul a következő kör). A szervező és a pult beírása végleges. „A meccsed” kártya a versenyoldalon és az esemény oldalán; a nézet 4 másodpercenként könnyű verziókérdéssel frissül (`?v=`).
- Archívum (5. fázis): a véget ért események a lezárt versenyek dobogójával (`/#/events/past`, helyszínenként `?l=<id>`), a listák alatti linkről.
- Helyszín törlése (soft delete): az admin a helyszín admin-oldalának alján törli. A pult bezár (a futó foglalások véget érnek), a sor és a „Ki jön?” jelzések törlődnek, és a helyszín mindenki elől eltűnik az adminokon kívül: listák, asztal-QR-kódok, pult, események, képek. Az adatok megmaradnak; az Admin oldalon a „Törölt helyszínek” alatt egy gombbal visszaállítható. Közelgő közzétett eseménnyel nem törölhető. Mindkettő naplózva.
- Google-belépés: a Belépés és a Regisztráció oldalon „Folytatás Google-fiókkal” (OpenID Connect, PKCE, `state` és `nonce` egy rövid életű aláírt sütiben; a szerver a Google token-végpontjától kapja az azonosító tokent, és ellenőrzi a kiállítót, a címzettet, a lejáratot, a nonce-t és az ellenőrzött e-mail-címet). Új felhasználó megerősített címmel, jelszó nélkül jön létre (jelszót az „Elfelejtett jelszó” állít be); a szabályzatot ugyanúgy el kell fogadnia. Meglévő fiók ugyanazzal a címmel összekapcsolódik (naplózva); ha azt a címet soha nem erősítették meg, a régi jelszó és munkamenetek megszűnnek, mert a cím valódi tulajdonosa jelentkezett. Admin és pultos is beléphet így. A Google a választ POST-tal küldi vissza (`response_mode=form_post`), és a szerver csak a `code`-ot és a `state`-et adja tovább egy GET-nek: a címsorban érkező `scope` (több `https://…` cím) miatt a tárhely webes tűzfala (ModSecurity/Imunify) 403-mal megállította a kérést.
- Képek: profilkép (a Profil oldalon; a bejelentkezett felhasználók látják, a pult a foglalás jóváhagyásakor), a helyszín és az asztalok fényképei (a pult és az admin tölti fel a pult vagy a helyszín kezelőoldalának Képek fülén; helyszínenként 8, asztalonként 4, az első a borítókép). Alapból csak bejelentkezve láthatók; publikus helyszínen a pult belépés nélkül is megmutathatja őket. A böngésző feltöltés előtt kicsinyít (legfeljebb 1600 px, profilkép 512 px négyzet) és JPEG-gé alakít; a szerver csak JPEG-et fogad (legfeljebb 1 MB), és kiveszi belőle a metaadatokat (EXIF, GPS, XMP, IPTC, megjegyzés). A helyszín és az asztalok képeiből a böngésző egy kis változatot is készít (800 px, legfeljebb 200 KB; `/api/img/<id>?size=small`), a listák azt töltik; a korábban feltöltött képek a Képek fül megnyitásakor kapják meg, addig a teljes kép jön. Tárolás: `play_images` tábla (MySQL), fejlesztéskor a `DATA_FILE` melletti `-images.json`. A képek `Content-Security-Policy: sandbox` és `nosniff` fejléccel mennek ki (az API minden válasza `nosniff`), így egy képnek álcázott weboldal sem futhat le; nem odaillő profilképet az admin a Felhasználók fülön törölhet (naplózva).
- Admin: helyszínek, asztalok (átnevezés, ki- és bekapcsolás, új QR-kód), nyomtatható QR-matricák, beállítások, napló (ki, mikor, melyik asztalnál, név szerint), felhasználók: szerepkör és tiltás.
- Nyelvek: hu (forrás), ro, en, de, es, fr, it, pt, nl, pl, cs, sk – a felület és a levelek is. Új nyelv: `src/i18n/<kód>.ts` + `LANGS` (`src/i18n/index.ts`) + `server/mail/`; a fordító ellenőrzi, hogy minden kulcs megvan, a teszt pedig a `{paraméterek}`et. Minden nyelv külön fájl (chunk): a böngésző csak a használtat tölti le.

A 2. fázis tervei a [PLAN.md](PLAN.md)-ben vannak: statisztika.

## Fejlesztés

```bash
npm install
npm run dev:server      # API a 3002-es porton, adatok a server-data.json-ban, admin: ADMIN_EMAILS
npm run dev             # app: http://localhost:5174
npm test                # szabályok és API (vitest)
npm run e2e             # böngészős tesztek a lefordított appon (Playwright, tests/e2e/)
npm run typecheck
```

A kód felépítése (egy mappa `index.ts`-e mondja meg, mit ad ki magából):

- `server/app/`: az API. `routes/` a végpontok témánként mappában (`account`, `locations`, `pictures`, `admin`, `events`), `context/` a közös részek (jogosultság, helyszín betöltése és módosítása, levelek, napló), `middleware.ts` a minden kérésre érvényes rész.
- `server/mail/`: a kimenő levelek szövege és küldése.
- `server/storage/`: az adattárolás, `mysql.ts` élesben, `memory.ts` fejlesztéskor és a tesztekben.
- `shared/`: a szerver és a felület közös szabályai; `shared/types/` az adatok, `shared/api/` az API válaszai, `shared/logic/` a foglalás, a sor és a pult, `shared/location/` a helyszín és az asztalok (nyitvatartás, név a címben, típusok), `shared/account/` a fiók (feltételek, törlés, statisztika), `shared/games/` a közös játék, `shared/events/` az események, `shared/engine/` a versenyek (`modes/`: lebonyolítási rendszerenként egy fájl).
- `src/app/`: az app indulása és váza (útvonalak, menü, téma, kívülről jövő linkek), `src/api/`: kapcsolat a szerverrel.
- `src/ui/pages/`: az oldalak mappánként (`account`, `location`, `table`, `event`, `tournament`, `bar`, `admin`, `info`). `src/ui/components/` a közös elemek, `src/ui/lib/` a közös segédek, `src/ui/tournament/` a versenynézetek, `src/ui/styles/` a stílusok (a sorrendjük számít, lásd `index.css`).

Minden teszt a `tests/` mappában van, csoportonként: `api/` (a szerver végpontjai), a közös szabályok a `shared/` mappáival azonos néven (`logic/`, `location/`, `account/`, `games/`, `events/`, `engine/`), `storage/`, `ui/` (nyelvek, linkek, telepítés), `e2e/` (böngészős), `helpers/` (közös segédek). Egy csoport külön: `npx vitest run tests/api`.

A böngészős tesztek saját szervert indítanak (3977-es port, `E2E_PORT`) friss adatokkal egy ideiglenes mappában; a dev szervert és a `server-data.json`-t nem érintik. Első használat előtt egyszer: `npx playwright install --only-shell chromium`. A GitHub is lefuttatja őket feltöltéskor: ha valamelyik elbukik, az új verzió nem kerül ki.

Helyi tesztadatok (admin, pultos, két játékos, egy helyszín három asztallal): `npm run seed`, utána indítsd újra a `dev:server`-t. A belépések: `admin@example.com`, `pult@example.com`, `jatekos@example.com`, `user@example.com`, a jelszó mind a négy fióknál `jelszo123`.

SMTP nélkül a leveleket (megerősítés, jelszó) a szerver a konzolra írja: onnan lehet kimásolni a linket.

Böngészős végigjátszás a megépített appon: `npm run build && npm run build:server`, a `dist/` mappát másold `dist-server/public` néven a `dist-server/app.js` mellé, majd indítsd el ezt a szervert `PORT=3102 PUBLIC_URL=http://localhost:3102 ADMIN_EMAILS=boss@x.hu DATA_FILE=…` beállítással. Ezután:
`node tests/e2e/playthrough.mjs <a szerver log fájlja> <képernyőkép-mappa>`. A Playwrightot a `PLAYWRIGHT` környezeti változó, a Chromiumot a `CHROME` jelöli ki.

## Telepítés (Plesk, play.macsok.org)

A GitHub Actions a `main` minden pusholásakor buildel, és a `deploy` ágba teszi az `app.js`-t (szerver) és a `public/`-ot (app). A Pleskben a domain Node.js oldalán:

| Beállítás | Érték |
|---|---|
| Node.js verzió | 20 vagy újabb (a 21.7.3 is jó) |
| Dokumentenstamm | `/play.macsok.org/public` – **fontos**: a QR-linkek (`/?t=…`) csak így érkeznek az apphoz |
| Anwendungsstamm | `/play.macsok.org` |
| Anwendungsstartdatei | `app.js` |

Környezeti változók:

| Változó | |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | MySQL/MariaDB. A táblákat (`play_*`) a szerver maga hozza létre. |
| `SESSION_SECRET` | hosszú véletlen szöveg (pl. `openssl rand -hex 32`). Ha megváltozik, mindenki kilép. |
| `ADMIN_EMAILS` | vesszővel elválasztva; ezek a regisztrált felhasználók mindig adminok (a felületről nem fokozhatók le) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | kimenő levelek (a Plesk postafiókja is jó, pl. `play@macsok.org`) |
| `PUBLIC_URL` | alapértelmezés: `https://play.macsok.org` |
| `CRON_SECRET` | legalább 16 karakteres véletlen szöveg; nélküle az emlékeztető-végpont (`/api/cron`) ki van kapcsolva |
| `TIME_ZONE` | a levelekben szereplő időpontok időzónája, alapértelmezés: `Europe/Bucharest` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | „Folytatás Google-fiókkal”: Google Cloud → Google Auth Platform → Clients (Web application), átirányítási cím: `https://play.macsok.org/api/auth/google/callback`. Nélkülük a gomb nem jelenik meg. |

Ezután: **Node.js aktivieren**, és minden deploy után **App neu starten**. Ellenőrzés: `https://play.macsok.org/api/health` → `{"ok":true}`.

Esemény-emlékeztetők (24 órával a kezdés előtt): a Pleskben **Geplante Aufgaben → Aufgabe hinzufügen → URL abrufen**, óránként: `https://play.macsok.org/api/cron?key=<CRON_SECRET>`. Többszöri hívás sem küld kétszer emlékeztetőt.

Az időhöz kötött értesítéseket (lejáró foglalás, sorra kerülés) a szerver 20 másodpercenként és minden kérésnél nézi. Ha senki nem használja az appot, a Plesk leállíthatja; hogy ilyenkor se maradjon el értesítés, vegyél fel egy percenkénti **URL abrufen** feladatot erre: `https://play.macsok.org/api/health`.

Első indulás: regisztrálj az `ADMIN_EMAILS`-ben megadott címmel, majd az Admin oldalon hozd létre a helyszínt az asztalokkal együtt. Nyomtasd ki a QR-matricákat. Ha a pultos már regisztrált, a létrehozáskor megadhatod az e-mail-címét; különben később, az Admin → Felhasználók oldalon. További pultosokat az Admin → Felhasználók oldalon lehet hozzárendelni; a pult eszközén mindenki a saját fiókjával lép be.
