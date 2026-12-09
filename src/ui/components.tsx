import qrcode from 'qrcode-generator';
import { useMemo, type ReactNode } from 'react';
import type { TableState } from '../../shared/api';
import { useT } from '../i18n';
import { stateKey } from './format';

export function ErrorBox({ error, params }: { error: string | null | undefined; params?: Record<string, string | number> }) {
  const t = useT();
  if (!error) return null;
  return (
    <div className="alert alert-danger" role="alert">
      {t(error as never, params)}
    </div>
  );
}

export function StateBadge({ state }: { state: TableState }) {
  const t = useT();
  return <span className={`badge badge-${state}`}>{t(stateKey(state))}</span>;
}

/** Marks a location only admins and its bar see. */
export function HiddenBadge({ isPublic }: { isPublic: boolean }) {
  const t = useT();
  return isPublic ? null : <span className="badge badge-locked">{t('loc_not_public')}</span>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

export function Loading() {
  const t = useT();
  return <p className="muted">{t('loading')}</p>;
}

/** A QR code as crisp SVG squares. */
export function Qr({ value, size = 200 }: { value: string; size?: number }) {
  const path = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [value]);
  return (
    <svg className="qr" width={size} height={size} viewBox={`0 0 ${path.n} ${path.n}`} shapeRendering="crispEdges" role="img" aria-label={value}>
      <rect width={path.n} height={path.n} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

/** The QR link of a table. */
export const tableLink = (qrToken: string) => `${location.origin}/?t=${encodeURIComponent(qrToken)}`;

/** The link in a player's booking-request QR code: the bar scans it. */
export const confirmLink = (token: string) => `${location.origin}/?c=${encodeURIComponent(token)}`;

/** The request token from a scanned QR code: a confirm link, or the bare token. */
export function tokenOfScan(text: string): string | null {
  try {
    const c = new URL(text).searchParams.get('c');
    if (c) return c;
  } catch {
    /* not a link */
  }
  return /^[A-Za-z0-9_-]{16,64}$/.test(text.trim()) ? text.trim() : null;
}
