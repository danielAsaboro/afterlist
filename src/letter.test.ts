import { describe, expect, it } from 'vitest';
import { counts, fillLetter, letterLines, letterPrompt, PLACEHOLDERS } from './letter';
import type { Item } from './inventory';

const item = (o: Partial<Item>): Item => ({ key: o.kind ?? 'x', room: 'living room', kind: 'sofa', count: 1, photoIds: [], devices: [], confirmed: true, decision: 'keep', origin: 'photo', ...o });

describe('letterLines', () => {
  it('groups kept items by room with their totals, and skips rejected ones', () => {
    const lines = letterLines([
      item({ kind: 'sofa', price: { make: 'IKEA', model: 'KIVIK', usd: 899, sources: [], source: 'in_cloud', bytesSent: 0 } }),
      item({ kind: 'chair', count: 4, manualUsd: 50 }),
      item({ kind: 'lamp', room: 'bedroom' }),
      item({ kind: 'vase', decision: 'reject' }),
    ]);
    expect(lines).toEqual(['Living room:', '- IKEA KIVIK x1, $899', '- chair x4, $200', 'Bedroom:', '- lamp x1, not priced yet']);
  });
});

describe('letterPrompt', () => {
  it('carries the list and placeholders, never the owner details', () => {
    const p = letterPrompt([item({ label: "Mum's Yamaha piano", manualUsd: 4000 })], 4000);
    expect(p).toContain("Mum's Yamaha piano");
    expect(p).toContain(PLACEHOLDERS.policy);
    expect(p).toContain('$4,000');
  });

  it('states the counts so the model never has to add them up', () => {
    expect(counts([item({ count: 2, manualUsd: 10 }), item({ kind: 'lamp' })], 20)).toBe('Lines on the list: 2 (3 pieces in all)\nLines priced: 1 of 2\nTotal of the priced lines: $20');
    expect(counts([item({})], 0)).toBe('Lines on the list: 1 (1 pieces in all)\nPrices: not added yet, to follow');
  });
});

describe('fillLetter', () => {
  it('fills the owner details on the device and keeps a placeholder for a blank one', () => {
    const t = `Dear ${PLACEHOLDERS.insurer}, policy ${PLACEHOLDERS.policy}. ${PLACEHOLDERS.name}`;
    expect(fillLetter(t, { name: 'Ada Obi', insurer: 'Acme Mutual', policy: '' })).toBe(`Dear Acme Mutual, policy ${PLACEHOLDERS.policy}. Ada Obi`);
  });
});
