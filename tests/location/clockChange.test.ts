// The nights the clock changes (the last Sunday of March and October), and zones that change on
// other days or not at all: opening hours, the hours of the grid, the reminder, the months.
import { describe, expect, it } from 'vitest';
import { seededRng } from '../../shared/engine/util';
import * as E from '../../shared/events';
import * as L from '../../shared/logic';
import { dateAt, eachHour, hoursAround, monthStart, type OpeningHours, weekdayAt } from '../../shared/location/hours';
import { aLocation, anEvent } from '../helpers/docs';

const MIN = 60_000;
const HOUR = 60 * MIN;
const tz = 'Europe/Budapest';
const at = (s: string) => Date.parse(s);
const every = (open: string, close: string, zone = tz): OpeningHours => {
  const m = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return { days: Array.from({ length: 7 }, () => ({ open: m(open), close: m(close) })), tz: zone, auto: true };
};

describe('the night the clock changes', () => {
  it('open late: closes by the clock on the wall', () => {
    // Spring: 02:00 is 03:00. Open 20:00–04:00: seven hours instead of eight.
    expect(hoursAround(every('20:00', '04:00'), at('2027-03-27T22:00Z'))).toEqual({ last: { open: true, at: at('2027-03-27T19:00Z') }, next: { open: false, at: at('2027-03-28T02:00Z') } });
    // Autumn: 03:00 is 02:00. Nine hours.
    expect(hoursAround(every('20:00', '04:00'), at('2027-10-30T22:00Z'))).toEqual({ last: { open: true, at: at('2027-10-30T18:00Z') }, next: { open: false, at: at('2027-10-31T03:00Z') } });
  });

  it('closing in the hour that is skipped, or comes twice: once, and not before it should', () => {
    // 02:30 does not exist: at 03:30.
    expect(hoursAround(every('20:00', '02:30'), at('2027-03-27T22:00Z')).next).toEqual({ open: false, at: at('2027-03-28T01:30Z') });
    // 02:30 comes twice: one of them, and it does not open again for the other.
    const h = every('20:00', '02:30');
    const closes = hoursAround(h, at('2027-10-30T22:00Z')).next!;
    expect([at('2027-10-31T00:30Z'), at('2027-10-31T01:30Z')]).toContain(closes.at);
    expect(hoursAround(h, closes.at)).toEqual({ last: closes, next: { open: true, at: at('2027-10-31T19:00Z') } });
  });

  it('the bar opens and closes by itself once a day, all through both weekends', () => {
    for (const [from, days] of [['2027-03-26T12:00Z', 5], ['2027-10-29T12:00Z', 5]] as const) {
      const doc = aLocation('l', { barOpen: false, barChangedAt: at(from) - 30 * 24 * HOUR, hours: { ...every('18:00', '02:00'), since: at(from) - 30 * 24 * HOUR } });
      const seen: string[] = [];
      for (let now = at(from); now < at(from) + days * 24 * HOUR; now += 5 * MIN) {
        const due = L.dueByHours(doc, now);
        if (!due) continue;
        L.setBarOpen(doc, due.open, now);
        const local = new Date(now).toLocaleTimeString('hu', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
        seen.push(`${due.open ? 'open' : 'closed'} ${local}`);
      }
      // In spring 02:00 is skipped (it closes at 03:00), in autumn it is the first or the second one.
      expect(seen).toHaveLength(days * 2);
      seen.forEach((x, i) => expect(x).toMatch(i % 2 ? /^closed 0[23]:00$/ : /^open 18:00$/));
    }
  });

  it('any hours, any zone: open when the clock there says so', () => {
    const rng = seededRng(1);
    const zones = ['Europe/Budapest', 'Europe/Bucharest', 'Europe/London', 'America/New_York', 'Australia/Lord_Howe', 'Asia/Kolkata', 'Pacific/Auckland', 'UTC'];
    const changes = ['2027-03-14T07:00Z', '2027-03-28T01:00Z', '2027-04-03T15:00Z', '2027-09-25T14:00Z', '2027-10-31T01:00Z', '2027-11-07T06:00Z', '2027-07-01T00:00Z'].map(at);
    const wall = (t: number, zone: string) => {
      const [h, m] = new Date(t).toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
      return { day: weekdayAt(t, zone), min: h * 60 + m };
    };
    let tried = 0;
    for (let i = 0; i < 1500; i++) {
      const zone = zones[i % zones.length];
      const span = () => (rng() < 0.25 ? null : { open: 30 * Math.floor(rng() * 48), close: 30 * Math.floor(rng() * 48) });
      const h: OpeningHours = { days: Array.from({ length: 7 }, span), tz: zone, auto: true };
      const now = changes[Math.floor(rng() * changes.length)] + Math.floor((rng() - 0.5) * 72 * 60) * MIN;
      const { day, min } = wall(now, zone);
      // In the skipped and the repeated hour the clock alone does not say it (tested above).
      if ([-1, 1].some((k) => (wall(now + k * HOUR, zone).min - min + 1440) % 1440 !== (k * 60 + 1440) % 1440)) continue;
      const today = h.days[day];
      const before = h.days[(day + 6) % 7];
      const overnight = (d: { open: number; close: number }) => d.close <= d.open;
      const open = (!!today && min >= today.open && (overnight(today) || min < today.close)) || (!!before && overnight(before) && min < before.close);
      const { last, next } = hoursAround(h, now);
      const says = last ? last.open : next ? !next.open : h.days.some(Boolean);
      if (says !== open) throw new Error(`${zone} ${new Date(now).toISOString()} ${JSON.stringify(h.days)}: ${says}`);
      if (next && next.at <= now) throw new Error('the next change is over');
      tried++;
    }
    expect(tried).toBeGreaterThan(1000);
  });

  it('a day of 23 or 25 hours: every minute counted, in its own hour', () => {
    for (const [from, to, hours] of [['2027-03-27T23:00Z', '2027-03-28T22:00Z', 23], ['2027-10-30T22:00Z', '2027-10-31T23:00Z', 25]] as const) {
      const by = new Map<number, number>();
      let all = 0;
      eachHour(at(from), at(to), tz, (d, h, ms) => {
        expect(d).toBe(6);
        by.set(h, (by.get(h) ?? 0) + ms / MIN);
        all += ms;
      });
      expect(all).toBe(hours * HOUR);
      expect(by.get(2)).toBe(hours === 23 ? undefined : 120);
    }
    // A month that begins in summer time and ends in winter time.
    expect(monthStart(at('2027-10-31T22:30Z'), tz)).toBe(at('2027-09-30T22:00Z'));
    expect(monthStart(at('2027-10-31T23:30Z'), tz)).toBe(at('2027-10-31T23:00Z'));
    expect(dateAt(at('2027-03-28T22:30Z'), tz)).toBe('2027-03-29');
  });
});

describe('the reminder of an event', () => {
  const ev = (startsAt: string, extra = {}) => anEvent('e', 'l', at(startsAt), { endsAt: at(startsAt) + 4 * HOUR, ...extra });
  it('24 real hours before, over the clock change too', () => {
    // Sunday 19:00 in Budapest, after the change: from 18:00 (spring) or 20:00 (autumn) on Saturday.
    for (const start of ['2027-03-28T17:00Z', '2027-10-31T18:00Z']) {
      const t = at(start);
      expect(E.reminderDue(ev(start), t - 24 * HOUR - MIN)).toBe(false);
      expect(E.reminderDue(ev(start), t - 24 * HOUR)).toBe(true);
      expect(E.reminderDue(ev(start), t)).toBe(false);
      expect(E.reminderDue(ev(start, { remindedAt: t - 24 * HOUR }), t - 23 * HOUR)).toBe(false);
    }
  });

  it('put off after the reminder: there is one before the new time as well', () => {
    const loc = aLocation('l');
    const now = at('2026-12-14T12:00Z');
    const e = ev('2026-12-14T18:00Z', { remindedAt: now - HOUR });
    const to = (startsAt: number) =>
      E.updateEvent(e, E.parseEventInput({ type: 'tournament', name: 'Kupa', startsAt, endsAt: startsAt + HOUR, tableIds: [], teamForm: 'single', access: 'open' }, loc), now);
    to(e.startsAt); // the same time: no other one
    expect(e.remindedAt).toBeDefined();
    to(e.startsAt + HOUR); // a little later, still today: they know about it
    expect(e.remindedAt).toBeDefined();
    to(e.startsAt + 7 * 24 * HOUR);
    expect(e.remindedAt).toBeUndefined();
    expect(E.reminderDue(e, now)).toBe(false);
    expect(E.reminderDue(e, e.startsAt - HOUR)).toBe(true);
  });
});
