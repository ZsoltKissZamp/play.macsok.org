// Local test data: an admin, a bar user, two players, and a location with three tables.
// Writes a fresh server-data.json (the dev server's file); run it while the dev server is stopped.
//
//   npm run seed
import { existsSync, rmSync } from 'node:fs';
import { DEFAULT_SETTINGS, RULES_VERSION, type LocationDoc, type Role, type User } from '../shared/types';
import { hashPassword, newKey } from './auth';
import { memoryStorage } from './storage';

const FILE = process.env.DATA_FILE ?? 'server-data.json';
const APP = process.env.APP_URL ?? 'http://localhost:5174';
const PASSWORD = 'jelszo123';
const LOCATION_ID = 'dev-klub';

if (existsSync(FILE)) rmSync(FILE);
const storage = memoryStorage(FILE);
const now = Date.now();

async function user(id: string, name: string, email: string, role: Role = 'user'): Promise<User> {
  const u: User = {
    id,
    email,
    name,
    passwordHash: await hashPassword(PASSWORD),
    verified: true,
    createdAt: now,
    rulesVersion: RULES_VERSION,
    rulesAcceptedAt: now,
    status: 'active',
    role,
    barOf: role === 'bar' ? [LOCATION_ID] : undefined,
    sessionVersion: 1,
  };
  await storage.createUser(u);
  return u;
}

// admin@example.com is the dev server's default ADMIN_EMAILS: an admin nobody can demote.
await user('dev-admin', 'Admin', 'admin@example.com');
await user('dev-bar', 'Pultos', 'pult@example.com', 'bar');
await user('dev-player', 'Játékos', 'jatekos@example.com');
await user('dev-user', 'Felhasználó', 'user@example.com');

const doc: LocationDoc = {
  id: LOCATION_ID,
  name: 'Teszt Klub',
  address: 'Helyi fejlesztés',
  createdAt: now,
  settings: { ...DEFAULT_SETTINGS },
  public: true,
  barOpen: true,
  barChangedAt: now,
  tables: ['Asztal 1', 'Asztal 2', 'Asztal 3'].map((name, i) => ({ id: `dev-t${i + 1}`, name, qrToken: newKey(9), active: true })),
  bookings: [],
  queue: [],
  intents: [],
};
await storage.createLocation(doc);

// A running dev server still has the old data in memory, and would write it back on its next change.
// (Another file is not the dev server's.)
const running =
  FILE === 'server-data.json' &&
  (await fetch('http://localhost:3002/api/health', { signal: AbortSignal.timeout(3000) }).then(
    (r) => r.ok,
    () => false,
  ));
if (running)
  console.warn(`
  !! A dev szerver fut (3002): még a régi adatokat látja, és a következő mentéskor visszaírja őket.
  !! Indítsd újra (npm run dev:server), különben a fenti belépések 401-et adnak.
`);

console.log(`Kész: ${FILE}

  Admin    admin@example.com / ${PASSWORD}     ${APP}/#/
  Pultos   pult@example.com / ${PASSWORD}      ${APP}/#/l/${LOCATION_ID}?tab=bar
  Játékos  jatekos@example.com / ${PASSWORD}
  Játékos  user@example.com / ${PASSWORD}

  Asztalok (a QR-kódok linkjei):
${doc.tables.map((t) => `    ${t.name}: ${APP}/?t=${t.qrToken}`).join('\n')}
`);
