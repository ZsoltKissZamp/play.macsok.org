// Changing an event from its form or its organizer's tab. If that ends somebody's booking sooner, because
// the event takes their table, the organizer is asked first.
import type { PlayEventRes, PlayEventView } from '../../../../shared/api';
import { api, ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { fmtTime } from '../../lib/format';
import type { useAction } from '../../lib/hooks';

/** `yes`: what the button of the question says; `onSaved` follows only if the event was changed. */
export function useSaveEvent(act: ReturnType<typeof useAction>) {
  const t = useT();
  const ask = useAsk();
  return ({ id, tz }: Pick<PlayEventView, 'id' | 'tz'>, body: object, yes: string, onSaved: (r: PlayEventRes) => void) => {
    const send = async (askCuts: boolean) => onSaved(await api<PlayEventRes>('PATCH', `/events/${encodeURIComponent(id)}`, { ...body, askCuts }));
    return act.run(async () => {
      try {
        await send(true);
      } catch (e) {
        if (!(e instanceof ApiError && e.key === 'err_event_cuts')) throw e;
        const { tables, at } = e.params!;
        ask({ text: t('ev_cuts_ask', { tables, time: fmtTime(t, Number(at), tz) }), yes, danger: true, onYes: () => void act.run(() => send(false)) });
      }
    });
  };
}
