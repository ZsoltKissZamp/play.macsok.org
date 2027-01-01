// The event on a TV or projector (/e/:id/tv): who plays where, who is next, how the tournaments
// stand. Nothing to press: it follows the event by itself, whoever the browser is logged in as.
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import type { ScreenRes } from '../../../../shared/api';
import { modeById } from '../../../../shared/engine/modes';
import type { Tournament } from '../../../../shared/engine/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, Loading, Qr } from '../../components';
import { PageError } from '../../components/NotFound';
import { fmtTime } from '../../lib/format';
import { useNow, usePageTitle, usePoll } from '../../lib/hooks';
import { Bracket, bracketPages, type Section, StandingsTable, standingsParts, Ticking } from '../../tournament';
import { eventLink, fmtSpan, PastLogin, Podium } from '../event';
import { Icon } from '../../components/Icon';

/** How long each tournament (or page of a big bracket) is shown when there are several. */
const TURN_MS = 15_000;

export function ScreenPage() {
  const t = useT();
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const invite = params.get('i') ?? undefined;
  const last = useRef<ScreenRes | null>(null);
  const res = usePoll(
    async () => {
      const q = new URLSearchParams({ ...(invite ? { i: invite } : {}), ...(last.current ? { v: String(last.current.version) } : {}) });
      const r = await api<ScreenRes | { unchanged: true; serverNow: number }>('GET', `/events/${encodeURIComponent(id)}/screen?${q}`);
      if ('unchanged' in r) return last.current!;
      last.current = r;
      return r;
    },
    [id, invite],
    4000,
  );
  const now = useNow(1000);
  const left = useRef<HTMLElement>(null);
  useFitList(left, res.data);
  const awake = useScreen();
  usePageTitle(res.data?.name);
  if (res.error === 'err_login_required' && !res.data) return <PastLogin next={`/e/${id}/tv`} />;
  if (res.error && !res.data) return <PageError error={res.error} why={t('ev_not_found')} />;
  if (!res.data) return <Loading />;
  const s = res.data;
  const playing = s.tournaments.some((x) => x.status === 'running');
  const row = (x: ScreenRes['now'][number], place: string) => (
    <li key={x.matchId}>
      <span className="tv-place">{place}</span>
      <span className="tv-sides">
        <b>
          {x.sides[0]}
          {x.toss === 0 && <Coin name={x.sides[0]} decides={x.decides} />}
        </b>
        <i>–</i>
        <b>
          {x.sides[1]}
          {x.toss === 1 && <Coin name={x.sides[1]} decides={x.decides} />}
        </b>
        {x.startedAt && (
          <span className="tv-time">
            <Ticking since={x.startedAt} />
          </span>
        )}
        {x.tournamentName && <small>{x.tournamentName}</small>}
      </span>
    </li>
  );
  return (
    <div className={awake ? 'tv' : 'tv tv-still'}>
      <header>
        <h1 className={s.name.length > 36 ? 'tv-long' : undefined}>{s.name}</h1>
        <span className="tv-controls">
          <Button type="button" size="dense" onClick={() => void toggleFull()}>
            {t('tv_full')}
          </Button>
          <Button size="dense" to={`/e/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`}>
            {t('close')}
          </Button>
        </span>
        {res.error && <span className="tv-offline"><Icon name="warn" /> {t('err_network')}</span>}
        <span className="tv-clock">{fmtTime(t, now, s.tz)}</span>
      </header>
      {playing ? (
        <div className="tv-cols">
          <section ref={left} className="tv-left">
            <h2>{t('pq_now')}</h2>
            {s.now.length ? <ul className="tv-now">{s.now.map((x) => row(x, x.tableName ?? '?'))}</ul> : <p>{t('pq_none')}</p>}
            {s.next.length > 0 && (
              <>
                <h2>{t('pq_next')}</h2>
                <ul className="tv-next">{s.next.map((x, i) => row(x, `${i + 1}.`))}</ul>
              </>
            )}
          </section>
          <Standings s={s} />
          {s.open && <Follow id={id} />}
        </div>
      ) : s.tournaments.length ? (
        <Fit parts={s.tournaments.length} middle>
          {(columns) => (
            <div className="tv-done" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>
              {s.tournaments.map((x) => (
                <section key={x.id}>
                  <h2>{x.name}</h2>
                  {/* Played in groups: it has no first three, only the groups' standings. */}
                  {s.podiums[x.id]?.length ? <Podium podium={s.podiums[x.id]} /> : <StandingsTable t={x} columns={standingsParts(x) > 2 ? 2 : 1} />}
                </section>
              ))}
            </div>
          )}
        </Fit>
      ) : (
        <div className="tv-middle">
          <p className="tv-when">{fmtSpan(t, s.tz, s.startsAt, s.endsAt, s.endOpen)}</p>
          <p>{s.locationName}</p>
          {s.open && <Qr value={eventLink(id)} size={360} />}
          {s.open && <p>{t('tv_signup')}</p>}
        </div>
      )}
    </div>
  );
}

function Follow({ id }: { id: string }) {
  const t = useT();
  return (
    <aside className="tv-follow">
      <Qr value={eventLink(id)} size={120} />
      <span>{t('tv_follow')}</span>
    </aside>
  );
}

/**
 * All that is played now is on the screen, whole: the letters get smaller until it fits, and if that
 * is not enough, the end of the waiting list is left out (never half a row).
 */
function useFitList(ref: RefObject<HTMLElement | null>, data: unknown) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const fit = () => {
      const next = [...box.querySelectorAll<HTMLElement>('.tv-next > li')];
      const fits = (size: number, shown: number) => {
        box.style.fontSize = `${size}em`;
        box.classList.toggle('tv-only-now', !shown);
        next.forEach((x, i) => (x.hidden = i >= shown));
        return box.scrollHeight <= box.clientHeight;
      };
      for (let size = 1; size >= 0.35; size -= 0.05) {
        const least = Math.min(next.length, size > 0.7 ? next.length : size > 0.5 ? 2 : 0);
        for (let shown = next.length; shown >= least; shown--) if (fits(size, shown)) return;
      }
    };
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    fit();
    return () => watch.disconnect();
  }, [ref, data]);
}

/** The running tournaments' standings or brackets, one after the other. */
function Standings({ s }: { s: ScreenRes }) {
  const t = useT();
  const list = s.tournaments
    .filter((x) => x.status === 'running')
    .flatMap((tn): Array<{ tn: Tournament; key: string; sections?: Section[] }> =>
      modeById(tn.mode).bracket ? bracketPages(tn, t).map((sections, i) => ({ tn, key: `${tn.id}-${i}`, sections })) : [{ tn, key: tn.id }],
    );
  const [turn, setTurn] = useState(0);
  const several = list.length > 1;
  useEffect(() => {
    if (!several) return;
    const timer = setInterval(() => setTurn((x) => x + 1), TURN_MS);
    return () => clearInterval(timer);
  }, [several]);
  const page = list[turn % list.length];
  if (!page) return null;
  const { tn, sections } = page;
  return (
    <section className="tv-right">
      <h2>
        {tn.name}
        {several && (
          <span className="tv-dots" aria-hidden>
            {list.map((x) => (
              <span key={x.key} className={x === page ? 'on' : ''} />
            ))}
          </span>
        )}
      </h2>
      <Fit key={page.key} parts={sections ? 1 : standingsParts(tn)}>
        {(columns) => (sections ? <ShownBracket tn={tn} s={s} sections={sections} /> : <StandingsTable t={tn} columns={columns} />)}
      </Fit>
    </section>
  );
}

function ShownBracket({ tn, s, sections }: { tn: Tournament; s: ScreenRes; sections: Section[] }) {
  return (
    <Bracket
      t={tn}
      sections={sections}
      brief
      tableName={(x) => s.tables.find((y) => y.id === x)?.name ?? '?'}
      editable={() => false}
      editingId={null}
      setEditing={() => undefined}
      onSave={() => undefined}
    />
  );
}

/** The narrowest the content is taken for: a table of two short names does not get letters as big as the clock's. */
const FIT_WIDTH = 340;

/**
 * As large as the room allows: a short table grows, a big bracket shrinks until all of it is seen.
 * `parts`: the pieces the content can be laid out in (rows, groups, tournaments). They go into as
 * many columns as give the largest letters.
 */
function Fit({ parts, middle, children }: { parts: number; middle?: boolean; children: (columns: number) => ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const a = room.current!;
    const b = inner.current!;
    const fit = () => {
      const [w, h] = [b.offsetWidth, b.offsetHeight];
      // Not above the size of the rest of the page: that follows the screen.
      const most = (parseFloat(getComputedStyle(a).fontSize) * 1.6) / 16;
      const inColumn = (n: number) => Math.ceil(parts / n);
      const scaleWith = (n: number) =>
        Math.min(a.clientWidth / Math.max(FIT_WIDTH, (w / columns) * n), a.clientHeight / ((h / inColumn(columns)) * inColumn(n)), most);
      let best = Math.min(columns, Math.max(1, parts));
      // Only for a good deal more: what is reckoned here is not exact, and it should not go to and fro.
      for (let n = 1; n <= Math.min(parts, 4); n++) if (scaleWith(n) > scaleWith(best) * 1.1) best = n;
      if (best !== columns) setColumns(best);
      const scale = Math.min(a.clientWidth / w, a.clientHeight / h, most);
      const x = Math.max(0, (a.clientWidth - w * scale) / 2);
      const y = middle ? Math.max(0, (a.clientHeight - h * scale) / 2) : 0;
      b.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    };
    const watch = new ResizeObserver(fit);
    watch.observe(a);
    watch.observe(b);
    fit();
    return () => watch.disconnect();
  }, [parts, columns, middle]);
  return (
    <div ref={room} className={middle ? 'tv-fit tv-bare' : 'tv-fit'}>
      <div ref={inner}>{children(columns)}</div>
    </div>
  );
}

const toggleFull = () =>
  (document.fullscreenElement ? document.exitFullscreen() : (document.documentElement.requestFullscreen?.() ?? Promise.resolve())).catch(() => undefined);

/** Keeps the screen from going dark; true for a few seconds after the mouse moved. */
function useScreen(): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const moved = () => {
      setAwake(true);
      clearTimeout(timer);
      timer = setTimeout(() => setAwake(false), 4000);
    };
    moved();
    let lock: WakeLockSentinel | undefined;
    let gone = false;
    // The browser lets it go when the page is hidden: asked again when it is back.
    const keep = async () => {
      if (document.visibilityState !== 'visible') return;
      const got = await navigator.wakeLock?.request('screen').catch(() => undefined);
      if (gone) void got?.release();
      else lock = got;
    };
    void keep();
    const events = ['mousemove', 'touchstart', 'keydown'] as const;
    events.forEach((e) => window.addEventListener(e, moved));
    document.addEventListener('visibilitychange', keep);
    return () => {
      gone = true;
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, moved));
      document.removeEventListener('visibilitychange', keep);
      void lock?.release();
    };
  }, []);
  return awake;
}

/** The side that won the coin toss: what it won, the side, the kick-off, or the choice. */
function Coin({ name, decides = 'choice' }: { name: string; decides?: ScreenRes['now'][number]['decides'] }) {
  const t = useT();
  const label = t(`tn_toss_short_${decides}`, { name });
  return (
    <span className="tv-toss" role="img" aria-label={label} title={label}>
      {' '}
      <Icon name="coin" />
    </span>
  );
}
