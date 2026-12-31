// Stopping in order: no new request is taken, and what has begun gets a little time to finish.
import type { ServerType } from '@hono/node-server';
import type { createBackground } from './background';

/** So long at most: Phusion Passenger kills the process after a minute, and Plesk's restart waits for it. */
const PATIENCE = 10_000;

type Stoppable = Pick<ServerType, 'close'> & { closeIdleConnections?: () => void };

/** Exits when the requests and the background work are done, or when the time is up. */
async function finish(server: Stoppable, background: ReturnType<typeof createBackground>) {
  setTimeout(() => {
    console.error(`play: stopped after ${PATIENCE / 1000} s, unfinished in the background: ${background.count()}`);
    process.exit(0);
  }, PATIENCE);
  // A browser keeps its connection for the next request, and the server would wait for that for seconds:
  // `close` drops the ones without a request now, this the ones that are answered later.
  const dropAnswered = setInterval(() => server.closeIdleConnections?.(), 50);
  await new Promise((closed) => server.close(closed));
  clearInterval(dropAnswered);
  await background.finished();
  console.log('play: stopped');
  process.exit(0);
}

/**
 * Passenger sends a Node app no signal: it closes its input, which Passenger's own loader turns into the
 * message 'shutdown'. If nobody listens to that, the loader exits at once.
 */
export function stopInOrder(server: Stoppable, background: ReturnType<typeof createBackground>): void {
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void finish(server, background);
  };
  process.on('message', (m) => {
    if (m === 'shutdown') stop();
  });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
