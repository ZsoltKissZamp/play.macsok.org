---
paths:
  - "src/i18n/**/*.ts"
  - "src/legal/**/*.ts"
  - "server/mail/**/*.ts"
  - "server/push/texts.ts"
  - "shared/langs.ts"
  - "shared/errors.ts"
---

# Szövegek és nyelvek

A nyelvek listája a `shared/langs.ts`: hu, ro, en, de, es, fr, it, pt, nl, pl, cs, sk, hr, sr, sl, uk. A magyar a forrás, a többi fájlnak ugyanazok a kulcsai.

## Hová kerül a szöveg

| Szöveg | Hely |
|---|---|
| amit játékos vagy vendég láthat, és minden `err_…` kulcs | `src/i18n/<nyelv>.ts` |
| amit csak a pult, a kezelés vagy az admin oldalai használnak | `src/i18n/staff/<nyelv>.ts` |
| levél | `server/mail/account.ts`, `events.ts`, `locations.ts` |
| értesítés | `server/push/texts.ts` |
| felhasználási feltételek, adatkezelés | `src/legal/` (csak hu, ro, en) |

Az adminoknak menő levelek csak magyarul készülnek (`server/mail/admins.ts`).

## Szabályok

- Egy kulcs vagy játékosszöveg, vagy kezelői, a kettőben egyszerre nem lehet. A `tests/ui/i18n.test.ts` a forráskódból állapítja meg, melyik hová való, tehát egy szöveg áthelyezése oldalak között a kulcs áthelyezését is jelentheti.
- A `{param}` nevek minden nyelvben azonosak. A mondatot ne darabokból rakd össze, mert a szórend nyelvenként más: egy kulcs, benne paraméter.
- Szám utáni szó alakjai: `{n} {n|player|players}`. Annyi alak kell, ahányat a nyelv megkülönböztet (angol 2, román, cseh, lengyel 3, szlovén 4), 1-től felfelé; a teszt számolja. Magyarul nem kell. Ha a mondat szám nélkül is jó („Mecze: {n}”), az egyszerűbb.
- Dátumot, számot a `t.locale` szerinti formázó ír ki (`src/ui/lib/format.ts`), nem kézzel összerakott szöveg.
- A hangnem közvetlen, tegező. A meglévő szakszavakat vedd át az adott nyelv fájljából (asztal, pult, labda, sor), ne fordítsd újra.
- Emoji és írásjel-ikon nem kerülhet a szövegbe.
- Használaton kívüli kulcsot mind a 16 fájlból törölj.
- Ha egy fordításban nem vagy biztos, írd meg az összefoglalóban, melyik nyelvet nézze át anyanyelvi olvasó.

## Jogi szöveg

A `src/legal/` tartalma jogi kötelezettség. Csak kérésre módosítsd, a három nyelvet együtt, és kérdezd meg, kell-e `TERMS_VERSION`-emelés.

## Ellenőrzés

`npm run typecheck` (hiányzó kulcs) és `npx vitest run tests/ui` (paraméter, hely). Hosszabb szövegnél a `look.e2e.ts` is: `npx playwright test look -g "every language" --project chromium` build után.
