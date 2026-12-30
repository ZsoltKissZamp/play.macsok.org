# Claude Code a MACSOK Play projektben

Ez a mappa a Claude Code projektszintű beállítása. Az app működését nem érinti: a build, a tesztek és a kiadás nem használja.

## 1. A konfiguráció célja

- Claude minden munkamenetben ismerje a projekt szabályait, és csak azt töltse be, ami az adott fájlhoz kell.
- Az éles kiadást, az éles adatot és a titkokat véletlenül se lehessen érinteni. A `main` ágra kerülő commit azonnal kiadás.
- A hiba még a munka közben derüljön ki, ne a CI-ben.

Minden elem egy valós kockázatra vagy ismétlődő munkára való. Ami már megvolt (npm-parancsok, CI, tesztek), azt használja, nem ismétli meg.

## 2. Könyvtárstruktúra

```
CLAUDE.md                     minden munkamenetben betöltődik
.claude/
├── README.md                 ez a leírás; Claude magától nem tölti be
├── settings.json             engedélyek és hookok, mindenkinek közös
├── settings.local.json       saját beállítás, nincs verziókezelve (nem kötelező)
├── rules/*.md                szabályok, a megnyitott fájl szerint töltődnek be
├── skills/<név>/SKILL.md     munkafolyamatok, /<név> paranccsal
├── agents/*.md               alügynökök
└── hooks/*.mjs               automatikus ellenőrzések (Node, külső csomag nélkül)
```

## 3. A `CLAUDE.md` szerepe

Ami minden feladathoz kell: mire való az app, hogyan épül fel, milyen parancsok vannak, mi tilos, mikor kész egy munka. Azért rövid, mert minden kérésnél beleszámít a kontextusba. Részletet a `rules/` fájljaiba, üzleti döntést a PLAN.md-be, használati leírást a README.md-be írj.

## 4. A szabályok működése

A `rules/` fájljainak fejlécében a `paths` mondja meg, mely fájlokhoz tartoznak. Akkor töltődnek be, amikor Claude egy ilyen fájlt olvas vagy szerkeszt a saját eszközeivel; parancssori `cat` vagy `sed` esetén nem.

| Szabály | Mikor töltődik be |
|---|---|
| `code-style.md` | minden `.ts` és `.tsx` az `src/`, `server/`, `shared/` mappában: olvashatóság, típusok, küszöbök |
| `shared-logic.md` | `shared/` |
| `backend.md` | az API, a levelek, az értesítések, `shared/api/` |
| `database.md` | `server/storage/`, `docCache.ts`, `shared/types/` |
| `security.md` | belépés, süti, fejlécek, képek, admin végpontok |
| `frontend.md` | `src/` |
| `localization.md` | fordítások, levelek, értesítések, jogi szövegek |
| `testing.md` | `tests/`, a tesztek beállításai |
| `deployment.md` | `.github/`, `package.json`, a szerver indítása |

Amit teszt vagy fordító is kikényszerít, ott a szabály csak az okot és a helyét írja le.

**Mi kényszeríti ki a kódminőséget?**

| Mit | Mi | Hol fut |
|---|---|---|
| típusok, nem használt és elérhetetlen kód, jelölt típusimport | `tsconfig.json` | szerkesztés után, lezáráskor, `npm run build` (CI) |
| elhagyott ígéret, React-hookok | `.oxlintrc.json` (oxlint) | kézzel (`npm run lint`), CI |
| rétegek iránya, `shared/` csomagok nélkül, új importkör | `tests/ui/imports.test.ts` | lezáráskor, `npm test` (CI) |
| függvény és fájl mérete, bonyolultság | `skills/safe-refactor/measure.mjs` | kézzel; csak az újat és a romlottat mutatja, nem buktat |
| elnevezés, felbontás, absztrakció | `code-style.md`, `code-reviewer` | ítélet kérdése, nem gépesíthető |

ESLint nincs: a `typescript-eslint` (2026-12-29-én a 8.79.0) legfeljebb a TypeScript 6.0-t támogatja, a projekt 7-et használ. Helyette oxlint van (2026-12-30), csak ezzel a két szabálykörrel; formázási szabály szándékosan nincs.

## 5. A skillek listája

| Skill | Mire való | Ki indítja |
|---|---|---|
| `feature-development` | új funkció minden rétegben | te vagy Claude |
| `bug-investigation` | hiba oka, bukó teszttel | te vagy Claude |
| `regression-check` | a módosításhoz tartozó tesztek | te vagy Claude |
| `ui-ux-review` | oldalak átnézése képek alapján | te vagy Claude |
| `safe-refactor` | átalakítás változatlan működéssel | te vagy Claude |
| `architecture-audit` | rétegek, szabályok helye, bonyolult részek | csak te |
| `security-audit` | meglévő kód biztonsági átvizsgálása | csak te |
| `release-readiness` | minden CI-lépés kiadás előtt | csak te |
| `project-health` | időszakos állapotfelmérés | csak te |

A „csak te” jelűek hosszan futnak vagy sok tokent használnak, ezért Claude magától nem indítja őket.

**Beépített parancsok, amelyekhez nem készült saját változat:** `/code-review` (kódátnézés, a `CLAUDE.md` szabályai szerint is), `/security-review` (a készülő módosítás biztonsága), `/simplify`, `/init`. Egy ugyanilyen nevű projektskill lecserélné a beépítettet. Teljesítmény- és adatbázis-skill sincs: az elsőt a `tests/api/queries.test.ts` és a `project-health`, a másodikat a `database.md` és az `npm run test:db` fedi le.

## 6. A skillek használata

```
/feature-development Az asztal oldalán látszódjon, hányan várnak a sorban
/bug-investigation A pultnál jóváhagyás után is „vár” állapotú az asztal, Android, tegnap este
/regression-check
/regression-check shared/logic/bar.ts
/ui-ux-review pult
/security-audit jogosultság
/safe-refactor ARCH-001
/architecture-audit pult
/release-readiness
/project-health függőségek
```

A „te vagy Claude” jelűek név nélkül is működnek: egy hibajelentésnél Claude magától is a `bug-investigation` lépéseit követi.

A felület átnézéséhez képkészítő is van, eldobható szerverrel és próbaadattal:

```bash
npm run build && npm run build:server
npx tsx .claude/skills/ui-ux-review/shots.mjs --who pult --theme dark --lang de --width 360 /bar/teszt-klub
```

A küszöb feletti helyek mérése, előfeltétel nélkül:

```bash
node .claude/skills/safe-refactor/measure.mjs                  # amit ez az ág rontott
node .claude/skills/safe-refactor/measure.mjs --all shared/    # a teljes mai állapot
```

## 7. Az alügynökök feladatai

| Alügynök | Feladata | Eszközei |
|---|---|---|
| `security-reviewer` | biztonsági átvizsgálás; a `/security-audit` ezt indítja | olvasás, keresés |
| `architecture-reviewer` | a felépítés átvizsgálása; az `/architecture-audit` ezt indítja | olvasás, keresés, Bash |
| `code-reviewer` | érthető-e a módosítás egy új olvasónak; hibát a `/code-review` keres | olvasás, keresés, Bash |
| `qa-engineer` | tesztfuttatás és a hiányzó esetek keresése, külön kontextusban | olvasás, keresés, Bash |

Kérésre indulnak: „Nézesd át a qa-engineer alügynökkel a módosítást.” Külön kontextusban dolgoznak, ezért a hosszú kimenet nem terheli a beszélgetést, de többlettokenbe kerülnek. Kis módosításhoz elég a `/regression-check`.

A `security-reviewer` technikailag sem tud írni. A többi a Bash miatt tudna, ezt náluk csak az utasítás és a hookok korlátozzák.

Tervező, frontend-, backend- és teljesítményügynök nincs: a beépített Plan ügynök, a `/code-review` és a szabályok ezt lefedik. `code-review` nevű skill sincs, mert lecserélné a beépítettet.

## 8. A hookok működése

| Hook | Esemény | Mit tesz | Ha elromlik |
|---|---|---|---|
| `protect-files.mjs` | fájl szerkesztése előtt | tiltja a `.env`, kulcs, adatbázismentés, generált fájl, `package-lock.json`, `server-data.json` szerkesztését, és a titok beírását bármely fájlba | tilt |
| `guard-bash.mjs` | parancs futtatása előtt | lásd lent | tilt |
| `typecheck.mjs` | szerkesztések után, csomagonként egyszer | a most szerkesztett `.ts`/`.tsx` fájlok típushibáit visszaadja (kb. 2 mp) | továbbenged |
| `quality-gate.mjs` | munkamenet eleje és a válasz vége | ha a kód változott: típusok és az érintett tesztek (2–30 mp) | továbbenged |

**`guard-bash.mjs`**
- Tiltja: push a `main`, `master`, `deploy` ágra; `gh pr merge`, `gh workflow run`, `gh run rerun`; `DB_*` változó beállítása (attól a szerver valódi adatbázisra kapcsol); `.env` olvasása vagy írása; módosító kérés vagy `/api/cron` hívása az élő oldalon.
- Kérdez: minden más push és minden commit előtt. Commit előtt végignézi a változásokat; ha titoknak látszó értéket talál, tilt. A helyét és a fajtáját írja ki, az értékét soha.

**`quality-gate.mjs`**
- A munkamenet elején megjegyzi a kód állapotát, ezért a korábbi, nem commitolt módosításodat nem rója fel.
- Felületi módosításnál a `tests/ui`, szerver- vagy szabálymódosításnál minden vitest-teszt fut. Az adatbázisos és a böngészős teszteket nem futtatja, csak szól, ha kellenek.
- Hibánál visszaküldi Claude-ot javítani: kérésenként legfeljebb kétszer, és ugyanarra a kódra csak egyszer. Végtelen ciklus így nem lehet belőle.
- Az állapotát a rendszer ideiglenes mappájában tartja (`claude-play-macsok-…`), és egy hét után törli.

**Mire nem jók?** Véletlen ellen védenek. A parancs szövegét nézik, ezért egy szkriptbe rejtett műveletet nem látnak. A valódi védelem a `main` ágon egy GitHub-szabály lenne (ruleset: csak PR-rel, sikeres CI után).

**Platform:** Linuxon (WSL2) ellenőrizve. Node kell hozzá a PATH-on. macOS-en várhatóan működik. Windowson WSL-ből használd: a PowerShell-parancsokra a `guard-bash.mjs` nem fut le.

## 9. Jogosultsági szabályok

A `settings.json` három listája; a tiltás erősebb a kérdésnél, a kérdés az engedélynél.

- **Kérdés nélkül:** a projekt tesztjei, típusellenőrzése és buildje. Csak azután él, hogy a mappát megbízhatónak jelölted.
- **Mindig kérdez,** automatikus módban is: commit, push, munkát eldobó git-parancsok, csomag telepítése, `npm run seed` (törli a helyi próbaadatot), távoli gép és adatbázis elérése, a munkafolyamatok, a `.htaccess`, a hookok és a `settings.json` módosítása.
- **Tiltott:** `.env` és kulcsfájlok olvasása és írása, generált fájlok szerkesztése, kiadást indító `gh`-parancsok.

Saját engedélyt a `.claude/settings.local.json` fájlba írj. Projektszintű tiltást az sem old fel.

## 10. MCP-javaslatok

**Aktív MCP-szervert ez a beállítás nem tartalmaz.** Egyik sem szükséges a fejlesztéshez.

| Szerver | Mire lenne jó | Kockázat | Javaslat |
|---|---|---|---|
| Playwright MCP | kézi kattintgatás böngészőben | minden kérésnél több token | nem kell: a repó saját Playwright-tesztjei és a képkészítő elég |
| GitHub MCP | PR-ek, CI-naplók olvasása | hozzáférési token; írási joggal kiadást is indíthat | ha kell, a `gh` program egyszerűbb; csak olvasó tokennel, saját (nem projekt) beállításként |
| Adatbázis-MCP | lekérdezés | éles személyes adat | ne: a helyi JSON-tároló és az eldobható MariaDB elég |

Tokent a repóba ne tegyél. Ha mégis kell szerver, a `.mcp.json` környezeti változóra hivatkozzon (`${VALTOZO}`).

## 11. Karbantartási útmutató

- **Mikor módosíts?** Ha Claude ugyanazt a hibát másodszor követi el, vagy ha egy szabály már nem igaz. Egyszeri esetre ne írj szabályt.
- **Hová?** Minden feladathoz kell: `CLAUDE.md` (maradjon 150 sor alatt). Egy mappához kell: `rules/`. Több lépéses munka: `skills/`. Kivétel nélkül teljesülnie kell: teszt vagy hook.
- **Új böngészős teszt vagy mappa** esetén a `regression-check` táblázata és a `quality-gate.mjs` `testsFor` függvénye együtt változik.
- **Hook módosítása után:** `node --test .claude/hooks/selftest.mjs`. Új tiltáshoz írj esetet arra is, amit továbbra is engednie kell.
- **Havonta:** `/project-health`.
- A repó nyilvános lehet: ide se kerüljön titok, éles adat vagy még nem javított biztonsági hiba leírása.

## 12. Hibaelhárítás

| Jelenség | Ok és teendő |
|---|---|
| Minden szerkesztés és parancs tiltott, „hook error” üzenettel | A védőhook nem indul el, és ilyenkor tilt. Legtöbbször a `node` hiányzik a PATH-ról: `node -v`. VS Code-ban az ablakot is töltsd újra. |
| A tesztek engedélyei nem élnek | A mappa nincs megbízhatónak jelölve. Indítsd el benne egyszer a Claude Code-ot, és fogadd el a kérdést. |
| A hook jogos parancsot tilt | Futtasd te magad a terminálban. Ha gyakori, vegyél fel rá esetet a `selftest.mjs`-ben, és pontosítsd a mintát. |
| Tesztadatot titoknak néz | Írj beszédes értéket (`'sixteen-characters'`): a betűt és számot vegyítő, hosszú érték számít titoknak. |
| A lezáró ellenőrzés zavar | A saját `settings.local.json` fájlban `"disableAllHooks": true` minden hookot kikapcsol, **a védelmet is**. Csak ideiglenesen használd. |
| Egy szabály nem töltődik be | A `/context` mutatja, mi van betöltve. Nézd meg a `paths` mintát. |
| Egy skill nem látszik | `/skills`, majd új munkamenet. A „csak te” jelűt Claude nem ajánlja fel, de `/név` alakban működik. |
| Bármi más | `/doctor`, `/hooks`, `/permissions`, vagy indítás `--debug` kapcsolóval. |

## 13. A konfiguráció ellenőrzése

```bash
# 1. A hookok 78 esete, ideiglenes mappában (kb. 5 mp)
node --test .claude/hooks/selftest.mjs

# 2. A JSON érvényes
node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json','utf8'))"

# 3. A skillek és alügynökök fejléce (ha a claude parancs elérhető)
claude plugin validate --strict .claude/skills
claude plugin validate --strict .claude/agents
```

A munkameneten belül: `/hooks`, `/permissions`, `/skills`, `/context`. Gyors próba: kérd meg Claude-ot, hogy szerkessze a `.env` fájlt. Tiltást kell kapnia.

**Mit ellenőriztünk a létrehozáskor (2026-12-29, Claude Code 2.1.358):** a hookokat, az engedélyeket és a lezáró ellenőrzést valódi Claude Code-dal, elszigetelt másolatban, előre megírt modellválaszokkal. **Mit nem:** macOS, Windows, a CI-n belüli használat, és hogy a modell a szabályokat hosszabb valódi munkában mennyire követi.

**A kódminőségi rész (2026-12-29, ugyanaz a verzió):** az `src/`, `server/`, `shared/` és `tests/` egy-egy fájljának olvasásakor a hozzá tartozó szabály bekerült a modell kérésébe; az új skilleket és alügynököket a Claude Code felsorolta; az importteszt szándékos szabálysértésnél elbukott. **Nem próbáltuk:** az új skillek és alügynökök valódi futását.
