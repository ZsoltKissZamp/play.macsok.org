// Everything the routes share, built in layers: a later one uses the earlier ones.
import type { AppConfig } from '../config';
import { account } from './account';
import { base } from './base';
import { chores } from './chores';
import { events } from './events';
import { health } from './health';
import { locations } from './locations';
import { push } from './push';
import { upkeep } from './upkeep';

export function createContext(cfg: AppConfig) {
  const b0 = base(cfg);
  const b = { ...b0, ...push(b0) };
  const e = { ...b, ...events(b) };
  const l = { ...e, ...locations(e) };
  return { ...l, ...upkeep(b), ...account(e), ...chores(l), ...health(b0) };
}

export type Ctx = ReturnType<typeof createContext>;
