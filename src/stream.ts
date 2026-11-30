// Folds a streamed grounded reply (identify, search shops) back into one reply, keeping the proof intact.
// Pure: tested in stream.test.ts with hand-made chunks. The SDK's own aggregate overwrites grounding metadata with each
// chunk's (undefined on chunks that don't carry it), which could drop the Search suggestion Google requires; this keeps it.

export type GroundingMeta = { groundingChunks?: { web?: { uri?: string; title?: string } }[]; searchEntryPoint?: { renderedContent?: string } };
export type UrlMeta = { urlMetadata?: { retrievedUrl?: string; urlRetrievalStatus?: string }[] };
export type Usage = { totalTokenCount?: number; cachedContentTokenCount?: number };
export interface StreamChunk {
  text(): string;
  thoughtSummary?: () => string | undefined;
  inferenceSource?: string;
  usageMetadata?: Usage;
  candidates?: { groundingMetadata?: GroundingMeta; urlContextMetadata?: UrlMeta }[];
}
/** The same shape as a whole reply, so the non-streamed parsing (`grounded`) reads it unchanged. */
export interface Folded {
  text(): string;
  thoughtSummary(): string;
  inferenceSource?: string;
  usageMetadata?: Usage;
  candidates: { groundingMetadata?: GroundingMeta; urlContextMetadata?: UrlMeta }[];
}

export class ChunkFold {
  private text = '';
  private thinking = '';
  private source?: string;
  private usage?: Usage;
  private meta?: GroundingMeta;
  private urls?: UrlMeta;

  /** Adds one chunk; returns the thought summary so far when this chunk added to it, else undefined. */
  add(c: StreamChunk): string | undefined {
    this.text += c.text();
    this.source = c.inferenceSource ?? this.source;
    this.usage = c.usageMetadata ?? this.usage;
    const c0 = c.candidates?.[0];
    // The last non-empty grounding metadata wins (it is the complete one); the first URL-context metadata is kept.
    if (c0?.groundingMetadata && Object.keys(c0.groundingMetadata).length) this.meta = c0.groundingMetadata;
    if (!this.urls && c0?.urlContextMetadata?.urlMetadata?.length) this.urls = c0.urlContextMetadata;
    const t = c.thoughtSummary?.();
    if (!t) return undefined;
    this.thinking += t;
    return this.thinking;
  }

  /** Usage reported so far (for counting tokens if the stream fails after the request went out). */
  get usageSoFar() { return this.usage; }

  result(): Folded {
    const text = this.text, thinking = this.thinking;
    return { text: () => text, thoughtSummary: () => thinking, inferenceSource: this.source, usageMetadata: this.usage, candidates: [{ groundingMetadata: this.meta, urlContextMetadata: this.urls }] };
  }
}
