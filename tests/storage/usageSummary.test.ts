// docs/usage-summary.sql, which the owner runs by hand on the live database: it runs there, counts right and tells
// nobody's name. Only with a real database: npm run test:db.
import { readFileSync } from 'node:fs';
import mysql from 'mysql2/promise';
import { describe, expect, it } from 'vitest';
import { mysqlStorage } from '../../server/storage';
import { FEATURES } from '../../shared/location/features';
import { DEFAULT_SETTINGS, type EventKind, type PlayEvent } from '../../shared/types';
import { aGame, aLocation, anEvent, aUser } from '../helpers/docs';
import { freshDb, hasTestDb, type DbConfig } from '../helpers/testDb';

const SQL = readFileSync(new URL('../../docs/usage-summary.sql', import.meta.url), 'utf8');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** What the summary says, by its text: [count, out of]. */
async function summaryOf(db: DbConfig, collation = 'utf8mb4_unicode_ci') {
  const conn = await mysql.createConnection({ ...db, charset: collation, multipleStatements: true });
  try {
    // It has to be harmless whatever is in it.
    await conn.query('START TRANSACTION READ ONLY');
    const [results] = await conn.query<mysql.RowDataPacket[][]>(SQL);
    const rows = results[1];
    const of = (mit: string) => {
      const found = rows.filter((r) => r.mit === mit);
      return found.length === 1 ? [found[0].db, found[0].osszes].map((n) => (n === null ? null : Number(n))) : `${found.length} rows`;
    };
    return { rows, of };
  } finally {
    await conn.end();
  }
}

it('it has a line for every feature a location can switch', () => {
  for (const f of FEATURES) {
    expect(SQL, `use of ${f}`).toMatch(new RegExp(`'10\\. Funkciók használata', '${f}[ :]`));
    expect(SQL, `switch of ${f}`).toContain(`"${f}"`);
  }
});

it('it takes the same limits for untouched as the app', () => {
  for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) expect(SQL).toContain(`'$.settings.${name}') = ${value}`);
});

describe.skipIf(!hasTestDb)('on a real database', () => {
  it('an empty one', async () => {
    const db = await freshDb();
    await mysqlStorage(db);
    const { of } = await summaryOf(db);
    expect([of('minden fiók'), of('kérés'), of('esemény'), of('asztal')]).toEqual([[0, null], [0, null], [0, null], [null, null]]);
  });

  it('counts what was used in the last 90 days, without names', async () => {
    const db = await freshDb();
    const s = await mysqlStorage(db);
    const now = Date.now();
    const old = now - 200 * DAY;
    const t = now - 10 * DAY;
    const secret = (x: string) => `Titkos-${x}`;

    await s.createUser(aUser(secret('a'), { createdAt: t, lang: 'hu', source: { kind: 'table', at: t }, rankingAt: t, theme: 'dark' }));
    await s.createUser(aUser(secret('b'), { createdAt: t, lang: 'ro', source: { kind: 'table', at: t }, verified: false }));
    await s.createUser(aUser(secret('g'), { createdAt: t, lang: 'hu', source: { kind: 'direct', at: t }, googleSub: 'Titkos-sub', mailOff: true }));
    await s.createUser(aUser(secret('old'), { createdAt: old, managerOf: [secret('l1')] }));

    await s.createLocation(aLocation(secret('l1'), { features: { ranking: true, photos: false }, hours: undefined, photos: ['p'] }));
    await s.createLocation(aLocation(secret('l2'), { public: false, createdBy: secret('a'), settings: { ...DEFAULT_SETTINGS, offerMin: 5 } }));
    await s.createLocation(aLocation(secret('gone'), { deletedAt: t }));

    const log = (kind: EventKind, at: number, bookingId?: string, data?: Record<string, unknown>, userId = secret('a')) =>
      s.log({ kind, at, bookingId, data, userId, locationId: secret('l1'), tableId: secret('t1'), by: userId });
    // Asked, approved in a minute with the code, 30 + 30 minutes; the ball came 20 minutes after the end.
    await log('request', t + MIN, 'b1');
    await log('approve', t + 2 * MIN, 'b1', { minutes: 30, via: 'code' });
    await log('extend', t + 25 * MIN, 'b1', { minutes: 30 });
    await log('ball_back', t + 82 * MIN, 'b1');
    // Approved after five minutes; ended early, with the ball at once.
    await log('request', t + 200 * MIN, 'b2');
    await log('approve', t + 205 * MIN, 'b2', { minutes: 60, via: 'qr' });
    await log('end', t + 210 * MIN, 'b2');
    await log('ball_back', t + 211 * MIN, 'b2');
    // Cut short by an event: late from that, though not from the hour asked for.
    await log('request', t + 300 * MIN, 'b3');
    await log('approve', t + 301 * MIN, 'b3', { minutes: 60, via: 'qr' });
    await log('shorten', t + 302 * MIN, 'b3', { until: t + 310 * MIN });
    await log('ball_back', t + 330 * MIN, 'b3');
    await log('request', t + 400 * MIN, 'b4');
    await log('reject', t + 401 * MIN, 'b4', { reason: 'ball_debt', note: 'Titkos megjegyzés' });
    await log('request', t + 500 * MIN, 'b5');
    await log('request_cancel', t + 501 * MIN, 'b5');
    await log('request', t + 600 * MIN, 'b6');
    await log('request', old, 'b7');
    await log('queue_join', t + 190 * MIN);
    await log('queue_join', t + 190 * MIN, undefined, undefined, secret('b'));
    await log('report', t, undefined, { note: 'Titkos hiba', imageId: 'i' });
    await log('report', t, undefined, { note: 'Titkos hiba' });

    await s.createGame(aGame('g1', [secret('a')], t));
    await s.createGame(aGame('g2', [secret('a')], old));
    const cup = (mode: string, status: string, players: number) => ({ name: 'Titkos kupa', mode, status, participants: Array.from({ length: players }, () => ({ name: 'Titkos' })) });
    const withCups = (...tournaments: object[]) => ({ tournaments }) as unknown as Partial<PlayEvent>;
    const players = Array.from({ length: 5 }, (_, i) => ({ userId: `Titkos-${i}`, name: 'Titkos', status: i ? ('registered' as const) : ('left' as const), at: 1 }));
    await s.createPlayEvent(anEvent('e1', secret('l1'), t, { ...withCups(cup('swiss', 'finished', 12), cup('elimination', 'running', 4)), participants: players }));
    await s.createPlayEvent(anEvent('e2', secret('l1'), t, { status: 'draft', access: 'invite' }));
    await s.createPlayEvent(anEvent('e3', secret('l1'), t, { ...withCups(cup('swiss', 'finished', 3)), booking: { id: 'b1', tableId: 't' } }));
    await s.createPlayEvent(anEvent('e4', secret('l1'), t, { deletedAt: t }));
    await s.createPlayEvent(anEvent('e5', secret('l1'), old));

    const { rows, of } = await summaryOf(db);
    const expected: Record<string, [number, number | null]> = {
      'minden fiók': [4, null],
      'játszott, sorban állt vagy jelentkezett az időszakban': [2, 4],
      'új fiók az időszakban': [3, 4],
      'új fiók: Google-lel': [1, 3],
      'új fiók, Google nélkül: megerősítette a címét': [1, 2],
      'új fiók az asztal QR-kódjából, Google nélkül: egy órán belül asztalt kért': [1, 2],
      'új fiók, honnan jött: table': [2, null],
      'minden fiók: hu': [2, 4],
      'minden fiók: nem ismert': [1, 4],
      'aki az időszakban használta: ro': [1, null],
      'nem kér értesítő levelet': [1, 4],
      'megjelenés: dark': [1, 4],
      'kérés': [6, null],
      'jóváhagyva': [3, 6],
      'elutasítva': [1, 6],
      'visszavonva vagy lemondva': [1, 6],
      'jóváhagyás nélkül lejárt': [1, 6],
      'jóváhagyva 2 percen belül': [2, 3],
      'jóváhagyva QR helyett a négyjegyű kóddal': [1, 3],
      'meghosszabbítva': [1, 3],
      'a labda több mint 15 perccel a vége után jött vissza': [2, 3],
      'elutasítás oka: ball_debt': [1, null],
      'beállt, és 3 órán belül ugyanott asztalt kért': [1, 2],
      'rögzített játék': [1, null],
      'minden rögzített játék, a kezdetektől': [2, null],
      'esemény': [2, null],
      'csak meghívottaknak': [1, 2],
      'közzétett: volt rajta verseny': [1, 1],
      'közzétett: legalább 4 jelentkező': [1, 1],
      'eseményen': [2, null],
      'foglaláson belül': [1, null],
      'végigjátszva': [2, 3],
      'lebonyolítás: swiss': [2, null],
      'résztvevő (játékos vagy csapat): legfeljebb 4': [2, null],
      'helyszín': [2, null],
      'nyilvános': [1, 2],
      'volt rajta jóváhagyott foglalás': [1, 2],
      'asztal': [2, null],
      'ranking: felhasználó, aki kérte, hogy rajta legyen': [1, 4],
      'faultPhoto: hibabejelentés fényképpel': [1, 2],
      'photos: helyszín saját képpel': [1, 2],
      'staff: pultos vagy helyi admin': [1, 4],
      'rules: helyszín az alaptól eltérő időkorlátokkal': [1, 2],
      'ranking: bekapcsolta': [1, 2],
      'photos: kikapcsolta': [1, 2],
      'queue_join': [2, null],
    };
    expect(Object.fromEntries(Object.keys(expected).map((mit) => [mit, of(mit)]))).toEqual(expected);
    expect(JSON.stringify(rows)).not.toMatch(/titkos|@/i);
    // phpMyAdmin's connection may have another collation than the tables.
    expect((await summaryOf(db, 'utf8mb4_general_ci')).rows).toEqual(rows);
  });
});
