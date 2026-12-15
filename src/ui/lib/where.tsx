// Addresses of locations: by name (/l/teszt-klub). The app works with ids; a page about a location
// turns what is in its address into the id here, and an address with an id (or a former name)
// changes to the present name.
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { ApiError, api } from '../../api';
import { ids, rememberLocation, slugs } from '../../api/slugs';
import { Loading } from '../components';
import { useMe } from './hooks';

/** What to write in a link to a location: its name when known, otherwise the id (it changes on arrival). */
export const locKey = (id: string) => encodeURIComponent(slugs.get(id) ?? id);

/** A location's bar: its tables' tab, where those who work it have its controls. */
export const barTab = (id: string) => `/l/${locKey(id)}?tab=tables`;

/** The id behind what is in the address; null until known. One not found stays as it is: the page tells why. */
export function useLocationId(key: string): string | null {
  const user = useMe()?.user?.id;
  const [, again] = useState(0);
  const [failed, setFailed] = useState('');
  const known = !key ? '' : slugs.has(key) ? key : ids.get(key);
  const attempt = `${key} ${user ?? ''}`;
  useEffect(() => {
    if (known !== undefined) return;
    let off = false;
    api<{ id: string; slug: string }>('GET', `/where/${encodeURIComponent(key)}`)
      .then((r) => {
        rememberLocation(r.id, r.slug, key);
        if (!off) again((n) => n + 1);
      })
      .catch((e) => {
        if (!off) setFailed(attempt);
        if (!(e instanceof ApiError)) throw e;
      });
    return () => void (off = true);
  }, [known, key, attempt]);
  return known ?? (failed === attempt ? key : null);
}

const Here = createContext('');
/** The id of the location the page is about. */
export const useLocId = () => useContext(Here);

export function AtLocation({ children }: { children: ReactNode }) {
  const { id: key = '' } = useParams();
  const { pathname, search, state } = useLocation();
  const id = useLocationId(key);
  if (id === null) return <Loading />;
  const slug = slugs.get(id);
  if (slug && slug !== key) {
    const parts = pathname.split('/');
    parts[parts[1] === 'admin' ? 3 : 2] = encodeURIComponent(slug);
    return <Navigate to={parts.join('/') + search} state={state} replace />;
  }
  return <Here.Provider value={id}>{children}</Here.Provider>;
}
