import { describe, expect, it } from 'vitest';
import { ChunkFold, type StreamChunk } from './stream';

const chunk = (o: Partial<StreamChunk> & { t?: string; th?: string }): StreamChunk => ({ text: () => o.t ?? '', thoughtSummary: () => o.th, ...o });

describe('ChunkFold', () => {
  it('streams the thought summary and joins the answer text', () => {
    const f = new ChunkFold();
    expect(f.add(chunk({ th: 'Searching shops for a Dyson V11. ' }))).toBe('Searching shops for a Dyson V11. ');
    expect(f.add(chunk({ th: 'The handle and bin match.' }))).toBe('Searching shops for a Dyson V11. The handle and bin match.');
    expect(f.add(chunk({ t: '{"candidates":[' }))).toBeUndefined();
    f.add(chunk({ t: ']}' }));
    const r = f.result();
    expect(r.text()).toBe('{"candidates":[]}');
    expect(r.thoughtSummary()).toBe('Searching shops for a Dyson V11. The handle and bin match.');
  });

  it('keeps the Search suggestion even when a later chunk has no grounding metadata', () => {
    const f = new ChunkFold();
    f.add(chunk({ candidates: [{ urlContextMetadata: { urlMetadata: [{ retrievedUrl: 'https://shop.example/v11', urlRetrievalStatus: 'URL_RETRIEVAL_STATUS_SUCCESS' }] } }] }));
    f.add(chunk({ candidates: [{ groundingMetadata: { searchEntryPoint: { renderedContent: '<div>chips</div>' }, groundingChunks: [{ web: { uri: 'https://shop.example/v11', title: 'Shop' } }] } }] }));
    f.add(chunk({ candidates: [{ groundingMetadata: {} }], usageMetadata: { totalTokenCount: 900, cachedContentTokenCount: 0 }, inferenceSource: 'in_cloud' }));
    const r = f.result();
    expect(r.candidates[0].groundingMetadata?.searchEntryPoint?.renderedContent).toBe('<div>chips</div>');
    expect(r.candidates[0].urlContextMetadata?.urlMetadata?.[0].retrievedUrl).toBe('https://shop.example/v11');
    expect(r.usageMetadata?.totalTokenCount).toBe(900);
    expect(r.inferenceSource).toBe('in_cloud');
  });

  it('never invents where it ran', () => {
    const f = new ChunkFold();
    f.add(chunk({ t: 'x' }));
    expect(f.result().inferenceSource).toBeUndefined();
  });
});
