// The plain parts of every page: cards, errors, going back, steps.
import { type ReactNode, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { errorText, useT } from '../../i18n';
import { Button } from './controls';
import { Icon } from './Icon';

/** For a link out of a list: the opened page's "← Back" leads to the list again. */
export const fromHere = (path: string) => ({ from: path });

// The one "← Back" control every page uses. With `to` (the page above this one) it links there, or
// to the list the page was opened from (fromHere); without it it goes back in history, falling back to `fallback` when the page was opened directly (nothing to go back to).
export function BackLink({ to, fallback = '/' }: { to?: string; fallback?: string }) {
  const t = useT();
  const nav = useNavigate();
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  const look = { kind: 'ghost', size: 'dense', className: 'back-link no-print' } as const;
  if (to)
    return (
      <Button {...look} to={typeof from === 'string' ? from : to}>
        <Icon name="back" /> {t('back')}
      </Button>
    );
  const hasHistory = (window.history.state?.idx ?? 0) > 0;
  return (
    <Button {...look} type="button" onClick={() => (hasHistory ? nav(-1) : nav(fallback))}>
      <Icon name="back" /> {t('back')}
    </Button>
  );
}

export function ErrorBox({ error, params }: { error: string | null | undefined; params?: Record<string, string | number> }) {
  const t = useT();
  if (!error) return null;
  return (
    <div className="alert alert-danger" role="alert">
      {errorText(t, error, params)}
    </div>
  );
}

/** A card's small corner tag (hidden location, draft event): beside the title, never under it. */
export function Tag({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warn' | 'danger' }) {
  return <span className={`tag tag-${tone}`}>{children}</span>;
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

/** In place of an empty list: what will be here, and under it the next step (`children`). */
export function Empty({ title, text, children }: { title?: string; text?: string; children?: ReactNode }) {
  return (
    <Card className="empty">
      {title && (
        <p>
          <b>{title}</b>
        </p>
      )}
      {text && <p className={title ? 'muted' : ''}>{text}</p>}
      {children}
    </Card>
  );
}

/** So long nothing is said: what comes sooner is only a flash. */
const QUIET_MS = 300;
// One after the other (the app, the page, its data) they are one wait: it began with the first, on
// opening the app with index.html's own.
let began = 0;
let waiting = 0;
let ended = Infinity;

/** In place of what is on its way: its faint outline, cards on a page and lines in a card. */
export function Loading() {
  const t = useT();
  const [quiet] = useState(() => {
    const now = performance.now();
    if (!waiting && now - ended > 100) began = now;
    return Math.max(0, QUIET_MS - (now - began));
  });
  useEffect(() => {
    waiting++;
    return () => {
      waiting--;
      ended = performance.now();
    };
  }, []);
  return (
    <div className="loading" style={{ animationDelay: `${quiet}ms` }}>
      <span className="sr-only">{t('loading')}</span>
      <i />
      <i />
      <i />
    </div>
  );
}
