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
