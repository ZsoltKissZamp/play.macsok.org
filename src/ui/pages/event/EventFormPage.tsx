// The organizer's form, in steps: a new event (the lists' "New event"), or changing one (a tab of the event's page).
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { BarRes, PlayEventRes, PlayEventView } from '../../../../shared/api';
import type { EventField } from '../../../../shared/events/eventForm';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Button, ErrorBox, Loading, Steps } from '../../components';
import { fromInput } from '../../lib/format';
import { draftStore } from '../../lib/draftStore';
import { useAction, useMe, usePoll } from '../../lib/hooks';
import { fmtSpan } from './common';
import { EVENT_STEPS, fieldsToSend, type Form, formOf, mistakesIn, newForm, withStart } from './eventFields';
import { BasicsStep, SignupStep, type StepProps, WhenStep } from './EventFormSteps';
import { useSaveEvent } from './saveEvent';
import { DraftNote } from '../../components/DraftNote';
import { Icon } from '../../components/Icon';

/** New events not created yet, by who makes them and where. */
const drafts = draftStore<{ form: Form; step: number }>('play_event_', 1);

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
    const body = { locationId, ...fieldsToSend(f, loc.tz, tables.map((x) => x.id)), editedAt: overwrite ? undefined : editedAt };
    if (event) void saveEvent(event, body, t('save'), saved);
    else void act.run(() => api<PlayEventRes>('POST', '/events', body)).then((r) => r && saved(r));
  };

  /** Another organizer's changes instead of what is typed here. */
  const loadFresh = (id: string) =>
    act.run(() => api<PlayEventRes>('GET', `/events/${id}`)).then((r) => r && fill(r.event));

  const errors = mistakesIn(f, loc.tz, !!loc.public, event ? undefined : Date.now());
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
  const fields: StepProps = { f, set, bad, msg, loc, errors };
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
      {step === 0 && <BasicsStep {...fields} />}
      {step === 1 && (
        <WhenStep {...fields} tables={tables} onStart={(v) => setF((x) => withStart(x, v, loc.tz, !!loc.public))}>
          {act.error === 'err_event_table_taken' && <ErrorBox error={act.error} params={act.params} />}
        </WhenStep>
      )}
      {step === 2 && <SignupStep {...fields} />}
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
