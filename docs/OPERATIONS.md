# Üzemeltetési kézikönyv: mit tegyél, ha baj van

A beállítások és a kiadás menete a [README.md](../README.md) „Telepítés” fejezetében van. Ez az oldal arra való, amikor valami nem működik.

## Először ezt nézd meg

Nyisd meg: <https://play.macsok.org/api/health>

| Amit látsz | Mit jelent | Tovább |
|---|---|---|
| `{"ok":true,"version":"…"}` | A szerver és az adatbázis is működik | [Hibás kiadás](#hibás-kiadás) vagy [Nem mennek a levelek](#nem-mennek-a-levelek) |
| `{"ok":false}` | A szerver fut, de nem éri el az adatbázist | [Nincs adatbázis](#nincs-adatbázis) |
| Hibaoldal, vagy nem töltődik be | Nem fut a szerver | [Nem indul a szerver](#nem-indul-a-szerver) |

A `version` a futó kiadás hét karaktere. Ugyanez áll a `deploy` ág legutolsó commitjában („Build 9ce1387”).

**Amíg az app nem működik,** szólj a pultnak: a labdát kézzel adják ki, és papírra írják a nevet, az asztalt és az időt.

**Ami magától szól, ha baj van:**

- A GitHub levele: elbukott egy kiadás („Build and publish”), vagy az óránkénti ellenőrzés („Health”) nem érte el az oldalt. A „Check” levele nem baj az élő oldallal: egy még be nem olvasztott PR hibás.
- Az app napi levele az `ADMIN_EMAILS` címekre: hiba történt a szerveren vagy valakinek a böngészőjében. Ha a levelezés nem működik, ez sem jön meg.

## Nem indul a szerver

1. A Pleskben a domain Node.js oldalán nyomd meg: **App neu starten**. Várj fél percet, és nézd meg újra a health címet.
2. Ha nem segített, nyisd meg a Pleskben a domain naplóját, és keresd meg az utolsó hibát:

| A naplóban | Teendő |
|---|---|
| `SESSION_SECRET is missing or too short` | Hiányzik vagy 16 karakternél rövidebb ez a környezeti változó. Pótold, és indítsd újra az appot. |
| `ECONNREFUSED`, `ETIMEDOUT`, `ER_ACCESS_DENIED_ERROR` | Az adatbázist nem éri el. Induláskor ilyenkor a szerver kilép. Lásd: [Nincs adatbázis](#nincs-adatbázis). |
| `database: step … failed` | Az új kiadás nem tudta átalakítani az adatbázist. Alatta áll az ok. [Állj vissza](#hibás-kiadás) az előző kiadásra. Az előző kiadás a félbemaradt átalakítás mellett is működik. |
| `another server has been changing the tables` | Egy másik szerverfolyamat épp átalakítja az adatbázist. Várj pár percet, és indítsd újra az appot. |
| `Cannot find module`, `SyntaxError` | Hibás vagy hiányos a kiadás, vagy megváltozott a Node-verzió. Nézd meg, hogy a beállítások egyeznek-e a README táblázatával, aztán: [Hibás kiadás](#hibás-kiadás). |

3. Ha a naplóban nincs semmi, a tárhellyel lehet baj. Nézd meg, működik-e a többi oldalad ugyanott, és írj a szolgáltatónak.

## Nincs adatbázis

1. A Pleskben nézd meg, megnyílik-e az adatbázis (**Datenbanken**).
2. Ha nem nyílik meg, az adatbázis-szerver áll. Ezt csak a tárhelyszolgáltató tudja elindítani: írj nekik.
3. Ha megnyílik, a belépési adat a hibás. Vesd össze a `DB_HOST`, `DB_NAME`, `DB_USER` és `DB_PASSWORD` változót a Plesk adataival, javítsd, majd **App neu starten**.
4. Ha az adatbázis visszajött, de a health még mindig hibás, indítsd újra az appot.

A korábbi adatok ettől nem vesznek el, de ami a kiesés alatt történt (foglalás, eredmény), az nincs meg.

## Hibás kiadás

**Piros a kiadás a GitHubon.** Nyisd meg az **Actions** oldalon, melyik lépés piros:

| Piros lépés | Mit jelent | Teendő |
|---|---|---|
| Teszt vagy build | Semmi nem ment ki, az élő oldalon a régi verzió fut | Nem sürgős. A hibát javítani kell. |
| „Check the live site”, `after 15 minutes still …` | A fájlok kimentek, de nem az új verzió fut | A Pleskben nézd meg, lehúzta-e a `deploy` ágat, majd **App neu starten**. |
| „Check the live site”, más hibával | Az új verzió fut, de valami nem jó rajta | Nézd meg az oldalt. Ha használhatatlan, állj vissza. |

**Kint van egy hibás verzió.** Állj vissza az előző kiadásra: a lépések a README [Visszaállás egy korábbi kiadásra](../README.md#visszaállás-egy-korábbi-kiadásra) részében vannak. Nem kell hozzá újra buildelni, és az adatokhoz nem nyúl.

## Nem mennek a levelek

Jele: nem érkezik meg a megerősítő vagy a jelszó-visszaállító levél. Aki már megerősítette a címét, az foglalni továbbra is tud, az új játékos nem.

1. Kérj magadnak új jelszót a bejelentkező oldalon, és nézd meg a levélszemét mappát is.
2. Ha nem jött meg, keresd a Plesk naplójában a `play: mail failed` sort. Mellette van a levelezőszerver válasza.
3. Ha ilyen sor nincs, de a levél szövege ott van a naplóban, akkor hiányzik az `SMTP_HOST` változó: ilyenkor a szerver csak kiírja a leveleket.
4. Hibás belépésnél (`EAUTH`) vesd össze az `SMTP_*` változókat a Plesk postafiókjával. Ha a jelszót javítottad, indítsd újra az appot.

Ha a levelezőszerver csak átmenetileg nem érhető el, a szerver 1, majd 5, majd 20 perc múlva újra próbálja a levelet (`play: mail failed, tried again in … min`). Ha a negyedik próba sem sikerül, a levelezőszerver végleg elutasítja a levelet, vagy az app közben újraindul, a levél elmarad. Aki megerősítő levélre vár, belépve az oldal tetején kérhet újat („Újraküldés”).

## Elveszett vagy elromlott adat

**Minden eltűnt egyszerre, és a health szerint minden rendben?** Nézd meg a naplóban, van-e `play: no DB_NAME` kezdetű sor. Ha van, az adat megvan, csak az app nem az adatbázist használja: pótold a `DB_*` változókat, majd **App neu starten**. Pótlás után nézd meg, hogy visszajött-e minden.

**Csak egy helyszínt vagy eseményt töröltek?** Ne állíts vissza adatbázist: az appban egy admin visszahozhatja.

**Minden más esetben:**

> **Ez a menet még nincs kipróbálva.** Az adatbázis visszaállítását először egy külön, nem éles adatbázison kell elvégezni.

1. **Ne törölj semmit.** Állítsd le az appot a Pleskben, hogy ne íródjon új adat.
2. Készíts mentést a mostani, hibás állapotról is. Lehet benne olyan adat, ami a régi mentésben nincs.
3. Nézd meg a Pleskben, mikori a legutóbbi mentés. **Ami azóta történt, az a visszaállítással elvész.**
4. Kérj segítséget a tárhelytől, és az adatbázist először egy új, külön adatbázisba töltsd vissza. Ha az jó, adj hozzá jogot az app adatbázis-felhasználójának, állítsd át rá a `DB_NAME` változót, és indítsd el az appot.

Olyan kiadás előtt, amely az adatbázist alakítja át, mindig készíts kézi mentést.

## Kiszivárgott kulcs vagy jelszó

Cseréld le, írd át a Plesk környezeti változóját, majd **App neu starten**.

| Mi szivárgott ki | Hol cseréled | Mi történik utána |
|---|---|---|
| `SESSION_SECRET` | Új véletlen szöveg: `openssl rand -hex 32` | Mindenki kilép, és a már elküldött megerősítő és jelszó-linkek nem működnek. Az értesítések akkor jönnek újra, ha a játékos belépve megnyitja az appot. |
| `DB_PASSWORD` | Plesk, az adatbázis felhasználójánál | Az új jelszóig az app nem éri el az adatbázist, ezért a két lépést egymás után végezd el. |
| `SMTP_PASSWORD` | Plesk, a postafióknál | – |
| `GOOGLE_CLIENT_SECRET` | Google Cloud → Clients | A Google-belépés csak az új kulccsal működik. |
| `CRON_SECRET` | Új véletlen szöveg, vagy töröld: nem kötelező | – |
| Egy admin jelszava | Az appban: „Elfelejtett jelszó” | A fiók minden eszközön kilép. |
| A GitHub-fiók | GitHub: új jelszó, a tokenek visszavonása | Nézd meg a `main` és a `deploy` ág utolsó commitjait: aki oda írhat, az élő oldalt írja át. |

**Ha személyes adat is kikerülhetett** (nevek, e-mail-címek, az adatbázis vagy egy mentése), az adatvédelmi incidens. Írd le, mikor vetted észre, mi kerülhetett ki, és kit érinthet. Az adatvédelmi hatóságnak általában 72 órán belül be kell jelenteni (GDPR 33. cikk), nagy kockázatnál az érintetteket is értesíteni kell. Ha nem vagy biztos benne, kérdezz meg egy adatvédelmi szakembert.

## Baj után

Írd fel röviden: mikor kezdődött, mi volt az ok, mi segített. Ha ez az oldal nem segített, vagy rosszul írt le valamit, javítsd ki.
