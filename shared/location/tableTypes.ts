// The table type catalog (PLAN.md 15.), per sport: built-in brands, and the types a local admin
// asked for and an admin approved. A table's make (Table.model) is one of its sport's labels.
import { fail } from '../errors';
import { type CustomSport, type Id, type Sport, type TableType } from '../types';
import { checkSport, sportIds } from './sports';

const builtin = (sport: Sport, brand: string): TableType => ({
  id: `builtin-${sport}-${brand.toLowerCase()}`,
  sport,
  brand,
  model: '',
  status: 'approved',
  createdAt: 0,
});

/** Always there; an admin cannot remove them. One well-known brand per sport, more for foosball. */
export const BUILTIN_TABLE_TYPES: TableType[] = [
  builtin('foosball', 'Garlando'),
  builtin('foosball', 'Bonzini'),
  builtin('foosball', 'Tornado'),
  builtin('foosball', 'Leonhart'),
  builtin('table_tennis', 'Butterfly'),
  builtin('teqball', 'Teqball'),
  builtin('billiards', 'Brunswick'),
  builtin('darts', 'Winmau'),
  builtin('air_hockey', 'Dynamo'),
];
export const isBuiltin = (id: Id) => BUILTIN_TABLE_TYPES.some((x) => x.id === id);

export const typeSport = (t: Pick<TableType, 'sport'>): Sport => t.sport ?? 'foosball';

/** "Garlando Pro Champion", or the brand alone. */
export const typeLabel = (t: Pick<TableType, 'brand' | 'model'>) => (t.model ? `${t.brand} ${t.model}` : t.brand);

/** One sport's labels to choose from: the built-in and the approved ones, by name, each once. */
export function catalogLabels(own: TableType[], sport: Sport): string[] {
  const all = [...BUILTIN_TABLE_TYPES, ...own.filter((x) => x.status === 'approved')].filter((x) => typeSport(x) === sport).map(typeLabel);
  return [...new Set(all)].sort((a, b) => a.localeCompare(b));
}

/** Every sport's catalog. */
export const catalogs = (own: TableType[], sports: CustomSport[] = []) => Object.fromEntries(sportIds(sports).map((s) => [s, catalogLabels(own, s)])) as Record<Sport, string[]>;

/** A local admin has at most this many requests waiting. */
export const MAX_PENDING_TYPE_REQUESTS = 5;

const clean = (v: unknown, min: number, max: number) => {
  if (v !== undefined && typeof v !== 'string') fail('err_bad_request');
  const s = ((v as string | undefined) ?? '').trim().replace(/\s+/g, ' ');
  if (s.length < min || s.length > max) fail('err_bad_request');
  return s;
};

/** A request's or an admin's sport, brand and model: brand 2–40 characters, model up to 40. */
export function parseTypeInput(b: { sport?: unknown; brand?: unknown; model?: unknown; note?: unknown }, sports: CustomSport[] = []) {
  const sport = checkSport(b.sport ?? 'foosball', sports);
  const brand = clean(b.brand, 2, 40);
  const model = clean(b.model, 0, 40);
  const note = clean(b.note, 0, 300) || undefined;
  if (typeLabel({ brand, model }).length > 80) fail('err_bad_request');
  return { sport, brand, model, note };
}

/** The same label is in the sport's catalog already, or asked for. */
export function checkNewType(sport: Sport, label: string, own: TableType[]) {
  const key = label.toLowerCase();
  if (catalogLabels(own, sport).some((l) => l.toLowerCase() === key)) fail('err_type_exists');
  if (own.some((x) => x.status === 'pending' && typeSport(x) === sport && typeLabel(x).toLowerCase() === key)) fail('err_type_exists');
}
