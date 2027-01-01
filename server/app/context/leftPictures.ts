// A picture is stored before what it belongs to: if the server stops in between, nothing leads to it, and
// nothing would ever delete it. The hourly round does.
import type { Id } from '../../../shared/types';
import type { StoredImage } from '../../storage';
import { DAY, MIN, smallId } from '../config';
import type { base } from './base';

type Picture = Pick<StoredImage, 'id' | 'kind' | 'ownerId'>;

/** Younger than this, what it belongs to may be written right now. */
const SETTLED_AFTER = 60 * MIN;
/** Older ones have been looked at in many rounds: a mistake here could not reach the pictures of years. */
const LOOKED_AT_FOR = 7 * DAY;

export function leftPictures({ storage, now }: ReturnType<typeof base>) {
  async function ofUsers(ids: Id[]): Promise<Id[]> {
    return (await storage.getUsers(ids)).flatMap((u) => u.avatarId ?? []);
  }

  /** The photos of these locations (deleted ones too: they can be restored), and the ones sent with a fault. */
  async function ofLocations(ids: Id[], since: number): Promise<Id[]> {
    const used: Id[] = [];
    for (const id of ids) {
      const doc = await storage.getLocation(id);
      if (!doc) continue;
      const photos = [...(doc.photos ?? []), ...doc.tables.flatMap((t) => t.photos ?? [])];
      used.push(...photos, ...photos.map(smallId), ...doc.bookings.flatMap((b) => b.conditionImageId ?? []));
      const reports = await storage.events({ locationId: id, kinds: ['report'], from: since, limit: 100_000 });
      for (const e of reports) if (typeof e.data?.imageId === 'string') used.push(e.data.imageId);
    }
    return used;
  }

  async function dropLeftPictures(): Promise<void> {
    const since = now() - LOOKED_AT_FOR;
    const pictures = await storage.imagesMade(since, now() - SETTLED_AFTER);
    if (!pictures.length) return;
    const owners = (...kinds: Array<Picture['kind']>) => [...new Set(pictures.filter((p) => kinds.includes(p.kind)).map((p) => p.ownerId))];
    const used = new Set([
      ...(await ofUsers(owners('avatar'))),
      ...(await ofLocations(owners('location', 'table', 'report'), since)),
      ...(await storage.listFeedback({ limit: 100_000 })).flatMap((f) => f.imageIds),
    ]);
    for (const p of pictures) if (!used.has(p.id)) await storage.deleteImage(p.id);
  }

  return { dropLeftPictures };
}
