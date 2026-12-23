// The checks of an event's form, one message for each mistake: the form shows them at the
// fields, and the server refuses with the same ones (shared/events parseEventInput).
import type { ErrKey } from '../errors';

const DAY = 24 * 60 * 60_000;
/** The longest event there is (the texts of err_event_long_public say the 7 days too). */
export const EVENT_MAX_MS = 7 * DAY;
/** An event lasts at most this long: more than a day only at a public location. */
export const eventMaxMs = (publicLocation: boolean) => (publicLocation ? EVENT_MAX_MS : DAY);
/** An event with no end given lasts until it is closed, but this long at most (its tables are free then). */
export const OPEN_END_MS = 12 * 60 * 60_000;
/** The latest end of an event with no end given. */
export const openEnd = (startsAt: number) => startsAt + OPEN_END_MS;
/** More than a day: its tables are held overnight as well. */
export const isMultiDay = (startsAt: number, endsAt: number) => endsAt - startsAt > DAY;
export const EVENT_CAPACITY = { min: 2, max: 512 };

export const EVENT_FIELDS = ['name', 'startsAt', 'endsAt', 'registrationEndsAt', 'capacity'] as const;
export type EventField = (typeof EVENT_FIELDS)[number];

export interface EventChecked {
  name: string;
  /** NaN: not given (or not a time). */
  startsAt: number;
  /** null: none given (it lasts until it is closed, OPEN_END_MS at most); NaN: not a time. */
  endsAt: number | null;
  /** null: until the start. */
  registrationEndsAt: number | null;
  capacity: number | null;
}

/** What is wrong, by field. With `now` (a new event): it may not be over already. */
export function checkEventForm(f: EventChecked, publicLocation: boolean, now?: number): Partial<Record<EventField, ErrKey>> {
  const out: Partial<Record<EventField, ErrKey>> = {};
  if (f.name.trim().length < 2) out.name = 'err_event_name';
  if (!Number.isFinite(f.startsAt)) out.startsAt = 'err_event_start';
  if (f.endsAt === null) {
    if (!out.startsAt && now !== undefined && openEnd(f.startsAt) <= now) out.startsAt = 'err_event_past';
  } else if (!Number.isFinite(f.endsAt)) out.endsAt = 'err_event_end';
  else if (!out.startsAt) {
    if (f.endsAt <= f.startsAt) out.endsAt = 'err_event_order';
    else if (f.endsAt - f.startsAt > eventMaxMs(publicLocation)) out.endsAt = publicLocation ? 'err_event_long_public' : 'err_event_long';
    else if (now !== undefined && f.endsAt <= now) out.endsAt = 'err_event_past';
  }
  const end = f.endsAt ?? openEnd(f.startsAt);
  if (f.registrationEndsAt !== null && (!Number.isFinite(f.registrationEndsAt) || (Number.isFinite(end) && f.registrationEndsAt > end)))
    out.registrationEndsAt = 'err_event_reg';
  if (f.capacity !== null && !(Number.isInteger(f.capacity) && f.capacity >= EVENT_CAPACITY.min && f.capacity <= EVENT_CAPACITY.max))
    out.capacity = 'err_event_capacity';
  return out;
}
