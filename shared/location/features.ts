// What a location's local admin switches on and off there. Switched off, the data stays: it only
// is not shown and does not count until it is on again.
import type { LocationDoc } from '../types';

/** usage: how much the tables are booked (admins). ranking: who wins the most. hoursExceptions: days unlike the others. faultPhoto: a photo with a fault found before booking. */
export const FEATURES = ['usage', 'ranking', 'hoursExceptions', 'faultPhoto'] as const;
export type Feature = (typeof FEATURES)[number];
export type Features = Record<Feature, boolean>;

/** Where the local admin has not chosen yet. */
const DEFAULTS: Features = { usage: true, ranking: false, hoursExceptions: true, faultPhoto: true };

export const featuresOf = (doc: Pick<LocationDoc, 'features'>): Features => ({ ...DEFAULTS, ...doc.features });
export const featureOn = (doc: Pick<LocationDoc, 'features'>, f: Feature) => featuresOf(doc)[f];

/** The switches sent, checked; null when it is something else. */
export function parseFeatures(x: unknown): Partial<Features> | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const ok = Object.entries(x).every(([k, v]) => (FEATURES as readonly string[]).includes(k) && typeof v === 'boolean');
  return ok ? (x as Partial<Features>) : null;
}
