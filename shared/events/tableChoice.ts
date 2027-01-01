// Each player's own table type (PLAN.md 24): at an event with several makes of table for a sport, who
// signs up may choose one, and a match is played on a table at least one of its sides chose.
import { rulesAt } from '../engine/result';
import type { Match, Tournament } from '../engine/types';
import { fail } from '../errors';
import { sportOf } from '../location/tableInfo';
import type { Id, LocationDoc, PlayEvent, Sport, Table } from '../types';
import { isActive } from './common';

/** The makes to choose from among these tables: of the sports that have more than one. */
export function modelsToChoose(tables: Array<Pick<Table, 'sport' | 'model'>>): string[] {
  const bySport = new Map<string, Set<string>>();
  for (const x of tables) if (x.model) bySport.set(sportOf(x), (bySport.get(sportOf(x)) ?? new Set()).add(x.model));
  return [...new Set([...bySport.values()].filter((models) => models.size > 1).flatMap((models) => [...models]))].sort((a, b) => a.localeCompare(b));
}

/** What the event's players may choose from; nothing where the organizer does not ask. */
export const modelsAt = (ev: PlayEvent, loc: LocationDoc): string[] =>
  ev.tableChoice ? modelsToChoose(loc.tables.filter((x) => ev.tableIds.includes(x.id))) : [];

/** null: any table will do. */
export function setTableModel(ev: PlayEvent, loc: LocationDoc, userId: Id, model: string | null) {
  if (ev.status !== 'published') fail('err_event_closed');
  const me = ev.participants.find((p) => p.userId === userId && isActive(p)) ?? fail('err_not_found', 404);
  if (model === null) {
    delete me.tableModel;
    return;
  }
  if (!modelsAt(ev, loc).includes(model)) fail('err_bad_request');
  me.tableModel = model;
}

/** The makes of a tournament's tables, kept with it: what puts the matches on tables sees the event only. */
export function withTableModels(t: Tournament, loc: LocationDoc): Tournament {
  const tables = loc.tables.filter((x) => t.tableIds.includes(x.id));
  const { tableModels: _, ...rest } = t;
  return modelsToChoose(tables).length ? { ...rest, tableModels: Object.fromEntries(tables.flatMap((x) => (x.model ? [[x.id, x.model]] : []))) } : rest;
}

/** Somebody chose this make, or a tournament keeps it: it is to follow when the make is renamed. */
export const hasTableModel = (ev: PlayEvent, model: string): boolean =>
  ev.participants.some((p) => p.tableModel === model) || !!ev.tournaments?.some((t) => Object.values(t.tableModels ?? {}).includes(model));

/** An admin renamed a sport's make in the catalog: what the players chose follows. `loc`: with its tables renamed already. */
export function renameTableModel(ev: PlayEvent, loc: LocationDoc, { sport, from, to }: { sport: Sport; from: string; to: string }) {
  const ofSport = new Set(loc.tables.filter((x) => sportOf(x) === sport).map((x) => x.id));
  for (const t of ev.tournaments ?? [])
    for (const [id, model] of Object.entries(t.tableModels ?? {})) if (model === from && ofSport.has(id)) t.tableModels![id] = to;
  // Another sport's table here has the same name still: that may be the one they meant.
  if (loc.tables.some((x) => ev.tableIds.includes(x.id) && x.model === from)) return;
  for (const p of ev.participants) if (p.tableModel === from) p.tableModel = to;
}

/** What each side of a match chose, of what the tournament has. */
function chosenBySides(ev: PlayEvent, t: Tournament, m: Match): string[][] {
  if (!ev.tableChoice || !t.tableModels) return [[], []];
  const there = new Set(t.tableIds.map((id) => t.tableModels![id]));
  const chose = new Map(ev.participants.map((p) => [p.userId, p.tableModel]));
  return m.sides.map((side) => {
    const users = t.participants.filter((p) => side.participantIds.includes(p.id)).flatMap((p) => p.playerIds);
    return [...new Set(users.flatMap((id) => chose.get(id) ?? []))].filter((model) => there.has(model));
  });
}

/** The makes a match may be played on; none: any. */
export const modelsOfMatch = (ev: PlayEvent, t: Tournament, m: Match): string[] => [...new Set(chosenBySides(ev, t, m).flat())];

/** The match the whole tournament is decided by (at a double elimination its replay too). */
function isFinal(t: Tournament, m: Match): boolean {
  const stage = m.bracket?.stage;
  if (stage === 'main') return t.matches.filter((x) => x.bracket?.stage === 'main' && x.round === m.round).length === 1;
  return stage === 'final' || stage === 'reset';
}

/** A final of several sets goes set by set between the two sides' tables: their makes, the first side's first. */
function alternating(ev: PlayEvent, t: Tournament, m: Match): [string, string] | null {
  if (!isFinal(t, m) || rulesAt(t, m).winningSets < 2) return null;
  const [[a], [b]] = chosenBySides(ev, t, m);
  return a && b && a !== b ? [a, b] : null;
}

export interface Place {
  tableId: Id;
  otherTableId?: Id;
}

/**
 * Where the match would be played if this free table were its own; null: not on this one. `called`: by the
 * organizer, so it goes on any table, if none of the free ones is what its sides chose.
 */
export function placeFor(ev: PlayEvent, t: Tournament, m: Match, table: Id, isFree: (table: Id) => boolean, called: boolean): Place | null {
  const wanted = modelsOfMatch(ev, t, m);
  if (!wanted.length) return { tableId: table };
  const modelOf = (id: Id) => t.tableModels?.[id] ?? '';
  const free = t.tableIds.filter(isFree);
  const both = alternating(ev, t, m);
  if (both) {
    const [first, second] = both.map((model) => (modelOf(table) === model ? table : free.find((id) => modelOf(id) === model)));
    if (first && second) return table === first || table === second ? { tableId: first, otherTableId: second } : null;
    if (!called) return null;
  }
  if (wanted.includes(modelOf(table))) return { tableId: table };
  return called && !free.some((id) => wanted.includes(modelOf(id))) ? { tableId: table } : null;
}

/** The name of the match's table, of both where the sets alternate; null: it has none yet. */
export function tableNameOf(m: Pick<Match, 'tableId' | 'otherTableId'>, name: (id: Id) => string | undefined): string | null {
  if (!m.tableId) return null;
  return [m.tableId, m.otherTableId].flatMap((id) => (id ? [name(id) ?? '?'] : [])).join(' + ');
}
