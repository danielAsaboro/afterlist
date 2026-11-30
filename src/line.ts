import { KINDS, KIND_ALIASES, ROOMS, ROOM_ALIASES, type Room } from './vocab';
import { norm, stem } from './search';

/**
 * A spoken or typed line → fields, on this device, with no model at all.
 * Used when there is no on-device model, so adding what the owner said never fails.
 * Same rules on Android (`Line.kt`) and iOS (`Line.swift`), tested in `line.test.ts`.
 */
export interface Fields { room: Room; kind: string; name: string; count: number; usd?: number }

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, dozen: 12 };
/** Words after a number that make it a size, not how many ("65 inch TV", "3 seater sofa"). */
const UNITS = new Set(['inch', 'inches', 'in', 'cm', 'mm', 'ft', 'foot', 'feet', 'm', 'l', 'litre', 'liter', 'kg', 'lb', 'lbs', 'gb', 'tb', 'w', 'watt', 'watts', 'seater', 'seat', 'piece', 'pc', 'year', 'years', 'yr', 'speed', 'burner', 'door', 'drawer', 'k']);
/** Words before a room that join it to the item ("in the living room"). */
const PREPS = new Set(['in', 'from', 'at', 'on']);
const DETS = new Set(['the', 'my', 'our', 'their', 'his', 'her', 'a']);
/** Said in front of the item, not part of its name. */
const LEAD = [['i', 'had'], ['we', 'had'], ['i', 'have'], ['we', 'have'], ['there', 'was'], ['there', 'were'], ['add'], ['a'], ['an'], ['the'], ['some']];

const ROOM_NAMES: [string[], Room][] = [...ROOMS.filter((r) => r !== 'other').map((r) => [r, r] as [string, Room]), ...Object.entries(ROOM_ALIASES)]
  .map(([n, r]) => [n.split(' '), r] as [string[], Room]).sort((a, b) => b[0].length - a[0].length || b[0].join(' ').length - a[0].join(' ').length);
/** Kind names, and each half of an "x or y" kind ("hair dryer", "straightener"), as stemmed words. */
const KIND_PHRASES: [string[], string][] = KINDS.flatMap((k) => [k, ...(k.includes(' or ') ? k.split(' or ').filter((h) => h !== 'ceiling') : [])].map((p) => [p.split(' ').map(stem), k] as [string[], string]));

const at = (hay: string[], needle: string[], from = 0) => {
  for (let i = from; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return i;
  return -1;
};

interface Tok { raw: string; w: string; gone?: boolean }

export function parseLineOnDevice(line: string): Fields {
  let text = line.replace(/\s+/g, ' ').trim();
  // 1. Price: "$900", "$1,200.50", "900 dollars", "for $45 each", "$90 for both".
  let usd: number | undefined;
  let total = false;
  const pm = text.match(/(?:\b(?:for|cost|costs|paid|worth|at|about|around)\s+)?(?:\$\s?(\d[\d,]*(?:\.\d{1,2})?)|\b(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|usd|bucks)\b|\busd\s?(\d[\d,]*(?:\.\d{1,2})?))(\s+(?:each|apiece|a piece|total|in total|altogether|for (?:both|all|the lot|all of them)))?/i);
  if (pm) {
    const n = Number((pm[1] ?? pm[2] ?? pm[3]).replace(/,/g, ''));
    if (n > 0) usd = n;
    total = Boolean(pm[4] && !/each|apiece|piece/i.test(pm[4]));
    text = `${text.slice(0, pm.index)} ${text.slice(pm.index! + pm[0].length)}`.replace(/\s+/g, ' ').trim();
  }
  const toks: Tok[] = text.split(' ').filter(Boolean).map((raw) => ({ raw, w: norm(raw.replace(/['’]/g, '')).replace(/ /g, '') }));
  const ws = toks.map((t) => t.w);
  const stems = ws.map(stem);

  // 2. Kind: the longest kind name; else an everyday word for one, the last one said (the head noun).
  let kind = 'other', kindAt = -1, kindLen = 0;
  for (const [p, k] of KIND_PHRASES) {
    const i = at(stems, p);
    if (i >= 0 && (p.length > kindLen || (p.length === kindLen && i > kindAt))) { kind = k; kindAt = i; kindLen = p.length; }
  }
  if (kind === 'other') {
    for (let i = 0; i < ws.length; i++) {
      const k = (KIND_ALIASES[ws[i]] ?? KIND_ALIASES[stems[i]])?.[0];
      if (k) { kind = k; kindAt = i; kindLen = 1; }
    }
  }

  // 3. Room: a room name or everyday word, longest first, not inside the kind ("dining" in "dining table").
  let room: Room = 'other';
  for (const [n, r] of ROOM_NAMES) {
    let i = at(ws, n);
    while (i >= 0 && kindAt >= 0 && i < kindAt + kindLen && i + n.length > kindAt) i = at(ws, n, i + 1);
    if (i < 0) continue;
    room = r;
    // Drop it from the name when it reads as a place: after "in (the)", or set off at the start or end.
    let s = i;
    while (s > 0 && DETS.has(ws[s - 1])) s--;
    const prep = s > 0 && PREPS.has(ws[s - 1]);
    const end = i + n.length;
    const atEnd = end === toks.length || /[,;:]$/.test(toks[end - 1].raw) || /^[-–—(]/.test(toks[end]?.raw ?? '');
    const atStart = (i === 0 || /[,;:]$/.test(toks[i - 1].raw)) && (/[,;:]$/.test(toks[end - 1].raw) || end === toks.length);
    if (prep || atEnd || atStart) for (let j = prep ? s - 1 : i; j < end; j++) toks[j].gone = true;
    break;
  }

  // 4. Count: a number before the item ("four chairs", "2 lamps"), "a pair of", "x3"; never a size or a model number.
  let count = 1;
  const limit = kindAt >= 0 ? kindAt : Math.min(1, toks.length);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.gone) continue;
    const times = t.w.match(/^x(\d{1,2})$|^(\d{1,2})x$/);
    if (times) { count = Number(times[1] ?? times[2]); t.gone = true; break; }
    if (i > limit) continue;
    if ((ws[i] === 'pair' || ws[i] === 'couple') && ws[i + 1] === 'of') {
      count = 2; t.gone = toks[i + 1].gone = true;
      if (i > 0 && ws[i - 1] === 'a') toks[i - 1].gone = true;
      break;
    }
    if (ws[i] === 'half' && ws[i + 1] === 'a' && ws[i + 2] === 'dozen') { count = 6; t.gone = toks[i + 1].gone = toks[i + 2].gone = true; break; }
    const n = /^\d{1,2}$/.test(ws[i]) && /^\d+[,;:]?$/.test(t.raw) ? Number(ws[i]) : NUMBER_WORDS[ws[i]];
    if (n && n <= 50 && !UNITS.has(ws[i + 1] ?? '')) {
      count = n; t.gone = true;
      if (ws[i + 1] === 'of' && n === 12) toks[i + 1].gone = true; // "a dozen of"
      if (i > 0 && ws[i - 1] === 'a' && n === 12) toks[i - 1].gone = true;
      if (i > 1 && ws[i - 1] === 'of' && ['set', 'pack', 'box'].includes(ws[i - 2])) toks[i - 1].gone = toks[i - 2].gone = true;
      break;
    }
  }
  if (usd !== undefined && total && count > 1) usd = Math.round((usd / count) * 100) / 100;

  // 5. Name: the owner's own words, without what became the room, the count and the price.
  const kept = toks.filter((t) => !t.gone).map((t) => t.raw);
  while (kept.length > 1) {
    const lead = LEAD.find((l) => l.every((w, j) => norm(kept[j] ?? '') === w) && kept.length > l.length);
    if (!lead) break;
    kept.splice(0, lead.length);
  }
  let name = kept.join(' ').replace(/\s+([,;:.!?])/g, '$1').replace(/^[\s,;:.\-–—]+|[\s,;:.!?\-–—(]+$/g, '');
  name = name.replace(/\s+(?:in|from|at|on|and|with)$/i, '').trim().slice(0, 60);
  if (!norm(name)) name = kind === 'other' ? line.trim().slice(0, 60) : kind;
  // Capital first letter, but leave words like "iPhone" as said.
  if (!/^[a-z]+[A-Z]/.test(name)) name = name.charAt(0).toUpperCase() + name.slice(1);
  return { room, kind, name, count, ...(usd !== undefined ? { usd } : {}) };
}
