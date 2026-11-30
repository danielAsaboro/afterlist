/**
 * What one device hands another over the same Wi-Fi link: its photos (the small JPEGs read here, with what was
 * found in them) and its list. Pure, unit-tested. Ids from another device carry its name, "Mum's phone:p3",
 * so nothing clashes and a photo sent back home is recognised as already there. Each photo also carries the
 * SHA-256 of its original file (optional `hash`, `frame`; older apps leave them out and ignore them), so the
 * same file added on both devices is recognised by content too. It goes only to the household's own device.
 */
import type { Item, Photo, Seen, SharedList } from './inventory';
import type { Sighting } from './group';

export type WirePhoto = Omit<Photo, 'url'>;
export interface Bundle { photos: { photo: WirePhoto; jpeg: string }[]; list: SharedList }

/** Device names travel inside ids, so they never contain the separator. */
export const cleanName = (s: string) => s.replace(/:/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

const wire = (id: string, me: string) => (id.includes(':') ? id : `${me}:${id}`);
const home = (id: string, me: string) => (id.startsWith(`${me}:`) ? id.slice(me.length + 1) : id);
const ours = (id: string, me: string) => id.startsWith(`${me}:`);

/**
 * @param here  how this device labels itself on its own photos and items ("This laptop")
 * @param me    the name the owner gave this device ("Kitchen laptop")
 */
export function outgoing(photos: Photo[], jpegs: Map<string, string>, items: Item[], here: string, me: string): Bundle {
  const dev = (d: string) => (d === here ? me : d);
  const sight = (s: Sighting): Sighting => ({ ...s, id: wire(s.id, me), photoId: wire(s.photoId, me) });
  return {
    photos: photos.filter((p) => jpegs.has(p.id)).map((p) => {
      const { url: _url, ...rest } = p;
      return {
        photo: { ...rest, id: wire(p.id, me), device: dev(p.device), status: p.status === 'scanning' ? 'waiting' : p.status, sightings: p.sightings?.map(sight) },
        jpeg: jpegs.get(p.id)!,
      };
    }),
    list: {
      app: 'afterlist', version: 1, device: me,
      // Objects told apart are worked out again from the photos on the other side.
      items: items.filter((i) => i.decision !== 'reject').map((i) => ({ ...i, photoIds: i.photoIds.map((id) => wire(id, me)), devices: (i.devices.length ? i.devices : [here]).map(dev), objects: undefined, unsure: undefined })),
    },
  };
}

/** Takes in what another device sent. Our own photos coming back are skipped; their ids become ours again. */
export function incoming(b: Bundle, photos: Photo[], shared: Item[], here: string, me: string): { photos: Photo[]; jpegs: [string, string][]; shared: Item[]; added: number } {
  const dev = (d: string) => (d === me ? here : d);
  // Recognised by content too: the same file (by hash, and frame for a video) already here under another id is skipped.
  const have = new Map(photos.filter((p) => p.hash).map((p) => [`${p.hash}@${p.frame ?? ''}`, p.id]));
  const dupe = (x: WirePhoto) => { const at = x.hash ? have.get(`${x.hash}@${x.frame ?? ''}`) : undefined; return at !== undefined && at !== x.id; };
  const fresh = b.photos.filter((x) => !ours(x.photo.id, me) && !dupe(x.photo));
  const ids = new Set(fresh.map((x) => x.photo.id));
  const seen = (s: Seen): Seen => ({ ...s, id: home(s.id, me), photoId: home(s.photoId, me) });
  const items = b.list.items.map((i) => ({
    ...i,
    photoIds: i.photoIds.map((id) => home(id, me)),
    devices: i.devices.map(dev),
    objects: i.objects?.map((o) => o.map(seen)),
    unsure: undefined,
  }));
  return {
    photos: [
      ...photos.filter((p) => !ids.has(p.id)),
      ...fresh.map((x) => ({ ...x.photo, url: `data:image/jpeg;base64,${x.jpeg}`, status: x.photo.status === 'scanning' ? 'waiting' as const : x.photo.status })),
    ],
    jpegs: fresh.map((x) => [x.photo.id, x.jpeg]),
    shared: [...shared.filter((i) => !i.devices.includes(b.list.device)), ...items],
    added: fresh.length,
  };
}

/** One JSON line per message; photo bytes follow their header as binary chunks. */
export type Msg =
  | { t: 'hi'; name: string; photos: number; items: number }
  | { t: 'photo'; photo: WirePhoto; size: number }
  | { t: 'list'; list: SharedList }
  | { t: 'done'; photos: number; items: number }
  | { t: 'got'; photos: number; items: number };

export const CHUNK = 16 * 1024;

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function bytesToBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
