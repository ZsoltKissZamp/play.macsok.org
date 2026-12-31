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
- Folyamatosan frissülő oldal, ha már van rajta adat: `<Stale trouble={res.trouble} />`. Két egymás utáni sikertelen kérés után a fejlécben szól, hogy régi az adat, és magától eltűnik. Az oldal ilyenkor ne cserélje le a tartalmát.
- A megnyitott fül a címben van (`?tab=`), hogy a link megosztható legyen.

- `useMemo`, `useCallback`, `memo` csak mért lassúságnál, vagy ha egy hook függősége miatt azonosnak kell maradnia. Az okot a kód mutassa.
- `useEffect` külső dologhoz kell (időzítő, eseményfigyelő, cím). Ami a propokból és az állapotból kiszámolható, azt rajzoláskor számold ki.

## Hová kerül egy elem

A felépítés oldalanként (funkciónként) tagolt, és így is marad. Az Atomic Design szintjei itt ezeket jelentik, külön `atoms/`, `molecules/` mappa nincs:

| Szint | Helye | Mit tudhat |
|---|---|---|
| atom | `ui/components/`: `controls`, `basics`, `badges`, `Icon` | a propjait és a nyelvet |
| molekula | `ui/components/`: `Dialog`, `Tabs`, `Pager`, `Ask` | ezen felül saját, helyi állapotot |
| organizmus | az oldal mappájában; ha több oldalé: `ui/components/`, a versenyé: `ui/tournament/` | a szakterület adatait |
| váz | `src/app/` | útvonalakat, menüt |
| oldal | `ui/pages/<téma>/…Page.tsx` | lekérést (`usePoll`), műveletet (`useAction`), jogosultságot |

- Új elem az oldala mellé kerül. A `components/` mappába a második oldalnál költözik, amelyik használja.
- Az elem a szükséges adatot kapja, ne az egész választ, ha két mezője kell. Műveletet függvényként kap (`onSave`).
- Üzleti döntést (szabad-e, lejárt-e) a `shared/` függvénye vagy a szerver válasza ad, nem a JSX feltétele.
- Saját hook akkor kell, ha állapotot és mellékhatást fog össze. Puszta számítás sima függvény, teszttel a `tests/ui/` mappában.

## Közös elemek

Ezeket a `tests/ui/` ellenőrzi, saját változatot ne készíts:

| Mire | Mit használj |
|---|---|
| gomb, szegmens, chip, kapcsoló | `Button`, `Segmented`, `Chip`, `Switch` (`controls.tsx`) |
| megerősítés, indoklás, közlés | `useAsk` (`Ask.tsx`); `confirm`, `prompt`, `alert` tilos |
| felugró ablak | `Dialog` |
| „⋯” menü, fülek, lapozás | `Menu`, `Tabs`, `Pager` |
| ikon | `Icon`; emoji csak a sportágaknál és a házirendnél |
| hiba kiírása | `ErrorBox`, máshol `errorText` (ismeretlen kulcsra általános szöveg) |
| üres lista, betöltés, hiányzó oldal | `Empty`, `Loading`, `NotFound` |
| oldalcím | `usePageTitle` |
| időpont kiírása és beírása | `lib/format.ts`, a helyszín időzónájával (`tz` a válaszban); ami nem helyszíné: `HERE` |

A gomb felirata a műveletet nevezi meg („Esemény törlése”), nem „OK”. Kártyánként legfeljebb egy `primary`.

## Stílus

- Betűméret, lekerekítés, térköz és szín csak a `themes.css` változóiból. Új színt mind a hat megjelenésben adj meg, megfelelő kontraszttal.
- A stílusfájlok sorrendje számít (`index.css`). `style={…}` csak számolt értékhez.
- Telefonra tervezünk: 360 px szélességen, a leghosszabb nyelven sem lóghat ki semmi.

## Akadálymentesség

Minden mezőnek és ikongombnak van neve, minden billentyűzettel is elérhető, a fókusz látszik, az állapotot nem csak szín jelzi. Az axe-teszt a `tests/e2e/look.e2e.ts`-ben mind a hat megjelenésen lefut, a WCAG 2.2 AA szabályaival (a célméret is), az oldalakon és a nyitott ablakokon. Új ablakot, menüt vedd fel az „accessible: what opens over the pages” tesztbe.

## Betöltés

- Amit a játékos ritkán nyit meg, a `pages(…)`, a kezelői oldal a `staffPages(…)` függvénnyel töltődik (`src/app/lazyPages.ts`). Kezelői fájlt játékosoldal nem importálhat.
- A fő csomag célja legfeljebb 135 kB gzip (PLAN.md 22.6). Ma nagyobb ennél; a további növekedést a `npm run size` állítja meg (build után, a CI-ben is). A korlátját (`tests/size.mjs`) csak indoklással emeld.

## Új oldal

- [ ] útvonal az `App.tsx`-ben; a régi cím átirányít (`Moved`), mert levelekben és matricákon él tovább
- [ ] a szövegek mind a 16 nyelven
- [ ] az útvonal a `look.e2e.ts` listájában, saját böngészős teszttel
