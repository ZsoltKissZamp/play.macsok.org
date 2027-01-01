// Outgoing email (verification, password reset, events, feedback to the admins). Without SMTP_HOST the mail is printed to
// the console, which is enough for development.
export { type Mail, type Mailer, type MailLang, createMailer, isMailLang, mailLang, mayWorkLater, wantsMail } from './send';
export { createOutbox } from './outbox';
export { mailText } from './account';
export { type EventMailKind, type EventMailInfo, eventMailText, eventPushText } from './events';
export { locationMailText } from './locations';
export { feedbackMailText, officialRequestMailText, problemsMailText, tableTypeRequestMailText } from './admins';
