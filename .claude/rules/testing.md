---
paths:
  - "tests/**/*.{ts,mjs}"
  - "vite.config.ts"
  - "playwright.config.ts"
---

# Tesztek

## Hová kerül a teszt

- Szabály: a `shared/` mappájával azonos csoport (`tests/logic`, `events`, `engine`, `games`, `location`, `account`).
- Végpont: `tests/api/`, a `setup.ts` (egy szerver, saját óra, `tick`) vagy a `world.ts` (kész világ, nyolc szereplővel) segítségével.
- Tároló: `tests/storage/contract.ts`, mindkét megvalósításra.
- Felület kódja böngésző nélkül: `tests/ui/`. Folyamat: `tests/e2e/*.e2e.ts`.

## Vitest

- A teszt neve angol mondat arról, mi igaz („a session with a wrong signature is none”).
- Az idő rögzített. Várakozás helyett `tick`, a háttérben futó dologra `settle()`.
- Az API-tesztek MariaDB-n is lefutnak (`npm run test:db`): ne építs a memóriás tároló belsejére.
- A `tests/ui/` több tesztje a forrásfájlokat olvassa (stílusok, kulcsok, ikonok, importok). Ha ilyen bukik, a kódot igazítsd, ne a mintát.
- Az `imports.test.ts` a rétegek irányát és az importköröket nézi. Kör nem lehet, kivétellista nincs: a közös részt emeld külön fájlba.

## Playwright

- A tesztek a lefordított appot nézik: forrásváltozás után `npm run build && npm run build:server` kell.
- Egy szerver és egy adathalmaz az összes teszté (`workers: 1`). Amit a teszt megváltoztat, azt állítsa vissza (`giveBack`), vagy dolgozzon saját szereplővel (`newPerson`) és saját eseménnyel.
- Előkészítés API-n (`call`), a vizsgált lépés a felületen. A `fixtures.ts` magától hibának veszi az összeomló oldalt, az 5xx választ és a böngésző saját ablakát.
- Elem keresése szerep és felirat szerint. Fix idejű várakozás nincs: `expect(…)` vár.
- A foglalás, a pult, a játék, a jelentkezés és a verseny tesztje a CI-ben WebKiten is fut. Helyben: `E2E_WEBKIT=1 npx playwright test --project webkit` (telepített WebKit kell hozzá).
- Hiba után a nyom: `npx playwright show-trace test-results/…/trace.zip`.

## Tilos

Teszt kihagyása (`skip`, `only`), korlát csökkentése, időkorlát emelése ok nélkül, éles oldal vagy éles adatbázis használata. A `TEST_DB_*` változókat csak a `tests/db.mjs` állítja be.
