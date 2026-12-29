---
paths:
  - "src/**/*.{ts,tsx}"
  - "server/**/*.ts"
  - "shared/**/*.ts"
---

# Olvasható kód

**A mérce:** aki most látja először a kódot, a fájl megnyitása után egy percen belül értse, mit csinál és miért. Ha egy alapelv (DRY, SOLID, kevesebb sor) ezt rontja, az olvashatóság nyer.

## Elnevezés

- A név a szakterület szavát használja, ahogy a kód többi része: `booking`, `hold`, `offer`, `queue`, `bar`. Ugyanarra a dologra ne vezess be második szót.
- A függvény neve megmondja, mit ad vagy mit tesz: `isRunning`, `lockOf`, `checkBeforeEvent` (hibát dob), `approve` (módosít). Aki módosít, ne legyen `get…` vagy `is…` nevű.
- Egybetűs név csak pár soros függvényben jó, ahol a típusa a szomszédos sorban látszik.
- A szám nevet kap: `EVENT_SOON = 3 * 60 * MIN`, nem `10800000` a feltételben.

## Szerkezet

- Egy függvény egy szinten beszél: vagy lépéseket hív egymás után, vagy részletet dolgoz ki.
- Előbb a kivételek és elutasítások, korai kilépéssel; a fő út behúzás nélkül marad.
- A mellékhatás a hívásnál látszik. A számítás tiszta függvény, a beolvasás, írás, levél, óra a szélén marad (`shared/` és `server/app/`).
- Absztrakció a második, valóban azonos okból változó használatnál jár. Hasonló sorok, amelyek más okból változnak, maradjanak külön.
- Függvényekből és kisebb elemekből építkezz. Osztály, öröklés, gyár, általános paraméter csak akkor kell, ha egy mai hívó megköveteli.
- Beállítás, opció, ág „hátha kell” alapon nem készül.

## Küszöbök

Függvény 40 sor, fájl 300 sor, kognitív bonyolultság 10, mélység 3, paraméter 3. Afölött **nézd át, ne automatikusan bontsd**:

- Bontsd, ha a kiemelt rész önálló nevet kap, amely többet mond a kódjánál, vagy külön tesztelhető.
- Hagyd egyben, ha egy téma, felülről lefelé olvasható (űrlap mezői, egymás utáni ellenőrzések, adat összeállítása).
- Rossz bontás: egyszer hívott, továbbadó burkoló; `helper2`; öt fájl egy gondolathoz.
- Több paraméternél a `(doc, ki, mit, now)` sorrend a `shared/` szokása, maradhat. Két egymás melletti azonos típusú vagy logikai paraméter helyett inkább objektum kell.

Mérés: `node .claude/skills/safe-refactor/measure.mjs` csak azt mutatja, amit a módosítás rontott. Ami indokoltan marad küszöb felett, azt az összefoglalóban említsd meg.

## Típusok

- **Lehetetlen állapot ne legyen leírható.** Ha egy mező csak bizonyos állapotban létezik, új típusnál megkülönböztetett unió kell (minta: `NowView` a `shared/api/me.ts`-ben), nem sok `?`. Tárolt dokumentumnál a régi adat miatt marad az elhagyható mező.
- Zárt értékkészlet: `as const` tömb, és abból a típus (`BOOKING_MINUTES`). Minden értékre kötelező leképezés: `Record<Unió, …>`, így az új értéket a fordító kéri számon.
- Kívülről jövő adat `unknown`, típusőr szűkíti (`isStr`, `isLang`). Az `as` nem ellenőriz semmit: csak közvetlenül ellenőrzés után, vagy a típusrendszer ismert hiányánál.
- `!` helyett új kódban keresés és elutasítás: `find(…) ?? fail('err_not_found', 404)`.
- `readonly` ott kell, ahol közös vagy állandó adatot adsz ki. Helyi változóra zaj.
- Exportált függvény visszatérési típusát írd ki, ha a törzséből nem olvasható le azonnal.

## Hibák

- Várt elutasítás: `fail('err_…')`. Váratlan hiba: menjen tovább, ne nyeld el.
- Üres `catch` nincs. Ha a hiba valóban nem számít, a megjegyzés mondja meg, miért.
- Hibát ott kezelj, ahol tenni lehet vele valamit, ne minden szinten.

## Meglévő kód módosítása

- A feladathoz nem tartozó részt ne szépítsd. Ha útban van, előbb külön lépésben alakítsd át: `/safe-refactor`.
- Új technikai adósságot (küszöb feletti rész, ideiglenes megoldás, megismételt szabály) az összefoglaló nevezzen meg, a megszüntetése feltételével.
