---
name: bug-investigation
description: Hiba okának felderítése a MACSOK Play projektben, reprodukálással és bukó teszttel, a javítás előtt. Használd hibajelentésnél, váratlan viselkedésnél, elbukó vagy időnként elbukó tesztnél.
argument-hint: "<mi történt, hol, kivel, mikor; hibaüzenet>"
---

# Hibakeresés

**Cél:** a hiba bizonyított oka, és egy teszt, amely a javítás nélkül elbukik.

**Bemenet:** `$ARGUMENTS`. Kell hozzá, hogy mi történt, mit vártak helyette, melyik oldalon és milyen szereplővel. Ami hiányzik, azt előbb a kódból és a tesztekből próbáld kideríteni, és csak azt kérdezd meg, ami onnan nem látszik.

## Munkafolyamat

1. **Keresd meg a kódot** a hibaüzenetből. A képernyőn látott szöveg → kulcs (`grep -rn "<szöveg>" src/i18n`) → `err_…` kulcsnál az a szabály, amelyik adja (`grep -rn "err_…" shared server`).
2. **Nézd meg, szándékos-e:** `grep -n -i "<téma>" docs/PLAN.md`, és `git log -S "<részlet>" --oneline -- <fájl>`.
3. **Reprodukáld a legolcsóbb szinten,** ahol a hiba még látszik:

   | Szint | Hogyan |
   |---|---|
   | szabály | egységteszt a `tests/<mappa>`-ban, kitalált dokumentummal (`tests/helpers/docs.ts`) |
   | végpont, jogosultság, idő múlása | API-teszt a `tests/api/setup.ts` szerverével, `tick` lépteti az órát |
   | adatbázis, egyidejű kérések | ugyanaz a teszt MariaDB-n: `npm run test:db` |
   | felület | böngészős teszt, vagy külön szerver friss adattal: build után `PORT=3979 node tests/e2e/server.mjs` |

4. **Szűkítsd:** egyszerre egy dolgot változtass, és minden feltevést mérés erősítsen meg. Ha három feltevés megdőlt, írd össze, mit tudsz biztosan, és kezdd onnan.
5. **Nevezd meg az okot** fájllal és sorral: milyen bemenetnél mi történik, és miért.
6. **Bukó teszt, utána a legkisebb javítás.** Az okot javítsd, ne a tünetet. Nézd meg, ugyanez a minta előfordul-e máshol; ha igen, jelezd.
7. **Igazold:** a teszt a javítás nélkül bukik, azzal átmegy. Végül `/regression-check`.

## Gyakori okok ebben a projektben

- **Régi adat a képernyőn:** a felület időnként újrakérdez, és a változatlan válasz 304. Nézd meg, hogy a módosító kérés visszaadja-e a friss nézetet.
- **Az idő csúszik:** a visszaszámlálás a szerver órájához igazodik, nem a telefonéhoz. Óraátállításkor a helyszín időzónája számít.
- **„Cannot assign to read only property”:** a lista dokumentumai közösek és fagyasztottak. Másolat (`structuredClone`) kell.
- **Csak élesben jelentkezik:** régi alakú dokumentum hiányzó mezővel, két egyidejű kérés, vagy a Passenger által leállított, majd újraindított szerver.
- **Csak iPhone-on jelentkezik:** WebKit (`E2E_WEBKIT=1`), kamera, mentett süti, értesítés csak telepített appban.
- **Időnként elbukó böngészős teszt:** egy szerveren osztoznak, ezért az előző teszt otthagyott foglalása is lehet az ok. Várakozást ne tegyél bele, a hiányzó feltételt várd meg.
- **`429`:** a kéréskorlát címenként számol, a helyi próbák egy címről jönnek.

A szerver saját naplóüzenetei `play: ` kezdetűek.

## Kimenet

```
Tünet: …
Ok: <fájl:sor> – …
Bizonyíték: <a teszt neve, és a kimenete javítás előtt / után>
Javítás: …
Hasonló hely: … / nem találtam
Nem ellenőriztem: …
```

## Korlátok

- Éles adatot, éles naplót nem kér le. Ha kell belőle valami, megmondja a felhasználónak, mit nézzen meg.
- Nem reprodukált hibára nem mondja, hogy javítva van. Ilyenkor a legvalószínűbb okot és az eldöntéséhez szükséges adatot írja le.
- A helyi `server-data.json` a felhasználó adata: az `npm run seed` törli, ezért helyette a külön szervert használja.
