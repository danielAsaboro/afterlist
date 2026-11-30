import { describe, expect, it } from 'vitest';
import { alreadyAdded, planAdd, recall, remember, scanKey, sha256Hex } from './intake';
import type { Photo } from './inventory';

const photo = (o: Partial<Photo>): Photo => ({ id: 'p1', name: 'a.jpg', url: '', room: 'other', device: 'This laptop', status: 'waiting', found: [], ...o });

describe('sha256Hex', () => {
  it('hashes bytes like any SHA-256', async () => {
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('same bytes, same hash; one byte apart, another', async () => {
    const a = new Uint8Array([1, 2, 3]);
    expect(await sha256Hex(a)).toBe(await sha256Hex(new Uint8Array([1, 2, 3])));
    expect(await sha256Hex(a)).not.toBe(await sha256Hex(new Uint8Array([1, 2, 4])));
  });
});

describe('planAdd', () => {
  it('adds only files not on the list', () => {
    const r = planAdd([{ name: 'kitchen-1.jpg', hash: 'h1' }, { name: 'sofa.jpg', hash: 'h2' }], [photo({ hash: 'h1', status: 'done' })]);
    expect(r.add.map((f) => f.name)).toEqual(['sofa.jpg']);
    expect(r.dupes.map((f) => f.name)).toEqual(['kitchen-1.jpg']);
    expect(r.retry).toEqual([]);
  });
  it('keeps one copy of a file picked twice in one batch, even under another name', () => {
    const r = planAdd([{ name: 'a.jpg', hash: 'h' }, { name: 'copy of a.jpg', hash: 'h' }], []);
    expect(r.add.map((f) => f.name)).toEqual(['a.jpg']);
    expect(r.dupes.map((f) => f.name)).toEqual(['copy of a.jpg']);
  });
  it('counts every frame of a video already on the list as that one file', () => {
    const r = planAdd([{ name: 'walk.mp4', hash: 'v' }], [photo({ id: 'p1', hash: 'v', frame: 0, status: 'done' }), photo({ id: 'p2', hash: 'v', frame: 1, status: 'done' })]);
    expect(r.add).toEqual([]);
    expect(r.retry).toEqual([]);
  });
  it('a failed photo never blocks adding its file again: the failed copy is replaced and read from scratch', () => {
    const r = planAdd([{ name: 'a.jpg', hash: 'h' }, { name: 'b.jpg', hash: 'w' }], [photo({ id: 'p1', hash: 'h', status: 'failed' }), photo({ id: 'p2', hash: 'w', status: 'waiting' })]);
    expect(r.add.map((f) => f.name)).toEqual(['a.jpg']);
    expect(r.replace).toEqual(['p1']);
    expect(r.dupes.map((f) => f.name)).toEqual(['b.jpg']);
    expect(r.retry).toEqual([]);
  });
  it('a video added again reads only its failed frames again', () => {
    const r = planAdd([{ name: 'walk.mp4', hash: 'v' }], [photo({ id: 'p1', hash: 'v', frame: 0, status: 'done' }), photo({ id: 'p2', hash: 'v', frame: 1, status: 'failed' })]);
    expect(r.dupes).toHaveLength(1);
    expect(r.retry).toEqual(['p2']);
    expect(r.replace).toEqual([]);
  });
  it('photos without a hash (older saves) never match', () => {
    expect(planAdd([{ name: 'a.jpg', hash: 'h' }], [photo({})]).add).toHaveLength(1);
  });
});

describe('scan cache', () => {
  const done = photo({
    id: 'p3', hash: 'h', status: 'done', room: 'kitchen', source: 'on_device', ms: 1200,
    found: [{ kind: 'chair', count: 2, confirmed: true }],
    sightings: [{ id: 'p3#0', photoId: 'p3', label: 'chair', score: 0.8, box: { x: 0, y: 0, w: 0.5, h: 0.5 }, emb: [0.1, 0.2] }, { id: 'p3#1', photoId: 'p3', label: 'chair', score: 0.7, box: { x: 0.5, y: 0, w: 0.5, h: 0.5 }, emb: [0.3] }],
  });

  it('restores a finished scan under a new id, with its original source', () => {
    const cache = remember({}, done);
    const r = recall(cache, { id: 'p9', hash: 'h' })!;
    expect(r.status).toBe('done');
    expect(r.room).toBe('kitchen');
    expect(r.source).toBe('on_device');
    expect(r.found).toEqual(done.found);
    expect(r.sightings!.map((s) => [s.id, s.photoId])).toEqual([['p9#0', 'p9'], ['p9#1', 'p9']]);
    expect(r.sightings![1].emb).toEqual([0.3]);
  });
  it('keeps a cloud tag a cloud tag', () => {
    expect(recall(remember({}, { ...done, source: 'in_cloud' }), { id: 'p9', hash: 'h' })!.source).toBe('in_cloud');
  });
  it('never caches a failure, an unread photo or a scan without a source, so a retry always runs', () => {
    for (const p of [photo({ hash: 'h', status: 'failed', error: 'x' }), photo({ hash: 'h', status: 'waiting' }), photo({ hash: 'h', status: 'scanning' }), { ...done, source: undefined }]) {
      expect(remember({}, p)).toEqual({});
    }
  });
  it('a newer failure leaves an earlier good scan alone', () => {
    const cache = remember({}, done);
    expect(remember(cache, photo({ hash: 'h', status: 'failed' }))).toBe(cache);
  });
  it('a video frame is cached by file and frame', () => {
    const cache = remember({}, { ...done, frame: 2 });
    expect(Object.keys(cache)).toEqual([scanKey('h', 2)]);
    expect(recall(cache, { id: 'p1', hash: 'h', frame: 1 })).toBeUndefined();
    expect(recall(cache, { id: 'p1', hash: 'h', frame: 2 })).toBeDefined();
    expect(recall(cache, { id: 'p1', hash: 'h' })).toBeUndefined();
  });
  it('a restored copy is not shared with the cache', () => {
    const cache = remember({}, done);
    recall(cache, { id: 'p9', hash: 'h' })!.found[0].count = 99;
    expect(cache.h.found[0].count).toBe(2);
  });
});

describe('alreadyAdded', () => {
  it('names the files in plain words', () => {
    expect(alreadyAdded(['kitchen-1.jpg'])).toBe('Already added: kitchen-1.jpg.');
    expect(alreadyAdded(['a', 'b', 'c', 'd', 'e'])).toBe('Already added: a, b, c and 2 more.');
    expect(alreadyAdded([])).toBe('');
  });
});
