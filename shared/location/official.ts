// A user's own location and its official approval (PLAN.md 13.): pure rules, the server keeps them.
import { fail } from '../errors';
import { MAX_OFFICIAL_TEXT, OWN_MAX_TABLES, type Id, type LocationDoc, type OfficialState } from '../types';

const DAY = 24 * 60 * 60_000;
/** After a refusal the request can be sent again this much later. */
export const REQUEST_AGAIN_AFTER = DAY;

/** Where the approval stands; a location without the field is official. */
export const officialState = (d: LocationDoc): OfficialState => d.official?.state ?? 'approved';
export const isOfficial = (d: LocationDoc) => officialState(d) === 'approved';

/**
 * The own locations that count for the one-per-user limit: those the user made and has not
 * deleted. One an admin deleted (for misuse, say) still counts.
 */
export const ownLocations = (docs: LocationDoc[], userId: Id) =>
  docs.filter((d) => d.createdBy === userId && (!d.deletedAt || d.deletedBy !== userId));

export const canCreateOwn = (docs: LocationDoc[], userId: Id) => ownLocations(docs, userId).length === 0;

/** The location's own, live one for this user (for "Manage"). */
export const ownLocationOf = (docs: LocationDoc[], userId: Id) => docs.find((d) => d.createdBy === userId && !d.deletedAt);

/** A text from the request or an admin: trimmed, at most MAX_OFFICIAL_TEXT; empty is undefined. */
export function officialText(v: unknown): string | undefined {
  if (v !== undefined && typeof v !== 'string') fail('err_bad_request');
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length > MAX_OFFICIAL_TEXT) fail('err_bad_request');
  return s || undefined;
}

/** One more table: a location that is not official has at most OWN_MAX_TABLES. */
export function checkTableRoom(d: LocationDoc, adding = 1) {
  if (!isOfficial(d) && d.tables.length + adding > OWN_MAX_TABLES) fail('err_too_many_tables');
}

/** Only an official location may be public. */
export function checkMayBePublic(d: LocationDoc, pub: boolean) {
  if (pub && !isOfficial(d)) fail('err_not_official');
}

/**
 * A manager asks for the official approval: it has a name, an address and an active table; after
 * a refusal, a day later.
 */
export function requestOfficial(d: LocationDoc, by: Id, note: string | undefined, now: number) {
  const o = d.official;
  if (!o || (o.state !== 'none' && o.state !== 'rejected')) fail('err_official_state');
  if (o!.state === 'rejected' && now < (o!.decidedAt ?? 0) + REQUEST_AGAIN_AFTER) fail('err_official_wait');
  if (!d.name.trim() || !d.address.trim() || !d.tables.some((t) => t.active)) fail('err_official_incomplete');
  d.official = { state: 'pending', note, requestedAt: now, requestedBy: by, ...(o!.reason ? { reason: o!.reason } : {}) };
}

export type OfficialDecision = 'approve' | 'reject' | 'revoke' | 'ack';

/**
 * An admin decides. approve: any location not yet official (public too when asked). reject: a
 * pending one, with a reason. revoke: an official one, with a reason; it stops being public. ack:
 * the admin has seen the name or address change of an official one.
 */
export function decideOfficial(
  d: LocationDoc,
  decision: OfficialDecision,
  by: Id,
  reason: string | undefined,
  now: number,
  makePublic = false,
) {
  const state = officialState(d);
  const decided = { decidedAt: now, decidedBy: by };
  switch (decision) {
    case 'approve':
      if (state === 'approved') fail('err_official_state');
      d.official = { ...d.official!, state: 'approved', ...decided };
      delete d.official.reason;
      if (makePublic) d.public = true;
      return;
    case 'reject':
      if (state !== 'pending') fail('err_official_state');
      if (!reason) fail('err_reason_required');
      d.official = { ...d.official!, state: 'rejected', reason, ...decided };
      return;
    case 'revoke':
      if (state !== 'approved') fail('err_official_state');
      if (!reason) fail('err_reason_required');
      d.official = { state: 'none', reason, ...decided };
      d.public = false;
      return;
    case 'ack':
      if (d.official) delete d.official.changedAt;
      return;
  }
}

/** A manager (not an admin) changed an official own location's name or address: the admins look at it. */
export function noteOfficialChange(d: LocationDoc, now: number) {
  if (d.createdBy && d.official?.state === 'approved') d.official.changedAt = now;
}
