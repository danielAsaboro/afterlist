import type { Room } from './vocab';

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
}

export interface Price {
  make: string;
  model: string;
  usd: number;
  sources: { title: string; uri: string }[];
  source: Source;
  bytesSent: number;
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
  manualUsd?: number;
  origin: 'photo' | 'spoken';
}

export const itemKey = (room: string, kind: string, label?: string) => `${room}|${kind}|${label ?? ''}`.toLowerCase();

/**
 * Merge per-photo findings into one list.
 * The same kind in the same room across many photos is one item (the couch in 14 photos is one couch);
 * its count is the largest count seen in any single photo, not the sum.
 * Spoken or typed items and user decisions survive a re-merge.
 */
export function mergeItems(photos: Photo[], previous: Item[]): Item[] {
  const byKey = new Map<string, Item>();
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
  }
  for (const old of previous) {
    const now = byKey.get(old.key);
    if (now) {
      now.decision = old.decision;
      now.price = old.price;
      now.manualUsd = old.manualUsd;
    } else if (old.origin === 'spoken') {
      byKey.set(old.key, old);
    }
  }
  return [...byKey.values()].sort((a, b) => a.room.localeCompare(b.room) || a.kind.localeCompare(b.kind));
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

export function policy(items: Item[], limit: number, californiaTotalLoss: boolean): PolicyResult {
  const kept = items.filter((i) => i.decision === 'keep');
  const listed = kept.reduce((s, i) => s + lineTotal(i), 0);
  const advance = californiaTotalLoss ? Math.min(0.6 * limit, 350_000) : 0;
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
  const rows = [['Room', 'Item', 'Make / model', 'Quantity', 'Unit replacement price (USD)', 'Line total (USD)', 'Price source', 'Proof (photos)', 'Found on']];
  for (const it of items.filter((i) => i.decision === 'keep')) {
    const mm = it.price ? [it.price.make, it.price.model].filter(Boolean).join(' ') : '';
    rows.push([
      it.room, it.label ?? it.kind, mm, String(it.count),
      unitPrice(it)?.toFixed(2) ?? '', lineTotal(it) ? lineTotal(it).toFixed(2) : '',
      it.manualUsd !== undefined ? 'Entered by owner' : it.price?.sources[0]?.uri ?? '',
      it.origin === 'spoken' ? 'Owner statement' : it.photoIds.map((id) => names.get(id)).join('; '),
      it.devices.join('; '),
    ]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}
