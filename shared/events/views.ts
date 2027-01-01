// What a visitor gets to see of an event.
import type { PlayEventParticipantView, PlayEventSummary, PlayEventView } from '../api';
import { zoneOf } from '../location/hours';
import { isOfficial } from '../location/official';
import { sportOf } from '../location/tableInfo';
import { queueView } from './playQueue';
import type { Id, LocationDoc, Participant, PlayEvent } from '../types';
import { byAt, counts, isActive, isInvited } from './common';
import { editedAtOf } from './editing';
import { modelsAt } from './tableChoice';
import { interestOpen } from './interest';
import { checkInOpen, registrationOpen } from './players';
import { myMatch, resultConfirmOf } from './results';
import { countsInStats } from './statistics';
import { podiumOf, tournamentSummary } from './tournaments';

function participantViews(ev: PlayEvent, withInvited: boolean, models: string[]): PlayEventParticipantView[] {
  const active = ev.participants.filter(isActive).sort(byAt);
  const invited = withInvited ? ev.participants.filter((p) => p.status === 'invited').sort(byAt) : [];
  const byId = new Map(active.map((p) => [p.userId, p]));
  let pos = 0;
  const view = (p: Participant): PlayEventParticipantView => {
    const partner = p.partnerId ? byId.get(p.partnerId) : undefined;
    return {
      userId: p.userId,
      name: p.name,
      status: p.status,
      partnerId: partner?.userId,
      partnerName: partner?.name,
      partnerConfirmed: !!partner && partner.partnerId === p.userId,
      ...(p.tableModel && models.includes(p.tableModel) ? { tableModel: p.tableModel } : {}),
      position: p.status === 'waitlist' ? ++pos : undefined,
      checkedIn: !!p.checkedInAt,
    };
  };
  return [...active.filter((p) => p.status === 'registered'), ...active.filter((p) => p.status === 'waitlist'), ...invited].map(view);
}

export function eventSummary(ev: PlayEvent, loc: LocationDoc, viewerId: Id | null): PlayEventSummary {
  const mine = viewerId ? ev.participants.find((p) => p.userId === viewerId) : undefined;
  return {
    id: ev.id,
    locationId: ev.locationId,
    locationName: loc.name,
    tz: zoneOf(loc),
    type: ev.type,
    name: ev.name,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    ...(ev.endOpen ? { endOpen: true as const } : {}),
    status: ev.status,
    access: ev.access,
    capacity: ev.capacity,
    ...counts(ev),
    my: mine && (isActive(mine) || mine.status === 'invited' ? mine.status : undefined),
    ...(ev.status === 'draft' && ev.announced ? { announced: true, interested: ev.interested?.length ?? 0 } : {}),
    ...(viewerId && ev.interested?.some((x) => x.userId === viewerId) ? { myInterest: true } : {}),
    results: (ev.tournaments ?? []).filter((t) => t.status === 'finished').map((t) => ({ name: t.name, podium: podiumOf(t) })),
  };
}

/** `withLink`: the viewer came with the event's invitation link. */
export function eventView(
  ev: PlayEvent,
  loc: LocationDoc,
  viewerId: Id | null,
  canManage: boolean,
  now: number,
  withLink = false,
): PlayEventView {
  const models = modelsAt(ev, loc);
  const list = participantViews(ev, canManage, models);
  const mine = viewerId ? ev.participants.find((p) => p.userId === viewerId) : undefined;
  const invitedMe = isInvited(mine) || withLink;
  return {
    id: ev.id,
    locationId: ev.locationId,
    locationName: loc.name,
    tz: zoneOf(loc),
    locationAddress: loc.address,
    locationOfficial: isOfficial(loc),
    type: ev.type,
    name: ev.name,
    description: ev.description,
    prizes: ev.prizes,
    fee: ev.fee,
    startsAt: ev.startsAt,
    endsAt: ev.endsAt,
    ...(ev.endOpen ? { endOpen: true as const } : {}),
    registrationEndsAt: ev.registrationEndsAt,
    lateSignup: !!ev.lateSignup,
    inStats: countsInStats(ev),
    tableChoice: !!ev.tableChoice,
    tableModels: models,
    tables: ev.tableIds.map((id) => {
      const table = loc.tables.find((t) => t.id === id);
      return { id, name: table?.name ?? '?', sport: sportOf(table ?? {}) };
    }),
    setupMin: ev.setupMin,
    capacity: ev.capacity,
    teamForm: ev.teamForm,
    mode: ev.mode,
    access: ev.access,
    status: ev.status,
    ...counts(ev),
    registrationOpen: registrationOpen(ev, now) && (ev.access === 'open' || invitedMe) && mine?.status !== 'removed',
    checkInOpen: checkInOpen(ev, now),
    checkedIn: ev.participants.filter((p) => isActive(p) && p.checkedInAt).length,
    myMatch: viewerId ? myMatch(ev, loc, viewerId) : undefined,
    tournaments: (ev.tournaments ?? []).map(tournamentSummary),
    queue: viewerId ? queueView(ev, loc, viewerId, canManage, now) : undefined,
    invited: invitedMe,
    // Who is coming is for registered players only, as with intents.
    participants: viewerId ? list : undefined,
    me: viewerId ? participantViews(ev, true, models).find((p) => p.userId === viewerId) : undefined,
    canManage,
    editedAt: canManage ? editedAtOf(ev) : undefined,
    inviteToken: canManage ? ev.inviteToken : undefined,
    resultConfirm: resultConfirmOf(ev),
    announced: ev.status === 'draft' && !!ev.announced,
    interestOpen: interestOpen(ev, now),
    interestedCount: ev.interested?.length ?? 0,
    // Names, as with the participants: for logged-in viewers.
    interested: viewerId ? (ev.interested ?? []).map((x) => x.name) : undefined,
    myInterest: !!viewerId && !!ev.interested?.some((x) => x.userId === viewerId),
    // Who left, declined or was taken off: for the organizers, the latest first.
    gone: canManage
      ? ev.participants
          .filter((p) => p.status === 'left' || p.status === 'removed')
          .sort((a, b) => (b.leftAt ?? 0) - (a.leftAt ?? 0))
          .map((p) => ({ userId: p.userId, name: p.name, status: p.status as 'left' | 'removed', from: p.leftFrom, at: p.leftAt }))
      : undefined,
  };
}
