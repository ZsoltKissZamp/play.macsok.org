---
name: release-readiness
description: Kiadás előtti ellenőrzés a MACSOK Play projektben. Lefuttatja, amit a CI futtatna, és eldönti, kiadható-e a változás. Nem ad ki semmit.
argument-hint: "[összehasonlítási alap; üresen: origin/main]"
disable-model-invocation: true
---

# Kiadás előtti ellenőrzés

**Cél:** a `main` ágra kerülő commit azonnal éles kiadás, ezért előtte derüljön ki minden, ami a CI-ben vagy élesben hibát adna.

**Bemenet:** az alap ág vagy commit: `$ARGUMENTS` (ha üres: `origin/main`).

## Munkafolyamat

1. **Mi megy ki?** `git status --short`, `git log --oneline <alap>..HEAD`, `git diff --stat <alap>`. Nem commitolt változás nem része a kiadásnak: sorold fel.
2. **Gyors kör:** `npm run typecheck`, majd `npm test`. Hibánál itt megállsz.
3. **A CI többi lépése.** Az első három független, indítsd egyszerre, a háttérben:
   - `npm run coverage` (Docker kell hozzá)
   - `npm run build`
   - `npm run build:server`
   - ha a két build kész: `npx playwright test --project chromium`
   - ha a foglalás, a pult, a játék, a jelentkezés vagy a verseny változott, és van helyben WebKit: `E2E_WEBKIT=1 npx playwright test --project webkit`
4. **Nézd át a különbséget** az alábbi lista szerint.
5. **Írd meg a döntést.** A kiadást a felhasználó indítja.

## Amit a tesztek nem vesznek észre

- [ ] **Új környezeti változó:** van működő alapértéke, benne van a README.md táblázatában, és a felhasználó tudja, hogy a Pleskben fel kell venni.
- [ ] **Séma:** csak bővül, és a visszavont kód is elindul a már bővült adatbázison.
- [ ] **Régi adat:** az új mező hiányozhat a meglévő dokumentumokból.
- [ ] **Megnyitott régi oldalak:** a mostani éles felület az új szerverrel is működik.
- [ ] **Node 20:** nincs olyan Node-API, amely abban még hiányzik.
- [ ] **Fejlécek:** a `middleware.ts` és a `public/.htaccess` együtt változott.
- [ ] **Jogi szöveg:** a feltételek vagy az adatkezelés változásáról (`TERMS_VERSION`) a felhasználó dönt.
- [ ] **Függőség:** `npm audit --omit=dev`, ha a `package-lock.json` változott.
- [ ] **Titok és belső anyag:** nincs a különbségben titok, éles adat vagy még nem javított biztonsági hiba leírása.
- [ ] **README.md, PLAN.md** a működéssel egyezik.

## Kimenet

```
Döntés: KIADHATÓ | KIADHATÓ, HA … | NEM ADHATÓ KI
Tartalom: <commitok röviden, a felhasználó szemszögéből>

| Ellenőrzés | Eredmény | Idő |
|---|---|---|

Akadály: …
Teendő a kiadás után: <Plesk-újraindítás, új változó, mit érdemes kipróbálni>
Visszaállás: git revert <commit>, utána új kiadás. Adatot nem állít vissza.
Nem ellenőriztem: …
```

## Korlátok

- Nem commitol, nem pushol, PR-t nem olvaszt be, munkafolyamatot nem indít, a Plesket és az élő API-t nem módosítja.
- Kimaradt lépésnél a döntés legfeljebb „KIADHATÓ, HA”, és a hiányzó lépést megnevezi.
