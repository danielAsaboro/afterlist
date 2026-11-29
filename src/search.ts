import { KINDS, KIND_ALIASES, ROOMS, ROOM_ALIASES, type Room } from './vocab';
import type { Item } from './inventory';

/**
 * Search the household's own list, on this device: no model, no network.
 * Same rules on Android (`Search.kt`) and iOS (`Search.swift`).
 */

/** Filler words people type or say around what they are looking for. */
export const STOP = new Set(['where', 'is', 'are', 'was', 'were', 'my', 'mine', 'our', 'the', 'a', 'an', 'find', 'show', 'me', 'search', 'look', 'looking', 'for', 'in', 'on', 'at', 'of', 'i', 'we', 'had', 'have', 'has', 'did', 'do', 'what', 'which', 'any', 'all', 'with', 'and', 'to', 'it', 'that', 'this', 'its', 'some', 'price', 'room', 'please']);

/** Lowercase, no accents, letters and digits only, single spaces. */
export const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Crude English singular, good enough to match "chairs" to "chair" and "shelves" to "shelve". */
export function stem(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(s|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export interface Query { room?: Room; kinds: string[]; terms: string[] }

const words = (s: string) => norm(s).split(' ').filter(Boolean);
/** Room names and kind names longest first, so "dining table" wins over "dining". */
const ROOM_NAMES: [string, Room][] = [...ROOMS.filter((r) => r !== 'other').map((r) => [r, r] as [string, Room]), ...Object.entries(ROOM_ALIASES)].sort((a, b) => b[0].length - a[0].length);
const KIND_NAMES = [...KINDS].sort((a, b) => b.length - a.length);

/** What the owner typed or said, split into a room (if they named one), kinds it points at, and words to match. */
export function parseQuery(q: string): Query {
  let rest = ` ${norm(q)} `;
  const kinds: string[] = [];
  // Whole kind names first ("coffee table"), so a room alias inside one ("dining" in "dining table") stays a kind.
  for (const k of KIND_NAMES) if (rest.includes(` ${k} `)) kinds.push(k);
  let room: Room | undefined;
  for (const [name, r] of ROOM_NAMES) {
    if (kinds.some((k) => k.includes(name))) continue;
    if (rest.includes(` ${name} `)) { room = r; rest = rest.replace(` ${name} `, ' '); break; }
  }
  const terms = [...new Set(rest.split(' ').filter((w) => w && !STOP.has(w)).map(stem))];
  for (const t of terms) for (const k of KIND_ALIASES[t] ?? []) if (!kinds.includes(k)) kinds.push(k);
  return { room, kinds, terms };
}

/** At most one letter added, dropped or changed: catches typos and misheard speech. */
export function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** How well one query word fits an item's words: 2 exact, 1.5 start of a word, 1 one letter off, 0 none. */
function fit(term: string, hay: string[]): number {
  if (hay.includes(term)) return 2;
  if (term.length >= 3 && hay.some((w) => w.startsWith(term))) return 1.5;
  if (term.length >= 4 && hay.some((w) => w.length >= 4 && near(term, w))) return 1;
  return 0;
}

export interface Hit { item: Item; score: number; matched: number }

/**
 * Items that fit the query, best first. A named room narrows to that room; a room alone lists it.
 * An item fits when at least one word matches its name, kind or make and model, or a word means its kind ("couch" → sofa).
 */
export function searchItems(q: string, items: Item[]): Hit[] {
  const pq = parseQuery(q);
  if (!pq.terms.length && !pq.kinds.length && !pq.room) return [];
  const hits = rank(pq, items);
  // "Office chair" may mean a chair anywhere: with nothing in that room, the room's words become words to match.
  if (!hits.length && pq.room && pq.terms.length) return rank({ ...parseQuery(q), room: undefined, terms: [...new Set(words(q).filter((w) => !STOP.has(w)).map(stem))] }, items);
  return hits;
}

function rank(pq: Query, items: Item[]): Hit[] {
  const hits: Hit[] = [];
  for (const item of items) {
    if (pq.room && item.room !== pq.room) continue;
    const hay = words([item.label ?? '', item.kind, item.price?.make ?? '', item.price?.model ?? ''].join(' ')).map(stem);
    let score = 0, matched = 0;
    for (const t of pq.terms) {
      const f = Math.max(fit(t, hay), (KIND_ALIASES[t] ?? []).includes(item.kind as never) ? 2 : 0);
      if (f) { score += f; matched++; }
    }
    if (!pq.terms.length && !matched) { hits.push({ item, score: 1, matched: 0 }); continue; } // room alone
    if (matched) hits.push({ item, score, matched });
  }
  const rejected = (h: Hit) => (h.item.decision === 'reject' ? 1 : 0);
  return hits.sort((a, b) => rejected(a) - rejected(b) || b.matched - a.matched || b.score - a.score || a.item.room.localeCompare(b.item.room) || (a.item.label ?? a.item.kind).localeCompare(b.item.label ?? b.item.kind));
}

/** The words sent to search shops: the owner's own, trimmed, at most 120 characters. Shown before sending. */
export const shopWords = (q: string) => q.replace(/\s+/g, ' ').trim().slice(0, 120);

/** A name for a new item from the owner's words, without "find my" and the like in front. */
export function labelFrom(q: string): string {
  const ws = shopWords(q).split(' ');
  while (ws.length > 1 && STOP.has(norm(ws[0]))) ws.shift();
  const s = ws.join(' ').replace(/[?.!]+$/, '').slice(0, 60);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
