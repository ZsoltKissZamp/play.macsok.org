---
paths:
  - "shared/**/*.ts"
---

# Közös szabályok (`shared/`)

- **Tiszta függvények egy dokumentum fölött.** A függvény megkapja a dokumentumot (`LocationDoc`, `PlayEvent`, `Game`), és helyben módosítja. A szerver tranzakción belül hívja, ezért nem lehet benne `await`, hálózat vagy tárolóhívás.
- **Az idő paraméter** (`now: number`, ezredmásodperc). `Date.now()` csak alapértékként, a versenymotorban szerepel; új szabályban ne használd. A véletlen is paraméter (`rng`), hogy a teszt rögzíthesse.
- **Állapotot nem tárolunk, ha kiszámolható.** Az asztal állapota mindig a foglalásokból és a sorból adódik (`logic/state.ts`). Ne vezess be olyan mezőt, amelyet valakinek időre frissítenie kellene.
- **Egy szabály egy helyen.** Mielőtt feltételt írsz, keresd meg a meglévőt (`isRunning`, `lockOf`, `isOfficial`, `bannedHere`…). A szerver és a felület is ezt hívja, nem a mezőket hasonlítja össze.
- **Állapotot csak a hozzá tartozó művelet ír** (`approve`, `reject`, `setStatus`), és maga ellenőrzi, honnan szabad oda lépni. Kettőnél több lehetséges átmenetnél táblázat kell, a minta az `events/editing.ts` `NEXT` állandója. Állapotgép-könyvtár nem kell.
- **Elutasítás: `fail('err_…', státusz)`.** Az új kulcsot vedd fel az `errors.ts` listájába. A fordító ezután mind a 16 nyelven kéri a szövegét az `src/i18n/` fő fájljaiban, nem a `staff/` mappában.
- **Előbb minden ellenőrzés, utána a módosítás.** Félig módosított dokumentum hibánál nem maradhat.
- **Kifelé nézet megy, nem dokumentum.** Az `api/` típusai és a `views.ts` függvényei döntik el, ki mit lát. Új mezőnél gondold végig, láthatja-e vendég, játékos, pultos.
- **Név másolata személyes adat.** Ahol felhasználó neve új helyre kerül, onnan a fióktörlésnek is el kell tüntetnie (`account/privacy.ts`), és az adatletöltésbe is bele kell kerülnie.
- Egy mappa `index.ts`-e mondja meg, mi látszik kívülről: az új függvényt ott add ki. A `types/` fájlok csak típust és állandót tartalmaznak.

## Verziószámok

Ezek emelése minden felhasználót újbóli elfogadásra kényszerít, ezért csak kifejezett kérésre emeld: `RULES_VERSION` (`types/common.ts`), `TERMS_VERSION` és `NOTICE_VERSION` (`account/legal.ts`).

## Tesztek

A mappával azonos nevű tesztcsoport (`tests/logic`, `tests/events`, `tests/engine`…). A foglalás, az események és a versenymotor változásánál a `random.test.ts` fájlok véletlen, rögzített kezdőértékű végigjátszásai a legjobb regressziós teszt: új lebonyolítási rendszert vagy műveletet oda is vegyél fel.
