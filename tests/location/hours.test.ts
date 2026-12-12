import { describe, expect, it } from 'vitest';
import { dateAt, eachHour, hoursAround, monthStart, parseExceptions, parseHours, weekdayAt, type DayHours, type OpeningHours } from '../../shared/location/hours';

const tz = 'Europe/Budapest';
const at = (s: string) => Date.parse(s);
const week = (f: (day: number) => DayHours | null): OpeningHours => ({ days: [0, 1, 2, 3, 4, 5, 6].map(f), tz, auto: true });

describe('opening hours', () => {
  it('the last change and the next, over closed days and past midnight', () => {
    // Friday and Saturday, 18:00–02:00. 2026-12-11 is a Friday; Budapest is UTC+1.
    const h = week((d) => (d === 4 || d === 5 ? { open: 18 * 60, close: 2 * 60 } : null));
    expect(hoursAround(h, at('2026-12-11T12:00Z'))).toEqual({ last: { open: false, at: at('2026-12-06T01:00Z') }, next: { open: true, at: at('2026-12-11T17:00Z') } });
    expect(hoursAround(h, at('2026-12-12T00:30Z'))).toEqual({ last: { open: true, at: at('2026-12-11T17:00Z') }, next: { open: false, at: at('2026-12-12T01:00Z') } });
    expect(weekdayAt(at('2026-12-11T23:30Z'), tz)).toBe(5); // already Saturday there
  });
  it('the clock changes: the hours stay by the local time', () => {
    const h = week(() => ({ open: 10 * 60, close: 22 * 60 }));
    expect(hoursAround(h, at('2027-03-27T12:00Z')).last!.at).toBe(at('2027-03-27T09:00Z'));
    expect(hoursAround(h, at('2027-03-28T12:00Z')).last!.at).toBe(at('2027-03-28T08:00Z'));
    expect(hoursAround(h, at('2026-10-25T12:00Z')).last!.at).toBe(at('2026-10-25T09:00Z'));
  });
  it('day and night all week: never closes', () => {
    expect(hoursAround(week(() => ({ open: 0, close: 0 })), at('2026-12-11T12:00Z'))).toEqual({ last: undefined, next: undefined });
  });
  it('days unlike the others go before the days of the week', () => {
    const h = { ...week(() => ({ open: 10 * 60, close: 22 * 60 })), exceptions: [
      { from: '2026-12-24', to: '2026-12-31', hours: null },
      { from: '2026-12-31', to: '2026-12-31', hours: { open: 18 * 60, close: 4 * 60 } },
    ] };
    expect(hoursAround(h, at('2026-12-24T12:00Z'))).toEqual({ last: { open: false, at: at('2026-12-23T21:00Z') }, next: { open: true, at: at('2026-12-31T17:00Z') } });
    // New Year's Eve lasts until 4, past midnight; then the usual hours.
    expect(hoursAround(h, at('2026-12-31T23:30Z')).next).toEqual({ open: false, at: at('2027-01-01T03:00Z') });
    expect(hoursAround(h, at('2027-01-01T05:00Z')).next).toEqual({ open: true, at: at('2027-01-01T09:00Z') });
    expect(dateAt(at('2026-12-24T23:30Z'), tz)).toBe('2026-12-25');
  });
  it('checks the exceptions sent; those over are left out', () => {
    const x = { from: '2026-12-24', to: '2026-12-26', hours: null };
    expect(parseExceptions([{ ...x, note: ' Karácsony ' }, { from: '2026-12-01', to: '2026-12-01', hours: null }], '2026-12-24')).toEqual([{ ...x, note: 'Karácsony' }]);
    expect(parseExceptions([], '2026-12-24')).toEqual([]);
    for (const bad of ['x', [null], [{ ...x, to: '2026-12-23' }], [{ ...x, from: '2026-02-30' }], [{ ...x, hours: { open: 1 } }], [{ ...x, hours: undefined }], [{ ...x, note: 'x'.repeat(81) }]])
      expect(parseExceptions(bad, '2026-12-24')).toBeNull();
  });
  it('the hours of the clock there, over the change in autumn; the start of the month', () => {
    const got: Array<[number, number, number]> = [];
    eachHour(at('2026-10-24T23:30Z'), at('2026-10-25T02:15Z'), tz, (d, h, ms) => got.push([d, h, ms / 60_000]));
    expect(got).toEqual([[6, 1, 30], [6, 2, 60], [6, 2, 60], [6, 3, 15]]);
    expect(monthStart(at('2026-12-11T12:00Z'), tz)).toBe(at('2026-11-30T23:00Z'));
  });
  it('checks what is sent', () => {
    const good = week(() => ({ open: 600, close: 1320 }));
    expect(parseHours(good)).toEqual(good);
    for (const bad of [null, 'x', { ...good, tz: 'Mars/Base' }, { ...good, days: good.days.slice(1) }, { ...good, auto: 1 }, week(() => null), week(() => ({ open: -1, close: 5 })), week(() => ({ open: 600, close: 1440 }))])
      expect(parseHours(bad)).toBeNull();
  });
});
