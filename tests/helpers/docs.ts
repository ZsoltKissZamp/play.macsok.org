// Small valid documents for the storage tests.
import { DEFAULT_SETTINGS, type Game, type LocationDoc, type PlayEvent, type User } from '../../shared/types';

export const aUser = (id: string, extra: Partial<User> = {}): User => ({
  id, email: `${id}@x.hu`, name: id, passwordHash: 'x', verified: true, createdAt: 1000, rulesVersion: 1, status: 'active', sessionVersion: 1, ...extra,
});

export const aLocation = (id: string, extra: Partial<LocationDoc> = {}): LocationDoc => ({
  id, name: id, address: '', createdAt: 1000, settings: { ...DEFAULT_SETTINGS }, public: true, barOpen: true, barChangedAt: 1000,
  tables: [{ id: `${id}-t1`, name: 'A1', qrToken: `qr-${id}-1`, active: true }],
  bookings: [], queue: [], intents: [], ...extra,
});

export const anEvent = (id: string, locationId: string, startsAt: number, extra: Partial<PlayEvent> = {}): PlayEvent => ({
  id, locationId, type: 'tournament', name: id, description: '', prizes: '', fee: '', startsAt, endsAt: startsAt + 1000, registrationEndsAt: startsAt,
  tableIds: [], setupMin: 0, capacity: null, teamForm: 'single', access: 'open', status: 'published', organizerId: 'o', createdAt: 1, updatedAt: 1, participants: [], ...extra,
});

export const aGame = (id: string, userIds: string[], at: number, extra: Partial<Game> = {}): Game => ({
  id, locationId: 'l1', tableId: 't1', bookingId: 'b1', format: 'singles', at,
  sides: [[{ key: `u:${userIds[0]}`, userId: userIds[0], name: userIds[0] }], [{ key: 'l:1', name: 'Béla', local: true }]],
  score: [5, 3], reportedBy: userIds[0], status: 'final', winLoss: false, userIds, ...extra,
});
