import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64, cleanName, incoming, outgoing } from './handoff';
import { combine, mergeItems, type Item, type Photo } from './inventory';

const photo = (id: string, device = 'This phone'): Photo => ({
  id, name: `${id}.jpg`, url: 'blob:x', room: 'kitchen', device, status: 'done',
  found: [{ kind: 'toaster', count: 1, confirmed: true }],
  sightings: [{ id: `${id}#0`, photoId: id, label: 'toaster', score: 0.9, box: { x: 0, y: 0, w: 1, h: 1 }, emb: [1, 0] }],
});
const spoken: Item = { key: 'living room|piano|yamaha', room: 'living room', kind: 'piano', label: 'Yamaha', count: 1, photoIds: [], devices: ['This phone'], confirmed: true, decision: 'keep', origin: 'spoken' };

describe('same Wi-Fi handoff', () => {
  it('sends photos with their findings and the list, named after the sending device', () => {
    const photos = [photo('p1'), photo('p2')];
    const items = [...mergeItems(photos, []), spoken];
    const b = outgoing(photos, new Map([['p1', 'AAAA'], ['p2', 'BBBB']]), items, 'This phone', "Mum's phone");
    expect(b.photos.map((x) => x.photo.id)).toEqual(["Mum's phone:p1", "Mum's phone:p2"]);
    expect(b.photos[0].photo.device).toBe("Mum's phone");
    expect(b.photos[0].photo.sightings?.[0]).toMatchObject({ id: "Mum's phone:p1#0", photoId: "Mum's phone:p1" });
    expect('url' in b.photos[0].photo).toBe(false);
    expect(b.list.items.find((i) => i.kind === 'toaster')?.photoIds).toEqual(["Mum's phone:p1", "Mum's phone:p2"]);
    expect(b.list.items.find((i) => i.kind === 'piano')?.devices).toEqual(["Mum's phone"]);
  });

  it('never sends rejected items, or photos it has no JPEG for', () => {
    const items = mergeItems([photo('p1')], []).map((i) => ({ ...i, decision: 'reject' as const }));
    const b = outgoing([photo('p1'), photo('p9')], new Map([['p1', 'AAAA']]), items, 'This phone', 'Phone');
    expect(b.photos).toHaveLength(1);
    expect(b.list.items).toHaveLength(0);
  });

  it('on the other device: photos join its own, items merge once, spoken items and decisions arrive', () => {
    const sent = outgoing([photo('p1')], new Map([['p1', 'AAAA']]), [...mergeItems([photo('p1')], []).map((i) => ({ ...i, decision: 'keep' as const })), spoken], 'This phone', "Mum's phone");
    const mine = [photo('p1', 'This laptop')]; // the laptop's own p1 is a different photo
    const got = incoming(sent, mine, [], 'This laptop', 'Kitchen laptop');
    expect(got.added).toBe(1);
    expect(got.photos.map((p) => p.id)).toEqual(['p1', "Mum's phone:p1"]);
    expect(got.photos[1].url).toBe('data:image/jpeg;base64,AAAA');
    const items = combine(mergeItems(got.photos, []), got.shared);
    const toaster = items.find((i) => i.kind === 'toaster')!;
    expect(toaster.photoIds.sort()).toEqual(['p1', "Mum's phone:p1"].sort());
    expect(toaster.devices).toEqual(expect.arrayContaining(['This laptop', "Mum's phone"]));
    expect(toaster.decision).toBe('keep');
    expect(items.find((i) => i.kind === 'piano')?.label).toBe('Yamaha');
  });

  it('a photo sent back to the device it came from is not added twice', () => {
    const laptop = incoming(outgoing([photo('p1')], new Map([['p1', 'AAAA']]), mergeItems([photo('p1')], []), 'This phone', 'Phone'), [], [], 'This laptop', 'Laptop');
    const back = outgoing(laptop.photos, new Map(laptop.jpegs), mergeItems(laptop.photos, []), 'This laptop', 'Laptop');
    const phone = incoming(back, [photo('p1')], [], 'This phone', 'Phone');
    expect(phone.added).toBe(0);
    expect(phone.photos.map((p) => p.id)).toEqual(['p1']);
    expect(phone.shared[0].photoIds).toEqual(['p1']);
    expect(phone.shared[0].devices).toEqual(['This phone']);
  });

  it('sending again replaces what that device sent before', () => {
    const b = outgoing([photo('p1')], new Map([['p1', 'AAAA']]), mergeItems([photo('p1')], []), 'This phone', 'Phone');
    const once = incoming(b, [], [], 'This laptop', 'Laptop');
    const twice = incoming(b, once.photos, once.shared, 'This laptop', 'Laptop');
    expect(twice.photos).toHaveLength(1);
    expect(twice.shared).toHaveLength(1);
  });

  it('carries each file hash, and skips a photo whose same file is already here under another id', () => {
    const phone = [{ ...photo('p1'), hash: 'h1' }, { ...photo('p2'), hash: 'v', frame: 0 }, { ...photo('p3'), hash: 'v', frame: 1 }];
    const b = outgoing(phone, new Map([['p1', 'AAAA'], ['p2', 'BBBB'], ['p3', 'CCCC']]), [], 'This phone', 'Phone');
    expect(b.photos.map((x) => [x.photo.hash, x.photo.frame])).toEqual([['h1', undefined], ['v', 0], ['v', 1]]);
    // The laptop added the same picture itself, and frame 0 of the same video.
    const got = incoming(b, [{ ...photo('p7', 'This laptop'), hash: 'h1' }, { ...photo('p8', 'This laptop'), hash: 'v', frame: 0 }], [], 'This laptop', 'Laptop');
    expect(got.added).toBe(1);
    expect(got.photos.map((p) => p.id)).toEqual(['p7', 'p8', 'Phone:p3']);
    expect(got.photos[2].hash).toBe('v');
  });

  it('a photo from an older app without a hash still arrives', () => {
    const got = incoming(outgoing([photo('p1')], new Map([['p1', 'AAAA']]), [], 'This phone', 'Phone'), [{ ...photo('p1', 'This laptop'), hash: 'h' }], [], 'This laptop', 'Laptop');
    expect(got.added).toBe(1);
  });

  it('keeps device names usable inside ids, and bytes intact', () => {
    expect(cleanName('  Kitchen: laptop  ')).toBe('Kitchen laptop');
    const b = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7) & 255);
    expect(base64ToBytes(bytesToBase64(b))).toEqual(b);
  });
});
