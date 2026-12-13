// A table's details: its sport, make and model, the equipment that goes with it, a note.
import { fail } from '../errors';
import { type CustomSport, TABLE_INFO_LIMITS as LIM, type EquipmentItem, type Sport, type Table } from '../types';
import { checkSport } from './sports';

/** The bar hands out just a ball; elsewhere the texts say "equipment" (bats, cues, darts…). */
export const onlyBall = (sport: Sport): boolean => sport === 'foosball' || sport === 'teqball';

/** Every table before sports existed is a foosball table. */
export const sportOf = (t: Pick<Table, 'sport'>): Sport => t.sport ?? 'foosball';

const text = (v: unknown, max: number): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') fail('err_bad_request');
  const s = (v as string).trim();
  if (s.length > max) fail('err_bad_request');
  return s || undefined;
};

export interface TableInfoInput {
  sport?: Sport;
  model?: string | null;
  equipment?: EquipmentItem[];
  note?: string | null;
}

/** The details from a request body: only the fields given; an empty text clears it. `sports`: the added ones. */
export function parseTableInfo(b: Record<string, unknown>, sports: CustomSport[] = []): TableInfoInput {
  const out: TableInfoInput = {};
  if (b.sport !== undefined) out.sport = checkSport(b.sport, sports);
  if (b.model !== undefined) out.model = text(b.model, LIM.model) ?? null;
  if (b.note !== undefined) out.note = text(b.note, LIM.note) ?? null;
  if (b.equipment !== undefined) {
    if (!Array.isArray(b.equipment) || b.equipment.length > LIM.items) fail('err_bad_request');
    out.equipment = (b.equipment as unknown[]).map((x) => {
      const it = (x ?? {}) as Record<string, unknown>;
      const name = text(it.name, LIM.itemName);
      const count = it.count;
      if (!name || !Number.isInteger(count) || (count as number) < 1 || (count as number) > LIM.count) fail('err_bad_request');
      return { name: name!, count: count as number };
    });
  }
  return out;
}

/** Writes the details into the table: an empty text or list leaves the field out. */
export function applyTableInfo(t: Table, i: TableInfoInput) {
  if (i.sport) t.sport = i.sport;
  if (i.model === null) delete t.model;
  else if (i.model) t.model = i.model;
  if (i.note === null) delete t.note;
  else if (i.note) t.note = i.note;
  if (i.equipment?.length) t.equipment = i.equipment;
  else if (i.equipment) delete t.equipment;
}

/** How many active tables of each sport a location has, the most first. */
export function sportCounts(tables: Table[]): Array<{ sport: Sport; count: number }> {
  const m = new Map<Sport, number>();
  for (const t of tables) if (t.active) m.set(sportOf(t), (m.get(sportOf(t)) ?? 0) + 1);
  return [...m].map(([sport, count]) => ({ sport, count })).sort((a, b) => b.count - a.count);
}
