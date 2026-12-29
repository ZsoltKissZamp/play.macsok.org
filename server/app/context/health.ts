// Is the database there? For /api/health, which the hourly check and the monitoring ask.
import type { base } from './base';

/** Asked more often than this, the last answer is given again. */
const ASK_EVERY = 5000;
/** A database that has not answered by now is taken as away. */
const PATIENCE = 2000;

export function health({ storage, now }: ReturnType<typeof base>) {
  let last: { at: number; up: Promise<boolean> } | null = null;

  async function ask(): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer in ${PATIENCE} ms`)), PATIENCE);
    });
    try {
      await Promise.race([storage.ping(), late]);
      return true;
    } catch (e) {
      console.error('play: the database is away', e);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function databaseUp(): Promise<boolean> {
    if (!last || now() - last.at >= ASK_EVERY) last = { at: now(), up: ask() };
    return last.up;
  }

  return { databaseUp };
}
