import { describe, expect, it, vi } from 'vitest';
import { CloudConsent, NeedsConsent, callBytes, scanGated, twoPass, type Runner } from './cloudscan';

function runner(where: 'on_device' | 'in_cloud', reported = where): Runner & { list: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> } {
  return {
    where,
    list: vi.fn(async () => ({ text: JSON.stringify({ room: 'kitchen', kinds: ['kettle', 'toaster', 'not-a-kind'] }), source: reported, bytesSent: where === 'in_cloud' ? 100 : 0 })),
    count: vi.fn(async () => ({ text: JSON.stringify({ kettle: 1, toaster: 0 }), source: reported, bytesSent: where === 'in_cloud' ? 100 : 0 })),
  };
}
const setup = (deviceReady: boolean, noDeviceModel: boolean) => ({ deviceReady, noDeviceModel, consent: new CloudConsent(), device: runner('on_device'), cloud: runner('in_cloud') });

describe('cloud scan consent gate', () => {
  it('never calls the cloud without a yes, even with no on-device model', async () => {
    const o = setup(false, true);
    await expect(scanGated('p1', 'AAAA', o)).rejects.toBeInstanceOf(NeedsConsent);
    expect(o.cloud.list).not.toHaveBeenCalled();
    expect(o.cloud.count).not.toHaveBeenCalled();
    expect(o.device.list).not.toHaveBeenCalled();
  });

  it('scans on this device when a model is ready, even if the owner said yes to the cloud', async () => {
    const o = setup(true, false);
    o.consent.grant(['p1']);
    const r = await scanGated('p1', 'AAAA', o);
    expect(r.source).toBe('on_device');
    expect(r.bytesSent).toBe(0);
    expect(o.cloud.list).not.toHaveBeenCalled();
  });

  it('does not use the cloud while a model could still be downloaded', async () => {
    const o = setup(false, false);
    o.consent.grant(['p1']);
    await expect(scanGated('p1', 'AAAA', o)).rejects.toBeInstanceOf(NeedsConsent);
    expect(o.cloud.list).not.toHaveBeenCalled();
  });

  it('a yes covers only the photos in that batch, once each', async () => {
    const o = setup(false, true);
    o.consent.grant(['p1']);
    const r = await scanGated('p1', 'AAAA', o);
    expect(r.source).toBe('in_cloud');
    expect(r.bytesSent).toBe(200);
    expect(o.cloud.list).toHaveBeenCalledTimes(1);
    await expect(scanGated('p1', 'AAAA', o)).rejects.toBeInstanceOf(NeedsConsent);
    await expect(scanGated('p2', 'AAAA', o)).rejects.toBeInstanceOf(NeedsConsent);
    expect(o.cloud.list).toHaveBeenCalledTimes(1);
  });

  it('clear withdraws an unused yes', async () => {
    const o = setup(false, true);
    o.consent.grant(['p1', 'p2']);
    o.consent.clear();
    await expect(scanGated('p2', 'AAAA', o)).rejects.toBeInstanceOf(NeedsConsent);
    expect(o.cloud.list).not.toHaveBeenCalled();
  });
});

describe('twoPass', () => {
  it('keeps only vocabulary kinds counted above zero', async () => {
    const r = await twoPass(runner('on_device'), 'AAAA');
    expect(r.room).toBe('kitchen');
    expect(r.found).toEqual([{ kind: 'kettle', count: 1, confirmed: true }]);
    expect(r.calls).toBe(2);
  });

  it('refuses a result that ran somewhere other than promised', async () => {
    await expect(twoPass(runner('in_cloud', 'on_device'), 'AAAA')).rejects.toThrow('did not run in the cloud');
    await expect(twoPass(runner('on_device', 'in_cloud'), 'AAAA')).rejects.toThrow('did not run on this device');
  });
});

it('callBytes counts the decoded JPEG and the prompt', () => {
  expect(callBytes('AAAA', 'hi')).toBe(3 + 2);
  expect(callBytes('AA==', '')).toBe(1);
});
