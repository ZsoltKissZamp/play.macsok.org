// "Continue with Google": OpenID Connect, authorization code flow with PKCE. No library: the
// browser goes to Google and back to /api/auth/google/callback, and the server exchanges the
// code for the ID token straight with Google. A token received that way, over TLS from Google's
// token endpoint, needs no signature check (OpenID Connect Core 3.1.3.7); its claims are checked.
import { createHash, randomBytes } from 'node:crypto';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** What the login needs to remember while the user is at Google (kept in a signed cookie). */
export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
}

export function newFlow(): GoogleFlow {
  const key = () => randomBytes(24).toString('base64url');
  return { state: key(), nonce: key(), verifier: randomBytes(48).toString('base64url') };
}

export function authUrl(cfg: GoogleConfig, redirectUri: string, flow: GoogleFlow): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    // Google posts the answer back instead of putting it in the address: there its "scope"
    // (several https://… addresses) trips web application firewalls (403 before the app).
    response_mode: 'form_post',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${AUTH_URL}?${q}`;
}

/** Who logged in at Google. */
export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
}

/**
 * Trades the code for the ID token and checks it. Returns null when anything is off (the
 * caller tells the user that the Google login did not work).
 */
export async function identify(
  cfg: GoogleConfig,
  redirectUri: string,
  code: string,
  flow: GoogleFlow,
  nowMs: number,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleIdentity | null> {
  let token: { id_token?: unknown };
  try {
    const res = await fetchFn(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: flow.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error('play: google token', res.status, (await res.text()).slice(0, 300));
      return null;
    }
    token = ((await res.json()) ?? {}) as { id_token?: unknown };
  } catch (e) {
    console.error('play: google token', e);
    return null;
  }
  const claims = typeof token.id_token === 'string' ? decodeJwt(token.id_token) : null;
  if (!claims) return null;
  const ok =
    ISSUERS.includes(claims.iss as string) &&
    (claims.aud === cfg.clientId || (Array.isArray(claims.aud) && claims.aud.includes(cfg.clientId))) &&
    typeof claims.exp === 'number' &&
    claims.exp * 1000 > nowMs - 60_000 &&
    claims.nonce === flow.nonce &&
    typeof claims.sub === 'string' &&
    claims.sub.length > 0 &&
    typeof claims.email === 'string' &&
    // Only an address Google checked may log in to (or take over) an account with that address.
    (claims.email_verified === true || claims.email_verified === 'true');
  if (!ok) return null;
  const email = (claims.email as string).trim();
  const name = typeof claims.name === 'string' && claims.name.trim().length >= 2 ? claims.name.trim().slice(0, 60) : email.split('@')[0];
  return { sub: claims.sub as string, email, name: name.length >= 2 ? name : 'Játékos' };
}

function decodeJwt(jwt: string): Record<string, unknown> | null {
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as unknown;
    return claims && typeof claims === 'object' ? (claims as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
