---
name: architecture-audit
description: A MACSOK Play felépítésének csak olvasó átvizsgálása. Rétegek, üzleti szabályok helye, állapotátmenetek, ismétlődés, bonyolult részek.
argument-hint: "[foglalás | sor | pult | események | versenyek | jogosultság | statisztika | felület | egész]"
disable-model-invocation: true
context: fork
agent: architecture-reviewer
---

# Felépítés átvizsgálása

**Cél:** megtalálni, hol nehéz a kódot megérteni vagy biztonságosan módosítani, és melyik a legkisebb javító lépés.

**Vizsgált terület:** `$ARGUMENTS` (ha üres: az egész).

## Munkafolyamat

1. Olvasd el a `.claude/rules/` fájljai közül a `code-style.md`-t, és ami a területhez tartozik: `shared-logic.md`, `backend.md`, `frontend.md`, `database.md`.
2. Ha megvan a `docs/app-excellence-audit/13_TECHNICAL_DEBT_REGISTER.md`, az ott szereplő leletet ne fedezd fel újra: nézd meg, igaz-e még, és hivatkozz az azonosítójára. A „Megvizsgálva, nem adósság” részt is vedd figyelembe.
3. Mérj: `node .claude/skills/safe-refactor/measure.mjs --all [mappa]` és `npx vitest run tests/ui/imports.test.ts`.
4. Kövess végig egy jellemző műveletet a felülettől a tárolóig, és menj végig a listán.

## Ellenőrzőlista

- **Szabály helye:** ír-e végpont vagy felület állapotot, dönt-e olyanban, ami a `shared/`-be tartozik? Ugyanaz a feltétel hány helyen van leírva?
- **Állapotátmenet:** egy műveleten át történik? Ellenőrzi a kiinduló állapotot? Leírható-e lehetetlen állapot?
- **Mindig igaz feltétel** (egy asztalon egy futó foglalás, egy játékosnak egy foglalás): hol védi a kód, a zárolt dokumentumon belül-e? Melyik teszt rögzíti?
- **Határok:** az infrastruktúra (idő, véletlen, tároló, levél) nem szivárog a szabályokba.
- **Érthetőség:** a mérés első helyei közül melyik valóban nehéz, és melyik csak hosszú?
- **Felület:** az oldal, a közös elem és a hook szerepe elválik?

## Kimenet

Az `architecture-reviewer` alügynök formátuma.
