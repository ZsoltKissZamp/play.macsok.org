import type { LegalSource } from './types';

const hu: LegalSource = ({ op, minAge, retentionYears }) => {
  const ids = `Jogi forma: ${op.legalForm}. Székhely: ${op.seat}. Nyilvántartási szám: ${op.registration}. Adószám (CUI): ${op.taxId}.`;
  const unregistered = 'A MACSOK jelenleg bejegyzés előtt álló baráti kezdeményezés: jogi formája, székhelye, nyilvántartási száma és adószáma a bejegyzés után kerül ide.';
  return {
    terms: {
      title: 'Felhasználási feltételek',
      sections: [
        {
          h: '1. Az üzemeltető',
          p: [
            `A MACSOK Play szolgáltatást a ${op.name} üzemelteti. ${op.registered ? ids : `${unregistered} Addig a szolgáltatásért felelős személy: ${op.controller.name} (${op.controller.email}).`} Kapcsolat: ${op.email}, ${op.website}.`,
          ],
        },
        {
          h: '2. A szolgáltatás',
          p: [
            'A MACSOK Play ingyenes webes alkalmazás, amellyel a partnerhelyszíneken lévő csocsóasztalokat lehet lefoglalni, eseményekre és tornákra jelentkezni, és a saját játékstatisztikát megnézni.',
            'Asztalt csak a helyszínen, az asztalon lévő QR-kóddal lehet foglalni; a foglalást a pult hagyja jóvá, és ekkor adja ki a labdát. Előre csak jelezni lehet, hogy mikor érkezel.',
            ...(op.alpha
              ? ['Az alkalmazás alfa-teszt fázisban van: egyelőre főleg a klub barátainak készül, de bárkit szívesen látunk. A funkciók változhatnak, és hibák előfordulhatnak; ha találsz egyet, írj nekünk.']
              : []),
          ],
        },
        {
          h: '3. Regisztráció és fiók',
          ul: [
            `Regisztrálni ${minAge} éves kortól lehet.`,
            'Mindenkinek egy fiókja lehet. A fiók személyes, nem adható át.',
            'Valós nevet adj meg: a pult ez alapján azonosít, amikor jóváhagyja a foglalásodat.',
            'A jelszavad megőrzése a te felelősséged. Ha illetéktelen használatot észlelsz, írj nekünk.',
            'A fiókodat bármikor törölheted a Profil oldalon.',
          ],
        },
        {
          h: '4. Házirend',
          p: [
            'Az asztalok használatára a Használati szabályzat vonatkozik, amelyet a fiók első használatakor el kell fogadni. A szabályzat ezeknek a feltételeknek a része.',
          ],
        },
        {
          h: '5. Foglalás és labda',
          ul: [
            'A foglalási kérés lejár, ha a pult adott időn belül nem hagyja jóvá.',
            'A labdát a foglalás végén vissza kell vinni a pulthoz. Ha a labda nem kerül vissza, a fiókkal addig nem lehet újra foglalni.',
            'Ha sérülést látsz az asztalon, játék előtt jelezd az alkalmazásban vagy a pultnál.',
          ],
        },
        {
          h: '6. Felelősség és kártérítés',
          p: [
            'Az asztalokban, a labdákban vagy a helyszínen szándékosan vagy gondatlanul okozott kárért a kárt okozó felhasználó felel, és köteles azt megtéríteni. Minden foglalás a felhasználó nevéhez kötve naplózva van, hogy egy kár a foglaláshoz köthető legyen.',
          ],
        },
        {
          h: '7. Felfüggesztés és tiltás',
          p: [
            'A szabályok megszegése, rongálás, vissza nem adott labda vagy mások zaklatása esetén az üzemeltető a fiókot felfüggesztheti vagy letilthatja. A döntés ellen a fenti kapcsolati címen lehet kifogást tenni; az üzemeltető azt 30 napon belül megválaszolja.',
          ],
        },
        {
          h: '8. Események és tornák',
          ul: [
            'Az eseményekre jelentkezők nevét a bejelentkezett felhasználók látják.',
            'A nyilvános események tornáiban a játékosok neve, a meccsek, az eredmények és a helyezések az esemény végéig bárkinek látszanak, belépés nélkül is, például a verseny oldalán és a helyszíni kivetítőn; az esemény után csak a bejelentkezett felhasználóknak.',
            'Meghívásos eseménynél mindezt csak a résztvevők, a meghívottak, a szervezők és azok látják, akiknek megvan a meghívólink.',
            'A meccseredményt a játékosok rögzítik az esemény beállítása szerint (mindkét fél megerősítésével, vagy egy beírással); vita esetén a szervező dönt.',
          ],
        },
        {
          h: '9. Felhasználói tartalom',
          p: [
            'A feltöltött profilkép nem lehet sértő, megtévesztő vagy jogsértő, és csak olyan képet tölthetsz fel, amelyhez jogod van. Az üzemeltető a nem megfelelő képet értesítés nélkül eltávolíthatja.',
          ],
        },
        {
          h: '10. A szolgáltatás elérhetősége',
          p: [
            'A szolgáltatás ingyenes, és „ahogy van” alapon működik. Az üzemeltető törekszik a folyamatos működésre, de nem vállal felelősséget a kiesésekért, karbantartásért, és az ezekből eredő elmaradt játékért.',
          ],
        },
        {
          h: '11. Módosítás',
          p: [
            'A feltételek változásakor az alkalmazás a következő használatkor kéri az új változat elfogadását. Ha nem fogadod el, a fiókodat törölheted.',
          ],
        },
        {
          h: '12. Irányadó jog',
          p: [
            `Ezekre a feltételekre a román jog az irányadó. Vitás esetben a(z) ${op.court} illetékes bírósága jár el; ez a fogyasztót megillető kötelező jogokat nem érinti.`,
          ],
        },
      ],
    },
    privacy: {
      title: 'Adatkezelési tájékoztató',
      sections: [
        {
          h: '1. Az adatkezelő',
          p: [
            op.registered
              ? `Adatkezelő: a ${op.name}. ${ids} Adatvédelmi ügyekben: ${op.email}.`
              : `Adatkezelő: ${op.controller.name} magánszemély, aki a klub bejegyzéséig a ${op.name} nevében üzemelteti a szolgáltatást. ${unregistered} Elérhetőség, adatvédelmi ügyekben is: ${op.controller.email} vagy ${op.email}.`,
          ],
        },
        {
          h: '2. Milyen adatokat kezelünk',
          ul: [
            'Fiók: név, e-mail-cím, jelszó (csak titkosított, visszafejthetetlen formában), a Google-belépés azonosítója (ha azzal lépsz be), profilkép (ha feltöltesz), honnan érkeztél először (asztal QR-kódja, esemény linkje, foglalási kód vagy közvetlenül; a link maga nem), nyelv és megjelenés.',
            'Elfogadások: a szabályzat és ezek a feltételek mikor lettek elfogadva, az akkori IP-címmel.',
            'Foglalások: melyik asztalt, mikor, mennyi időre foglaltad, a hosszabbítások, a labda kiadása és visszahozása, a jelzett hibák (a képpel, ha csatolsz), és a pult döntései.',
            'Tervezett érkezések, várólisták.',
            'Látogatások: melyik helyszínen nyitottál meg bejelentkezve asztal QR-kódot vagy eseményt, és mikor utoljára.',
            'Események: jelentkezés, várólista, megjelenés, páros, a tornákon játszott meccsek és az általad beírt eredmények.',
            'Tiltás esetén (az egész appra vagy egy helyszínre) annak oka.',
            'Visszajelzések: az üzenet, a csatolt képek, az oldal, ahonnan küldted, és a böngésződ típusa és képernyőmérete.',
          ],
        },
        {
          h: '3. Mire és milyen jogalapon',
          ul: [
            'A fiók, a foglalás, az események és a statisztika: a szolgáltatás nyújtása, vagyis a veled kötött szerződés teljesítése (GDPR 6. cikk (1) b)).',
            'A foglalások naplózása és a kár foglaláshoz kötése: az asztalok védelme és a kárigények érvényesítése, ami jogos érdek (GDPR 6. cikk (1) f)).',
            'A profilkép: önkéntes, bármikor törölheted.',
            'A visszajelzés: önkéntes; a szolgáltatás hibáinak javítása és fejlesztése, ami jogos érdek (GDPR 6. cikk (1) f)).',
            'E-mailek: csak a működéshez szükséges üzenetek (e-mail-cím megerősítése, jelszó, eseményértesítések). Hírlevelet és reklámot nem küldünk.',
            'Értesítések az eszközödön: önkéntes, a hozzájárulásod alapján (GDPR 6. cikk (1) a)); eszközönként bármikor kikapcsolhatod.',
            'Szereplés a helyszínek ranglistáin: önkéntes, a hozzájárulásod alapján (GDPR 6. cikk (1) a)); a Profil oldalon bármikor visszavonhatod, és azonnal lekerülsz róluk.',
          ],
        },
        {
          h: '4. Ki látja az adataidat',
          ul: [
            'A pult a nevedet és a profilképedet látja, amikor jóváhagyja a foglalásodat.',
            'A bejelentkezett játékosok a nevedet látják a tervezett érkezéseknél, az események résztvevői között és a tornákon.',
            'Ha nyilvános esemény tornáján játszol, a nevedet, a meccseidet, az eredményeidet és a helyezésedet az esemény végéig bárki látja, belépés nélkül is.',
            'A statisztikádat csak te látod. Ha kéred, hogy szerepelj a helyszínek ranglistáin, a ranglistát használó helyszíneken a bejelentkezett játékosok látják a nevedet, a profilképedet, az ottani meccseid és a győzelmeid számát; a kezdőlapon pedig ugyanezt ezekről a helyszínekről összesítve.',
            'A visszajelzéseidet csak az üzemeltető adminjai látják.',
            'A helyszín adminisztrátorai és az üzemeltető adminjai a saját helyszínük naplóját látják; a helyszín adminja azoknak a nevét és profilképét is, akik nála jártak (e-mail-címet nem), hogy a helyszínről kitilthassa őket. Az üzemeltető adminjai egy felhasználó naplóját is megnézhetik, minden helyszínről.',
          ],
        },
        {
          h: '5. Adatfeldolgozók és továbbítás',
          ul: [
            `Tárhely és adatbázis: ${op.hosting} (Németország, EU). Az itt tárolt adataid az Európai Unión belül maradnak.`,
            `E-mail-küldés: ${op.mail}.`,
            'Google: csak ha a „Folytatás Google-lel” gombbal lépsz be; ilyenkor a Google adatkezelése is vonatkozik rád.',
            'Értesítések: csak ha bekapcsolod őket. Ilyenkor a böngésződ címét és kulcsait tároljuk, és az üzenetet a böngésződ gyártójának szolgáltatása (Google, Apple, Mozilla vagy Microsoft, akár az EU-n kívül) kézbesíti; a tartalma titkosított, ők nem tudják elolvasni.',
            'Adatot harmadik félnek nem adunk el, és nem használunk hirdetési vagy követő szolgáltatást.',
          ],
        },
        {
          h: '6. Meddig őrizzük',
          ul: [
            'A fiók adatait a fiók törléséig.',
            `A naplót (foglalások, jelzések a képeikkel együtt, elfogadások IP-címmel) ${retentionYears} évig, utána automatikusan töröljük.`,
            `A visszajelzéseket a képeikkel együtt legfeljebb ${retentionYears} évig; a fiók törlésekor azonnal töröljük őket.`,
            'A lezárt foglalások részletei az élő nézetből 12 óra után kikerülnek; a naplóban a fenti ideig maradnak.',
            'Az események és tornák eredményei a klub történetének részeként megmaradnak; a fiók törlésekor a nevedet eltávolítjuk belőlük.',
          ],
        },
        {
          h: '7. Fiók törlése',
          p: [
            `A Profil oldalon bármikor törölheted a fiókodat. Ilyenkor a neved, e-mail-címed, jelszavad és profilképed törlődik, a neved eltűnik a foglalásokból, eseményekből és tornákból. A naplóban csak a név nélküli azonosító marad meg legfeljebb ${retentionYears} évig, a kármegelőzés miatt. Nyitott foglalás vagy ki nem hozott labda mellett a fiók nem törölhető; letiltott fiók törlését írásban lehet kérni.`,
          ],
        },
        {
          h: '8. Sütik és helyi tárolás',
          p: ['Csak a működéshez feltétlenül szükséges sütiket és helyi tárolást használunk, ezekhez nem kell hozzájárulás:'],
          ul: [
            '„play_s” süti: a bejelentkezésed (180 napig).',
            '„play_g” süti: a Google-belépés közben, legfeljebb 10 percig.',
            'Helyi tárolás: a választott nyelv, a megjelenés, honnan nyitottad meg először az appot (a regisztrációhoz), hogy ezen az eszközön kinek szólnak az értesítések, és hogy az üdvözlő tájékoztatót és a főképernyő-tippet már bezártad.',
            'Helyi tárolás, legfeljebb egy napig: melyik oldalról indultál, amikor az e-mail-címed megerősítését kértük, hogy utána visszavezessünk oda.',
            'Helyi tárolás: a félbehagyott versenyindítás legfeljebb egy napig, a félbehagyott új esemény legfeljebb hét napig.',
            'Nincs analitika, nincs reklám és nincs külső követés.',
          ],
        },
        {
          h: '9. A jogaid',
          ul: [
            'Hozzáférés: a Profil oldalon letöltheted az összes rólad tárolt adatot (JSON).',
            'Helyesbítés: a nevedet a Profil oldalon módosíthatod, más adatot kérésre javítunk.',
            'Törlés: a Profil oldalon.',
            'Adathordozhatóság: a letöltött JSON-fájl géppel olvasható.',
            'Tiltakozás a jogos érdeken alapuló adatkezelés ellen, és az adatkezelés korlátozása: a fenti címen.',
            `Panasz: a felügyeleti hatóságnál (${op.authority}).`,
          ],
        },
        {
          h: '10. Biztonság',
          p: [
            'A kapcsolat titkosított (HTTPS), a jelszavakat visszafejthetetlen formában tároljuk, és a hozzáférést szerepkörök szerint korlátozzuk.',
          ],
        },
      ],
    },
  };
};

export default hu;
