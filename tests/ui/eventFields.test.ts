// The organizer's event form: what a kept event fills it with, what is sent from it, and how the end follows the start.
import { expect, it } from 'vitest';
import { fieldsToSend, type Form, formOf, mistakesIn, newForm, withStart } from '../../src/ui/pages/event/eventFields';

const TZ = 'Europe/Budapest';
const at = (iso: string) => Date.parse(iso);
const form = (extra: Partial<Form> = {}): Form => ({ ...newForm(TZ), name: 'Kupa', startsAt: '2027-03-05T19:00', ...extra });
type Kept = Parameters<typeof formOf>[0];
const kept = (extra: Partial<Kept> = {}) =>
  ({
    type: 'tournament', name: 'Kupa', description: '', prizes: '', fee: '', tz: TZ, endOpen: false, lateSignup: true, setupMin: 15, teamForm: 'single', access: 'open',
    startsAt: at('2027-03-05T18:00Z'), endsAt: at('2027-03-05T21:00Z'), registrationEndsAt: at('2027-03-05T18:00Z'),
    tables: [{ id: 'a' }, { id: 'b' }], capacity: null, mode: null, ...extra,
  }) as Kept;

it('sends the times as the location\'s clock shows them, and what is left empty as not given', () => {
  expect(fieldsToSend(form(), TZ, [])).toMatchObject({ startsAt: at('2027-03-05T18:00Z'), endsAt: null, registrationEndsAt: null, capacity: null, mode: null, lateSignup: false });
  expect(fieldsToSend(form({ endsAt: '2027-03-05T22:00', registrationEndsAt: '2027-03-04T12:00', capacity: '16', mode: 'swiss', lateSignup: true }), TZ, [])).toMatchObject({
    endsAt: at('2027-03-05T21:00Z'),
    registrationEndsAt: at('2027-03-04T11:00Z'),
    capacity: 16,
    mode: 'swiss',
    lateSignup: true,
  });
});

it('leaves out a table that was switched off since it was chosen', () => {
  expect(fieldsToSend(form({ tableIds: ['a', 'off', 'b'] }), TZ, ['b', 'a']).tableIds).toEqual(['a', 'b']);
});

it('a kept event comes back as it was sent, its defaults as empty fields', () => {
  const plain = formOf(kept());
  expect(plain).toMatchObject({ startsAt: '2027-03-05T19:00', endsAt: '2027-03-05T22:00', registrationEndsAt: '', capacity: '', mode: '', tableIds: ['a', 'b'] });
  expect(fieldsToSend(plain, TZ, ['a', 'b'])).toMatchObject({ startsAt: kept().startsAt, endsAt: kept().endsAt, lateSignup: true, setupMin: 15, tableIds: ['a', 'b'] });
  // With no end given, signing up is open until it is closed: that is the default then.
  expect(formOf(kept({ endOpen: true, registrationEndsAt: kept().endsAt }))).toMatchObject({ endsAt: '', registrationEndsAt: '' });
  expect(formOf(kept({ registrationEndsAt: at('2027-03-04T11:00Z'), capacity: 8 }))).toMatchObject({ registrationEndsAt: '2027-03-04T12:00', capacity: '8' });
});

it('moving the start moves the end along, when there is a sensible one', () => {
  const evening = form({ endsAt: '2027-03-05T22:00' });
  expect(withStart(evening, '2027-03-06T10:30', TZ, true)).toMatchObject({ startsAt: '2027-03-06T10:30', endsAt: '2027-03-06T13:30' });
  expect(withStart(form(), '2027-03-06T10:30', TZ, true).endsAt).toBe('');
  // The start is half typed, or the end was before it: the end stays.
  expect(withStart(evening, '', TZ, true)).toMatchObject({ startsAt: '', endsAt: '2027-03-05T22:00' });
  expect(withStart(form({ endsAt: '2027-03-05T18:00' }), '2027-03-06T10:30', TZ, true).endsAt).toBe('2027-03-05T18:00');
  // Two days are too long at a hidden location: that end is a mistake, not a length to keep.
  const days = form({ endsAt: '2027-03-07T19:00' });
  expect(withStart(days, '2027-03-06T19:00', TZ, true).endsAt).toBe('2027-03-08T19:00');
  expect(withStart(days, '2027-03-06T19:00', TZ, false).endsAt).toBe('2027-03-07T19:00');
});

it('only a new event may not be over already', () => {
  const now = at('2027-04-01T12:00Z');
  const past = form({ endsAt: '2027-03-05T22:00' });
  expect(mistakesIn(past, TZ, true)).toEqual({});
  expect(Object.keys(mistakesIn(past, TZ, true, now))).not.toEqual([]);
  expect(Object.keys(mistakesIn(form({ name: '', capacity: '1' }), TZ, true))).toEqual(['name', 'capacity']);
});
