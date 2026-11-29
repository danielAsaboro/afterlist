import { describe, expect, it } from 'vitest';
import { labelFrom, near, norm, parseQuery, searchItems, shopWords, stem } from './search';
import type { Item } from './inventory';

const item = (room: Item['room'], kind: string, extra: Partial<Item> = {}): Item => ({ key: `${room}|${kind}|${extra.label ?? ''}`, room, kind, count: 1, photoIds: ['p1'], devices: ['This laptop'], confirmed: true, decision: 'pending', origin: 'photo', ...extra });
const list = [
  item('living room', 'piano', { label: 'Yamaha upright piano', origin: 'spoken', photoIds: [] }),
  item('living room', 'sofa'),
  item('living room', 'coffee table'),
  item('kitchen', 'coffee machine'),
  item('bedroom', 'television'),
  item('living room', 'television', { price: { make: 'Samsung', model: 'QN65', usd: 900, sources: [], source: 'in_cloud', bytesSent: 0 } }),
  item('office', 'desk'),
  item('bedroom', 'chair', { decision: 'reject' }),
  item('dining room', 'chair'),
];
const names = (q: string) => searchItems(q, list).map((h) => `${h.item.room}/${h.item.label ?? h.item.kind}`);

describe('norm and stem', () => {
  it('drops case, accents and punctuation', () => expect(norm('  Mum’s Café-TABLE!! ')).toBe('mum s cafe table'));
  it('makes simple plurals singular', () => {
    expect(['chairs', 'dresses', 'boxes', 'batteries', 'glass', 'tv'].map(stem)).toEqual(['chair', 'dress', 'box', 'battery', 'glass', 'tv']);
  });
});

describe('near', () => {
  it('allows one letter added, dropped or changed', () => {
    expect(near('piano', 'pianos')).toBe(true);
    expect(near('sofa', 'sopa')).toBe(true);
    expect(near('guitar', 'gitar')).toBe(true);
    expect(near('sofa', 'soft')).toBe(true);
    expect(near('piano', 'patio')).toBe(false);
  });
});

describe('parseQuery', () => {
  it('finds a named room and drops filler words', () => {
    expect(parseQuery('Where is my TV in the lounge?')).toEqual({ room: 'living room', kinds: ['television'], terms: ['tv'] });
  });
  it('keeps a kind that contains a room word', () => {
    const q = parseQuery('dining table');
    expect(q.room).toBeUndefined();
    expect(q.kinds[0]).toBe('dining table');
    expect(q.terms).toEqual(['dining', 'table']);
  });
  it('maps everyday words to kinds', () => {
    expect(parseQuery('couch').kinds).toEqual(['sofa']);
    expect(parseQuery('lamps').kinds).toEqual(['table lamp', 'floor lamp']);
  });
});

describe('searchItems', () => {
  it('finds an item by its own name, wherever it is', () => expect(names('piano')).toEqual(['living room/Yamaha upright piano']));
  it('matches brand words in a spoken name', () => expect(names('the yamaha')).toEqual(['living room/Yamaha upright piano']));
  it('matches everyday words for a kind', () => expect(names('couch')).toEqual(['living room/sofa']));
  it('narrows to a named room', () => expect(names('tv in the bedroom')).toEqual(['bedroom/television']));
  it('matches make and model from a price', () => expect(names('samsung')).toEqual(['living room/television']));
  it('ranks the item that matches every word first', () => expect(names('coffee table')[0]).toBe('living room/coffee table'));
  it('lists a room when only a room is named', () => expect(names('kitchen')).toEqual(['kitchen/coffee machine']));
  it('forgives a typo or misheard word', () => expect(names('pianno')).toEqual(['living room/Yamaha upright piano']));
  it('puts items marked Not ours last', () => expect(names('chairs')).toEqual(['dining room/chair', 'bedroom/chair']));
  it('treats a room word as a plain word when that room has no match', () => expect(names('office chair')).toEqual(['dining room/chair', 'bedroom/chair']));
  it('returns nothing for filler or unknown words', () => {
    expect(names('where is my')).toEqual([]);
    expect(names('trampoline')).toEqual([]);
  });
});

describe('shop words and labels', () => {
  it('sends the owner’s words, trimmed and capped', () => {
    expect(shopWords('  Yamaha   U1 piano ')).toBe('Yamaha U1 piano');
    expect(shopWords('x'.repeat(200))).toHaveLength(120);
  });
  it('names a new item without filler in front', () => expect(labelFrom('find my Yamaha U1 piano?')).toBe('Yamaha U1 piano'));
});
