import { describe, expect, it } from 'vitest';
import { cleanPrinted, combine, mergeItems, parseCandidates, parseShared, policy, toCsv, toShared, type Item, type Photo } from './inventory';

const photo = (id: string, room: Photo['room'], found: Photo['found'], device = 'This laptop'): Photo => ({ id, name: `${id}.jpg`, url: '', room, device, status: 'done', found });

describe('mergeItems', () => {
  it('counts the same couch in many photos once, with the largest single-photo count', () => {
    const items = mergeItems([
      photo('a', 'living room', [{ kind: 'sofa', count: 1, confirmed: true }, { kind: 'armchair', count: 2, confirmed: true }]),
      photo('b', 'living room', [{ kind: 'sofa', count: 1, confirmed: true }, { kind: 'armchair', count: 1, confirmed: true }], 'Phone'),
    ], []);
    const sofa = items.find((i) => i.kind === 'sofa')!;
    expect(sofa.count).toBe(1);
    expect(sofa.photoIds).toEqual(['a', 'b']);
    expect(sofa.devices).toEqual(['This laptop', 'Phone']);
    expect(items.find((i) => i.kind === 'armchair')!.count).toBe(2);
  });

  it('keeps the same kind in different rooms apart', () => {
    const items = mergeItems([photo('a', 'living room', [{ kind: 'television', count: 1, confirmed: true }]), photo('b', 'bedroom', [{ kind: 'television', count: 1, confirmed: true }])], []);
    expect(items).toHaveLength(2);
  });

  it('confirms an unchecked kind only when two photos agree', () => {
    const one = mergeItems([photo('a', 'kitchen', [{ kind: 'toaster', count: 1, confirmed: false }])], []);
    expect(one[0].confirmed).toBe(false);
    const two = mergeItems([photo('a', 'kitchen', [{ kind: 'toaster', count: 1, confirmed: false }]), photo('b', 'kitchen', [{ kind: 'toaster', count: 1, confirmed: false }])], []);
    expect(two[0].confirmed).toBe(true);
  });

  it('keeps decisions, prices and spoken items across a re-merge, and skips unfinished photos', () => {
    const first = mergeItems([photo('a', 'bedroom', [{ kind: 'bed', count: 1, confirmed: true }])], []);
    first[0].decision = 'keep';
    first[0].manualUsd = 900;
    const spoken: Item = { key: 'living room|piano|yamaha upright', room: 'living room', kind: 'piano', label: 'Yamaha upright', count: 1, photoIds: [], devices: ['This laptop'], confirmed: true, decision: 'keep', origin: 'spoken' };
    const waiting = { ...photo('w', 'bedroom', [{ kind: 'desk', count: 1, confirmed: true }]), status: 'scanning' as const };
    const again = mergeItems([photo('a', 'bedroom', [{ kind: 'bed', count: 1, confirmed: true }]), waiting], [...first, spoken]);
    expect(again.find((i) => i.kind === 'bed')).toMatchObject({ decision: 'keep', manualUsd: 900 });
    expect(again.find((i) => i.kind === 'piano')?.label).toBe('Yamaha upright');
    expect(again.find((i) => i.kind === 'desk')).toBeUndefined();
  });
});

describe('policy', () => {
  const kept = (usd: number, count = 1): Item => ({ key: String(usd), room: 'other', kind: 'x', count, photoIds: [], devices: [], confirmed: true, decision: 'keep', manualUsd: usd, origin: 'photo' });
  it('subtracts the California 60% advance and caps at the limit', () => {
    expect(policy([kept(100_000)], 200_000, true)).toMatchObject({ advance: 120_000, unlocks: 0 });
    expect(policy([kept(150_000), kept(100_000)], 200_000, true)).toMatchObject({ listed: 250_000, unlocks: 80_000 });
    expect(policy([kept(50_000)], 1_000_000, true).advance).toBe(350_000);
    expect(policy([kept(50_000)], 100_000, true, { share: 0.5, cap: 40_000 }).advance).toBe(40_000);
  });
  it('outside California the list supports everything up to the limit', () => {
    expect(policy([kept(2_000, 3)], 100_000, false)).toMatchObject({ listed: 6_000, advance: 0, unlocks: 6_000 });
  });
  it('ignores items not kept', () => {
    expect(policy([{ ...kept(5_000), decision: 'reject' }], 10_000, false).listed).toBe(0);
  });
});

describe('toCsv', () => {
  it('writes kept items only, quoting commas', () => {
    const items = mergeItems([photo('a', 'living room', [{ kind: 'sofa', count: 1, confirmed: true }, { kind: 'rug', count: 1, confirmed: true }])], []);
    items[0].decision = 'keep';
    items[0].label = 'Rug, wool';
    const csv = toCsv(items, [photo('a', 'living room', [])]);
    expect(csv.split('\n')).toHaveLength(3);
    expect(csv).toContain('"Rug, wool"');
  });
});

describe('sharing between devices', () => {
  it('merges the same couch from a phone into one item seen on two devices, and keeps phone-only items', () => {
    const laptop = mergeItems([photo('a', 'living room', [{ kind: 'sofa', count: 1, confirmed: true }])], []);
    const phone = mergeItems([photo('a', 'living room', [{ kind: 'sofa', count: 2, confirmed: true }, { kind: 'piano', count: 1, confirmed: true }], 'Phone')], []);
    phone.find((i) => i.kind === 'piano')!.decision = 'keep';
    const shared = parseShared(JSON.stringify(toShared(phone, 'Phone')));
    const all = combine(laptop, shared.items);
    const sofa = all.find((i) => i.kind === 'sofa')!;
    expect(sofa).toMatchObject({ count: 2, devices: ['This laptop', 'Phone'], photoIds: ['a', 'Phone:a'] });
    expect(all.find((i) => i.kind === 'piano')).toMatchObject({ origin: 'shared', decision: 'keep' });
  });
  it('rejects files that are not Afterlist lists', () => {
    expect(() => parseShared('{"hello":1}')).toThrow('Not an Afterlist file');
  });
});

describe('parseCandidates', () => {
  it('reads candidates from text around JSON, drops unpriced ones and bad links, keeps three', () => {
    const text = 'Here you go:\n```json\n' + JSON.stringify({ candidates: [
      { make: 'IKEA', model: 'POÄNG', usd: 129.4, url: 'https://www.ikea.com/p/poang', why: 'bent birch frame, cushion' },
      { make: 'X', model: 'Y', usd: 0, url: 'https://a' },
      { make: 'Z', model: '', usd: 99, url: 'javascript:alert(1)' },
      { make: 'A', usd: 10 }, { make: 'B', usd: 11 },
    ] }) + '\n```';
    const c = parseCandidates(text);
    expect(c.map((x) => x.make)).toEqual(['IKEA', 'Z', 'A']);
    expect(c[0]).toEqual({ make: 'IKEA', model: 'POÄNG', usd: 129, url: 'https://www.ikea.com/p/poang', why: 'bent birch frame, cushion' });
    expect(c[1].url).toBe('');
  });
  it('returns nothing for prose or broken JSON', () => {
    expect(parseCandidates('I could not find it')).toEqual([]);
    expect(parseCandidates('{"candidates": [')).toEqual([]);
  });
});

describe('cleanPrinted', () => {
  it('keeps real text and drops stray marks', () => {
    expect(cleanPrinted(' "SONY  BRAVIA KD-55X80K" ')).toBe('SONY BRAVIA KD-55X80K');
    expect(cleanPrinted('"')).toBe('');
    expect(cleanPrinted('A')).toBe('');
    expect(cleanPrinted('')).toBe('');
  });
});
