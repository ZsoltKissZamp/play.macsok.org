---
name: feature-development
description: Új funkció vagy meglévő működés bővítése a MACSOK Play projektben, a szabálytól a szerveren át a felületig, 16 nyelven, tesztekkel. Használd, ha a feladat új végpontot, adatmezőt, szöveget, oldalt vagy üzleti szabályt igényel.
argument-hint: "<a funkció leírása vagy a feladat azonosítója>"
---

# Funkciófejlesztés

**Cél:** a funkció minden rétegben elkészüljön, a meglévő elemekből, a legkisebb módosítással.

**Bemenet:** `$ARGUMENTS`. Ha feladatazonosító (például `FE-001`), a leírása a `docs/app-excellence-audit/15_PRIORITIZED_MASTER_BACKLOG.md` fájlban van, ha megvan a gépen. Ott csak a felhasználó által jóváhagyott feladat kezdhető el.

## Munkafolyamat

### 1. Megértés
- Keresd meg a döntést: `grep -n -i "<téma>" docs/PLAN.md README.md`. Ha a kérés ellentmond neki, kérdezz, mielőtt kódot írsz.
- Keresd meg a leghasonlóbb kész funkciót, és kövesd végig: `shared/` → `server/app/routes/` → `src/ui/pages/` → tesztek. Az új ennek a mintáját követi.
- Írd le magadnak: ki használja (vendég, játékos, pult, helyszín-admin, admin), mit lát, mit nem tehet, mi történik két egyidejű kérésnél és kapcsolat nélkül.

### 2. Szabály (`shared/`)
- Tiszta függvény, teszttel együtt. Az időt és a véletlent paraméterként kapja.
- Hibája `err_…` kulcs a `shared/errors.ts`-ben.

### 3. Szerver
- A végpont menetét és listáját a `.claude/rules/backend.md` adja, az új mezőét és tárolóműveletét a `database.md`. Ezek a fájlok megnyitásakor maguktól betöltődnek.

### 4. Felület
- Közös elemből (`src/ui/components`, `src/ui/lib`) építkezz, állapotokkal együtt: betöltés, üres, hiba, tiltott, kapcsolat nélkül.
- A szövegek mind a 16 nyelven elkészülnek, még ugyanebben a lépésben.

### 5. Lezárás
- `/regression-check`, és a felület nagyobb változásánál `/ui-ux-review`.
- README.md, ha a látható működés változott; PLAN.md, ha üzleti döntés született, dátummal.

## Ellenőrzések

- [ ] A szerver is érvényesíti a szabályt, nem csak a felület.
- [ ] Mind a nyolcféle szereplő azt kapja a végponttól, ami jár neki (`tests/api/endpoints.ts`).
- [ ] Régi adattal is működik: a mező hiányozhat.
- [ ] A már megnyitott, régi felület sem romlik el az új szervertől.
- [ ] Személyes adat: benne van az adatexportban, és a fióktörlés eltünteti (`tests/api/personalData.test.ts`).
- [ ] A lekérdezések száma nem nőtt a gyakori kéréseknél (`tests/api/queries.test.ts`).
- [ ] Nincs új függőség, és nincs a feladathoz nem tartozó módosítás.

## Kimenet

Mi készült el rétegenként, milyen döntést hoztál és miért, mit futtattál és mi lett az eredménye, mi maradt nyitva, és kell-e új beállítás a Pleskben.

## Korlátok

- Nem commitol, nem pushol, és nem kapcsol be kérés nélkül új funkciót a meglévő helyszíneken.
- Ha a feladat több, egymástól független részből áll, részenként haladj, és minden rész után legyen működő állapot.
