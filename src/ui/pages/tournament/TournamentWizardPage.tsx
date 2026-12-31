// The wizard that starts a tournament from the players who are here.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { BarRes, PlayEventRes, PlayEventView, TournamentRes } from '../../../../shared/api';
import { endless, endsLate, estimate, matchMinutes, usualRounds } from '../../../../shared/engine/estimate';
import { settingsFor } from '../../../../shared/engine/sports';
import type { Sport } from '../../../../shared/types';
import { api, serverNow } from '../../../api';
import { useT } from '../../../i18n';
import { BackLink, Button, ErrorBox, Loading, Steps, useSports } from '../../components';
import { Icon } from '../../components/Icon';
import { PageError } from '../../components/NotFound';
import { fmtDateTime, fmtTime, toDay } from '../../lib/format';
import { useAction, usePageTitle, usePoll } from '../../lib/hooks';
import { modeLabel } from '../../tournament/labels';
import { type Choices, dropDraft, readDraft, saveDraft } from './draft';
import { type Change, FEWEST_PLAYERS, firstChoices, type Length, listed, type Plan, planOf, tablesOf, unitsFor, type WizardTable } from './wizard';
import { WizardPlayers } from './WizardPlayers';
import { WizardRules } from './WizardRules';
import { WizardSummary } from './WizardSummary';
import { WizardSystem } from './WizardSystem';

export function TournamentWizardPage() {
  const t = useT();
  const { id = '' } = useParams();
  const ev = usePoll(() => api<PlayEventRes>('GET', `/events/${encodeURIComponent(id)}`), [id], 0);
  const locId = ev.data?.event.locationId;
  // A booking's tournament is played on its table; the booker has no access to the bar's page.
  const cup = !!ev.data?.event.cup;
  const bar = usePoll(() => (locId && !cup ? api<BarRes>('GET', `/bar/${locId}`) : Promise.resolve(null)), [locId, cup], 0);
  usePageTitle(t('tn_new_tournament'), ev.data?.event.name);
  /** Started over: how many times. */
  const [again, setAgain] = useState(0);
  const failed = ev.error ?? bar.error;
  if (failed) return <PageError error={failed} why={t('ev_not_found')} />;
  if (!ev.data || (!bar.data && !cup)) return <Loading />;
  if (!ev.data.event.canManage) return <PageError error="err_forbidden" />;
  const tables = cup ? ev.data.event.tables : bar.data!.location.tables.filter((x) => x.active);
  return <Wizard key={`${id} ${again}`} res={ev.data} tablesAll={tables} onAgain={() => setAgain(again + 1)} />;
}

/** About how long it takes: from what the organizer set, else a guess from the rules and the players. */
function useLength(ev: PlayEventView, choices: Choices, { input, players, formation }: Plan, shown: boolean): Length | null {
  const t = useT();
  const { mode, sport, selected, pairs, tableIds, settings, options } = choices;
  const rounds = choices.rounds ?? usualRounds(mode, unitsFor(players.length, formation));
  const perMatch = choices.perMatch ?? matchMinutes(settings, sport);
  // Only on the step that shows it, and not on every poll or key press in the name.
  const est = useMemo(
    () => (shown ? estimate(input, rounds) : null),
    // oxlint-disable-next-line react/exhaustive-deps -- `input` is made of these at every drawing
    [shown, rounds, mode, formation, selected, pairs, tableIds, settings, options],
  );
  if (!est) return null;
  const total = est.turns * perMatch;
  const end = endsLate(total, ev, serverNow());
  const until = end && toDay(ev.endsAt, ev.tz) === toDay(end, ev.tz) ? fmtTime(t, ev.endsAt, ev.tz) : fmtDateTime(t, ev.endsAt, ev.tz);
  return { matches: est.matches, total, perMatch, rounds, endless: endless(input), late: end ? { end: fmtTime(t, end, ev.tz), until } : null };
}

/**
 * Who plays, then a summary of what it starts with: enough for the usual tournament. "Change" leads
 * through all of it: the system, the tables and the rules.
 */
function Wizard({ res, tablesAll, onAgain }: { res: PlayEventRes; tablesAll: WizardTable[]; onAgain: () => void }) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  const ev = res.event;
  const people = listed(ev);
  const sportList = useSports().ids;
  /** Left half-done in this browser: goes on from there. */
  const [draft] = useState(() => readDraft(ev.id));
  const [resumed, setResumed] = useState(!!draft);
  const [choices, setChoices] = useState(() => firstChoices(ev, tablesAll, sportList, draft));
  const change: Change = (patch) => setChoices((now) => ({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) }));
  /** Kept here, not on its step: it waits for its pair while another step is looked at. */
  const [pickFirst, setPickFirst] = useState<string | null>(null);
  /** All the steps, not only the summary. */
  const [full, setFull] = useState(draft?.full ?? false);
  const [step, setStep] = useState(draft?.step ?? 0);
  /** The steps one could not go on from: what is wrong shows there. */
  const [tried, setTried] = useState<number[]>([]);
  const top = useRef<HTMLHeadingElement>(null);

  // Kept as it is changed; what is only looked at is not worth going back to.
  const written = JSON.stringify(choices);
  const untouched = useRef(draft ? null : written);
  const started = useRef(false);
  const wasHere = people.filter((p) => p.checkedIn).map((p) => p.userId).join();
  useEffect(() => {
    if (started.current) return;
    if (written === untouched.current) dropDraft(ev.id);
    else saveDraft(ev.id, { ...(JSON.parse(written) as Choices), here: wasHere ? wasHere.split(',') : [], full, step });
  }, [ev.id, written, wasHere, full, step]);

  const plan = planOf(choices, ev, modeLabel(t, choices.mode));
  const { problem } = plan;
  const steps = full ? (['players', 'system', 'rules'] as const) : (['players', 'summary'] as const);
  const view = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;
  const length = useLength(ev, choices, plan, last);

  const chooseSport = (sport: Sport) => {
    if (sport !== choices.sport) change({ sport, tableIds: tablesOf(ev, tablesAll, sport), settings: settingsFor(sport), perMatch: null });
  };
  const start = () => {
    // Until the tournament's page is drawn the button is still here: a second tap is not a second tournament.
    if (started.current) return;
    const { name, mode, formation, pairs, tableIds, settings, options } = plan.input;
    return act
      .run(() =>
        api<TournamentRes>('POST', `/events/${ev.id}/tournaments`, { name, mode, formation, playerIds: choices.selected, pairs, tableIds, settings, options, toss: choices.toss }),
      )
      .then((r) => {
        if (!r) return;
        started.current = true;
        dropDraft(ev.id);
        nav(`/e/${ev.id}/t/${r.tournament.id}`);
      });
  };

  // The steps: who plays, how, and on what with what rules. One goes on only over good ones.
  const titleOf = { players: t('tn_step_players'), summary: t('tn_step_summary'), system: t('tn_step_system'), rules: t(ev.cup ? 'tn_wiz_rules' : 'tn_step_rules') };
  const problemOf = {
    players: plan.players.length < FEWEST_PLAYERS ? { key: 'err_min_players' as const, params: { n: FEWEST_PLAYERS } } : null,
    system: problem && problem.key !== 'err_no_table' ? problem : null,
    summary: problem,
    rules: problem,
  };
  const problems = steps.map((x) => problemOf[x]);
  const go = (i: number) => {
    const first = problems.findIndex((x, k) => k < i && x);
    const to = first < 0 ? i : first;
    if (first >= 0) setTried((x) => [...new Set([...x, first])]);
    if (to === step) return;
    show(to);
  };
  const show = (to: number) => {
    setResumed(false);
    setStep(to);
    // After the new step is drawn: from its top.
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  const showAll = () => {
    setFull(true);
    show(1);
  };
  const shown = tried.includes(step) || last ? problems[step] : null;

  return (
    <div className="stack">
      <BackLink to={`/e/${ev.id}`} />
      <div>
        <p className="muted small">
          <Link className="link-line" to={`/e/${ev.id}`}>{ev.name}</Link>
        </p>
        <h1>{t('tn_new_tournament')}</h1>
      </div>
      <Steps titles={steps.map((x) => titleOf[x])} step={step} bad={(i) => tried.includes(i) && !!problems[i]} onGo={go} />
      <h2 ref={top} tabIndex={-1} className="step-title">
        {titleOf[view]}
      </h2>
      {resumed && (
        <div className="alert alert-ok row between" role="status">
          <span>{t('tn_draft_on')}</span>
          <Button
            type="button"
            size="dense"
            onClick={() => {
              started.current = true; // not saved again on the way out
              dropDraft(ev.id);
              onAgain();
            }}
          >
            {t('tn_draft_drop')}
          </Button>
        </div>
      )}

      {view === 'players' && (
        <WizardPlayers
          people={people}
          players={plan.players}
          isCup={!!ev.cup}
          sports={sportList.filter((x) => tablesAll.some((y) => y.sport === x))}
          choices={choices}
          change={change}
          onSport={chooseSport}
        />
      )}
      {view === 'summary' && <WizardSummary plan={plan} choices={choices} tablesAll={tablesAll} length={length} onChange={showAll} />}
      {view === 'system' && <WizardSystem plan={plan} choices={choices} change={change} pickFirst={pickFirst} setPickFirst={setPickFirst} />}
      {view === 'rules' && <WizardRules ev={ev} plan={plan} choices={choices} tablesAll={tablesAll} length={length} change={change} />}

      {shown && (
        <div className="alert alert-warn" role="alert">
          {t(shown.key, shown.params)}
        </div>
      )}
      <ErrorBox error={act.error} params={act.params} />
      {/* On a phone it stays at the bottom: the way on is in reach from anywhere on a long step. */}
      <div className="row wizard-bar">
        {step > 0 && (
          <Button type="button" onClick={() => go(step - 1)}>
            <Icon name="back" /> {t('back')}
          </Button>
        )}
        {/* Keyed: a double tap on "Next" must not land on "Start". */}
        {!last ? (
          <Button key="next" type="button" kind="primary" onClick={() => go(step + 1)}>
            {t('ev_next')} <Icon name="forward" />
          </Button>
        ) : (
          <Button key="start" type="button" kind="primary" disabled={!!problem || act.busy} onClick={start}>
            <Icon name="play" /> {t('tn_start_tournament')}
          </Button>
        )}
        <Button kind="ghost" className="wizard-cancel" to={`/e/${ev.id}`}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
