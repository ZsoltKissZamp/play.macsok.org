// Pages downloaded on their first opening.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { loadStaffTexts } from '../i18n';

/** Every page component of a module, each loading the module when it is first shown. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Component = ComponentType<any>;
export function pages<M extends object>(load: () => Promise<M>) {
  type Pages = { [K in keyof M as M[K] extends Component ? K : never]: M[K] extends Component ? LazyExoticComponent<M[K]> : never };
  return new Proxy({} as Pages, {
    get: (_, name) => lazy(async () => ({ default: (await load())[name as keyof M] as Component })),
  });
}

/**
 * The staff's pages (the bar, the setup, the admins'): their texts come with them, so a player
 * downloads neither. Only they may import the files that use those texts (src/i18n/staff, and
 * tests/ui/i18n.test.ts, which checks it).
 */
export function staffPages<M extends object>(load: () => Promise<M>) {
  return pages(() => Promise.all([load(), loadStaffTexts()]).then(([m]) => m));
}
