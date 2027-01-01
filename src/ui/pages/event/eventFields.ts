// The fields of the organizer's form as they are typed: what they begin with, what is wrong with them,
// and what the server gets of them.
import type { PlayEventView } from '../../../../shared/api';
import { checkEventForm, type EventField, eventMaxMs } from '../../../../shared/events/eventForm';
import type { EventAccess, EventMode, EventType, TeamForm } from '../../../../shared/types';
import type { Key } from '../../../i18n';
import { fromInput, toDay, toInput, type Zone } from '../../lib/format';

/** Times are as the browser's fields hold them, in the location's zone; an empty one is not given. */
export interface Form {
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: string;
  endsAt: string;
  registrationEndsAt: string;
  /** Missing from a draft kept before this field existed. */
  lateSignup?: boolean;
  /** Missing from such a draft too: it counts. */
  inStats?: boolean;
  tableChoice?: boolean;
  tableIds: string[];
  setupMin: number;
  capacity: string;
  teamForm: TeamForm;
  mode: EventMode | '';
  access: EventAccess;
}

export function newForm(tz: Zone): Form {
  return {
    type: 'tournament',
    name: '',
    description: '',
    prizes: '',
    fee: '',
    startsAt: `${toDay(Date.now() + 7 * 24 * 60 * 60_000, tz)}T19:00`,
    // None: it lasts until it is closed (at most OPEN_END_MS).
    endsAt: '',
    registrationEndsAt: '',
    tableIds: [],
    setupMin: 30,
    capacity: '',
    teamForm: 'single',
    mode: '',
    access: 'open',
  };
}

export function formOf(ev: PlayEventView): Form {
  return {
    type: ev.type,
    name: ev.name,
    description: ev.description,
    prizes: ev.prizes,
    fee: ev.fee,
    startsAt: toInput(ev.startsAt, ev.tz),
    endsAt: ev.endOpen ? '' : toInput(ev.endsAt, ev.tz),
    // The default (the start; with no end, until it is closed) is an empty field.
    registrationEndsAt: ev.registrationEndsAt === (ev.endOpen ? ev.endsAt : ev.startsAt) ? '' : toInput(ev.registrationEndsAt, ev.tz),
    lateSignup: ev.lateSignup,
    inStats: ev.inStats,
    tableChoice: ev.tableChoice,
    tableIds: ev.tables.map((x) => x.id),
    setupMin: ev.setupMin,
    capacity: ev.capacity === null ? '' : String(ev.capacity),
    teamForm: ev.teamForm,
    mode: ev.mode ?? '',
    access: ev.access,
  };
}

/** The form's steps, and the checked fields on each. */
export const EVENT_STEPS: Array<{ title: Key; fields: EventField[] }> = [
  { title: 'ev_step_basics', fields: ['name'] },
  { title: 'ev_step_when', fields: ['startsAt', 'endsAt', 'registrationEndsAt'] },
  { title: 'ev_step_signup', fields: ['capacity'] },
];

/** The checked fields, as the rules take them. */
const checked = (f: Form, tz: Zone) => ({
  name: f.name,
  startsAt: fromInput(f.startsAt, tz),
  endsAt: f.endsAt ? fromInput(f.endsAt, tz) : null,
  registrationEndsAt: f.registrationEndsAt ? fromInput(f.registrationEndsAt, tz) : null,
  capacity: f.capacity ? Number(f.capacity) : null,
});

/** `now`: for a new event, which cannot be over already. */
export const mistakesIn = (f: Form, tz: Zone, publicLocation: boolean, now?: number) => checkEventForm(checked(f, tz), publicLocation, now);

/** What the server gets; `tableIds`: the location's tables in use. */
export function fieldsToSend(f: Form, tz: Zone, tableIds: string[]) {
  return {
    ...checked(f, tz),
    type: f.type,
    description: f.description,
    prizes: f.prizes,
    fee: f.fee,
    lateSignup: !!f.lateSignup,
    inStats: f.inStats !== false,
    tableChoice: !!f.tableChoice,
    tableIds: f.tableIds.filter((x) => tableIds.includes(x)), // not one switched off since
    setupMin: f.setupMin,
    teamForm: f.teamForm,
    mode: f.mode || null,
    access: f.access,
  };
}

/** Moving the start moves the end along: the event stays as long as it was. */
export function withStart(f: Form, startsAt: string, tz: Zone, publicLocation: boolean): Form {
  const long = fromInput(f.endsAt, tz) - fromInput(f.startsAt, tz);
  const from = fromInput(startsAt, tz);
  const moves = Number.isFinite(from) && long > 0 && long <= eventMaxMs(publicLocation);
  return { ...f, startsAt, endsAt: moves ? toInput(from + long, tz) : f.endsAt };
}
