// The three steps of the organizer's form: their fields (the state and the way between them: EventFormPage).
import type { ReactNode } from 'react';
import type { BarRes } from '../../../../shared/api';
import { EVENT_CAPACITY, type EventField, isMultiDay, OPEN_END_MS } from '../../../../shared/events/eventForm';
import { modelsToChoose } from '../../../../shared/events/tableChoice';
import { countsInStats, rankingListOf, statsOptional } from '../../../../shared/events/statistics';
import { EVENT_MODES, EVENT_TYPES, type EventAccess, type EventMode, type EventType, TEAM_FORMS, type TeamForm } from '../../../../shared/types';
import { useT } from '../../../i18n';
import { Button, Card } from '../../components';
import { fromInput, otherClock, zoneName } from '../../lib/format';
import { evTypeKey, modeKey, teamKey } from './common';
import { useMe } from '../../lib/hooks';
import type { Form, mistakesIn } from './eventFields';

export interface StepProps {
  f: Form;
  set: <K extends keyof Form>(k: K, v: Form[K]) => void;
  /** What a field with a mistake to show gets, and the mistake itself. */
  bad: (k: EventField) => object;
  msg: (k: EventField) => ReactNode;
  errors: ReturnType<typeof mistakesIn>;
  loc: BarRes['location'];
}

/** Where the matches of such an event count, and whether they do where that is the organizer's choice. */
function InStats({ f, set }: Pick<StepProps, 'f' | 'set'>) {
  const t = useT();
  const counts = { type: f.type, inStats: f.inStats };
  const list = rankingListOf(counts);
  return (
    <>
      {statsOptional(f.type) && (
        <label className="check">
          <input name="inStats" type="checkbox" checked={f.inStats !== false} onChange={(e) => set('inStats', e.target.checked)} />
          {t('ev_in_stats')}
        </label>
      )}
      <p className="muted small">{list ? t('ev_stats_ranking', { type: t(evTypeKey(list)) }) : t(countsInStats(counts) ? 'ev_stats_own' : 'ev_no_stats')}</p>
    </>
  );
}

export function BasicsStep({ f, set, bad, msg }: StepProps) {
  const t = useT();
  const admin = useMe()?.user?.role === 'admin';
  // A league round is the admins' to make; one that is there keeps its type.
  const types = EVENT_TYPES.filter((x) => x !== 'league' || admin || f.type === 'league');
  return (
    <Card>
      <div className="form-row form-row-top">
        <label>
          {t('ev_type')}
          <select name="type" value={f.type} onChange={(e) => set('type', e.target.value as EventType)}>
            {types.map((x) => (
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
      <InStats f={f} set={set} />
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
  );
}

/** `onStart`: the start moves the end along; `children`: what is wrong with the tables. */
export function WhenStep({ f, set, bad, msg, errors, loc, tables, onStart, children }: StepProps & {
  tables: StepProps['loc']['tables'];
  onStart: (v: string) => void;
  children: ReactNode;
}) {
  const t = useT();
  const models = modelsToChoose(tables.filter((x) => f.tableIds.includes(x.id)));
  return (
    <>
      <Card>
        {otherClock(loc.tz, Date.now()) && <p className="alert alert-warn">{t('hours_tz', { tz: zoneName(loc.tz) })}</p>}
        <div className="form-row form-row-top">
          <label>
            {t('ev_starts')}
            <input autoComplete="off" name="startsAt" {...bad('startsAt')} type="datetime-local" value={f.startsAt} onChange={(e) => onStart(e.target.value)} />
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
        {models.length > 0 && (
          <>
            <label className="check">
              <input name="tableChoice" type="checkbox" checked={!!f.tableChoice} onChange={(e) => set('tableChoice', e.target.checked)} />
              {t('ev_table_choice')}
            </label>
            <p className="muted small">{t('ev_table_choice_hint', { types: models.join(' / ') })}</p>
          </>
        )}
        {!errors.endsAt && isMultiDay(fromInput(f.startsAt, loc.tz), fromInput(f.endsAt, loc.tz)) && <p className="alert alert-warn">{t('ev_multi_hint')}</p>}
        {children}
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
  );
}

export function SignupStep({ f, set, bad, msg, loc }: StepProps) {
  const t = useT();
  return (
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
  );
}
