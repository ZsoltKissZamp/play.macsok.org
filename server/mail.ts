// Outgoing email (verification, password reset, events, feedback to the admins). Without SMTP_HOST the mail is printed to
// the console, which is enough for development.
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Where a reply goes (feedback: to whoever sent it). */
  replyTo?: string;
}

export type Mailer = (m: Mail) => Promise<void>;

export function createMailer(env: NodeJS.ProcessEnv): Mailer {
  if (!env.SMTP_HOST) {
    return async (m) => console.log(`play: mail to ${m.to}: ${m.subject}\n${m.text}\n`);
  }
  const port = Number(env.SMTP_PORT ?? 587);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  const from = env.MAIL_FROM ?? env.SMTP_USER ?? 'play@macsok.org';
  return async (m) => {
    await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, replyTo: m.replyTo });
  };
}

type MailLang = 'hu' | 'ro' | 'en' | 'de' | 'es' | 'fr' | 'it' | 'pt' | 'nl' | 'pl' | 'cs' | 'sk';

const TEXTS: Record<MailLang, { verifySubject: string; verify: string; resetSubject: string; reset: string; sign: string }> = {
  hu: {
    verifySubject: 'Erősítsd meg az e-mail-címed – MACSOK Play',
    verify: 'Szia {name}!\n\nA fiókod megerősítéséhez nyisd meg ezt a linket:\n{link}\n\nHa nem te regisztráltál, hagyd figyelmen kívül ezt a levelet.',
    resetSubject: 'Új jelszó – MACSOK Play',
    reset: 'Szia {name}!\n\nÚj jelszót ezen a linken adhatsz meg (1 óráig érvényes):\n{link}\n\nHa nem te kérted, hagyd figyelmen kívül ezt a levelet.',
    sign: 'MACSOK – Marosvásárhelyi Csocsó Klub',
  },
  ro: {
    verifySubject: 'Confirmă adresa de e-mail – MACSOK Play',
    verify: 'Salut {name}!\n\nPentru a confirma contul, deschide acest link:\n{link}\n\nDacă nu tu te-ai înregistrat, ignoră acest e-mail.',
    resetSubject: 'Parolă nouă – MACSOK Play',
    reset: 'Salut {name}!\n\nPoți seta o parolă nouă la acest link (valabil 1 oră):\n{link}\n\nDacă nu tu ai cerut-o, ignoră acest e-mail.',
    sign: 'MACSOK – Clubul de Fotbal de Masă din Târgu Mureș',
  },
  en: {
    verifySubject: 'Confirm your email – MACSOK Play',
    verify: 'Hi {name},\n\nTo confirm your account, open this link:\n{link}\n\nIf you did not sign up, ignore this email.',
    resetSubject: 'New password – MACSOK Play',
    reset: 'Hi {name},\n\nYou can set a new password with this link (valid for 1 hour):\n{link}\n\nIf you did not ask for it, ignore this email.',
    sign: 'MACSOK – Târgu Mureș Table Football Club',
  },
  de: {
    verifySubject: 'E-Mail-Adresse bestätigen – MACSOK Play',
    verify: 'Hallo {name},\n\nzum Bestätigen deines Kontos öffne diesen Link:\n{link}\n\nWenn du dich nicht registriert hast, ignoriere diese E-Mail.',
    resetSubject: 'Neues Passwort – MACSOK Play',
    reset: 'Hallo {name},\n\nüber diesen Link kannst du ein neues Passwort setzen (1 Stunde gültig):\n{link}\n\nWenn du das nicht angefordert hast, ignoriere diese E-Mail.',
    sign: 'MACSOK – Tischfußballclub Târgu Mureș',
  },
  es: {
    verifySubject: 'Confirma tu correo – MACSOK Play',
    verify: '¡Hola, {name}!\n\nPara confirmar tu cuenta, abre este enlace:\n{link}\n\nSi no te has registrado, ignora este correo.',
    resetSubject: 'Nueva contraseña – MACSOK Play',
    reset: '¡Hola, {name}!\n\nPuedes poner una nueva contraseña con este enlace (válido 1 hora):\n{link}\n\nSi no lo has pedido, ignora este correo.',
    sign: 'MACSOK – Club de Futbolín de Târgu Mureș',
  },
  fr: {
    verifySubject: 'Confirme ton e-mail – MACSOK Play',
    verify: 'Salut {name},\n\nPour confirmer ton compte, ouvre ce lien :\n{link}\n\nSi tu ne t’es pas inscrit, ignore cet e-mail.',
    resetSubject: 'Nouveau mot de passe – MACSOK Play',
    reset: 'Salut {name},\n\nTu peux choisir un nouveau mot de passe avec ce lien (valable 1 heure) :\n{link}\n\nSi tu ne l’as pas demandé, ignore cet e-mail.',
    sign: 'MACSOK – Club de baby-foot de Târgu Mureș',
  },
  it: {
    verifySubject: 'Conferma la tua email – MACSOK Play',
    verify: 'Ciao {name},\n\nper confermare il tuo account apri questo link:\n{link}\n\nSe non ti sei registrato, ignora questa email.',
    resetSubject: 'Nuova password – MACSOK Play',
    reset: 'Ciao {name},\n\npuoi impostare una nuova password con questo link (valido 1 ora):\n{link}\n\nSe non l’hai richiesta, ignora questa email.',
    sign: 'MACSOK – Club di calcio balilla di Târgu Mureș',
  },
  pt: {
    verifySubject: 'Confirma o teu e-mail – MACSOK Play',
    verify: 'Olá {name},\n\nPara confirmares a tua conta, abre esta ligação:\n{link}\n\nSe não te registaste, ignora este e-mail.',
    resetSubject: 'Nova palavra-passe – MACSOK Play',
    reset: 'Olá {name},\n\nPodes definir uma nova palavra-passe com esta ligação (válida 1 hora):\n{link}\n\nSe não a pediste, ignora este e-mail.',
    sign: 'MACSOK – Clube de Matraquilhos de Târgu Mureș',
  },
  nl: {
    verifySubject: 'Bevestig je e-mail – MACSOK Play',
    verify: 'Hoi {name},\n\nOpen deze link om je account te bevestigen:\n{link}\n\nHeb je je niet geregistreerd, negeer dan deze e-mail.',
    resetSubject: 'Nieuw wachtwoord – MACSOK Play',
    reset: 'Hoi {name},\n\nMet deze link kun je een nieuw wachtwoord instellen (1 uur geldig):\n{link}\n\nHeb je dit niet aangevraagd, negeer dan deze e-mail.',
    sign: 'MACSOK – Tafelvoetbalclub Târgu Mureș',
  },
  pl: {
    verifySubject: 'Potwierdź adres e-mail – MACSOK Play',
    verify: 'Cześć {name}!\n\nAby potwierdzić konto, otwórz ten link:\n{link}\n\nJeśli to nie ty się rejestrowałeś, zignoruj tę wiadomość.',
    resetSubject: 'Nowe hasło – MACSOK Play',
    reset: 'Cześć {name}!\n\nNowe hasło możesz ustawić pod tym linkiem (ważny 1 godzinę):\n{link}\n\nJeśli to nie ty o to prosiłeś, zignoruj tę wiadomość.',
    sign: 'MACSOK – Klub Piłkarzyków w Târgu Mureș',
  },
  cs: {
    verifySubject: 'Potvrď svůj e-mail – MACSOK Play',
    verify: 'Ahoj {name},\n\npro potvrzení účtu otevři tento odkaz:\n{link}\n\nPokud ses neregistroval(a), tento e-mail ignoruj.',
    resetSubject: 'Nové heslo – MACSOK Play',
    reset: 'Ahoj {name},\n\nnové heslo si můžeš nastavit na tomto odkazu (platí 1 hodinu):\n{link}\n\nPokud jsi o to nežádal(a), tento e-mail ignoruj.',
    sign: 'MACSOK – Klub stolního fotbalu Târgu Mureș',
  },
  sk: {
    verifySubject: 'Potvrď svoj e-mail – MACSOK Play',
    verify: 'Ahoj {name},\n\nna potvrdenie účtu otvor tento odkaz:\n{link}\n\nAk si sa neregistroval(a), tento e-mail ignoruj.',
    resetSubject: 'Nové heslo – MACSOK Play',
    reset: 'Ahoj {name},\n\nnové heslo si môžeš nastaviť na tomto odkaze (platí 1 hodinu):\n{link}\n\nAk si o to nežiadal(a), tento e-mail ignoruj.',
    sign: 'MACSOK – Klub stolného futbalu Târgu Mureș',
  },
};

export function mailText(lang: string | undefined, kind: 'verify' | 'reset', name: string, link: string): { subject: string; text: string } {
  const t = TEXTS[(lang as MailLang) in TEXTS ? (lang as MailLang) : 'hu'];
  const body = (kind === 'verify' ? t.verify : t.reset).replace('{name}', name).replace('{link}', link);
  return { subject: kind === 'verify' ? t.verifySubject : t.resetSubject, text: `${body}\n\n${t.sign}` };
}

// ------------------------------------------------------------------ events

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
};

/** Subject and first paragraph of each event mail; {event} {when} {where} {by} are filled in. */
const EVENT_TEXTS: Record<MailLang, Record<EventMailKind, [string, string]> & { hello: string; open: string }> = {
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
};

export interface EventMailInfo {
  name: string;
  event: string;
  startsAt: number;
  where: string;
  link: string;
  by?: string;
}

export function eventMailText(lang: string | undefined, kind: EventMailKind, i: EventMailInfo, timeZone: string): { subject: string; text: string } {
  const l: MailLang = (lang as MailLang) in EVENT_TEXTS ? (lang as MailLang) : 'hu';
  const t = EVENT_TEXTS[l];
  const when = new Intl.DateTimeFormat(LOCALES[l], { timeZone, dateStyle: 'full', timeStyle: 'short' }).format(i.startsAt);
  const fill = (s: string) =>
    s.replaceAll('{event}', i.event).replaceAll('{when}', when).replaceAll('{where}', i.where).replaceAll('{by}', i.by ?? '').replaceAll('{name}', i.name);
  const [subject, body] = t[kind];
  return { subject: `${fill(subject)} – MACSOK Play`, text: `${fill(t.hello)}\n\n${fill(body)}\n\n${t.open}\n${i.link}\n\n${TEXTS[l].sign}` };
}

const FEEDBACK_KIND_HU = { bug: 'Hiba', idea: 'Ötlet', other: 'Egyéb' } as const;

/** New feedback, to the admins (in Hungarian: the club's language). */
export function feedbackMailText(
  f: { kind: keyof typeof FEEDBACK_KIND_HU; text: string; page?: string; device?: string; images: number },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  const first = f.text.split('\n')[0].slice(0, 60);
  return {
    subject: `MACSOK Play visszajelzés (${FEEDBACK_KIND_HU[f.kind]}): ${first}`,
    text: [
      `${from.name} <${from.email}> visszajelzést küldött.`,
      '',
      `Típus: ${FEEDBACK_KIND_HU[f.kind]}`,
      f.page ? `Oldal: ${f.page}` : '',
      f.images ? `Képek: ${f.images} db (az admin oldalon láthatók)` : '',
      f.device ? `Eszköz: ${f.device}` : '',
      '',
      f.text,
      '',
      `Megnyitás: ${link}`,
      'Erre a levélre válaszolva a beküldőnek írsz.',
    ]
      .filter((l, i, a) => l !== '' || a[i - 1] !== '')
      .join('\n'),
  };
}

// ------------------------------------------------------------------ own locations (PLAN.md 13.)

/** A local admin asks for the official approval: to the admins, in Hungarian (the club's language). */
export function officialRequestMailText(
  l: { name: string; address: string; tables: number; note?: string },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  return {
    subject: `MACSOK Play: hivatalos jóváhagyást kér – ${l.name}`,
    text: [
      `${from.name} <${from.email}> hivatalos jóváhagyást kér a helyszínére.`,
      '',
      `Helyszín: ${l.name}`,
      `Cím: ${l.address}`,
      `Asztalok: ${l.tables}`,
      ...(l.note ? ['', l.note] : []),
      '',
      `Jóváhagyás vagy elutasítás az Admin oldalon: ${link}`,
      'Erre a levélre válaszolva a kérőnek írsz.',
    ].join('\n'),
  };
}

type LocationMailKind = 'approve' | 'reject' | 'revoke';

const LOCATION_TEXTS: Record<MailLang, Record<LocationMailKind, [string, string]> & { why: string; open: string }> = {
  hu: {
    why: 'Indoklás:',
    open: 'A helyszíned kezelése:',
    approve: ['Hivatalos lett: {location}', 'Egy admin jóváhagyta a helyszínedet: {location}. Mostantól hivatalos, és nyilvánossá teheted.'],
    reject: ['Nem lett jóváhagyva: {location}', 'Egy admin most nem hagyta jóvá a helyszínedet: {location}. Ugyanúgy használhatod meghívásos eseményekre, és egy nap múlva újra kérheted a jóváhagyást.'],
    revoke: ['Már nem hivatalos: {location}', 'Egy admin visszavonta a helyszíned hivatalos státuszát: {location}. A helyszín már nem nyilvános, de meghívásos eseményekre továbbra is használhatod.'],
  },
  ro: {
    why: 'Motiv:',
    open: 'Administrarea locației tale:',
    approve: ['A devenit oficială: {location}', 'Un administrator ți-a aprobat locația: {location}. De acum este oficială și o poți face publică.'],
    reject: ['Nu a fost aprobată: {location}', 'Un administrator nu ți-a aprobat acum locația: {location}. O poți folosi în continuare pentru evenimente pe bază de invitație și poți cere din nou aprobarea peste o zi.'],
    revoke: ['Nu mai este oficială: {location}', 'Un administrator a retras statutul oficial al locației tale: {location}. Locația nu mai este publică, dar o poți folosi în continuare pentru evenimente pe bază de invitație.'],
  },
  en: {
    why: 'Reason:',
    open: 'Manage your location:',
    approve: ['Now official: {location}', 'An admin has approved your location: {location}. It is now official and you can make it public.'],
    reject: ['Not approved: {location}', 'An admin has not approved your location for now: {location}. You can still use it for invitation-only events, and ask again in a day.'],
    revoke: ['No longer official: {location}', 'An admin has withdrawn the official status of your location: {location}. It is no longer public, but you can still use it for invitation-only events.'],
  },
  de: {
    why: 'Begründung:',
    open: 'Deinen Ort verwalten:',
    approve: ['Jetzt offiziell: {location}', 'Ein Admin hat deinen Ort freigegeben: {location}. Er ist jetzt offiziell, und du kannst ihn öffentlich machen.'],
    reject: ['Nicht freigegeben: {location}', 'Ein Admin hat deinen Ort vorerst nicht freigegeben: {location}. Du kannst ihn weiter für Veranstaltungen mit Einladung nutzen und in einem Tag erneut anfragen.'],
    revoke: ['Nicht mehr offiziell: {location}', 'Ein Admin hat den offiziellen Status deines Ortes zurückgenommen: {location}. Er ist nicht mehr öffentlich, für Veranstaltungen mit Einladung kannst du ihn weiter nutzen.'],
  },
  es: {
    why: 'Motivo:',
    open: 'Gestiona tu local:',
    approve: ['Ya es oficial: {location}', 'Un administrador ha aprobado tu local: {location}. Ya es oficial y puedes hacerlo público.'],
    reject: ['No aprobado: {location}', 'Un administrador no ha aprobado tu local por ahora: {location}. Puedes seguir usándolo para eventos con invitación y volver a pedirlo en un día.'],
    revoke: ['Ya no es oficial: {location}', 'Un administrador ha retirado el estado oficial de tu local: {location}. Ya no es público, pero puedes seguir usándolo para eventos con invitación.'],
  },
  fr: {
    why: 'Motif :',
    open: 'Gérer ton lieu :',
    approve: ['Désormais officiel : {location}', 'Un admin a approuvé ton lieu : {location}. Il est désormais officiel et tu peux le rendre public.'],
    reject: ['Non approuvé : {location}', 'Un admin n’a pas approuvé ton lieu pour l’instant : {location}. Tu peux toujours l’utiliser pour des événements sur invitation, et redemander dans un jour.'],
    revoke: ['N’est plus officiel : {location}', 'Un admin a retiré le statut officiel de ton lieu : {location}. Il n’est plus public, mais tu peux toujours l’utiliser pour des événements sur invitation.'],
  },
  it: {
    why: 'Motivo:',
    open: 'Gestisci il tuo locale:',
    approve: ['Ora è ufficiale: {location}', 'Un admin ha approvato il tuo locale: {location}. Ora è ufficiale e puoi renderlo pubblico.'],
    reject: ['Non approvato: {location}', 'Per ora un admin non ha approvato il tuo locale: {location}. Puoi continuare a usarlo per eventi su invito e richiederlo di nuovo tra un giorno.'],
    revoke: ['Non è più ufficiale: {location}', 'Un admin ha revocato lo stato ufficiale del tuo locale: {location}. Non è più pubblico, ma puoi continuare a usarlo per eventi su invito.'],
  },
  pt: {
    why: 'Motivo:',
    open: 'Gerir o teu local:',
    approve: ['Agora é oficial: {location}', 'Um admin aprovou o teu local: {location}. Agora é oficial e podes torná-lo público.'],
    reject: ['Não aprovado: {location}', 'Um admin não aprovou o teu local por agora: {location}. Podes continuar a usá-lo para eventos por convite e pedir de novo dentro de um dia.'],
    revoke: ['Já não é oficial: {location}', 'Um admin retirou o estado oficial do teu local: {location}. Já não é público, mas podes continuar a usá-lo para eventos por convite.'],
  },
  nl: {
    why: 'Reden:',
    open: 'Je locatie beheren:',
    approve: ['Nu officieel: {location}', 'Een beheerder heeft je locatie goedgekeurd: {location}. Ze is nu officieel en je kunt haar openbaar maken.'],
    reject: ['Niet goedgekeurd: {location}', 'Een beheerder heeft je locatie voorlopig niet goedgekeurd: {location}. Je kunt haar blijven gebruiken voor evenementen op uitnodiging en over een dag opnieuw aanvragen.'],
    revoke: ['Niet meer officieel: {location}', 'Een beheerder heeft de officiële status van je locatie ingetrokken: {location}. Ze is niet meer openbaar, maar je kunt haar blijven gebruiken voor evenementen op uitnodiging.'],
  },
  pl: {
    why: 'Powód:',
    open: 'Zarządzaj swoim lokalem:',
    approve: ['Jest już oficjalny: {location}', 'Administrator zatwierdził twój lokal: {location}. Jest teraz oficjalny i możesz go upublicznić.'],
    reject: ['Nie zatwierdzono: {location}', 'Administrator na razie nie zatwierdził twojego lokalu: {location}. Nadal możesz go używać do wydarzeń na zaproszenie i poprosić ponownie za dzień.'],
    revoke: ['Już nie jest oficjalny: {location}', 'Administrator cofnął oficjalny status twojego lokalu: {location}. Nie jest już publiczny, ale nadal możesz go używać do wydarzeń na zaproszenie.'],
  },
  cs: {
    why: 'Důvod:',
    open: 'Správa tvého místa:',
    approve: ['Je oficiální: {location}', 'Administrátor schválil tvé místo: {location}. Je teď oficiální a můžeš ho zveřejnit.'],
    reject: ['Neschváleno: {location}', 'Administrátor tvé místo zatím neschválil: {location}. Dál ho můžeš používat pro akce na pozvání a za den požádat znovu.'],
    revoke: ['Už není oficiální: {location}', 'Administrátor odebral tvému místu oficiální status: {location}. Už není veřejné, ale dál ho můžeš používat pro akce na pozvání.'],
  },
  sk: {
    why: 'Dôvod:',
    open: 'Správa tvojho miesta:',
    approve: ['Je oficiálne: {location}', 'Administrátor schválil tvoje miesto: {location}. Je teraz oficiálne a môžeš ho zverejniť.'],
    reject: ['Neschválené: {location}', 'Administrátor tvoje miesto zatiaľ neschválil: {location}. Ďalej ho môžeš používať na podujatia na pozvanie a o deň požiadať znova.'],
    revoke: ['Už nie je oficiálne: {location}', 'Administrátor odobral tvojmu miestu oficiálny status: {location}. Už nie je verejné, ale ďalej ho môžeš používať na podujatia na pozvanie.'],
  },
};

/** An admin's decision on a user's own location, to its maker in their language. */
export function locationMailText(
  lang: string | undefined,
  kind: LocationMailKind,
  i: { name: string; location: string; reason?: string; link: string },
): { subject: string; text: string } {
  const l: MailLang = (lang as MailLang) in LOCATION_TEXTS ? (lang as MailLang) : 'hu';
  const t = LOCATION_TEXTS[l];
  const fill = (s: string) => s.replaceAll('{location}', i.location).replaceAll('{name}', i.name);
  const [subject, body] = t[kind];
  const why = i.reason ? `\n\n${t.why} ${i.reason}` : '';
  return {
    subject: `${fill(subject)} – MACSOK Play`,
    text: `${fill(EVENT_TEXTS[l].hello)}\n\n${fill(body)}${why}\n\n${t.open}\n${i.link}\n\n${TEXTS[l].sign}`,
  };
}

/** A local admin asks for a new table type: to the admins, in Hungarian. */
export function tableTypeRequestMailText(
  r: { label: string; location: string; note?: string },
  from: { name: string; email: string },
  link: string,
): { subject: string; text: string } {
  return {
    subject: `MACSOK Play: új asztaltípus kérése – ${r.label}`,
    text: [
      `${from.name} <${from.email}> új asztaltípust kér a katalógusba.`,
      '',
      `Típus: ${r.label}`,
      `Helyszín: ${r.location}`,
      ...(r.note ? ['', r.note] : []),
      '',
      `Jóváhagyás vagy elutasítás az Admin oldalon: ${link}`,
      'Erre a levélre válaszolva a kérőnek írsz.',
    ].join('\n'),
  };
}
