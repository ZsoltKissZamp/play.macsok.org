---
paths:
  - "server/app/**/*.ts"
  - "server/push/**/*.ts"
  - "server/mail/**/*.ts"
  - "server/main.ts"
  - "shared/api/**/*.ts"
---

# Szerver és API (`server/`)

## Egy végpont menete

1. Betöltés: `loadDoc` (a törölt helyszín 404), eseménynél a `context/events.ts` segédei.
2. Jogosultság: `needUser` / `needActive` / `needStaff` / `needLocalAdmin` / `needAdmin`. A tiltott felhasználót a `needUser` még átengedi: ahol nem szabad, `needActive` kell.
3. Korlát: `limit(actionLimit(…))`, feltöltésnél `uploadLimit`, belépésnél `authLimit` (egy ember) és `networkLimit` (mindenki egy IP-címről, például a helyszín wifijén), levélnél `mailLimit`.
4. Törzs: `body<T>(c)`, utána minden mező kézi ellenőrzése (`isStr`, `Array.includes` a megengedett értékekre). A `T` csak ígéret, a kliens bármit küldhet.
5. Módosítás: `update(id, fn)`, amelyben a `shared/` szabálya fut. A kívülről kellő adatot (felhasználó, más helyszínek) előtte olvasd be, mert az `fn` szinkron.
6. Napló: helyszín módosításánál az `update` függvényének második paramétere, `logWith({ kind, … })`: a módosítással egy tranzakcióban íródik, így vagy mindkettő megvan, vagy egyik sem. Eseménynél a `changeEvent` `logWith`-je az `eventLine(…)` sorát kapja, felhasználónál és játéknál a tároló `update…` `logWith`-je a `logLine(…)` sorát, létrehozásnál a `create…`, sportágnál és asztaltípusnál a `put…` és a `delete…` utolsó paramétere. Külön `log({ kind, … })` csak annak, ami egyiket sem módosítja. A kétszer megnyomott gomb ne kerüljön kétszer a naplóba.
7. Válasz: a friss nézet, hogy a felület ne kérdezzen újra.

## Mi hová tartozik

| Felelősség | Hely |
|---|---|
| kérés olvasása, jogosultság, a lépések sorrendje, válasz | `routes/` |
| több végpont közös lépései tárolóval, levéllel, naplóval | `context/` |
| döntés: szabad-e, mi lesz az új állapot, mit lát a néző | `shared/` |
| adatbázis | `storage/`, csak a `Storage` felületen át |
| levél, push, Google | `mail/`, `push/`, `google.ts` |

- **A végpont nem dönt üzleti kérdésben.** Ha a kezelőben állapotot írnál (`x.status = …`) vagy két mezőből szabályt raknál össze, az `shared/` függvény, saját teszttel. A kezelőben a bemenet alakjának ellenőrzése marad.
- Zárolás előtt ellenőrzött feltétel csak gyors elutasítás. Ami az adatot védi, az az `update` függvényében fut, a friss dokumentumon.
- Külön szolgáltatásosztály, tárolóréteg-burkoló nincs: a `context/` és a `shared/` ezt a szerepet tölti be.

## Szabályok

- Hibát `fail('err_…', státusz)` ad. A nem látható dolog 404, nem 403, hogy a léte se derüljön ki. 500 soha nem lehet hibás bemenet következménye.
- Változtató kérésnek JSON törzse van (`{}` is jó): ez véd a más oldalról küldött űrlapoktól. Kivételt ne vegyél fel.
- A `middleware.ts` sorrendje számít (méretkorlát, fejlécek, ETag, tömörítés, esedékes teendők).
- Külső szolgáltatás hibája (levél, push, Google) nem buktathatja el a műveletet: levélnél `mailLater`, illetve `mailNow`, ha a válasz megvárja az első próbát; a többinél naplózás `play: ` kezdetű üzenettel.
- Levelet a válasz után küldj (`mailLater`, `mailAdmins`), hogy a lassú levelezés ne tartsa fel a kérést. Csak a megerősítő levelet várjuk meg.
- Amire a válasz nem vár (értesítés, levél), azt `inBackground(…)` kapja, ne `void`: leálláskor a szerver csak ezeket várja meg.
- Időt a `now()` ad, ne `Date.now()`: a tesztek saját órát használnak.
- A listák dokumentumai közösek és fagyasztottak. Aki módosítaná, `structuredClone`-t készít.
- Ugyanazt egy kérésen belül egyszer olvasd be. Új olvasás a gyakori lekérésekben (`/api/me`, `/api/t/:qr`, `/api/bar/:id`…) elbuktatja a `tests/api/queries.test.ts` tesztet; a számot csak indokolt esetben emeld.

## Új végpont

- [ ] `shared/api/` típus a válasznak
- [ ] a témájának megfelelő `routes/` fájlban, a fenti menettel
- [ ] `tests/api/endpoints.ts`: működő kérés, és hogy a nyolcféle szereplő mit kap rá; ebből fut a jogosultsági és a hibásbemenet-teszt
- [ ] saját teszt az üzleti szabályra
- [ ] ha képet fogad: az útvonal a `middleware.ts` `UPLOADS` mintájában
