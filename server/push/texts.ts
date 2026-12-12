// What the notifications say (those about events use the emails' subjects).
import type { MailLang } from '../mail/send';

/** {table} and {time} are filled in. ending_gear: at a table where the bar hands out more than a ball. */
export const PUSH_TEXTS: Record<MailLang, Record<'offer' | 'ending' | 'ending_gear' | 'match' | 'on', [string, string]>> = {
  hu: {
    offer: ['Te jössz: {table}', 'Felszabadult az asztal. {time}-ig csak te foglalhatod le.'],
    ending: ['Mindjárt lejár: {table}', 'A foglalásod {time}-kor lejár. Vidd vissza a labdát a pulthoz.'],
    ending_gear: ['Mindjárt lejár: {table}', 'A foglalásod {time}-kor lejár. Vidd vissza a felszerelést a pulthoz.'],
    match: ['A meccsed következik: {table}', ''],
    on: ['Értesítések bekapcsolva', 'Ezen az eszközön szólunk, ha te jössz.'],
  },
  ro: {
    offer: ['E rândul tău: {table}', 'Masa s-a eliberat. Până la {time} doar tu o poți rezerva.'],
    ending: ['Expiră în curând: {table}', 'Rezervarea ta expiră la {time}. Du mingea înapoi la bar.'],
    ending_gear: ['Expiră în curând: {table}', 'Rezervarea ta expiră la {time}. Du echipamentul înapoi la bar.'],
    match: ['Urmează meciul tău: {table}', ''],
    on: ['Notificări activate', 'Te anunțăm pe acest dispozitiv când îți vine rândul.'],
  },
  en: {
    offer: ['Your turn: {table}', 'The table is free. Until {time} only you can book it.'],
    ending: ['Ending soon: {table}', 'Your booking ends at {time}. Take the ball back to the bar.'],
    ending_gear: ['Ending soon: {table}', 'Your booking ends at {time}. Take the equipment back to the bar.'],
    match: ['Your match is up: {table}', ''],
    on: ['Notifications are on', 'This device will tell you when it is your turn.'],
  },
  de: {
    offer: ['Du bist dran: {table}', 'Der Tisch ist frei. Bis {time} kannst nur du ihn buchen.'],
    ending: ['Läuft bald ab: {table}', 'Deine Buchung endet um {time}. Bring den Ball zurück zur Bar.'],
    ending_gear: ['Läuft bald ab: {table}', 'Deine Buchung endet um {time}. Bring die Ausrüstung zurück zur Bar.'],
    match: ['Dein Spiel ist dran: {table}', ''],
    on: ['Benachrichtigungen sind an', 'Auf diesem Gerät sagen wir dir, wenn du dran bist.'],
  },
  es: {
    offer: ['Te toca: {table}', 'La mesa está libre. Hasta las {time} solo tú puedes reservarla.'],
    ending: ['Termina pronto: {table}', 'Tu reserva termina a las {time}. Devuelve la bola en la barra.'],
    ending_gear: ['Termina pronto: {table}', 'Tu reserva termina a las {time}. Devuelve el material en la barra.'],
    match: ['Te toca jugar: {table}', ''],
    on: ['Notificaciones activadas', 'Te avisaremos en este dispositivo cuando te toque.'],
  },
  fr: {
    offer: ['À toi : {table}', 'La table est libre. Jusqu’à {time}, toi seul peux la réserver.'],
    ending: ['Bientôt terminé : {table}', 'Ta réservation se termine à {time}. Rapporte la balle au bar.'],
    ending_gear: ['Bientôt terminé : {table}', 'Ta réservation se termine à {time}. Rapporte le matériel au bar.'],
    match: ['C’est ton match : {table}', ''],
    on: ['Notifications activées', 'Cet appareil te préviendra quand ce sera ton tour.'],
  },
  it: {
    offer: ['Tocca a te: {table}', 'Il tavolo è libero. Fino alle {time} puoi prenotarlo solo tu.'],
    ending: ['Sta per finire: {table}', 'La tua prenotazione finisce alle {time}. Riporta la pallina al bar.'],
    ending_gear: ['Sta per finire: {table}', 'La tua prenotazione finisce alle {time}. Riporta l’attrezzatura al bar.'],
    match: ['Tocca alla tua partita: {table}', ''],
    on: ['Notifiche attivate', 'Ti avviseremo su questo dispositivo quando tocca a te.'],
  },
  pt: {
    offer: ['É a tua vez: {table}', 'A mesa está livre. Até às {time} só tu a podes reservar.'],
    ending: ['Termina em breve: {table}', 'A tua reserva termina às {time}. Devolve a bola no bar.'],
    ending_gear: ['Termina em breve: {table}', 'A tua reserva termina às {time}. Devolve o material no bar.'],
    match: ['É o teu jogo: {table}', ''],
    on: ['Notificações ativadas', 'Avisamos-te neste dispositivo quando for a tua vez.'],
  },
  nl: {
    offer: ['Jij bent aan de beurt: {table}', 'De tafel is vrij. Tot {time} kun alleen jij hem reserveren.'],
    ending: ['Bijna afgelopen: {table}', 'Je reservering eindigt om {time}. Breng de bal terug naar de bar.'],
    ending_gear: ['Bijna afgelopen: {table}', 'Je reservering eindigt om {time}. Breng het materiaal terug naar de bar.'],
    match: ['Jouw wedstrijd is aan de beurt: {table}', ''],
    on: ['Meldingen staan aan', 'Op dit apparaat laten we je weten wanneer je aan de beurt bent.'],
  },
  pl: {
    offer: ['Twoja kolej: {table}', 'Stół jest wolny. Do {time} tylko ty możesz go zarezerwować.'],
    ending: ['Zaraz koniec: {table}', 'Twoja rezerwacja kończy się o {time}. Odnieś piłkę do baru.'],
    ending_gear: ['Zaraz koniec: {table}', 'Twoja rezerwacja kończy się o {time}. Odnieś sprzęt do baru.'],
    match: ['Czas na twój mecz: {table}', ''],
    on: ['Powiadomienia włączone', 'Na tym urządzeniu damy ci znać, gdy przyjdzie twoja kolej.'],
  },
  cs: {
    offer: ['Jsi na řadě: {table}', 'Stůl je volný. Do {time} si ho můžeš rezervovat jen ty.'],
    ending: ['Brzy končí: {table}', 'Tvoje rezervace končí v {time}. Vrať míček na bar.'],
    ending_gear: ['Brzy končí: {table}', 'Tvoje rezervace končí v {time}. Vrať vybavení na bar.'],
    match: ['Na řadě je tvůj zápas: {table}', ''],
    on: ['Oznámení jsou zapnutá', 'Na tomto zařízení ti dáme vědět, až budeš na řadě.'],
  },
  sk: {
    offer: ['Si na rade: {table}', 'Stôl je voľný. Do {time} si ho môžeš rezervovať len ty.'],
    ending: ['Čoskoro končí: {table}', 'Tvoja rezervácia končí o {time}. Vráť loptičku na bar.'],
    ending_gear: ['Čoskoro končí: {table}', 'Tvoja rezervácia končí o {time}. Vráť vybavenie na bar.'],
    match: ['Na rade je tvoj zápas: {table}', ''],
    on: ['Oznámenia sú zapnuté', 'Na tomto zariadení ti dáme vedieť, keď budeš na rade.'],
  },
};
