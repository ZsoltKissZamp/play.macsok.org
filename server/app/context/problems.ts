// What went wrong, on the server or in somebody's browser: kept in the log, so that the admins can be
// told once a day (context/chores.ts).
import { cleanText, codePlaces, type Problem } from '../../../shared/problems';
import { rateLimiter } from '../../auth';
import type { AppConfig } from '../config';
import { DAY } from '../config';

/** So many of the same are kept a day, and so many of all: an error at every request must not fill the log. */
const SAME_A_DAY = 20;
const ALL_A_DAY = 300;

export function problems({ storage, version }: AppConfig, now: () => number, inBackground: (work: Promise<unknown>) => void) {
  const sameLimit = rateLimiter(SAME_A_DAY, DAY);
  const allLimit = rateLimiter(ALL_A_DAY, DAY);

  async function keepProblem(p: Omit<Problem, 'version'>) {
    const t = now();
    if (!sameLimit(`${p.where} ${p.at} ${p.text}`, t) || !allLimit('all', t)) return;
    try {
      await storage.log({ kind: 'problem', at: t, by: 'system', data: { ...p, ...(version ? { version } : {}) } });
    } catch (e) {
      console.error('play: a problem could not be kept', e);
    }
  }

  /** An error of the server's own, `at` an endpoint or a task: whole on the console, cleaned in the log. */
  function failed(at: string, e: unknown) {
    console.error(`play: ${at}`, e);
    const text = cleanText(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
    inBackground(keepProblem({ where: 'server', at, text, code: e instanceof Error ? codePlaces(e.stack ?? '') : undefined }));
  }

  return { keepProblem, failed };
}
