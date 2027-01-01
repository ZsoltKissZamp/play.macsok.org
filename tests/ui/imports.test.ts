// Who may import whom: src → shared ← server (CLAUDE.md). The compiler does not mind, so this does.
// It is here, with the other tests that read the sources, because these run after every kind of change.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { parseSync } from 'vite';
import { expect, it } from 'vitest';

type Layer = 'src' | 'server' | 'shared';
const MAY_IMPORT: Record<Layer, Layer[]> = { src: ['src', 'shared'], server: ['server', 'shared'], shared: ['shared'] };

interface Import {
  /** As written: './state', 'react', 'node:crypto'. */
  from: string;
  /** Gone after compiling: it cannot cause a cycle at loading. */
  typeOnly: boolean;
}

const layerOf = (file: string) => file.split('/')[0] as Layer;
const files = Object.keys(MAY_IMPORT)
  .flatMap((dir) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => join(dir, f).replaceAll('\\', '/')))
  .filter((f) => /\.tsx?$/.test(f));
const known = new Set(files);

function importsOf(file: string): Import[] {
  const source = readFileSync(file, 'utf8');
  const { module } = parseSync(file, source);
  return [
    ...module.staticImports.map((i) => ({ from: i.moduleRequest.value, typeOnly: i.entries.length > 0 && i.entries.every((e) => e.isType) })),
    ...module.staticExports.flatMap((e) => e.entries).flatMap((e) => (e.moduleRequest ? [{ from: e.moduleRequest.value, typeOnly: e.isType }] : [])),
    // A page loaded later is still an import between layers, but not a cycle at loading.
    ...module.dynamicImports.map((i) => ({ from: source.slice(i.moduleRequest.start + 1, i.moduleRequest.end - 1), typeOnly: true })),
  ];
}

/** The file an import means, or null: a package, or not a script (a style). */
function resolve(file: string, from: string): string | null {
  if (!from.startsWith('.')) return null;
  const path = posix.join(dirname(file), from);
  return [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find((p) => known.has(p)) ?? null;
}

const imports = new Map(files.map((f) => [f, importsOf(f)]));

/** Files that load each other, directly or through others (Tarjan's strongly connected components). */
function cycles(): string[] {
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const found: string[] = [];
  const walk = (file: string) => {
    order.set(file, order.size);
    low.set(file, order.get(file)!);
    stack.push(file);
    for (const { from, typeOnly } of imports.get(file)!) {
      const next = typeOnly ? null : resolve(file, from);
      if (!next) continue;
      if (!order.has(next)) walk(next);
      if (stack.includes(next)) low.set(file, Math.min(low.get(file)!, low.get(next)!));
    }
    if (low.get(file) !== order.get(file)) return;
    const group = stack.splice(stack.indexOf(file));
    if (group.length > 1) found.push(group.sort().join(' ↔ '));
  };
  for (const f of files) if (!order.has(f)) walk(f);
  return found.sort();
}

it('the imports are found at all', () => {
  expect(files.length).toBeGreaterThan(200);
  expect(imports.get('server/main.ts')!.map((i) => i.from)).toContain('./app');
});

it('the pages and the server only share the rules', () => {
  const wrong = files.flatMap((f) =>
    importsOf(f)
      .map((i) => resolve(f, i.from))
      .filter((to) => to && !MAY_IMPORT[layerOf(f)].includes(layerOf(to)))
      .map((to) => `${f} → ${to}`),
  );
  expect(wrong).toEqual([]);
});

it('the shared rules need no package, neither Node nor a browser', () => {
  const shared = files.filter((f) => layerOf(f) === 'shared');
  expect(shared.flatMap((f) => imports.get(f)!.filter((i) => !i.from.startsWith('.')).map((i) => `${f} → ${i.from}`))).toEqual([]);
});

it('files do not load each other in a circle', () => {
  expect(cycles()).toEqual([]);
});

/** What comes with a file as it loads: itself, and all it imports, directly or through others. */
function loadedWith(file: string, seen = new Set<string>()): Set<string> {
  seen.add(file);
  for (const { from, typeOnly } of imports.get(file)!) {
    const next = typeOnly ? null : resolve(file, from);
    if (next && !seen.has(next)) loadedWith(next, seen);
  }
  return seen;
}

// One constant imported from the wrong file brought the whole tournament engine to everybody.
it('who only books a table does not download the tournaments, nor an event’s own page', () => {
  const start = [...loadedWith('src/main.tsx')];
  expect(start).toContain('src/ui/pages/table/TablePage.tsx');
  const later = /^(shared\/(engine\/(modes|tournament|standings)|events\/)|src\/ui\/(tournament\/|pages\/(tournament\/|event\/(EventPage|EventFormPage|tournaments))))/;
  expect(start.filter((f) => later.test(f))).toEqual([]);
});
