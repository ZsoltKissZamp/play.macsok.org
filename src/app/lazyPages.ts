// Pages downloaded on their first opening.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/** Every page component of a module, each loading the module when it is first shown. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Component = ComponentType<any>;
export function pages<M extends object>(load: () => Promise<M>) {
  type Pages = { [K in keyof M as M[K] extends Component ? K : never]: M[K] extends Component ? LazyExoticComponent<M[K]> : never };
  return new Proxy({} as Pages, {
    get: (_, name) => lazy(async () => ({ default: (await load())[name as keyof M] as Component })),
  });
}
