// A half-done tournament in the wizard, kept in this browser: a look at the event's page (to check
// somebody in), a reload or the phone closing the page does not lose it. It holds the players' ids, not their names.
import type { Formation, MatchSettings, ModeId, ModeOptions, TossRule } from '../../../../shared/engine/types';
import type { Sport } from '../../../../shared/types';
import { draftStore } from '../../lib/draftStore';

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

const store = draftStore<Draft>('play_wizard_', 1);
/** By the event's id. */
export const { read: readDraft, save: saveDraft, drop: dropDraft } = store;

/**
 * The draft's players now: without those who have left the list since, or were there then and are not
 * now; with those who have come since.
 */
export function playersNow(draft: Pick<Draft, 'selected' | 'here'>, listed: string[], here: string[]): string[] {
  const kept = draft.selected.filter((x) => listed.includes(x) && (here.includes(x) || !draft.here.includes(x)));
  return [...kept, ...here.filter((x) => !draft.here.includes(x) && !kept.includes(x))];
}
