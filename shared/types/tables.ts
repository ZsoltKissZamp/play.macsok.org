// Tables: the sport, the make, the equipment, locks.
import type { Id } from './common';

export const LOCK_REASONS = ['repair', 'damage', 'dirty', 'event', 'other'] as const;
export type LockReason = (typeof LOCK_REASONS)[number];

/** How long the bar can lock a table for (minutes); without one it stays locked until unlocked. */
export const LOCK_MINUTES = [15, 30, 60, 120] as const;

export interface TableLock {
  reason: LockReason;
  note?: string;
  at: number;
  /** Who locked it: a user id (older locks: 'bar'). */
  by: string;
  /** Lifts by itself at this time; without it the lock stays until unlocked. */
  until?: number;
}

export interface Table {
  id: Id;
  name: string;
  /** The token in the table's QR code. */
  qrToken: string;
  /** When the QR code was last replaced: the links given out before do not follow. */
  qrAt?: number;
  active: boolean;
  lock?: TableLock;
  /** When its lock was last lifted, an event last gave it back, or it was last switched on: the queue's offers count from then. */
  unlockedAt?: number;
  /** The turns of its queue count from here, if it has been free for longer (someone before has left). */
  turnsFrom?: number;
  /** Image ids (GET /api/img/:id), the first one shown first. */
  photos?: Id[];
  /** What is played on it; missing: foosball (every table before this existed). */
  sport?: Sport;
  /** Make and model, e.g. "Garlando Pro Champion". */
  model?: string;
  /** What the bar hands out with it: balls, bats, darts… */
  equipment?: EquipmentItem[];
  /** Anything players should know ("the left goalie rod is a bit loose"). */
  note?: string;
}

/** The built-in games a table (or board, or court) can be for. The admins may add more. */
export const SPORTS = ['foosball', 'table_tennis', 'teqball', 'billiards', 'darts', 'air_hockey', 'other'] as const;

export type BuiltinSport = (typeof SPORTS)[number];
/** A built-in sport, or the id of an added one. */
export type Sport = BuiltinSport | `x_${string}`;
export const isBuiltinSport = (s: Sport): s is BuiltinSport => (SPORTS as readonly string[]).includes(s);

/**
 * A sport an admin added. It goes by its name in every language, and by the rules of "other". A
 * deleted one is not offered any more; what was played in it keeps its name.
 */
export interface CustomSport {
  id: `x_${string}`;
  name: string;
  icon: string;
  createdAt: number;
  createdBy: Id;
  deletedAt?: number;
}

export interface EquipmentItem {
  name: string;
  count: number;
}

/**
 * A table type in the catalog (PLAN.md 15.), per sport. The built-in ones are in the code; the rest
 * a local admin asked for and an admin approved (or an admin added).
 */
export interface TableType {
  id: Id;
  /** Missing: foosball (the first entries were all foosball). */
  sport?: Sport;
  brand: string;
  /** Empty: the brand only ("Bonzini"). */
  model: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  requestedBy?: Id;
  /** The location it was asked for. */
  locationId?: Id;
  note?: string;
  decidedAt?: number;
  decidedBy?: Id;
  reason?: string;
}

/** A table's details: how long they may be. */
export const TABLE_INFO_LIMITS = { model: 80, note: 300, items: 10, itemName: 60, count: 99 } as const;

export const MAX_TABLE_PHOTOS = 4;
