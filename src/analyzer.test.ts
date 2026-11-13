import { describe, expect, it, vi } from 'vitest';
import { routePage, type Attempt, type PageAnalyzer, type PageImage } from './analyzer';
import { parsePage } from './schema';

const image: PageImage = { mimeType: 'image/jpeg', base64: 'AA==', bytes: 1000 };
const simple = { blocks: [{ type: 'heading' as const, level: 1, text: 'Week 3' }], needsCloud: false };
const hard = { blocks: [{ type: 'paragraph' as const, text: 'x' }], needsCloud: true, needsCloudReason: 'dense table' };

function fake(opts: { first?: () => Promise<Attempt>; cloud?: () => Promise<Attempt>; cloudReady?: boolean }) {
  const a: PageAnalyzer = {
    label: 'fake',
    cloudReady: opts.cloudReady ?? true,
    firstPass: vi.fn(opts.first ?? (async () => ({ page: simple, source: 'on_device' as const, ms: 5 }))),
    cloudPass: vi.fn(opts.cloud ?? (async () => ({ page: simple, source: 'in_cloud' as const, ms: 9 }))),
  };
  return a;
}

describe('routePage', () => {
  it('keeps a simple page on the device', async () => {
    const a = fake({});
    const o = await routePage(a, image, { locked: false });
    expect(o).toMatchObject({ route: 'device', source: 'on_device', sentBytes: 0 });
    expect(a.cloudPass).not.toHaveBeenCalled();
    expect(a.firstPass).toHaveBeenCalledWith(image, true);
  });

  it('escalates a flagged page to the cloud with the reason', async () => {
    const a = fake({ first: async () => ({ page: hard, source: 'on_device', ms: 5 }) });
    const o = await routePage(a, image, { locked: false });
    expect(o).toMatchObject({ route: 'cloud-flagged', source: 'in_cloud', reason: 'dense table', sentBytes: 1000 });
  });

  it('falls back to the cloud when the on-device call throws', async () => {
    const a = fake({ first: async () => { throw new Error('session crashed'); } });
    const o = await routePage(a, image, { locked: false });
    expect(o.route).toBe('cloud-after-error');
    expect(o.reason).toContain('session crashed');
  });

  it('never calls the cloud when locked, even when flagged', async () => {
    const a = fake({ first: async () => ({ page: hard, source: 'on_device', ms: 5 }) });
    const o = await routePage(a, image, { locked: true });
    expect(a.firstPass).toHaveBeenCalledWith(image, false);
    expect(a.cloudPass).not.toHaveBeenCalled();
    expect(o).toMatchObject({ route: 'device-kept', sentBytes: 0 });
  });

  it('never calls the cloud when locked and the device throws', async () => {
    const a = fake({ first: async () => { throw new Error('boom'); } });
    const o = await routePage(a, image, { locked: true });
    expect(a.cloudPass).not.toHaveBeenCalled();
    expect(o).toMatchObject({ route: 'failed', sentBytes: 0 });
  });

  it('treats cloud as unavailable when not configured', async () => {
    const a = fake({ cloudReady: false, first: async () => ({ page: hard, source: 'on_device', ms: 5 }) });
    const o = await routePage(a, image, { locked: false });
    expect(a.firstPass).toHaveBeenCalledWith(image, false);
    expect(a.cloudPass).not.toHaveBeenCalled();
    expect(o.reason).toContain('cloud is not configured');
  });

  it('reports the SDK choosing cloud from inferenceSource', async () => {
    const a = fake({ first: async () => ({ page: simple, source: 'in_cloud', ms: 5 }) });
    const o = await routePage(a, image, { locked: false });
    expect(o).toMatchObject({ route: 'cloud-unavailable', sentBytes: 1000 });
  });

  it('keeps the on-device result when the cloud escalation fails', async () => {
    const a = fake({
      first: async () => ({ page: hard, source: 'on_device', ms: 5 }),
      cloud: async () => { throw new Error('quota'); },
    });
    const o = await routePage(a, image, { locked: false });
    expect(o).toMatchObject({ route: 'device-kept', source: 'on_device', sentBytes: 1000 });
    expect(o.page).toBe(hard);
  });
});

describe('parsePage', () => {
  it('drops malformed blocks and clamps heading levels', () => {
    const p = parsePage(JSON.stringify({
      blocks: [
        { type: 'heading', level: 7, text: ' Title ' },
        { type: 'paragraph' },
        { type: 'bogus', text: 'x' },
        { type: 'list', items: ['a', '', 'b'] },
        { type: 'table', headers: ['A', 'B'], rows: [['1', 2]] },
        { type: 'figure', text: 'A bar chart' },
      ],
      needsCloud: 'yes',
    }));
    expect(p.blocks).toEqual([
      { type: 'heading', level: 3, text: 'Title' },
      { type: 'list', ordered: false, items: ['a', 'b'] },
      { type: 'table', headers: ['A', 'B'], rows: [['1', '']] },
      { type: 'figure', text: 'A bar chart', description: 'A bar chart' },
    ]);
    expect(p.needsCloud).toBe(false);
  });

  it('throws on non-JSON', () => {
    expect(() => parsePage('not json')).toThrow();
  });
});
