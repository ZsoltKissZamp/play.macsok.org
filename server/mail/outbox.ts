// The mails nobody waits for: they go after the answer, a few at a time.
import type { Mail } from './send';

/** Each is a connection of its own to the mail server. */
const AT_ONCE = 3;

/** `send` must not fail. What has not gone when the server stops is lost. */
export function createOutbox(send: (m: Mail) => Promise<unknown>) {
  const waiting: Mail[] = [];
  let senders = 0;

  async function sendWaiting() {
    senders++;
    for (let m = waiting.shift(); m; m = waiting.shift()) await send(m);
    senders--;
  }

  return (mails: Mail[]) => {
    waiting.push(...mails);
    while (senders < AT_ONCE && waiting.length) void sendWaiting();
  };
}
