---
paths:
  - "server/auth.ts"
  - "server/google.ts"
  - "server/static.ts"
  - "server/app/middleware.ts"
  - "server/app/context/base.ts"
  - "server/app/routes/account/**/*.ts"
  - "server/app/routes/admin/**/*.ts"
  - "server/app/routes/pictures/**/*.ts"
  - "server/app/routes/cron.ts"
  - "server/push/send.ts"
  - "shared/images.ts"
  - "shared/account/**/*.ts"
  - "public/.htaccess"
  - "public/sw.js"
---

# Biztonsági szempontból érzékeny kód

Ezek szándékos védelmek. Ha egy változás gyengítené valamelyiket, állj meg, és kérdezz.

- **Munkamenet:** aláírt süti (`Signer`), adatbázissor nélkül. A lejárata (`COOKIE_DAYS`) az aláírt értékben is benne van, és használat közben nem újul meg: egy lemásolt süti sem él tovább. Kiléptetni a `sessionVersion` emelésével lehet: jelszócserénél és tiltásnál ez kötelező. Összehasonlítás csak `timingSafeEqual`-lal.
- **Jelszó-visszaállító és megerősítő link:** lejár, a visszaállító pedig a jelenlegi jelszóhoz kötött, így egyszer használható.
- **Felderítés ellen:** a belépés és az elfelejtett jelszó válasza nem árulja el, létezik-e a cím. Rejtett vagy törölt helyszín: 404.
- **Kéréskorlát:** az ügyfél címe az `X-Forwarded-For` **utolsó** eleme (`ip` a `base.ts`-ben). Az előtte állókat a kliens írja.
- **Állandó admin:** az `ADMIN_EMAILS` címe csak megerősítve ér admin jogot.
- **Google-belépés:** state, nonce, PKCE, `aud`, `iss`, lejárat és `email_verified` ellenőrzése együtt véd fiókátvétel ellen. Visszairányítás csak saját útvonalra (`safeNext`).
- **Képek:** csak JPEG, a `cleanJpeg` ellenőrzi és törli a metaadatot (GPS). A kiszolgálás jogosultsághoz kötött, saját CSP-vel.
- **Push:** a szerver csak a `SERVICES` listán lévő szolgáltatókat hívja, mert a címet a böngésző adja (SSRF).
- **Fejlécek két helyen:** a `middleware.ts` és a `public/.htaccess` ugyanazt a CSP-t és fejléceket adja. Együtt változtasd őket. Beágyazott szkript és külső forrás nem engedélyezett.
- **Napló:** jelszó, token, süti, teljes levélszöveg élesben nem kerülhet a konzolra.
- **Személyes adat:** új tárolt adatnál a megőrzési idő (`context/chores.ts`), az adatletöltés, a fióktörlés és az adatkezelési tájékoztató (`src/legal/`) is érintett. Teszt: `tests/api/personalData.test.ts`.
