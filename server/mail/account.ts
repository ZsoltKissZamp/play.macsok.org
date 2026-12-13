// The account's emails: confirming the address, a new password.
import type { MailLang } from './send';

export const TEXTS: Record<MailLang, { verifySubject: string; verify: string; resetSubject: string; reset: string; sign: string }> = {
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
  hr: {
    verifySubject: 'Potvrdi svoju e-poštu – MACSOK Play',
    verify: 'Bok {name},\n\nza potvrdu računa otvori ovaj link:\n{link}\n\nAko račun nije tvoj, zanemari ovu poruku.',
    resetSubject: 'Nova lozinka – MACSOK Play',
    reset: 'Bok {name},\n\nnovu lozinku možeš postaviti ovim linkom (vrijedi 1 sat):\n{link}\n\nAko zahtjev nije tvoj, zanemari ovu poruku.',
    sign: 'MACSOK – Klub stolnog nogometa Târgu Mureș',
  },
  sr: {
    verifySubject: 'Potvrdi svoju e-poštu – MACSOK Play',
    verify: 'Zdravo {name},\n\nza potvrdu naloga otvori ovaj link:\n{link}\n\nAko nalog nije tvoj, zanemari ovu poruku.',
    resetSubject: 'Nova lozinka – MACSOK Play',
    reset: 'Zdravo {name},\n\nnovu lozinku možeš da postaviš preko ovog linka (važi 1 sat):\n{link}\n\nAko zahtev nije tvoj, zanemari ovu poruku.',
    sign: 'MACSOK – Klub stonog fudbala Târgu Mureș',
  },
  sl: {
    verifySubject: 'Potrdi svoj e-naslov – MACSOK Play',
    verify: 'Živjo {name},\n\nza potrditev računa odpri to povezavo:\n{link}\n\nČe račun ni tvoj, to sporočilo prezri.',
    resetSubject: 'Novo geslo – MACSOK Play',
    reset: 'Živjo {name},\n\nnovo geslo lahko nastaviš na tej povezavi (velja 1 uro):\n{link}\n\nČe zahteva ni tvoja, to sporočilo prezri.',
    sign: 'MACSOK – Klub namiznega nogometa Târgu Mureș',
  },
  uk: {
    verifySubject: 'Підтвердь свою пошту – MACSOK Play',
    verify: 'Привіт, {name}!\n\nЩоб підтвердити акаунт, відкрий це посилання:\n{link}\n\nЯкщо це не твій акаунт, просто проігноруй цей лист.',
    resetSubject: 'Новий пароль – MACSOK Play',
    reset: 'Привіт, {name}!\n\nНовий пароль можна задати за цим посиланням (діє 1 годину):\n{link}\n\nЯкщо це не твій запит, просто проігноруй цей лист.',
    sign: 'MACSOK – Клуб настільного футболу Târgu Mureș',
  },
};

export function mailText(lang: string | undefined, kind: 'verify' | 'reset', name: string, link: string): { subject: string; text: string } {
  const t = TEXTS[(lang as MailLang) in TEXTS ? (lang as MailLang) : 'hu'];
  const body = (kind === 'verify' ? t.verify : t.reset).replace('{name}', name).replace('{link}', link);
  return { subject: kind === 'verify' ? t.verifySubject : t.resetSubject, text: `${body}\n\n${t.sign}` };
}
