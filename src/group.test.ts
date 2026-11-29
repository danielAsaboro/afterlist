import { describe, expect, it } from 'vitest';
import { cosine, group, pairKey, type Sighting } from './group';
import { mergeItems, type Photo } from './inventory';

const box = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };
const s = (id: string, photoId: string, emb: number[], label = 'couch'): Sighting => ({ id, photoId, label, score: 0.8, box, emb });
// Unit vectors at a chosen cosine to [1, 0].
const at = (c: number) => [c, Math.sqrt(1 - c * c)];

describe('group', () => {
  it('joins the same object seen in two photos', () => {
    const g = group([s('a1', 'a', [1, 0]), s('b1', 'b', at(0.95))]);
    expect(g.groups).toHaveLength(1);
  });

  it('never joins two boxes from one photo, however alike', () => {
    const g = group([s('a1', 'a', [1, 0]), s('a2', 'a', [1, 0])]);
    expect(g.groups).toHaveLength(2);
    expect(g.unsure).toHaveLength(0);
  });

  it('keeps a twin pair apart: two chairs in one photo and both in the next make two chairs, not one', () => {
    const g = group([s('a1', 'a', [1, 0]), s('a2', 'a', [0, 1]), s('b1', 'b', at(0.97)), s('b2', 'b', [0.1, 0.995])]);
    expect(g.groups).toHaveLength(2);
    expect(g.groups.map((x) => x.map((y) => y.id).sort())).toEqual(expect.arrayContaining([['a1', 'b1'], ['a2', 'b2']]));
  });

  it('asks about a close but unsure pair, once', () => {
    const g = group([s('a1', 'a', [1, 0]), s('b1', 'b', at(0.5))]);
    expect(g.groups).toHaveLength(2);
    expect(g.unsure).toHaveLength(1);
  });

  it('lets the owner join or split, whatever the score', () => {
    const items = [s('a1', 'a', [1, 0]), s('b1', 'b', at(0.5))];
    expect(group(items, { [pairKey('a1', 'b1')]: true }).groups).toHaveLength(1);
    expect(group([s('a1', 'a', [1, 0]), s('b1', 'b', at(0.99))], { [pairKey('a1', 'b1')]: false }).groups).toHaveLength(2);
  });

  it('an owner "not the same" holds across a chain', () => {
    // a1~b1 is said apart; c1 looks like both. It may join one, never bridge the two.
    const g = group([s('a1', 'a', [1, 0]), s('b1', 'b', [1, 0]), s('c1', 'c', [1, 0])], { [pairKey('a1', 'b1')]: false });
    expect(g.groups).toHaveLength(2);
  });

  it('cosine ignores length', () => {
    expect(cosine([2, 0], [5, 0])).toBeCloseTo(1);
  });
});

describe('mergeItems with sightings', () => {
  const photo = (id: string, sightings: Sighting[]): Photo => ({ id, name: id, url: '', room: 'living room', device: 'This laptop', status: 'done', found: [{ kind: 'chair', count: 1, confirmed: false }], sightings });

  it('two different chairs, one per photo, are two chairs', () => {
    const items = mergeItems([photo('a', [s('a1', 'a', [1, 0], 'chair')]), photo('b', [s('b1', 'b', [0, 1], 'chair')])], []);
    expect(items[0].count).toBe(2);
    expect(items[0].objects).toHaveLength(2);
  });

  it('the same chair in two photos stays one', () => {
    const items = mergeItems([photo('a', [s('a1', 'a', [1, 0], 'chair')]), photo('b', [s('b1', 'b', at(0.95), 'chair')])], []);
    expect(items[0].count).toBe(1);
  });

  it('a faint box seen once does not add an object', () => {
    const faint = { ...s('b1', 'b', [0, 1], 'chair'), score: 0.4 };
    const items = mergeItems([photo('a', [s('a1', 'a', [1, 0], 'chair')]), photo('b', [faint])], []);
    expect(items[0].count).toBe(1);
  });

  it('ignores boxes for kinds the scan did not find', () => {
    const items = mergeItems([photo('a', [s('a1', 'a', [1, 0], 'tv')])], []);
    expect(items).toHaveLength(1);
    expect(items[0].objects).toBeUndefined();
  });
});
