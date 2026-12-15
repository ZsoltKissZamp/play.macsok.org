// The tables' QR stickers, to print: from each table's card for those who work the bar, one or all.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../shared/api';
import { useT } from '../../i18n';
import { Qr, tableLink } from './qr';

type StickerTable = Pick<TableView, 'id' | 'name' | 'qrToken'>;

/** One table's sticker. */
export function Sticker({ name, table }: { name: string; table: StickerTable }) {
  const t = useT();
  const link = tableLink(table.qrToken!);
  return (
    <div className="sticker">
      <div className="sticker-brand">
        MACSOK <span>Play</span>
      </div>
      <div className="sticker-name">
        {name} · {table.name}
      </div>
      <Qr value={link} size={210} />
      {/* The same link in writing, for a phone that cannot scan. */}
      <a className="sticker-link" href={link}>
        {link.replace(/^https?:\/\//, '')}
      </a>
      <div className="sticker-hint">{t('admin_qr_hint')}</div>
      <div className="sticker-rules">🦾 🦵 🍺 🔧 ⚽</div>
    </div>
  );
}

/**
 * The stickers of `tables` (of the location `name`), printed: put straight into the page's body, they
 * are all that is printed then (styles/pages.css). `onDone`: printed, or the printing given up.
 */
export function PrintSheet({ name, tables, onDone }: { name: string; tables: StickerTable[]; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const after = () => done.current();
    addEventListener('afterprint', after);
    // After they are drawn; and once, also where React tries the effect twice (StrictMode).
    const timer = setTimeout(() => print(), 50);
    return () => {
      clearTimeout(timer);
      removeEventListener('afterprint', after);
    };
  }, []);
  return createPortal(
    <div className="stickers print-sheet">
      {tables
        .filter((x) => x.qrToken)
        .map((x) => (
          <Sticker key={x.id} name={name} table={x} />
        ))}
    </div>,
    document.body,
  );
}
