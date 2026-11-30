/**
 * Adding the same file twice: each photo or video is hashed (SHA-256 of its original bytes, before any
 * downscaling) on this device, so a duplicate is never added or read again, and a file added again after
 * it was removed gets its earlier scan back without a model call. Pure, unit-tested. The hash never leaves
 * the household: it is stored with the list and travels only over the same Wi-Fi link.
 */
import type { Photo, Source } from './inventory';
import type { Sighting } from './group';
import type { Room } from './vocab';

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cache key of one picture: the file's hash, plus the frame number for a video. */
export const scanKey = (hash: string, frame?: number) => (frame === undefined ? hash : `${hash}@${frame}`);
export const photoKey = (p: Pick<Photo, 'hash' | 'frame'>) => (p.hash ? scanKey(p.hash, p.frame) : undefined);

/** What a finished scan found, kept by hash. Sighting ids are stored without the photo id. */
export interface CachedScan {
  room: Room;
  found: Photo['found'];
  source: Source;
  ms?: number;
  sightings: (Omit<Sighting, 'id' | 'photoId'> & { n: number })[];
}
export type ScanCache = Record<string, CachedScan>;

/**
 * Only a finished scan with a real source is cached. A failed, unread or waiting photo is never cached, so
 * nothing stored can stand in for a retry.
 */
export function remember(cache: ScanCache, p: Photo): ScanCache {
  const key = photoKey(p);
  if (!key || p.status !== 'done' || !p.source) return cache;
  const sightings = (p.sightings ?? []).map(({ id, photoId: _p, ...s }) => ({ ...s, n: Number(id.split('#').pop()) || 0 }));
  return { ...cache, [key]: { room: p.room, found: p.found.map((f) => ({ ...f })), source: p.source, ms: p.ms, sightings } };
}

/** The earlier scan for this photo, rebuilt for its new id; undefined when there is none. */
export function recall(cache: ScanCache, p: Pick<Photo, 'id' | 'hash' | 'frame'>): Pick<Photo, 'status' | 'room' | 'found' | 'source' | 'ms' | 'sightings'> | undefined {
  const key = photoKey(p);
  const c = key ? cache[key] : undefined;
  if (!c) return undefined;
  return {
    status: 'done',
    room: c.room,
    found: c.found.map((f) => ({ ...f })),
    // Where it really ran the first time: never a new tag.
    source: c.source,
    ms: c.ms,
    sightings: c.sightings.map(({ n, ...s }) => ({ ...s, id: `${p.id}#${n}`, photoId: p.id })),
  };
}

/**
 * Splits a batch of hashed files: new ones to add, duplicates (already on the list, or twice in this batch),
 * and how adding a file again retries a failed read, which is never final. When every copy of the file on
 * the list failed, those copies are replaced and the file is read again from scratch (`replace`); when some
 * frames of a video were read, it is a duplicate and only its failed frames are read again (`retry`).
 */
export function planAdd<F extends { name: string; hash: string }>(files: F[], photos: Pick<Photo, 'id' | 'hash' | 'status'>[]): { add: F[]; dupes: F[]; retry: string[]; replace: string[] } {
  const onList = new Map<string, Pick<Photo, 'id' | 'hash' | 'status'>[]>();
  for (const p of photos) if (p.hash) onList.set(p.hash, [...(onList.get(p.hash) ?? []), p]);
  const add: F[] = [], dupes: F[] = [], retry: string[] = [], replace: string[] = [];
  const batch = new Set<string>();
  for (const f of files) {
    const there = onList.get(f.hash) ?? [];
    const failed = there.filter((p) => p.status === 'failed').map((p) => p.id);
    if (batch.has(f.hash)) dupes.push(f);
    else if (failed.length === there.length) { add.push(f); replace.push(...failed); }
    else { dupes.push(f); retry.push(...failed); }
    batch.add(f.hash);
  }
  return { add, dupes, retry, replace };
}

/** Plain words for the duplicates, e.g. "Already added: kitchen-1.jpg, sofa.jpg". */
export function alreadyAdded(names: string[]): string {
  if (!names.length) return '';
  const shown = names.slice(0, 3).join(', ');
  return `Already added: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ''}.`;
}
