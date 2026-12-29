// The viewer's own match (MyMatchBox).
import type { ReactNode } from 'react';
import type { TournamentRes } from '../../../../shared/api';
import type { Match, SetScore, TossRule, Tournament } from '../../../../shared/engine/types';
import { serverNow } from '../../../api';
import { useT } from '../../../i18n';
import { Card } from '../../components';
import { PushOffer } from '../../components/Push';
import { sideName } from '../../tournament';
import { Icon } from '../../components/Icon';

type Reports = TournamentRes['reports'];
type Toss = TournamentRes['tosses'][number];

/** A toss this recent is shown with the coin turning: the moment it fell, on every phone. */
export const FRESH_TOSS_MS = 15_000;

/** Who won the coin toss before the match, and what that won: the side, the kick-off, or the choice. */
export function TossResult({ tn, m, toss, decides }: { tn: Tournament; m: Match; toss: Toss; decides: TossRule['decides'] }) {
  const t = useT();
  return (
    <p className="toss" role="status">
      <span className={serverNow() - toss.at < FRESH_TOSS_MS ? 'coin coin-flip' : 'coin'} aria-hidden="true">
        <Icon name="coin" />
      </span>{' '}
      <b>{t(`tn_toss_won_${decides}`, { name: sideName(tn, m.sides[toss.winner]) })}</b>
    </p>
  );
}

export const fmtSets = (sets: SetScore[]) => sets.map((s) => `${s.a}:${s.b}`).join(', ');
export const lastOf = (rs: Reports, matchId: string, side: 0 | 1) => rs.filter((r) => r.matchId === matchId && r.side === side).at(-1);

/** The player's own match on top: where to play, and entering or confirming its result. */
export function MyMatchCard({
  t: tn,
  m,
  side,
  reports,
  toss,
  rule,
  tableName,
  busy,
  onEnter,
  onConfirm,
  onToss,
  children,
}: {
  t: Tournament;
  m: Match;
  side: 0 | 1;
  reports: Reports;
  toss?: Toss;
  /** The tournament's toss: by button the players toss, by the server it comes with the table. */
  rule: TossRule;
  tableName: (id: string | null) => string;
  busy: boolean;
  onEnter: () => void;
  onConfirm: (sets: SetScore[]) => void;
  /** The coin toss before the match (once; the server tosses). */
  onToss: () => void;
  /** Under it: the asking for a break, the way to the tournament. */
  children?: ReactNode;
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
      {m.status === 'pending' &&
        !mine &&
        !theirs &&
        (toss ? (
          <TossResult tn={tn} m={m} toss={toss} decides={rule.decides} />
        ) : (
          rule.mode === 'button' && (
            <div className="stack">
              <button className="btn self-start" disabled={busy} onClick={onToss}>
                <Icon name="coin" /> {t('tn_toss_btn')}
              </button>
              <p className="muted small">{t(`tn_toss_hint_${rule.decides}`)}</p>
            </div>
          )
        ))}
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
      {children}
    </Card>
  );
}
