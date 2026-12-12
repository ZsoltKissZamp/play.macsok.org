import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { TableState, TableView } from '../../shared/api';
import type { Sport } from '../../shared/types';
import { useT } from '../i18n';
import { stateKey } from './format';
import { imgUrl } from './images';

/** For a link out of a list: the opened page's "← Back" leads to the list again. */
export const fromHere = (path: string) => ({ from: path });

// The one "← Back" control every page uses. With `to` (the page above this one) it links there, or
// to the list the page was opened from (fromHere); without it it goes back in history, falling back to `fallback` when the page was opened directly (nothing to go back to).
export function BackLink({ to, fallback = '/' }: { to?: string; fallback?: string }) {
  const t = useT();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  const cls = 'btn btn-ghost btn-sm back-link no-print';
  if (to)
    return (
      <Link className={cls} to={typeof from === 'string' ? from : to}>
        ← {t('back')}
      </Link>
    );
  const hasHistory = (window.history.state?.idx ?? 0) > 0;
  return (
    <button type="button" className={cls} onClick={() => (hasHistory ? nav(-1) : nav(fallback))}>
      ← {t('back')}
    </button>
  );
}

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

/** A card's small corner tag (hidden location, draft event): beside the title, never under it. */
export function Tag({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warn' | 'danger' }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
}

/** A hidden (non-public) location's tag, for the cards. */
export function HiddenTag({ isPublic }: { isPublic: boolean }) {
  const t = useT();
  return isPublic ? null : <Tag>🔒 {t('loc_not_public')}</Tag>;
}

export const SPORT_ICONS: Record<Sport, string> = {
  foosball: '⚽',
  table_tennis: '🏓',
  teqball: '🥅',
  billiards: '🎱',
  darts: '🎯',
  air_hockey: '🏒',
  other: '🎲',
};

/** A sport with its icon: "🏓 Ping-pong". */
export function SportLabel({ sport }: { sport: Sport }) {
  const t = useT();
  return (
    <span className="sport">
      <span aria-hidden>{SPORT_ICONS[sport]}</span> {t(`sport_${sport}`)}
    </span>
  );
}

/** A location's tables by sport, on its card: only when it has more than foosball tables. */
export function SportCounts({ sports }: { sports: Array<{ sport: Sport; count: number }> }) {
  const t = useT();
  if (!sports.some((x) => x.sport !== 'foosball')) return null;
  return (
    <p className="muted small">
      {sports.map((x, i) => (
        <span key={x.sport}>
          {i > 0 && ' · '}
          <span aria-hidden>{SPORT_ICONS[x.sport]}</span> {x.count}× {t(`sport_${x.sport}`)}
        </span>
      ))}
    </p>
  );
}

/** A table's details for players: sport and make, the equipment the bar hands out, the note. */
export function TableDetails({ table }: { table: Pick<TableView, 'sport' | 'model' | 'equipment' | 'note'> }) {
  const t = useT();
  return (
    <div className="table-details small">
      <p>
        <SportLabel sport={table.sport} />
        {table.model && <b> · {table.model}</b>}
      </p>
      {table.equipment && (
        <p className="muted">
          {t('tbl_equipment')}: {table.equipment.map((x) => `${x.count}× ${x.name}`).join(', ')}
        </p>
      )}
      {table.note && <p className="muted pre">{table.note}</p>}
    </div>
  );
}

/** A user's own location an admin has not approved yet (PLAN.md 13.). */
export function UnofficialTag({ official }: { official: boolean }) {
  const t = useT();
  return official ? null : <Tag tone="warn">{t('off_badge')}</Tag>;
}

/** A location's bar: open with free tables (green dot), or closed (grey dot). */
export function BarStatus({ open, free, total }: { open: boolean; free: number; total: number }) {
  const t = useT();
  return open ? (
    <span className="status status-open">{t('home_free_tables', { free, total })}</span>
  ) : (
    <span className="status status-closed">{t('state_closed')}</span>
  );
}

/** A form in steps: where we are, and the way to another step (`bad`: there is something to fix there). */
export function Steps({ titles, step, bad, onGo }: { titles: string[]; step: number; bad?: (i: number) => boolean; onGo: (i: number) => void }) {
  return (
    <ol className="steps">
      {titles.map((title, i) => (
        <li key={i}>
          <button type="button" className={`step ${i === step ? 'on' : ''} ${bad?.(i) ? 'bad' : ''}`} aria-current={i === step ? 'step' : undefined} onClick={() => onGo(i)}>
            <span className="step-n">{i + 1}</span>
            {title}
          </button>
        </li>
      ))}
    </ol>
  );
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

// ------------------------------------------------------------------ pictures

/** A profile picture, or the initials in a circle. */
export function Avatar({ id, name, size = 40 }: { id?: string; name: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  if (id && !broken)
    return <img className="avatar" src={imgUrl(id)} alt={name} style={style} loading="lazy" onError={() => setBroken(true)} />;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <span className="avatar avatar-none" style={style} aria-hidden>
      {initials || '?'}
    </span>
  );
}

/** Thumbnails; a tap shows the picture large (arrows and swipes step through them). */
export function Gallery({ ids, alt, small = false }: { ids: string[]; alt: string; small?: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!ids.length) return null;
  return (
    <>
      <div className={`gallery ${small ? 'gallery-small' : ''}`}>
        {ids.map((id, i) => (
          <button key={id} type="button" className="gallery-item" onClick={() => setOpen(i)}>
            <img src={imgUrl(id)} alt={alt} loading="lazy" />
          </button>
        ))}
      </div>
      {open !== null && <Lightbox ids={ids} at={open} alt={alt} onMove={setOpen} onClose={() => setOpen(null)} />}
    </>
  );
}

function Lightbox(p: { ids: string[]; at: number; alt: string; onMove: (i: number) => void; onClose: () => void }) {
  const t = useT();
  const n = p.ids.length;
  const step = (d: number) => p.onMove((p.at + d + n) % n);
  const touch = useRef<number | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onClose();
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal
      onClick={p.onClose}
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0].clientX - (touch.current ?? e.changedTouches[0].clientX);
        if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <img src={imgUrl(p.ids[p.at])} alt={p.alt} onClick={(e) => (e.stopPropagation(), n > 1 && step(1))} />
      {n > 1 && (
        <>
          <button type="button" className="lightbox-prev" aria-label="‹" onClick={(e) => (e.stopPropagation(), step(-1))}>
            ‹
          </button>
          <button type="button" className="lightbox-next" aria-label="›" onClick={(e) => (e.stopPropagation(), step(1))}>
            ›
          </button>
          <span className="lightbox-count">
            {p.at + 1}/{n}
          </span>
        </>
      )}
      <button type="button" className="lightbox-close" onClick={p.onClose}>
        {t('close')}
      </button>
    </div>
  );
}

/** A button that picks a picture (on phones: the camera or the gallery). */
export function PhotoButton({ label, busy, onFile, className = 'btn btn-sm' }: { label: string; busy?: boolean; onFile: (f: File) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        name="photo"
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}
