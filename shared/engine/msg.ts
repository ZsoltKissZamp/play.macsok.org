// Messages the engine returns or throws: a Play error key (with parameters), so the server
// can send them as they are and the app can show them in any language.
import { Fail, type ErrKey } from '../errors';

export type Params = Record<string, string | number>;

export interface Msg {
  key: ErrKey;
  params?: Params;
}

export const msg = (key: ErrKey, params?: Params): Msg => ({ key, params });

export const fail = (key: ErrKey, params?: Params): never => {
  throw new Fail(key, 400, params);
};
