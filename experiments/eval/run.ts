// Runs the app's real pipeline on one household's photos, in Chrome, on this device:
// the same JPEG step (media.ts), the same two-pass Gemini Nano scan (firebase.ts, ONLY_ON_DEVICE),
// the same MediaPipe boxes + embeddings (objects.ts). Raw output is cached per photo so scoring
// (score.ts, node) can be rerun without rescanning, and an interrupted run resumes.
//   /experiments/eval/run.html?set=<name>[&scan=<tag>][&sight=<tag>][&only=scan|sight][&limit=N]
import { availability, initializeDeviceModel, scanPhoto } from '../../src/firebase';
import { imageFileToJpeg } from '../../src/media';
import { findObjectsAt } from '../../src/objects';

const q = new URLSearchParams(location.search);
const set = q.get('set') ?? '';
const scanTag = q.get('scan') ?? 'base', sightTag = q.get('sight') ?? 'base';
const only = q.get('only');
const limit = Number(q.get('limit') ?? 1e9);
const out = document.getElementById('out')!;
const log = (s: string) => { out.textContent += s + '\n'; };
const get = async <T,>(p: string, d: T): Promise<T> => { const r = await fetch(`/data/${set}/${p}`); return r.ok ? r.json() : d; };
const put = (p: string, v: unknown) => fetch(`/data/${set}/${p}`, { method: 'PUT', body: JSON.stringify(v) });

type Scan = { room: string; found: { kind: string; count: number }[]; ms: number; source: string; calls: number } | { error: string; ms: number };
const status = { done: false, n: 0, total: 0, errors: 0 };
(window as any).evalStatus = status;

async function run() {
  const photos = (await get<{ file: string }[]>('photos.json', [])).slice(0, limit);
  if (!photos.length) return log(`no photos.json for set "${set}"`);
  const scans = await get<Record<string, Scan>>(`raw/scan-${scanTag}.json`, {});
  const sights = await get<Record<string, { ms: number; s: unknown[] } | { error: string }>>(`raw/sight-${sightTag}.json`, {});
  status.total = photos.length;
  log(`${set}: ${photos.length} photos · scan-${scanTag}: ${Object.keys(scans).length} cached · sight-${sightTag}: ${Object.keys(sights).length} cached`);
  const doScan = only !== 'sight', doSight = only !== 'scan';
  if (doScan && (await availability()) !== 'available') {
    log(`on-device model: ${await availability()} — press Start once to initialise`);
    return;
  }
  let dirty = 0;
  const flush = async () => { if (!dirty) return; dirty = 0; if (doScan) await put(`raw/scan-${scanTag}.json`, scans); if (doSight) await put(`raw/sight-${sightTag}.json`, sights); };
  for (const p of photos) {
    status.n++;
    const need = (doScan && !scans[p.file]) || (doSight && !sights[p.file]);
    if (!need) continue;
    const blob = await (await fetch(`/data/${set}/photos/${encodeURIComponent(p.file)}`)).blob();
    if (doScan && !scans[p.file]) {
      const t0 = performance.now();
      try {
        const r = await scanPhoto(await imageFileToJpeg(blob));
        scans[p.file] = { room: r.room, found: r.found.map(({ kind, count }) => ({ kind, count })), ms: r.ms, source: r.source, calls: r.calls };
      } catch (e) {
        status.errors++;
        scans[p.file] = { error: (e as Error).message, ms: Math.round(performance.now() - t0) };
      }
    }
    if (doSight && !sights[p.file]) {
      const url = URL.createObjectURL(blob), t0 = performance.now();
      try { sights[p.file] = { s: await findObjectsAt(p.file, url), ms: Math.round(performance.now() - t0) }; }
      catch (e) { sights[p.file] = { error: (e as Error).message }; }
      finally { URL.revokeObjectURL(url); }
    }
    dirty++;
    const s = scans[p.file];
    log(`${status.n}/${photos.length} ${p.file} ${s ? ('error' in s ? 'ERROR ' + s.error : `${s.room} · ${s.found.map((f) => `${f.kind}×${f.count}`).join(', ')} · ${s.ms} ms`) : ''}`);
    if (dirty >= 5) await flush();
  }
  await flush();
  status.done = true;
  log(`done · ${status.errors} scan errors`);
}

document.getElementById('start')!.addEventListener('click', async () => {
  if ((await availability()) !== 'available') {
    log('initialising on-device model…');
    try { await initializeDeviceModel((f) => { if (f === 1) log('model ready'); }); } catch (e) { log('init failed: ' + (e as Error).message); return; }
  }
  run().catch((e) => log('failed: ' + (e as Error).message));
});
if (q.get('auto') === '1') run().catch((e) => log('failed: ' + (e as Error).message));
