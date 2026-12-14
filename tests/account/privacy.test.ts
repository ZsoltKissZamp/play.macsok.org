import { describe, expect, it } from 'vitest';
import { anonymizeEvent, anonymizeLocation, blocksDeletion, DELETED_NAME } from '../../shared/account/privacy';
import { DEFAULT_SETTINGS, type Booking, type LocationDoc, type PlayEvent } from '../../shared/types';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17, 0);

const booking = (x: Partial<Booking>): Booking => ({
  id: 'b',
  tableId: 't1',
  userId: 'anna',
  userName: 'Anna',
  status: 'active',
  startsAt: T0 - 60 * MIN,
  endsAt: T0 - 30 * MIN,
  conditionOk: true,
  ball: 'back',
  ...x,
} as Booking);

function doc(): LocationDoc {
  return {
    id: 'loc',
    name: 'Klub',
    address: '',
    createdAt: 0,
    settings: { ...DEFAULT_SETTINGS },
    public: true,
    barOpen: true,
    barChangedAt: 0,
    tables: [{ id: 't1', name: 'A1', qrToken: 'q1', active: true }],
    bookings: [booking({ id: 'b1' }), booking({ id: 'b2', userId: 'bela', userName: 'Béla' })],
    queue: [
      { id: 'q1', tableId: 't1', userId: 'anna', userName: 'Anna', joinedAt: 0, refreshedAt: 0 },
      { id: 'q2', tableId: 't1', userId: 'bela', userName: 'Béla', joinedAt: 0, refreshedAt: 0 },
    ],
    intents: [{ id: 'i1', userId: 'anna', userName: 'Anna', at: T0, minutes: 60, createdAt: 0 }],
  };
}

describe('deleting an account', () => {
  it('waits for a running booking, a request and a ball out', () => {
    expect(blocksDeletion(booking({}), T0)).toBe(false);
    expect(blocksDeletion(booking({ ball: 'out' }), T0)).toBe(true);
    expect(blocksDeletion(booking({ endsAt: T0 + 10 * MIN }), T0)).toBe(true);
    expect(blocksDeletion(booking({ status: 'pending', startsAt: T0 - MIN, endsAt: T0 + 4 * MIN }), T0)).toBe(true);
  });

  it('takes the name off the bookings, out of the queue and the plans; the others stay', () => {
    const d = doc();
    expect(anonymizeLocation(d, 'anna', 0)).toBe(true);
    expect(d.bookings.map((b) => b.userName)).toEqual([DELETED_NAME, 'Béla']);
    expect(d.queue.map((q) => q.userId)).toEqual(['bela']);
    expect(d.intents).toEqual([]);
    // Nothing left to do the second time (the server then skips the write).
    expect(anonymizeLocation(d, 'anna', 0)).toBe(false);
    expect(anonymizeLocation(doc(), 'cili', 0)).toBe(false);
  });

  it('takes the name off an event: the list, partners, tournament pairs and reports', () => {
    const ev = {
      id: 'e',
      participants: [
        { userId: 'anna', name: 'Anna', status: 'registered', partnerId: 'bela' },
        { userId: 'bela', name: 'Béla', status: 'registered', partnerId: 'anna' },
      ],
      tournaments: [
        {
          id: 't',
          participants: [
            { id: 'p1', name: 'Anna / Béla', playerIds: ['anna', 'bela'] },
            { id: 'p2', name: 'Anna', playerIds: ['anna'] },
            { id: 'p3', name: 'Cili', playerIds: ['cili'] },
          ],
        },
      ],
      matchReports: [
        { tournamentId: 't', matchId: 'm', userId: 'anna', name: 'Anna', side: 0, sets: [], at: 0 },
        { tournamentId: 't', matchId: 'm', userId: 'cili', name: 'Cili', side: 1, sets: [], at: 0 },
      ],
    } as unknown as PlayEvent;
    expect(anonymizeEvent(ev, 'anna', 'Anna')).toBe(true);
    expect(ev.participants).toEqual([
      { userId: 'anna', name: DELETED_NAME, status: 'registered' },
      { userId: 'bela', name: 'Béla', status: 'registered' },
    ]);
    expect(ev.tournaments![0].participants.map((p) => p.name)).toEqual([`${DELETED_NAME} / Béla`, DELETED_NAME, 'Cili']);
    expect(ev.matchReports!.map((r) => r.name)).toEqual([DELETED_NAME, 'Cili']);
    // Not in it: nothing changes.
    expect(anonymizeEvent(ev, 'dani', 'Dani')).toBe(false);
  });

  it('only the name of who leaves: an earlier name too, and not a part of the partner’s', () => {
    const pair = (name: string, playerIds = ['anna', 'mari']) =>
      ({ id: 'e', participants: [{ userId: 'anna', name: 'Anna', status: 'registered' }], tournaments: [{ id: 't', participants: [{ id: 'p', name, playerIds }] }] }) as unknown as PlayEvent;
    const after = (ev: PlayEvent, now: string) => (anonymizeEvent(ev, 'anna', now), ev.tournaments![0].participants[0].name);
    // She signed up as Anna, and is called something else since.
    expect(after(pair('Anna / Annamari'), 'Kovács A.')).toBe('— / Annamari');
    expect(after(pair('Annamari / Anna', ['mari', 'anna']), 'Anna')).toBe('Annamari / —');
    // A name with the separator in it.
    expect(after(pair('Anna / Mari / Zsófi'), 'Kovács A.')).toBe('— / Mari / Zsófi');
  });
});
