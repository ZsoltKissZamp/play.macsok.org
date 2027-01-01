// Emails about events.
import { TEXTS } from './account';
import { mailLang, type MailLang } from './send';

export type EventMailKind = 'invite' | 'joined' | 'waitlist' | 'promoted' | 'changed' | 'cancelled' | 'reminder' | 'opened_in' | 'opened_waitlist' | 'opened';

const LOCALES: Record<MailLang, string> = {
  hu: 'hu-HU',
  ro: 'ro-RO',
  en: 'en-GB',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  it: 'it-IT',
  pt: 'pt-PT',
  nl: 'nl-NL',
  pl: 'pl-PL',
  cs: 'cs-CZ',
  sk: 'sk-SK',
  hr: 'hr-HR',
  sr: 'sr-Latn-RS',
  sl: 'sl-SI',
  uk: 'uk-UA',
};

/** Subject and first paragraph of each event mail; {event} {when} {where} {by} are filled in. */
export const EVENT_TEXTS: Record<MailLang, Record<EventMailKind, [string, string]> & { hello: string; open: string }> = {
  hu: {
    hello: 'Szia {name}!',
    open: 'Az esemény oldala:',
    invite: ['Meghívó: {event}', '{by} meghívott erre az eseményre: {event}\n{when}, {where}.\n\nA jelentkezéshez nyisd meg a linket, és lépj be.'],
    joined: ['Jelentkeztél: {event}', 'Jelentkezésed rögzítettük: {event}\n{when}, {where}.'],
    waitlist: ['Várólistán: {event}', 'Az esemény betelt, várólistára kerültél: {event}\n{when}, {where}.\nHa valaki visszalép, automatikusan bekerülsz, és erről levelet kapsz.'],
    promoted: ['Bekerültél: {event}', 'Felszabadult egy hely – bekerültél a várólistáról: {event}\n{when}, {where}.'],
    changed: ['Módosult: {event}', 'Az esemény időpontja módosult: {event}\nAz új időpont: {when}, {where}.'],
    cancelled: ['Elmarad: {event}', 'Sajnos az esemény elmarad: {event}\n({when}, {where}).'],
    reminder: ['Holnap: {event}', 'Emlékeztető: {event}\n{when}, {where}.\nHa mégsem tudsz jönni, lépj vissza, hogy a helyed másé lehessen.'],
    opened_in: ['Megnyílt, és bekerültél: {event}', 'Megnyílt a jelentkezés egy eseményre, ami érdekelt, és automatikusan beírtunk: {event}\n{when}, {where}.\nHa mégsem tudsz jönni, lépj vissza az esemény oldalán.'],
    opened_waitlist: ['Megnyílt – várólistán vagy: {event}', 'Megnyílt a jelentkezés egy eseményre, ami érdekelt, de betelt, ezért várólistára kerültél: {event}\n{when}, {where}.\nHa valaki visszalép, automatikusan bekerülsz.'],
    opened: ['Megnyílt a jelentkezés: {event}', 'Megnyílt a jelentkezés egy eseményre, ami érdekelt: {event}\n{when}, {where}.\nAutomatikusan nem tudtunk beírni; jelentkezz az esemény oldalán.'],
  },
  ro: {
    hello: 'Salut {name}!',
    open: 'Pagina evenimentului:',
    invite: ['Invitație: {event}', '{by} te-a invitat la acest eveniment: {event}\n{when}, {where}.\n\nPentru înscriere deschide linkul și autentifică-te.'],
    joined: ['Te-ai înscris: {event}', 'Înscrierea ta a fost înregistrată: {event}\n{when}, {where}.'],
    waitlist: ['Pe lista de așteptare: {event}', 'Evenimentul este plin, ești pe lista de așteptare: {event}\n{when}, {where}.\nDacă cineva se retrage, intri automat și primești un e-mail.'],
    promoted: ['Ai intrat: {event}', 'S-a eliberat un loc – ai intrat de pe lista de așteptare: {event}\n{when}, {where}.'],
    changed: ['Modificat: {event}', 'Ora evenimentului s-a schimbat: {event}\nNoua oră: {when}, {where}.'],
    cancelled: ['Anulat: {event}', 'Din păcate evenimentul este anulat: {event}\n({when}, {where}).'],
    reminder: ['Mâine: {event}', 'Reamintire: {event}\n{when}, {where}.\nDacă nu poți veni, retrage-te ca locul tău să ajungă la altcineva.'],
    opened_in: ['S-a deschis și ești înscris: {event}', 'S-au deschis înscrierile la un eveniment care te interesa și te-am înscris automat: {event}\n{when}, {where}.\nDacă nu poți veni, retrage-te pe pagina evenimentului.'],
    opened_waitlist: ['S-a deschis – ești pe lista de așteptare: {event}', 'S-au deschis înscrierile la un eveniment care te interesa, dar e plin, așa că ești pe lista de așteptare: {event}\n{when}, {where}.\nDacă cineva se retrage, intri automat.'],
    opened: ['S-au deschis înscrierile: {event}', 'S-au deschis înscrierile la un eveniment care te interesa: {event}\n{when}, {where}.\nNu te-am putut înscrie automat; înscrie-te pe pagina evenimentului.'],
  },
  en: {
    hello: 'Hi {name},',
    open: 'The event page:',
    invite: ['Invitation: {event}', '{by} invited you to this event: {event}\n{when}, {where}.\n\nTo sign up, open the link and log in.'],
    joined: ['You are in: {event}', 'You have signed up for: {event}\n{when}, {where}.'],
    waitlist: ['Waiting list: {event}', 'The event is full, you are on the waiting list: {event}\n{when}, {where}.\nIf someone leaves, you move up automatically and get an email.'],
    promoted: ['You are in: {event}', 'A place came free – you moved up from the waiting list: {event}\n{when}, {where}.'],
    changed: ['Changed: {event}', 'The time of the event has changed: {event}\nNew time: {when}, {where}.'],
    cancelled: ['Cancelled: {event}', 'Sorry, the event is cancelled: {event}\n({when}, {where}).'],
    reminder: ['Tomorrow: {event}', 'Reminder: {event}\n{when}, {where}.\nIf you cannot come, please leave so that someone else can have your place.'],
    opened_in: ['Open, and you are in: {event}', 'Sign-up has opened for an event you were interested in, and you are signed up: {event}\n{when}, {where}.\nIf you cannot come, leave on the event page.'],
    opened_waitlist: ['Open – you are on the waiting list: {event}', 'Sign-up has opened for an event you were interested in, but it is full, so you are on the waiting list: {event}\n{when}, {where}.\nIf someone leaves, you move up automatically.'],
    opened: ['Sign-up is open: {event}', 'Sign-up has opened for an event you were interested in: {event}\n{when}, {where}.\nWe could not sign you up automatically; sign up on the event page.'],
  },
  de: {
    hello: 'Hallo {name},',
    open: 'Die Seite der Veranstaltung:',
    invite: ['Einladung: {event}', '{by} hat dich zu dieser Veranstaltung eingeladen: {event}\n{when}, {where}.\n\nZum Anmelden öffne den Link und melde dich an.'],
    joined: ['Angemeldet: {event}', 'Deine Anmeldung ist eingetragen: {event}\n{when}, {where}.'],
    waitlist: ['Warteliste: {event}', 'Die Veranstaltung ist voll, du stehst auf der Warteliste: {event}\n{when}, {where}.\nWenn jemand absagt, rückst du automatisch nach und bekommst eine E-Mail.'],
    promoted: ['Nachgerückt: {event}', 'Ein Platz ist frei geworden – du bist von der Warteliste nachgerückt: {event}\n{when}, {where}.'],
    changed: ['Geändert: {event}', 'Die Zeit der Veranstaltung hat sich geändert: {event}\nNeue Zeit: {when}, {where}.'],
    cancelled: ['Abgesagt: {event}', 'Leider ist die Veranstaltung abgesagt: {event}\n({when}, {where}).'],
    reminder: ['Morgen: {event}', 'Erinnerung: {event}\n{when}, {where}.\nWenn du nicht kommen kannst, melde dich bitte ab, damit jemand anderes deinen Platz bekommt.'],
    opened_in: ['Geöffnet, du bist dabei: {event}', 'Die Anmeldung für eine Veranstaltung, die dich interessiert hat, ist offen, und du bist angemeldet: {event}\n{when}, {where}.\nWenn du nicht kommen kannst, melde dich auf der Seite der Veranstaltung ab.'],
    opened_waitlist: ['Geöffnet – du stehst auf der Warteliste: {event}', 'Die Anmeldung für eine Veranstaltung, die dich interessiert hat, ist offen, aber sie ist voll: du stehst auf der Warteliste: {event}\n{when}, {where}.\nWenn jemand absagt, rückst du automatisch nach.'],
    opened: ['Anmeldung offen: {event}', 'Die Anmeldung für eine Veranstaltung, die dich interessiert hat, ist offen: {event}\n{when}, {where}.\nWir konnten dich nicht automatisch anmelden; melde dich auf der Seite der Veranstaltung an.'],
  },
  es: {
    hello: '¡Hola, {name}!',
    open: 'La página del evento:',
    invite: ['Invitación: {event}', '{by} te ha invitado a este evento: {event}\n{when}, {where}.\n\nPara apuntarte, abre el enlace y entra.'],
    joined: ['Te has apuntado: {event}', 'Tu inscripción está registrada: {event}\n{when}, {where}.'],
    waitlist: ['Lista de espera: {event}', 'El evento está completo, estás en la lista de espera: {event}\n{when}, {where}.\nSi alguien se va, entras automáticamente y recibes un correo.'],
    promoted: ['Estás dentro: {event}', 'Ha quedado una plaza libre – has subido desde la lista de espera: {event}\n{when}, {where}.'],
    changed: ['Cambio: {event}', 'La hora del evento ha cambiado: {event}\nNueva hora: {when}, {where}.'],
    cancelled: ['Cancelado: {event}', 'Lo sentimos, el evento se ha cancelado: {event}\n({when}, {where}).'],
    reminder: ['Mañana: {event}', 'Recordatorio: {event}\n{when}, {where}.\nSi no puedes ir, date de baja para que otra persona tenga tu plaza.'],
    opened_in: ['Abierto, y estás dentro: {event}', 'Se han abierto las inscripciones de un evento que te interesaba y te hemos apuntado: {event}\n{when}, {where}.\nSi no puedes venir, date de baja en la página del evento.'],
    opened_waitlist: ['Abierto – estás en la lista de espera: {event}', 'Se han abierto las inscripciones de un evento que te interesaba, pero está completo y estás en la lista de espera: {event}\n{when}, {where}.\nSi alguien se va, entras automáticamente.'],
    opened: ['Inscripciones abiertas: {event}', 'Se han abierto las inscripciones de un evento que te interesaba: {event}\n{when}, {where}.\nNo hemos podido apuntarte automáticamente; apúntate en la página del evento.'],
  },
  fr: {
    hello: 'Salut {name},',
    open: 'La page de l’événement :',
    invite: ['Invitation : {event}', '{by} t’a invité à cet événement : {event}\n{when}, {where}.\n\nPour t’inscrire, ouvre le lien et connecte-toi.'],
    joined: ['Inscrit : {event}', 'Ton inscription est enregistrée : {event}\n{when}, {where}.'],
    waitlist: ['Liste d’attente : {event}', 'L’événement est complet, tu es sur la liste d’attente : {event}\n{when}, {where}.\nSi quelqu’un se désiste, tu passes automatiquement et tu reçois un e-mail.'],
    promoted: ['Tu es inscrit : {event}', 'Une place s’est libérée – tu passes de la liste d’attente : {event}\n{when}, {where}.'],
    changed: ['Modifié : {event}', 'L’horaire de l’événement a changé : {event}\nNouvel horaire : {when}, {where}.'],
    cancelled: ['Annulé : {event}', 'Désolé, l’événement est annulé : {event}\n({when}, {where}).'],
    reminder: ['Demain : {event}', 'Rappel : {event}\n{when}, {where}.\nSi tu ne peux pas venir, désinscris-toi pour que quelqu’un d’autre ait ta place.'],
    opened_in: ['Ouvert, tu es inscrit : {event}', 'Les inscriptions sont ouvertes pour un événement qui t’intéressait, et tu es inscrit : {event}\n{when}, {where}.\nSi tu ne peux pas venir, désinscris-toi sur la page de l’événement.'],
    opened_waitlist: ['Ouvert – tu es sur liste d’attente : {event}', 'Les inscriptions sont ouvertes pour un événement qui t’intéressait, mais il est complet : tu es sur liste d’attente : {event}\n{when}, {where}.\nSi quelqu’un se retire, tu passes automatiquement.'],
    opened: ['Inscriptions ouvertes : {event}', 'Les inscriptions sont ouvertes pour un événement qui t’intéressait : {event}\n{when}, {where}.\nNous n’avons pas pu t’inscrire automatiquement ; inscris-toi sur la page de l’événement.'],
  },
  it: {
    hello: 'Ciao {name},',
    open: 'La pagina dell’evento:',
    invite: ['Invito: {event}', '{by} ti ha invitato a questo evento: {event}\n{when}, {where}.\n\nPer iscriverti apri il link e accedi.'],
    joined: ['Iscritto: {event}', 'La tua iscrizione è registrata: {event}\n{when}, {where}.'],
    waitlist: ['Lista d’attesa: {event}', 'L’evento è completo, sei in lista d’attesa: {event}\n{when}, {where}.\nSe qualcuno si ritira, entri automaticamente e ricevi un’email.'],
    promoted: ['Sei dentro: {event}', 'Si è liberato un posto – sei passato dalla lista d’attesa: {event}\n{when}, {where}.'],
    changed: ['Modificato: {event}', 'L’orario dell’evento è cambiato: {event}\nNuovo orario: {when}, {where}.'],
    cancelled: ['Annullato: {event}', 'Purtroppo l’evento è annullato: {event}\n({when}, {where}).'],
    reminder: ['Domani: {event}', 'Promemoria: {event}\n{when}, {where}.\nSe non puoi venire, ritirati perché il tuo posto vada a qualcun altro.'],
    opened_in: ['Aperto, sei iscritto: {event}', 'Si sono aperte le iscrizioni a un evento che ti interessava e ti abbiamo iscritto: {event}\n{when}, {where}.\nSe non puoi venire, ritirati dalla pagina dell’evento.'],
    opened_waitlist: ['Aperto – sei in lista d’attesa: {event}', 'Si sono aperte le iscrizioni a un evento che ti interessava, ma è al completo e sei in lista d’attesa: {event}\n{when}, {where}.\nSe qualcuno si ritira, entri automaticamente.'],
    opened: ['Iscrizioni aperte: {event}', 'Si sono aperte le iscrizioni a un evento che ti interessava: {event}\n{when}, {where}.\nNon abbiamo potuto iscriverti automaticamente; iscriviti dalla pagina dell’evento.'],
  },
  pt: {
    hello: 'Olá {name},',
    open: 'A página do evento:',
    invite: ['Convite: {event}', '{by} convidou-te para este evento: {event}\n{when}, {where}.\n\nPara te inscreveres, abre a ligação e entra.'],
    joined: ['Inscrito: {event}', 'A tua inscrição está registada: {event}\n{when}, {where}.'],
    waitlist: ['Lista de espera: {event}', 'O evento está cheio, estás na lista de espera: {event}\n{when}, {where}.\nSe alguém desistir, entras automaticamente e recebes um e-mail.'],
    promoted: ['Estás dentro: {event}', 'Ficou um lugar livre – subiste da lista de espera: {event}\n{when}, {where}.'],
    changed: ['Alterado: {event}', 'A hora do evento mudou: {event}\nNova hora: {when}, {where}.'],
    cancelled: ['Cancelado: {event}', 'Lamentamos, o evento foi cancelado: {event}\n({when}, {where}).'],
    reminder: ['Amanhã: {event}', 'Lembrete: {event}\n{when}, {where}.\nSe não puderes ir, desiste para que outra pessoa fique com o teu lugar.'],
    opened_in: ['Aberto, e estás inscrito: {event}', 'Abriram as inscrições num evento que te interessava e inscrevemos-te: {event}\n{when}, {where}.\nSe não puderes vir, sai na página do evento.'],
    opened_waitlist: ['Aberto – estás na lista de espera: {event}', 'Abriram as inscrições num evento que te interessava, mas está cheio e estás na lista de espera: {event}\n{when}, {where}.\nSe alguém sair, entras automaticamente.'],
    opened: ['Inscrições abertas: {event}', 'Abriram as inscrições num evento que te interessava: {event}\n{when}, {where}.\nNão te conseguimos inscrever automaticamente; inscreve-te na página do evento.'],
  },
  nl: {
    hello: 'Hoi {name},',
    open: 'De pagina van het evenement:',
    invite: ['Uitnodiging: {event}', '{by} heeft je uitgenodigd voor dit evenement: {event}\n{when}, {where}.\n\nOpen de link en log in om je aan te melden.'],
    joined: ['Aangemeld: {event}', 'Je aanmelding is geregistreerd: {event}\n{when}, {where}.'],
    waitlist: ['Wachtlijst: {event}', 'Het evenement is vol, je staat op de wachtlijst: {event}\n{when}, {where}.\nAls iemand afhaakt, schuif je automatisch door en krijg je een e-mail.'],
    promoted: ['Je doet mee: {event}', 'Er is een plek vrijgekomen – je bent doorgeschoven van de wachtlijst: {event}\n{when}, {where}.'],
    changed: ['Gewijzigd: {event}', 'Het tijdstip van het evenement is gewijzigd: {event}\nNieuw tijdstip: {when}, {where}.'],
    cancelled: ['Geannuleerd: {event}', 'Helaas is het evenement geannuleerd: {event}\n({when}, {where}).'],
    reminder: ['Morgen: {event}', 'Herinnering: {event}\n{when}, {where}.\nKun je niet komen, meld je dan af zodat iemand anders je plek krijgt.'],
    opened_in: ['Open, je bent ingeschreven: {event}', 'De inschrijving voor een evenement waarin je geïnteresseerd was is open, en je bent ingeschreven: {event}\n{when}, {where}.\nKun je niet komen, meld je dan af op de pagina van het evenement.'],
    opened_waitlist: ['Open – je staat op de wachtlijst: {event}', 'De inschrijving voor een evenement waarin je geïnteresseerd was is open, maar het is vol: je staat op de wachtlijst: {event}\n{when}, {where}.\nAls iemand afzegt, schuif je automatisch door.'],
    opened: ['Inschrijving open: {event}', 'De inschrijving voor een evenement waarin je geïnteresseerd was is open: {event}\n{when}, {where}.\nWe konden je niet automatisch inschrijven; schrijf je in op de pagina van het evenement.'],
  },
  pl: {
    hello: 'Cześć {name}!',
    open: 'Strona wydarzenia:',
    invite: ['Zaproszenie: {event}', '{by} zaprasza cię na to wydarzenie: {event}\n{when}, {where}.\n\nAby się zapisać, otwórz link i zaloguj się.'],
    joined: ['Zapisano: {event}', 'Twój zapis został przyjęty: {event}\n{when}, {where}.'],
    waitlist: ['Lista rezerwowa: {event}', 'Brak miejsc, jesteś na liście rezerwowej: {event}\n{when}, {where}.\nJeśli ktoś zrezygnuje, wejdziesz automatycznie i dostaniesz e-mail.'],
    promoted: ['Jesteś na liście: {event}', 'Zwolniło się miejsce – wchodzisz z listy rezerwowej: {event}\n{when}, {where}.'],
    changed: ['Zmiana: {event}', 'Termin wydarzenia się zmienił: {event}\nNowy termin: {when}, {where}.'],
    cancelled: ['Odwołane: {event}', 'Niestety wydarzenie zostało odwołane: {event}\n({when}, {where}).'],
    reminder: ['Jutro: {event}', 'Przypomnienie: {event}\n{when}, {where}.\nJeśli nie możesz przyjść, wypisz się, aby twoje miejsce dostał ktoś inny.'],
    opened_in: ['Otwarte, jesteś zapisany: {event}', 'Otwarto zapisy na wydarzenie, którym byłeś zainteresowany, i zapisaliśmy cię: {event}\n{when}, {where}.\nJeśli nie możesz przyjść, wypisz się na stronie wydarzenia.'],
    opened_waitlist: ['Otwarte – jesteś na liście rezerwowej: {event}', 'Otwarto zapisy na wydarzenie, którym byłeś zainteresowany, ale jest pełne: jesteś na liście rezerwowej: {event}\n{when}, {where}.\nJeśli ktoś zrezygnuje, wejdziesz automatycznie.'],
    opened: ['Zapisy otwarte: {event}', 'Otwarto zapisy na wydarzenie, którym byłeś zainteresowany: {event}\n{when}, {where}.\nNie mogliśmy zapisać cię automatycznie; zapisz się na stronie wydarzenia.'],
  },
  cs: {
    hello: 'Ahoj {name},',
    open: 'Stránka akce:',
    invite: ['Pozvánka: {event}', '{by} tě zve na tuto akci: {event}\n{when}, {where}.\n\nPro přihlášení otevři odkaz a přihlas se.'],
    joined: ['Přihlášeno: {event}', 'Tvoje přihláška je zaznamenána: {event}\n{when}, {where}.'],
    waitlist: ['Čekací listina: {event}', 'Akce je plná, jsi na čekací listině: {event}\n{when}, {where}.\nKdyž někdo odstoupí, automaticky postoupíš a dostaneš e-mail.'],
    promoted: ['Jsi přihlášen: {event}', 'Uvolnilo se místo – postoupil(a) jsi z čekací listiny: {event}\n{when}, {where}.'],
    changed: ['Změna: {event}', 'Čas akce se změnil: {event}\nNový čas: {when}, {where}.'],
    cancelled: ['Zrušeno: {event}', 'Bohužel je akce zrušena: {event}\n({when}, {where}).'],
    reminder: ['Zítra: {event}', 'Připomínka: {event}\n{when}, {where}.\nPokud nemůžeš přijít, odhlas se, aby tvé místo dostal někdo jiný.'],
    opened_in: ['Otevřeno a jsi přihlášen: {event}', 'Otevřely se přihlášky na akci, která tě zajímala, a přihlásili jsme tě: {event}\n{when}, {where}.\nPokud nemůžeš přijít, odhlas se na stránce akce.'],
    opened_waitlist: ['Otevřeno – jsi na čekací listině: {event}', 'Otevřely se přihlášky na akci, která tě zajímala, ale je plná, takže jsi na čekací listině: {event}\n{when}, {where}.\nKdyž se někdo odhlásí, postoupíš automaticky.'],
    opened: ['Přihlášky otevřeny: {event}', 'Otevřely se přihlášky na akci, která tě zajímala: {event}\n{when}, {where}.\nAutomaticky jsme tě přihlásit nemohli; přihlas se na stránce akce.'],
  },
  sk: {
    hello: 'Ahoj {name},',
    open: 'Stránka podujatia:',
    invite: ['Pozvánka: {event}', '{by} ťa pozýva na toto podujatie: {event}\n{when}, {where}.\n\nNa prihlásenie otvor odkaz a prihlás sa.'],
    joined: ['Prihlásené: {event}', 'Tvoja prihláška je zaznamenaná: {event}\n{when}, {where}.'],
    waitlist: ['Čakacia listina: {event}', 'Podujatie je plné, si na čakacej listine: {event}\n{when}, {where}.\nKeď niekto odstúpi, automaticky postúpiš a dostaneš e-mail.'],
    promoted: ['Si prihlásený: {event}', 'Uvoľnilo sa miesto – postúpil(a) si z čakacej listiny: {event}\n{when}, {where}.'],
    changed: ['Zmena: {event}', 'Čas podujatia sa zmenil: {event}\nNový čas: {when}, {where}.'],
    cancelled: ['Zrušené: {event}', 'Žiaľ, podujatie je zrušené: {event}\n({when}, {where}).'],
    reminder: ['Zajtra: {event}', 'Pripomienka: {event}\n{when}, {where}.\nAk nemôžeš prísť, odhlás sa, aby tvoje miesto dostal niekto iný.'],
    opened_in: ['Otvorené a si prihlásený: {event}', 'Otvorili sa prihlášky na podujatie, ktoré ťa zaujímalo, a prihlásili sme ťa: {event}\n{when}, {where}.\nAk nemôžeš prísť, odhlás sa na stránke podujatia.'],
    opened_waitlist: ['Otvorené – si na čakacej listine: {event}', 'Otvorili sa prihlášky na podujatie, ktoré ťa zaujímalo, ale je plné, takže si na čakacej listine: {event}\n{when}, {where}.\nKeď sa niekto odhlási, postúpiš automaticky.'],
    opened: ['Prihlášky otvorené: {event}', 'Otvorili sa prihlášky na podujatie, ktoré ťa zaujímalo: {event}\n{when}, {where}.\nAutomaticky sme ťa prihlásiť nemohli; prihlás sa na stránke podujatia.'],
  },
  hr: {
    hello: 'Bok {name},',
    open: 'Stranica događaja:',
    invite: ['Pozivnica: {event}', '{by} te poziva na ovaj događaj: {event}\n{when}, {where}.\n\nZa prijavu otvori link i prijavi se.'],
    joined: ['Prijava zabilježena: {event}', 'Tvoja prijava je zabilježena: {event}\n{when}, {where}.'],
    waitlist: ['Lista čekanja: {event}', 'Događaj je popunjen, na listi čekanja si: {event}\n{when}, {where}.\nAko netko odustane, automatski ulaziš i dobivaš e-poruku.'],
    promoted: ['Ulaziš na događaj: {event}', 'Oslobodilo se mjesto – s liste čekanja ulaziš među prijavljene: {event}\n{when}, {where}.'],
    changed: ['Promjena: {event}', 'Promijenilo se vrijeme događaja: {event}\nNovo vrijeme: {when}, {where}.'],
    cancelled: ['Otkazano: {event}', 'Nažalost, događaj je otkazan: {event}\n({when}, {where}).'],
    reminder: ['Sutra: {event}', 'Podsjetnik: {event}\n{when}, {where}.\nAko ne možeš doći, odjavi se da tvoje mjesto dobije netko drugi.'],
    opened_in: ['Otvoreno je i na popisu si: {event}', 'Otvorile su se prijave za događaj koji te zanima i tvoja prijava je zabilježena: {event}\n{when}, {where}.\nAko ne možeš doći, odjavi se na stranici događaja.'],
    opened_waitlist: ['Otvoreno – na listi čekanja si: {event}', 'Otvorile su se prijave za događaj koji te zanima, ali je popunjen pa si na listi čekanja: {event}\n{when}, {where}.\nAko netko odustane, automatski ulaziš.'],
    opened: ['Prijave su otvorene: {event}', 'Otvorile su se prijave za događaj koji te zanima: {event}\n{when}, {where}.\nAutomatska prijava nije uspjela; prijavi se na stranici događaja.'],
  },
  sr: {
    hello: 'Zdravo {name},',
    open: 'Stranica događaja:',
    invite: ['Pozivnica: {event}', '{by} te poziva na ovaj događaj: {event}\n{when}, {where}.\n\nZa prijavu otvori link i prijavi se.'],
    joined: ['Prijava zabeležena: {event}', 'Tvoja prijava je zabeležena: {event}\n{when}, {where}.'],
    waitlist: ['Lista čekanja: {event}', 'Događaj je popunjen, na listi čekanja si: {event}\n{when}, {where}.\nAko neko odustane, automatski ulaziš i dobijaš imejl.'],
    promoted: ['Ulaziš na događaj: {event}', 'Oslobodilo se mesto – sa liste čekanja ulaziš među prijavljene: {event}\n{when}, {where}.'],
    changed: ['Promena: {event}', 'Promenilo se vreme događaja: {event}\nNovo vreme: {when}, {where}.'],
    cancelled: ['Otkazano: {event}', 'Nažalost, događaj je otkazan: {event}\n({when}, {where}).'],
    reminder: ['Sutra: {event}', 'Podsetnik: {event}\n{when}, {where}.\nAko ne možeš da dođeš, odjavi se da tvoje mesto dobije neko drugi.'],
    opened_in: ['Otvoreno je i na spisku si: {event}', 'Otvorile su se prijave za događaj koji te zanima i tvoja prijava je zabeležena: {event}\n{when}, {where}.\nAko ne možeš da dođeš, odjavi se na stranici događaja.'],
    opened_waitlist: ['Otvoreno – na listi čekanja si: {event}', 'Otvorile su se prijave za događaj koji te zanima, ali je popunjen, pa si na listi čekanja: {event}\n{when}, {where}.\nAko neko odustane, automatski ulaziš.'],
    opened: ['Prijave su otvorene: {event}', 'Otvorile su se prijave za događaj koji te zanima: {event}\n{when}, {where}.\nAutomatska prijava nije uspela; prijavi se na stranici događaja.'],
  },
  sl: {
    hello: 'Živjo {name},',
    open: 'Stran dogodka:',
    invite: ['Vabilo: {event}', '{by} te vabi na ta dogodek: {event}\n{when}, {where}.\n\nZa prijavo odpri povezavo in se prijavi.'],
    joined: ['Prijava zabeležena: {event}', 'Tvoja prijava je zabeležena: {event}\n{when}, {where}.'],
    waitlist: ['Čakalni seznam: {event}', 'Dogodek je poln, si na čakalnem seznamu: {event}\n{when}, {where}.\nČe kdo odpove, se samodejno premakneš med prijavljene in dobiš e-pošto.'],
    promoted: ['Na seznamu si: {event}', 'Sprostilo se je mesto – s čakalnega seznama prehajaš med prijavljene: {event}\n{when}, {where}.'],
    changed: ['Sprememba: {event}', 'Čas dogodka se je spremenil: {event}\nNov čas: {when}, {where}.'],
    cancelled: ['Odpovedano: {event}', 'Žal je dogodek odpovedan: {event}\n({when}, {where}).'],
    reminder: ['Jutri: {event}', 'Opomnik: {event}\n{when}, {where}.\nČe ne moreš priti, se odjavi, da tvoje mesto dobi kdo drug.'],
    opened_in: ['Odprto in si na seznamu: {event}', 'Odprle so se prijave za dogodek, ki te zanima, in tvoja prijava je zabeležena: {event}\n{when}, {where}.\nČe ne moreš priti, se odjavi na strani dogodka.'],
    opened_waitlist: ['Odprto – si na čakalnem seznamu: {event}', 'Odprle so se prijave za dogodek, ki te zanima, vendar je poln, zato si na čakalnem seznamu: {event}\n{when}, {where}.\nČe kdo odpove, se samodejno premakneš med prijavljene.'],
    opened: ['Prijave so odprte: {event}', 'Odprle so se prijave za dogodek, ki te zanima: {event}\n{when}, {where}.\nSamodejna prijava ni uspela; prijavi se na strani dogodka.'],
  },
  uk: {
    hello: 'Привіт, {name}!',
    open: 'Сторінка події:',
    invite: ['Запрошення: {event}', '{by} запрошує тебе на цю подію: {event}\n{when}, {where}.\n\nЩоб записатися, відкрий посилання й увійди.'],
    joined: ['Тебе записано: {event}', 'Твій запис на подію збережено: {event}\n{when}, {where}.'],
    waitlist: ['Список очікування: {event}', 'Місць на подію немає, ти у списку очікування: {event}\n{when}, {where}.\nЯкщо хтось відмовиться, тебе буде записано автоматично, і ти отримаєш лист.'],
    promoted: ['Тебе записано: {event}', 'Звільнилося місце – тебе переведено зі списку очікування до учасників: {event}\n{when}, {where}.'],
    changed: ['Зміна: {event}', 'Час події змінився: {event}\nНовий час: {when}, {where}.'],
    cancelled: ['Скасовано: {event}', 'На жаль, подію скасовано: {event}\n({when}, {where}).'],
    reminder: ['Завтра: {event}', 'Нагадування: {event}\n{when}, {where}.\nЯкщо не зможеш прийти, скасуй запис, щоб твоє місце дісталося комусь іншому.'],
    opened_in: ['Запис відкрито, і тебе записано: {event}', 'Відкрився запис на подію, яка тебе цікавить, і тебе записано: {event}\n{when}, {where}.\nЯкщо не зможеш прийти, скасуй запис на сторінці події.'],
    opened_waitlist: ['Запис відкрито – ти у списку очікування: {event}', 'Відкрився запис на подію, яка тебе цікавить, але місць уже немає, тож ти у списку очікування: {event}\n{when}, {where}.\nЯкщо хтось відмовиться, тебе буде записано автоматично.'],
    opened: ['Запис відкрито: {event}', 'Відкрився запис на подію, яка тебе цікавить: {event}\n{when}, {where}.\nАвтоматично записати не вдалося; запишись на сторінці події.'],
  },
};

export interface EventMailInfo {
  name: string;
  event: string;
  startsAt: number;
  where: string;
  link: string;
  by?: string;
}

/** An event message's language, its time, and the filling in of its texts. */
function parts(lang: string | undefined, i: EventMailInfo, timeZone: string) {
  const l = mailLang(lang);
  const format = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALES[l], { timeZone, ...o });
  // Always with its zone ("19:00 EET"): who reads it may be where the clocks show something else.
  const zone = format({ timeZoneName: 'short' }).formatToParts(i.startsAt).find((x) => x.type === 'timeZoneName')?.value ?? timeZone;
  const when = `${format({ dateStyle: 'full', timeStyle: 'short' }).format(i.startsAt)} ${zone}`;
  const fill = (s: string) =>
    s.replaceAll('{event}', i.event).replaceAll('{when}', when).replaceAll('{where}', i.where).replaceAll('{by}', i.by ?? '').replaceAll('{name}', i.name);
  return { l, when, fill };
}

export function eventMailText(lang: string | undefined, kind: EventMailKind, i: EventMailInfo, timeZone: string): { subject: string; text: string } {
  const { l, fill } = parts(lang, i, timeZone);
  const t = EVENT_TEXTS[l];
  const [subject, body] = t[kind];
  return { subject: `${fill(subject)} – MACSOK Play`, text: `${fill(t.hello)}\n\n${fill(body)}\n\n${t.open}\n${i.link}\n\n${TEXTS[l].sign}` };
}

/** The same as a notification: the subject, and when and where it is. */
export function eventPushText(lang: string | undefined, kind: EventMailKind, i: EventMailInfo, timeZone: string): { title: string; body: string } {
  const { l, when, fill } = parts(lang, i, timeZone);
  return { title: fill(EVENT_TEXTS[l][kind][0]), body: [when, i.where].filter(Boolean).join('\n') };
}
