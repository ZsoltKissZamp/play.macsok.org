// Sending an email, or printing it to the console when there is no SMTP_HOST.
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

/** The languages the emails and notifications are written in (the app's: src/i18n). */
export const MAIL_LANGS = ['hu', 'ro', 'en', 'de', 'es', 'fr', 'it', 'pt', 'nl', 'pl', 'cs', 'sk', 'hr', 'sr', 'sl', 'uk'] as const;
export type MailLang = (typeof MAIL_LANGS)[number];
export const isMailLang = (x: unknown): x is MailLang => MAIL_LANGS.includes(x as MailLang);
/** A user's language; Hungarian for those who signed up before it was kept. */
export const mailLang = (x: unknown): MailLang => (isMailLang(x) ? x : 'hu');
