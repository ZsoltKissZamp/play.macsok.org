// The sports: the built-in ones, and the ones the admins added (PLAN.md 21.).
import { fail } from '../errors';
import { type CustomSport, type LocationDoc, type Sport, SPORTS } from '../types';

/** To choose from for an added sport's icon; none of them is a built-in sport's. */
export const SPORT_ICON_CHOICES = ['🎳', '🏸', '🎾', '🏐', '🏀', '🏑', '🥌', '⛳', '🏹', '🥏', '♟️', '🃏', '🎮', '🕹️', '🧩', '🏆'] as const;

/** Every sport one can choose, in the order shown: the added ones before "other". */
export const sportIds = (own: Array<Pick<CustomSport, 'id' | 'deletedAt'>>): Sport[] => [
  ...SPORTS.filter((s) => s !== 'other'),
  ...own.filter((x) => !x.deletedAt).map((x) => x.id),
  'other',
];

/** A sport from a request body: a built-in one, or an added one still there. */
export function checkSport(v: unknown, own: CustomSport[]): Sport {
  const s = v as Sport;
  if (!sportIds(own).includes(s)) fail('err_bad_request');
  return s;
}

/** An admin's name (2–40 characters, not another added sport's) and icon for a sport. */
export function parseSportInput(b: { name?: unknown; icon?: unknown }, own: CustomSport[], self?: Sport) {
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 40) fail('err_bad_name');
  if (!SPORT_ICON_CHOICES.includes(b.icon as (typeof SPORT_ICON_CHOICES)[number])) fail('err_bad_request');
  if (own.some((x) => !x.deletedAt && x.id !== self && x.name.toLowerCase() === name.toLowerCase())) fail('err_sport_exists');
  return { name, icon: b.icon as string };
}

/** Some location has a table of it (a hidden table or a deleted location counts: they may come back). */
export const sportInUse = (sport: Sport, docs: LocationDoc[]) => docs.some((d) => d.tables.some((t) => t.sport === sport));
