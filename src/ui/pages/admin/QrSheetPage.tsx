// The tables' QR stickers, to print.
import type { AdminLocationRes, BarRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, ErrorBox, Loading, Qr, tableLink } from '../../components';
import { usePoll } from '../../lib/hooks';
import { locKey, useLocId } from '../../lib/where';

/** One sticker per table, ready to print: for the admins, and for the location's bar. */
export function QrSheetPage({ bar = false }: { bar?: boolean }) {
  const t = useT();
  const id = useLocId();
  const res = usePoll(
    (): Promise<{ location: AdminLocationRes['location'] | BarRes['location'] }> =>
      bar ? api<BarRes>('GET', `/bar/${id}`) : api<AdminLocationRes>('GET', `/admin/locations/${id}`),
    [id, bar],
    0,
  );
  if (res.error) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const loc = res.data.location;
  const tables = loc.tables.filter((x) => x.active && x.qrToken);
  return (
    <div className="stack">
      {tables.length === 0 && <div className="alert alert-warn">{t('admin_qr_none')}</div>}
      <div className="row no-print">
        <BackLink to={bar ? `/bar/${locKey(id)}` : `/admin/l/${locKey(id)}`} />
        <button className="btn btn-sm btn-primary" onClick={() => print()}>
          {t('print')}
        </button>
      </div>
      <div className="stickers">
        {tables.map((x) => (
          <div key={x.id} className="sticker">
            <div className="sticker-brand">
              MACSOK <span>Play</span>
            </div>
            <div className="sticker-name">
              {loc.name} · {x.name}
            </div>
            <Qr value={tableLink(x.qrToken!)} size={210} />
            {/* The same link in writing, for a phone that cannot scan. */}
            <a className="sticker-link" href={tableLink(x.qrToken!)}>
              {tableLink(x.qrToken!).replace(/^https?:\/\//, '')}
            </a>
            <div className="sticker-hint">{t('admin_qr_hint')}</div>
            <div className="sticker-rules">🦾 🦵 🍺 🔧 ⚽</div>
          </div>
        ))}
      </div>
    </div>
  );
}
