---
name: ui-ux-review
description: Az app oldalainak átnézése képek alapján, a MACSOK Play saját felületi elvei szerint. Használd, ha egy oldal vagy folyamat használhatóságát, kinézetét, mobilos vagy akadálymentes működését kell megítélni, vagy nagyobb felületi változás készült el.
argument-hint: "<oldal vagy folyamat, például: pult, foglalás, /profile>"
---

# Felület átnézése

**Cél:** a játékos egy zajos helyen, fél kézzel, a pultos munka közben is elsőre boldoguljon. Az átnézés a valódi oldalt nézi, nem csak a kódját.

**Bemenet:** az oldal vagy a folyamat: `$ARGUMENTS`. Ha üres, a mostani módosítás által érintett oldalak.

## Munkafolyamat

1. **Ki és miért nyitja meg?** Írd le egy mondatban a leggyakoribb feladatot. Minden további megítélés alapja ez.
2. **Készíts képeket.** Külön, eldobható szerverről dolgozik, friss próbaadattal:

   ```bash
   npm run build && npm run build:server
   npx tsx .claude/skills/ui-ux-review/shots.mjs --who jatekos / /l/teszt-klub /profile
   npx tsx .claude/skills/ui-ux-review/shots.mjs --who pult --theme dark --lang de --width 360 /bar/teszt-klub
   ```

   Szereplők: `guest`, `jatekos`, `user`, `pult`, `admin`. Megjelenések: `light`, `dark`, `garlando`, `leonhart`, `tornado`, `bonzini`. Az útvonalak az `src/app/App.tsx`-ben vannak. A kép az egész oldalt mutatja, ezért az alsó menü a közepén is megjelenhet; ez nem hiba.
3. **Nézd meg a képeket** (Read), és menj végig a listán. A folyamat közbeni állapotokat (várakozás, elutasítás, lejárt idő) a megfelelő böngészős teszt lépései állítják elő; ha képen is kellenek, ideiglenes `page.screenshot` hívással készítsd el, és utána vedd ki.
4. **Nézd át a kódot** arra, ami képen nem látszik: betöltés, hiba, üres állapot, billentyűzet, képernyőolvasó.
5. **Futtasd:** `npx vitest run tests/ui` és `npx playwright test look pages --project chromium`.

## Ellenőrzések

**Feladat**
- A „most” mindig látszik: szabad-e az asztal, mennyi idő van hátra, ki a következő.
- Az oldal a leggyakoribb feladattal nyit. A napi munka és a beállítás külön van.
- Kártyánként egy elsődleges gomb. A következő lépés szöveg nélkül is kitalálható.
- Előbb figyelmeztet, csak utána utasít el. Az elutasítás megmondja, mi a teendő.
- A visszavonhatatlan lépés rákérdez, a visszavonható nem.

**Megjelenés**
- 360 képpontnál sincs vízszintes görgetés. Töréspontok: 520, 720, 1000.
- Érintési célpont legalább 44 képpont, beviteli mező szövege legalább 16.
- Az állapotot szín és szöveg együtt jelzi, mind a hat megjelenésben.
- Hosszú nevek és a német, ukrán szövegek is kiférnek.
- Mozgás legfeljebb 200 ms, és kikapcsol, ha a rendszer kevesebb mozgást kér. Oldalváltási animáció nincs.

**Akadálymentesség**
- Értelmes sorrendű címsorok, felirat minden mezőn és ikongombon, látható fókusz, billentyűzettel is végigvihető folyamat.
- Az automatikus vizsgálat (axe) a hibák egy részét találja csak meg: a képernyőolvasót és a valódi iPhone-t a felhasználónak kell kipróbálnia.

**Állapotok:** betöltés, üres, hiba, nincs kapcsolat, nincs jogosultság, kijelentkezett.

## Eldöntött kérdések

Ezeket ne javasold újra: alsó menü a telefonon, az „Asztalok” az első fül, a szabályok pontonkénti elfogadása csak regisztráció után, nincs felületi keretrendszer. Az eredeti terv a git-történetben olvasható: `git show 6fccba8:UI_UX_REDESIGN_PLAN.md`. A nyitott pontokat, ha megvan, a `docs/app-excellence-audit/14_EXISTING_UI_UX_PLAN_INTEGRATION.md` sorolja fel.

## Kimenet

```
Oldal: … | Szereplő: … | Leggyakoribb feladat: …

| # | Súly | Hol (oldal, kép vagy fájl:sor) | Mi a gond a használónak | Javaslat |
|---|---|---|---|---|

Ami jó, és maradjon így: …
Nem néztem meg: …
```

Súly: **akadály** (nem tudja befejezni), **zavaró** (hibázik vagy lassul), **apróság**.

## Korlátok

- Átnéz és javasol. Módosítani akkor módosít, ha a feladat ezt is kérte.
- Üzleti szabály megváltoztatását (foglalási idő, ki mit hagy jóvá) nem felületi javaslatként kezeli, hanem kérdésként a felhasználónak.
- Az élő oldalon nem próbál ki semmit.
