// Long lists, a page at a time: the page numbers, and how many on a page.
import { useState } from 'react';
import { useT } from '../../i18n';
import { Icon } from './Icon';
import { Button } from './controls';

const SIZES = [5, 10, 25, 50];

export interface Paging {
  /** From 0. */
  page: number;
  size: number;
  go: (page: number) => void;
  resize: (size: number) => void;
}

export function usePaging(size0 = SIZES[0]): Paging {
  const [at, setAt] = useState({ page: 0, size: size0 });
  return {
    ...at,
    go: (page) => setAt((x) => ({ ...x, page })),
    // The first one on the page stays on the page.
    resize: (size) => setAt((x) => ({ size, page: Math.floor((x.page * x.size) / size) })),
  };
}

/** The page to show: the last one, when the list got shorter than where one was. */
export const pageIn = (p: Pick<Paging, 'page' | 'size'>, total: number) => Math.min(p.page, Math.max(0, Math.ceil(total / p.size) - 1));

/** This page of a list that is all here. */
export const pageOf = <T,>(list: T[], p: Paging): T[] => list.slice(pageIn(p, list.length) * p.size, (pageIn(p, list.length) + 1) * p.size);

/** The first, the last, and the ones around this one; null: some left out. */
export function pageNumbers(page: number, pages: number): Array<number | null> {
  const near = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((n) => n >= 0 && n < pages).sort((a, b) => a - b);
  // A gap of one is that one.
  return near.flatMap((n, i) => (i && n - near[i - 1] === 2 ? [n - 1, n] : i && n - near[i - 1] > 2 ? [null, n] : [n]));
}

/** Nothing for a list that fits on the smallest page. */
export function Pager({ paging, total, busy = false }: { paging: Paging; total: number; busy?: boolean }) {
  const t = useT();
  if (total <= SIZES[0]) return null;
  const pages = Math.ceil(total / paging.size);
  const page = pageIn(paging, total);
  return (
    <nav className="pager" aria-label={t('pg_label')}>
      <div className="pager-pages">
        <Button type="button" size="dense" aria-label={t('pg_prev')} disabled={busy || page === 0} onClick={() => paging.go(page - 1)}>
          <Icon name="left" />
        </Button>
        {pageNumbers(page, pages).map((n, i) =>
          n === null ? (
            <span key={`gap${i}`} className="muted" aria-hidden>
              …
            </span>
          ) : (
            <Button
              key={n}
              type="button"
              kind={n === page ? 'primary' : undefined}
              size="dense"
              aria-label={t('pg_page', { n: n + 1 })}
              aria-current={n === page ? 'page' : undefined}
              disabled={busy && n !== page}
              onClick={() => paging.go(n)}
            >
              {n + 1}
            </Button>
          ),
        )}
        <Button type="button" size="dense" aria-label={t('pg_next')} disabled={busy || page >= pages - 1} onClick={() => paging.go(page + 1)}>
          <Icon name="right" />
        </Button>
      </div>
      <label className="check user-sort">
        {t('pg_size')}
        <select name="pageSize" value={paging.size} disabled={busy} onChange={(e) => paging.resize(Number(e.target.value))}>
          {SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}
