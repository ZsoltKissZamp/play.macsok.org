// Emails to a local admin about their own location (PLAN.md 13.).
import { TEXTS } from './account';
import { EVENT_TEXTS } from './events';
import type { MailLang } from './send';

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
  hr: {
    why: 'Razlog:',
    open: 'Upravljanje tvojom lokacijom:',
    approve: ['Sada je službena: {location}', 'Admin je odobrio tvoju lokaciju: {location}. Sada je službena i možeš je učiniti javnom.'],
    reject: ['Nije odobrena: {location}', 'Admin zasad nije odobrio tvoju lokaciju: {location}. I dalje je možeš koristiti za događaje s pozivnicom i ponovno zatražiti odobrenje za jedan dan.'],
    revoke: ['Više nije službena: {location}', 'Admin je povukao službeni status tvoje lokacije: {location}. Više nije javna, ali je i dalje možeš koristiti za događaje s pozivnicom.'],
  },
  sr: {
    why: 'Razlog:',
    open: 'Upravljanje tvojom lokacijom:',
    approve: ['Sada je zvanična: {location}', 'Admin je odobrio tvoju lokaciju: {location}. Sada je zvanična i možeš da je učiniš javnom.'],
    reject: ['Nije odobrena: {location}', 'Admin zasad nije odobrio tvoju lokaciju: {location}. I dalje možeš da je koristiš za događaje sa pozivnicom i da ponovo zatražiš odobrenje za jedan dan.'],
    revoke: ['Više nije zvanična: {location}', 'Admin je povukao zvanični status tvoje lokacije: {location}. Više nije javna, ali i dalje možeš da je koristiš za događaje sa pozivnicom.'],
  },
  sl: {
    why: 'Razlog:',
    open: 'Upravljanje tvoje lokacije:',
    approve: ['Zdaj je uradna: {location}', 'Admin je odobril tvojo lokacijo: {location}. Zdaj je uradna in jo lahko narediš javno.'],
    reject: ['Ni odobrena: {location}', 'Admin tvoje lokacije zaenkrat ni odobril: {location}. Še vedno jo lahko uporabljaš za dogodke z vabilom in čez en dan znova zahtevaš odobritev.'],
    revoke: ['Ni več uradna: {location}', 'Admin je tvoji lokaciji odvzel uradni status: {location}. Ni več javna, še vedno pa jo lahko uporabljaš za dogodke z vabilom.'],
  },
  uk: {
    why: 'Причина:',
    open: 'Керування твоєю локацією:',
    approve: ['Тепер офіційна: {location}', 'Адмін підтвердив твою локацію: {location}. Тепер вона офіційна, і її можна зробити публічною.'],
    reject: ['Не підтверджено: {location}', 'Адмін поки що не підтвердив твою локацію: {location}. Її й далі можна використовувати для подій за запрошенням, а за день запитати підтвердження знову.'],
    revoke: ['Більше не офіційна: {location}', 'Адмін відкликав офіційний статус твоєї локації: {location}. Вона більше не публічна, але її й далі можна використовувати для подій за запрошенням.'],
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
