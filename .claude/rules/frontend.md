---
paths:
  - "src/**/*.{ts,tsx,css}"
  - "index.html"
  - "public/look.js"
---

# Felület (`src/`)

## Adat és állapot

- Lekérés: `usePoll` (oldal adatai), művelet: `useAction` (egyszerre egy, a hibáját is tartja), a belépett felhasználó: `useMe`. Külön állapotkezelő könyvtár nincs, ne vezess be.
- A művelet válasza a friss nézet: tedd be a `usePoll` `set` függvényével, ne kérdezz újra.
- Változatlan adat ugyanaz az objektum (ETag), ezért a lekérdezés nem rajzol újra. Ami az órától függ, az `useNow`-t használjon. Időhöz a `serverNow()` kell, a telefon órája téves lehet.
- Hibát az `ErrorBox` mutat, a szerver kulcsából. A hálózati hiba is ide jön (`err_network`).
- A megnyitott fül a címben van (`?tab=`), hogy a link megosztható legyen.

## Közös elemek

Ezeket a `tests/ui/` ellenőrzi, saját változatot ne készíts:

| Mire | Mit használj |
|---|---|
| gomb, szegmens, chip, kapcsoló | `Button`, `Segmented`, `Chip`, `Switch` (`controls.tsx`) |
| megerősítés, indoklás, közlés | `useAsk` (`Ask.tsx`); `confirm`, `prompt`, `alert` tilos |
| felugró ablak | `Dialog` |
| „⋯” menü, fülek, lapozás | `Menu`, `Tabs`, `Pager` |
| ikon | `Icon`; emoji csak a sportágaknál és a házirendnél |
| üres lista, betöltés, hiányzó oldal | `Empty`, `Loading`, `NotFound` |
| oldalcím | `usePageTitle` |

A gomb felirata a műveletet nevezi meg („Esemény törlése”), nem „OK”. Kártyánként legfeljebb egy `primary`.

## Stílus

- Betűméret, lekerekítés, térköz és szín csak a `themes.css` változóiból. Új színt mind a hat megjelenésben adj meg, megfelelő kontraszttal.
- A stílusfájlok sorrendje számít (`index.css`). `style={…}` csak számolt értékhez.
- Telefonra tervezünk: 360 px szélességen, a leghosszabb nyelven sem lóghat ki semmi.

## Akadálymentesség

Minden mezőnek és ikongombnak van neve, minden billentyűzettel is elérhető, a fókusz látszik, az állapotot nem csak szín jelzi. Az axe-teszt a `tests/e2e/look.e2e.ts`-ben mind a hat megjelenésen lefut.

## Betöltés

- Amit a játékos ritkán nyit meg, a `pages(…)`, a kezelői oldal a `staffPages(…)` függvénnyel töltődik (`src/app/lazyPages.ts`). Kezelői fájlt játékosoldal nem importálhat.
- A fő csomag célja legfeljebb 135 kB gzip (PLAN.md 22.6). A CI ezt nem méri: nagyobb változásnál nézd meg a `npm run build` kimenetét.

## Új oldal

- [ ] útvonal az `App.tsx`-ben; a régi cím átirányít (`Moved`), mert levelekben és matricákon él tovább
- [ ] a szövegek mind a 16 nyelven
- [ ] az útvonal a `look.e2e.ts` listájában, saját böngészős teszttel
