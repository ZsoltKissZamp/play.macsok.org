// The tournament modes, one file each. A mode only decides which matches to create;
// results, standings and table assignment are shared.
import type { Id, ModeId, Tournament } from '../types';
import type { ModeDef } from './common';
import { doubleElimination, doublePlaces } from './double';
import { elimination, eliminationPlaces } from './elimination';
import { fixedPositions } from './fixedPositions';
import { lastOneStanding, monsterDyp } from './rotating';
import { roundRobin } from './roundRobin';
import { rounds } from './rounds';
import { swiss } from './swiss';
import { whist } from './whist';

export { fewestIn } from './common';
export type { ModeDef } from './common';

/** Placings of a bracket mode (1 = champion); participants still in have none. */
export const bracketPlaces = (t: Tournament): Map<Id, number> =>
  t.mode === 'double_elimination' ? doublePlaces(t) : eliminationPlaces(t);

export const MODES: ModeDef[] = [swiss, roundRobin, rounds, elimination, doubleElimination, monsterDyp, lastOneStanding, whist, fixedPositions];
export const modeById = (id: ModeId): ModeDef => MODES.find((m) => m.id === id) as ModeDef;
