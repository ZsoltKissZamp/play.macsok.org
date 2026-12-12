// What a mode is, and what several modes use.
import type { Msg } from '../msg';
import type { Formation, Id, Match, ModeId, Tournament } from '../types';
import type { Rng } from '../util';

export interface ModeDef {
  id: ModeId;
  /** Allowed ways of forming participants; the first one is the default. */
  formations: Formation[];
  /** Minimum number of participants (teams in team modes, players in rotating modes). */
  minParticipants: number;
  /** Matches are generated one round at a time ("Következő kör"). */
  roundByRound: boolean;
  /** The mode has a natural end (otherwise the organiser closes it). */
  naturalEnd: boolean;
  allowsDraw: boolean;
  usesPoints: boolean;
  /** Shown as a bracket (and placings) instead of rounds (and a points table). */
  bracket?: 'single' | 'double';
  /** Extra size rule beyond minParticipants; returns the reason when n does not fit. */
  sizeProblem?(n: number): Msg | null;
  start(t: Tournament, rng: Rng): Match[];
  /** Next round's matches; only called when every match so far is done. */
  next?(t: Tournament, rng: Rng): Match[];
  /** Recomputes derived bracket positions after a result changed. */
  afterResult?(t: Tournament): Match[];
  isFinished(t: Tournament): boolean;
}

export const ids = (t: Tournament): Id[] => [...t.participants].sort((a, b) => a.seed - b.seed).map((p) => p.id);
export const allDone = (t: Tournament) => t.matches.every((m) => m.status === 'done');
