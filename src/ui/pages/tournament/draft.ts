// A half-done tournament in the wizard, kept in this browser: a look at the event's page (to check
// somebody in), a reload or the phone closing the page does not lose it. It holds the players' ids, not their names.
import type { Formation, MatchSettings, ModeId, ModeOptions, TossRule } from '../../../../shared/engine/types';
import type { Sport } from '../../../../shared/types';

/** What the organizer has chosen. */
export interface Choices {
  selected: string[];
  mode: ModeId;
  formation: Formation;
  options: ModeOptions;
  pairs: Array<[string, string]>;
  sport: Sport;
  tableIds: string[];
  settings: MatchSettings;
  name: string;
  toss: TossRule;
  perMatch: number | null;
  rounds: number | null;
}
export interface Draft extends Choices {
  /** Who was checked in then: who has come since is among the players too. */
  here: string[];
  /** All the settings are gone through, not only the summary. */
  full: boolean;
  step: number;
}

const VERSION = 1;
const KEEP_MS = 24 * 60 * 60_000;
const keyOf = (eventId: string) => `play_wizard_${eventId}`;

export function readDraft(eventId: string, now = Date.now()): Draft | null {
  try {
    const x = JSON.parse(localStorage.getItem(keyOf(eventId)) ?? 'null') as { v: number; at: number; draft: Draft } | null;
    if (!x) return null;
    if (x.v === VERSION && now - x.at < KEEP_MS) return x.draft;
    dropDraft(eventId);
  } catch {
    /* private mode, or not ours */
  }
  return null;
}

export function saveDraft(eventId: string, draft: Draft, now = Date.now()) {
  try {
    localStorage.setItem(keyOf(eventId), JSON.stringify({ v: VERSION, at: now, draft }));
  } catch {
    /* private mode, full: it is not kept */
  }
}

export function dropDraft(eventId: string) {
  try {
    localStorage.removeItem(keyOf(eventId));
  } catch {
    /* private mode */
  }
}

/**
 * The draft's players now: without those who have left the list since, or were there then and are not
 * now; with those who have come since.
 */
export function playersNow(draft: Pick<Draft, 'selected' | 'here'>, listed: string[], here: string[]): string[] {
  const kept = draft.selected.filter((x) => listed.includes(x) && (here.includes(x) || !draft.here.includes(x)));
  return [...kept, ...here.filter((x) => !draft.here.includes(x) && !kept.includes(x))];
}
