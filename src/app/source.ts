// Where this browser first came from (PLAN.md 17): kept until a sign-up sends it along. The first
// link wins; later links (another table, an event) do not change it.
import { sourceToken } from '../../shared/account/source';

const KEY = 'macsok.source';

/** At start, with the address the app was opened with. */
export function rememberSource(search: string) {
  try {
    if (localStorage.getItem(KEY)) return;
    const token = sourceToken(search);
    if (token) localStorage.setItem(KEY, token);
  } catch {
    // No storage (private mode): nothing is kept.
  }
}

/** The token to send with a sign-up; undefined if none was kept. */
export function signupSource(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}
