// The documents read again and again in lists (locations, events), kept parsed in memory. Each list
// first asks the database which version of each row is there (ids and updated_at only) and reads
// just the ones that changed: never out of date, even if more processes serve the app.
export interface Version {
  id: string;
  rev: number;
}

/** Shared by everyone who lists: nobody may change it (changes go through update…). */
export function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) deepFreeze(v);
  }
  return x;
}

const BATCH = 200;

export function docCache<T>(load: (ids: string[]) => Promise<Array<Version & { doc: T }>>, max: number) {
  const kept = new Map<string, { rev: number; doc: T }>();
  return {
    /** The documents of these rows, in this order; one deleted meanwhile is left out. */
    async get(rows: Version[]): Promise<T[]> {
      const found = new Map<string, T>();
      const missing: string[] = [];
      for (const { id, rev } of rows) {
        const k = kept.get(id);
        if (k?.rev === rev) {
          found.set(id, k.doc);
          kept.delete(id); // used last: goes last
          kept.set(id, k);
        } else missing.push(id);
      }
      for (let i = 0; i < missing.length; i += BATCH)
        for (const { id, rev, doc } of await load(missing.slice(i, i + BATCH))) {
          found.set(id, deepFreeze(doc));
          // Another request may have read a later version meanwhile.
          if (rev >= (kept.get(id)?.rev ?? 0)) {
            kept.delete(id);
            kept.set(id, { rev, doc });
          }
        }
      for (const id of kept.keys()) {
        if (kept.size <= max) break;
        kept.delete(id);
      }
      return rows.flatMap((r) => (found.has(r.id) ? [found.get(r.id)!] : []));
    },
  };
}
