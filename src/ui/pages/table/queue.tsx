// The table's state when it is taken, and its queue.
import type { TableRes } from '../../../../shared/api';
import { useT } from '../../../i18n';
import { PushOffer } from '../../components/Push';
import { fmtTime } from '../../lib/format';
import type { OnAction } from './booking';
import { Button } from '../../components/controls';

export function Status({ res }: { res: TableRes }) {
  const t = useT();
  const { table } = res;
  return (
    <>
      <h2>
        {table.state === 'offered'
          ? t('t_offered_title')
          : table.state === 'busy'
            ? t('t_busy_title')
            : table.state === 'pending'
              ? t('state_pending')
              : t('t_free_title')}
      </h2>
      {table.state === 'pending' && <p>{t('t_pending_other')}</p>}
      {table.state === 'busy' && table.endsAt && <p>{t('t_ends', { time: fmtTime(t, table.endsAt, res.location.tz) })}</p>}
      {table.state === 'offered' && table.offerUntil && <p>{t('t_free_until_offer', { time: fmtTime(t, table.offerUntil, res.location.tz) })}</p>}
      {table.queue > 0 && <p className="muted">{t('t_queue_count', { n: table.queue })}</p>}
    </>
  );
}

export function LeaveQueue({ busy, onAction }: { busy: boolean; onAction: OnAction }) {
  const t = useT();
  return (
    <Button disabled={busy} onClick={() => onAction('DELETE', 'queue')}>
      {t('t_queue_leave')}
    </Button>
  );
}

export function QueueBox({ res, busy, onAction }: { res: TableRes; busy: boolean; onAction: OnAction }) {
  const t = useT();
  const q = res.table.myQueue;
  if (q)
    return (
      <div className="stack">
        <div className="alert alert-ok big-text">{t('t_queue_pos', { n: q.position })}</div>
        <p className="muted small">{t('t_queue_hold', { n: res.location.settings.queueTtlMin })}</p>
        <PushOffer />
        <div className="row">
          <Button disabled={busy} onClick={() => onAction('POST', 'queue')}>
            {t('t_queue_still')}
          </Button>
          <LeaveQueue busy={busy} onAction={onAction} />
        </div>
      </div>
    );
  return (
    <div className="stack">
      <p className="muted small">{t('t_queue_text', { n: res.location.settings.offerMin })}</p>
      <Button kind="primary" size="big" disabled={busy} onClick={() => onAction('POST', 'queue')}>
        {t('t_queue_join')}
      </Button>
    </div>
  );
}
