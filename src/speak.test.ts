import { describe, expect, it } from 'vitest';
import { letterSpeech, listSpeech, pickVoice } from './speak';
import type { Item } from './inventory';

let n = 0;
const item = (o: Partial<Item>): Item => ({ key: `k${n++}`, room: 'living room', kind: 'sofa', count: 1, photoIds: [], devices: [], confirmed: true, decision: 'keep', origin: 'photo', ...o });

describe('listSpeech', () => {
  it('summary, then each room and its kept items, with line totals', () => {
    const s = listSpeech([
      item({ kind: 'sofa', manualUsd: 899 }),
      item({ kind: 'lamp', count: 2, manualUsd: 40 }),
      item({ room: 'kitchen', kind: 'kettle' }),
      item({ kind: 'tv', decision: 'reject', manualUsd: 500 }),
    ]);
    expect(s).toEqual([
      'Your list has 3 lines in 2 rooms. 2 priced, $979 in all.',
      'Living room, 2 lines.', 'Sofa, $899.', 'Lamp, 2 of them, $80.',
      'Kitchen, 1 line.', 'Kettle, not priced yet.',
    ]);
  });
  it("says the chosen product, then the owner's words, before the kind", () => {
    const price = { make: 'IKEA', model: 'KIVIK', usd: 899, sources: [], source: 'in_cloud', bytesSent: 0, match: 'exact' } as unknown as Item['price'];
    const s = listSpeech([item({ label: "Mum's piano", kind: 'piano' }), item({ kind: 'sofa', price })]);
    expect(s[2]).toBe("Mum's piano, not priced yet.");
    expect(s[3]).toBe('IKEA KIVIK, $899.');
  });
  it('an empty list says so', () => expect(listSpeech([item({ decision: 'pending' })])).toEqual(['Nothing is kept on the list yet.']));
});

describe('letterSpeech', () => {
  it('splits into sentences and drops blank lines', () => {
    expect(letterSpeech('Dear Acme,\n\nPlease find the list. It has 3 lines!\nThanks')).toEqual(['Dear Acme,', 'Please find the list.', 'It has 3 lines!', 'Thanks']);
  });
  it('breaks a run-on sentence into pieces an engine can read', () => {
    const parts = letterSpeech('word '.repeat(120));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 220)).toBe(true);
  });
});

describe('pickVoice', () => {
  const v = (name: string, lang: string, localService: boolean, d = false) => ({ name, lang, localService, default: d });
  it('never picks a network voice', () => expect(pickVoice([v('Google US English', 'en-US', false)])).toBeUndefined());
  it('the device default first, never a joke voice', () => {
    expect(pickVoice([v('Albert', 'en-US', true), v('Samantha', 'en-US', true), v('Daniel', 'en-GB', true, true)])?.name).toBe('Daniel');
    expect(pickVoice([v('Bad News', 'en-US', true), v('Albert', 'en-US', true)])).toBeUndefined();
  });
  it('prefers the exact language, then the same language; no other language', () => {
    expect(pickVoice([v('Daniel', 'en-GB', true), v('Samantha', 'en-US', true)])?.name).toBe('Samantha');
    expect(pickVoice([v('Thomas', 'fr-FR', true), v('Daniel', 'en-GB', true)])?.name).toBe('Daniel');
    expect(pickVoice([v('Thomas', 'fr-FR', true)])).toBeUndefined();
  });
});
