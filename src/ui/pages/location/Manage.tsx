// A location's management, for its local admin and the admins: one tab with a list of its parts, each
// with a line on what it is for. A part is opened by its own address (?tab=hours…), as when they
// were all tabs. On a wide screen the list stays beside the open part.
import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { type Key, useT } from '../../../i18n';
import type { Tab } from '../../components/Tabs';
import { useMedia } from '../../lib/hooks';

const GROUPS: Array<{ title: Key; parts: Array<[id: string, text: Key]> }> = [
  {
    title: 'manage_daily',
    parts: [
      ['reports', 'md_reports'],
      ['log', 'md_log'],
      ['guests', 'md_guests'],
      ['usage', 'md_usage'],
    ],
  },
  {
    title: 'manage_setup',
    parts: [
      ['details', 'md_details'],
      ['hours', 'md_hours'],
      ['rules', 'md_rules'],
      ['setup', 'md_setup'],
      ['photos', 'md_photos'],
      ['staff', 'md_staff'],
      ['features', 'md_features'],
    ],
  },
];

/** The addresses (?tab=) that open a part of it. */
export const MANAGE_PARTS = GROUPS.flatMap((g) => g.parts.map(([id]) => id));

/** `parts`: the ones there are here, by id. `wait`: shown in place of a part while they are being asked for. */
export function Manage({ parts, wait }: { parts: Record<string, Tab>; wait?: ReactNode }) {
  const t = useT();
  const { pathname, state } = useLocation();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const asked = params.get('tab') ?? '';
  const open = parts[asked] ? asked : null;
  const waiting = !open && !!wait && MANAGE_PARTS.includes(asked);
  const narrow = useMedia('(max-width: 900px)');
  // As with the tabs: a part once opened stays, a half-filled form is still there after a look at another.
  const seen = useRef(new Set<string>());
  if (open) seen.current.add(open);
  const root = useRef<HTMLDivElement>(null);
  const last = useRef(asked);
  useEffect(() => {
    const before = last.current;
    last.current = asked;
    const el = root.current;
    if (before === asked || !el?.offsetParent) return;
    // Back on the list: at the part one was in. A part just opened: from its top.
    if (asked === 'manage') el.querySelector<HTMLElement>(`[data-part="${before}"]`)?.focus();
    else if (MANAGE_PARTS.includes(asked)) {
      el.querySelector<HTMLElement>('.manage-part:not([hidden])')?.focus({ preventScroll: true });
      if (narrow || el.getBoundingClientRect().top < 0) el.scrollIntoView();
    }
  }, [asked, narrow]);
  const to = (id: string) => ({ pathname, search: `?tab=${id}` });

  return (
    <div className={`manage ${open || waiting ? 'manage-open' : ''}`} ref={root}>
      <nav className="manage-nav" aria-label={t('manage_title')}>
        {GROUPS.map((g) => {
          const here = g.parts.filter(([id]) => parts[id]);
          return (
            here.length > 0 && (
              <section key={g.title} className="card">
                <h2>{t(g.title)}</h2>
                <ul>
                  {here.map(([id, text]) => (
                    <li key={id}>
                      {/* From one part to another beside it: Back leads to where the list was opened. */}
                      <Link to={to(id)} state={{ ...state, fromList: true }} replace={!!open} data-part={id} aria-current={id === open ? 'page' : undefined}>
                        <span className="manage-name">
                          {parts[id].label}
                          {!!parts[id].count && <span className="tab-count">{parts[id].count}</span>}
                        </span>
                        <span className="muted small manage-text">{t(text)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </nav>
      {waiting && wait}
      {MANAGE_PARTS.filter((id) => seen.current.has(id) && parts[id]).map((id) => (
        <div key={id} className="stack manage-part" role="region" aria-label={parts[id].label} tabIndex={-1} hidden={id !== open}>
          <Link
            className="btn btn-ghost btn-sm self-start manage-back"
            to={to('manage')}
            state={state}
            replace
            onClick={(e) => {
              // Opened from the list: the same as the phone's Back.
              if (!state?.fromList) return;
              e.preventDefault();
              nav(-1);
            }}
          >
            ← {t('manage_title')}
          </Link>
          {parts[id].content}
        </div>
      ))}
    </div>
  );
}
