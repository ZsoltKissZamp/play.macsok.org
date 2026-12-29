# MACSOK Play – teljes UI/UX audit és modernizációs terv

- **Alkalmazás:** https://play.macsok.org
- **Vizsgált forráskód:** `06fe9fc` (main ág)
- **Dátum:** 2026. december 28.
- **Állapot:** a terv 2026. december 28-án jóváhagyva. A P0 teendők, valamint a P1-1, P1-2, P1-3, P1-4, P1-5, P1-6, P1-8, P1-9, P1-10, P1-11, P1-12 és P1-13 elkészült, a többi még hátravan. A dokumentum elemző része az átalakítás előtti állapotot írja le.

## Hogyan olvasd ezt a dokumentumot

Minden megállapítás mellett szerepel, mire alapul:

| Jelölés | Jelentés |
|---|---|
| **[Megfigyelt]** | Ténylegesen megfigyelt probléma: a futó alkalmazásban láttam vagy megmértem. |
| **[Forráskód]** | Forráskódból következtetett probléma: a kódból következik, de futás közben nem próbáltam ki. |
| **[Feltételezés]** | Ellenőrzést igénylő feltételezés: valószínű, de felhasználókkal vagy adatokkal kell igazolni. |
| **[Javaslat]** | Tervezési javaslat: nem tény, hanem megoldási irány. |

A 4. és az 5. fejezet problémáinak azonosítója van (U1, N1…). A 14. fejezet teendőinek szintén (P0-1, P1-1…), és a többi fejezet ezekre hivatkozik.

### Mivel és hogyan vizsgáltam

- **Élő oldal:** csak vendégként, csak olvasva. Az élő szerver a `22a5f5e` verziót futtatta, ez egy committal régebbi a vizsgált kódnál.
- **Helyi példány:** a repó elkülönített másolata, tesztadatokkal. Böngészőből végigjártam a vendég, az új játékos, a visszatérő játékos, a sorban álló, a pultos, a szervező és az admin útját.
- **Eszköz:** Chromium, 390×844-es mobilnézet. Néhány admin oldalt 1366×800-ban, öt oldalt 320 px szélességben is megnéztem.
- **Akadálymentesség:** axe-ellenőrzés öt oldalon (WCAG 2.0–2.2 A/AA és bevált gyakorlatok), billentyűzetes próba, célméretek mérése. A színkontrasztokat mind a hat megjelenésre a kódban megadott színekből számoltam.

### Amit nem teszteltem

- Valódi telefont, iPhone-t és Safarit, valódi kamerát, valódi push értesítést.
- Google-belépést: a helyi példányon nincs beállítva.
- Az élő oldal belépés utáni részeit.
- Képernyőolvasót.
- A magyartól eltérő nyelveket és a világostól eltérő megjelenéseket nem jártam be. Ezekre a projektnek van saját tesztje (`tests/e2e/look.e2e.ts`), de azt most nem futtattam.
- A TV-nézetet (`ScreenPage.tsx`) és a visszajelzés oldalát (`Feedback.tsx`) csak a kódban, részben néztem át. Részletesen nem elemeztem a `Hours.tsx`, a `HoursExceptions.tsx`, a `UserDialog.tsx`, a `tableTypes.tsx`, az `OfficialBox.tsx`, az `own.tsx` és a `Photos.tsx` fájlt.
- **Valódi felhasználókkal nem készült vizsgálat, és használati statisztikát sem láttam.** Ami a gyakoriságról szól, az ezért feltételezés.

---

## 1. Vezetői összefoglaló

A MACSOK Play alapja jó. A visszatérő játékos két koppintással kér asztalt, a képernyők élőben frissülnek, a szövegek barátságosak, és egyik vizsgált oldal sem csúszik el vízszintesen, 320 px szélességben sem. **Nem új felületet kell építeni, hanem a meglévőt egyszerűsíteni és egységesíteni.**

A legnagyobb gondok nem esztétikaiak:

1. **Az új játékos zsákutcába fut.** A QR-kódtól 21 koppintás és 3 kitöltött mező után kapja meg, hogy előbb erősítse meg az e-mail-címét. A megerősítés után nincs út vissza az asztalhoz.
2. **A felület több helyen régi állapotot mutat.** A pultos jóváhagyása után a kezdőlap még 52 másodpercig azt írta, hogy a foglalás jóváhagyásra vár. Aki sorban áll, a kezdőlapon nem tudja meg, hogy ő jön, pedig csak 3 perce van foglalni.
3. **A helyszín oldala rossz helyen nyílik.** Játékosnak és pultosnak is a „Ki jön?” fül jön be először, az „Asztalok” csak a harmadik. A kezdőlap kártyája közben szabad asztalokat ígér.
4. **A kezelők túl sok mindent látnak egyszerre.** A helyszín-adminnak 13 füle van. Telefonon a fülsor 4,4 képernyő széles, és asztali gépen sem fér ki.
5. **A közös alapelemek hiányosak.** A felugró ablakokból kilép a billentyűzetes fókusz, a meccssorokat csak egérrel vagy érintéssel lehet megnyitni, a mezők kerete alig látszik.

**A javasolt irány:** az állapot mindig legyen friss és mindenhol látható, minden oldal azzal nyíljon, amiért a legtöbben jönnek, a napi munka pedig váljon el a ritka beállítástól. Minden meglévő funkció és üzleti szabály megmarad.

**Kezdés:** a négy P0 teendővel (14. fejezet). Kicsik, egymástól függetlenek, és a fő folyamat félrevezető pontjait szüntetik meg.

---

## 2. Az alkalmazás megértése

### 2.1 Mire való

**Bizonyított (README, PLAN.md, forráskód):** ingyenes rendszer csocsó- és más játékasztalok használatához. A játékos a helyszínen beolvassa az asztal QR-kódját, és asztalt kér. A pultos jóváhagyja, kiadja a labdát, és ekkor indul az idő. Erre épül a sorban állás, a játékok statisztikája, az események és a versenyek kezelése.

**A megoldott probléma:** ne kelljen szóban egyezkedni arról, ki jön és meddig játszik, a labda pedig ne tűnjön el.

### 2.2 Kik használják

| Szerep | Fő cél | Jellemző helyzet |
|---|---|---|
| Vendég | Megnézni, van-e szabad asztal, esemény | Telefon, első látogatás |
| Játékos | Asztalt foglalni, eredményt írni, jelentkezni | Telefon, a helyszínen, társaságban |
| Pultos | Kérést jóváhagyni, labdát visszavenni | Munka közben, sietve **[Feltételezés:** telefon vagy tablet**]** |
| Szervező | Eseményt és versenyt vezetni | Az eseményen, időnyomás alatt |
| Helyszín-admin | Beállítani a helyszínt | Ritkán, nyugodtabban |
| Admin | Minden helyszínt felügyelni | Ritkán |

### 2.3 Szabályok, amelyekhez a terv nem nyúl

Ezek a PLAN.md-ben rögzített döntések, és mind megmaradnak:

- Foglalni csak a helyszínen, az asztal QR-kódjával lehet. A „Jövök” jelzés nem foglal.
- A labda kiadása a jóváhagyás, és ekkor indul az idő.
- Foglalás előtt a játékos nyilatkozik az asztal állapotáról.
- Hosszabbítani csak a végén lehet, és csak akkor, ha senki nem áll sorban.
- Foglaláshoz megerősített e-mail-cím kell.
- A szabályzat pontjait egyenként kell elfogadni.
- A jegyen élő óra fut, hogy képernyőképpel ne lehessen visszaélni.
- A rejtett helyszín másoknak „nem található”.
- Az adminnak nincs külön pultos menüje.

### 2.4 Fő folyamatok és gyakoriságuk

| Folyamat | Gyakoriság **[Feltételezés]** | Ma |
|---|---|---|
| Foglalás visszatérőként | Nagyon gyakori | Jó: 2 koppintás |
| Kérés jóváhagyása, labda visszavétele | Nagyon gyakori | Működik, de sok a zaj körülötte |
| Szabad asztal megnézése | Gyakori | Rossz fülön nyílik |
| Sorban állás | Csúcsidőben gyakori | A sorra kerülés könnyen elkerüli a figyelmet |
| Első regisztráció | Mindenkinél egyszer | Hosszú, zsákutcával |
| Jelentkezés eseményre | Időszakos | A gomb a lap alján van |
| Versenyeredmény beírása | Eseményen nagyon gyakori | A szerkesztő jó, az odaút hosszú |
| Verseny létrehozása | Ritka | Minden részlet azonnal látszik |
| Helyszín beállítása | Ritka | A napi munkával keveredik |

### 2.5 Különleges helyzetek

| Helyzet | Mi történik ma |
|---|---|
| Első látogatás az élő oldalon | **[Megfigyelt]** A nyilvános lista üres: „Még nincs helyszín.” Fölötte a kártya asztal beolvasását kéri. Az oldal nem mondja el, mi ez és hol működik. |
| Visszatérő felhasználó | **[Megfigyelt]** A foglalás vagy verseny a fejlécben és a kezdőlapon elérhető. A sorban állás csak a kezdőlapon. |
| Hibás asztal- vagy helyszíncím | **[Megfigyelt]** Egyetlen piros üzenet, cím és továbblépés nélkül. |
| Ismeretlen webcím | **[Megfigyelt]** Szó nélkül a kezdőlapra visz (`App.tsx:195`). |
| Megszakadt kapcsolat | **[Forráskód]** Jó: a már betöltött adat és a félig kitöltött űrlap megmarad (`Location.tsx`). |
| Üres listák | **[Megfigyelt]** Egysoros szürke szöveg, következő lépés nélkül. |
| Zárt pult | **[Megfigyelt]** Az asztal oldala egyszerre írja, hogy „Zárva” és hogy „Addig foglalhatsz”. |
| 320 px széles képernyő | **[Megfigyelt]** Az öt vizsgált oldal egyike sem görgethető oldalra. |

---

## 3. Jelenlegi UI/UX erősségek

Ezeket meg kell őrizni, a megvalósítás egyik lépése sem ronthatja el őket.

1. **Kéttapos foglalás** a visszatérő játékosnak (`table/booking.tsx`). **[Megfigyelt]**
2. **Élő állapot az asztal oldalán.** A jóváhagyás 1,3 másodperc alatt megjelent a játékos jegyén. **[Megfigyelt]**
3. **Eredménybeírás számrácsból.** Három koppintás, és a vesztes pontszámából a győztesé kitöltődik (`ResultEditor.tsx`). **[Megfigyelt]**
4. **Kiemelt kártya a most fontos dologgal**, például a saját meccsel (`MyMatchCard.tsx`). **[Megfigyelt]**
5. **A nyitott fül a címben van** (`?tab=`), így megosztható, és a félig kitöltött űrlap fülváltáskor megmarad. **[Forráskód]**
6. **A vissza link** visszavisz oda, ahonnan a felhasználó jött (`BackLink`). **[Forráskód]**
7. **Hibák a mezőknél**, a szerverrel közös ellenőrzéssel. **[Forráskód]**
8. **Közvetlen, érthető magyar szövegek.** **[Megfigyelt]**
9. **Hat megjelenés és sötét mód** egységes színváltozókkal. A szövegek számolt kontrasztja mindenhol legalább 4,5:1. **[Forráskód]**
10. **Nincs vízszintes görgetés** egyik vizsgált oldalon sem. **[Megfigyelt]**
11. **Jó axe-eredmény.** Öt oldalon összesen két kisebb címsorhiba (hiányzó h1, kihagyott címsorszint). **[Megfigyelt]**
12. **Takarékos kód.** A kezelői oldalak csak annak töltődnek be, akinek kellenek. **[Forráskód]**

---

## 4. Kritikus UX-problémák

### U1. Az új játékos csak a végén tudja meg, hogy nem foglalhat **[Megfigyelt]**

- **Hol:** `/t/:qr`, `/register`, `/verify` – `TablePage.tsx`, `booking.tsx` (`BookFlow`), `Auth.tsx` (`VerifyPage`)
- **Mi történik:** a mért út a következő.
  1. QR-kód, majd az első látogatás értesítője
  2. Asztal oldala: „Lépj be a foglaláshoz”
  3. Belépés oldal, rajta egy kis „Regisztráció” link
  4. Űrlap: 3 mező és 3 jelölőnégyzet
  5. Szabályzat: 8 jelölőnégyzet
  6. Vissza az asztalhoz: állapotkérdés, majd időtartam
  7. **„Előbb erősítsd meg az e-mail-címed.”**
- **Mérték:** 21 koppintás és 3 mező az elutasításig.
- **Miért baj:** a játékos az asztal mellett áll, a társai várják. Az alkalmazás olyan kérdéseket tett fel neki, amelyekről már tudta, hogy hiábavalók. Egy általános sáv a lap tetején szól ugyan a megerősítésről, de a foglalás kérdései ettől függetlenül megjelennek. A megerősítő link után csak egy „Helyszínek” link van, az asztalt újra be kell olvasnia.

### U2. A felület régi állapotot mutat **[Megfigyelt]**

- **Hol:** kezdőlap és fejléc – `App.tsx:102`, `Home.tsx`
- **Mi történik:** a jóváhagyás után az asztal oldala 1,3 másodpercen belül frissült, a kezdőlap viszont 52 másodpercig a „jóváhagyásra vár a pultnál” szöveget mutatta.
- **Ok:** a felhasználó saját állapota (`/me`) csak 60 másodpercenként és a lapra visszatéréskor frissül.
- **Miért baj:** két oldal két különböző dolgot állít. Ilyenkor a játékos a pulthoz megy kérdezni.

### U3. A sorra kerülés láthatatlan az asztal oldalán kívül **[Megfigyelt]**

- **Hol:** kezdőlap, fejléc – `App.tsx:82–126`, `Home.tsx`, `table/queue.tsx`
- **Mi történik:** amikor az asztal felszabadult, a sorban álló kezdőlapja továbbra is ezt írta: „Sorban állsz: 1. vagy”. A fejlécnek a sorban álláshoz nincs gombja, mert a `myNow` csak foglalást, játékot és versenyt ismer.
- **Miért baj:** a felajánlás 3 percig él. Aki közben mást néz az alkalmazásban, elveszítheti a helyét. Push értesítés van, de csak annak, aki engedélyezte.
- **Kapcsolódó:** a sorban állás frissítés nélkül lejár (`queueTtlMin`, alapból 60 perc). A „Még itt vagyok” gomb hosszabbítja, de a felület ezt nem magyarázza el.

### U4. Befejezés után senki nem szól a labdáról **[Megfigyelt]**

- **Hol:** `/t/:qr` és a kezdőlap – `booking.tsx` (`MyBooking`), `App.tsx:224`
- **Mi történik:** a „Befejezem” után az asztal oldala azonnal újra a „Beállok a sorba” gombot kínálja. Sem itt, sem a kezdőlapon nem szerepel, hogy a labdát vissza kell vinni, pedig a pultnál még kintlévőként látszik.
- **Miért baj:** a figyelmeztetés csak a türelmi idő lejárta után jön, amikor a játékos már nem foglalhat. A büntetés megelőzi az emlékeztetőt.

### U5. A helyszín a legkevésbé hasznos fülön nyílik **[Megfigyelt]**

- **Hol:** `/l/:id` – `Location.tsx` (a `tabs` tömb sorrendje)
- **Mi történik:** a kezdőlap kártyája azt írja, „3/3 asztal szabad”, a kattintás mégis a „Ki jön?” fülre visz. Vendégnek ott csak egy belépési kérés van. A pultos is itt landol, pedig neki az „Asztalok” fül a munkahelye.
- **Megjegyzés:** a sorrend tudatos döntés, a kód megjegyzése is ezt írja. Az „Asztalok” előre hozását ezért jóvá kell hagyni.
- **Kapcsolódó:** az asztalkártyákon semmi nem mondja el, hogyan lehet foglalni. A felhasználó koppintana, de nem történik semmi.

### U6. A pultos munkája elveszik a ritkán használt elemek között **[Megfigyelt]**

- **Hol:** `/l/:id?tab=tables` – `bar/parts.tsx`, `location/staff.tsx`
- **Mi történik:**
  - Minden asztalkártyán állandóan ott a QR-kód, a „Nyomtatás” és az „Asztal zárolása”. Három asztal 1,6 képernyő.
  - A kérés kétszer jelenik meg: felül és az asztal kártyáján.
  - A két fejlécgombon csak ikon van. A pult bezárása közvetlenül a legtöbbet használt beolvasás mellett áll.
  - A „Labda visszaadva” mellett közvetlenül ott az „Elveszett”. A gombok kb. 30 px magasak.
- **Miért baj:** siető embernél az apró és egymáshoz közeli gomb téves koppintást okoz. Az „Elveszett” ráadásul a játékos nevéhez kerül. A megerősítő kérdés véd, de minden tévesztés időbe kerül.

### U7. 13 fül a helyszín-adminnak **[Megfigyelt]**

- **Hol:** `/l/:id` – `staff.tsx`, `admin/locationTabs.tsx`, `Tabs.tsx`
- **Mérték:** a fülsor 1608 px széles, telefonon ebből 366 px látszik. Asztali gépen 1068 px jut rá, ott sem fér ki. A görgetősáv rejtett, így nem látszik, hogy van még fül.
- **Miért baj:** aki nem tudja, hogy létezik például a „Nyitvatartás” fül, az nem találja meg. A „Funkciók” fül részben arra való, hogy más füleket elrejtsen. Ez a túl sok fül tünete.

### U8. A felugró ablakok nem viselkednek ablakként **[Megfigyelt]**

- **Hol:** `bar/dialogs.tsx`, `Scanner.tsx`, stílus: `pages.css:30`
- **Mi történik:** a kódbeírónál kipróbáltam, hogy az Esc nem zárja be, a Tab pedig kilép a mögötte lévő oldalra. A kód szerint a többi `.modal` ablak ugyanígy készült, és nevük sincs a képernyőolvasó számára. **[Forráskód]**
- **Emellett:** kb. 29 `confirm()`, 4 `prompt()` és 2 `alert()` hívás nyit böngészőablakot. Ezek nem az alkalmazás stílusában jelennek meg, és gombjaik nem mondják meg, mi fog történni. **[Forráskód]**

### U9. Egyes meccsek billentyűzettel nem nyithatók meg **[Megfigyelt]**

- **Hol:** `src/ui/tournament/matches.tsx` (`MatchRow`), `Bracket.tsx`
- **Mi történik:** a kattintható sorok egyszerű `<div>` elemek, billentyűzettel nem érhetők el.
- **Miért baj:** a szervező a listából így nem tud eredményt beírni. Ez a WCAG 2.1.1 (A szint) követelményét sérti.

### U10. Az eseményoldalon a jelentkezés a tények alatt van **[Megfigyelt]**

- **Hol:** `/e/:id` – `EventPage.tsx`, `signup.tsx`
- **Mi történik:** először az adatok jönnek, utána a jelentkezés, majd egy 180 px-es QR-kód és a „Plakát nyomtatása”. Ezt a résztvevő is látja a saját telefonján. A vendég gombján csak „Belépés” áll, a jelentkezés szó nélkül.

### U11. A versenyoldal háromszor mutatja ugyanazt **[Megfigyelt]**

- **Hol:** `/e/:id/t/:tid` – `TournamentPage.tsx`, `MyMatchCard.tsx`, `PlayQueue.tsx`
- **Mi történik:** a saját meccs szerepel a saját kártyán, a meccssorban és a meccsek között is. Négy játékosnál 1,7–1,9 képernyő az oldal. Az eseményoldalról indulva két oldalon át vezet az út az eredménybeíráshoz.

### U12. A zárt pult üzenetei ellentmondanak egymásnak **[Megfigyelt]**

- **Hol:** `/t/:qr` és `/l/:id?tab=tables` – `TablePage.tsx:72`, `i18n/hu.ts:299`
- **Mi történik:** zárt pultnál, közelgő eseménnyel az asztal oldala ezt írja: „17:00-tól esemény: Decemberi kupa. **Addig foglalhatsz.**”, alatta pedig: „**Zárva** – most nincs asztalhasználat”.
- **Ok:** az üzenet feltétele csak a zárolt asztalt zárja ki, a zárt pultot nem.

---

## 5. Navigációs problémák

| # | Probléma | Hol | Alap |
|---|---|---|---|
| N1 | Nincs állandó út a helyszínekhez és az eseményekhez. A kezdőlapra csak a felirat nélküli logó visz. | `App.tsx:111` | [Megfigyelt] |
| N2 | A fejléc első gombja változó nevű: „Foglalásom”, „Játékom”, „Versenyem”, „Eseményem”, „Most zajlik”. Ugyanazon a helyen mindig más van. | `App.tsx:92–117` | [Megfigyelt] |
| N3 | A fülsorok nem jelzik, hogy van még tartalom. Az admin kezdőlap 7 füle 938 px a látható 366 px helyett. | `Tabs.tsx`, `parts.css` | [Megfigyelt] |
| N4 | Oldalváltáskor a görgetés nem ugrik a lap tetejére. A versenyoldal aljáról a szabályzatra lépve az oldal 561 px-nél nyílt meg. | `App.tsx` (nincs görgetéskezelés) | [Megfigyelt] |
| N5 | Oldalváltás után a fókusz a `body` elemre kerül. A képernyőolvasó nem kap jelzést az új oldalról. | `App.tsx` | [Megfigyelt] |
| N6 | Minden oldal címe „MACSOK Play”. A böngésző előzményeiben és több nyitott lapnál nem különböztethetők meg. | nincs `document.title` a kódban | [Megfigyelt] |
| N7 | A nem található asztal és helyszín oldalán nincs cím és nincs továbblépés. | `TablePage.tsx`, `Location.tsx` | [Megfigyelt] |
| N8 | A „Regisztráció” csak kis link a belépés oldalon, holott a QR-kódtól érkezők egy része új. | `Auth.tsx:48` | [Megfigyelt] |
| N9 | A nyelvváltás belépve a Profil „Megjelenés” fülén van. Aki nem érti a nyelvet, nehezen találja meg. | `Profile.tsx` | [Megfigyelt] |
| N10 | Az adminnak a beolvasó kártya minden admin fül fölött ott marad, és telefonon a képernyő kb. harmadát elfoglalja. | `Home.tsx` | [Megfigyelt] |
| N11 | Az „Új helyszín” űrlapon a vissza link a lap alján van, máshol felül. | `NewLocation.tsx` | [Megfigyelt] |

**A közös ok:** a felület a szerepek szerint nőtt. Minden új lehetőség új fület kapott, a napi munka és a ritka beállítás ugyanarra a szintre került.

---

## 6. Felhasználói folyamatok elemzése

### 6.1 Új játékos: QR-kódtól a labdáig

| Ma **[Megfigyelt]** | Javasolt **[Javaslat]** |
|---|---|
| 1. QR-kód, értesítő bezárása | 1. QR-kód. Az értesítő nem takar, alul keskeny sáv |
| 2. „Lépj be a foglaláshoz” | 2. Két egyenrangú gomb: „Új vagyok, regisztrálok” és „Van fiókom” |
| 3. Belépés oldal, kis regisztrációs link | *kimarad* |
| 4. Űrlap, 3 jelölőnégyzet | 3. Űrlap, 3 jelölőnégyzet |
| 5. Szabályzat, 8 jelölőnégyzet | 4. Szabályzat, 8 jelölőnégyzet |
| 6. Állapotkérdés | *kimarad, amíg nincs megerősítve* |
| 7. Időtartam | *kimarad, amíg nincs megerősítve* |
| 8. Elutasítás | 5. „Már csak az e-mail-címedet erősítsd meg” – cím, újraküldés |
| 9. Megerősítés, „Helyszínek” link | 6. Megerősítés, „Vissza ide: Asztal 1” gomb |
| 10. QR-kód újra | *kimarad* |

**Becsült eredmény:** az első foglalásig kb. 5 felesleges koppintás marad el, és nincs elutasítás. A becslést a tesztelésnek igazolnia kell (16. fejezet).

**Eldöntve (kész):** a szabályzat elfogadása eddig kétszer szerepelt, a regisztrációnál és utána pontonként. A pontonkénti marad, a regisztrációnál már csak a felhasználási feltételeket, az adatkezelést és a korhatárt kell elfogadni.

### 6.2 Visszatérő játékos

A foglalás két koppintás, **ezen nem kell változtatni**. Ami körülötte javítható:

- „Szabad” címke, „Az asztal szabad” címsor és a kérdés egymás alatt háromszor mondja ugyanazt.
- A „Hibát látok” és a „⚠ Hibát jelzek” egyszerre látszik, és a különbség nem világos.
- Játék közben a letiltott hosszabbító gombok a foglalás nagy részében ott állnak, mert csak a vége előtt 10 perccel használhatók.
- A jegyen a legnagyobb szöveg a pontos idő, a hátralévő idő csak 18 px-es.

### 6.3 Sorban állás

**Ma:** beáll, vár, majd vagy épp az asztal oldalát nézi, vagy push értesítést kap, vagy lemarad.

**Javasolt:** az alkalmazás minden oldalán állapotsáv látszik.
- Várakozás közben: „Sorban állsz: 2. – Asztal 1”.
- Sorra kerüléskor: „**Te jössz!** Asztal 1 – még 2:41 [Foglalok]”.

### 6.4 Pultos

| Feladat | Ma | Javasolt |
|---|---|---|
| Megnyitás | „Ki jön?”, majd harmadik fül | Azonnal az „Asztalok” |
| Kérés jóváhagyása | Kétszer látszik | Egyszer, legfelül |
| Labda visszavétele | 30 px-es gomb az „Elveszett” mellett | 44 px-es gomb, az „Elveszett” a „⋯” menüben |
| Áttekintés | 1,6 képernyő 3 asztalhoz | Cél: 3 asztal egy képernyőn |
| Pult bezárása | Ikon a beolvasó mellett | Feliratos kapcsoló, a beolvasótól külön |

### 6.5 Esemény és verseny

- **Résztvevő:** esemény megnyitása → **jelentkezés a cím alatt** → a nap folyamán ugyanitt a saját meccse és az eredménybeírás.
- **Szervező:** saját eseménye ma az „Adatok” fülön nyílik. A verseny napján a „Résztvevők”, futó versenynél a „Játék” fül lenne hasznos.
- **Verseny létrehozása:** három lépés, a második és a harmadik 2,2–2,3 képernyő. A gombok csak a lap alján vannak, és a félkész verseny elhagyáskor elveszik. **[Forráskód]**

### 6.6 Helyszín beállítása

Az „Asztalok” fülön egyszerre van a pult munkája és a beállítás: „Részletek”, „Átnevezés”, „Kikapcsolás”, „Új QR-kód”. Három asztalnál **48 kezelőelem** van a lapon, ebből 30 kisebb 44 px-nél. **[Megfigyelt]** Az „Új QR-kód” az összes kiragasztott matricát érvényteleníti, ezért nem való a napi munka mellé.

---

## 7. Egyszerűsítési lehetőségek

### 7.1 Mit távolítsunk el

Funkció nem tűnik el, csak ismétlés.

| Mit | Hol | Miért jobb |
|---|---|---|
| A kérés második példányát az asztalkártyáról | `bar/parts.tsx` | Egy kérés egy helyen, nincs kétség, melyiket kell megnyomni |
| Az „Az asztal szabad” címsort a „Szabad” címke mellől | `queue.tsx` (`Status`) | Rögtön a teendő látszik |
| A „Sorban: 1” sort, ha én vagyok a sorban | `queue.tsx` | Egy szám marad, a saját helyem |
| A letiltott hosszabbító gombokat | `booking.tsx:142` | Helyettük egy mondat: „Hosszabbítani 18:20-tól tudsz” |

### 7.2 Mit vonjunk össze

| Mit | Hol | Miért jobb |
|---|---|---|
| 13 fület 4 fülbe és egy „Kezelés” oldalba | `staff.tsx`, `locationTabs.tsx` | Minden fül látszik, a beállítások névvel és leírással listázva |
| A saját meccset és az eredménybeírást egy kártyába az eseményoldalon | `EventPage.tsx` | Nem kell oldalt váltani |
| A foglalás, a játék, a verseny és a sor állapotát egy sávba | `App.tsx` | Egy hely, ahol a „most” látszik |
| A `.chip` két meghatározását | `parts.css:102`, `tournament.css:2` | Ugyanaz az elem mindenhol ugyanúgy néz ki |

### 7.3 Mit helyezzünk át

| Mit | Honnan → hová | Miért jobb |
|---|---|---|
| QR-kód, nyomtatás, zárolás | Asztalkártya → „⋯” menü | Ritkán kell, ne foglaljon helyet |
| Átnevezés, kikapcsolás, új QR-kód | „Asztalok” → Kezelés / Asztalok beállítása | A veszélyes művelet eltávolodik a napi munkától |
| Jelentkezés | Az adatok alól → a cím alá | Ez az oldal célja |
| Esemény QR-kódja és plakátja | Mindenkinek → „Megosztás” gomb mögé | A résztvevőnek nem kell |
| Nyelv | Profil / Megjelenés → a láblécben belépve is | Ott keresik, vendégként már most is ott van |

### 7.4 Mit automatizáljunk

| Mit | Hogyan | Miért jobb |
|---|---|---|
| Visszatérés az asztalhoz | A megerősítés oldala megjegyzi, honnan jött a játékos | Nem kell újra beolvasni |
| A megfelelő fül | A szervező az esemény állapota szerinti fülön kezd | Egy koppintással kevesebb, minden alkalommal |
| Versenybeállítás | Jó alapértékek, „Indítás ezekkel” gomb | A kezdő szervezőnek nem kell értenie mind a 8 formátumot |

### 7.5 Mit tegyünk egyértelműbbé

- „Belépés” → „Belépek és jelentkezem”, ha jelentkezésről van szó.
- „Még itt vagyok” mellé: „60 percig tartjuk a helyed. Koppints, ha tovább vársz.” A szám a helyszín beállításából jön.
- „Lokális játékos” → „Vendég játékos (fiók nélkül)”.
- A két hibajelző gomb helyett egy: foglalás előtt a „Hibát látok”, játék közben a „Hibát jelzek”.
- Befejezéskor: „Vidd vissza a labdát a pulthoz.”

### 7.6 Mit tegyünk gyorsabban elérhetővé

- Asztalok a helyszín oldalán: 1 koppintás helyett 0.
- Eredménybeírás az eseményoldalról: 2 oldal helyett 1.
- Regisztráció a QR-kódból: külön belépési oldal nélkül.
- Sorra kerülés: bármelyik oldalról egy koppintással.

### 7.7 Mit egyszerűsítsünk vizuálisan

- Kártyában kártya a játék részén (`GameCard.tsx`, `NewGame.tsx`): egy szint elég.
- Betűméret: a kb. 20 féle méret helyett 7.
- Napló telefonon: 5 oszlopos táblázat helyett kétsoros lista.
- A böngésző alapértelmezett `<fieldset>` kerete helyett egyszerű csoportcím.

---

## 8. Javasolt új UX-koncepció

### 8.1 Négy alapelv

1. **A „most” mindig látszik.** Ami a felhasználóval éppen történik, minden oldalon ugyanott van, és mindig friss.
2. **Minden oldal a leggyakoribb feladattal nyílik.** A többi egy koppintásra van.
3. **A napi munka és a beállítás külön helyen él.**
4. **Előbb szólunk, mint hogy elutasítanánk.** Ha valami úgysem sikerülhet, nem kérdezünk rá.

### 8.2 Új információs felépítés

```
Kezdőlap (helyszínek)          Események            Profil
 ├ [Most sáv, ha van teendő]    ├ Közelgő            ├ Adataim
 ├ Beolvasás                    ├ Saját              ├ Statisztikám + Ranglista
 ├ Helyszínek                   └ Korábbi            └ Megjelenés, értesítés, adatkezelés
 │   └ Helyszín
 │       ├ Asztalok   (alapértelmezett)
 │       ├ Ki jön?
 │       ├ Események
 │       └ Kezelés    (csak helyszín-admin és admin)
 │            ├ Napi:      Hibák, Napló, Látogatók, Kihasználtság
 │            └ Beállítás: Adatok, Nyitvatartás, Szabályok, Asztalok,
 │                         Képek, Munkatársak, Funkciók
 └ Ranglista (link)
```

A mostani címek (`?tab=hours`, `?tab=log`…) tovább működnek, és a Kezelés megfelelő részét nyitják. A szerepek jogai nem változnak: mindenki ugyanazokat a részeket éri el, mint ma.

### 8.3 Állapotsáv

A fejléc alatt, minden oldalon, csak ha van mit mutatni. Egyszerre egy, a legsürgősebb dolog látszik, a többit szám jelzi.

| Sürgősség | Állapot | Szöveg | Gomb |
|---|---|---|---|
| 1 | Felajánlott asztal | „Te jössz! Asztal 1 – még 2:41” | Foglalok |
| 2 | Kint lévő labda befejezés után | „Vidd vissza a labdát a pulthoz” | – |
| 3 | Hamarosan lejáró foglalás | „Asztal 1 – még 4 perc” | Megnyitom |
| 4 | Saját meccs a versenyen | „Te jössz: Asztal 2, ellenfél: Kati” | Megnyitom |
| 5 | Jóváhagyásra vár | „Mutasd a kódot a pultnál” | Kód |
| 6 | Futó foglalás, játék | „Asztal 1 – 18:30-ig” | Megnyitom |
| 7 | Sorban áll | „Sorban állsz: 2. – Asztal 1” | Megnyitom |

A sáv átveszi a fejléc változó nevű gombjának és a kezdőlap állapotkártyájának szerepét, tehát **nem negyedik jelzés a meglévők mellé**. Azon az oldalon, amelyre mutat, nem jelenik meg.

### 8.4 Fő navigáció: változatok

| Változat | Előny | Hátrány |
|---|---|---|
| **A. Alsó sáv telefonon** (Kezdőlap, Beolvasás, Események, Profil), asztali gépen ugyanez a fejlécben | Mindig látszik, hüvelykujjal elérhető, kiváltja a kezdőlap füleit | Kb. 56 px-t elvesz. Eltér a mostani, menü nélküli felfogástól |
| **B. Feliratos logó és két link a fejlécben** | Kis munka | Keskeny telefonon és hosszabb nyelveken szűkös |
| **C. Hamburger menü** | Bármennyi elem elfér | Elrejti a lényeget, plusz egy koppintás |

**Ajánlás: az A változat, két feltétellel.**
- Az állapotsáv előbb készül el. Az önmagában is hasznos, és akkor is megmarad, ha az alsó sáv elmarad.
- Az alsó sávot kattintható vázlaton ki kell próbálni (16. fejezet). Ha nem segít, a B változat marad.

Az alsó sáv nem jelenik meg a TV-nézeten és a plakáton. A leghosszabb feliratokat mind a 16 nyelven ellenőrizni kell 320 és 360 px-en.

### 8.5 Önellenőrzés a nagyobb változtatásokra

| Kérdés | Állapotsáv | Alsó navigáció | Kezelés oldal | Tömör pult | Regisztráció a QR-ból |
|---|---|---|---|---|---|
| Egyszerűbb? | Igen, 3 jelzés helyett 1 | Igen, ha a kezdőlap fülei megszűnnek | Igen, 13 helyett 4 fül | Igen | Igen |
| Kevesebb fejben tartandó? | Igen | Igen | Igen | Igen | Igen |
| Gyorsabb? | Igen, bárhonnan 1 koppintás | Események: igen. Más: hasonló | Beállítás: +1 koppintás, de nem kell keresni | Igen | Igen, kb. 5 koppintással |
| Új felhasználónak érthető? | Igen | Igen, megszokott minta | Igen, leírással | Igen, feliratokkal | Igen |
| Tapasztaltnak jó? | Igen | Újra kell tanulni | Eleinte szokatlan, a régi linkek élnek | A „⋯” menüt meg kell találni | Nem érinti |
| Minden funkció megmarad? | Igen | Igen | Igen | Igen | Igen |
| Új gond lehet? | Zavaró, ha mindig ott van → azon az oldalon rejtve | Kevesebb hely a tartalomnak | Ritka beállítás mélyebbre kerül | Elrejtett zárolás | Nincs ismert |
| Van egyszerűbb út? | Csak gyakoribb frissítés: kevés, mert a sort nem mutatja | B változat | Csak görgetésjelzés: a zsúfoltság marad | Csak a QR elrejtése: jó első lépés | Csak az üzenet előrehozása: ez a P0-1 |
| Megéri? | Igen | **Próba után dől el** | Igen | Igen | Igen |

---

## 9. Vizuális modernizációs terv

A mostani megjelenés letisztult és felismerhető. A cél a **nyugodtabb, egységesebb** felület, nem az új arculat.

### 9.1 Tipográfia

- **Ma:** kb. 20 különböző px-méret, 11 px-től 48 px-ig. **[Forráskód]**
- **Javaslat:** hét méret (11.2. fejezet), a legkisebb 13 px. A 11 és 12 px-es szövegek 13 px-re nőnek.
- A rendszerbetűtípus marad: gyors, és mind a 16 nyelvet tudja.
- Órákhoz, eredményekhez, táblázatokhoz egyforma széles számjegyek (`font-variant-numeric: tabular-nums`), hogy a visszaszámláló ne ugráljon.

### 9.2 Színek

- A hat megjelenés és a színváltozók maradnak.
- **Egyetlen új szín:** `--line-strong` a beviteli mezők keretéhez. A mostani keret kontrasztja 1,2–1,5:1, a WCAG 1.4.11 legalább 3:1-et kér. **[Forráskód, számolt]**
- A kiemelő szín csak a fő teendőé és az aktív elemé. A „mentés” típusú gombok egy képernyőn legfeljebb egyszer legyenek teli színűek.
- Állapotot soha ne csak szín jelezzen. Ez ma is így van, mert a címkéken szöveg áll.

### 9.3 Térköz és felület

- 4 px-es lépcső (4, 8, 12, 16, 24, 32) a mostani legalább 11-féle távolság helyett.
- Két lekerekítés: 8 px a kis elemeknek, 12 px a kártyáknak. Ma kilencféle van.
- Kártyában nincs kártya. A belső részeket vonal vagy térköz választja el.

### 9.4 Interakciók

| Állapot | Ma | Javaslat |
|---|---|---|
| Rámutatás | A `.btn` gomboknak nincs | Enyhe háttérváltás |
| Fókusz | Gombokon a böngésző 1 px-es kerete | 2 px-es kiemelő keret, 2 px távolsággal, mindenen |
| Betöltés | „Betöltés…” szöveg | 300 ms után halvány váz a várható tartalom helyén |
| Művelet közben | Letiltott gomb | Letiltott gomb változatlan szélességben, „Mentés…” felirattal |
| Siker | Eseti „Mentve.” | Közös, 4 másodperces értesítés alul, `role="status"` |
| Hiba | `ErrorBox` | Marad, a hibás elem közelében |

### 9.5 Mit ne tegyünk

- Ne legyen oldalátmenet-animáció, színátmenet és díszítő illusztráció.
- Mozgás csak visszajelzésre, legfeljebb 200 ms-ig, és `prefers-reduced-motion` esetén kikapcsolva.
- Ne kerüljön be UI-keretrendszer. A mostani egyszerű CSS elég.

---

## 10. Oldalankénti újratervezési javaslatok

Minden oldal ugyanazt a tíz pontot követi. A jelenlegi állapotról szóló pontok **[Megfigyelt]** adatok, ha nincs más jelölve. Az új elrendezés, az interakciók, a vizuális és a mobil pontok **[Javaslat]** jellegűek, a várható előny becslés.

### 10.1 Kezdőlap – `/` (`Home.tsx`)

1. **Cél:** gyorsan asztalhoz vagy a futó dolgomhoz jutni.
2. **Most:** állapotkártya (ha van), beolvasó kártya, fülek (Helyszínek, Események, Ranglista, adminnak további négy), lista, saját helyszín ajánlása.
3. **UX-problémák:** elavulhat az állapot (U2). Az üres lista nem mond semmit az új látogatónak. Nincs h1.
4. **Felesleges bonyolultság:** a „Saját helyszín létrehozása” hosszú szövege minden játékosnál a lista alatt áll.
5. **Navigáció:** adminnál a beolvasó kártya minden fül fölött ott van (N10).
6. **Új elrendezés:**
   ```
   [ Állapotsáv, ha van ]
   Helyszínek                          (h1)
   [ ▣ QR-kód beolvasása           ]   teljes széles fő gomb, alatta egy sor magyarázat
   ┌ Teszt Klub            2 szabad ┐
   │ Cím · nyitva 22:00-ig          │  → a helyszín Asztalok füle
   └────────────────────────────────┘
   Ranglista →
   Saját helyszíned van? Hozd létre →  egy sor, link
   ```
   Üres listánál: „Itt jelennek meg a nyilvános helyszínek. Ha asztalnál állsz, olvasd be a QR-kódját.” Alatta két link: Események, Saját helyszín létrehozása.
7. **Interakciók:** az egész kártya link. A beolvasó közös ablakban nyílik.
8. **Vizuális:** egyetlen teli színű gomb. A szabad asztalok száma a legerősebb adat a kártyán.
9. **Mobil:** a beolvasó gomb és az első helyszín görgetés nélkül látszik.
10. **Várható előny:** az admin visszakapja a képernyő harmadát, az új látogató érti, hol van.

### 10.2 Helyszín, játékosként – `/l/:id` (`Location.tsx`)

1. **Cél:** megtudni, van-e szabad asztal, ki lesz ott, mi lesz ott.
2. **Most:** név, cím, képek, fülek: Ki jön?, Események, Asztalok.
3. **UX-problémák:** rossz fülön nyílik (U5). Az asztalkártya zsákutca.
4. **Felesleges bonyolultság:** a nyitvatartás és a ranglista az asztalok alatt, elrejtve.
5. **Navigáció:** a kezdőlap ígérete („3/3 szabad”) és a megnyíló tartalom nem egyezik.
6. **Új elrendezés:** a név alatt egy sor: „Nyitva 22:00-ig · 2 szabad asztal”. Fülek: **Asztalok**, Ki jön?, Események. Az asztalok fölött egy sor: „Foglalni a helyszínen, az asztal QR-kódjával tudsz.” és egy „Beolvasás” gomb. Az asztalok sorokban: név, sport, állapot, várható szabadulás, sor hossza.
7. **Interakciók:** a sor nem link, és nem is látszik annak. A QR-kód azonosítója **nem kerülhet** a nyilvános oldalra, mert távoli foglalást tenne lehetővé. A „Jövök” űrlap a gombjára nyílik ki.
8. **Vizuális:** kártyarács helyett tömör lista, ha az asztalnak nincs képe.
9. **Mobil:** 5–6 asztal fér egy képernyőre.
10. **Várható előny:** a leggyakoribb kérdésre koppintás nélkül megvan a válasz.

**Alternatíva:** a „Ki jön?” marad az első, és az asztalok összefoglalója fölé kerül. Akkor érdemes ezt választani, ha a helyszínek életében a közösségi rész fontosabb. Ezt a használati adatok döntik el.

### 10.3 Asztal – `/t/:qr` (`TablePage.tsx`, `booking.tsx`, `queue.tsx`, `game/*`)

1. **Cél:** foglalni, játszani, visszaadni.
2. **Most:** állapot szerint más-más kártya, alatta hibajelzés, foglalás közben játék is.
3. **UX-problémák:** U1, U3, U4, U12. A hátralévő idő kicsi.
4. **Felesleges bonyolultság:** ismételt állapot, két hibajelző gomb, letiltott hosszabbítás. Egy fiók nélküli játékossal futó játéknál 25 kezelőelem és 2 képernyő.
5. **Navigáció:** befejezés után a játékos ugyanazt látja, mint egy idegen.
6. **Új elrendezés, állapotonként:**
   - **Vendég:** „Asztal 1 – Szabad”, majd „Új vagyok, regisztrálok” és „Van fiókom”.
   - **Nem megerősített:** „Már csak egy lépés: erősítsd meg az e-mail-címed”, a cím, „Újraküldés”, „Megerősítettem”. A foglalási kérdések nem látszanak.
   - **Szabad:** rögtön „Rendben van az asztal?”, majd az időtartam. Változatlanul két koppintás.
   - **Jóváhagyásra vár:** nagy QR-kód és a négyjegyű kód, élő óra.
   - **Játék közben:** nagy „Még 24 perc”, alatta kisebb, másodpercre pontos élő óra. Hosszabbítás helyén szöveg, amíg nem használható.
   - **Befejezve, labda kint:** „Köszönjük! Vidd vissza a labdát a pulthoz.” Eltűnik, amikor a pultos visszavette.
   - **Sorban áll:** „2. vagy a sorban”, magyarázat a helymegtartásról, „Még itt vagyok”, „Kiállok”.
   - **Zárva:** csak a zárás és a következő nyitás. „Addig foglalhatsz” nélkül.
7. **Interakciók:** a „Befejezem” megerősítése saját ablakban, benne a labda visszavitelével.
8. **Vizuális:** állapotonként egy kártya és egy fő gomb. A „Statisztikás játék” összecsukott sor, amíg meg nem nyitják.
9. **Mobil:** a fő gomb minden állapotban görgetés nélkül látszik.
10. **Várható előny:** nincs hiábavaló kérdés, és kevesebb labda marad kint.

### 10.4 Belépés, regisztráció, megerősítés – `/login`, `/register`, `/verify` (`Auth.tsx`)

1. **Cél:** a lehető leggyorsabban vissza ahhoz, amit a felhasználó csinálni akart.
2. **Most:** a belépés az első, a regisztráció kis link.
3. **UX-problémák:** U1, N8.
4. **Felesleges bonyolultság:** két képernyőváltás az űrlapig.
5. **Navigáció:** a megerősítés után elveszik az eredeti cél.
6. **Új elrendezés:** felül váltó: „Belépés | Regisztráció”, a hívó oldal választja ki, melyik nyílik. Fölötte egy sor cél: „Asztal 1 foglalásához”. A megerősítés oldalán: „Kész! [Vissza ide: Asztal 1]”.
7. **Interakciók:** váltáskor az e-mail-cím megmarad. A cél a böngészőben tárolódik. Ha a levelet más eszközön nyitják meg, a mostani link jelenik meg.
8. **Vizuális:** a jelölőnégyzetek nagyobbak, a szövegük is koppintható.
9. **Mobil:** a megfelelő billentyűzet és automatikus kitöltés megőrzendő.
10. **Várható előny:** kevesebb félbehagyott regisztráció. **[Feltételezés:** a mai arányt a regisztrációk admin fülének adataiból meg kell nézni.**]**

### 10.5 Pult – `/l/:id?tab=tables`, pultosként (`bar/parts.tsx`, `bar/dialogs.tsx`, `staff.tsx`)

1. **Cél:** kérést jóváhagyni, labdát visszavenni, átlátni az asztalokat.
2. **Most:** ikonos beolvasó és bezáró gomb, fülek, kérések, nagy asztalkártyák.
3. **UX-problémák:** U6, U8.
4. **Felesleges bonyolultság:** állandó QR-kód és nyomtatás minden kártyán, kettőzött kérés.
5. **Navigáció:** a munkafül a harmadik.
6. **Új elrendezés:**
   ```
   Teszt Klub                    Pult nyitva [●—]
   [ ▣ Kód beolvasása ]   [ Kód beírása ]

   Teendő (2)
   ┌ Asztal 2 · Kati · 60 perc     [Jóváhagyom] ┐
   │ Labda · Játékos · kint 12 perce [Visszaadta] ┘

   Asztalok
   Asztal 1   Foglalt 18:30-ig · Sorban 1       ⋯
   Asztal 2   Szabad                            ⋯
   Asztal 3   17:00-tól esemény                 ⋯
   ```
   A „⋯” menü tartalma: zárolás, QR-kód megjelenítése és nyomtatása. A labda sorának saját „⋯” menüjében: „Elveszett”.
7. **Interakciók:** a jóváhagyás továbbra is a játékos kódjához kötött. A bezárás megerősítést kér, és megmondja, hány foglalás fut.
8. **Vizuális:** a „Teendő” rész kiemelt, az asztalok semlegesek. Üres teendőnél: „Nincs várakozó kérés.”
9. **Mobil:** minden gomb legalább 44 px, a teendők görgetés nélkül látszanak. Tableten két hasáb.
10. **Várható előny:** három asztal és a teendők egy képernyőn, kevesebb téves koppintás.

### 10.6 Kezelés – `/l/:id?tab=manage` (`admin/locationTabs.tsx`, `Features.tsx`, `logs.tsx`, `Usage.tsx`)

1. **Cél:** ritka beállítást gyorsan megtalálni.
2. **Most:** tíz külön fül az asztalok és az események mellett.
3. **UX-problémák:** U7. A napló telefonon szó közben törik („As|zta|l 1”), 13 sor 2,2 képernyő.
4. **Felesleges bonyolultság:** a „Funkciók” fül más füleket rejt el.
5. **Navigáció:** nem látszik, hogy van még fül.
6. **Új elrendezés:** listaoldal két csoporttal, soronként név és rövid leírás:
   - *Napi:* Hibák (2 nyitott), Napló, Látogatók, Kihasználtság.
   - *Beállítás:* Adatok, Nyitvatartás, Szabályok, Asztalok beállítása, Képek, Munkatársak, Funkciók.

   Széles képernyőn bal oldali lista, jobbra a választott rész. Telefonon külön nézet, vissza gombbal.
7. **Interakciók:** az „Új QR-kód” ablaka kimondja: „A kiragasztott matrica többé nem működik.” Mentetlen változásnál kilépés előtt kérdés.
8. **Vizuális:** minden űrlap alján egyforma „Mentés”. A veszélyes részek külön, legalul.
9. **Mobil:** a napló kétsoros listaelem: „16:03 · Asztal 1 – Foglalás vége”, alatta „Játékos”. A szűrők egy „Szűrés” gomb mögött.
10. **Várható előny:** 4 fül a 13 helyett, mind látszik telefonon is.

**Alternatíva:** a fülek maradnak, a végükre „Továbbiak” menü kerül. Kevesebb munka, de a beállítások leírás nélkül, elrejtve maradnak.

### 10.7 Eseménylista – `/?tab=events`, `/my-events`, a helyszín Események füle (`event/lists.tsx`)

1. **Cél:** megtalálni, mire menjek, vagy hol tart az enyém.
2. **Most:** közelgő és korábbi lista, külön saját oldal.
3. **UX-problémák:** futó versenynél ugyanaz az esemény verseny- és eseménykártyaként is megjelenik.
4. **Felesleges bonyolultság:** a „Most zajlik” foglalást, játékot és versenyt kever.
5. **Navigáció:** a saját események csak a változó nevű gombról érhetők el.
6. **Új elrendezés:** egy Események oldal, fölül szűrő: „Közelgő | Saját | Korábbi”. A futó verseny az esemény kártyáján egy sor.
7. **Interakciók:** a jelentkezett eseményen „Jelentkeztél” címke.
8. **Vizuális:** a dátum a kártya bal szélén, hogy a lista időben átfutható legyen.
9. **Mobil:** kártyánként legfeljebb 3 sor.
10. **Várható előny:** egy hely három helyett, ismétlés nélkül.

### 10.8 Esemény – `/e/:id` (`EventPage.tsx`, `signup.tsx`, `organizer.tsx`)

1. **Cél:** játékosnak jelentkezni, szervezőnek lebonyolítani.
2. **Most:** adatok, jelentkezés, QR-kód, plakát. Szervezőnek öt fül.
3. **UX-problémák:** U10. A „Visszalépek” bejelentkezés után is ott van. A „Törlés” az „itt van” kapcsoló mellett áll.
4. **Felesleges bonyolultság:** a QR-kód és a plakát minden résztvevőnek látszik.
5. **Navigáció:** a szervező mindig az „Adatok” fülön kezd, és az öt fül nem fér ki telefonon.
6. **Új elrendezés:** cím, időpont és hely, **jelentkezés**, utána a részletek. Futó versenynél a jelentkezés helyén a saját meccs és az „Eredmény beírása”. Szervezőnek négy fül: Résztvevők, Játék, Adatok, Kezelés, a „Szerkesztés” a Kezelés része.
7. **Interakciók:** az esemény előtt a Résztvevők, futó versenynél a Játék fül nyílik meg. A résztvevő törlése „⋯” menüben, megerősítéssel. „Megosztás” gomb: link, QR-kód, plakát.
8. **Vizuális:** a betelt vagy lezárt jelentkezés a gomb helyén szövegként.
9. **Mobil:** ha a jelentkezés gombja kigörög, a lap alján rögzített gomb veszi át.
10. **Várható előny:** a jelentkezés görgetés nélkül elérhető.

### 10.9 Verseny – `/e/:id/t/:tid` (`TournamentPage.tsx`, `src/ui/tournament/*`)

1. **Cél:** tudni, ki hol játszik, beírni az eredményt, látni az állást.
2. **Most:** saját meccs, szünetkérés, meccssor, meccsek, tabella egymás alatt.
3. **UX-problémák:** U9, U11.
4. **Felesleges bonyolultság:** ugyanaz a meccs háromszor.
5. **Navigáció:** az állás a lap alján van.
6. **Új elrendezés:** a saját meccs kártyája felül, benne a „Szünetet kérek” kis gombként. Alatta váltó: „Meccsek | Állás”, kieséses versenynél „Meccsek | Ágrajz”. A meccsek három csoportban: Most, Következik, Lejátszott (összecsukva). A saját meccs a listában csak jelölést kap.
7. **Interakciók:** a meccssor valódi gomb. A szerkesztő telefonon marad alulról nyíló lap, de közös `Dialog` lesz.
8. **Vizuális:** az eredmények egyforma széles számjegyekkel.
9. **Mobil:** cél a legfeljebb 1 képernyő négy játékosnál.
10. **Várható előny:** kevesebb görgetés, és billentyűzettel is vezethető verseny.

### 10.10 Verseny létrehozása – `/e/:id/tournament/new` (`TournamentWizardPage.tsx`)

1. **Cél:** gyorsan elindítani egy jól működő versenyt.
2. **Most:** három lépés, 1 + 2,2 + 2,3 képernyő.
3. **UX-problémák:** a kezdő szervezőnek 8 formátum közül kell választania. A félkész verseny elhagyáskor elveszik. **[Forráskód]**
4. **Felesleges bonyolultság:** minden szabály egyszerre látszik, a ritka is.
5. **Navigáció:** a „Tovább” és az „Indítás” csak a lap alján van.
6. **Új elrendezés:** a játékosok kiválasztása után egy összefoglaló: „8 játékos, 2 asztal → Svájci, 5 kör, kb. 2 óra”. Két gomb: „Indítás ezekkel” és „Módosítom”. A módosítás a mostani lépéseket nyitja, a ritka szabályok „További beállítások” alatt.
7. **Interakciók:** az állapot a böngészőben mentődik, visszatéréskor folytatható.
8. **Vizuális:** formátumonként név és egy sor, a leírás a kiválasztottnál nyílik ki.
9. **Mobil:** a „Tovább” alul rögzítve.
10. **Várható előny:** az alapeset 3 lépés helyett 2.

Az ajánlott formátum kiválasztásának szabályát a szervezőkkel kell egyeztetni. A meglévő idő- és körbecslésre épülhet.

### 10.11 Profil és statisztika – `/profile`, `/me/stats` (`Profile.tsx`, `Stats.tsx`)

1. **Cél:** saját eredmények, ritkábban beállítások.
2. **Most:** három fül. Az elsőn fotó, név, ranglista, e-mail, push, statisztika, összesen 2,1 képernyő.
3. **UX-problémák:** a legérdekesebb rész, a statisztika van legalul.
4. **Felesleges bonyolultság:** „Profil” fül a „Profil” oldalon.
5. **Navigáció:** a nyelv a „Megjelenés” alatt (N9).
6. **Új elrendezés:** fejléc képpel és névvel. Fülek: **Eredményeim** (statisztika, ranglista), **Beállítások** (név, értesítések, nyelv, megjelenés), **Adataim** (jelszó, letöltés, törlés – a mostani tartalommal).
7. **Interakciók:** a kapcsolók azonnal mentenek, és értesítés jelzi.
8. **Vizuális:** új felhasználónak nullák helyett: „Az első statisztikás játékod után itt látod az eredményeidet.”
9. **Mobil:** a lényeg egy képernyőn.
10. **Várható előny:** ok a visszatérésre, és kiszámítható helyen lévő beállítások.

### 10.12 Admin – `/?tab=users|feedback|types|signups` és `/new-location` (`admin/*`)

1. **Cél:** ritka felügyeleti feladatok.
2. **Most:** a kezdőlap további négy füle, 938 px széles fülsorral.
3. **UX-problémák:** az új helyszín űrlapja mind a 7 sportot léptetővel sorolja fel, összesen 32 kezelőelem.
4. **Felesleges bonyolultság:** játékos- és adminfeladatok egy oldalon.
5. **Navigáció:** N3, N10, N11.
6. **Új elrendezés:** egyetlen „Admin” bejárat a Profil oldalról és asztali gépen a fejlécből, a 10.6-hoz hasonló listával. A régi címek átirányítanak. Az új helyszínnél a csocsó látszik, a többi sport „Más sport hozzáadása” alatt.
7. **Interakciók:** a felhasználó ablaka (`UserDialog`) a mintája a közös ablaknak.
8. **Vizuális:** ugyanaz a listaelem, mint a Kezelésben.
9. **Mobil:** listanézet, táblázat nélkül.
10. **Várható előny:** az admin kezdőlapja ugyanolyan tiszta, mint a játékosé.

**Ellenőrizendő döntés:** a PLAN.md szerint az adminnak nincs külön pultos menüje. Ez továbbra is így marad, az „Admin” bejárat csak a mai admin füleket gyűjti össze.

### 10.13 Szabályzat, jogi oldalak, visszajelzés, hibaoldalak

| Oldal | Cél és mai állapot | Probléma | Javaslat, mobil és előny |
|---|---|---|---|
| `/rules` (`Rules.tsx`) | Szabályok elfogadása, 8 jelölőnégyzet | Nem látszik, mennyi van hátra | „5/8 elfogadva” számláló az alul rögzített gombon. Pontonkénti elfogadás marad |
| `/terms`, `/privacy` (`Legal.tsx`) | Hosszú jogi szöveg | Nem vizsgáltam a tartalmát | Csak a közös címsor- és görgetésjavítás |
| `/feedback` (`Feedback.tsx`) | Hibajelentés képpel | **[Forráskód]** A köszönő nézetből vissza link csak akkor van, ha ismert az előző oldal | Mindig legyen „Vissza a kezdőlapra” |
| Nem található oldal (új) | Ma piros sáv vagy néma átirányítás | N7 | Cím, egy mondat ok, két gomb: Beolvasás, Kezdőlap. A rejtett helyszínről ne áruljon el többet, mint ma |
| `/e/:id/tv` (`ScreenPage.tsx`) | Kivetítő | Futás közben nem vizsgáltam | Nem módosul, a 9. szakaszban külön ellenőrizendő |

---

## 11. Egységes design system

A meglévő színváltozókra (`themes.css`) épül. Új könyvtár nem kell. **[Javaslat]**

### 11.1 Színek

Minden mostani változó marad. Az egyetlen új a mezők erősebb kerete. Az értékek a kártya, a mező és az oldal hátterén is legalább 3,2:1 kontrasztot adnak (számolt).

| Megjelenés | `--line` ma | `--line-strong` új |
|---|---|---|
| light | 1,28:1 a kártyán | `#818984` |
| dark | 1,35:1 | `#6e7873` |
| garlando | 1,27:1 | `#858a97` |
| tornado | 1,45:1 | `#8b8e93` |
| leonhart | 1,42:1 | `#688879` |
| bonzini | 1,51:1 | `#907e6e` |

Használat: `--accent` a fő teendő, `--ok` a kész és szabad, `--warn` a figyelmet kérő, `--danger` a hiba és a végleges művelet, `--offer` a felajánlás, `--neutral` a zárt.

### 11.2 Betűméretek

| Token | Méret / sormagasság | Mire |
|---|---|---|
| `--fs-xs` | 13 / 18 px | Címke, segédszöveg |
| `--fs-sm` | 14 / 20 px | Másodlagos szöveg, sűrű lista |
| `--fs-md` | 16 / 24 px | Alapszöveg, mező, gomb |
| `--fs-lg` | 18 / 24 px | Kártyacím, nagy gomb |
| `--fs-xl` | 22 / 28 px | Oldalcím telefonon |
| `--fs-2xl` | 26 / 32 px | Oldalcím széles képernyőn |
| `--fs-display` | 44 / 48 px | Hátralévő idő, eredmény, kód |

A TV-nézet (`screen.css`) saját, nagyobb méretei maradnak. A tokeneket `rem`-ben kell megadni, hogy a böngésző betűnagyítása érvényesüljön.

### 11.3 Térköz, lekerekítés, árnyék, méret

| Csoport | Tokenek |
|---|---|
| Térköz | `--sp-1` 4 · `--sp-2` 8 · `--sp-3` 12 · `--sp-4` 16 · `--sp-6` 24 · `--sp-8` 32 px |
| Lekerekítés | `--radius-s` 8 px (gomb, mező) · `--radius` 12 px (kártya, ablak) · `--radius-full` (címke, chip) |
| Árnyék | `--shadow` (kártya, a mostani) · `--shadow-pop` (menü, ablak, értesítés) |
| Magasság | `--h-control` 44 px · `--h-big` 56 px · `--h-dense` 36 px (csak egérrel használt sűrű nézetben) |

### 11.4 Gombok

| Változat | Mire | Szabály |
|---|---|---|
| `primary` | A fő teendő | Kártyánként legfeljebb egy |
| `secondary` | Minden más művelet | Keretes, ez az alap |
| `ghost` | Mégse, bezárás | Végleges vagy veszélyes műveletre soha |
| `danger` | Végleges művelet | Csak a megerősítő ablakban teli |
| `icon` | Beolvasás, menü | Mindig névvel, 44×44 px |

Méretek: `md` (44 px), `big` (56 px), `dense` (36 px). A mostani több mint 33 osztálykombináció ezekre képezhető le.

### 11.5 Űrlapok

- Felirat felül, mező, segédszöveg vagy hiba alul. Minden űrlapon azonos betűvastagság.
- A mező 44 px magas, 16 px-es szöveggel. Így az iPhone nem nagyít rá.
- Egy választás kevés lehetőségből: szegmensváltó. Több választás: chip. Azonnali be/ki: kapcsoló. Elfogadás: jelölőnégyzet.
- Jelölőnégyzet 24×24 px, a felirata is koppintható.
- „Mentés” mindig ugyanott, az űrlap alján, `primary`.

### 11.6 Navigáció, kártyák, listák

- Fülsor: legfeljebb 4–5 fül. Ha nem fér ki, a szélén elhalványulás jelzi a folytatást, és az aktív fül látható helyre görög.
- Alsó sáv: 56 px és a készülék alsó biztonsági sávja, ikon és felirat együtt.
- Kártya: 16 px belső térköz, benne nincs másik kártya.
- Listaelem: cím, egy sor kiegészítés, jobbra állapot vagy művelet.

### 11.7 Ablakok, menük, értesítések

- **`Dialog`**: natív `<dialog>` elem, ahogy a `UserDialog.tsx` már most használja. Névvel, Esc-kel zárható, a fókusz benne marad, majd visszakerül a megnyitó gombra. Telefonon alulról nyíló lap.
- **`ConfirmDialog`**: a kérdés a cím, a gomb a műveletet nevezi meg („Törlöm”), nem „OK”.
- **`Menu`**: a „⋯” gomb mögött, nyilakkal bejárható.
- **`Toast`**: siker és visszavonás, `role="status"`. Hibát nem ír ki, az a helyén marad.
- **Súgószöveg:** csak kiegészítés lehet, fontos tudnivaló nem kerülhet bele, mert érintésre nem jelenik meg.

### 11.8 Táblázatok, állapotok, ikonok

- Táblázat csak összehasonlítható számokhoz (tabella, statisztika). Események, napló: lista.
- Állapotcímke: szín és szöveg együtt, a mostani `StateBadge`.
- Ikonok: kb. 20 darab saját SVG `currentColor` színnel. Ma emojik és írásjelek töltik be ezt a szerepet (🖨 ▣ ⏻ 🔒), amelyek készülékenként máshogy néznek ki. A sportok emojija maradhat, mert az admin is választhat ilyet.

### 11.9 Töréspontok és állapotok

- Ma: 420, 480, 520, 640, 720, 980, 1000 px. Javasolt: **520** (telefon), **720** (tablet), **1000** (asztali). CSS-változó nem használható a töréspontban, ezért megjegyzésben kell rögzíteni.
- Minden vezérlőnek hat állapota van: alap, rámutatás, lenyomás, fókusz, letiltva, folyamatban.
- Letiltott gomb mellett mindig szöveg mondja meg, miért nem használható.

---

## 12. Mobilos UX-fejlesztések

| Terület | Ma | Javaslat | Teendő |
|---|---|---|---|
| Fő teendő | Eseményen a tények alatt, varázslóban a lap alján | Rögzített alsó gomb | P1-11, P2-6 |
| Fülsorok | Akár 1608 px, jelzés nélkül | Legfeljebb 4–5 fül, elhalványuló szél | P1-6 |
| Érintési méret | `btn-sm` kb. 30 px, natív jelölőnégyzet 13 px | 44 px gombok, 24 px jelölőnégyzet koppintható felirattal | P1-13 |
| Pult | 1,6 képernyő 3 asztalhoz | Egy képernyő | P1-4 |
| Napló | 5 oszlop, szó közbeni törés | Kétsoros lista | P2-5 |
| Hüvelykujj | A navigáció felül van | Alsó sáv, próba után | P1-7 |
| Állapot | Oldalanként más helyen | Egy sáv mindenhol | P0-3 |
| Ablakok | Középen, a billentyűzet takarhatja **[Feltételezés]** | Alulról nyíló lap | P1-8 |

**Valódi eszközön kell ellenőrizni:** az alsó sáv és az iPhone kezdősávja, a kamera engedélykérése, a telepített alkalmazás nézete, a képernyő-billentyűzet viselkedése az eredménylapon.

---

## 13. Akadálymentességi javaslatok

Cél: WCAG 2.2 AA. Az automatikus ellenőrzés jó eredményt adott, a hiányok többségét az ilyen eszközök nem találják meg.

| Követelmény | Állapot | Hol | Alap | Teendő |
|---|---|---|---|---|
| 1.3.1 Szerkezet | Kezdőlapon nincs h1, a helyszínen kimarad egy címsorszint (axe) | `Home.tsx`, `Location.tsx` | [Megfigyelt] | P1-10 |
| 1.4.11 Nem szöveges kontraszt | A mezők kerete 1,2–1,5:1, legalább 3:1 kell | `themes.css`, `base.css:52` | [Forráskód] | P1-13 |
| 2.1.1 Billentyűzet | A meccssorok nem érhetők el | `matches.tsx`, `Bracket.tsx` | [Megfigyelt] | P1-9 |
| 2.4.2 Oldalcím | Mindenhol ugyanaz | `App.tsx` | [Megfigyelt] | P1-10 |
| 2.4.3 Fókuszsorrend | Kilép az ablakból, oldalváltáskor elvész | `dialogs.tsx`, `App.tsx` | [Megfigyelt] | P1-8, P1-10 |
| 2.4.7 Látható fókusz | Gombokon csak a böngésző 1 px-es kerete | `base.css` | [Megfigyelt] | P1-13 |
| 2.5.8 Célméret (24 px) | Láblécben 16 px, a helyszín linkje 15 px, jelölőnégyzet 13 px magas | `base.css`, több oldal | [Megfigyelt] A térköz miatt egy részük megfelelhet, egyenként ellenőrizendő | P1-13 |
| 4.1.2 Név, szerep | Az ablakoknak nincs nevük | `dialogs.tsx`, `Scanner.tsx` | [Forráskód] | P1-8 |
| 4.1.3 Állapotüzenet | A jóváhagyást, a sorra kerülést nem jelzi a képernyőolvasónak | `TablePage.tsx`, `queue.tsx` | [Forráskód] | P0-3 |

**A visszaszámlálót nem szabad másodpercenként felolvastatni.** Elég a fontos váltásoknál: jóváhagyva, te jössz, 5 perc maradt.

**Kézi ellenőrzés szükséges:** NVDA és Firefox, VoiceOver és Safari iPhone-on, 200%-os betűnagyítás, csak billentyűzetes végigjárás. A képernyőolvasós viselkedésről ezért ez a dokumentum nem állít semmit biztosra.

---

## 14. Prioritási lista

- **P0:** a fő folyamatot megakasztja vagy félrevezet.
- **P1:** sok felhasználót érintő, jelentős javulás.
- **P2:** egységesség és kényelem.
- **P3:** csiszolás.

Nehézség: **S** (néhány fájl, elszigetelt), **M** (több komponens vagy folyamat), **L** (több oldalt érintő átalakítás). Naptári időt a terv nem ad, mert a megvalósító kapacitás nem ismert.

**Minden teendőre érvényes:** az új szövegeket mind a 16 nyelvre le kell fordítani (`src/i18n/`), és a megváltozott felületre épülő E2E teszteket (`tests/e2e/`) ugyanabban a lépésben kell frissíteni.

### P0 – Kritikus (kész, 2026. december 28.)

#### P0-1. A meg nem erősített e-mail jelzése időben, és visszaút az asztalhoz
- **Probléma:** U1. 21 koppintás után jön az elutasítás, és nincs visszaút.
- **Érintett oldal:** `/t/:qr`, `/register`, `/verify`
- **Érintett komponens:** `TablePage`, `BookFlow`, `VerifyPage`, `RegisterPage`
- **Megoldás:** ha `me.user.verified` hamis, a foglalási kérdések helyén a megerősítés teendője látszik, újraküldéssel. A cél a böngészőben tárolódik, és a megerősítés oldala visszavisz oda.
- **Felhasználói előny:** nincs hiábavaló lépés és újbóli beolvasás.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `src/ui/pages/table/TablePage.tsx`, `table/booking.tsx`, `account/Auth.tsx`, `src/i18n/*`
- **Fő lépések:** 1. megerősítésre váró nézet; 2. cél mentése regisztrációkor, csak belső útvonal elfogadásával; 3. gomb a megerősítés oldalán; 4. E2E teszt a teljes útra.

#### P0-2. Friss saját állapot minden oldalon
- **Probléma:** U2. A kezdőlap 52 másodpercig régi állapotot mutatott.
- **Érintett oldal:** minden oldal, főleg `/`
- **Érintett komponens:** `Header`, `HomePage`, `TablePage`
- **Megoldás:** a `/me` frissül oldalváltáskor, és amikor az asztal oldala változást lát a saját foglalásomon. Ha kérésem vár vagy sorban állok, 10 másodpercenként is, egyébként marad a 60 másodperc.
- **Felhasználói előny:** az alkalmazás nem mond ellent önmagának.
- **Nehézség:** S
- **Függőségek:** nincs. A gyakoribb kérés szerverterhelését meg kell nézni.
- **Fájlok:** `src/app/App.tsx`, `src/api/index.ts`, `table/TablePage.tsx`
- **Fő lépések:** 1. változó időköz; 2. frissítés oldalváltáskor; 3. `polling.e2e.ts` bővítése.

#### P0-3. Állapotsáv: a sorban állás és a sorra kerülés mindenhol látszik
- **Probléma:** U3, N2. A 3 perces felajánlás az asztal oldalán kívül nem látszik.
- **Érintett oldal:** minden oldal
- **Érintett komponens:** `Header`, `HomePage`, `QueueBox`, új `StatusStrip`
- **Megoldás:** a 8.3. fejezet sávja. Az első változat a sort, a felajánlást és a foglalást mutatja. Ehhez az adat már megvan: az `Activity.queue.offered` mező a mostani API része.
- **Felhasználói előny:** senki nem veszíti el a helyét azért, mert mást nézett.
- **Nehézség:** M
- **Függőségek:** P0-2. A visszaszámláláshoz a felajánlás végének ideje is kell, ez bővítő jellegű API-mező.
- **Fájlok:** `src/app/App.tsx`, `src/ui/pages/Home.tsx`, `table/queue.tsx`, `shared/api/me.ts`, a `/me` szerveroldala, `src/ui/styles/parts.css`
- **Fő lépések:** 1. a sáv a sürgősségi sorrenddel; 2. a kezdőlapi kártya és a változó fejlécgomb kiváltása; 3. `role="status"` a váltásoknál; 4. a helymegtartás magyarázata.

#### P0-4. Emlékeztető a labda visszavitelére
- **Probléma:** U4. Befejezés után semmi nem szól a labdáról.
- **Érintett oldal:** `/t/:qr`, állapotsáv
- **Érintett komponens:** `MyBooking`, `StatusStrip`
- **Megoldás:** két lépésben. Először a befejezés kérdésébe kerül be: „Vidd vissza a labdát a pulthoz.” Utána a sávban is látszik, amíg a pultos vissza nem vette.
- **Felhasználói előny:** az emlékeztető a tiltás előtt érkezik.
- **Nehézség:** S a szöveg, M a sáv
- **Függőségek:** a második lépéshez P0-3 és új mező a `/me` válaszban. A meglévő `overdueBalls` csak a türelmi idő után számol.
- **Fájlok:** `table/booking.tsx`, `shared/api/me.ts`, a `/me` szerveroldala, `src/i18n/*`
- **Fő lépések:** 1. szöveg; 2. kint lévő labda mező; 3. sáv; 4. eltűnés visszavételkor.

### P1 – Magas

#### P1-1. Ellentmondásmentes szövegek zárt pultnál (kész)
- **Probléma:** U12
- **Érintett oldal:** `/t/:qr`, `/l/:id?tab=tables`
- **Érintett komponens:** `TablePage`, asztalkártya
- **Megoldás:** zárt pultnál az esemény üzenete „Addig foglalhatsz.” nélkül jelenik meg.
- **Felhasználói előny:** egyértelmű, hogy most lehet-e játszani.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `table/TablePage.tsx:72`, `bar/parts.tsx`, `src/i18n/*`
- **Fő lépések:** 1. feltétel; 2. rövid szövegváltozat; 3. teszt zárt pultra.

#### P1-2. A helyszín az asztalokkal nyílik (kész)
- **Probléma:** U5
- **Érintett oldal:** `/l/:id`
- **Érintett komponens:** `LocationPage`, `LocationStaffTabs`
- **Megoldás:** fülsorrend: Asztalok, Ki jön?, Események. Az asztalok fölött egy sor a foglalás módjáról és „Beolvasás” gomb.
- **Felhasználói előny:** a leggyakoribb kérdésre koppintás nélkül válasz.
- **Nehézség:** S
- **Függőségek:** jóváhagyás, mert a mostani sorrend tudatos döntés
- **Fájlok:** `location/Location.tsx`, `location/staff.tsx`
- **Fő lépések:** 1. sorrend; 2. magyarázó sor; 3. E2E tesztek és belső linkek átnézése.

#### P1-3. Regisztráció közvetlenül a QR-kódból (kész)
- **Probléma:** U1, N8
- **Érintett oldal:** `/t/:qr`, `/login`, `/register`, `/e/:id`
- **Érintett komponens:** `TablePage`, `LoginPage`, `RegisterPage`, `Signup`, `FirstVisitNotice`
- **Megoldás:** két gomb a belépés előtt, váltó a két űrlap között, a cél megnevezése. Az első látogatás értesítője nem takarja a fő gombot.
- **Felhasználói előny:** egy oldallal rövidebb út.
- **Nehézség:** M
- **Függőségek:** P0-1
- **Fájlok:** `account/Auth.tsx`, `table/TablePage.tsx`, `event/signup.tsx`, `info/Legal.tsx`
- **Fő lépések:** 1. gombok; 2. váltó közös e-mail-mezővel; 3. értesítő sávként, a jogi szöveg változatlan tartalmával.

#### P1-4. Tömör pult (kész)
- **Probléma:** U6
- **Érintett oldal:** `/l/:id?tab=tables`
- **Érintett komponens:** `useBarParts`, asztalkártya, új `Menu`
- **Megoldás:** „Teendő” rész felül, egysoros asztalok, ritka műveletek „⋯” menüben, az „Elveszett” külön.
- **Felhasználói előny:** minden teendő egy képernyőn, kevesebb téves koppintás.
- **Nehézség:** M
- **Függőségek:** P1-2, P1-8
- **Fájlok:** `bar/parts.tsx`, `location/Location.tsx`, `src/ui/styles/parts.css`
- **Fő lépések:** 1. kérés egyszer; 2. QR-kód és nyomtatás menübe; 3. 44 px-es gombok; 4. próba egy pultossal.
- **Hátravan:** a próba egy valódi pultossal.

#### P1-5. A pult nyitása és zárása feliratos, külön kapcsoló (kész)
- **Probléma:** U6. A bezárás a beolvasás mellett áll, felirat nélkül.
- **Érintett oldal:** `/l/:id`
- **Érintett komponens:** `LocationStaffTabs` fejléce
- **Megoldás:** „Pult nyitva” kapcsoló a névnél. A „Kód beolvasása” feliratos, széles gomb.
- **Felhasználói előny:** nem lehet véletlenül bezárni a pultot.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `location/staff.tsx`, `bar/parts.tsx`
- **Fő lépések:** 1. felirat; 2. szétválasztás; 3. megerősítés a futó foglalások számával.

#### P1-6. Kezelés oldal a 13 fül helyett (kész)
- **Probléma:** U7, N3
- **Érintett oldal:** `/l/:id`, minden kezelői füllel
- **Érintett komponens:** `LocationStaffTabs`, `useAdminParts`, `Tabs`
- **Megoldás:** a 10.6. fejezet. Az „Asztalok beállítása” elválik a pult nézetétől.
- **Felhasználói előny:** minden beállítás megtalálható.
- **Nehézség:** L
- **Függőségek:** P1-2, P1-4
- **Fájlok:** `location/staff.tsx`, `admin/locationTabs.tsx`, `admin/tables.tsx`, `components/Tabs.tsx`, `App.tsx`
- **Fő lépések:** 1. listaoldal; 2. régi `?tab=` címek megtartása; 3. asztalbeállítás áthelyezése; 4. jogosultságok tesztje szerepenként; 5. fülsor-elhalványulás.

#### P1-7. Állandó navigáció (kész)
- **Probléma:** N1, N2, N9
- **Érintett oldal:** minden oldal, kivéve TV és plakát
- **Érintett komponens:** `Header`, `HomePage`, `Footer`, új `NavBar`
- **Megoldás:** a 8.4. fejezet A változata, próba után. Első, attól független lépés: feliratos logó és nyelvváltó a láblécben belépve is.
- **Felhasználói előny:** mindig látszik, hová lehet menni.
- **Nehézség:** M
- **Függőségek:** P0-3, kattintható vázlat próbája, jóváhagyás
- **Fájlok:** `src/app/App.tsx`, `ui/pages/Home.tsx`, `src/ui/styles/base.css`
- **Fő lépések:** 1. felirat és nyelv; 2. vázlat és próba; 3. sáv; 4. kezdőlapi fülek kiváltása; 5. 16 nyelv ellenőrzése 320 px-en.
- **Elkészült:** az A változat. Az Események és a Ranglista saját oldalt kapott (`/events`, `/ranking`), a régi címek oda visznek. A fejléc „Eseményem” gombja helyett szám látszik az Eseményeken, ott az „Eseményeim” szűrő. A vázlatot csak a tulajdonos nézte meg, a felhasználói próba előtt hagyta jóvá.
- **Hátravan:** a próba 5 emberrel, saját telefonon, és egy valódi iPhone-on az alsó kezdősávval.

#### P1-8. Közös, akadálymentes ablak (kész)
- **Probléma:** U8
- **Érintett oldal:** pult, asztal, verseny, beolvasó
- **Érintett komponens:** `ConfirmDialog`, `CodeDialog`, `RejectDialog`, `LockDialog`, `Scanner`, `ResultEditor`
- **Megoldás:** egy `Dialog` a natív `<dialog>` elemmel, a `UserDialog` mintájára.
- **Felhasználói előny:** kiszámítható viselkedés, billentyűzettel is.
- **Nehézség:** M
- **Függőségek:** nincs
- **Fájlok:** `bar/dialogs.tsx`, `components/Scanner.tsx`, `src/ui/tournament/ResultEditor.tsx`, `admin/UserDialog.tsx`, `pages.css:30`
- **Fő lépések:** 1. komponens; 2. ablakonkénti csere; 3. Esc, fókusz és visszaadás tesztje; 4. kamera leállítása minden bezárási módnál.

#### P1-9. Meccsek billentyűzettel (kész)
- **Probléma:** U9
- **Érintett oldal:** `/e/:id/t/:tid`
- **Érintett komponens:** `MatchRow`, `Bracket`
- **Megoldás:** valódi `<button>`, névvel: „Kati – Péter, eredmény beírása”.
- **Felhasználói előny:** a verseny egér nélkül is vezethető.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `src/ui/tournament/matches.tsx`, `Bracket.tsx`, `tournament.css`
- **Fő lépések:** 1. elemcsere; 2. stílus visszaállítása; 3. billentyűzetes teszt.

#### P1-10. Oldalcím, címsor, görgetés, nem található oldal (kész)
- **Probléma:** N4–N7
- **Érintett oldal:** minden oldal
- **Érintett komponens:** `Gate`, `HomePage`, `LocationPage`, `TablePage`, új `usePageTitle`, `NotFound`
- **Megoldás:** egyedi oldalcím („Asztal 1 – Teszt Klub – MACSOK Play”). Új oldalon görgetés felülre és fókusz a címsorra, visszalépéskor és fülváltáskor a hely megmarad.
- **Felhasználói előny:** az oldal mindig az elején nyílik, és hiba után is van tovább.
- **Nehézség:** M
- **Függőségek:** nincs
- **Fájlok:** `src/app/App.tsx`, `src/ui/lib/hooks.ts`, `Home.tsx`, `location/Location.tsx`, `table/TablePage.tsx`
- **Fő lépések:** 1. görgetés és fókusz; 2. címek; 3. h1 a kezdőlapon; 4. `NotFound`.

#### P1-11. Jelentkezés az esemény tetején (kész)
- **Probléma:** U10
- **Érintett oldal:** `/e/:id`
- **Érintett komponens:** `EventPage`, `Signup`, `Interest`, `Manage`
- **Megoldás:** a 10.8. fejezet elrendezése, „Megosztás” gomb, állapot szerinti kezdőfül a szervezőnek.
- **Felhasználói előny:** az oldal fő teendője görgetés nélkül.
- **Nehézség:** M
- **Függőségek:** a „⋯” menühöz P1-4, a „Megosztás” ablakhoz P1-8
- **Fájlok:** `event/EventPage.tsx`, `event/signup.tsx`, `event/organizer.tsx`, `event/common.tsx`
- **Fő lépések:** 1. sorrend; 2. gombfeliratok; 3. megosztás; 4. rögzített mobilgomb; 5. kezdőfül.

#### P1-12. Rövidebb versenyoldal, eredmény az eseményoldalról (kész)
- **Probléma:** U11
- **Érintett oldal:** `/e/:id`, `/e/:id/t/:tid`
- **Érintett komponens:** `TournamentPage`, `MyMatchCard`, `PlayQueue`, `EventPage`
- **Megoldás:** a 10.9. fejezet elrendezése, és a `MyMatchCard` az eseményoldalon is.
- **Felhasználói előny:** egy oldallal kevesebb minden eredménynél.
- **Nehézség:** M
- **Függőségek:** P1-8, P1-9, P1-11
- **Fájlok:** `tournament/TournamentPage.tsx`, `tournament/MyMatchCard.tsx`, `components/PlayQueue.tsx`, `event/EventPage.tsx`
- **Fő lépések:** 1. ismétlések kivétele; 2. váltó; 3. kártya az eseményoldalon; 4. próba élő versenyen.
- **Hátravan:** a próba élő versenyen.

#### P1-13. Látható mezőkeret, fókusz és megfelelő célméret (kész)
- **Probléma:** 1.4.11, 2.4.7, 2.5.8 (13. fejezet)
- **Érintett oldal:** minden oldal
- **Érintett komponens:** mezők, gombok, jelölőnégyzetek, lábléc
- **Megoldás:** `--line-strong`, közös `:focus-visible`, 24 px-es jelölőnégyzet, legalább 24 px magas önálló linkek, 44 px-es gombok érintőképernyőn.
- **Felhasználói előny:** könnyebb eltalálni és látni, rossz fényben is.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `src/ui/styles/themes.css`, `base.css`, `parts.css`
- **Fő lépések:** 1. szín a hat megjelenésbe; 2. fókusz; 3. méretek; 4. kontrasztteszt bővítése a keretre.

### P2 – Közepes

#### P2-1. Tokenek a mérethez és a térközhöz (kész)
- **Probléma:** kb. 20 betűméret, 9 lekerekítés, legalább 11 térköz. **[Forráskód]**
- **Érintett oldal / komponens:** minden oldal / a stílusfájlok
- **Megoldás:** a 11.2–11.3. fejezet tokenjei.
- **Felhasználói előny:** nyugodtabb, egységesebb kép.
- **Nehézség:** M
- **Függőségek:** P1-13
- **Fájlok:** `src/ui/styles/*.css`
- **Fő lépések:** 1. tokenek; 2. fájlonkénti csere képernyőkép-összevetéssel; 3. új „nyers” érték kiszűrése.
- **Megvalósítva:** a 11.2–11.3. fejezet tokenjei a `themes.css`-ben, a többi stílusfájl ezeket használja. Két tokennel több lett a tervnél: `--fs-2xs` (12 px: alsó sáv, számlálók, táblázatfej) és `--radius-xs` (4 px: sáv, cella). A betűméret `rem`-ben van, és az alap 16 px rögzítése megszűnt, így a böngészőben beállított nagyobb betű érvényesül. A TV-nézet, a poszter és a matrica a saját méreteivel maradt. Egységteszt szűri ki az új nyers értéket, E2E teszt nézi a 150%-os betűt telefonon.

#### P2-2. Közös gomb, szegmens, kapcsoló, üres állapot, értesítés (kész)
- **Probléma:** 33-nál több gombosztály-kombináció, ugyanaz a választás háromféle elemmel, két `.chip`.
- **Érintett oldal / komponens:** minden oldal / új `Button`, `Segmented`, `Switch`, `EmptyState`, `Toast`
- **Megoldás:** a 11.4–11.7. fejezet komponensei, fokozatos cserével.
- **Felhasználói előny:** ami egyforma, az egyformán működik.
- **Nehézség:** L
- **Függőségek:** P2-1
- **Fájlok:** `src/ui/components/*`, `parts.css:102`, `tournament.css:2`
- **Fő lépések:** 1. komponensek; 2. `.chip` egyesítése; 3. oldalankénti csere.
- **Megvalósítva:** `Button`, `Segmented`, `Chip` és `Switch` a `components/controls.tsx`-ben, a stílusuk egyszer, a `base.css`-ben; `toast()` a `components/Toast.tsx`-ben; az üres állapot (`Empty`) a P2-9-cel készült el. Minden gomb és gombnak látszó link a `Button`-t használja. A végleges művelet piros keretes, telt piros csak a megerősítő ablakban van. Ami koppintásra ment, az kapcsoló; amit az űrlap gombja ment, vagy amit el kell fogadni, az jelölőnégyzet maradt. A „Mentve.” értesítés ott jelenik meg, ahol az oldal mentés után ugyanolyan marad: a profil és a helyszín beállításainál. Visszavonás az értesítésben nincs, mert ahhoz szerveroldali művelet kellene. Egységteszt őrzi, hogy ne kerüljön vissza külön megírt gomb.

#### P2-3. Böngészőablakok kiváltása (kész)
- **Probléma:** kb. 35 `confirm`, `prompt` és `alert` hívás.
- **Érintett oldal / komponens:** profil, pult, esemény, verseny, helyszín kezelése / új `useConfirm`
- **Megoldás:** saját megerősítő ablak, a műveletet megnevező gombbal. Átnevezés helyben.
- **Felhasználói előny:** világos, mi fog történni.
- **Nehézség:** M
- **Függőségek:** P1-8
- **Fájlok:** `booking.tsx`, `GameCard.tsx`, `bar/parts.tsx`, `organizer.tsx`, `signup.tsx`, `EventPage.tsx`, `TournamentPage.tsx`, `Profile.tsx`, `Feedback.tsx`, `Photos.tsx`, `admin/*`
- **Fő lépések:** 1. `useConfirm`; 2. csere a játékosoldalakon; 3. csere a kezelői oldalakon; 4. a `dialog` eseményre épülő tesztek átírása.
- **Megvalósítva:** `src/ui/components/Ask.tsx` (`useAsk`), mind a 34 helyen. A veszélyes műveletnél a gomb piros, és az ablak a „Mégse” gombon indul. Az indoklást kérő ablak üresen nem küldhető el. Az asztal átnevezése helyben történik.

#### P2-4. Saját ikonkészlet (kész)
- **Probléma:** az emojik és írásjelek készülékenként eltérnek. **[Forráskód]**
- **Érintett oldal / komponens:** minden oldal / új `Icon`
- **Megoldás:** kb. 20 SVG `currentColor` színnel, mellettük felirat.
- **Felhasználói előny:** ugyanaz a jel minden telefonon.
- **Nehézség:** M
- **Függőségek:** P2-2
- **Fájlok:** `src/ui/components/Icon.tsx` (új), a használó oldalak
- **Fő lépések:** 1. készlet; 2. csere; 3. ellenőrzés hat megjelenésben.
- **Megvalósítva:** `Icon` 30 rajzzal, a szöveg színével és méretével, a képernyőolvasó nem olvassa fel. A jelek a fordításokból is kikerültek. Egységteszt őrzi, hogy emoji ne kerüljön vissza. A sportok emojija marad, mert azt az admin is választja, és marad a szabályzaté és a matricáé is, mert a kettő összetartozik, és kinyomtatott matrica már lehet az asztalokon. Nevet kapott a sorrend, a párok és a képnagyító eddig név nélküli gombja.

#### P2-5. Olvasható napló telefonon (kész)
- **Probléma:** szó közbeni törés, 13 sor 2,2 képernyő.
- **Érintett oldal / komponens:** Napló, felhasználói napló / `EventLog`, `UserLog`
- **Megoldás:** 640 px alatt kétsoros lista, a szűrők gomb mögött.
- **Felhasználói előny:** a napló a helyszínen, telefonon is használható.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `admin/logs.tsx`, `parts.css:202`, `pages.css:33`
- **Fő lépések:** 1. listanézet; 2. szűrő; 3. hosszú nevek próbája.
- **Megvalósítva:** a helyszín és a felhasználó naplója ugyanaz a naponként tagolt lista (`LogRows`). Telefonon elöl az idő, mellette az asztal és az esemény, alatta a név. Széles képernyőn a helyszín naplója oszlopos. A szűrők telefonon gomb mögött vannak, a „Frissítés” a cím mellett mindig elérhető. Egyszerre legfeljebb 1000 bejegyzés látszik (eddig 300 volt), és ha ennél több van, azt a lap jelzi.

#### P2-6. Gyors versenyindítás és megmaradó piszkozat (kész, az ajánlás szabálya nyitott)
- **Probléma:** 5,5 képernyőnyi beállítás, elvesző félkész állapot.
- **Érintett oldal / komponens:** `/e/:id/tournament/new` / `TournamentWizardPage`
- **Megoldás:** a 10.10. fejezet.
- **Felhasználói előny:** kezdő szervező is el tudja indítani.
- **Nehézség:** M
- **Függőségek:** az ajánlás szabályának egyeztetése
- **Fájlok:** `tournament/TournamentWizardPage.tsx`, `src/ui/tournament/SettingsForm.tsx`
- **Fő lépések:** 1. piszkozat; 2. rögzített gomb; 3. ajánlott beállítás; 4. ritka szabályok összecsukva.
- **Megvalósítva:** a játékosok után összefoglaló jön: játékosok, lebonyolítás, asztalok, szabályok, becsült idő. Innen a verseny azonnal indítható, a „Módosítom” a teljes beállítást nyitja. A félkész verseny 24 óráig megmarad a böngészőben (csak azonosítókkal, nevek nélkül), és elölről is kezdhető. Aki közben megérkezett, bekerül a játékosok közé, aki elment, kikerül. Telefonon a gombok alul rögzítettek. A ritka szabályok, a kezdő sorrend és a pénzfeldobás összecsukva. **Nyitott (K8):** a rendszer nem ajánl formátumot, az összefoglaló az esemény beállítását vagy a svájci rendszert mutatja, a sportág szokásos szabályaival, ahogy eddig is.

#### P2-7. Nyugodtabb asztaloldal játék közben (kész)
- **Probléma:** 25 kezelőelem, kis hátralévő idő, letiltott gombok, egymásba ágyazott kártyák.
- **Érintett oldal / komponens:** `/t/:qr` / `MyBooking`, `GameCard`, `NewGame`
- **Megoldás:** a 10.3. fejezet. Az élő óra megmarad.
- **Felhasználói előny:** egy pillantással látszik, mennyi idő van még.
- **Nehézség:** M
- **Függőségek:** P2-1
- **Fájlok:** `table/booking.tsx`, `table/game/*`, `table/queue.tsx`
- **Fő lépések:** 1. idő; 2. hosszabbítás szövege; 3. játék összecsukva; 4. az eredménybeírás a „Verseny indítása” elé.
- **Megvalósítva:** a jegyen nagyban a hátralévő idő percben, az utolsó 5 percben másodpercre pontosan, alatta kisebb élő óra. A hosszabbítás gombja csak akkor látszik, ha használható, addig egy mondat mondja meg, mikortól. A „Statisztikás játék” összecsukott sor, amíg el nem indítják. Elindítva nyitva van: elöl a megerősítésre váró eredmény és az eredménybeírás, utána a verseny, a játékosok és a formátum összecsukva. Az asztal adatai és képei saját foglalásnál a jegy alatt vannak.

#### P2-8. Profil: eredmények elöl, beállítások együtt (kész)
- **Probléma:** a statisztika 2 képernyővel lejjebb van.
- **Érintett oldal / komponens:** `/profile` / `ProfilePage`, `ThemeCard`, `DataCard`
- **Megoldás:** a 10.11. fejezet.
- **Felhasználói előny:** azonnal látszik, ami érdekes.
- **Nehézség:** S
- **Függőségek:** nincs, a régi `?tab=` címek maradnak
- **Fájlok:** `account/Profile.tsx`, `account/Stats.tsx`, `components/MeSwitches.tsx`
- **Fő lépések:** 1. fülek; 2. áthelyezés; 3. üres statisztika szövege.
- **Megvalósítva:** a fejlécben a kép és a név, alatta az „Eredményeim” (statisztika, ranglista), a „Beállítások” (név, kép, értesítések, nyelv, megjelenés) és az „Adataid” fül. A régi `?tab=look` cím a Beállításokat nyitja. A kapcsolók mellett megjelenik, hogy „Mentve.”

#### P2-9. Hasznos üres állapotok (kész)
- **Probléma:** egysoros szürke szövegek teendő nélkül. Az élő kezdőlap is ilyen.
- **Érintett oldal / komponens:** kezdőlap, Ki jön?, Események, napló / `EmptyState`
- **Megoldás:** egy mondat arról, mi jelenik majd meg itt, és egy következő lépés.
- **Felhasználói előny:** az első látogató nem zsákutcában kezd.
- **Nehézség:** S
- **Függőségek:** P2-2
- **Fájlok:** `Home.tsx`, `location/Location.tsx`, `event/lists.tsx`
- **Fő lépések:** 1. szövegek; 2. gombok; 3. vendég és belépett változat.
- **Megvalósítva:** közös `Empty` elem (`components/basics.tsx`). Közelgő események: a szervező új eseményt indíthat, a vendég regisztrálhat vagy beléphet, a játékos a helyszínekhez jut, a helyszín oldalán pedig jelezheti, hogy jön (ha ott van ilyen fül). Eseményeim: a közelgőkhöz vezet, de csak ha van ilyen. Elmúlt események és „Ki jön?”: a szöveg megmondja, mi lesz ott. Napló: alapból csak a mai napot mutatja, ezért üresen egy gombbal minden asztal elmúlt 7 napja megnyitható.

#### P2-10. Admin bejárat és tisztább kezdőlap (kész)
- **Probléma:** N10, 7 fül a kezdőlapon.
- **Érintett oldal / komponens:** `/` / `HomePage`, `AdminHomeTabs`, `OwnLocationCta`
- **Megoldás:** a 10.1. és a 10.12. fejezet.
- **Felhasználói előny:** a kezdőlap mindenkinek ugyanaz és rövid.
- **Nehézség:** M
- **Függőségek:** P1-6, P1-7
- **Fájlok:** `Home.tsx`, `admin/homeTabs.tsx`, `components/OwnLocationCta.tsx`, `App.tsx`
- **Fő lépések:** 1. ajánló egy sorra; 2. admin lista; 3. átirányítások.
- **Elkészült:** az Admin oldal (`/admin`) telefonon a Profilról, széles képernyőn a fejlécből is nyílik, és szám jelzi, mennyi vár az adminra. A kezdőlap üres állapota (P2-9 kezdőlapi része) és az iPhone-os telepítési tipp lista alá helyezése is megvan.

### P3 – Alacsony

#### P3-1. Események ismétlés nélkül (kész)
- **Probléma:** futó versenynél ugyanaz az esemény két kártyán.
- **Érintett oldal / komponens:** `/my-events`, eseménylisták / `MyEventsPage`, `NowCard`
- **Megoldás:** egy kártya, a futó verseny egy sora benne.
- **Felhasználói előny:** rövidebb lista.
- **Nehézség:** S
- **Függőségek:** P1-7
- **Fájlok:** `event/lists.tsx`
- **Fő lépések:** 1. összevonás; 2. szűrő; 3. a `/my-events` cím megtartása.
- **Megvalósítva:** a futó verseny az esemény kártyáján egy külön koppintható sor (asztal, ellenfél), a saját, a közelgő és a helyszín listájában is. A saját listában ezek az események vannak elöl. A „Most zajlik” alatt a foglalás és a játék maradt, verseny csak akkor, ha az eseménye nincs a listában (foglalásból indított kupa). A szűrő és a régi `/my-events` cím a P1-7-tel készült el. A dátum kiemelése a kártya bal szélén (10.7. fejezet 8. pontja) nincs benne.

#### P3-2. Rövidebb új helyszín űrlap (kész)
- **Probléma:** 32 kezelőelem, vissza link alul.
- **Érintett oldal / komponens:** `/new-location` / `NewLocation`, `SportCountsField`
- **Megoldás:** csocsó alapból, más sport gombra.
- **Felhasználói előny:** az űrlap egy képernyő.
- **Nehézség:** S
- **Függőségek:** nincs
- **Fájlok:** `admin/NewLocation.tsx`, `admin/tables.tsx`
- **Fő lépések:** 1. összecsukás; 2. vissza link felülre; 3. saját `fieldset` stílus.
- **Megvalósítva:** alapból csak a csocsó léptetője látszik, a többi sportág a „+ További sportágak” gombbal nyílik, a játékos saját helyszínénél és az admin űrlapján is. A „Vissza” felül van. Minden mezőcsoport közös, vékony keretet kapott a böngésző alapértelmezett kerete helyett.

#### P3-3. Betöltési váz és finom visszajelzések (kész)
- **Probléma:** a betöltés szövege után ugrik a tartalom. **[Feltételezés:** a zavaró hatást lassú hálózaton kell mérni**]**
- **Érintett oldal / komponens:** listák, asztal / `Loading`
- **Megoldás:** váz 300 ms után, gombokon rámutatás és lenyomás.
- **Felhasználói előny:** nyugodtabb betöltés.
- **Nehézség:** S
- **Függőségek:** P2-1
- **Fájlok:** `components/basics.tsx`, `base.css`
- **Fő lépések:** 1. mérés; 2. váz; 3. csökkentett mozgás.
- **Mérés:** 10 oldal, 390 px, utánzott lassú (400 kbit/s, 400 ms) és gyors 3G (1,6 Mbit/s, 150 ms) hálózaton, tömörített fájlokkal. A feltételezés csak részben igaz: a tartalom alig ugrott, a lábléc igen (feljött a képernyő közepére, majd kiugrott). Az első megnyitáskor a program letöltéséig üres volt a lap.
- **Megvalósítva:** a fejléc és a váz már az `index.html`-ben benne van, a `look.js` a témát is beállítja előtte: az első kép lassú hálózaton 5,0 helyett 1,4 mp-nél, gyors 3G-n 1,45 helyett 0,49 mp-nél látszik (a kész oldal ugyanakkor, mint eddig). A lábléc mindig az ablak vagy a tartalom alján van. A `Loading` 300 ms után halvány vázat mutat, és az egymás utáni várakozásokat egynek veszi. Az eseményoldalon a később érkező meccsdoboz nem tolja lejjebb a füleket (117 px volt), kivéve, ha a játékosok sorsolnak: annak a gombját az oldal előre nem ismeri. A gombok visszajelzése a P2-2-vel készült el.

#### P3-4. A nem vizsgált részek átnézése (a TV-nézet böngészőben kész; iPhone, képernyőolvasó és valódi kivetítő nyitott)
- **Probléma:** a TV-nézetet, az iPhone-t és a képernyőolvasót ez az audit nem fedte le.
- **Érintett oldal / komponens:** `/e/:id/tv`, minden fő folyamat / `ScreenPage`
- **Megoldás:** kézi ellenőrzés, a leletek felvétele ebbe a listába.
- **Felhasználói előny:** nem marad vakfolt.
- **Nehézség:** S
- **Függőségek:** eszközök. Érdemes korán elkezdeni.
- **Fájlok:** a leletektől függ
- **Fő lépések:** 1. iPhone; 2. képernyőolvasó; 3. TV valódi kivetítőn.
- **TV-nézet, leletek:** 13 helyzet (kezdés előtt, 1–8 asztal, párosok, 8–32 fős ágrajz és tabella, csoportok, eredmény) 1920×1080-on, a kényesebbek 1280×720, 1024×768, 3840×2160 és álló 1080×1920 képernyőn is, utánzott adatokkal, Chromiumban.
  1. Az első látogatás tájékoztató sávja eltakarta a képernyő alját a QR-kóddal; a tévénél senki sem zárja be.
  2. A bal oldali lista vége lemaradt (négy páros meccsnél a harmadik asztal már félig, a negyedik egészen).
  3. A 16–32 fős ágrajz betűi 5–13, a 32 fős tabelláé 9 képpontosak voltak Full HD-n.
  4. Az első három helyezett egy sorba folyt; a csoportos verseny végén csak a neve látszott, eredmény nélkül.
  5. A hosszú eseménynév vége lemaradt; a QR-kódok kicsik voltak; álló képernyőn a lap görgetést várt; 4K-n a tabella nagyítása 48 képpontos betűnél megállt.
- **Megvalósítva (TV-nézet):** a sáv a gombokkal együtt eltűnik, ha 4 mp-ig nem mozog az egér. A bal oldali lista betűi addig csökkennek, amíg minden mostani meccs kifér; ha így sem elég, a várakozók vége marad el, egész sorokban. A nagy ágrajz lapokra bomlik, amelyek 15 mp-enként váltják egymást: csak a most játszott körök, az előttük lévővel; a 16 meccses kör két félben. A hosszú tabella és a csoportok egymás mellé kerülnek, ha úgy nagyobbak a betűk. A végeredmény helyezésenként külön sor, a csoportos versenynél a tabella látszik. Az álló képernyőn minden kifér.
- **Nyitott:** valódi kivetítő és tévé (olvashatóság, a QR-kód beolvasása távolról), iPhone, képernyőolvasó. 1024×768-on a 32 fős tabella betűi 9–10 képpontosak maradtak.

---

## 15. Részletes implementációs terv

Minden szakasz önállóan kiadható. A feladatkiírás sorrendjéhez képest egy eltérés van: a közös ablak és az alapvető akadálymentesség előrekerült, mert a folyamatok átalakítása ezekre épül.

**Minden szakasz végén:** `npm test`, `npm run e2e`, `npm run build`, benne a 16 nyelv és a hat megjelenés ellenőrzése, valamint előtte-utána képernyőkép 390 és 1366 px-en.

### 0. szakasz – Előkészítés
- **Cél:** döntések és kiinduló mérés.
- **Komponensek:** nincs kódváltozás.
- **Módosítások:** a nyitott kérdések lezárása (a dokumentum vége), alapmérés 5 felhasználóval, kiinduló képernyőképek.
- **Függőségek:** a terv jóváhagyása.
- **Kockázatok:** mérés nélkül nem bizonyítható a javulás.
- **Ellenőrzés:** minden kérdésnek van válasza vagy felelőse.
- **Elfogadás:** az alapmérés számai rögzítve a 16. fejezet táblázatában.

### 1. szakasz – Kritikus állapotok
- **Cél:** a felület mindig igazat mondjon. (P0-1 – P0-4, P1-1)
- **Komponensek:** `TablePage`, `BookFlow`, `VerifyPage`, `Header`, `StatusStrip`
- **Módosítások:** megerősítés előre hozva, friss `/me`, állapotsáv, labdaemlékeztető, zárt pult szövege.
- **Függőségek:** két bővítő API-mező: a felajánlás vége és a kint lévő labda.
- **Kockázatok:** több kérés a szerver felé; az első kiadásban régi kliens és új szerver együtt él, ezért az új mezők nem lehetnek kötelezők.
- **Ellenőrzés:** új játékos végigjárása QR-kódtól foglalásig; sorra kerülés négy különböző oldalon.
- **Elfogadás:**
  - Meg nem erősített felhasználó nem kap foglalási kérdést.
  - A megerősítés után egy gomb visszavisz az asztalhoz.
  - A függő kérés és a sorban állás változása bármely oldalon legfeljebb 10 másodperc alatt megjelenik.
  - Befejezés után a labda teendője visszavételig látszik.

### 2. szakasz – Közös alapok
- **Cél:** megbízható ablak, fókusz, cím, görgetés. (P1-8, P1-9, P1-10, P1-13)
- **Komponensek:** `Dialog`, `MatchRow`, `Bracket`, `NotFound`, alapstílusok
- **Módosítások:** közös ablak, meccsek gombként, oldalcímek, görgetés, mezőkeret.
- **Függőségek:** nincs, az 1. szakasszal párhuzamosan is mehet.
- **Kockázatok:** a natív `<dialog>` és a kamera együttese iPhone-on; a görgetés ne rontsa el a visszalépést.
- **Ellenőrzés:** csak billentyűzettel: jóváhagyás kóddal, eredménybeírás, kilépés minden ablakból.
- **Elfogadás:**
  - Esc minden ablakot bezár, a fókusz visszakerül.
  - Minden oldalnak egyedi címe és egy h1-e van.
  - A mezőkeret mind a hat megjelenésben legalább 3:1.
  - Az axe nem talál hibát a fő oldalakon.

### 3. szakasz – Helyszín és navigáció
- **Cél:** minden szerep a saját feladatánál kezdjen. (P1-2, P1-5, P1-4, P1-6, P1-7)
- **Komponensek:** `LocationPage`, `LocationStaffTabs`, `useBarParts`, `useAdminParts`, `Tabs`, `NavBar`
- **Módosítások:** fülsorrend, pult, Kezelés oldal, a próba után alsó sáv.
- **Függőségek:** 2. szakasz, a navigáció próbája.
- **Kockázatok:** a megszokott helyek elmozdulnak; jogosultsági hiba az áthelyezéskor.
- **Ellenőrzés:** minden régi `?tab=` cím kipróbálása szerepenként; egy műszak próba egy valódi pulton.
- **Elfogadás:**
  - A helyszín-admin legfeljebb 5 fület lát, 390 px-en mind látszik.
  - A pult teendői és 3 asztal egy 390×844-es képernyőn elférnek.
  - Egyetlen szerep sem lát többet vagy kevesebbet, mint ma.

### 4. szakasz – Fő folyamatok
- **Cél:** rövidebb regisztráció, jelentkezés, eredménybeírás. (P1-3, P1-11, P1-12)
- **Komponensek:** `Auth`, `EventPage`, `Signup`, `TournamentPage`, `MyMatchCard`
- **Módosítások:** a 10.4., 10.8. és 10.9. fejezet elrendezése.
- **Függőségek:** 1. és 2. szakasz.
- **Kockázatok:** élő verseny közben nem szabad kiadni; a jogi szöveg nem változhat.
- **Ellenőrzés:** próbaverseny legalább 6 játékossal.
- **Elfogadás:**
  - A jelentkezés gombja 390×844-en görgetés nélkül látszik.
  - Az eredmény az eseményoldalról oldalváltás nélkül beírható.
  - A visszatérő játékos foglalása változatlanul 2 koppintás.

### 5. szakasz – Design system
- **Cél:** egységes építőelemek. (P2-1 – P2-4)
- **Komponensek:** `Button`, `Segmented`, `Switch`, `EmptyState`, `Toast`, `Icon`, `useConfirm`
- **Módosítások:** tokenek, komponensek, fokozatos csere. Egyszerre egy oldal.
- **Függőségek:** 2. szakasz.
- **Kockázatok:** sok apró vizuális eltérés; a nagy csere nehezen átnézhető.
- **Ellenőrzés:** képernyőkép-összevetés oldalanként.
- **Elfogadás:**
  - A betűméretek és térközök tokenből jönnek, a TV-nézet kivételével.
  - Egyetlen `.chip` meghatározás van.
  - Nincs `confirm()`, `prompt()` és `alert()` a `src` mappában.

### 6. szakasz – Oldalak egyszerűsítése
- **Cél:** a maradék zsúfolt oldalak. (P2-6 – P2-10, P3-1, P3-2)
- **Komponensek:** `TournamentWizardPage`, `MyBooking`, `GameCard`, `ProfilePage`, `HomePage`, `lists`
- **Módosítások:** a 10. fejezet elrendezései.
- **Függőségek:** 5. szakasz.
- **Kockázatok:** az ajánlott versenyforma rossz esetben félrevezet.
- **Ellenőrzés:** két szervező önállóan indít versenyt.
- **Elfogadás:**
  - Verseny alapbeállításokkal 2 lépésben indítható.
  - A megkezdett verseny oldalelhagyás után folytatható.
  - A jegyen a hátralévő idő a legnagyobb szöveg, és az élő óra is látszik.

### 7. szakasz – Mobil
- **Cél:** valódi készülékeken is jó legyen. (P2-5, P3-4)
- **Komponensek:** `logs`, rögzített gombok, ablakok, `NavBar`
- **Módosítások:** naplólista és a készülékeken talált hibák.
- **Függőségek:** 3–6. szakasz. Az első iPhone-próba már a 2. szakaszban szükséges.
- **Kockázatok:** Safari-eltérések.
- **Ellenőrzés:** legalább egy iPhone és egy kisebb Android.
- **Elfogadás:** a 16. fejezet feladatai mindkét készüléken végigvihetők.

### 8. szakasz – Vizuális finomítás
- **Cél:** nyugodt, egységes kép. (P3-3)
- **Komponensek:** `Loading`, gombállapotok
- **Módosítások:** váz, rámutatás, térközök igazítása.
- **Függőségek:** 5. és 6. szakasz.
- **Kockázatok:** túldíszítés. A 9.5. fejezet a határ.
- **Ellenőrzés:** csökkentett mozgással is.
- **Elfogadás:** egyetlen animáció sem hosszabb 200 ms-nál, a pénzfeldobás kivételével.

### 9. szakasz – Záró ellenőrzés
- **Cél:** a javulás bizonyítása.
- **Komponensek:** nincs új.
- **Módosítások:** csak a talált hibák javítása.
- **Függőségek:** minden előző szakasz.
- **Kockázatok:** kevés tesztelő.
- **Ellenőrzés:** a 16. fejezet teljes tesztje, képernyőolvasóval is.
- **Elfogadás:** a 16.3. fejezet céljai teljesülnek, vagy az eltérésnek van következő lépése.

---

## 16. Használhatósági tesztelési terv

### 16.1 Kikkel és hogyan

- **Résztvevők:** 5 új játékos, 3 visszatérő játékos, 2 pultos, 2 szervező, 1–2 helyszín-admin.
- **Két kör:** a mostani felülettel (0. szakasz) és az újjal (9. szakasz). A két körben **különböző új játékosok** vegyenek részt, mert aki már végigjárta, az nem új.
- **Navigáció:** az alsó sáv kattintható vázlata külön, 5 emberrel, a 3. szakasz előtt.
- **Hely:** lehetőleg valódi helyszínen, a saját telefonjukkal.
- **Módszer:** hangos gondolkodás. A segítő csak akkor szól, ha a résztvevő 2 percig elakad.

### 16.2 Feladatok

| # | Ki | Feladat | Amit figyelünk |
|---|---|---|---|
| T1 | Új játékos | „Itt az asztal, játszani szeretnél. Kérj asztalt.” | Hol áll meg, megérti-e a megerősítést |
| T2 | Visszatérő | „Kérj asztalt 30 percre.” | Megmarad-e a 2 koppintás |
| T3 | Bárki | „Van most szabad asztal?” | Jó helyen keresi-e |
| T4 | Sorban álló | „Állj be, aztán nézd meg az eseményeket.” Közben felszabadul az asztal | Mennyi idő alatt veszi észre |
| T5 | Játékos | „Fejezd be a játékot.” | Tudja-e, mi a teendő a labdával |
| T6 | Pultos | „Két kérés jött, és visszahoztak egy labdát.” | Téves koppintás, sorrend |
| T7 | Játékos | „Jelentkezz a Decemberi kupára.” | Megtalálja-e a gombot |
| T8 | Játékos | „Vége a meccsednek, 5:3. Írd be.” | Oldalváltások száma |
| T9 | Szervező | „Indíts versenyt nyolc emberrel.” | Megérti-e a formátumot |
| T10 | Helyszín-admin | „Holnap csak 20 óráig vagytok nyitva.” | Megtalálja-e a nyitvatartást |

**Félreértések feltárása minden feladat után:** „Mit gondolsz, mi történt most?” és „Mire számítottál?”

### 16.3 Mérhető célok

Az „alapérték” oszlopban csak az szerepel, amit az audit során megmértem. A többit a 0. szakasz tölti ki.

| Mérőszám | Alapérték | Cél |
|---|---|---|
| T1: koppintások az első elfogadott kérésig | 21 az elutasításig, utána még újabb út | Legfeljebb 16, elutasítás nélkül |
| T1: segítség nélkül befejezi | 0. szakaszban mérendő | Legalább 4 az 5-ből |
| T2: koppintások | 2 | 2 |
| T3: koppintások a helyszín megnyitása után | 1 | 0 |
| T4: állapotváltás megjelenése más oldalon | Akár 60 mp, mérve 52 | Legfeljebb 10 mp |
| T5: helyesen mondja meg a labda teendőjét | 0. szakaszban mérendő | Mindenki |
| T6: téves koppintás | 0. szakaszban mérendő | 0 |
| T7: a gomb görgetés nélkül látszik (390×844) | Nem | Igen |
| T8: megnyitott oldalak | 2 | 1 |
| T9: segítség nélkül elindítja | 0. szakaszban mérendő | 2 a 2-ből |
| T10: idő a beállítás megtalálásáig | 0. szakaszban mérendő | 30 mp alatt |
| Egyszerűség (feladatonként 1–7) | 0. szakaszban mérendő | Átlag legalább 6 |

### 16.4 Összevetés és döntés

- 5 ember a nagy hibákat megmutatja, de statisztikát nem ad. A számokat irányjelzőnek kell tekinteni.
- Ha egy feladat az új felületen rosszabb, mint a régin, az a változtatás nem adható ki módosítás nélkül.
- Élesben követhető: a megerősített fiókok aránya a regisztrációkhoz képest, a lejárt felajánlások aránya, a késve visszahozott labdák száma. Ezekhez a napló és a regisztrációs statisztika lehet az alap. **[Feltételezés:** hogy minden adat megvan-e hozzá, ellenőrizni kell.**]** Új követőkód nem kell.

---

## 17. A 10 legnagyobb hatású fejlesztés

| # | Fejlesztés | Kinek | Miért nagy a hatása | Nehézség |
|---|---|---|---|---|
| 1 | Megerősítés időben, visszaút az asztalhoz (P0-1) | Új játékos | Az első élményt menti meg | S |
| 2 | Állapotsáv, „Te jössz!” mindenhol (P0-3) | Játékos | Nem vész el a kivárt hely | M |
| 3 | Friss állapot (P0-2) | Mindenki | Az alkalmazás megbízhatónak érződik | S |
| 4 | A helyszín az asztalokkal nyílik (P1-2) | Mindenki | Minden megnyitásnál spórol | S |
| 5 | Tömör pult, elkülönített veszélyes gombok (P1-4, P1-5) | Pultos | A legtöbbet ismételt munka | M |
| 6 | Emlékeztető a labdára (P0-4) | Játékos, pultos | Megelőzi a tiltást és a vitát | S–M |
| 7 | Kezelés oldal 13 fül helyett (P1-6) | Helyszín-admin | Minden beállítás megtalálható | L |
| 8 | Jelentkezés felül, eredmény egy oldalról (P1-11, P1-12) | Játékos, szervező | Az események teljes ideje alatt hat | M |
| 9 | Közös ablak, billentyűzet, látható fókusz és keret (P1-8, P1-9, P1-13) | Mindenki | WCAG-hiányokat szüntet meg | M |
| 10 | Egységes tokenek és komponensek (P2-1, P2-2) | Mindenki, fejlesztők | Minden későbbi változás olcsóbb | L |

---

## 18. Javasolt megvalósítási sorrend

1. **P0-1, P0-2, P1-1** – kicsi, független javítások, azonnal érezhetők.
2. **P0-4 szövege, P0-3, majd P0-4 sávja** – az állapotsáv.
3. **P1-2, P1-5** – fülsorrend és a pult fejléce.
4. **P1-13, P1-9, P1-10, P1-8** – közös alapok. Itt legyen az első iPhone- és képernyőolvasó-próba (P3-4).
5. **P1-4, P1-6** – pult, majd Kezelés oldal.
6. **P1-3, P1-11, P1-12** – regisztráció, esemény, verseny.
7. **P1-7** – állandó navigáció, a vázlat próbája után.
8. **P2-1 – P2-4** – design system.
9. **P2-5 – P2-10** – oldalak.
10. **P3** – csiszolás, majd záró teszt.

**Ha csak egy rövid kör fér bele,** az 1–3. pont adja a legtöbbet a legkevesebb munkáért.

### Döntések és nyitott kérdések

| # | Kérdés | Mit befolyásol | Döntés, illetve javaslat |
|---|---|---|---|
| K1 | Szándékos, hogy az élő oldalon nincs nyilvános helyszín? | Kezdőlap, P2-9 | **Igen, szándékos.** Az üres állapot akkor is segítsen |
| K2 | Lehet az „Asztalok” az első fül a „Ki jön?” helyett? | P1-2 | **Igen** |
| K3 | Elhagyható-e a szabályzat kétszeri elfogadása? | 6.1. folyamat, P1-3 | **Igen.** A pontonkénti marad, a regisztrációnál lévő kikerült (kész) |
| K4 | Elfogadhat-e a pult kérést megerősítés előtt, például személyesen ellenőrizve? | 6.1. folyamat | Nyitott. Addig a mostani szabály marad |
| K5 | Milyen eszközt használ a pult? | P1-4 elrendezése | **Telefont és gépet.** Telefonra tervezve, széles képernyőn két hasáb |
| K6 | Jöhet-e állandó alsó navigáció? | P1-7 | **Igen** |
| K7 | Mely funkciókat használják ténylegesen? | Sorrend, Kezelés oldal | A napló alapján ellenőrizni |
| K8 | Mi alapján ajánljon versenyformát a rendszer? | P2-6 | Egyeztetés két szervezővel |
| K9 | Kik vesznek részt a tesztelésben? | 16. fejezet | Egy valódi helyszín törzsvendégei |

---

**A terv itt véget ér.** A következő lépés a P1 teendők megvalósítása a 18. fejezet sorrendjében.
