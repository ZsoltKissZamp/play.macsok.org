# MACSOK Play – play.macsok.org

Ingyenes csocsóasztal-foglalás a helyszínen. A játékos beszkenneli az asztal QR-kódját, és ha az asztal szabad, lefoglalja 30 vagy 60 percre. A labdát a pultnál kapja meg, és a foglalás végén vissza kell vinnie. Előre csak jelezni lehet, hogy valaki jön; az asztalt mindig az kapja, aki már ott van. A terv és a döntések: [PLAN.md](PLAN.md).

Stack: React + Vite + TS (`src/`), Hono + MySQL szerver (`server/`), közös szabálylogika (`shared/`). Ugyanaz a felépítés, mint a Seventnél.

## Állapot: 1. fázis kész

- Regisztráció, e-mail-megerősítés, belépés, elfelejtett jelszó (scrypt-tel hash-elt jelszó, aláírt sütik).
- Szabályzat-kapu: pontonként kipipálandó, verziózott (`RULES_VERSION` a [shared/types.ts](shared/types.ts)-ben, a szöveg az `src/i18n/*` `rules_*` kulcsaiban).
- Asztal-oldal (`/?t=<token>`): státusz (szabad, foglalt, felajánlva, zárolt, zárva), állapot-ellenőrzés hibajelzéssel, foglalás 30/60 percre, hosszabbítás, befejezés. A pultnál felmutatandó kártyán élő óra fut, így képernyőképpel nem lehet csalni.
- Sor: csak QR-ról lehet beállni. Felszabaduláskor a sorban álló sorra kap néhány percet a foglalásra, és amíg valaki sorban áll, nem lehet hosszabbítani.
- Szándék („Jövök”): helyszín, kezdési idő és tervezett időtartam. Semmit nem foglal le.
- Pult-nézet (közös pult-eszköz kulccsal): pult nyitása és zárása, labda kiadva / visszaadva / elveszett, lejárt labdák, foglalás lezárása, asztal zárolása, hibajelzések. Vissza nem adott labdával a játékos nem foglalhat újat.
- Admin: helyszínek, asztalok (átnevezés, ki- és bekapcsolás, új QR-kód), nyomtatható QR-matricák, pult-kulcs, helyszín-adminok, beállítások, napló (ki, mikor, melyik asztalnál). A superadmin felhasználókat tilthat.
- Nyelvek: hu (forrás), ro, en, de.

A 2. fázis tervei a [PLAN.md](PLAN.md)-ben vannak: fotós hibajelzés, web push, statisztika.

## Fejlesztés

```bash
npm install
npm run dev:server      # API a 3002-es porton, adatok a server-data.json-ban, admin: ADMIN_EMAILS
npm run dev             # app: http://localhost:5174
npm test                # szabályok és API (vitest)
npm run typecheck
```

SMTP nélkül a leveleket (megerősítés, jelszó) a szerver a konzolra írja: onnan lehet kimásolni a linket.

Böngészős végigjátszás a megépített appon: `npm run build && npm run build:server`, a `dist/` mappát másold `dist-server/public` néven a `dist-server/app.js` mellé, majd indítsd el ezt a szervert `PORT=3102 PUBLIC_URL=http://localhost:3102 ADMIN_EMAILS=boss@x.hu DATA_FILE=…` beállítással. Ezután:
`node tools/e2e.mjs <a szerver log fájlja> <képernyőkép-mappa>`. A Playwrightot a `PLAYWRIGHT` környezeti változó, a Chromiumot a `CHROME` jelöli ki.

## Telepítés (Plesk, play.macsok.org)

A GitHub Actions a `main` minden pusholásakor buildel, és a `deploy` ágba teszi az `app.js`-t (szerver) és a `public/`-ot (app). A Pleskben a domain Node.js oldalán:

| Beállítás | Érték |
|---|---|
| Node.js verzió | 20 vagy újabb (a 21.7.3 is jó) |
| Dokumentenstamm | `/play.macsok.org/public` – **fontos**: a QR-linkek (`/?t=…`) csak így érkeznek az apphoz |
| Anwendungsstamm | `/play.macsok.org` |
| Anwendungsstartdatei | `app.js` |

Környezeti változók:

| Változó | |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | MySQL/MariaDB. A táblákat (`play_*`) a szerver maga hozza létre. |
| `SESSION_SECRET` | hosszú véletlen szöveg (pl. `openssl rand -hex 32`). Ha megváltozik, mindenki kilép. |
| `ADMIN_EMAILS` | vesszővel elválasztva; ezek a regisztrált felhasználók superadminok |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | kimenő levelek (a Plesk postafiókja is jó, pl. `play@macsok.org`) |
| `PUBLIC_URL` | alapértelmezés: `https://play.macsok.org` |

Ezután: **Node.js aktivieren**, és minden deploy után **App neu starten**. Ellenőrzés: `https://play.macsok.org/api/health` → `{"ok":true}`.

Első indulás: regisztrálj az `ADMIN_EMAILS`-ben megadott címmel, majd az Admin oldalon hozd létre a helyszínt és az asztalokat. Nyomtasd ki a QR-matricákat, és a pult eszközén nyisd meg az „Új pult-kulcs” linkjét.
