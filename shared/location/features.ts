// What a location's local admin switches on and off there. Switched off, the data stays: it only
// is not shown and does not count until it is on again.
import type { LocationDoc } from '../types';

/** usage: how much the tables are booked (admins). ranking: who wins the most. hoursExceptions: days unlike the others. faultPhoto: a photo with a fault found before booking. */
const SWITCHES = ['usage', 'ranking', 'hoursExceptions', 'faultPhoto'] as const;
/**
 * The location page's tabs that can be hidden, by their ids: off, nobody sees that tab there (what
 * is in it stays). The tables, the details and these switches themselves are always there.
 */
export const TAB_FEATURES = ['intents', 'events', 'reports', 'photos', 'staff', 'hours', 'rules', 'guests', 'log'] as const;
export const FEATURES = [...SWITCHES, ...TAB_FEATURES] as const;
/** The ones with a text of their own (the tabs are named by their labels). */
export const DESCRIBED = SWITCHES;
export type Feature = (typeof FEATURES)[number];
export type Features = Record<Feature, boolean>;

/** Where the local admin has not chosen yet. */
const DEFAULTS: Features = {
  usage: true,
  ranking: false,
  hoursExceptions: true,
  faultPhoto: true,
  ...(Object.fromEntries(TAB_FEATURES.map((x) => [x, true])) as Record<(typeof TAB_FEATURES)[number], boolean>),
};

/** A tab of the location's page that is not hidden there (one that cannot be hidden is never). */
export const tabShown = (features: Features, tab: string) => !(FEATURES as readonly string[]).includes(tab) || features[tab as Feature];

export const featuresOf = (doc: Pick<LocationDoc, 'features'>): Features => ({ ...DEFAULTS, ...doc.features });
export const featureOn = (doc: Pick<LocationDoc, 'features'>, f: Feature) => featuresOf(doc)[f];

/** The switches sent, checked; null when it is something else. */
export function parseFeatures(x: unknown): Partial<Features> | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const ok = Object.entries(x).every(([k, v]) => (FEATURES as readonly string[]).includes(k) && typeof v === 'boolean');
  return ok ? (x as Partial<Features>) : null;
}
