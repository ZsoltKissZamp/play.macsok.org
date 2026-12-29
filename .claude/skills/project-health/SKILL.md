---
name: project-health
description: Időszakos állapotfelmérés a MACSOK Play projektben. Függőségek, tesztek, lefedettség, csomagméret, dokumentáció, a Claude Code-beállítás. Csak mér és jelent.
argument-hint: "[függőségek | tesztek | méret | dokumentáció | claude; üresen: mind]"
disable-model-invocation: true
---

# Projektállapot

**Cél:** a lassan romló dolgok észrevétele, számokkal. Havonta, vagy nagyobb munka előtt érdemes futtatni.

**Bemenet:** a terület: `$ARGUMENTS` (ha üres: mind).

## Munkafolyamat

A független méréseket indítsd egyszerre.

1. **Függőségek:** `npm outdated` (eltérésnél 1-es kóddal lép ki, ez nem hiba), `npm audit --omit=dev`. Főverziónál nézd meg a kiadási jegyzetet, és azt, hogy támogatja-e a Node 20-at.
2. **Tesztek:** `npm run coverage`. Vesd össze a `vite.config.ts` korlátaival; ha a valódi érték tartósan magasabb, javasold a korlát emelését. Kihagyott teszt: `grep -rnE "\.(skip|only|todo)\(" tests`.
3. **Méret:** `npm run build`, a kimenetből a legnagyobb csomagok gzip-mérete. A fő csomag célja a PLAN.md 22. szakaszában van.
4. **Teljesítmény:** a `tests/api/queries.test.ts` korlátai nőttek-e: `git log --oneline -5 -- tests/api/queries.test.ts`.
5. **Kód:** `npm run typecheck`; új `any`, `@ts-ignore`, `TODO`: `grep -rnE "@ts-(ignore|expect-error)|\bas any\b|: any\b|TODO|FIXME" src server shared`.
6. **Dokumentáció:** a README.md parancsai léteznek-e a `package.json`-ban, a környezeti változói egyeznek-e a `server/main.ts` fejlécével, a `CLAUDE.md` és a `.claude/rules/` által említett fájlok megvannak-e.
7. **Claude Code-beállítás:** `node --test .claude/hooks/selftest.mjs`, majd a `.claude/README.md` „A konfiguráció ellenőrzése” szakasza.

## Kimenet

```
| Terület | Mért érték | Korlát vagy cél | Állapot |
|---|---|---|---|

Teendő (legfeljebb öt, fontosság szerint): mi, miért, mekkora munka
Nem mértem: …
```

Állapot: rendben, figyelendő, javítandó. Minden sor mögött futtatott parancs legyen.

## Korlátok

- Nem frissít csomagot, nem javít, és nem módosít fájlt. A build és a lefedettség kimenete a verziókezelésből kihagyott mappákba kerül.
- Ha megvan a `docs/app-excellence-audit/15_PRIORITIZED_MASTER_BACKLOG.md`, az az egyetlen feladatlista: a már ott szereplő leletre az azonosítójával hivatkozik, újat csak javasol bele.
