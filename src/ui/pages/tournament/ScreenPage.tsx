// The event on a TV or projector (/e/:id/tv): who plays where, who is next, how the tournaments
// stand. Nothing to press: it follows the event by itself, whoever the browser is logged in as.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { ScreenRes } from '../../../../shared/api';
import { modeById } from '../../../../shared/engine/modes';
import type { Tournament } from '../../../../shared/engine/types';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Loading, Qr } from '../../components';
import { PageError } from '../../components/NotFound';
import { fmtTime } from '../../lib/format';
import { useNow, usePageTitle, usePoll } from '../../lib/hooks';
import { Bracket, StandingsTable } from '../../tournament';
import { eventLink, fmtSpan, PastLogin, Podium } from '../event';
import { Icon } from '../../components/Icon';

/** How long each tournament is shown when there are several. */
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
        {x.tournamentName && <small>{x.tournamentName}</small>}
      </span>
    </li>
  );
  return (
    <div className={awake ? 'tv' : 'tv tv-still'}>
      <header>
        <h1>{s.name}</h1>
        <span className="tv-controls">
          <button type="button" className="btn btn-sm" onClick={() => void toggleFull()}>
            {t('tv_full')}
          </button>
          <Link className="btn btn-sm" to={`/e/${encodeURIComponent(id)}${invite ? `?i=${encodeURIComponent(invite)}` : ''}`}>
            {t('close')}
          </Link>
        </span>
        {res.error && <span className="tv-offline"><Icon name="warn" /> {t('err_network')}</span>}
        <span className="tv-clock">{fmtTime(t, now)}</span>
      </header>
      {playing ? (
        <div className="tv-cols">
          <section className={s.now.length > 4 ? 'tv-left tv-many' : 'tv-left'}>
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
        <div className="tv-middle">
          {s.tournaments.map((x) => (
            <section key={x.id}>
              <h2>{x.name}</h2>
              <Podium podium={s.podiums[x.id] ?? []} />
            </section>
          ))}
        </div>
      ) : (
        <div className="tv-middle">
          <p className="tv-when">{fmtSpan(t, s.startsAt, s.endsAt, s.endOpen)}</p>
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

/** The running tournaments' standings or brackets, one after the other. */
function Standings({ s }: { s: ScreenRes }) {
  const list = s.tournaments.filter((x) => x.status === 'running');
  const [turn, setTurn] = useState(0);
  const several = list.length > 1;
  useEffect(() => {
    if (!several) return;
    const timer = setInterval(() => setTurn((x) => x + 1), TURN_MS);
    return () => clearInterval(timer);
  }, [several]);
  const tn = list[turn % list.length];
  if (!tn) return null;
  return (
    <section className="tv-right">
      <h2>
        {tn.name}
        {several && (
          <span className="tv-dots" aria-hidden>
            {list.map((x) => (
              <span key={x.id} className={x === tn ? 'on' : ''} />
            ))}
          </span>
        )}
      </h2>
      <Fit key={tn.id}>{modeById(tn.mode).bracket ? <ShownBracket tn={tn} s={s} /> : <StandingsTable t={tn} />}</Fit>
    </section>
  );
}

function ShownBracket({ tn, s }: { tn: Tournament; s: ScreenRes }) {
  return (
    <Bracket
      t={tn}
      tableName={(x) => s.tables.find((y) => y.id === x)?.name ?? '?'}
      editable={() => false}
      editingId={null}
      setEditing={() => undefined}
      onSave={() => undefined}
    />
  );
}

/** As large as the room allows: a short table grows, a big bracket shrinks until all of it is seen. */
function Fit({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const a = room.current!;
    const b = inner.current!;
    const fit = () => {
      const scale = Math.min(a.clientWidth / b.offsetWidth, a.clientHeight / b.offsetHeight, 3);
      b.style.transform = `scale(${scale})`;
    };
    const watch = new ResizeObserver(fit);
    watch.observe(a);
    watch.observe(b);
    fit();
    return () => watch.disconnect();
  }, []);
  return (
    <div ref={room} className="tv-fit">
      <div ref={inner}>{children}</div>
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
