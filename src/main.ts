import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import './style.css';
import { availability, cloudConfigured, identifyItem, initializeDeviceModel, parseLine, readLabel, scanPhoto, type Availability, type Candidate, type Identified } from './firebase';
import { combine, itemKey, lineTotal, mergeItems, parseShared, policy, toCsv, toShared, unitPrice, type Item, type Photo, type Seen } from './inventory';
import { pairKey } from './group';
import { cropToJpeg, imageFileToJpeg, videoFrames } from './media';
import { ROOMS, isKind, type Room } from './vocab';
import { load, save } from './store';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  for (const k of kids) if (k) e.append(k);
  return e;
};
const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const bytes = (n: number) => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(1)} KB`);
const announce = (s: string) => { $('announcer').textContent = s; };

const DEVICE = (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile ? 'This phone' : 'This laptop';

// ---------- state ----------
let photos: Photo[] = [];
let items: Item[] = [];
/** Lists shared from other devices: item fields only, never photos. */
let shared: Item[] = [];
const view = () => combine(items, shared);
/** Decisions and prices apply to every copy of an item, here and from other devices. */
const eachCopy = (key: string, f: (i: Item) => void) => { for (const i of [...items, ...shared]) if (i.key === key) f(i); };
const base64ById = new Map<string, string>();
/** The owner's answers to "Same one?", by pair of sightings. */
let answers: Record<string, boolean> = {};
const remerge = () => { items = mergeItems(photos, items, answers); };
const sent: { what: string; bytes: number }[] = [];
let seq = 0;

// ---------- on-device model ----------
let deviceReady = false;
function setModel(state: Availability | 'error', detail = '') {
  deviceReady = state === 'available';
  $('model-download').hidden = state !== 'downloadable';
  $('model-progress').hidden = state !== 'downloading';
  $('model-state').textContent = {
    unavailable: 'No on-device model in this browser: photos can’t be read',
    downloadable: 'On-device model not downloaded',
    downloading: 'Downloading on-device model…',
    available: 'On-device model ready',
    error: `On-device model error: ${detail}`,
  }[state];
  $('model').dataset.state = state;
}
async function checkModel() {
  try { setModel(await availability()); } catch (e) { setModel('error', (e as Error).message); }
}
$('model-download').addEventListener('click', async () => {
  setModel('downloading');
  try {
    await initializeDeviceModel((f) => {
      ($('model-progress') as HTMLProgressElement).value = f;
      $('model-state').textContent = `Downloading on-device model… ${Math.round(f * 100)}%`;
    });
    await checkModel();
    pump();
  } catch (e) { setModel('error', (e as Error).message); }
});

// ---------- adding photos ----------
const fileInput = $<HTMLInputElement>('file');
fileInput.addEventListener('change', () => { void addFiles([...(fileInput.files ?? [])]); fileInput.value = ''; });
const drop = $('drop');
for (const t of [drop, document.body]) {
  t.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  t.addEventListener('dragleave', () => drop.classList.remove('over'));
  t.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); void addFiles([...((e as DragEvent).dataTransfer?.files ?? [])]); });
}

async function addFiles(files: File[]) {
  const usable = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type) || f.type.startsWith('video/'));
  if (!usable.length) return;
  $('open').hidden = true;
  $('work').hidden = false;
  for (const f of usable) {
    try {
      if (f.type.startsWith('video/')) {
        for (const fr of await videoFrames(f)) {
          const id = `p${++seq}`;
          base64ById.set(id, fr.base64);
          photos.push({ id, name: `${f.name} @ ${fr.at.toFixed(0)}s`, url: fr.dataUrl, room: 'other', device: DEVICE, status: 'waiting', found: [] });
        }
      } else {
        const id = `p${++seq}`;
        base64ById.set(id, await imageFileToJpeg(f));
        photos.push({ id, name: f.name, url: URL.createObjectURL(f), room: 'other', device: DEVICE, status: 'waiting', found: [] });
      }
    } catch (e) {
      photos.push({ id: `p${++seq}`, name: f.name, url: '', room: 'other', device: DEVICE, status: 'failed', error: (e as Error).message, found: [] });
    }
  }
  render();
  pump();
}

// ---------- scan queue: one photo at a time, on this device only ----------
let scanning = false;
const roomSetByUser = new Set<string>();
async function pump() {
  if (scanning || !deviceReady) return render();
  scanning = true;
  try {
    for (let p = photos.find((x) => x.status === 'waiting'); p; p = photos.find((x) => x.status === 'waiting')) {
      p.status = 'scanning';
      render();
      try {
        const r = await scanPhoto(base64ById.get(p.id)!);
        Object.assign(p, { status: 'done', ms: r.ms, source: r.source, found: r.found });
        if (!roomSetByUser.has(p.id)) p.room = r.room;
        // Boxes and embeddings to tell objects apart across photos; a failure only loses the grouping.
        try { p.sightings = await (await import('./objects')).findObjectsAt(p.id, p.url); } catch { p.sightings = []; }
      } catch (e) {
        Object.assign(p, { status: 'failed', error: (e as Error).message });
      }
      remerge();
      render();
    }
  } finally {
    scanning = false;
  }
  const done = photos.filter((p) => p.status === 'done').length;
  announce(`${done} photos read on this device. ${items.length} things found.`);
}

// ---------- spoken or typed ----------
const sayInput = $<HTMLInputElement>('say-input');
$('say').addEventListener('submit', async (e) => {
  e.preventDefault();
  const line = sayInput.value.trim();
  if (!line) return;
  sayInput.disabled = true;
  try {
    const r = await parseLine(line, false);
    const kind = isKind(r.kind) ? r.kind : 'other';
    const key = itemKey(r.room, kind, r.name);
    items = mergeItems(photos, [...items.filter((i) => i.key !== key), { key, room: r.room, kind, label: r.name, count: r.count, photoIds: [], devices: [DEVICE], confirmed: true, decision: 'keep', origin: 'spoken' }], answers);
    if (r.bytesSent) sent.push({ what: `Your words: “${line}”`, bytes: r.bytesSent });
    sayInput.value = '';
    announce(`Added ${r.name} to ${r.room}.`);
  } catch (err) {
    announce(`Couldn’t add that: ${(err as Error).message}`);
  } finally {
    sayInput.disabled = false;
    sayInput.focus();
    render();
  }
});

// Chrome's on-device speech recognition (processLocally). Hidden when the browser can't do it locally.
type SR = { lang: string; interimResults: boolean; processLocally?: boolean; start(): void; stop(): void; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const SRCtor = (globalThis as unknown as { SpeechRecognition?: { new (): SR; available?: (o: unknown) => Promise<string>; install?: (o: unknown) => Promise<boolean> } }).SpeechRecognition;
const SR_OPTS = { langs: ['en-US'], processLocally: true };
let speechReady = false;
(async () => {
  if (!SRCtor?.available) return;
  try {
    const a = await SRCtor.available(SR_OPTS);
    speechReady = a === 'available';
    // Downloadable: the speech model installs on the first press (needs a user gesture).
    if (speechReady || (a === 'downloadable' && SRCtor.install)) $('mic').hidden = false;
  } catch { /* stays hidden */ }
})();
$('mic').addEventListener('click', async () => {
  if (!SRCtor) return;
  const mic = $('mic');
  if (!speechReady) {
    mic.setAttribute('aria-disabled', 'true');
    announce('Installing on-device speech…');
    try { speechReady = Boolean(await SRCtor.install?.(SR_OPTS)); } catch { speechReady = false; }
    mic.removeAttribute('aria-disabled');
    if (!speechReady) return announce('On-device speech is not available.');
  }
  const rec = new SRCtor();
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.processLocally = true;
  mic.setAttribute('aria-pressed', 'true');
  rec.onresult = (e) => { sayInput.value = e.results[0][0].transcript; };
  rec.onerror = (e) => announce(`Speech: ${e.error}`);
  rec.onend = () => { mic.setAttribute('aria-pressed', 'false'); if (sayInput.value) $<HTMLFormElement>('say').requestSubmit(); };
  rec.start();
});

// ---------- pricing: one crop, owner approved, cloud with search ----------
const dlg = $<HTMLDialogElement>('price');
const cropImg = $<HTMLImageElement>('crop-img');
const cropBox = $('crop-box');
const preview = $<HTMLCanvasElement>('crop-preview');
let pricing: Item | null = null;
let crop = { x: 0, y: 0, w: 0, h: 0 };

function drawPreview() {
  const ctx = preview.getContext('2d')!;
  ctx.clearRect(0, 0, preview.width, preview.height);
  if (!crop.w || !crop.h) return;
  const s = Math.min(preview.width / crop.w, preview.height / crop.h);
  const w = crop.w * s, h = crop.h * s;
  ctx.drawImage(cropImg, crop.x, crop.y, crop.w, crop.h, (preview.width - w) / 2, (preview.height - h) / 2, w, h);
}
function showBox() {
  const r = cropImg.getBoundingClientRect(), k = r.width / cropImg.naturalWidth;
  Object.assign(cropBox.style, { left: `${crop.x * k}px`, top: `${crop.y * k}px`, width: `${crop.w * k}px`, height: `${crop.h * k}px` });
  cropBox.hidden = !crop.w;
  drawPreview();
}
let dragFrom: { x: number; y: number } | null = null;
const toNatural = (e: PointerEvent) => {
  const r = cropImg.getBoundingClientRect(), k = cropImg.naturalWidth / r.width;
  return { x: Math.max(0, Math.min(cropImg.naturalWidth, (e.clientX - r.left) * k)), y: Math.max(0, Math.min(cropImg.naturalHeight, (e.clientY - r.top) * k)) };
};
$('crop-stage').addEventListener('pointerdown', (e) => { dragFrom = toNatural(e); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); e.preventDefault(); });
$('crop-stage').addEventListener('pointermove', (e) => {
  if (!dragFrom) return;
  const p = toNatural(e);
  crop = { x: Math.min(dragFrom.x, p.x), y: Math.min(dragFrom.y, p.y), w: Math.abs(p.x - dragFrom.x), h: Math.abs(p.y - dragFrom.y) };
  showBox();
});
$('crop-stage').addEventListener('pointerup', () => { dragFrom = null; readPrinted(); });

// Printed text is read on this device each time the crop settles, so the owner sees it before anything is sent.
let printed = '';
let readSeq = 0;
async function readPrinted() {
  const seq = ++readSeq;
  printed = '';
  $('printed').hidden = true;
  if (crop.w < 16 || crop.h < 16) return;
  const text = await readLabel(await cropToJpeg(cropImg.src, crop));
  if (seq !== readSeq || !text) return;
  printed = text;
  $('printed').hidden = false;
  $('printed').replaceChildren(tag('on_device')!, el('span', {}, ` “${text}”`));
}

function openPrice(it: Item) {
  const photo = photos.find((p) => it.photoIds.includes(p.id));
  if (!photo) return;
  pricing = it;
  $('price-title').textContent = it.label ?? it.kind;
  $('price-result').textContent = '';
  $('candidates').replaceChildren();
  $('price-search').replaceChildren();
  $('printed').hidden = true;
  printed = '';
  cropImg.onload = () => {
    // Default crop: the middle half of the photo, so nothing is sent until the owner sees it.
    crop = { x: cropImg.naturalWidth * 0.25, y: cropImg.naturalHeight * 0.25, w: cropImg.naturalWidth * 0.5, h: cropImg.naturalHeight * 0.5 };
    showBox();
    readPrinted();
  };
  cropImg.src = photo.url;
  dlg.showModal();
}

const candidateName = (c: Candidate, fallback: string) => [c.make, c.model].filter(Boolean).join(' ') || fallback;

function choose(it: Item, r: Identified, c: Candidate, match: 'exact' | 'close') {
  eachCopy(it.key, (i) => {
    i.price = { make: c.make, model: c.model, usd: c.usd, sources: r.sources, source: r.source, bytesSent: r.bytesSent, match, url: c.url || undefined, why: c.why || undefined };
    if (i.decision === 'pending') i.decision = 'keep';
  });
  announce(`${candidateName(c, it.kind)} at ${usd(c.usd)}`);
  render();
  dlg.close();
}

function showCandidates(it: Item, r: Identified) {
  const list = r.candidates.map((c) => {
    const exact = el('button', { type: 'button', className: 'primary' }, 'This one');
    const close = el('button', { type: 'button' }, 'Close enough');
    exact.addEventListener('click', () => choose(it, r, c, 'exact'));
    close.addEventListener('click', () => choose(it, r, c, 'close'));
    return el('li', { className: 'candidate' },
      el('div', { className: 'candidate-head' },
        c.url ? el('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, candidateName(c, it.kind)) : el('strong', {}, candidateName(c, it.kind)),
        el('span', { className: 'candidate-usd' }, usd(c.usd))),
      c.why ? el('p', { className: 'candidate-why' }, c.why) : null,
      el('div', { className: 'candidate-actions' }, exact, close));
  });
  const none = el('button', { type: 'button', className: 'quiet' }, 'None of these');
  none.addEventListener('click', () => dlg.close());
  $('candidates').replaceChildren(...list, el('li', { className: 'candidate-none' }, none));
  $('candidates').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (r.searchHtml) {
    // Google Search suggestions must be shown with grounded results; isolate their markup.
    const host = el('div');
    host.attachShadow({ mode: 'open' }).innerHTML = r.searchHtml;
    $('price-search').replaceChildren(host);
  }
}

$('crop-send').addEventListener('click', async () => {
  if (!pricing || crop.w < 16 || crop.h < 16) return;
  const btn = $('crop-send');
  if (btn.getAttribute('aria-disabled') === 'true') return;
  btn.setAttribute('aria-disabled', 'true');
  $('price-result').textContent = 'Searching shops…';
  $('candidates').replaceChildren();
  try {
    const b64 = await cropToJpeg(cropImg.src, crop);
    const it = pricing;
    const r = await identifyItem(b64, it.kind, it.label, printed);
    sent.push({ what: `Crop of ${it.label ?? it.kind}${printed ? ' + printed text' : ''}`, bytes: r.bytesSent });
    $('price-result').textContent = '';
    showCandidates(it, r);
    render();
  } catch (e) {
    $('price-result').textContent = `Nothing found: ${(e as Error).message}`;
  } finally {
    btn.removeAttribute('aria-disabled');
  }
});

// ---------- claim ----------
const limitInput = $<HTMLInputElement>('limit');
const caInput = $<HTMLInputElement>('ca');
limitInput.addEventListener('input', () => render());
caInput.addEventListener('change', () => render());
$('export').addEventListener('click', () => {
  const blob = new Blob([toCsv(view(), photos)], { type: 'text/csv' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'contents-list.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
});

$('wipe').addEventListener('click', async () => {
  if (!confirm('Delete every photo, item and price from this device?')) return;
  await save('v1', null);
  location.reload();
});

$('share').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(toShared(items, DEVICE), null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'afterlist-items.json' });
  a.click();
  URL.revokeObjectURL(a.href);
});
const importInput = $<HTMLInputElement>('import');
importInput.addEventListener('change', async () => {
  const f = importInput.files?.[0];
  importInput.value = '';
  if (!f) return;
  try {
    const list = parseShared(await f.text());
    shared = [...shared.filter((i) => !i.devices.includes(list.device)), ...list.items];
    $('open').hidden = true;
    $('work').hidden = false;
    announce(`Added ${list.items.length} items from ${list.device}.`);
    render();
  } catch (e) {
    announce(`Couldn’t add that file: ${(e as Error).message}`);
  }
});

// ---------- render ----------
function tag(source?: string, ms?: number) {
  if (!source) return null;
  const onDevice = source === 'on_device';
  return el('span', { className: `tag ${onDevice ? 'device' : 'cloud'}` }, `${onDevice ? 'On this device' : 'Cloud'}${ms ? ` · ${(ms / 1000).toFixed(1)} s` : ''}`);
}

function photoCard(p: Photo) {
  const sel = el('select');
  sel.setAttribute('aria-label', `Room for ${p.name}`);
  for (const r of ROOMS) sel.append(el('option', { value: r, selected: r === p.room }, r));
  sel.addEventListener('change', () => { p.room = sel.value as Room; roomSetByUser.add(p.id); remerge(); render(); });
  const status = p.status === 'done' ? tag(p.source, p.ms) : el('span', { className: `tag ${p.status === 'failed' ? 'failed' : ''}` }, p.status === 'failed' ? `Not read: ${p.error ?? ''}` : p.status === 'scanning' ? 'Reading…' : deviceReady ? 'Waiting' : 'Needs on-device model');
  return el('figure', { className: `card ${p.status}` },
    p.url ? el('img', { src: p.url, alt: '', loading: 'lazy' }) : el('div', { className: 'noimg' }),
    el('figcaption', {},
      el('div', { className: 'card-row' }, status, sel),
      p.found.length ? el('ul', { className: 'chips' }, ...p.found.map((f) => el('li', {}, f.count > 1 ? `${f.kind} ×${f.count}` : f.kind))) : null,
    ),
  );
}

function itemRow(it: Item) {
  const name = it.label ?? it.kind;
  const evidence = it.origin === 'spoken' ? 'From memory' : it.origin === 'shared' ? `From ${it.devices.join(', ')}` : `${it.photoIds.length} photo${it.photoIds.length > 1 ? 's' : ''}${it.devices.length > 1 ? ` · ${it.devices.length} devices` : ''}`;
  const objects = it.objects && (it.objects.length > 1 || it.unsure?.length)
    ? el('ul', { className: 'objects' }, ...it.objects.map((o, n) => el('li', {}, thumb(o[0], `${name} ${n + 1}`), el('span', { className: 'muted' }, o.length > 1 ? `in ${o.length} photos` : '1 photo'))))
    : null;
  const ask = it.unsure?.[0];
  const same = ask ? sameOne(name, ask.a, ask.b) : null;
  const keep = el('button', { type: 'button', className: it.decision === 'keep' ? 'on' : '' }, 'Keep');
  keep.setAttribute('aria-pressed', String(it.decision === 'keep'));
  keep.addEventListener('click', () => { const d = it.decision === 'keep' ? 'pending' : 'keep'; eachCopy(it.key, (i) => (i.decision = d)); render(); });
  const reject = el('button', { type: 'button', className: it.decision === 'reject' ? 'on' : '' }, 'Not ours');
  reject.setAttribute('aria-pressed', String(it.decision === 'reject'));
  reject.addEventListener('click', () => { const d = it.decision === 'reject' ? 'pending' : 'reject'; eachCopy(it.key, (i) => (i.decision = d)); render(); });

  const priceCell = el('div', { className: 'price-cell' });
  if (it.price) {
    const p = it.price;
    const label = [p.make, p.model].filter(Boolean).join(' ') || name;
    const href = p.url || p.sources[0]?.uri;
    priceCell.append(tag(p.source)!);
    if (p.match) priceCell.append(el('span', { className: `match ${p.match}` }, p.match === 'exact' ? 'Exact' : 'Comparable'));
    priceCell.append(
      href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label) : el('span', {}, label),
      el('span', { className: 'muted' }, usd(p.usd)),
    );
  }
  const manual = el('input', { inputMode: 'numeric', value: it.manualUsd?.toString() ?? '', placeholder: '$' });
  manual.setAttribute('aria-label', `Your price for ${name}`);
  manual.addEventListener('change', () => { const v = Number(manual.value.replace(/[^0-9.]/g, '')); eachCopy(it.key, (i) => (i.manualUsd = manual.value && v > 0 ? v : undefined)); render(); });
  priceCell.append(manual);
  if (it.photoIds.some((id) => base64ById.has(id)) && cloudConfigured) {
    const b = el('button', { type: 'button' }, it.price ? 'Change' : 'Find model');
    b.addEventListener('click', () => openPrice(it));
    priceCell.append(b);
  }
  return el('li', { className: `item ${it.decision}` },
    el('div', { className: 'item-main' },
      el('span', { className: 'item-name' }, it.count > 1 ? `${name} ×${it.count}` : name),
      el('span', { className: 'muted' }, evidence),
      unitPrice(it) !== undefined ? el('span', { className: 'line-total' }, usd(lineTotal(it))) : null,
    ),
    el('div', { className: 'item-actions' }, keep, reject),
    objects,
    same,
    priceCell,
  );
}

/** A crop of where something was seen, drawn on this device. */
const thumbs = new Map<string, string>();
function thumb(s: Seen, alt: string) {
  const img = el('img', { className: 'thumb', alt, width: 56, height: 56 });
  const url = photos.find((p) => p.id === s.photoId)?.url;
  if (thumbs.has(s.id)) img.src = thumbs.get(s.id)!;
  else if (url) void (async () => {
    const i = new Image(); i.src = url; await i.decode();
    const W = i.naturalWidth, H = i.naturalHeight;
    const b64 = await cropToJpeg(url, { x: s.box.x * W, y: s.box.y * H, w: s.box.w * W, h: s.box.h * H });
    thumbs.set(s.id, `data:image/jpeg;base64,${b64}`);
    img.src = thumbs.get(s.id)!;
  })().catch(() => {});
  return img;
}

function sameOne(name: string, a: Seen, b: Seen) {
  const answer = (v: boolean) => { answers[pairKey(a.id, b.id)] = v; remerge(); render(); };
  const yes = el('button', { type: 'button' }, 'Same');
  yes.addEventListener('click', () => answer(true));
  const no = el('button', { type: 'button' }, 'Different');
  no.addEventListener('click', () => answer(false));
  return el('div', { className: 'same-one' },
    el('span', {}, `Same ${name}?`),
    thumb(a, `${name}, ${photos.find((p) => p.id === a.photoId)?.name ?? ''}`),
    thumb(b, `${name}, ${photos.find((p) => p.id === b.photoId)?.name ?? ''}`),
    yes, no,
  );
}

let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    // Photos are stored as the small JPEGs read on this device; object URLs are rebuilt on load.
    void save('v1', {
      seq,
      photos: photos.map((p) => ({ ...p, url: '', status: p.status === 'scanning' ? 'waiting' : p.status })),
      jpegs: [...base64ById],
      items,
      shared,
      sent,
      roomSetByUser: [...roomSetByUser],
      answers,
      limit: limitInput.value,
      ca: caInput.checked,
    });
  }, 400);
}

function render() {
  persist();
  $('cloud-notice').hidden = cloudConfigured;

  // Photos by room.
  const done = photos.filter((p) => p.status === 'done').length;
  const left = photos.filter((p) => p.status === 'waiting' || p.status === 'scanning').length;
  $('scan-progress').textContent = photos.length ? (left ? `${done} of ${photos.length} read on this device` : `${done} of ${photos.length} read on this device`) : '';
  const byRoom = new Map<string, Photo[]>();
  for (const p of photos) byRoom.set(p.room, [...(byRoom.get(p.room) ?? []), p]);
  $('rooms').replaceChildren(...[...byRoom].map(([room, ps]) => el('section', { className: 'room' }, el('h3', {}, `${room} · ${ps.length}`), el('div', { className: 'grid' }, ...ps.map(photoCard)))));

  // Items by room.
  const visible = view();
  $('list-count').textContent = visible.length ? `${visible.filter((i) => i.decision === 'keep').length} kept of ${visible.length}` : '';
  const itemsByRoom = new Map<string, Item[]>();
  for (const it of visible) itemsByRoom.set(it.room, [...(itemsByRoom.get(it.room) ?? []), it]);
  $('items').replaceChildren(...[...itemsByRoom].map(([room, its]) => {
    const all = el('button', { type: 'button', className: 'keep-all' }, 'Keep all');
    all.setAttribute('aria-label', `Keep everything in ${room}`);
    all.addEventListener('click', () => { for (const it of its) if (it.decision === 'pending') eachCopy(it.key, (i) => (i.decision = 'keep')); render(); });
    return el('section', { className: 'item-room' }, el('div', { className: 'room-bar' }, el('h3', {}, room), its.some((i) => i.decision === 'pending') ? all : null), el('ul', {}, ...its.map(itemRow)));
  }));

  // Claim maths.
  const limit = Number(limitInput.value.replace(/[^0-9.]/g, '')) || 0;
  const pr = policy(visible, limit, caInput.checked);
  $('t-listed').textContent = usd(pr.listed);
  $('t-advance-row').hidden = !caInput.checked;
  $('t-advance').textContent = usd(pr.advance);
  $('t-unlocks').textContent = usd(pr.unlocks);
  $('t-unpriced').textContent = pr.unpriced ? `${pr.unpriced} kept item${pr.unpriced > 1 ? 's' : ''} without a price` : '';

  // Ledger.
  $('l-device').textContent = `${done} photo${done === 1 ? '' : 's'}`;
  $('l-cloud').textContent = bytes(sent.reduce((s, x) => s + x.bytes, 0));
  $('l-sent').replaceChildren(...(sent.length ? sent.map((s) => el('li', {}, `${s.what} · ${bytes(s.bytes)}`)) : [el('li', {}, 'No photo has left this device')]));
}

interface Saved { seq: number; photos: Photo[]; jpegs: [string, string][]; items: Item[]; shared?: Item[]; sent: typeof sent; roomSetByUser: string[]; answers?: Record<string, boolean>; limit: string; ca: boolean }
async function restore() {
  const st = await load<Saved>('v1');
  if (!st?.photos?.length && !st?.items?.length && !st?.shared?.length) return;
  seq = st.seq;
  for (const [id, b64] of st.jpegs) base64ById.set(id, b64);
  photos = st.photos.map((p) => ({ ...p, url: base64ById.has(p.id) ? `data:image/jpeg;base64,${base64ById.get(p.id)}` : '' }));
  items = st.items;
  shared = st.shared ?? [];
  sent.push(...st.sent);
  st.roomSetByUser.forEach((id) => roomSetByUser.add(id));
  answers = st.answers ?? {};
  remerge();
  limitInput.value = st.limit;
  caInput.checked = st.ca;
  $('open').hidden = true;
  $('work').hidden = false;
}

void Promise.all([restore(), checkModel()]).then(() => { render(); pump(); });
