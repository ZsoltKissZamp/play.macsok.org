// The forms of a location's setup: name and address, settings, people by email.
import { useState } from 'react';
import type { Settings } from '../../../../shared/types';
import { type Key, useT } from '../../../i18n';
import { Button } from '../../components/controls';

const SETTING_KEYS: Array<keyof Settings> = ['extendWindowMin', 'maxTotalMin', 'offerMin', 'queueTtlMin', 'ballGraceMin', 'confirmMin'];

/** Shown on the inputs; the server checks the same limits. */
const SETTING_LIMITS: Partial<Record<keyof Settings, [number, number]>> = { confirmMin: [2, 30] };

/** A registered user's e-mail, to give them something here. */
export function EmailAdd({ name, label, busy, onAdd }: { name: string; label: string; busy: boolean; onAdd: (email: string) => Promise<unknown> }) {
  const t = useT();
  const [email, setEmail] = useState('');
  return (
    <form
      className="form-row"
      onSubmit={(e) => {
        e.preventDefault();
        void onAdd(email.trim()).then((r) => r && setEmail(''));
      }}
    >
      <label>
        {label}
        <input autoComplete="off" name={name} type="email" value={email} required onChange={(e) => setEmail(e.target.value)} />
      </label>
      <Button kind="primary" disabled={busy}>
        {t('admin_add')}
      </Button>
    </form>
  );
}

export function DetailsForm({ name: n0, address: a0, busy, onSave }: { name: string; address: string; busy: boolean; onSave: (n: string, a: string) => void }) {
  const t = useT();
  const [name, setName] = useState(n0);
  const [address, setAddress] = useState(a0);
  return (
    <form
      className="form-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(name, address);
      }}
    >
      <label>
        {t('admin_name')}
        <input autoComplete="off" name="name" value={name} required minLength={2} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        {t('admin_address')}
        <input autoComplete="off" name="address" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      <Button disabled={busy}>
        {t('save')}
      </Button>
    </form>
  );
}

export function SettingsForm({ settings, busy, onSave }: { settings: Settings; busy: boolean; onSave: (s: Settings) => void }) {
  const t = useT();
  const [s, setS] = useState(settings);
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(s);
      }}
    >
      <div className="settings-grid">
        {SETTING_KEYS.map((k) => (
          <label key={k}>
            {t(`set_${k}` as Key)}
            <input autoComplete="off" name={k}
              type="number"
              min={SETTING_LIMITS[k]?.[0] ?? 0}
              max={SETTING_LIMITS[k]?.[1]}
              value={s[k]}
              onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <Button disabled={busy}>
        {t('save')}
      </Button>
    </form>
  );
}
