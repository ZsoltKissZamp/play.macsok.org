// A page that failed: the server is told, so that somebody learns of it. It keeps nothing about who it was.
import { api } from '../api';

export function tellProblem(e: unknown) {
  const error = e instanceof Error ? { text: `${e.name}: ${e.message}`, stack: e.stack } : { text: String(e) };
  // Without a connection it is lost: there is nothing to do about that here.
  void api('POST', '/problems', { text: error.text.slice(0, 2000), stack: error.stack?.slice(0, 4000), page: location.hash }).catch(() => undefined);
}
