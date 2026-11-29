import type { Source } from './inventory';
import { isKind, isRoom, type Room } from './vocab';

/** One model call: its JSON text, where it really ran, and the bytes it sent off the device. */
export interface Pass { text: string; source: Source; bytesSent: number }

/** Runs the two scan passes in one place: on this device, or in the cloud. */
export interface Runner {
  where: Source;
  list(base64: string): Promise<Pass>;
  count(base64: string, kinds: string[]): Promise<Pass>;
}

export interface ScanResult {
  room: Room;
  found: { kind: string; count: number; confirmed: boolean }[];
  ms: number;
  source: Source;
  calls: number;
  bytesSent: number;
}

/**
 * Two passes. The first lists kinds from the closed vocabulary; the second asks how many of each are
 * clearly visible, and 0 drops the kind. A pass that ran anywhere but where the runner promised is an error.
 */
export async function twoPass(runner: Runner, base64: string, now: () => number = () => performance.now()): Promise<ScanResult> {
  const t0 = now();
  const check = (p: Pass) => { if (p.source !== runner.where) throw new Error(runner.where === 'on_device' ? 'Scan did not run on this device' : 'Scan did not run in the cloud'); return p; };
  const first = check(await runner.list(base64));
  const raw = JSON.parse(first.text) as { room?: string; kinds?: string[] };
  const kinds = [...new Set((raw.kinds ?? []).filter(isKind))].slice(0, 25);
  const room = isRoom(raw.room ?? '') ? (raw.room as Room) : 'other';
  if (!kinds.length) return { room, found: [], ms: Math.round(now() - t0), source: runner.where, calls: 1, bytesSent: first.bytesSent };
  const second = check(await runner.count(base64, kinds));
  const counts = JSON.parse(second.text) as Record<string, number>;
  const found = kinds.filter((k) => (counts[k] ?? 0) > 0).map((kind) => ({ kind, count: Math.max(0, Math.min(20, Math.round(counts[kind]))), confirmed: true }));
  return { room, found, ms: Math.round(now() - t0), source: runner.where, calls: 2, bytesSent: first.bytesSent + second.bytesSent };
}

/**
 * The owner's yes to scanning one batch of photos in the cloud. Held in memory only: never saved,
 * never carried to the next batch, and each photo's yes is used up by its one scan.
 */
export class CloudConsent {
  private ids = new Set<string>();
  grant(ids: Iterable<string>) { for (const id of ids) this.ids.add(id); }
  has(id: string) { return this.ids.has(id); }
  /** Spends the yes for this photo; true only if there was one. */
  take(id: string) { return this.ids.delete(id); }
  clear() { this.ids.clear(); }
}

export class NeedsConsent extends Error {
  constructor() { super('No on-device model, and no yes to scan in the cloud'); }
}

/**
 * On this device whenever a model is ready. In the cloud only when there is no on-device model at all
 * and the owner said yes for this photo. Otherwise nothing runs.
 */
export async function scanGated(id: string, base64: string, o: { deviceReady: boolean; noDeviceModel: boolean; consent: CloudConsent; device: Runner; cloud: Runner }): Promise<ScanResult> {
  if (o.deviceReady) return twoPass(o.device, base64);
  if (o.noDeviceModel && o.consent.take(id)) return twoPass(o.cloud, base64);
  throw new NeedsConsent();
}

/** Bytes a call sends: the JPEG as decoded from base64, plus the prompt text. */
export const callBytes = (base64: string, prompt: string) => Math.floor((base64.replace(/=+$/, '').length * 3) / 4) + new TextEncoder().encode(prompt).length;
