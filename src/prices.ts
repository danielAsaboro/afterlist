// Price suggestions for kept items: words only (what the item is and which room), never a photo.
// Pure: the batching, the exact words sent, the prompt and the reply parsing. The cloud call is in firebase.ts.
import { cleanCandidate, unitPrice, type Candidate, type Item } from './inventory';
import { ROOMS } from './vocab';

/** At most this many items per call; a room with more is split. Keeps replies short and quota low. */
export const PER_CALL = 8;

/** What the owner sees and what is sent for one item: its name (the owner's own label, or the scan's kind) and its room. */
export const priceWords = (it: Pick<Item, 'label' | 'kind' | 'room'>) => `${(it.label ?? it.kind).replace(/\s+/g, ' ').trim().slice(0, 60)} (${it.room})`;

/** Kept, no price yet (from the web or the owner), no suggestion waiting for the owner. */
export const needsPrice = (it: Item) => it.decision === 'keep' && unitPrice(it) === undefined && !it.suggested;

/** One call: items of one room, in list order, at most [max]. */
export interface PriceBatch { room: Item['room']; items: Item[] }

/** Items that need a price, one batch per room (rooms in their usual order), split at [max]. Duplicate keys go once. */
export function priceBatches(items: Item[], max = PER_CALL): PriceBatch[] {
  const seen = new Set<string>();
  const todo = items.filter((i) => needsPrice(i) && !seen.has(i.key) && seen.add(i.key));
  const out: PriceBatch[] = [];
  for (const room of ROOMS) {
    const inRoom = todo.filter((i) => i.room === room);
    for (let n = 0; n < inRoom.length; n += max) out.push({ room, items: inRoom.slice(n, n + max) });
  }
  return out;
}

/** The exact words that leave the device for one batch, one line per item. Their UTF-8 size is what the ledger counts. */
export const batchWords = (b: Pick<PriceBatch, 'items'>) => b.items.map(priceWords).join('\n');

/**
 * The fixed instructions come first and the item lines last, so every batch shares the same opening text
 * (the part Gemini's implicit cache can reuse once a prompt is long enough).
 */
export const PRICE_PROMPT = (lines: string[]) => `The owner of a home lost in a fire, flood or burglary must list belongings on a home insurance contents claim. Each numbered line at the end is one item and the room it was in.
For each item, find a typical new replacement product for sale today. Search shops and makers' catalogues.
Reply with only this JSON, no prose:
{"items":[{"n":number,"make":string,"model":string,"usd":number,"url":string,"why":string}]}
One entry per item, n is the item's line number. usd is the price of a new one today in the United States. url is the product page you found. why says in under 12 words why it is a fair replacement. Leave an item out if you found nothing.

Items:
${lines.map((l, n) => `${n + 1}. ${l}`).join('\n')}`;

/** The reply in line order: a candidate per item, or undefined where the model found nothing usable. */
export function parseSuggestions(text: string, count: number): (Candidate | undefined)[] {
  const out: (Candidate | undefined)[] = Array.from({ length: count }, () => undefined);
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) return out;
  let json: { items?: (Partial<Candidate> & { n?: unknown })[] };
  try { json = JSON.parse(text.slice(a, b + 1)); } catch { return out; }
  for (const raw of Array.isArray(json.items) ? json.items : []) {
    const n = Number(raw?.n);
    if (!Number.isInteger(n) || n < 1 || n > count || out[n - 1]) continue;
    out[n - 1] = cleanCandidate(raw);
  }
  return out;
}
