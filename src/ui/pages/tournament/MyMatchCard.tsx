// The viewer's own match (MyMatchBox).
import type { ReactNode } from 'react';
import type { TournamentRes } from '../../../../shared/api';
import { tableNameOf } from '../../../../shared/events/tableChoice';
import type { TablePosition } from '../../../../shared/engine/positions';
import { waitsForStart } from '../../../../shared/engine/tournament';
import type { Match, SetScore, TossRule, Tournament } from '../../../../shared/engine/types';
import { useT } from '../../../i18n';
import { Button, Card } from '../../components';
import { PushOffer } from '../../components/Push';
import { MatchClock, sideName } from '../../tournament';
import { Coin } from '../../components/Coin';
import { Icon } from '../../components/Icon';

type Reports = TournamentRes['reports'];
type Toss = TournamentRes['tosses'][number];

/** Who won the coin toss before the match, and what that won: the side, the kick-off, or the choice. */
export function TossResult({ tn, m, toss, decides }: { tn: Tournament; m: Match; toss: Toss; decides: TossRule['decides'] }) {
  const t = useT();
  return (
    <p className="toss" role="status">
      <Coin at={toss.at} />{' '}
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
  position,
  reports,
  toss,
  rule,
  tableName,
  busy,
  onEnter,
  onConfirm,
  onToss,
  onStart,
  children,
}: {
  t: Tournament;
  m: Match;
  side: 0 | 1;
  /** Where the viewer plays, if the tournament says so. */
  position?: TablePosition;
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
  onStart: () => void;
  /** Under it: the asking for a break, the way to the tournament. */
  children?: ReactNode;
}) {
  const t = useT();
  const mine = lastOf(reports, m.id, side);
  const theirs = lastOf(reports, m.id, side === 0 ? 1 : 0);
  const toStart = waitsForStart(tn, m);
  return (
    <Card className="card-accent">
      <p className="muted small">{t('tn_my_match')}</p>
      <h2>
        {sideName(tn, m.sides[0])} – {sideName(tn, m.sides[1])}
      </h2>
      {m.status === 'pending' && (
        <p>
          <b>{m.tableId ? t('tn_my_match_table', { table: tableNameOf(m, tableName)! }) : t('tn_my_match_wait')}</b>
        </p>
      )}
      {m.status === 'pending' && position && <p>{t(`tn_position_${position}`)}</p>}
      {m.status === 'pending' && m.otherTableId && <p className="muted small">{t('tn_alternate', { table: tableName(m.tableId) })}</p>}
      {m.startedAt && (
        <p className="match-clock">
          <MatchClock m={m} />
        </p>
      )}
      {m.status === 'pending' && !m.tableId && <PushOffer />}
      {m.status === 'pending' &&
        !mine &&
        !theirs &&
        (toss ? (
          <TossResult tn={tn} m={m} toss={toss} decides={rule.decides} />
        ) : (
          rule.mode === 'button' &&
          !m.startedAt && (
            <div className="stack">
              <Button className="self-start" disabled={busy} onClick={onToss}>
                <Icon name="coin" /> {t('tn_toss_btn')}
              </Button>
              <p className="muted small">{t(`tn_toss_hint_${rule.decides}`)}</p>
            </div>
          )
        ))}
      {theirs && !mine ? (
        <>
          <p>{t('tn_other_reported', { name: theirs.name, score: fmtSets(theirs.sets) })}</p>
          <div className="row">
            <Button kind="primary" size="big" disabled={busy} onClick={() => onConfirm(theirs.sets)}>
              {t('tn_confirm')}
            </Button>
            <Button size="big" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </Button>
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
            <Button disabled={busy} onClick={() => onConfirm(theirs.sets)}>
              {t('tn_accept', { name: theirs.name, score: fmtSets(theirs.sets) })}
            </Button>
            <Button disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </Button>
          </div>
        </>
      ) : mine ? (
        <>
          <p className="muted">{t('tn_reported_wait', { score: fmtSets(mine.sets) })}</p>
          <div className="row">
            <Button size="dense" disabled={busy} onClick={onEnter}>
              {t('tn_enter_other')}
            </Button>
          </div>
        </>
      ) : (
        m.status === 'pending' &&
        m.tableId &&
        (toStart ? (
          <>
            <Button kind="primary" size="big" disabled={busy} onClick={onStart}>
              <Icon name="play" /> {t('tn_start')}
            </Button>
            <p className="muted small">{t('tn_start_hint')}</p>
          </>
        ) : (
          <Button kind="primary" size="big" disabled={busy} onClick={onEnter}>
            {t('tn_enter_result')}
          </Button>
        ))
      )}
      {children}
    </Card>
  );
}
