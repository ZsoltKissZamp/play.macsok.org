---
paths:
  - "server/storage/**/*.ts"
  - "server/docCache.ts"
  - "shared/types/**/*.ts"
  - "shared/logic/upkeep.ts"
  - "tests/storage/**/*.ts"
---

# Adattárolás

## A szerkezet

- Egy helyszín, egy esemény és egy játék egy-egy JSON-dokumentum a `data` oszlopban. Külön oszlop csak az, amire keresünk vagy rendezünk.
- A `play_events` tábla a **napló**; az események a `play_event_docs` táblában vannak.
- A `Storage` felület (`types.ts`) két megvalósítása, a `mysql.ts` és a `memory.ts`, kívülről azonosan viselkedik.

## Módosítás és egyidejűség

- Dokumentum csak `updateLocation`, `updatePlayEvent`, `updateGame`, `updateUser`, `updateFeedback` hívással változhat: ezek `SELECT … FOR UPDATE` zárral, tranzakcióban futnak. Külön olvasás, majd írás elveszít egy párhuzamos foglalást.
- A helyszínek és az események `updated_at` értéke minden íráskor nő, a gyorsítótár (`docCache.ts`) ebből látja a változást. Aki új SQL-lel ír ezekbe a táblákba, annak is növelnie kell.
- Két dokumentumot egy tranzakció nem zárol: a több helyszínt érintő szabályt az előtte beolvasott állapot ellenőrzi.
- Zárolási sorrend és rés-zár: csak a valóban változó sorokat írd (lásd az `indexQr` megjegyzését), különben két egyidejű kérés holtpontra jut.
- Lekérdezésbe érték mindig `?` helyőrzővel kerül. `LIKE` mintában a szöveget a `likeEscape` védi.

## Séma és régi adat

- Nincs külön migrációs eszköz: a táblákat és új oszlopokat a `mysqlStorage` hozza létre induláskor. A lépés legyen ismételhető, és bírja, ha két szerverfolyamat egyszerre indul (lásd `google_sub`, `ER_DUP_FIELDNAME`).
- Új mező a dokumentumban: legyen elhagyható (`?`), vagy a helyszínnél kapjon alapértéket az `upgradeDoc`-ban. Az éles adatban a régi alak is ott van.
- **A visszaállás miatt a változás csak bővítő lehet.** Az előző verziónak is el kell olvasnia az új adatot, mert a szerver frissítés nélkül, visszagörgetéskor is ugyanazt az adatbázist használja. Mező átnevezése, törlése, új jelentése: előbb egyeztess.
- Éles adatbázishoz ne kapcsolódj, éles adatot javító parancsot ne futtass. Ha adatjavítás kell, írd le a felhasználónak.

## Új tárolóművelet

- [ ] `types.ts`: a művelet, egy mondattal arról, mit ígér
- [ ] mindkét megvalósítás, azonos sorrenddel és üres esettel (üres lista, nem létező azonosító)
- [ ] `tests/storage/contract.ts`: a teszt mindkét tárolón lefut
- [ ] MySQL-sajátosság (ékezet, `%`, egyidejűség): `tests/storage/storage.test.ts`
- [ ] `npm run test:db` zöld; más verzióval: `DB_IMAGE=mysql:8.4 npm run test:db`
