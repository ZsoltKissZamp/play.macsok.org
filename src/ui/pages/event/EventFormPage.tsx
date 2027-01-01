// The organizer's form, in steps: a new event (the lists' "New event"), or changing one (a tab of the event's page).
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BarRes, PlayEventRes, PlayEventView } from '../../../../shared/api';
import { checkEventForm, EVENT_CAPACITY, type EventField, eventMaxMs, isMultiDay, OPEN_END_MS } from '../../../../shared/events/eventForm';
import {
  EVENT_MODES,
  EVENT_TYPES,
  type EventAccess,
  type EventMode,
  type EventType,
  TEAM_FORMS,
  type TeamForm,
} from '../../../../shared/types';
import { api } from '../../../api';
import { type Key, useT } from '../../../i18n';
import { Button, Card, ErrorBox, Loading, Steps } from '../../components';
import { fromInput, otherClock, toDay, toInput, type Zone, zoneName } from '../../lib/format';
import { draftStore } from '../../lib/draftStore';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { evTypeKey, fmtSpan, modeKey, teamKey } from './common';
import { useSaveEvent } from './saveEvent';
import { DraftNote } from '../../components/DraftNote';
import { Icon } from '../../components/Icon';

interface Form {
  type: EventType;
  name: string;
  description: string;
  prizes: string;
  fee: string;
  startsAt: string;
  endsAt: string;
  registrationEndsAt: string;
  /** Missing from a draft kept before this field existed. */
  lateSignup?: boolean;
  tableIds: string[];
  setupMin: number;
  capacity: string;
  teamForm: TeamForm;
  mode: EventMode | '';
  access: EventAccess;
}

/** New events not created yet, by who makes them and where. */
const drafts = draftStore<{ form: Form; step: number }>('play_event_', 1);

function newForm(tz: Zone): Form {
  return {
    type: 'tournament',
    name: '',
    description: '',
    prizes: '',
    fee: '',
    startsAt: `${toDay(Date.now() + 7 * 24 * 60 * 60_000, tz)}T19:00`,
    // None: it lasts until it is closed (at most OPEN_END_MS).
    endsAt: '',
    registrationEndsAt: '',
    tableIds: [],
    setupMin: 30,
    capacity: '',
    teamForm: 'single',
    mode: '',
    access: 'open',
  };
}

function formOf(ev: PlayEventView): Form {
  return {
    type: ev.type,
    name: ev.name,
    description: ev.description,
    prizes: ev.prizes,
    fee: ev.fee,
    startsAt: toInput(ev.startsAt, ev.tz),
    endsAt: ev.endOpen ? '' : toInput(ev.endsAt, ev.tz),
    // The default (the start; with no end, until it is closed) is an empty field.
    registrationEndsAt: ev.registrationEndsAt === (ev.endOpen ? ev.endsAt : ev.startsAt) ? '' : toInput(ev.registrationEndsAt, ev.tz),
    lateSignup: ev.lateSignup,
    tableIds: ev.tables.map((x) => x.id),
    setupMin: ev.setupMin,
    capacity: ev.capacity === null ? '' : String(ev.capacity),
    teamForm: ev.teamForm,
    mode: ev.mode ?? '',
    access: ev.access,
  };
}

/** Changing an event: a tab of its page. `onSaved`: with the event as it is now. */
export function EditEventForm({ event, onSaved }: { event: PlayEventView; onSaved: (r: PlayEventRes) => void }) {
  const bar = usePoll(() => api<BarRes>('GET', `/bar/${event.locationId}`), [event.locationId], 0);
  if (bar.error) return <ErrorBox error={bar.error} />;
  if (!bar.data) return <Loading />;
  return <EventForm locationId={event.locationId} bar={bar.data} event={event} onSaved={onSaved} />;
}

/** A new event's form (the lists' "New event"). */
export function NewEventForm({ locationId }: { locationId: string }) {
  const bar = usePoll(() => api<BarRes>('GET', `/bar/${locationId}`), [locationId], 0);
  const userId = useMe()?.user?.id;
  /** Started over: how many times. */
  const [again, setAgain] = useState(0);
  if (bar.error) return <ErrorBox error={bar.error} />;
  if (!bar.data) return <Loading />;
  return <EventForm key={again} locationId={locationId} bar={bar.data} draftKey={`${userId}_${locationId}`} onAgain={() => setAgain(again + 1)} />;
}

/** The form's steps, and the checked fields on each. */
const EVENT_STEPS: Array<{ title: Key; fields: EventField[] }> = [
  { title: 'ev_step_basics', fields: ['name'] },
  { title: 'ev_step_when', fields: ['startsAt', 'endsAt', 'registrationEndsAt'] },
  { title: 'ev_step_signup', fields: ['capacity'] },
];

/** Always a part of a page with its own title. `onSaved`: instead of going to the event's page. */
function EventForm({
  locationId,
  bar,
  event,
  onSaved,
  draftKey,
  onAgain,
}: {
  locationId: string;
  bar: BarRes;
  event?: PlayEventView;
  onSaved?: (r: PlayEventRes) => void;
  /** A new event's: where it is kept until it is created. */
  draftKey?: string;
  onAgain?: () => void;
}) {
  const t = useT();
  const nav = useNavigate();
  const act = useAction();
  /** Left half-done in this browser: goes on from there. */
  const [draft] = useState(() => (draftKey ? drafts.read(draftKey) : null));
  const [resumed, setResumed] = useState(!!draft);
  const [f, setF] = useState<Form>(() => (event ? formOf(event) : (draft?.form ?? newForm(bar.location.tz))));
  // What the form was filled from: if the event was changed since, the server does not save over it.
  const [editedAt, setEditedAt] = useState(event?.editedAt);
  const [step, setStep] = useState(draft?.step ?? 0);
  // The steps left (or saved) once: all their mistakes show.
  const [tried, setTried] = useState<number[]>([]);
  const top = useRef<HTMLHeadingElement>(null);
  // Kept as it is changed; what is only looked at is not worth going back to.
  const written = JSON.stringify(f);
  const untouched = useRef(draft ? null : written);
  /** Created, or started over: not kept any more. */
  const done = useRef(false);
  useEffect(() => {
    if (!draftKey || done.current) return;
    if (written === untouched.current) drafts.drop(draftKey);
    else drafts.save(draftKey, { form: JSON.parse(written) as Form, step });
  }, [draftKey, written, step]);
  const dropDraft = () => {
    done.current = true;
    if (draftKey) drafts.drop(draftKey);
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const loc = bar.location;
  const tables = loc.tables.filter((x) => x.active);
  const fill = (ev: PlayEventView) => {
    setF(formOf(ev));
    setEditedAt(ev.editedAt);
  };
  const saveEvent = useSaveEvent(act);
  const saved = (r: PlayEventRes) => {
    dropDraft();
    fill(r.event); // the form stays in the page, out of sight
    if (onSaved) onSaved(r);
    else nav(`/e/${r.event.id}`);
  };
  const save = (overwrite = false) => {
    const body = {
      locationId,
      type: f.type,
      name: f.name,
      description: f.description,
      prizes: f.prizes,
      fee: f.fee,
      startsAt: fromInput(f.startsAt, loc.tz),
      endsAt: f.endsAt ? fromInput(f.endsAt, loc.tz) : null,
      registrationEndsAt: f.registrationEndsAt ? fromInput(f.registrationEndsAt, loc.tz) : null,
      lateSignup: !!f.lateSignup,
      tableIds: f.tableIds.filter((x) => tables.some((y) => y.id === x)), // not one switched off since
      setupMin: f.setupMin,
      capacity: f.capacity ? Number(f.capacity) : null,
      teamForm: f.teamForm,
      mode: f.mode || null,
      access: f.access,
      editedAt: overwrite ? undefined : editedAt,
    };
    if (event) void saveEvent(event, body, t('save'), saved);
    else void act.run(() => api<PlayEventRes>('POST', '/events', body)).then((r) => r && saved(r));
  };

  /** Another organizer's changes instead of what is typed here. */
  const loadFresh = (id: string) =>
    act.run(() => api<PlayEventRes>('GET', `/events/${id}`)).then((r) => r && fill(r.event));

  const errors = checkEventForm(
    {
      name: f.name,
      startsAt: fromInput(f.startsAt, loc.tz),
      endsAt: f.endsAt ? fromInput(f.endsAt, loc.tz) : null,
      registrationEndsAt: f.registrationEndsAt ? fromInput(f.registrationEndsAt, loc.tz) : null,
      capacity: f.capacity ? Number(f.capacity) : null,
    },
    !!loc.public,
    event ? undefined : Date.now(),
  );
  const stepBad = (i: number) => EVENT_STEPS[i].fields.some((k) => errors[k]);
  /** A mistake shows once its step was left, or (but for the name) as soon as it is made. */
  const shown = (k: EventField) =>
    errors[k] && (tried.some((i) => EVENT_STEPS[i].fields.includes(k)) || (k !== 'name' && f[k] !== '')) ? errors[k] : undefined;
  const msg = (k: EventField) => {
    const e = shown(k);
    return e && (
      <span className="field-err" id={`err-${k}`} role="alert">
        {t(e)}
      </span>
    );
  };
  const bad = (k: EventField) => (shown(k) ? { 'aria-invalid': true as const, 'aria-describedby': `err-${k}` } : {});
  /** Moving the start moves the end along: the event stays as long as it was. */
  const setStart = (v: string) =>
    setF((x) => {
      const long = fromInput(x.endsAt, loc.tz) - fromInput(x.startsAt, loc.tz);
      const from = fromInput(v, loc.tz);
      return { ...x, startsAt: v, endsAt: Number.isFinite(from) && long > 0 && long <= eventMaxMs(!!loc.public) ? toInput(from + long, loc.tz) : x.endsAt };
    });
  const go = (i: number) => {
    setResumed(false);
    setStep(i);
    // After the new step is drawn: from its top.
    requestAnimationFrame(() => {
      top.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    });
  };
  /** To a later step only over good ones: else to the first mistake, shown. */
  const goTo = (i: number, then?: () => void) => {
    const upTo = then ? EVENT_STEPS.length : i;
    const first = EVENT_STEPS.findIndex((_, n) => n < upTo && stepBad(n));
    if (first < 0) {
      if (then) then();
      else go(i);
      return;
    }
    setTried((x) => [...new Set([...x, first])]);
    if (first !== step) setStep(first);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.ev-form [aria-invalid="true"]')?.focus());
  };
  const last = step === EVENT_STEPS.length - 1;
  // The tables are taken: that is on the second step.
  useEffect(() => {
    if (act.error === 'err_event_table_taken') setStep(1);
  }, [act.error]);

  return (
    <form
      className="stack narrow ev-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (last) goTo(step, save);
        else goTo(step + 1);
      }}
    >
      <p className="muted small">{loc.name}</p>
      <Steps titles={EVENT_STEPS.map((x) => t(x.title))} step={step} bad={(i) => tried.includes(i) && stepBad(i)} onGo={(i) => (i <= step ? go(i) : goTo(i))} />
      <h2 ref={top} tabIndex={-1} className="step-title">
        {t(EVENT_STEPS[step].title)}
      </h2>
      {resumed && (
        <DraftNote
          onDrop={() => {
            dropDraft();
            onAgain?.();
          }}
        />
      )}
      {step > 0 && (
        <p className="muted small">
          <b>{f.name}</b>
          {step > 1 && ` · ${fmtSpan(t, loc.tz, fromInput(f.startsAt, loc.tz), fromInput(f.endsAt, loc.tz), !f.endsAt)}`}
        </p>
      )}
      {step === 0 && (
        <>
          <Card>
            <div className="form-row">
              <label>
                {t('ev_type')}
                <select name="type" value={f.type} onChange={(e) => set('type', e.target.value as EventType)}>
                  {EVENT_TYPES.map((x) => (
                    <option key={x} value={x}>
                      {t(evTypeKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grow">
                {t('ev_name')}
                <input autoComplete="off" name="name" {...bad('name')} value={f.name} maxLength={100} onChange={(e) => set('name', e.target.value)} />
                {msg('name')}
              </label>
            </div>
            <label>
              {t('ev_description')}
              <textarea autoComplete="off" name="description" rows={4} maxLength={4000} value={f.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <label>
              {t('ev_prizes')}
              <textarea autoComplete="off" name="prizes" rows={2} maxLength={1000} value={f.prizes} onChange={(e) => set('prizes', e.target.value)} />
            </label>
            <label>
              {t('ev_fee')}
              <input autoComplete="off" name="fee" value={f.fee} maxLength={200} onChange={(e) => set('fee', e.target.value)} />
            </label>
          </Card>
        </>
      )}
      {step === 1 && (
        <>
          <Card>
            {otherClock(loc.tz, Date.now()) && <p className="alert alert-warn">{t('hours_tz', { tz: zoneName(loc.tz) })}</p>}
            <div className="form-row form-row-top">
              <label>
                {t('ev_starts')}
                <input autoComplete="off" name="startsAt" {...bad('startsAt')} type="datetime-local" value={f.startsAt} onChange={(e) => setStart(e.target.value)} />
                {msg('startsAt')}
              </label>
              <label>
                {t('ev_ends')}
                <input autoComplete="off" name="endsAt" {...bad('endsAt')} type="datetime-local" value={f.endsAt} onChange={(e) => set('endsAt', e.target.value)} />
                {msg('endsAt')}
                {f.endsAt ? (
                  <Button type="button" kind="ghost" size="dense" className="self-start" onClick={() => set('endsAt', '')}>
                    {t('ev_ends_none')}
                  </Button>
                ) : (
                  <span className="muted small">{t('ev_ends_hint', { hours: OPEN_END_MS / 3_600_000 })}</span>
                )}
              </label>
            </div>
            <label>
              {t('ev_reg_until')}
              <input autoComplete="off" name="registrationEndsAt" {...bad('registrationEndsAt')} type="datetime-local" value={f.registrationEndsAt} onChange={(e) => set('registrationEndsAt', e.target.value)} />
              {msg('registrationEndsAt')}
              <span className="muted small">{t(f.endsAt ? 'ev_reg_until_hint' : 'ev_reg_until_hint_open')}</span>
            </label>
            {/* With neither time given, signing up is open to the end anyway. */}
            {(f.registrationEndsAt || f.endsAt) && (
              <label className="check">
                <input name="lateSignup" type="checkbox" checked={!!f.lateSignup} onChange={(e) => set('lateSignup', e.target.checked)} />
                {t('ev_reg_late')}
              </label>
            )}
          </Card>
          <Card>
            <h3>{t('ev_tables')}</h3>
            <p className="muted small">{t('ev_tables_hint')}</p>
            <div className="row">
              {tables.map((x) => (
                <label key={x.id} className="check">
                  <input name="tableIds"
                    type="checkbox"
                    checked={f.tableIds.includes(x.id)}
                    onChange={(e) => set('tableIds', e.target.checked ? [...f.tableIds, x.id] : f.tableIds.filter((y) => y !== x.id))}
                  />
                  {x.name}
                </label>
              ))}
            </div>
            {!errors.endsAt && isMultiDay(fromInput(f.startsAt, loc.tz), fromInput(f.endsAt, loc.tz)) && <p className="alert alert-warn">{t('ev_multi_hint')}</p>}
            {act.error === 'err_event_table_taken' && <ErrorBox error={act.error} params={act.params} />}
            <label>
              {t('ev_setup')}
              <select name="setupMin" value={f.setupMin} onChange={(e) => set('setupMin', Number(e.target.value))}>
                {[0, 15, 30, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {t('min', { n: m })}
                  </option>
                ))}
              </select>
            </label>
          </Card>
        </>
      )}
      {step === 2 && (
        <>
          <Card>
            <div className="form-row form-row-top">
              <label>
                {t('ev_team_form')}
                <select name="teamForm" value={f.teamForm} onChange={(e) => set('teamForm', e.target.value as TeamForm)}>
                  {TEAM_FORMS.map((x) => (
                    <option key={x} value={x}>
                      {t(teamKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('ev_mode')}
                <select name="mode" value={f.mode} onChange={(e) => set('mode', e.target.value as EventMode | '')}>
                  <option value="">{t('ev_mode_none')}</option>
                  {EVENT_MODES.map((x) => (
                    <option key={x} value={x}>
                      {t(modeKey(x))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('ev_capacity')}
                <input autoComplete="off" name="capacity" {...bad('capacity')} type="number" min={EVENT_CAPACITY.min} max={EVENT_CAPACITY.max} placeholder={t('ev_capacity_none')} value={f.capacity} onChange={(e) => set('capacity', e.target.value)} />
                {msg('capacity')}
              </label>
            </div>
            <label>
              {t('ev_access')}
              <select name="access" value={loc.public ? f.access : 'invite'} disabled={!loc.public} onChange={(e) => set('access', e.target.value as EventAccess)}>
                <option value="open">{t('ev_access_open')}</option>
                <option value="invite">{t('ev_access_invite')}</option>
              </select>
              {!loc.public && <span className="muted small">{t('ev_access_hidden_loc')}</span>}
            </label>
          </Card>
        </>
      )}
      {act.error !== 'err_event_table_taken' && <ErrorBox error={act.error} params={act.params} />}
      {event && act.error === 'err_event_changed' && (
        <div className="row">
          <Button type="button" disabled={act.busy} onClick={() => void loadFresh(event.id)}>
            {t('ev_load_fresh')}
          </Button>
          <Button type="button" kind="danger" disabled={act.busy} onClick={() => goTo(step, () => save(true))}>
            {t('overwrite')}
          </Button>
        </div>
      )}
      <div className="row">
        {step > 0 && (
          <Button type="button" onClick={() => go(step - 1)}>
            <Icon name="back" /> {t('back')}
          </Button>
        )}
        {/* Keyed: a double tap on "Next" must not land on "Create". */}
        {!last && (
          <Button key="next" kind={event ? undefined : 'primary'}>
            {t('ev_next')} <Icon name="forward" />
          </Button>
        )}
        {(last || event) && (
          <Button key="save" type="button" kind="primary" disabled={act.busy} onClick={() => goTo(step, save)}>
            {event ? t('save') : t('ev_create')}
          </Button>
        )}
      </div>
      {!event && last && <p className="muted small">{t('ev_create_hint')}</p>}
    </form>
  );
}
