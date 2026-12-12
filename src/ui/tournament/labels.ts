// The words of tournaments, apart from their views: the event page needs only these.
import type { Formation, ModeId } from '../../../shared/engine/types';
import type { Key, T } from '../../i18n';

export const modeLabel = (t: T, id: ModeId) => t(`tn_mode_${id}` as Key);
export const modeDesc = (t: T, id: ModeId) => t(`tn_mode_${id}_desc` as Key);
export const formationLabel = (t: T, f: Formation) => t(`tn_formation_${f}` as Key);
