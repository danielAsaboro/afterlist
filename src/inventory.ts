import type { Room } from './vocab';
import { DETECTOR_KINDS, SURE, group, type Box, type Sighting } from './group';

export type Source = 'on_device' | 'in_cloud';

export interface Photo {
  id: string;
  name: string;
  /** Object URL for display only; never uploaded. */
  url: string;
  room: Room;
  /** Device that found it, e.g. "This laptop". */
  device: string;
  status: 'waiting' | 'scanning' | 'done' | 'failed';
  ms?: number;
  source?: Source;
  error?: string;
  /** Kinds found in this photo with their count; confirmed=false means listed but not checked. */
  found: { kind: string; count: number; confirmed: boolean }[];
  /** Object boxes with embeddings, from the on-device detector. Never leave the device. */
  sightings?: Sighting[];
  /** SHA-256 of the original file, computed on this device (src/intake.ts); a video's frames share it. */
  hash?: string;
  /** Which frame of a video this is, from 0. */
  frame?: number;
}

/** Where one real object was seen: a box in a photo. */
export interface Seen { id: string; photoId: string; box: Box }

export interface Price {
  make: string;
  model: string;
  usd: number;
  sources: { title: string; uri: string }[];
  source: Source;
  bytesSent: number;
  /** The owner's verdict on the cloud's candidate: this exact product, or a comparable one. */
  match?: 'exact' | 'close';
  url?: string;
  why?: string;
}

export interface Item {
  key: string;
  room: Room;
  kind: string;
  /** Free name when added by voice or text, e.g. "Yamaha upright piano". */
  label?: string;
  count: number;
  photoIds: string[];
  devices: string[];
  confirmed: boolean;
  decision: 'pending' | 'keep' | 'reject';
  price?: Price;
  /** A price the web suggested from words only. Not counted anywhere until the owner accepts it (it then becomes [price]). */
  suggested?: Suggested;
  /** Why the last suggestion failed; the price stays blank with a retry. */
  suggestError?: string;
  manualUsd?: number;
  origin: 'photo' | 'spoken' | 'shared';
  /** One entry per real object told apart across photos; each lists where it was seen, best view first. */
  objects?: Seen[][];
  /** Two views that may be the same object; the owner settles it. */
  unsure?: { a: Seen; b: Seen; sim: number }[];
}

/** One suggested replacement from a words-only web search, with where it came from. */
export interface Suggested { make: string; model: string; usd: number; url: string; why: string; sources: { title: string; uri: string }[]; source: Source; bytesSent: number }

/** An accepted suggestion becomes a comparable price: the owner never said it is the exact product. */
export const acceptSuggested = (s: Suggested): Price => ({ make: s.make, model: s.model, usd: s.usd, sources: s.sources, source: s.source, bytesSent: s.bytesSent, match: 'close', url: s.url || undefined, why: s.why || undefined });

export const itemKey = (room: string, kind: string, label?: string) => `${room}|${kind}|${label ?? ''}`.toLowerCase();

/**
 * Merge per-photo findings into one list.
 * The same kind in the same room across many photos is one item (the couch in 14 photos is one couch);
 * its count is the largest count seen in any single photo, not the sum,
 * unless the detector tells more objects apart across photos (two different chairs in two photos are two).
 * Spoken or typed items and user decisions survive a re-merge.
 */
export function mergeItems(photos: Photo[], previous: Item[], answers: Record<string, boolean> = {}): Item[] {
  const byKey = new Map<string, Item>();
  const sightings = new Map<string, Sighting[]>();
  for (const p of photos) {
    if (p.status !== 'done') continue;
    for (const f of p.found) {
      const key = itemKey(p.room, f.kind);
      const it = byKey.get(key) ?? { key, room: p.room, kind: f.kind, count: 0, photoIds: [], devices: [], confirmed: false, decision: 'pending', origin: 'photo' as const };
      it.count = Math.max(it.count, f.count);
      if (!it.photoIds.includes(p.id)) it.photoIds.push(p.id);
      if (!it.devices.includes(p.device)) it.devices.push(p.device);
      // Confirmed when the yes/no check passed, or when two photos agree.
      it.confirmed = it.confirmed || f.confirmed || it.photoIds.length >= 2;
      byKey.set(key, it);
    }
    // Each box goes to the first kind it can stand for that this photo's scan also found.
    const kinds = new Set(p.found.map((f) => f.kind));
    for (const s of p.sightings ?? []) {
      const kind = DETECTOR_KINDS[s.label]?.find((k) => kinds.has(k));
      if (!kind) continue;
      const key = itemKey(p.room, kind);
      sightings.set(key, [...(sightings.get(key) ?? []), s]);
    }
  }
  const seen = (s: Sighting): Seen => ({ id: s.id, photoId: s.photoId, box: s.box });
  for (const [key, list] of sightings) {
    const it = byKey.get(key)!;
    const g = group(list, answers);
    // A faint box seen once is too weak to add an object; seen twice, or clearly once, it counts.
    it.objects = g.groups.filter((x) => x.length > 1 || x[0].score >= SURE).map((x) => x.map(seen));
    it.unsure = g.unsure.map((u) => ({ a: seen(u.a), b: seen(u.b), sim: u.sim }));
    // Told-apart objects can raise the count above any single photo's, never lower it.
    it.count = Math.max(it.count, it.objects.length);
    it.confirmed = true;
  }
  for (const old of previous) {
    const now = byKey.get(old.key);
    if (now) {
      now.decision = old.decision;
      now.price = old.price;
      now.suggested = old.suggested;
      now.suggestError = old.suggestError;
      now.manualUsd = old.manualUsd;
    } else if (old.origin === 'spoken') {
      byKey.set(old.key, old);
    }
  }
  return [...byKey.values()].sort((a, b) => a.room.localeCompare(b.room) || a.kind.localeCompare(b.kind));
}

/** A list shared from another device: item fields only, never photos. */
export interface SharedList { app: 'afterlist'; version: 1; device: string; items: Item[] }

export function toShared(items: Item[], device: string): SharedList {
  return { app: 'afterlist', version: 1, device, items: items.filter((i) => i.decision !== 'reject').map(({ suggested: _s, suggestError: _e, ...i }) => ({ ...i, photoIds: i.photoIds.map((id) => `${device}:${id}`), devices: i.devices.length ? i.devices : [device] })) };
}

export function parseShared(json: string): SharedList {
  const s = JSON.parse(json) as SharedList;
  if (s?.app !== 'afterlist' || !Array.isArray(s.items)) throw new Error('Not an Afterlist file');
  return s;
}

/**
 * Lists from other devices are kept apart and combined for display, so a re-scan here never drops them.
 * Same room + kind (+ name): one item; count is the largest; devices and photo proof add up.
 */
export function combine(local: Item[], shared: Item[]): Item[] {
  const out = new Map(local.map((i) => [i.key, { ...i, devices: [...i.devices], photoIds: [...i.photoIds] }]));
  for (const s of shared) {
    const it = out.get(s.key);
    if (!it) { out.set(s.key, { ...s, origin: s.origin === 'spoken' ? 'spoken' : 'shared' }); continue; }
    it.count = Math.max(it.count, s.count);
    for (const d of s.devices) if (!it.devices.includes(d)) it.devices.push(d);
    for (const id of s.photoIds) if (!it.photoIds.includes(id)) it.photoIds.push(id);
    it.confirmed = it.confirmed || s.confirmed;
    if (it.decision === 'pending') it.decision = s.decision;
    it.price ??= s.price;
    it.manualUsd ??= s.manualUsd;
  }
  return [...out.values()].sort((a, b) => a.room.localeCompare(b.room) || a.kind.localeCompare(b.kind));
}

export const unitPrice = (it: Item) => it.manualUsd ?? it.price?.usd;
export const lineTotal = (it: Item) => (unitPrice(it) ?? 0) * it.count;

export interface PolicyResult {
  listed: number;
  priced: number;
  unpriced: number;
  /** Paid without any list (California SB 495: 60% of the contents limit, up to $350,000, after a total loss). */
  advance: number;
  /** What the kept, priced items support beyond the advance, capped at the limit. */
  unlocks: number;
}

/** California SB 495 pays this share of the contents limit, up to the cap, without a list. Remote Config can update both. */
export function policy(items: Item[], limit: number, californiaTotalLoss: boolean, noList = { share: 0.6, cap: 350_000 }): PolicyResult {
  const kept = items.filter((i) => i.decision === 'keep');
  const listed = kept.reduce((s, i) => s + lineTotal(i), 0);
  const advance = californiaTotalLoss ? Math.min(noList.share * limit, noList.cap) : 0;
  const supported = Math.min(listed, limit);
  return {
    listed,
    priced: kept.filter((i) => unitPrice(i) !== undefined).length,
    unpriced: kept.filter((i) => unitPrice(i) === undefined).length,
    advance,
    unlocks: Math.max(0, supported - advance),
  };
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Room-by-room list in the shape United Policyholders recommends (no required form; like items grouped). */
export function toCsv(items: Item[], photos: Photo[]): string {
  const names = new Map(photos.map((p) => [p.id, p.name]));
  const rows = [['Room', 'Item', 'Make / model', 'Match', 'Quantity', 'Unit replacement price (USD)', 'Line total (USD)', 'Price source', 'Proof (photos)', 'Found on']];
  for (const it of items.filter((i) => i.decision === 'keep')) {
    const mm = it.price ? [it.price.make, it.price.model].filter(Boolean).join(' ') : '';
    rows.push([
      it.room, it.label ?? it.kind, mm, it.price?.match === 'exact' ? 'Exact' : it.price ? 'Comparable' : '', String(it.count),
      unitPrice(it)?.toFixed(2) ?? '', lineTotal(it) ? lineTotal(it).toFixed(2) : '',
      it.manualUsd !== undefined ? 'Entered by owner' : it.price?.url || it.price?.sources[0]?.uri || '',
      it.origin === 'spoken' ? 'Owner statement' : it.photoIds.map((id) => names.get(id) ?? id).join('; '),
      it.devices.join('; '),
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

/** One product the cloud thinks the crop shows. The owner decides whether it is exact or only comparable. */
export interface Candidate { make: string; model: string; usd: number; url: string; why: string }

/** The model replies with JSON somewhere in its text (search grounding rules out a response schema). */
export function parseCandidates(text: string): Candidate[] {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) return [];
  let json: { candidates?: Partial<Candidate>[] };
  try { json = JSON.parse(text.slice(a, b + 1)); } catch { return []; }
  return (Array.isArray(json.candidates) ? json.candidates : []).flatMap((c) => cleanCandidate(c) ?? []).slice(0, 3);
}

/** One candidate from model JSON: a positive price, trimmed text, and a link only if it is http(s). */
export function cleanCandidate(c: Partial<Candidate> | undefined): Candidate | undefined {
  if (typeof c?.usd !== 'number' || !(c.usd > 0)) return undefined;
  return { make: String(c.make ?? '').trim(), model: String(c.model ?? '').trim(), usd: Math.round(c.usd), url: /^https?:\/\//.test(String(c.url ?? '')) ? String(c.url) : '', why: String(c.why ?? '').trim() };
}

/** Printed text read on the device: trimmed of quotes, and dropped unless it has at least two letters or digits. */
export function cleanPrinted(text: string): string {
  const t = text.replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '').replace(/\s+/g, ' ').slice(0, 80);
  return /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(t) ? t : '';
}
