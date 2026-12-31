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

0. A PR-en lefut a `.github/workflows/check.yml`: ugyanaz az ellenőrzés, mint kiadáskor, a `main` akkori állapotával összeolvasztva. Nem ad ki semmit.
1. Commit a `main` ágon (PR beolvasztása): elindul a `.github/workflows/deploy.yml`.
2. Ha egy PR zöld `check.yml`-futása pontosan ezeket a fájlokat tesztelte (azonos git-fa, `.github/tested-run.sh`), az ott épített app megy ki, új teszt nélkül. Különben a kiadás meghívja a `check.yml`-t: `npm ci`, `npm run lint`, `npm test`, `npm run coverage`, build, a letöltött fájlok mérete (`npm run size`), majd böngészős tesztek Chromiumon (három részben: a `look.e2e.ts` külön) és WebKiten (két részben: az `events.e2e.ts` külön). Kézi indításkor mindig minden lefut. Ami itt elbukik, nem megy ki. A böngészőt a `.github/install-browser.sh` telepíti: ha a csomagok 3 perc alatt nem érkeznek meg, másik kiszolgálóra vált.
3. A kész fájlok (`app.js`, `public/`, `version.txt`) új commitként a `deploy` ág tetejére kerülnek, a Plesk ezt húzza le.
4. A Pleskben az appot újra kell indítani. A `tests/live.mjs` 15 percig várja az új verziót, és csak olvas.

## Mire figyelj

- **Éles beavatkozás nincs:** push a `main` vagy `deploy` ágra, PR beolvasztása, munkafolyamat indítása vagy újrafuttatása, `/api/cron` hívása a felhasználó dolga. A hookok ezeket le is tiltják.
- Az élő oldalt csak olvasni szabad (`/api/health`).
- A futtatási környezet Node 20 vagy újabb: a `build:server` `--target=node20` kapcsolója a nyelvi elemeket átírja, a hiányzó Node-API-t nem pótolja.
- Új környezeti változó: legyen működő alapértéke, kerüljön a `server/main.ts` fejlécébe és a README.md táblázatába, és szólj, hogy a Pleskben fel kell venni.
- Az Actions-lépések commit-azonosítóra rögzítettek. Új lépésnél is így legyen, és a `permissions` a lehető legszűkebb maradjon.
- A régi és az új verzió egy ideig együtt él: a már megnyitott oldalak a régi felületet futtatják az új szerverrel. Az API változása legyen bővítő.

Ha a kiadás menete, egy környezeti változó vagy egy induláskori hibaüzenet változik, a `docs/OPERATIONS.md` is változik.

## Visszaállás

- A `deploy` ág megőrzi a korábbi kiadásokat. A `.github/workflows/rollback.yml` újraépítés nélkül visszateszi a megadottat, a lépések a README.md-ben vannak. A `deploy` ágra ezért soha nem kerül `push -f`.
- Utána a hibás commitot a `main`-en is vissza kell vonni (`git revert`), különben a következő kiadással újra kimegy.
- Adatot ez nem állít vissza, ezért a sémaváltozás legyen bővítő: az előző kiadásnak is működnie kell vele. Az adatbázis mentése a tárhely feladata, a repóban nincs hozzá eszköz.
