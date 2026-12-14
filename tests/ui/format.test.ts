// Days and times of the date fields, in the browser's own time zone.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { dayStart, fromInput, toDay, toInput } from '../../src/ui/lib/format';

const before = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Budapest'));
afterAll(() => {
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
});
const at = (s: string) => Date.parse(s);

it('a day is the day here; some have 23 or 25 hours', () => {
  expect(new Date(at('2026-12-14T12:00Z')).getHours()).toBe(13); // the zone is really set
  expect(toDay(at('2026-12-13T23:30Z'))).toBe('2026-12-14');
  expect([dayStart('2026-12-14'), dayStart('2026-12-14', 1)]).toEqual([at('2026-12-13T23:00Z'), at('2026-12-14T23:00Z')]);
  expect(dayStart('2027-03-28', 1) - dayStart('2027-03-28')).toBe(23 * 3_600_000);
  expect(dayStart('2027-10-31', 1) - dayStart('2027-10-31')).toBe(25 * 3_600_000);
});

it('the time in the field is the one saved, on both sides of the clock change', () => {
  for (const t of ['2027-03-27T18:00Z', '2027-03-28T17:00Z', '2027-10-30T17:00Z', '2027-10-31T18:00Z'].map(at)) expect(fromInput(toInput(t))).toBe(t);
  expect(toInput(at('2027-10-31T18:00Z'))).toBe('2027-10-31T19:00');
  expect(fromInput('')).toBeNaN();
});
