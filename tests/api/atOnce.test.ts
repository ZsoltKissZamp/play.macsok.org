// Requests that arrive at the same moment: whatever their order, the end has to be right. The end
// is what is looked at, never which request was the first. (The storage's own: tests/storage.)
import { beforeAll, describe, expect, it } from 'vitest';
import type { AdminLocationRes, GameRes, PlayEventRes, TableRes } from '../../shared/api';
import { setup } from './setup';

const T0 = Date.UTC(2026, 11, 7, 17, 0);
const HOUR = 3600_000;
/** One hit is luck: every known bug is played this many times, each time with a location and people of its own. */
const ROUNDS = 5;

/** `n` requests at once; their answers, in the order they were sent. */
const atOnce = <R>(n: number, send: (i: number) => Promise<R>) => Promise.all(Array.from({ length: n }, (_, i) => send(i)));

type Setup = ReturnType<typeof setup>;
type Req = ReturnType<Setup['client']>;

/** An answer that has to be a good one: for the steps before the requests in question. */
async function ok<T>(answer: Promise<{ status: number; json: T }>): Promise<T> {
  const { status, json } = await answer;
  if (status !== 200) throw new Error(`${status} ${JSON.stringify(json)}`);
  return json;
}

const klub = async (boss: Req, name: string, tables = 1) => {
  const { location } = await ok(boss<AdminLocationRes>('POST', '/api/admin/locations', { name, public: true, tables }));
  await ok(boss('POST', `/api/bar/${location.id}/open`, { open: true }));
  return location;
};
const book = (c: Req, qr: string, extra = {}) => c<TableRes>('POST', `/api/t/${qr}/book`, { minutes: 30, conditionOk: true, ...extra });
const approve = (boss: Req, locationId: string, asked: TableRes) => boss('POST', `/api/bar/${locationId}/confirm/${asked.table.mine!.pending!.token}`, { approve: true });
const makeEvent = async (boss: Req, locationId: string, extra = {}) =>
  (await ok(boss<PlayEventRes>('POST', '/api/events', { locationId, type: 'tournament', name: 'Kupa', startsAt: T0 + 3 * HOUR, endsAt: T0 + 6 * HOUR, tableIds: [], setupMin: 0, teamForm: 'single', access: 'open', ...extra }))).event;
const publish = (boss: Req, eventId: string) => boss('PATCH', `/api/events/${eventId}`, { status: 'published' });

/** Two players at a table of a new location, their game on. */
async function gameOn(s: Setup, boss: Req, i = 0) {
  const loc = await klub(boss, `Klub ${i}`);
  const [a, b] = [await s.player(`anna${i}`), await s.player(`bea${i}`)];
  const qr = loc.tables[0].qrToken!;
  await ok(approve(boss, loc.id, await ok(book(a, qr, { game: 'singles' }))));
  const { players } = await ok(b<GameRes>('POST', `/api/t/${qr}/game/join`, {}));
  return { loc, a, url: `/api/t/${qr}/game`, result: { sides: players.map((p) => [p.key]), score: [10, 3] } };
}

describe('at the same moment', () => {
  it('eight ask for one table: one gets it, and the bar’s two approvals start one booking', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const loc = await klub(boss, 'Klub');
    const people = await atOnce(8, (i) => s.player(`p${i}`));
    const asked = await atOnce(8, (i) => book(people[i], loc.tables[0].qrToken!));
    expect(asked.filter((r) => r.status === 200)).toHaveLength(1);
    const mine = asked.find((r) => r.status === 200)!.json;
    const approved = await atOnce(2, () => approve(boss, loc.id, mine));
    expect(approved.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await s.storage.getLocation(loc.id))!.bookings.map((b) => b.status)).toEqual(['active']);
    expect(await s.storage.events({ kinds: ['approve'] })).toHaveLength(1);
  });

  it('eight sign up for two places, each of them twice: two are in, six wait', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const ev = await makeEvent(boss, (await klub(boss, 'Klub')).id, { capacity: 2 });
    await ok(publish(boss, ev.id));
    const people = await atOnce(8, (i) => s.player(`p${i}`));
    await atOnce(16, (i) => people[i % 8]('POST', `/api/events/${ev.id}/register`));
    const { participants } = (await s.storage.getPlayEvent(ev.id))!;
    expect(new Set(participants.map((p) => p.userId)).size).toBe(8);
    expect(participants.map((p) => p.status).sort()).toEqual([...Array(2).fill('registered'), ...Array(6).fill('waitlist')]);
  });

  it('eight join the queue of a table, each of them twice: everybody is in it once', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const loc = await klub(boss, 'Klub');
    const qr = loc.tables[0].qrToken!;
    await ok(approve(boss, loc.id, await ok(book(await s.player('first'), qr))));
    const people = await atOnce(8, (i) => s.player(`p${i}`));
    const joined = await atOnce(16, (i) => people[i % 8]('POST', `/api/t/${qr}/queue`));
    expect(joined.map((r) => r.status)).toEqual(Array(16).fill(200));
    const { queue } = (await s.storage.getLocation(loc.id))!;
    expect([queue.length, new Set(queue.map((q) => q.userId)).size]).toEqual([8, 8]);
  });

  it('two results of the same score, sent as two: both games are kept', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const { a, url, result } = await gameOn(s, boss);
    await atOnce(2, (i) => ok(a('POST', `${url}/results`, { ...result, id: `00000000-0000-4000-8000-00000000000${i}` })));
    expect(await s.storage.listGames({})).toHaveLength(2);
  });

  it('one result sent ten times is one game, in the log too; so it is when sent again later', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const { a, url, result } = await gameOn(s, boss);
    const sent = { ...result, id: '00000000-0000-4000-8000-000000000001' };
    const answers = await atOnce(10, () => ok(a<GameRes>('POST', `${url}/results`, sent)));
    expect(answers.map((r) => r.games.length)).toEqual(Array(10).fill(1));
    expect((await ok(a<GameRes>('POST', `${url}/results`, sent))).games).toHaveLength(1);
    expect(await s.storage.listGames({})).toHaveLength(1);
    expect(await s.storage.events({ kinds: ['game_result'] })).toHaveLength(1);
  });

  it('tournaments started ten times at a booking are one event', async () => {
    const s = setup();
    const boss = await s.player('boss');
    const { a, url } = await gameOn(s, boss);
    const started = await atOnce(10, () => ok(a<{ eventId: string }>('POST', `${url}/cup`, {})));
    const events = (await s.storage.listPlayEvents()).map((e) => e.id);
    expect(events).toHaveLength(1);
    expect(new Set(started.map((r) => r.eventId))).toEqual(new Set(events));
  });

  it('two events published for the same table: one is, and holds it; the other stays a draft', async () => {
    const s = setup();
    const boss = await s.player('boss');
    for (let i = 0; i < ROUNDS; i++) {
      const loc = await klub(boss, `Klub ${i}`);
      const extra = { tableIds: [loc.tables[0].id] };
      const two = [await makeEvent(boss, loc.id, extra), await makeEvent(boss, loc.id, extra)];
      const answers = await atOnce(2, (k) => publish(boss, two[k].id));
      expect(answers.map((r) => r.status).sort()).toEqual([200, 400]);
      const events = await Promise.all(two.map((e) => s.storage.getPlayEvent(e.id)));
      expect(events.map((e) => e!.status)).toEqual(answers.map((r) => (r.status === 200 ? 'published' : 'draft')));
      const held = (await s.storage.getLocation(loc.id))!.eventHolds!.map((h) => h.eventId);
      expect(held).toEqual(events.filter((e) => e!.status === 'published').map((e) => e!.id));
    }
  });

  for (const [right, url, kind] of [['barOf', 'bar-users', 'role'], ['managerOf', 'managers', 'manager']] as const)
    it(`${right}: a right taken at five locations, twice at each, is gone everywhere, and logged once for each`, async () => {
      const s = setup();
      const boss = await s.player('boss');
      await s.player('anna');
      const places: string[] = [];
      for (let i = 0; i < 5; i++) places.push((await klub(boss, `Klub ${i}`)).id);
      for (const id of places) await ok(boss('POST', `/api/admin/locations/${id}/${url}`, { email: 'anna@x.hu' }));
      const anna = (await s.storage.getUserByEmail('anna@x.hu'))!;
      expect(anna[right]).toHaveLength(5);
      const logged = (await s.storage.events({ kinds: [kind] })).length;
      await atOnce(10, (i) => ok(boss('DELETE', `/api/admin/locations/${places[i % 5]}/${url}/${anna.id}`)));
      const after = (await s.storage.getUser(anna.id))!;
      expect([after[right], after.role ?? 'user']).toEqual([undefined, 'user']);
      expect(await s.storage.events({ kinds: [kind] })).toHaveLength(logged + 5);
    });
});

/**
 * Wrong today, with the task that puts it right: that fix makes this test fail, and turns it into
 * a plain one. The steps are apart, as `it.fails` would take a mistake in them for the known bug.
 */
function knownBug<R>(task: string, name: string, play: (s: Setup, boss: Req, i: number) => Promise<R>, right: R) {
  describe(`${task}, not fixed yet`, () => {
    const ends: R[] = [];
    beforeAll(async () => {
      const s = setup();
      const boss = await s.player('boss');
      for (let i = 0; i < ROUNDS; i++) ends.push(await play(s, boss, i));
    }, 30_000);
    it.fails(name, () => expect(ends).toEqual(Array(ROUNDS).fill(right)));
  });
}

describe('at the same moment, known to be wrong', () => {
  // Whether the second is refused when it is asked for or when the bar approves it, is up to the fix.
  knownBug('DATA-002', 'a table asked for at two locations: one booking runs', async (s, boss, i) => {
    const two = [await klub(boss, `Egy ${i}`), await klub(boss, `Kettő ${i}`)];
    const p = await s.player(`anna${i}`);
    const asked = await atOnce(2, (k) => book(p, two[k].tables[0].qrToken!));
    for (const k of [0, 1]) if (asked[k].status === 200) await approve(boss, two[k].id, asked[k].json);
    const docs = await Promise.all(two.map((l) => s.storage.getLocation(l.id)));
    return docs.flatMap((d) => d!.bookings).filter((b) => b.status === 'active').length;
  }, 1);

  knownBug('DATA-010', 'two own locations asked for: one is made', async (s, _boss, i) => {
    const p = await s.player(`anna${i}`);
    const { id } = (await s.storage.getUserByEmail(`anna${i}@x.hu`))!;
    await atOnce(2, (k) => p('POST', '/api/locations', { name: `Pince ${k}`, tables: 1 }));
    return (await s.storage.listLocations()).filter((d) => d.createdBy === id).length;
  }, 1);
});
