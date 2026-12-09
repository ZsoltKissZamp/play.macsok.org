// Outgoing email (verification, password reset). Without SMTP_HOST the mail is printed to
// the console, which is enough for development.
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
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
    await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text });
  };
}

type MailLang = 'hu' | 'ro' | 'en' | 'de';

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
};

export function mailText(lang: string | undefined, kind: 'verify' | 'reset', name: string, link: string): { subject: string; text: string } {
  const t = TEXTS[(lang as MailLang) in TEXTS ? (lang as MailLang) : 'hu'];
  const body = (kind === 'verify' ? t.verify : t.reset).replace('{name}', name).replace('{link}', link);
  return { subject: kind === 'verify' ? t.verifySubject : t.resetSubject, text: `${body}\n\n${t.sign}` };
}

// ------------------------------------------------------------------ events

export type EventMailKind = 'invite' | 'joined' | 'waitlist' | 'promoted' | 'changed' | 'cancelled' | 'reminder';

const LOCALES: Record<MailLang, string> = { hu: 'hu-HU', ro: 'ro-RO', en: 'en-GB', de: 'de-DE' };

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
