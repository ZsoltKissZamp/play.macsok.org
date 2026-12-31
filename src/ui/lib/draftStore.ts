// Forms left half-done, kept in this browser: a reload or the phone closing the page does not lose them.
const DAY = 24 * 60 * 60_000;
/** How long each form's are kept, by how their keys begin. The privacy notice says so too (src/legal, 8.). */
const KEEP_MS = { play_wizard_: DAY, play_event_: 7 * DAY };

interface Kept<T> {
  v: number;
  at: number;
  draft: T;
}

/** The drafts of one form, by a key of theirs. Raise `version` when their shape changes: the old ones are not read. */
export function draftStore<T>(prefix: keyof typeof KEEP_MS, version: number) {
  const drop = (key: string) => {
    try {
      localStorage.removeItem(prefix + key);
    } catch {
      /* private mode */
    }
  };
  return {
    drop,
    read(key: string, now = Date.now()): T | null {
      try {
        const x = JSON.parse(localStorage.getItem(prefix + key) ?? 'null') as Kept<T> | null;
        if (!x) return null;
        if (x.v === version && now - x.at < KEEP_MS[prefix]) return x.draft;
        drop(key);
      } catch {
        /* private mode, or not ours */
      }
      return null;
    },
    save(key: string, draft: T, now = Date.now()) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify({ v: version, at: now, draft } satisfies Kept<T>));
      } catch {
        /* private mode, full: it is not kept */
      }
    },
  };
}

/** As the app starts: those whose form nobody opened again would stay for good. */
export function dropOldDrafts(now = Date.now()) {
  try {
    for (const key of Object.keys(localStorage)) {
      const keepMs = Object.entries(KEEP_MS).find(([prefix]) => key.startsWith(prefix))?.[1];
      if (!keepMs) continue;
      const { at } = JSON.parse(localStorage.getItem(key)!) as Kept<unknown>;
      if (now - at >= keepMs) localStorage.removeItem(key);
    }
  } catch {
    /* private mode, or not ours */
  }
}
