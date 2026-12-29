// The profile's on/off settings: a card of checkboxes, each saved at once (PATCH /api/me).
import { useState } from 'react';
import type { MeRes } from '../../../shared/api';
import { api } from '../../api';
import { useT, type Key } from '../../i18n';
import { useAction, useMe } from '../lib/hooks';
import { Card, ErrorBox } from './basics';
import { Icon } from './Icon';

/** The user's settings that are a plain on or off, by their name in /api/me. */
export type MeSwitch = 'ranking' | 'rankingShown' | 'mailOn';

export function MeSwitches({ title, items }: { title: Key; items: Array<{ name: MeSwitch; label: Key; text: Key }> }) {
  const t = useT();
  const me = useMe();
  const act = useAction();
  const [saved, setSaved] = useState<MeSwitch | null>(null);
  const user = me?.user;
  if (!user) return null;
  return (
    <Card>
      <h2>{t(title)}</h2>
      <ul className="list">
        {items.map(({ name, label, text }) => (
          <li key={name}>
            <label className="check">
              <input
                name={name}
                type="checkbox"
                checked={user[name]}
                disabled={act.busy}
                onChange={(e) => {
                  const on = e.target.checked;
                  setSaved(null);
                  void act.run(() => api<MeRes>('PATCH', '/me', { [name]: on })).then((r) => r && setSaved(name));
                }}
              />
              <b>{t(label)}</b>
            </label>
            {/* Saved at the tap, there is no button for it: said so. */}
            <span className="small switch-saved" role="status">
              {saved === name && (
                <>
                  <Icon name="check" /> {t('profile_saved')}
                </>
              )}
            </span>
            <p className="muted small">{t(text)}</p>
          </li>
        ))}
      </ul>
      <ErrorBox error={act.error} />
    </Card>
  );
}
