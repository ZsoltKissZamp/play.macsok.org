// Everything the routes share, built in layers: a later one uses the earlier ones.
import type { AppConfig } from '../config';
import { account } from './account';
import { base } from './base';
import { events } from './events';
import { locations } from './locations';
import { upkeep } from './upkeep';

export function createContext(cfg: AppConfig) {
  const b = base(cfg);
  const e = { ...b, ...events(b) };
  return { ...e, ...upkeep(b), ...account(e), ...locations(e) };
}

export type Ctx = ReturnType<typeof createContext>;
