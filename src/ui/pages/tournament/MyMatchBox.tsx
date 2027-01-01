// The viewer's own match with all they do about it: where to play, the toss, the result, asking for a
// break. On top of the tournament's page, and on the event's, so the result needs no other page.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { TournamentRes } from '../../../../shared/api';
import { positionOf } from '../../../../shared/engine/positions';
import { useT } from '../../../i18n';
import { Card, ErrorBox } from '../../components';
import { MyBreak } from '../../components/PlayQueue';
import { useMe } from '../../lib/hooks';
import { ResultEditor } from '../../tournament';
import { MyMatchCard } from './MyMatchCard';
import { type LiveTournament, useTournament, viewerIn } from './useTournament';

export function MyMatchBox({ live, data, userId, children }: { live: LiveTournament; data: TournamentRes; userId?: string; children?: ReactNode }) {
  const t = useT();
  const [entering, setEntering] = useState<string | null>(null);
  const { tournament: tn, event, tables, reports, tosses, toss, queue, canManage } = data;
  const { myMatch: m, sideOf } = viewerIn(data, userId);
  const brk = tn.status === 'running' && queue?.plays ? <MyBreak eventId={event.id} tz={event.tz} q={queue} onChange={() => void live.res.reload()} /> : null;
  const said = live.outcome === 'confirmed' && (
    <div className="alert alert-ok" role="status">
      {t('tn_outcome_confirmed')}
    </div>
  );
  if (!m)
    return brk ? (
      <>
        {said}
        <Card>
          {brk}
          {children}
        </Card>
      </>
    ) : (
      said || null
    );
  return (
    <>
      <MyMatchCard
        t={tn}
        m={m}
        side={sideOf(m)!}
        position={userId ? positionOf(tn, m, userId) : undefined}
        reports={reports}
        toss={tosses?.find((x) => x.matchId === m.id)}
        rule={toss ?? { mode: 'button', decides: 'choice' }}
        tableName={(id) => tables.find((x) => x.id === id)?.name ?? '?'}
        busy={live.act.busy}
        onEnter={() => setEntering(m.id)}
        onConfirm={(sets) => live.save(m.id, sets, m.sets)}
        onToss={() => void live.step('toss', { matchId: m.id })}
        onStart={() => void live.step('start', { matchId: m.id })}
      >
        {brk}
        {children}
      </MyMatchCard>
      {entering === m.id && (
        <ResultEditor
          key={m.id}
          tournament={tn}
          match={m}
          onSave={(sets, seen) => live.save(m.id, sets, seen, () => setEntering(null))}
          onClear={canManage ? (seen) => live.clear(m.id, seen, () => setEntering(null)) : undefined}
          onCancel={() => setEntering(null)}
        />
      )}
      {said}
    </>
  );
}

/** On the event's page. `wait`: what the event says about the match, until the tournament is here. */
export function MyMatchHere({ eventId, tid, wait }: { eventId: string; tid: string; wait: ReactNode }) {
  const t = useT();
  const userId = useMe()?.user?.id;
  const live = useTournament(eventId, tid, userId);
  const data = live.res.data;
  if (!data) return wait;
  return (
    <>
      <MyMatchBox live={live} data={data} userId={userId}>
        <Link className="link-line self-start" to={`/e/${eventId}/t/${tid}`}>
          {t('ev_my_match_open')}: {data.tournament.name}
        </Link>
      </MyMatchBox>
      <ErrorBox error={live.act.error} params={live.act.params} />
    </>
  );
}
