---
name: security-audit
description: A MACSOK Play egy területének vagy egészének védelmi célú, csak olvasó biztonsági átvizsgálása a projekt saját ellenőrzőlistája szerint.
argument-hint: "[jogosultság | belépés | adat | képek | értesítések | fejlécek | titkok | egész]"
disable-model-invocation: true
context: fork
agent: security-reviewer
---

# Biztonsági átvizsgálás

**Cél:** a meglévő kód hiányosságainak megtalálása, bizonyítékkal. Az éppen készülő módosítás átnézésére a beépített `/security-review` való.

**Vizsgált terület:** `$ARGUMENTS` (ha üres: az egész).

## Munkafolyamat

1. Olvasd el a `.claude/rules/security.md` fájlt: ezek a szándékos védelmek.
2. Ha megvan a `docs/app-excellence-audit/05_SECURITY_AND_PRIVACY.md`, az ott leírtakat ne fedezd fel újra: nézd meg, hogy a lelet még igaz-e, és hivatkozz az azonosítójára.
3. Menj végig a terület listáján. Minden pontnál olvasd el a kódot és a hozzá tartozó tesztet.
4. Lelet csak az, amihez le tudod írni, ki, milyen kéréssel, mit ér el, amit nem szabadna. Ellenőrizd, nem véd-e ellene egy másik réteg (middleware, tároló, `.htaccess`).

## Ellenőrzőlista

**Jogosultság** (`server/app/routes`, `server/app/context`)
- Minden végpont hív `need…` függvényt, vagy szándékosan nyilvános. A `tests/api/endpoints.ts` táblája teljes.
- Az útvonal azonosítói összetartoznak: az asztal a helyszíné, a foglalás a felhasználóé, a verseny az eseményé.
- Tiltott felhasználó csak ott jut át, ahol szabad (`needUser` és `needActive` közti különbség).
- Rejtett helyszín, piszkozat és meghívós esemény a válaszban, a listában és a hibaüzenetben sem látszik.

**Belépés** (`server/auth.ts`, `server/google.ts`, `server/app/routes/account/auth.ts`)
- Süti kapcsolói, aláírás, lejárat, `sessionVersion`. A jelszó tárolása, az összehasonlítás ideje.
- Megerősítő és visszaállító link: lejárat, egyszeri használat, nem kerül naplóba.
- Google: state, nonce, PKCE, `aud`, `iss`, `email_verified`, fiókok összekötése, `safeNext`.
- Kéréskorlát a belépésnél, a levélnél és a keresőknél.

**Adat** (`shared/api`, `server/app/context`, `shared/account`)
- Mely nevek, e-mail-címek, azonosítók jutnak ki, és kinek. A típus nem véd: a ténylegesen küldött objektumot nézd.
- Export és törlés teljes. Az SQL paraméterezett, a dinamikus oszlopnév rögzített listából jön.

**Képek** (`shared/images.ts`, `server/app/routes/pictures/`): méret, típus, metaadat, jogosult kiszolgálás, CSP.

**Értesítések** (`server/push`, `public/sw.js`): engedélyezett szolgáltatók, a kattintás célja, mi kerül a zárolt képernyőre.

**Fejlécek** (`server/app/middleware.ts`, `public/.htaccess`): a kettő egyezik, a változtató kérés JSON-t vár, a gyorsítótár nem oszt meg személyes választ.

**Titkok** (`server/main.ts`, `server/app/config.ts`, `.github/workflows`): kötelező beállítások, gyenge érték elutasítása, semmi titok a naplóban, a munkafolyamat jogai.

## Kimenet

A `security-reviewer` alügynök formátuma: leletek súlyosság szerint, utána az átnézett és rendben talált pontok, végül amit nem lehetett ellenőrizni.

## Korlátok

- Csak olvas: nem javít, nem futtat, nem küld kérést sem a helyi, sem az élő oldalnak.
- Titok értékét nem írja ki, csak a helyét és a fajtáját.
- A repó nyilvános lehet: a leleteket ne tedd fájlba vagy PR-be a javítás kiadása előtt.
