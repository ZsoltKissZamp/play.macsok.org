---
name: safe-refactor
description: Meglévő kód átalakítása változatlan működéssel a MACSOK Play projektben, teszttel védett kis lépésekben. Használd, ha a kérés a kód érthetőségét, felbontását, átnevezését vagy ismétlődés megszüntetését célozza, vagy ha egy funkció előtt a kódot elő kell készíteni.
argument-hint: "<fájl, függvény vagy az adósság azonosítója, például ARCH-001>"
---

# Biztonságos átalakítás

**Cél:** ugyanaz a működés, könnyebben érthető kóddal.

**Bemenet:** `$ARGUMENTS`. Ha üres, kérdezd meg, mit alakíts át: magadtól ne válassz.

## Munkafolyamat

1. **Nevezd meg a hasznot** egy mondatban: mit lesz könnyebb megérteni, módosítani vagy tesztelni. Ha csak a sorszám csökkenne, állj meg, és mondd meg.
2. **Mérj:** `node .claude/skills/safe-refactor/measure.mjs --all <fájl>`.
3. **Keresd meg a hívókat** (`grep -rn "<név>" src server shared tests`), és a döntés okát, ha furcsa a kód: `git log -S "<részlet>" --oneline -- <fájl>`, a megjegyzés PLAN.md-hivatkozása.
4. **Van-e védőháló?** Futtasd a hozzá tartozó teszteket a `regression-check` táblája szerint. Ha a mai viselkedést egyik sem rögzíti, előbb azt írd meg, a régi kódon zölden.
5. **Egy lépés, egyfajta változás:** átnevezés, kiemelés, áthelyezés vagy egyszerűsítés. Minden lépés után `npm run typecheck` és az érintett tesztek.
6. **Mérj újra,** és olvasd el az eredményt felülről lefelé. Ha a megértéséhez több fájl között kell ugrálni, mint előtte, vond vissza.
7. **Zárás:** `/regression-check`.

## Ami nem változhat

- API-útvonal, a válasz alakja, hibakulcs, státuszkód; a tárolt dokumentum mezői; jogosultság; naplóbejegyzés; szöveg.
- Az ellenőrzések sorrendje: ettől függ, melyik hibát kapja a felhasználó.
- Meglévő teszt elvárása. Ha egy tesztet át kell írni (nem csak az importját), az már nem átalakítás.

Talált hibát jelezz, de ne javíts ugyanabban a lépésben.

## Kimenet

```
Haszon: …
Lépések: …
Mérés: <függvény>: előtte → utána
Futott: …
Találtam, de nem javítottam: …
```
