import { describe, expect, it } from 'vitest';
import { PRICE_PROMPT, batchWords, needsPrice, parseSuggestions, priceBatches, priceWords } from './prices';
import { acceptSuggested, mergeItems, parseCandidates, policy, toShared, type Item, type Suggested } from './inventory';

const item = (room: Item['room'], kind: string, extra: Partial<Item> = {}): Item => ({ key: `${room}|${kind}|${extra.label ?? ''}`, room, kind, count: 1, photoIds: ['p1'], devices: ['This laptop'], confirmed: true, decision: 'keep', origin: 'photo', ...extra });
const sug: Suggested = { make: 'IKEA', model: 'KIVIK', usd: 899, url: 'https://ikea.example/kivik', why: 'Three-seat fabric sofa', sources: [], source: 'in_cloud', bytesSent: 20 };

describe('priceWords', () => {
  it('sends the kind and the room', () => expect(priceWords(item('living room', 'sofa'))).toBe('sofa (living room)'));
  it("prefers the owner's own label", () => expect(priceWords(item('living room', 'piano', { label: 'Yamaha  upright piano' }))).toBe('Yamaha upright piano (living room)'));
  it('never carries photo ids, devices or counts', () => {
    const w = batchWords({ items: [item('kitchen', 'kettle', { photoIds: ['IMG_0042.jpg'], devices: ['Phone'], count: 3 })] });
    expect(w).toBe('kettle (kitchen)');
    expect(w).not.toMatch(/IMG|Phone|3/);
  });
});

describe('needsPrice and priceBatches', () => {
  const list = [
    item('kitchen', 'kettle'),
    item('living room', 'sofa'),
    item('living room', 'lamp', { decision: 'pending' }),
    item('living room', 'rug', { decision: 'reject' }),
    item('living room', 'television', { price: { make: 'S', model: 'Q', usd: 900, sources: [], source: 'in_cloud', bytesSent: 0 } }),
    item('living room', 'armchair', { manualUsd: 300 }),
    item('living room', 'bookcase', { suggested: sug }),
    item('bedroom', 'bed'),
  ];
  it('only kept items with no price and no waiting suggestion', () => expect(list.filter(needsPrice).map((i) => i.kind)).toEqual(['kettle', 'sofa', 'bed']));
  it('one batch per room, rooms in their usual order', () => expect(priceBatches(list).map((b) => [b.room, b.items.map((i) => i.kind)])).toEqual([['living room', ['sofa']], ['bedroom', ['bed']], ['kitchen', ['kettle']]]));
  it('splits a big room and drops duplicate keys', () => {
    const many = Array.from({ length: 10 }, (_, n) => item('office', `thing ${n}`));
    const b = priceBatches([...many, many[0]], 4);
    expect(b.map((x) => x.items.length)).toEqual([4, 4, 2]);
  });
  it('nothing to do, no calls', () => expect(priceBatches([item('kitchen', 'kettle', { manualUsd: 20 })])).toEqual([]));
});

describe('PRICE_PROMPT', () => {
  it('numbers the lines and asks for the shared candidate fields', () => {
    const p = PRICE_PROMPT(['sofa (living room)', 'lamp (living room)']);
    expect(p).toContain('1. sofa (living room)\n2. lamp (living room)');
    expect(p).toContain('"n":number,"make":string,"model":string,"usd":number,"url":string,"why":string');
  });
  it('keeps the instructions identical across batches and puts the items last', () => {
    const a = PRICE_PROMPT(['sofa (living room)']), b = PRICE_PROMPT(['kettle (kitchen)', 'toaster (kitchen)']);
    const head = a.slice(0, a.indexOf('Items:'));
    expect(b.startsWith(head)).toBe(true);
    expect(a.endsWith('1. sofa (living room)')).toBe(true);
  });
});

describe('parseSuggestions', () => {
  it('maps entries to their line, in order, around prose', () => {
    const r = parseSuggestions('Here:\n```json\n{"items":[{"n":2,"make":"IKEA","model":"HEKTAR","usd":49.6,"url":"https://ikea.example/h","why":"Floor lamp"},{"n":1,"make":"IKEA","model":"KIVIK","usd":899,"url":"https://ikea.example/k","why":"Sofa"}]}\n```', 2);
    expect(r.map((c) => c?.model)).toEqual(['KIVIK', 'HEKTAR']);
    expect(r[1]?.usd).toBe(50);
  });
  it('leaves gaps for missing, bad, duplicate or out-of-range entries', () => {
    const r = parseSuggestions('{"items":[{"n":1,"usd":0},{"n":3,"usd":10},{"n":2,"usd":20,"url":"javascript:alert(1)"},{"n":2,"usd":99},{"n":"x","usd":5}]}', 3);
    expect(r[0]).toBeUndefined();
    expect(r[1]).toEqual({ make: '', model: '', usd: 20, url: '', why: '' });
    expect(r[2]?.usd).toBe(10);
  });
  it('garbage gives all gaps', () => {
    expect(parseSuggestions('no json', 2)).toEqual([undefined, undefined]);
    expect(parseSuggestions('{bad', 1)).toEqual([undefined]);
  });
  it('parseCandidates still behaves after sharing cleanCandidate', () => expect(parseCandidates('{"candidates":[{"usd":-1},{"make":" A ","usd":5,"url":"ftp://x"}]}')).toEqual([{ make: 'A', model: '', usd: 5, url: '', why: '' }]));
});

describe('a suggestion is never applied silently', () => {
  it('does not count in the claim until accepted', () => {
    const it0 = item('living room', 'sofa', { suggested: sug });
    expect(policy([it0], 100000, false)).toMatchObject({ listed: 0, unpriced: 1 });
    const accepted = { ...it0, suggested: undefined, price: acceptSuggested(sug) };
    expect(policy([accepted], 100000, false)).toMatchObject({ listed: 899, priced: 1 });
    expect(accepted.price.match).toBe('close');
    expect(accepted.price.url).toBe('https://ikea.example/kivik');
  });
  it('survives a re-merge and is not shared with other devices', () => {
    const photo = { id: 'p1', name: 'a.jpg', url: '', room: 'living room' as const, device: 'This laptop', status: 'done' as const, found: [{ kind: 'sofa', count: 1, confirmed: true }] };
    const prev = [item('living room', 'sofa', { suggested: sug, suggestError: undefined })];
    expect(mergeItems([photo], prev)[0].suggested).toEqual(sug);
    expect(toShared(prev, 'Laptop').items[0]).not.toHaveProperty('suggested');
  });
});
