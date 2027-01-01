// The mails on their way: a few at a time, and again later when the mail server is away for a while.
import { type Mail, type Mailer, mayWorkLater } from './send';

/** Each is a connection of its own to the mail server. */
const AT_ONCE = 3;

const MIN = 60_000;
/** The waits before the next tries, in ms. Together less than the hour a link for a new password is good for. */
const TRY_AGAIN_AFTER = [MIN, 5 * MIN, 20 * MIN];

interface Waiting {
  mail: Mail;
  /** How many times it has failed. */
  failures: number;
}

interface Outside {
  mailer: Mailer;
  /** A stopping server waits for this work. What does not go in that time is lost, and so is what waits for its next try. */
  inBackground: (work: Promise<unknown>) => void;
  /** Told of a mail that is given up. */
  failed: (at: string, e: unknown) => void;
}

export function createOutbox({ mailer, inBackground, failed }: Outside) {
  const waiting: Waiting[] = [];
  let senders = 0;

  /** Never fails: a mail that does not go does not fail what it tells about. */
  async function send({ mail, failures }: Waiting): Promise<void> {
    try {
      await mailer(mail);
    } catch (e) {
      const wait = TRY_AGAIN_AFTER.at(failures);
      if (wait === undefined || !mayWorkLater(e)) return failed('mail failed', e);
      console.error(`play: mail failed, tried again in ${wait / MIN} min`, e);
      setTimeout(() => put([{ mail, failures: failures + 1 }]), wait).unref();
    }
  }

  async function sendWaiting() {
    senders++;
    for (let next = waiting.shift(); next; next = waiting.shift()) await send(next);
    senders--;
  }

  function put(more: Waiting[]) {
    waiting.push(...more);
    while (senders < AT_ONCE && waiting.length) inBackground(sendWaiting());
  }

  return {
    /** Ends with the first try, whether the mail went or not. */
    mailNow: (mail: Mail) => send({ mail, failures: 0 }),
    /** After the answer: a slow mail server does not hold up who did something. */
    mailLater: (mails: Mail[]) => put(mails.map((mail) => ({ mail, failures: 0 }))),
  };
}
