// Sending an email, or printing it to the console when there is no SMTP_HOST.
import nodemailer from 'nodemailer';
import { isLang, type Lang } from '../../shared/langs';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Where a reply goes (feedback: to whoever sent it). */
  replyTo?: string;
}

export type Mailer = (m: Mail) => Promise<void>;

/**
 * Whether a user gets a notification email: not when banned, nor when they switched them off,
 * unless it is one that comes either way (`always`: an invitation to an event).
 */
export const wantsMail = (u: { status: 'active' | 'banned'; mailOff?: true }, always = false) => u.status !== 'banned' && (always || !u.mailOff);

/** How long a mail server may take, in ms: to be reached and greet, and to answer each step after that. */
const PATIENCE = { connect: 10_000, answer: 20_000 };

export function createMailer(env: NodeJS.ProcessEnv, patience = PATIENCE): Mailer {
  if (!env.SMTP_HOST) {
    return async (m) => console.log(`play: mail to ${m.to}: ${m.subject}\n${m.text}\n`);
  }
  const port = Number(env.SMTP_PORT ?? 587);
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    connectionTimeout: patience.connect,
    greetingTimeout: patience.connect,
    socketTimeout: patience.answer,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  });
  const from = env.MAIL_FROM ?? env.SMTP_USER ?? 'play@macsok.org';
  return async (m) => {
    await transport.sendMail({ from, to: m.to, subject: m.subject, text: m.text, replyTo: m.replyTo });
  };
}

/** The mail server cannot be reached, or stops answering: nodemailer's names for it. */
const AWAY = new Set<unknown>(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS']);

/**
 * Whether the same mail may go later: the server was away, or said "not now" (a 4xx answer).
 * One that fell silent at the very end may have taken the mail, which then arrives twice: better than not at all.
 */
export function mayWorkLater(e: unknown): boolean {
  const { code, responseCode } = (e ?? {}) as { code?: unknown; responseCode?: unknown };
  if (typeof responseCode === 'number') return responseCode >= 400 && responseCode < 500;
  return AWAY.has(code);
}

/** The languages the emails and notifications are written in: the app's (shared/langs). */
export type MailLang = Lang;
export const isMailLang = isLang;
/** A user's language; Hungarian for those who signed up before it was kept. */
export const mailLang = (x: unknown): MailLang => (isMailLang(x) ? x : 'hu');
