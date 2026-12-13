// The viewer's own match on top of the tournament's page.
import type { TournamentRes } from '../../../../shared/api';
import type { Match, SetScore, Tournament } from '../../../../shared/engine/types';
import { useT } from '../../../i18n';
import { Card } from '../../components';
import { PushOffer } from '../../components/Push';
import { sideName } from '../../tournament';

type Reports = TournamentRes['reports'];

export const fmtSets = (sets: SetScore[]) => sets.map((s) => `${s.a}:${s.b}`).join(', ');
export const lastOf = (rs: Reports, matchId: string, side: 0 | 1) => rs.filter((r) => r.matchId === matchId && r.side === side).at(-1);

/** The player's own match on top: where to play, and entering or confirming its result. */
export function MyMatchCard({
  t: tn,
  m,
  side,
  reports,
  tableName,
  busy,
  onEnter,
  onConfirm,
}: {
  t: Tournament;
  m: Match;
  side: 0 | 1;
  reports: Reports;
  tableName: (id: string | null) => string;
  busy: boolean;
  onEnter: () => void;
  onConfirm: (sets: SetScore[]) => void;
}) {
  const t = useT();
  const mine = lastOf(reports, m.id, side);
  const theirs = lastOf(reports, m.id, side === 0 ? 1 : 0);
  return (
    <Card className="card-accent">
      <p className="muted small">{t('tn_my_match')}</p>
      <h2>
        {sideName(tn, m.sides[0])} – {sideName(tn, m.sides[1])}
      </h2>
      {m.status === 'pending' && (
        <p>
          <b>{m.tableId ? t('tn_my_match_table', { table: tableName(m.tableId) }) : t('tn_my_match_wait')}</b>
        </p>
      )}
      {m.status === 'pending' && !m.tableId && <PushOffer />}
      {theirs && !mine ? (
        <>
          <p>{t('tn_other_reported', { name: theirs.name, score: fmtSets(theirs.sets) })}</p>
          <div className="row">
            <button className="btn btn-primary btn-big" disabled={busy} onClick={() => onConfirm(theirs.sets)}>
              {t('tn_confirm')}
            </button>
            <button className="btn btn-big" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </button>
          </div>
        </>
      ) : mine && theirs ? (
        // They differ (the same score would have settled it): either side may still give way or correct.
        <>
          <div className="alert alert-warn">{t('tn_outcome_disputed')}</div>
          <p className="muted">
            {mine.name}: {fmtSets(mine.sets)} · {theirs.name}: {fmtSets(theirs.sets)}
          </p>
          <div className="row">
            <button className="btn" disabled={busy} onClick={() => onConfirm(theirs.sets)}>
              {t('tn_accept', { name: theirs.name, score: fmtSets(theirs.sets) })}
            </button>
            <button className="btn" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </button>
          </div>
        </>
      ) : mine ? (
        <>
          <p className="muted">{t('tn_reported_wait', { score: fmtSets(mine.sets) })}</p>
          <div className="row">
            <button className="btn btn-sm" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </button>
          </div>
        </>
      ) : (
        m.status === 'pending' &&
        m.tableId && (
          <button className="btn btn-primary btn-big" disabled={busy} onClick={onEnter}>
            {t('tn_enter_result')}
          </button>
        )
      )}
    </Card>
  );
}
