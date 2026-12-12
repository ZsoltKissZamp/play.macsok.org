// The locations' names in the address, as the server's answers tell them (see ui/lib/where.tsx).
export const slugs = new Map<string, string>(); // id → its name in the address
export const ids = new Map<string, string>(); // any name seen → id

export function rememberLocation(id: string, slug: string, asked?: string) {
  slugs.set(id, slug);
  ids.set(slug, id);
  if (asked) ids.set(asked, id);
}
