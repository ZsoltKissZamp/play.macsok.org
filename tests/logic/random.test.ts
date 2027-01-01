// A busy evening made up at random, at two locations: whatever people press and whenever, a table
// has one booking, nobody has more than they may, and the queue goes in order. The same ones every
// time (seeded).
import { describe, expect, it } from 'vitest';
import { seededRng } from '../../shared/engine/util';
import { Fail } from '../../shared/errors';
import * as E from '../../shared/events';
import * as L from '../../shared/logic';
import { BOOKING_MINUTES, type LocationDoc, type PlayEvent, RULES_VERSION } from '../../shared/types';
import { aLocation, aUser } from '../helpers/docs';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 7, 17);
const PLAYERS = 7;

/** Runs `steps` random actions; `seen` counts the ones that went through. */
function evening(seed: number, steps: number, seen: Map<string, number>, withPrune: boolean) {
  const rng = seededRng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  let now = T0;
  let n = 0;
  const id = () => `id${++n}`;
  const users = Array.from({ length: PLAYERS }, (_, i) => aUser(`u${i}`, { rulesVersion: RULES_VERSION }));
  const tables = (l: string, k: number) => Array.from({ length: k }, (_, i) => ({ id: `${l}t${i}`, name: `${i}`, qrToken: `${l}q${i}`, active: true }));
  const docs: LocationDoc[] = [
    aLocation('a', { barChangedAt: T0 - MIN, tables: tables('a', 2), settings: { ...aLocation('x').settings, queueTtlMin: 20 } }),
    aLocation('b', { barChangedAt: T0 - MIN, tables: tables('b', 1), eventHolds: [{ eventId: 'e', name: 'Kupa', tableIds: ['bt0'], from: T0 + 200 * MIN, until: T0 + 260 * MIN }] }),
  ];
  /** Whose turn it is, until when; it may not be cut short by what others do. */
  const turns = new Map<string, number>();
  /** Who has asked at two places at once: they may wait twice, but not play twice. */
  const atOnce = new Set<string>();
  const act = (u: string) => L.activityOf(docs, u, now);

  /** Who has the table; or now and then somebody else tries. */
  const holder = (d: LocationDoc, t: string) => (rng() < 0.5 ? L.holdingBooking(d, t, now)?.userId : undefined) ?? pick(users).id;
  /** As the server does it: no place in a queue elsewhere (leaveElsewhere). */
  const elsewhere = (d: LocationDoc, u: string) => docs.forEach((o) => o !== d && L.leaveQueue(o, u, now));

  const actions: Record<string, (d: LocationDoc, t: string) => unknown> = {
    book: (d, t) => {
      const u = pick(users);
      const before = L.offerState(d, L.tableOf(d, t), now).offer;
      const b = L.book(d, t, u, act(u.id), { minutes: pick(BOOKING_MINUTES), conditionOk: true, token: id(), newCode: () => String(1000 + Math.floor(rng() * 9000)) }, now, id());
      expect(before === undefined || before.entry.userId === u.id).toBe(true);
      elsewhere(d, u.id);
      return b;
    },
    // Asked for at the same moment as another elsewhere: the two did not see each other.
    bookAtOnce: (d, t) => {
      const u = pick(users);
      const b = L.book(d, t, u, L.activityOf([d], u.id, now), { minutes: 30, conditionOk: true, token: id(), newCode: () => String(1000 + Math.floor(rng() * 9000)) }, now, id());
      atOnce.add(u.id);
      elsewhere(d, u.id);
      return b;
    },
    approve: (d) => {
      const b = pick(d.bookings.filter((x) => L.isPending(x, now)));
      if (!b) throw new Fail('err_not_found');
      return L.approve(d, b.id, users.find((u) => u.id === b.userId)!, act(b.userId), now);
    },
    reject: (d) => {
      const b = pick(d.bookings.filter((x) => L.isPending(x, now)));
      if (!b) throw new Fail('err_not_found');
      return L.reject(d, b.id, 'other', undefined, 'bar', now);
    },
    extend: (d, t) => L.extend(d, t, L.runningBooking(d, t, now)?.userId ?? 'nobody', pick(BOOKING_MINUTES), now),
    cancel: (d, t) => L.cancelOwn(d, t, holder(d, t), now),
    end: (d, t) => L.endOwn(d, t, holder(d, t), now),
    ball: (d) => {
      const b = pick(d.bookings.filter((x) => x.ball === 'out'));
      if (!b) throw new Fail('err_not_found');
      return L.setBall(d, b.id, 'back', now);
    },
    staffEnd: (d) => {
      const b = pick(d.bookings);
      if (!b || rng() < 0.7) throw new Fail('err_not_found');
      return L.staffEnd(d, b.id, 'bar', now);
    },
    join: (d, t) => {
      const u = pick(users);
      L.joinQueue(d, t, u, act(u.id), now, id());
      elsewhere(d, u.id);
    },
    leave: (d) => {
      if (!L.leaveQueue(d, pick(users).id, now)) throw new Fail('err_not_found');
    },
    plan: (d) => L.addIntent(d, pick(users), now + Math.floor(rng() * 300) * MIN, 60, now, id()),
    lock: (d, t) => {
      if (rng() < 0.85) throw new Fail('err_not_found');
      return L.lockTable(d, t, 'other', undefined, 'bar', now, rng() < 0.7 ? 5 : undefined);
    },
    unlock: (d, t) => L.unlockTable(d, t, now),
    // An event published over whatever is on: it takes the table from its setup on, or at once.
    event: (d, t) => {
      if (rng() < 0.9) throw new Fail('err_not_found');
      const startsAt = now + Math.floor(rng() * 60) * MIN;
      const ev = { id: id(), name: 'Kupa', status: 'published', tableIds: [t], startsAt, setupMin: pick([0, 30]), endsAt: startsAt + 20 * MIN } as PlayEvent;
      E.checkHoldFree(d, E.holdOf(ev)!);
      E.applyHold(d, ev, now);
      return E.cutForEvent(d, ev, now);
    },
    bar: (d) => {
      if (d.barOpen && rng() < 0.93) throw new Fail('err_not_found');
      return L.setBarOpen(d, !d.barOpen, now);
    },
  };
  // On a quiet evening nobody waits, so people can stay longer.
  const quiet = seed % 2 === 0;
  const weights = quiet ? ['book', 'approve', 'extend', 'extend', 'ball', 'plan'] : ['book', 'book', 'bookAtOnce', 'approve', 'approve', 'reject', 'extend', 'cancel', 'end', 'ball', 'ball', 'staffEnd', 'join', 'join', 'join', 'leave', 'plan', 'lock', 'unlock', 'event', 'bar', 'bar'];

  const check = () => {
    const holding = docs.flatMap((d) => d.bookings.filter((b) => L.isRunning(b, now) || L.isPending(b, now)).map((b) => ({ d, b })));
    const twice = (xs: string[]) => new Set(xs).size !== xs.length;
    if (twice(holding.map(({ b }) => b.tableId))) throw new Error('two bookings on a table');
    if (twice(holding.filter(({ b }) => L.isRunning(b, now) || !atOnce.has(b.userId)).map(({ b }) => b.userId))) throw new Error('somebody has two tables');
    const codes = docs.map((d) => d.bookings.filter((b) => L.isPending(b, now)).map((b) => b.confirmCode!));
    if (codes.some(twice)) throw new Error('two requests with the same code');
    for (const { d, b } of holding) {
      const t = L.tableOf(d, b.tableId);
      if (!d.barOpen || L.lockOf(t, now) || L.holdOf(d, t.id, now)) throw new Error('a booking on a closed table');
      if (b.endsAt - b.startsAt > d.settings.maxTotalMin * MIN) throw new Error('longer than allowed');
      if (d.eventHolds?.some((h) => h.tableIds.includes(t.id) && h.from < b.endsAt && now < h.from)) throw new Error('it runs into an event');
    }
    const places = docs.flatMap((d) => d.tables.flatMap((t) => {
      const past = L.offerState(d, t, now).lapsed;
      return L.queueOf(d, t.id, now).filter((e) => !past.includes(e)).map((e) => e.userId);
    }));
    if (twice(places)) throw new Error('somebody waits in two queues');
    if (holding.some(({ b }) => places.includes(b.userId))) throw new Error('somebody with a table still waits');
    if (docs.some((d) => twice(d.intents.map((i) => i.userId)))) throw new Error('two plans at a place');
  };

  /** Whoever's turn it is keeps it to its end, unless they leave or the table is taken away. */
  const checkTurns = () => {
    for (const d of docs)
      for (const t of d.tables) {
        const { offer } = L.offerState(d, t, now);
        if (L.tableState(d, t, now) !== 'offered') {
          for (const e of d.queue) if (e.tableId === t.id && L.tableState(d, t, now) !== 'free') turns.delete(e.id);
          const cut = d.queue.find((e) => e.tableId === t.id && (turns.get(e.id) ?? 0) > now);
          if (cut && L.tableState(d, t, now) === 'free') throw new Error('a turn was cut short');
          continue;
        }
        const { entry, from, until } = offer!;
        for (const e of d.queue) if (e.tableId === t.id && e.id !== entry.id && (turns.get(e.id) ?? 0) > now) throw new Error('a turn was cut short');
        const full = Math.min(from + d.settings.offerMin * MIN, entry.refreshedAt + d.settings.queueTtlMin * MIN);
        if (until !== full) throw new Error('not a whole turn');
        if (until < (turns.get(entry.id) ?? 0)) throw new Error('a turn got shorter');
        // Nobody is told of a turn that is mostly over: it starts when they can know of it.
        turns.set(entry.id, until);
      }
  };

  for (let i = 0; i < steps; i++) {
    now += Math.floor(rng() * 2.5 * MIN);
    check();
    checkTurns();
    const d = pick(docs);
    if (withPrune) {
      const shown = () => JSON.stringify([d.tables.map((t) => [L.tableState(d, t, now), L.offerState(d, t, now).offer]), users.map((u) => act(u.id))]);
      const before = shown();
      L.prune(d, now);
      if (shown() !== before) throw new Error(`tidying up changed what people see:\n${before}\n${shown()}`);
    }
    const what = pick(weights);
    const before = JSON.stringify(docs);
    try {
      actions[what](d, pick(d.tables).id);
      seen.set(what, (seen.get(what) ?? 0) + 1);
    } catch (e) {
      if (!(e instanceof Fail)) throw e;
      if (JSON.stringify(docs) !== before) throw new Error(`refused (${e.key}), and yet something changed: ${what}`, { cause: e });
    }
    check();
    checkTurns();
  }
}

describe('random evenings', () => {
  for (const withPrune of [true, false])
    it(`one booking on a table, one for a player, turns in order${withPrune ? '' : ' (without tidying up)'}`, () => {
      const seen = new Map<string, number>();
      for (let seed = 1; seed <= 40; seed++) {
        try {
          evening(seed, 400, seen, withPrune);
        } catch (e) {
          throw new Error(`seed ${seed}: ${(e as Error).message}`, { cause: e });
        }
      }
      // Every action went through often enough for this to mean something.
      for (const a of ['book', 'bookAtOnce', 'approve', 'reject', 'extend', 'cancel', 'end', 'ball', 'staffEnd', 'join', 'leave', 'plan', 'lock', 'unlock', 'event', 'bar']) expect(seen.get(a) ?? 0, a).toBeGreaterThan(4);
    }, 30_000);
});
