// Where the matches of an event count: each type has its own ranking, and some events count nowhere.
import type { EventType, PlayEvent, RankingList } from '../types';

/** At these the organizer decides whether the matches count (PlayEvent.inStats). */
const OPTIONAL: readonly EventType[] = ['practice', 'private', 'other'];
export const statsOptional = (type: EventType) => OPTIONAL.includes(type);

/** Whether its matches are in the players' own summaries. */
export const countsInStats = (ev: Pick<PlayEvent, 'type' | 'inStats'>) => ev.inStats !== false || !statsOptional(ev.type);

/** The ranking its matches are in: none for a private event, nor for a league round until leagues have their own table. */
export function rankingListOf(ev: Pick<PlayEvent, 'type' | 'inStats' | 'booking'>): RankingList | null {
  if (!countsInStats(ev)) return null;
  if (ev.booking) return 'other';
  return ev.type === 'private' || ev.type === 'league' ? null : ev.type;
}
