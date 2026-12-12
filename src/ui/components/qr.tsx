// QR codes, and the links in them.
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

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
