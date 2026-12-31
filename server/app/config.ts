// What the API is started with, and small things all of it uses.
import type { Context } from 'hono';
import { fail } from '../../shared/errors';
import type { EventKind, Id } from '../../shared/types';
import type { GoogleConfig } from '../google';
import type { Mailer } from '../mail';
import type { PushTransport } from '../push';
import type { Storage } from '../storage';

export interface AppConfig {
  storage: Storage;
  secret: string;
  mailer: Mailer;
  /** Sends the notifications to the push services; missing: over the network. */
  push?: PushTransport;
  /** Starts a timer, for what is due while nobody asks for anything. */
  every?: (ms: number, fn: () => void) => void;
  /** Is given the work nobody waits for, so that a stopping server can finish it (server/background.ts). */
  inBackground?: (work: Promise<unknown>) => void;
  /** Links in emails and QR codes start with this, e.g. https://play.macsok.org */
  publicUrl: string;
  /** These users administer everything. */
  adminEmails: string[];
  secureCookies: boolean;
  /** The key of /api/cron (the hourly round asked from outside); without it the endpoint is off. */
  cronSecret?: string;
  /** The zone of the locations that have none of their own (no opening hours): of the times shown, in the mails and notifications too. */
  timeZone?: string;
  /** "Continue with Google"; without it the button is not shown. */
  google?: GoogleConfig;
  /** For the tests: Google's token endpoint. */
  fetch?: typeof fetch;
  now?: () => number;
  /** The release that runs (the commit), for /api/health. */
  version?: string;
}

export const SESSION_COOKIE = 'play_s';

/** While the user is at Google: the login's state, nonce, PKCE verifier and where to go back. */
export const GOOGLE_COOKIE = 'play_g';
/** How long a login lasts, in the browser and on the server (the privacy notice says it too). */
export const COOKIE_DAYS = 180;
export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;

/** What a player does at a location that shows they have been there (not what is done to them by staff). */
export const VISIT_KINDS = ['book', 'request', 'request_cancel', 'extend', 'queue_join', 'intent', 'report', 'event_join', 'match_result'] as const satisfies readonly EventKind[];

/** How often a visit to a location is written down (per person). */
export const VISIT_EVERY = 6 * 60 * MIN;

export const isStr = (x: unknown, min = 1, max = 200): x is string =>
  typeof x === 'string' && x.trim().length >= min && x.trim().length <= max;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A request's body: a JSON object (null, a list or a bare value is as bad as no JSON at all). */
export async function body<T>(c: Context): Promise<T> {
  const b: unknown = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as T) : fail('err_bad_request');
}

/** Who works the bar now: an admin, or one of the location's bar users. */
export type Staff = { role: 'admin' | 'bar'; by: Id };

/** A photo's small version is stored beside it, under an id made from the photo's. */
export const smallId = (id: string) => `${id}.s`;
