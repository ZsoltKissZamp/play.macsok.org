// A tournament followed live: for its own page, and for the viewer's match on the event's page.
import { useRef, useState } from 'react';
import type { TournamentRes } from '../../../../shared/api';
import type { Match, SetScore } from '../../../../shared/engine/types';
import { isLocalId } from '../../../../shared/games/cup';
import { api, ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { useAction, usePoll } from '../../lib/hooks';
import { fmtSets, lastOf } from './MyMatchCard';

export function useTournament(eventId: string, tid: string, userId?: string) {
  const base = `/events/${encodeURIComponent(eventId)}/tournaments/${encodeURIComponent(tid)}`;
  // Polls often but cheaply: the server answers "unchanged" while the version is the same.
  const last = useRef<TournamentRes | null>(null);
  const res = usePoll(
    async () => {
      const v = last.current && last.current.tournament.id === tid ? `?v=${last.current.version}` : '';
      const r = await api<TournamentRes | { unchanged: true; serverNow: number }>('GET', `${base}${v}`);
      if ('unchanged' in r) return last.current!;
      last.current = r;
      return r;
    },
    [base, userId],
    4000,
  );
  const act = useAction();
  const t = useT();
  const ask = useAsk();
  const [outcome, setOutcome] = useState<string | null>(null);
  const send = async (action: string, body?: unknown) => {
    const r = await api<TournamentRes & { outcome?: string }>('POST', `${base}/${action}`, body ?? {});
    last.current = r;
    res.set(r);
    setOutcome(r.outcome ?? null);
    return r;
  };
  /** An action of the tournament; its answer is the fresh tournament. */
  const step = (action: string, body?: unknown) => act.run(() => send(action, body));
  /** `seen`: the result it replaces. If another one was entered meanwhile, they are asked, and only a yes replaces it. */
  const replace = (action: string, body: { matchId: string; sets?: SetScore[]; seen?: SetScore[] }, yes: string, done?: () => void): Promise<void> =>
    act.run(async () => {
      try {
        await send(action, body);
      } catch (e) {
        if (!(e instanceof ApiError && e.key === 'err_result_changed')) throw e;
        ask({ text: t('tn_replace_ask', e.params), yes, danger: true, onYes: () => void replace(action, { ...body, seen: undefined }, yes, done) });
        return;
      }
      done?.();
    });
  /** An organizer's result stands, a player's is a report. `done`: once it is saved. */
  const save = (matchId: string, sets: SetScore[], seen: SetScore[], done?: () => void) =>
    void replace(res.data?.canManage ? 'result' : 'report', { matchId, sets, seen }, t('overwrite'), done);
  /** An organizer takes a result back. */
  const clear = (matchId: string, seen: SetScore[], done?: () => void) => void replace('clear', { matchId, seen }, t('tn_clear_result'), done);
  return { base, res, act, step, save, clear, outcome };
}
export type LiveTournament = ReturnType<typeof useTournament>;

/** What of the tournament is the viewer's: their side of a match, whether it is decided, their match now. */
export function viewerIn({ tournament: tn, reports, resultConfirm }: TournamentRes, userId?: string) {
  const mine = new Set(userId ? tn.participants.filter((p) => p.playerIds.includes(userId)).map((p) => p.id) : []);
  const sideOf = (m: Match): 0 | 1 | null => {
    const i = m.sides.findIndex((s) => s.participantIds.some((x) => mine.has(x)));
    return i === 0 || i === 1 ? i : null;
  };
  /** Staff decided, both sides agree, or (one entry is enough) someone entered it: players cannot change it any more. */
  const settled = (m: Match) => {
    if (reports.some((r) => r.matchId === m.id && r.staff)) return true;
    if (resultConfirm === 'single' && (m.status === 'done' || reports.some((r) => r.matchId === m.id))) return true;
    // Only local players (nicknames) on the other side: one entry is enough.
    if (m.status === 'done' && m.sides.some((x) => x.participantIds.every((pid) => tn.participants.find((p) => p.id === pid)?.playerIds.every(isLocalId)))) return true;
    const a = lastOf(reports, m.id, 0);
    const b = lastOf(reports, m.id, 1);
    return !!a && !!b && fmtSets(a.sets) === fmtSets(b.sets);
  };
  // The one on a table first, then a waiting one, then one awaiting confirmation.
  const myMatch =
    tn.status === 'running'
      ? tn.matches
          .filter((m) => !m.bye && m.sides.every((s) => s.participantIds.length) && sideOf(m) !== null && !settled(m))
          .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || Number(!!b.tableId) - Number(!!a.tableId) || a.round - b.round)[0]
      : undefined;
  return { sideOf, settled, myMatch };
}
