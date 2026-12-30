// Days and times: of the date fields, and as told in a location's zone, whatever the device's is.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { setMe } from '../../src/api';
import type { MeRes } from '../../shared/api';
import type { T } from '../../src/i18n';
import { dayStart, fmtClock, fmtDateTime, fmtTime, fromInput, HERE, toDay, toInput, zoneName } from '../../src/ui/lib/format';
import { fmtSpan } from '../../src/ui/pages/event/common';

const before = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Europe/Budapest'));
afterAll(() => {
  if (before === undefined) delete process.env.TZ;
  else process.env.TZ = before;
});
const at = (s: string) => Date.parse(s);

it('a day is the day here; some have 23 or 25 hours', () => {
  expect(new Date(at('2026-12-14T12:00Z')).getHours()).toBe(13); // the zone is really set
  expect(toDay(at('2026-12-13T23:30Z'), HERE)).toBe('2026-12-14');
  expect([dayStart('2026-12-14', HERE), dayStart('2026-12-14', HERE, 1)]).toEqual([at('2026-12-13T23:00Z'), at('2026-12-14T23:00Z')]);
  expect(dayStart('2027-03-28', HERE, 1) - dayStart('2027-03-28', HERE)).toBe(23 * 3_600_000);
  expect(dayStart('2027-10-31', HERE, 1) - dayStart('2027-10-31', HERE)).toBe(25 * 3_600_000);
});

it('the time in the field is the one saved, on both sides of the clock change', () => {
  for (const t of ['2027-03-27T18:00Z', '2027-03-28T17:00Z', '2027-10-30T17:00Z', '2027-10-31T18:00Z'].map(at)) expect(fromInput(toInput(t, HERE), HERE)).toBe(t);
  expect(toInput(at('2027-10-31T18:00Z'), HERE)).toBe('2027-10-31T19:00');
  expect(fromInput('', HERE)).toBeNaN();
});

const BUCHAREST = 'Europe/Bucharest';
const t = Object.assign((key: string) => key, { lang: 'hu', locale: 'hu-HU' }) as unknown as T;

it('a time is told by the clock at the location; where that differs from the device’s, with its zone', () => {
  const start = at('2026-12-30T17:00Z');
  expect(fmtTime(t, start, 'Europe/Budapest')).toBe('18:00');
  expect(fmtTime(t, start, BUCHAREST)).toBe('19:00 EET');
  expect(fmtTime(t, start, HERE)).toBe('18:00');
  expect(fmtDateTime(t, start, BUCHAREST)).toBe('dec. 30. 19:00 EET');
  expect(fmtClock(t, start, BUCHAREST)).toBe('19:00:00');
  // The same clock by another name is nothing to tell.
  expect(fmtTime(t, start, 'Europe/Vienna')).toBe('18:00');
  process.env.TZ = BUCHAREST;
  expect([fmtTime(t, start, BUCHAREST), fmtTime(t, start, HERE)]).toEqual(['19:00', '19:00']);
  process.env.TZ = 'Europe/Budapest';
});

it('a span tells the zone once, and its days are the location’s', () => {
  // 23:30 to 01:30 there; here it is all on one day.
  expect(fmtSpan(t, BUCHAREST, at('2026-12-30T21:30Z'), at('2026-12-30T22:30Z'))).toBe('dec. 30. 23:30–dec. 31. 00:30 EET');
  expect(fmtSpan(t, BUCHAREST, at('2026-12-30T17:00Z'), at('2026-12-30T19:00Z'))).toBe('dec. 30. 19:00–21:00 EET');
  expect(fmtSpan(t, BUCHAREST, at('2026-12-30T17:00Z'), 0, true)).toBe('dec. 30. 19:00 EET–ev_until_closed');
});

it('what is typed in is the location’s time, on both sides of the clock change', () => {
  for (const x of ['2027-03-27T18:00Z', '2027-03-28T17:00Z', '2027-10-30T17:00Z', '2027-10-31T18:00Z'].map(at)) expect(fromInput(toInput(x, BUCHAREST), BUCHAREST)).toBe(x);
  expect(fromInput('2027-03-28T19:00', BUCHAREST)).toBe(at('2027-03-28T16:00Z'));
  expect(toDay(at('2026-12-30T22:30Z'), BUCHAREST)).toBe('2026-12-31');
  expect(dayStart('2027-03-28', BUCHAREST, 1) - dayStart('2027-03-28', BUCHAREST)).toBe(23 * 3_600_000);
  // A field half filled in, a year too long: no time, and nothing breaks.
  expect([fromInput('12026-01-01T10:00', BUCHAREST), dayStart('', BUCHAREST)]).toEqual([NaN, NaN]);
  expect(toInput(NaN, BUCHAREST)).toBe('');
});

it('a location without a zone of its own has the server’s', () => {
  expect(zoneName(null)).toBe('Europe/Budapest'); // nothing known yet
  setMe({ timeZone: 'Europe/London' } as MeRes);
  expect(zoneName(null)).toBe('Europe/London');
});
