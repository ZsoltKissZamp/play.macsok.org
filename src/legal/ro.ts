import type { LegalSource } from './types';

const ro: LegalSource = ({ op, minAge, retentionYears }) => {
  const ids = `Formă juridică: ${op.legalForm}. Sediu: ${op.seat}. Nr. de înregistrare: ${op.registration}. CUI: ${op.taxId}.`;
  const unregistered = 'MACSOK este în prezent o inițiativă a unui grup de prieteni, înainte de înregistrare: forma juridică, sediul, numărul de înregistrare și CUI-ul vor fi adăugate aici după înregistrare.';
  return {
    terms: {
      title: 'Termeni de utilizare',
      sections: [
        {
          h: '1. Operatorul',
          p: [
            `Serviciul MACSOK Play este operat de ${op.name}. ${op.registered ? ids : `${unregistered} Până atunci, persoana responsabilă de serviciu este ${op.controller.name} (${op.controller.email}).`} Contact: ${op.email}, ${op.website}.`,
          ],
        },
        {
          h: '2. Serviciul',
          p: [
            'MACSOK Play este o aplicație web gratuită pentru rezervarea meselor de fotbal de masă din locațiile partenere, înscrierea la evenimente și turnee și vizualizarea propriilor statistici de joc.',
            'O masă se poate rezerva doar la fața locului, cu codul QR de pe masă; barul aprobă rezervarea și predă mingea. Dinainte poți doar anunța când vii.',
            ...(op.alpha
              ? ['Aplicația este în faza de testare alfa: deocamdată este făcută în principal pentru prietenii clubului, dar oricine este binevenit. Funcțiile se pot schimba și pot apărea erori; dacă găsești una, scrie-ne.']
              : []),
          ],
        },
        {
          h: '3. Înregistrare și cont',
          ul: [
            `Te poți înregistra de la vârsta de ${minAge} ani.`,
            'Fiecare persoană poate avea un singur cont. Contul este personal și nu poate fi transmis.',
            'Folosește numele real: barul te identifică după el când îți aprobă rezervarea.',
            'Păstrarea parolei este responsabilitatea ta. Dacă observi o utilizare neautorizată, scrie-ne.',
            'Îți poți șterge contul oricând, din pagina Profil.',
          ],
        },
        {
          h: '4. Regulamentul',
          p: [
            'Utilizarea meselor este guvernată de regulament, care trebuie acceptat la prima folosire a contului. Regulamentul face parte din acești termeni.',
          ],
        },
        {
          h: '5. Rezervări și mingea',
          ul: [
            'O cerere de rezervare expiră dacă barul nu o aprobă la timp.',
            'Mingea trebuie returnată la bar la sfârșitul rezervării. Până la returnare, contul nu poate face o nouă rezervare.',
            'Dacă observi o defecțiune la masă, semnaleaz-o în aplicație sau la bar înainte de joc.',
          ],
        },
        {
          h: '6. Răspunderea pentru daune',
          p: [
            'Utilizatorul care provoacă, cu intenție sau din neglijență, daune meselor, mingilor sau locației răspunde pentru acestea și este obligat să le repare. Fiecare rezervare este înregistrată pe numele utilizatorului, astfel încât o daună să poată fi legată de o rezervare.',
          ],
        },
        {
          h: '7. Suspendare și blocare',
          p: [
            'În caz de încălcare a regulilor, deteriorare, minge nereturnată sau hărțuirea altora, operatorul poate suspenda sau bloca contul. Te poți opune deciziei la adresa de contact de mai sus; operatorul răspunde în 30 de zile.',
          ],
        },
        {
          h: '8. Evenimente și turnee',
          ul: [
            'Numele celor înscriși la un eveniment sunt văzute de utilizatorii autentificați.',
            'La turneele evenimentelor publice, numele jucătorilor, meciurile, rezultatele și clasamentele sunt vizibile oricui până la sfârșitul evenimentului, și fără autentificare, de exemplu pe pagina turneului și pe ecranul din locație; după eveniment doar utilizatorilor autentificați.',
            'La evenimentele pe bază de invitație, toate acestea sunt văzute doar de participanți, de cei invitați, de organizatori și de cei care au linkul de invitație.',
            'Rezultatele meciurilor sunt introduse de jucători conform setării evenimentului (confirmate de ambele părți sau o singură introducere); în caz de dispută decide organizatorul.',
          ],
        },
        {
          h: '9. Conținutul utilizatorilor',
          p: [
            'Poza de profil nu poate fi jignitoare, înșelătoare sau ilegală, și poți încărca doar o imagine pe care ai dreptul să o folosești. Operatorul poate elimina fără notificare o imagine nepotrivită.',
          ],
        },
        {
          h: '10. Disponibilitate',
          p: [
            'Serviciul este gratuit și oferit „ca atare”. Operatorul urmărește funcționarea continuă, dar nu răspunde pentru întreruperi, mentenanță sau jocurile pierdute din cauza lor.',
          ],
        },
        {
          h: '11. Modificări',
          p: [
            'Când termenii se schimbă, aplicația îți cere la următoarea folosire să accepți noua versiune. Dacă nu o accepți, îți poți șterge contul.',
          ],
        },
        {
          h: '12. Legea aplicabilă',
          p: [
            `Acești termeni sunt guvernați de legea română. Litigiile sunt soluționate de instanța competentă din ${op.court}; aceasta nu afectează drepturile imperative ale consumatorilor.`,
          ],
        },
      ],
    },
    privacy: {
      title: 'Informare privind prelucrarea datelor',
      sections: [
        {
          h: '1. Operatorul de date',
          p: [
            op.registered
              ? `Operator: ${op.name}. ${ids} Pentru protecția datelor: ${op.email}.`
              : `Operator: ${op.controller.name}, persoană fizică, care operează serviciul în numele ${op.name} până la înregistrarea clubului. ${unregistered} Contact, inclusiv pentru protecția datelor: ${op.controller.email} sau ${op.email}.`,
          ],
        },
        {
          h: '2. Ce date prelucrăm',
          ul: [
            'Cont: nume, adresă de e-mail, parolă (doar sub formă criptată ireversibil), identificatorul Google (dacă te autentifici cu el), poza de profil (dacă încarci una), de unde ai venit prima dată (codul QR al unei mese, linkul unui eveniment, un cod de rezervare sau direct; nu linkul însuși), limba și aspectul.',
            'Acceptări: când au fost acceptate regulamentul și acești termeni, cu adresa IP de atunci.',
            'Rezervări: ce masă, când, pe ce durată, prelungirile, predarea și returnarea mingii, defecțiunile semnalate (cu fotografia, dacă atașezi una) și deciziile barului.',
            'Sosiri planificate, liste de așteptare.',
            'Vizite: la ce locație ai deschis, autentificat, codul QR al unei mese sau un eveniment și când ultima dată.',
            'Evenimente: înscriere, listă de așteptare, prezență, partener, meciurile jucate în turnee și rezultatele introduse de tine.',
            'În caz de blocare (în toată aplicația sau la o locație), motivul acesteia.',
            'Feedback: mesajul, imaginile atașate, pagina de pe care l-ai trimis, tipul browserului și dimensiunea ecranului.',
          ],
        },
        {
          h: '3. Scopuri și temeiuri legale',
          ul: [
            'Contul, rezervările, evenimentele și statisticile: furnizarea serviciului, adică executarea contractului cu tine (art. 6 alin. (1) lit. b) GDPR).',
            'Jurnalizarea rezervărilor și legarea daunelor de o rezervare: protejarea meselor și valorificarea pretențiilor, interes legitim (art. 6 alin. (1) lit. f) GDPR).',
            'Poza de profil: voluntară, o poți șterge oricând.',
            'Feedbackul: voluntar; remedierea erorilor și îmbunătățirea serviciului, interes legitim (art. 6 alin. (1) lit. f) GDPR).',
            'E-mailuri: doar mesajele necesare funcționării (confirmarea adresei, parolă, notificări despre evenimente). Nu trimitem newslettere sau reclame.',
            'Notificări pe dispozitivul tău: voluntare, pe baza consimțământului tău (art. 6 alin. (1) lit. a) GDPR); le poți dezactiva oricând pe fiecare dispozitiv.',
            'Apariția în clasamentele locațiilor: voluntară, pe baza consimțământului tău (art. 6 alin. (1) lit. a) GDPR); îl poți retrage oricând din pagina Profil și dispari imediat din ele.',
          ],
        },
        {
          h: '4. Cine îți vede datele',
          ul: [
            'Barul îți vede numele și poza de profil când îți aprobă rezervarea.',
            'Jucătorii autentificați îți văd numele la sosirile planificate, printre participanții la evenimente și în turnee.',
            'Dacă joci la turneul unui eveniment public, oricine îți poate vedea numele, meciurile, rezultatele și locul obținut până la sfârșitul evenimentului, și fără autentificare.',
            'Statisticile tale le vezi doar tu. Dacă ceri să apari în clasamentele locațiilor, în locațiile cu clasament jucătorii autentificați îți văd numele, poza de profil, numărul meciurilor și al victoriilor tale de acolo, iar pe pagina principală aceleași date, însumate pentru aceste locații.',
            'Feedbackul tău îl văd doar administratorii operatorului.',
            'Administratorii locației și administratorii operatorului văd jurnalul propriei locații; administratorul locației vede și numele și poza de profil ale celor care au fost acolo (nu și adresa de e-mail), ca să-i poată bloca la locație. Administratorii operatorului pot vedea și jurnalul unui utilizator, din toate locațiile.',
          ],
        },
        {
          h: '5. Persoane împuternicite și transferuri',
          ul: [
            `Găzduire și bază de date: ${op.hosting} (Germania, UE). Datele stocate aici rămân în Uniunea Europeană.`,
            `Trimiterea e-mailurilor: ${op.mail}.`,
            'Google: doar dacă te autentifici cu „Continuă cu Google”; atunci se aplică și politica de confidențialitate Google.',
            'Notificări: doar dacă le activezi. Atunci stocăm adresa și cheile browserului tău, iar mesajul este livrat de serviciul producătorului browserului (Google, Apple, Mozilla sau Microsoft, posibil în afara UE); conținutul este criptat, ei nu îl pot citi.',
            'Nu vindem date terților și nu folosim servicii de publicitate sau urmărire.',
          ],
        },
        {
          h: '6. Cât timp păstrăm datele',
          ul: [
            'Datele contului: până la ștergerea contului.',
            `Jurnalul (rezervări, semnalări cu fotografiile lor, acceptări cu adresa IP): ${retentionYears} ani, apoi se șterge automat.`,
            `Feedbackul, împreună cu imaginile: cel mult ${retentionYears} ani; la ștergerea contului se șterge imediat.`,
            'Detaliile rezervărilor încheiate dispar din vizualizarea live după 12 ore; în jurnal rămân pe perioada de mai sus.',
            'Rezultatele evenimentelor și turneelor se păstrează ca parte a istoriei clubului; la ștergerea contului, numele tău este eliminat din ele.',
          ],
        },
        {
          h: '7. Ștergerea contului',
          p: [
            `Îți poți șterge contul oricând din pagina Profil. Se șterg numele, adresa de e-mail, parola și poza de profil, iar numele tău dispare din rezervări, evenimente și turnee. În jurnal rămâne doar un identificator anonim, cel mult ${retentionYears} ani, pentru prevenirea daunelor. Un cont cu o rezervare deschisă sau o minge nereturnată nu poate fi șters; ștergerea unui cont blocat se poate cere în scris.`,
          ],
        },
        {
          h: '8. Cookie-uri și stocare locală',
          p: ['Folosim doar cookie-uri și stocare locală strict necesare funcționării; acestea nu necesită consimțământ:'],
          ul: [
            'Cookie-ul „play_s”: te menține autentificat (180 de zile).',
            'Cookie-ul „play_g”: în timpul autentificării cu Google, cel mult 10 minute.',
            'Stocare locală: limba aleasă, aspectul, de unde ai deschis prima dată aplicația (pentru înregistrare), cui îi sunt destinate notificările pe acest dispozitiv și faptul că ai închis mesajul de bun venit și sfatul despre ecranul principal.',
            'Stocare locală, cel mult o zi: pagina pe care erai când ți-am cerut să confirmi adresa de e-mail, ca să te ducem apoi înapoi acolo.',
            'Stocare locală: un turneu a cărui pornire nu ai terminat-o, cel mult o zi, și un eveniment nou neterminat, cel mult șapte zile.',
            'Fără analiză, fără reclame, fără urmărire de către terți.',
          ],
        },
        {
          h: '9. Drepturile tale',
          ul: [
            'Acces: din pagina Profil poți descărca toate datele stocate despre tine (JSON).',
            'Rectificare: numele îl poți modifica în pagina Profil, alte date le corectăm la cerere.',
            'Ștergere: din pagina Profil.',
            'Portabilitate: fișierul JSON descărcat poate fi citit automat.',
            'Opoziția față de prelucrarea bazată pe interes legitim și restricționarea prelucrării: la adresa de mai sus.',
            `Plângere: la autoritatea de supraveghere (${op.authority}).`,
          ],
        },
        {
          h: '10. Securitate',
          p: [
            'Conexiunea este criptată (HTTPS), parolele sunt stocate ireversibil, iar accesul este limitat în funcție de rol.',
          ],
        },
      ],
    },
  };
};

export default ro;
