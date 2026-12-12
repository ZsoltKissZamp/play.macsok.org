// The tables' QR stickers, to print: a tab of the bar's and of the location's admin page.
import type { TableView } from '../../../shared/api';
import { useT } from '../../i18n';
import { Qr, tableLink } from './qr';

/** One sticker per table. Printed, the page is nothing but them (styles/pages.css). */
export function QrStickers({ name, tables: all }: { name: string; tables: Array<Pick<TableView, 'id' | 'name' | 'active' | 'qrToken'>> }) {
  const t = useT();
  const tables = all.filter((x) => x.active && x.qrToken);
  if (!tables.length) return <div className="alert alert-warn">{t('admin_qr_none')}</div>;
  return (
    <>
      <div className="row between no-print">
        <h2>{t('tab_qr')}</h2>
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
              {name} · {x.name}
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
    </>
  );
}
