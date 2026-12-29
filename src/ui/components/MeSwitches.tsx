// The profile's on/off settings: a card of switches, each saved at once (PATCH /api/me).
import type { MeRes } from '../../../shared/api';
import { api } from '../../api';
import { useT, type Key } from '../../i18n';
import { useAction, useMe } from '../lib/hooks';
import { Card, ErrorBox } from './basics';
import { Switch } from './controls';
import { toast } from './Toast';

/** The user's settings that are a plain on or off, by their name in /api/me. */
export type MeSwitch = 'ranking' | 'rankingShown' | 'mailOn';

export function MeSwitches({ title, items }: { title: Key; items: Array<{ name: MeSwitch; label: Key; text: Key }> }) {
  const t = useT();
  const me = useMe();
  const act = useAction();
  const user = me?.user;
  if (!user) return null;
  return (
    <Card>
      <h2>{t(title)}</h2>
      <ul className="list">
        {items.map(({ name, label, text }) => (
          <li key={name}>
            <Switch
              name={name}
              on={user[name]}
              disabled={act.busy}
              // Saved at the tap, there is no button for it: said so.
              onChange={(on) => void act.run(() => api<MeRes>('PATCH', '/me', { [name]: on })).then((r) => r && toast(t('profile_saved')))}
            >
              {t(label)}
            </Switch>
            <p className="muted small">{t(text)}</p>
          </li>
        ))}
      </ul>
      <ErrorBox error={act.error} />
    </Card>
  );
}
