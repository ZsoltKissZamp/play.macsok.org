---
name: regression-check
description: Megkeresi és lefuttatja a módosításhoz tartozó teszteket a MACSOK Play projektben, és megnevezi, amit egyik teszt sem fed le. Használd kódmódosítás után, commit vagy PR előtt, vagy ha kérdés, melyik teszt tartozik egy fájlhoz.
argument-hint: "[fájl vagy terület; üresen: a mostani módosítások]"
---

# Regresszió-ellenőrzés

**Cél:** a módosításhoz tartozó tesztek lefussanak, és kiderüljön, mi maradt ellenőrizetlen.

**Bemenet:** `$ARGUMENTS`. Ha üres, a `git status --short` és a `git diff --stat HEAD` által mutatott fájlok; tiszta munkafánál a `git diff --stat main...HEAD`.

## Munkafolyamat

1. **Nézd meg a módosítást** (`git diff HEAD`), ne csak a fájlneveket. Írd le egy mondatban, milyen viselkedés változott.
2. **Keresd meg a hívókat:** `grep -rn "<függvény neve>" src server shared tests`. Egy `shared/` szabályt a szerver és a felület is használhat.
3. **Válaszd ki a teszteket** az alábbi táblából.
4. **Futtasd a gyorstól a lassú felé.** Ha egy lépés elbukik, előbb azt értsd meg. Egymástól független, lassú futásokat indíts egyszerre, de Playwrightból egyszerre csak egyet.
5. **Keresd a hiányzó tesztet:** elbukna-e valamelyik, ha a módosítást visszavonnád? Ha nem, hiányzik egy teszt.

## Melyik fájlhoz mi tartozik

| Módosult | Futtasd |
|---|---|
| bármi `.ts` / `.tsx` | `npm run typecheck`, `npm run lint`; új vagy áthelyezett importnál `npx vitest run tests/ui/imports.test.ts` |
| `shared/logic`, `events`, `engine`, `games`, `location`, `account` | `npx vitest run tests/<azonos mappa> tests/api` |
| `shared/types`, `shared/api`, `shared/errors.ts`, `shared/langs.ts` | `npm test` |
| `shared/images.ts` | `npx vitest run tests/images.test.ts tests/api/pictures.test.ts` |
| `server/app`, `server/auth.ts`, `server/google.ts` | `npx vitest run tests/api` |
| `server/storage`, `server/docCache.ts` | `npm run test:db` |
| `server/push`, `server/mail` | `npx vitest run tests/push tests/server tests/api` |
| `server/main.ts`, `server/static.ts` | `npx vitest run tests/server`, majd build és `basics` |
| `src/i18n`, `src/ui/styles`, `src/ui/lib`, `src/api` | `npx vitest run tests/ui` |
| `public/`, `index.html` | `npx vitest run tests/ui`, majd build és `basics push` |
| `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json` | `npm test`, build, majd minden böngészős teszt |

## Böngészős tesztek a felület részei szerint

Előtte mindig: `npm run build && npm run build:server`. Utána `npx playwright test <név> <név> --project chromium`.

| Rész | Tesztek |
|---|---|
| foglalás, asztal oldala, sor (`pages/table`) | `booking game scanner` |
| pult (`pages/bar`) | `bar booking scanner` |
| helyszín, kezelés (`pages/location`, `pages/admin`) | `admin features pictures` |
| esemény, jelentkezés (`pages/event`) | `events signup eventnow` |
| verseny, varázsló, kivetítő (`pages/tournament`, `ui/tournament`) | `events eventnow screen` |
| fiók, belépés, visszajelzés (`pages/account`, `pages/info`) | `account admin` |
| lekérdezés, kapcsolat (`src/api`, `lib/hooks.ts`) | `polling screen` |
| értesítések (`app/push.ts`, `public/sw.js`) | `push` |
| váz, fejléc, menü, közös elemek (`src/app`, `ui/components`) | `basics pages` és az érintett folyamat |
| szín, méret, szöveg hossza (`styles`, `i18n`) | `look pages` |

## Kimenet

```
Módosítás: <egy mondat>
Érintett viselkedés: <felsorolás>

| Ellenőrzés | Eredmény |
|---|---|
| npm run typecheck | rendben |

Nem fedi teszt: <mi, és milyen teszt kellene; vagy: nincs ilyen>
Nem futott: <mi, miért; vagy: minden érintett lefutott>
```

## Korlátok

- Tesztet nem ír át azért, hogy zöld legyen, és lefedettségi korlátot nem csökkent.
- Hiányzó tesztet jelez. Megírni akkor írja meg, ha a feladat része.
- Elbukott tesztnél megmondja, hogy a módosítás okozta-e. Ha úgy tűnik, hogy nem, ezt a `main` külön munkafáján (`git worktree`) igazolja, nem feltételezi.
