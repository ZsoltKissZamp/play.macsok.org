// The work nobody waits for (mails, notifications): kept in sight, so that a stopping server can finish it.

export function createBackground() {
  const running = new Set<Promise<unknown>>();
  return {
    /** The work tells about its own errors; here it only has to end. */
    add(work: Promise<unknown>): void {
      const ended = work.catch(() => undefined).then(() => void running.delete(ended));
      running.add(ended);
    },
    count: () => running.size,
    /** When all of it has ended, with what it started meanwhile. */
    async finished(): Promise<void> {
      while (running.size) await Promise.all(running);
    },
  };
}
