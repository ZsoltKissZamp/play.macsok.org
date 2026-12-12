import { describe, expect, it } from 'vitest';
import { hoursAround, parseHours, weekdayAt, type DayHours, type OpeningHours } from '../../shared/location/hours';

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
  it('checks what is sent', () => {
    const good = week(() => ({ open: 600, close: 1320 }));
    expect(parseHours(good)).toEqual(good);
    for (const bad of [null, 'x', { ...good, tz: 'Mars/Base' }, { ...good, days: good.days.slice(1) }, { ...good, auto: 1 }, week(() => null), week(() => ({ open: -1, close: 5 })), week(() => ({ open: 600, close: 1440 }))])
      expect(parseHours(bad)).toBeNull();
  });
});
