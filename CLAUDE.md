# MACSOK Play

Ingyenes csocsóasztal-foglalás a helyszínen: a játékos beolvassa az asztal QR-kódját, a pult jóváhagyja és kiadja a labdát, ekkor indul az idő. Erre épül a várólista, a játékstatisztika, az események és a versenyek. Éles oldal: https://play.macsok.org

- [README.md](README.md): mit tud az app, fejlesztés, telepítés.
- [PLAN.md](docs/PLAN.md): az üzleti döntések és az okuk. A kód megjegyzései szakaszszámmal hivatkoznak rá („PLAN.md 16.”). Hosszú, ezért ne olvasd végig: `grep -n '^##' docs/PLAN.md`, majd csak a kellő szakasz.
- [OPERATIONS.md](docs/OPERATIONS.md): mi a teendő, ha az élő oldallal baj van.
- `docs/app-excellence-audit/15_PRIORITIZED_MASTER_BACKLOG.md`, ha megvan a gépen: az egyetlen feladatlista. Csak a felhasználó által jóváhagyott feladatot kezdd el.
- [.claude/README.md](.claude/README.md): ez a Claude Code-beállítás.

Ha a dokumentáció és a kód eltér, a kód és a tesztjei az irányadók. Az eltérést jelezd.

## Technológia

- Felület: React 19, TypeScript (strict), Vite, react-router (HashRouter). Saját CSS, UI-keretrendszer nélkül.
- Szerver: Hono, Node.js, egyetlen fájlba csomagolva. Élesben Node 20 vagy újabb fut, a CI-ben 22, helyben lehet ennél frissebb: csak Node 20-ban is meglévő API-t használj.
- Adat: élesben MariaDB 10.6, fejlesztéskor JSON-fájl (`server-data.json`).
- Tesztek: Vitest, Playwright, axe. Oxlint, de csak a React-hookokra és az elhagyott ígéretekre (`.oxlintrc.json`); kivétel csak indoklással. Formázó nincs: a környező kód stílusát kövesd. Az importok irányát teszt nézi.

## Felépítés

| Mappa | Felelőssége |
|---|---|
| `shared/` | Az üzleti szabályok tiszta függvényekként, az adattípusok, az API válaszainak típusai, a hibakulcsok |
| `server/app/` | Az API: `routes/` a végpontok, `context/` a jogosultság, betöltés, módosítás, `middleware.ts` a minden kérésre érvényes rész |
| `server/storage/` | Adattárolás: `mysql.ts` élesben, `memory.ts` fejlesztéskor és a tesztekben |
| `server/mail/`, `server/push/` | Levelek és értesítések |
| `src/` | A felület: `app/` a váz, `api/` a szerverkapcsolat, `ui/` az oldalak és közös elemek, `i18n/` a szövegek |
| `tests/` | Minden teszt, a fenti mappákkal azonos néven; `e2e/` a böngészős |

A függőség iránya: `src → shared ← server`. A `src/` és a `server/` nem importálja egymást. A `shared/` csak önmagát importálja, külső csomagot, Node- és böngésző-API-t nem. Új importkör nem keletkezhet.

## Parancsok

| Parancs | Mit ellenőriz | Idő |
|---|---|---|
| `npm run typecheck` | típusok | 2 mp |
| `npm run lint` | elhagyott ígéret, React-hookok | 1 mp |
| `npx vitest run tests/ui` | nyelvek, stílusszabályok, importhatárok, segédfüggvények | 2 mp |
| `npm test` | minden egység- és API-teszt, memóriás tárolón | 25 mp |
| `npm run test:db` | tároló, API és push eldobható MariaDB-n (Docker) | 35 mp |
| `npm run coverage` | minden vitest-teszt MariaDB-n, lefedettségi korláttal, mint a CI | 45 mp |
| `npm run size` | a letöltött fájlok mérete a korláton belül van-e (`npm run build` után) | 1 mp |
| `npm run e2e` | build, majd minden böngészős teszt | több perc |

Egy böngészős teszt: `npm run build && npm run build:server && npx playwright test booking --project chromium`. A Playwright a lefordított appot nézi, ezért előtte mindig build kell.

## Alapelvek

1. **Üzleti szabály a `shared/`-be kerül**, a szerver érvényesíti, a felület csak megmutatja. Ami csak a felületen van ellenőrizve, az nincs ellenőrizve.
2. **Minimális módosítás.** Csak azt változtasd, amit a feladat kér. Kapcsolódó hibát jelezz, de ne javíts kérés nélkül.
3. **A PLAN.md döntéseit ne fordítsd meg.** Ha a feladat ütközik eggyel, kérdezz.
4. **Nincs új függőség** kérés nélkül. A telepített csomagokkal vagy néhány sor saját kóddal oldd meg.
5. **Új kód előtt keresd meg a meglévőt**: a közös elemek és segédek nagy része már kész.

## Kódstílus

- **Emberi olvasónak írunk:** az érthetőség fontosabb a rövidségnél és a mintáknál. Elnevezés, szerkezet, küszöbök, típusok: [.claude/rules/code-style.md](.claude/rules/code-style.md), kódfájl megnyitásakor magától betöltődik.
- A kód megjegyzései és a commitüzenetek angolok: rövid, teljes mondat arról, miért van így. Új fájl egy-két soros leírással kezdődik.
- A dokumentáció magyar. A felület szövegei fordítási kulcsok, a forrásnyelv a magyar.
- `any` és `@ts-ignore` nem kerül új kódba. Aszinkron hívást, amire nem várunk, `void` jelöl.

## Tesztelés

- Viselkedés változik: teszt is változik, ugyanabban a lépésben. Hibajavításhoz olyan teszt kell, amely a javítás nélkül elbukik.
- Meglévő tesztet csak akkor írj át, ha a szabály szándékosan változott. Zöldítésért soha.
- A lefedettségi korlátok (`vite.config.ts`) csak felfelé mozdulhatnak.
- Hogy melyik fájlhoz melyik teszt tartozik: `/regression-check`.

## Biztonság és adat

- Minden végpont maga ellenőrzi a jogosultságot (`needUser`, `needActive`, `needStaff`, `needLocalAdmin`, `needAdmin`), és szerepel a `tests/api/endpoints.ts` táblázatában.
- Titkot, jelszót, éles adatot ne írj fájlba, naplóba, válaszba. Az éles beállítások a Plesk környezeti változói; helyben `DB_*` változót ne állíts be, mert attól a szerver valódi adatbázisra kapcsol.
- Módosítás csak a tároló `update…` műveletein át, mert azok tranzakcióban zárolnak.
- Az éles adatbázisban régi dokumentumok is vannak: új mező legyen elhagyható, vagy kapjon alapértéket.

## Nyelvek

Minden új vagy módosított szöveg mind a 16 nyelven elkészül, azonos `{paraméterekkel}`. A kezelői oldalak szövegei az `src/i18n/staff/` mappába kerülnek.

## Kiadás

- **A `main` ágra kerülő commit azonnal éles kiadást indít.** Ezért a `main`-re és a `deploy` ágra Claude nem pushol, PR-t nem olvaszt be, munkafolyamatot nem indít: ezt a felhasználó teszi meg.
- Commit és push csak kérésre, külön ágon.

## Dokumentáció

Ha a látható működés, egy parancs, környezeti változó vagy üzleti döntés változik, a README.md vagy a PLAN.md érintett része is változik. A PLAN.md-ben a régi döntést ne töröld: dátummal írd mellé az újat.

## Mielőtt késznek mondod

1. `npm run typecheck` és az érintett tesztek zöldek. Ezt a lezáró hook is lefuttatja. A `npm run lint` is zöld; ezt a hook nem futtatja.
2. `server/storage/` változott: `npm run test:db`. A felület folyamata változott: az érintett böngészős teszt.
3. Új végpont, szöveg, hibakulcs vagy mező: a hozzá tartozó szabályfájl listája teljesült.
4. A `git diff` csak a feladathoz tartozó változást tartalmaz.
5. Több függvényt érintő módosításnál a `node .claude/skills/safe-refactor/measure.mjs` minden találatát átnézted.
6. Az összefoglaló megmondja, mit futtattál, mi lett az eredménye, mit nem ellenőriztél, és milyen új technikai adósság maradt.
