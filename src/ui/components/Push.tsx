// Turning the notifications on and off on this device.
import { useEffect, useState } from 'react';
import { disablePush, enablePush, type PushState, pushState } from '../../app/push';
import { useT } from '../../i18n';
import { useAction, useMe } from '../lib/hooks';
import { Card, ErrorBox } from './index';
import { Icon } from './Icon';
import { Button } from './controls';

function usePush() {
  const id = useMe()?.user?.id;
  const [state, setState] = useState<PushState | null>(null);
  const act = useAction();
  useEffect(() => {
    let here = true;
    if (id) void pushState(id).then((s) => here && setState(s), () => here && setState('none'));
    return () => void (here = false);
  }, [id]);
  const turnOn = () => void (id && act.run(async () => setState(await enablePush(id))));
  const turnOff = () =>
    void act.run(async () => {
      await disablePush();
      setState(await pushState(id ?? ''));
    });
  return { state, act, turnOn, turnOff };
}

/** On the profile. */
export function PushCard() {
  const t = useT();
  const { state, act, turnOn, turnOff } = usePush();
  if (!state) return null;
  return (
    <Card>
      <h2>{t('push_title')}</h2>
      <p className="muted">{t('push_text')}</p>
      {state === 'on' && <div className="alert alert-ok">{t('push_is_on')}</div>}
      {state === 'denied' && <div className="alert alert-warn">{t('push_denied')}</div>}
      {state === 'install' && <div className="alert alert-warn">{t('push_install')}</div>}
      {state === 'none' && <p className="muted small">{t('push_none')}</p>}
      {state === 'off' && (
        <Button type="button" kind="primary" className="self-start" disabled={act.busy} onClick={turnOn}>
          {t('push_turn_on')}
        </Button>
      )}
      {state === 'on' && (
        <Button type="button" className="self-start" disabled={act.busy} onClick={turnOff}>
          {t('push_turn_off')}
        </Button>
      )}
      <ErrorBox error={act.error} />
    </Card>
  );
}

/** Where it would be of use right now (waiting in a queue, playing): a button, until it is on. */
export function PushOffer() {
  const t = useT();
  const { state, act, turnOn } = usePush();
  if (state !== 'off') return null;
  return (
    <div className="stack">
      <Button type="button" size="dense" className="self-start" disabled={act.busy} onClick={turnOn}>
        <Icon name="bell" /> {t('push_offer')}
      </Button>
      <ErrorBox error={act.error} />
    </div>
  );
}
