---
paths:
  - ".github/**"
  - "package.json"
  - "server/main.ts"
  - "server/static.ts"
  - "public/.htaccess"
  - "tests/live.mjs"
---

# Kiadás és üzemeltetés

## Hogyan kerül ki egy változás

1. Commit a `main` ágon (PR beolvasztása): elindul a `.github/workflows/deploy.yml`.
2. `npm ci`, `npm test`, `npm run coverage`, build, majd böngészős tesztek Chromiumon (két részben) és WebKiten. Ami itt elbukik, nem megy ki.
3. A `deploy` ág felülíródik a kész fájlokkal (`app.js`, `public/`, `version.txt`), a Plesk ezt húzza le.
4. A Pleskben az appot újra kell indítani. A `tests/live.mjs` 15 percig várja az új verziót, és csak olvas.

## Mire figyelj

- **Éles beavatkozás nincs:** push a `main` vagy `deploy` ágra, PR beolvasztása, munkafolyamat indítása vagy újrafuttatása, `/api/cron` hívása a felhasználó dolga. A hookok ezeket le is tiltják.
- Az élő oldalt csak olvasni szabad (`/api/health`).
- A futtatási környezet Node 20 vagy újabb: a `build:server` `--target=node20` kapcsolója a nyelvi elemeket átírja, a hiányzó Node-API-t nem pótolja.
- Új környezeti változó: legyen működő alapértéke, kerüljön a `server/main.ts` fejlécébe és a README.md táblázatába, és szólj, hogy a Pleskben fel kell venni.
- Az Actions-lépések commit-azonosítóra rögzítettek. Új lépésnél is így legyen, és a `permissions` a lehető legszűkebb maradjon.
- A régi és az új verzió egy ideig együtt él: a már megnyitott oldalak a régi felületet futtatják az új szerverrel. Az API változása legyen bővítő.

## Visszaállás

A `deploy` ág minden kiadáskor előzmények nélkül íródik felül, ezért nincs mire visszalépni rajta. A visszaállás útja: a hibás commit visszavonása (`git revert`) a `main`-en, ami új kiadást indít. Adatot ez nem állít vissza, ezért kell a sémaváltozásnak bővítőnek lennie. Az adatbázis mentése a tárhely feladata, a repóban nincs hozzá eszköz.
