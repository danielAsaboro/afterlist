import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import './style.css';
import { availability, cloudConfigured, cloudScan, deviceScan, identifyItem, initializeDeviceModel, parseLine, readLabel, searchShops, suggestPrices, writeLetter, cloudError, config, loadConfig, onRan, type Availability, type Candidate, type Identified } from './firebase';
import { CloudConsent, scanGated } from './cloudscan';
import { acceptSuggested, combine, itemKey, lineTotal, mergeItems, parseShared, policy, toCsv, toShared, unitPrice, type Item, type Photo, type Seen } from './inventory';
import { pairKey } from './group';
import { cropToJpeg, imageFileToJpeg, videoFrames } from './media';
import { ROOMS, isKind, type Room } from './vocab';
import { load, save } from './store';
import { icon, type IconName } from './icons';
import { labelFrom, parseQuery, searchItems, shopWords } from './search';
import { batchWords, needsPrice, priceBatches, priceWords, type PriceBatch } from './prices';
import { fillLetter, letterPrompt } from './letter';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Kid = Node | string | null | false | undefined;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props) as HTMLElementTagNameMap[K];
  for (const k of kids) if (k) e.append(k);
  return e;
};
/** Sets attributes (aria-*, data-*) that aren't element properties. */
const attrs = <E extends Element>(e: E, a: Record<string, string>) => { for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); return e; };
const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const bytes = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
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
/** Every cloud call: what went, its bytes, and the tokens the cloud reported for it. */
const sent: { what: string; bytes: number; tokens?: number }[] = [];
/** Bytes handed to the household's own devices over the same Wi-Fi link: never through a server. */
const handed: { to: string; bytes: number }[] = [];
/** Every model call, by where the SDK says it ran. */
const calls = { on_device: 0, in_cloud: 0 };
onRan((s) => { calls[s]++; persist(); });
/** What other devices call this one; the owner can change it when connecting. */
let myName = DEVICE === 'This phone' ? 'Phone' : 'Laptop';
let seq = 0;
/** The policy the list is for. Kept on this device only: never exported or sent. */
let limit = '150000';
let ca = false;
let household = '';
let insurer = '';
let policyNumber = '';
const policyNow = () => policy(view(), Number(limit.replace(/[^0-9.]/g, '')) || 0, ca, { share: config.noListShare, cap: config.noListCap });

// ---------- on-device model ----------
let deviceReady = false;
let model: Availability | 'error' | 'checking' = 'checking';
let modelDetail = '';
let modelProgress = 0;
const modelText = () => ({
  checking: 'Checking on-device model…',
  unavailable: cloudConfigured ? 'No on-device model in this browser: photos are read in the cloud only if you say yes' : 'No on-device model in this browser: photos can’t be read',
  downloadable: 'On-device model not downloaded',
  downloading: `Downloading on-device model…${modelProgress ? ` ${Math.round(modelProgress * 100)}%` : ''}`,
  available: 'On-device model ready',
  error: `On-device model error: ${modelDetail}`,
})[model];
const modelShort = () => ({ checking: 'Checking model…', unavailable: 'No on-device model', downloadable: 'Model not downloaded', downloading: 'Downloading model…', available: 'On-device ready', error: 'Model error' })[model];
function setModel(state: typeof model, detail = '') {
  model = state;
  modelDetail = detail;
  deviceReady = state === 'available';
  render();
}
async function checkModel() {
  try { setModel(await availability()); } catch (e) { setModel('error', (e as Error).message); }
}
/** Only on a user gesture (the Download button), never on load. */
async function downloadModel() {
  modelProgress = 0;
  setModel('downloading');
  try {
    await initializeDeviceModel((f) => {
      modelProgress = f;
      const bar = document.getElementById('model-progress') as HTMLProgressElement | null;
      if (bar) bar.value = f;
      const text = document.getElementById('model-state');
      if (text) text.textContent = modelText();
    });
    await checkModel();
    pump();
  } catch (e) { setModel('error', (e as Error).message); }
}

// ---------- cloud scan: only with no on-device model, only on a yes for that batch ----------
/** The owner's yes, per batch. In memory only: never saved, never assumed for the next batch. */
const consent = new CloudConsent();
const noDeviceModel = () => model === 'unavailable';
const cloudOffer = () => noDeviceModel() && cloudConfigured && config.cloudScan;
/** Photos still waiting that the owner hasn't said yes to; with no model they wait until asked again. */
const unasked = () => photos.filter((p) => p.status === 'waiting' && !consent.has(p.id));
const cloudDlg = $<HTMLDialogElement>('cloud-dlg');
let asking: ((yes: boolean) => void) | null = null;
cloudDlg.addEventListener('close', () => { asking?.(cloudDlg.returnValue === 'yes'); asking = null; });
/** Asks before anything leaves; Not now (or Escape) sends nothing. */
async function askCloud(ids: string[]) {
  if (!ids.length || !cloudOffer() || cloudDlg.open) return;
  const n = ids.length;
  $('cloud-title').textContent = n === 1 ? 'Scan this photo in the cloud?' : 'Scan these photos in the cloud?';
  $('cloud-body').textContent = `This device can’t read photos by itself. If you continue, a smaller copy of ${n === 1 ? 'this photo' : `each of these ${n} photos`} is sent to Google (Firebase AI Logic, Gemini) to list the items, then the copies are discarded by the app. It’s optional: you can skip this and type or speak items instead.`;
  $('cloud-yes').textContent = `Scan ${plural(n, 'photo')} in the cloud`;
  cloudDlg.returnValue = '';
  const yes = await new Promise<boolean>((resolve) => { asking = resolve; cloudDlg.showModal(); });
  if (yes) { consent.grant(ids); announce(`Scanning ${plural(n, 'photo')} in the cloud.`); }
  render();
  pump();
}

// ---------- adding photos ----------
const fileInput = $<HTMLInputElement>('file');
const pickPhotos = () => fileInput.click();
fileInput.addEventListener('change', () => { void addFiles([...(fileInput.files ?? [])]); fileInput.value = ''; });
// Drop photos anywhere on the page.
document.body.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('over'); });
document.body.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); });
document.body.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('over'); void addFiles([...((e as DragEvent).dataTransfer?.files ?? [])]); });

async function addFiles(files: File[]) {
  const usable = files.filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type) || f.type.startsWith('video/'));
  if (!usable.length) return;
  const before = new Set(photos.map((p) => p.id));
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
  announce(`Added ${plural(usable.length, 'file')}.`);
  render();
  pump();
  // This batch only. Earlier photos the owner said Not now to stay unread until asked from Photos.
  if (cloudOffer()) void askCloud(photos.filter((p) => !before.has(p.id) && p.status === 'waiting').map((p) => p.id));
}

// ---------- scan queue: one photo at a time, on this device; in the cloud only on the owner's yes ----------
let scanning = false;
const roomSetByUser = new Set<string>();
const next = () => photos.find((x) => x.status === 'waiting' && (deviceReady || consent.has(x.id)));
async function pump() {
  if (scanning) return render();
  scanning = true;
  try {
    for (let p = next(); p; p = next()) {
      p.status = 'scanning';
      render();
      try {
        // Every cloud byte is counted as it is sent, on one ledger line per photo.
        const name = p.name;
        let line: { what: string; bytes: number; tokens?: number } | null = null;
        const onSend = (n: number, t = 0) => { if (!line) sent.push((line = { what: `Photo “${name}”, smaller copy, to scan`, bytes: 0, tokens: 0 })); line.bytes += n; line.tokens = (line.tokens ?? 0) + t; };
        const r = await scanGated(p.id, base64ById.get(p.id)!, { deviceReady, noDeviceModel: noDeviceModel(), consent, device: deviceScan, cloud: cloudScan(onSend) });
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
  const done = photos.filter((p) => p.status === 'done');
  const inCloud = done.filter((p) => p.source === 'in_cloud').length;
  announce(`${done.length - inCloud} photos read on this device${inCloud ? `, ${inCloud} in the cloud` : ''}. ${items.length} things found.`);
}

// ---------- spoken or typed, in a sheet ----------
const sayDlg = $<HTMLDialogElement>('say-dlg');
const sayInput = $<HTMLInputElement>('say-input');
function openSay() { $('say-error').textContent = ''; sayDlg.showModal(); sayInput.focus(); }
$('say-close').addEventListener('click', () => sayDlg.close());
sayDlg.addEventListener('click', (e) => { if (e.target === sayDlg) sayDlg.close(); }); // click on the backdrop
$('say').addEventListener('submit', async (e) => {
  e.preventDefault();
  const line = sayInput.value.trim();
  if (!line) return;
  sayInput.disabled = true;
  $('say-error').textContent = '';
  try {
    const r = await parseLine(line, false);
    const kind = isKind(r.kind) ? r.kind : 'other';
    const key = itemKey(r.room, kind, r.name);
    items = mergeItems(photos, [...items.filter((i) => i.key !== key), { key, room: r.room, kind, label: r.name, count: r.count, photoIds: [], devices: [DEVICE], confirmed: true, decision: 'keep', origin: 'spoken' }], answers);
    if (r.bytesSent) sent.push({ what: `Your words: “${line}”`, bytes: r.bytesSent });
    sayInput.value = '';
    sayDlg.close();
    announce(`Added ${r.name} to ${r.room}.`);
  } catch (err) {
    $('say-error').textContent = `Couldn’t add that: ${(err as Error).message}`;
  } finally {
    sayInput.disabled = false;
    if (sayDlg.open) sayInput.focus();
    render();
  }
});

// Chrome's on-device speech recognition (processLocally). Mic buttons are hidden when the browser can't do it locally.
type SR = { lang: string; interimResults: boolean; processLocally?: boolean; start(): void; stop(): void; onresult: ((e: { results: { 0: { transcript: string } }[] }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
const SRCtor = (globalThis as unknown as { SpeechRecognition?: { new (): SR; available?: (o: unknown) => Promise<string>; install?: (o: unknown) => Promise<boolean> } }).SpeechRecognition;
const SR_OPTS = { langs: ['en-US'], processLocally: true };
let speechReady = false;
/** True when speech works here, or can be installed on the first press (a user gesture). */
let speechOffered = false;
(async () => {
  if (!SRCtor?.available) return;
  try {
    const a = await SRCtor.available(SR_OPTS);
    speechReady = a === 'available';
    speechOffered = speechReady || (a === 'downloadable' && Boolean(SRCtor.install));
    $('mic').hidden = !speechOffered;
    if (speechOffered) render();
  } catch { /* stays hidden */ }
})();
/** Listens once, on this device, and hands the words over. The button shows it is listening (aria-pressed). */
async function listen(mic: HTMLElement, onText: (text: string) => void) {
  if (!SRCtor || mic.getAttribute('aria-pressed') === 'true') return;
  if (!speechReady) {
    mic.setAttribute('aria-disabled', 'true');
    announce('Installing on-device speech…');
    try { speechReady = Boolean(await SRCtor.install?.(SR_OPTS)); } catch { speechReady = false; }
    mic.removeAttribute('aria-disabled');
    if (!speechReady) return announce('On-device speech is not available. Type instead.');
  }
  const rec = new SRCtor();
  rec.lang = 'en-US';
  rec.interimResults = false;
  rec.processLocally = true;
  let heard = '';
  mic.setAttribute('aria-pressed', 'true');
  announce('Listening…');
  rec.onresult = (e) => { heard = e.results[0][0].transcript; };
  rec.onerror = (e) => announce(e.error === 'no-speech' ? 'Didn’t hear anything. Try again or type.' : `Speech: ${e.error}`);
  rec.onend = () => { mic.setAttribute('aria-pressed', 'false'); if (heard) onText(heard); };
  rec.start();
}
$('mic').addEventListener('click', () => void listen($('mic'), (t) => { sayInput.value = t; $<HTMLFormElement>('say').requestSubmit(); }));

// ---------- search: the household's own list on this device; shops in the cloud only on a yes ----------
let query = '';
/**
 * A search field with a mic. [onChange] redraws only the results, so the field, its caret and the
 * screen reader's place stay put while typing.
 */
function searchBox(onChange: () => void, id: string) {
  const input = el('input', { type: 'search', id, value: query, placeholder: 'Search your items', autocomplete: 'off', enterKeyHint: 'search' });
  input.dataset.k = id;
  input.setAttribute('aria-describedby', `${id}-count`);
  const set = (v: string) => { query = v; onChange(); };
  input.addEventListener('input', () => set(input.value));
  const mic = round('mic', 'Speak to search', () => void listen(mic, (t) => { input.value = t; set(t); input.focus(); }));
  mic.setAttribute('aria-pressed', 'false');
  mic.hidden = !speechOffered;
  const form = el('form', { className: 'search' },
    el('label', { htmlFor: id, className: 'visually-hidden' }, 'Search your items'),
    el('span', { className: 'search-field' }, icon('search', 20), input), mic);
  form.setAttribute('role', 'search');
  form.addEventListener('submit', (e) => { e.preventDefault(); input.blur(); onChange(); });
  return form;
}
/** "3 items match" for the field's description and the live region. */
const matchText = (n: number) => (query.trim() ? (n ? `${plural(n, 'item')} ${n === 1 ? 'matches' : 'match'} “${query.trim()}”` : `Nothing on your list matches “${query.trim()}”`) : '');
let lastAnnounced = '';
let announceTimer = 0;
/** Announced after a pause in typing, not on every key. */
function announceMatches(n: number) {
  clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => { const t = matchText(n); if (t && t !== lastAnnounced) announce((lastAnnounced = t)); }, 700);
}

/** One search result: where it is, and a link to the photo it was seen in (or its room). */
function hitRow(it: Item) {
  const name = it.label ?? it.kind;
  const p = photos.find((x) => it.photoIds.includes(x.id));
  const href = p ? `#/photo/${encodeURIComponent(p.id)}` : `#/items/${encodeURIComponent(it.room)}`;
  const seen = p ? plural(it.photoIds.length, 'photo') : it.origin === 'spoken' ? 'From memory' : it.origin === 'shared' ? `From ${it.devices.join(', ')}` : 'No photo here';
  const a = el('a', { href, className: 'card row-card' },
    p?.url ? el('img', { src: p.url, alt: '', className: 'row-thumb small' }) : el('span', { className: 'row-thumb small icon-thumb' }, icon(it.origin === 'spoken' ? 'pen' : 'list', 22)),
    el('span', { className: 'row-body' },
      el('strong', { className: 'ellipsis' }, it.count > 1 ? `${name} ×${it.count}` : name),
      el('span', { className: 'tags' }, roomTag(it.room), el('span', { className: 'muted' }, it.decision === 'reject' ? 'Not ours' : seen))),
    icon('chevron'));
  a.setAttribute('aria-label', `${name}, ${it.room}, ${seen.toLowerCase()}${it.decision === 'reject' ? ', marked not ours' : ''}. Open ${p ? 'photo' : 'room'}`);
  return a;
}

/** Search shops for the owner's words: opens a sheet that shows the words before anything is sent. */
function shopsButton() {
  const words = shopWords(query);
  if (!words) return null;
  if (!cloudConfigured) return el('p', { className: 'muted' }, 'Cloud not configured: searching shops is off.');
  return button(withIcon('cloud', `Search shops for “${words}”…`), () => openFind(words), 'wide shops', 'shops');
}

const findDlg = $<HTMLDialogElement>('find-dlg');
const findFor = $<HTMLSelectElement>('find-for');
let finding: { words: string; targets: Item[] } | null = null;
function openFind(words: string) {
  const targets = searchItems(words, view()).filter((h) => h.item.decision !== 'reject').map((h) => h.item).slice(0, 5);
  finding = { words, targets };
  $('find-words').textContent = `“${words}”`;
  $('find-result').textContent = '';
  $('find-candidates').replaceChildren();
  $('find-search').replaceChildren();
  const pq = parseQuery(words);
  findFor.replaceChildren(
    ...targets.map((t, n) => el('option', { value: String(n) }, `${t.label ?? t.kind} · ${cap(t.room)}`)),
    el('option', { value: 'new' }, `New item: ${labelFrom(words)} · ${cap(pq.room ?? 'other')}`));
  $('find-send').hidden = false;
  findDlg.showModal();
}
$('find-send').addEventListener('click', async () => {
  const f = finding;
  const btn = $('find-send');
  if (!f || btn.getAttribute('aria-disabled') === 'true') return;
  btn.setAttribute('aria-disabled', 'true');
  $('find-result').textContent = 'Searching shops…';
  try {
    const r = await searchShops(f.words, (n, t) => { sent.push({ what: `Your words, to search shops: “${f.words}”`, bytes: n, tokens: t }); persist(); });
    $('find-result').textContent = `${plural(r.candidates.length, 'match', 'matches')} found in the cloud.`;
    btn.hidden = true;
    showShopCandidates(f, r);
    render();
  } catch (e) {
    $('find-result').textContent = `Nothing found: ${cloudError(e)}`;
  } finally {
    btn.removeAttribute('aria-disabled');
  }
});

function chooseShop(f: { words: string; targets: Item[] }, r: Identified, c: Candidate, match: 'exact' | 'close') {
  const price = { make: c.make, model: c.model, usd: c.usd, sources: r.sources, source: r.source, bytesSent: r.bytesSent, match, url: c.url || undefined, why: c.why || undefined };
  const target = findFor.value === 'new' ? null : f.targets[Number(findFor.value)];
  let name: string;
  if (target) {
    eachCopy(target.key, (i) => { i.price = price; if (i.decision === 'pending') i.decision = 'keep'; });
    name = target.label ?? target.kind;
  } else {
    const pq = parseQuery(f.words);
    const kind = pq.kinds[0] ?? 'other';
    const room = pq.room ?? 'other';
    name = labelFrom(f.words);
    const key = itemKey(room, kind, name);
    items = mergeItems(photos, [...items.filter((i) => i.key !== key), { key, room, kind, label: name, count: 1, photoIds: [], devices: [DEVICE], confirmed: true, decision: 'keep', origin: 'spoken', price }], answers);
  }
  announce(`${name}: ${candidateName(c, name)} at ${usd(c.usd)}`);
  findDlg.close();
  render();
}

function showShopCandidates(f: { words: string; targets: Item[] }, r: Identified) {
  const list = r.candidates.map((c) => {
    const nm = candidateName(c, f.words);
    const exact = button('This one', () => chooseShop(f, r, c, 'exact'), 'primary');
    const close = button('Close enough', () => chooseShop(f, r, c, 'close'));
    exact.setAttribute('aria-label', `This one: ${nm}, ${usd(c.usd)}`);
    close.setAttribute('aria-label', `Close enough: ${nm}, ${usd(c.usd)}`);
    return el('li', { className: 'candidate' },
      el('div', { className: 'candidate-head' },
        c.url ? el('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, nm) : el('strong', {}, nm),
        el('span', { className: 'candidate-usd' }, usd(c.usd))),
      el('div', { className: 'tags' }, tag(r.source), pageTag(r, c)),
      c.why ? el('p', { className: 'candidate-why' }, c.why) : null,
      el('div', { className: 'candidate-actions' }, exact, close));
  });
  $('find-candidates').replaceChildren(...howMatched(r), ...list, el('li', { className: 'candidate-none' }, button('None of these', () => findDlg.close(), 'quiet')));
  if (r.searchHtml) {
    // Google Search suggestions must be shown with grounded results; isolate their markup.
    const host = el('div');
    host.attachShadow({ mode: 'open' }).innerHTML = r.searchHtml;
    $('find-search').replaceChildren(host);
  }
  $<HTMLElement>('find-candidates').querySelector('button')?.focus();
}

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
      el('div', { className: 'tags' }, tag(r.source), pageTag(r, c)),
      c.why ? el('p', { className: 'candidate-why' }, c.why) : null,
      el('div', { className: 'candidate-actions' }, exact, close));
  });
  const none = el('button', { type: 'button', className: 'quiet' }, 'None of these');
  none.addEventListener('click', () => dlg.close());
  $('candidates').replaceChildren(...howMatched(r), ...list, el('li', { className: 'candidate-none' }, none));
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
    const r = await identifyItem(b64, it.kind, it.label, printed, (n, t) => { sent.push({ what: `Crop of ${it.label ?? it.kind}${printed ? ' + printed text' : ''}`, bytes: n, tokens: t }); persist(); });
    $('price-result').textContent = '';
    showCandidates(it, r);
    render();
  } catch (e) {
    $('price-result').textContent = `Nothing found: ${cloudError(e)}`;
  } finally {
    btn.removeAttribute('aria-disabled');
  }
});

// ---------- price suggestions: words only, cloud with search, the owner accepts each ----------
/** Items whose words are out right now. */
const priceAsking = new Set<string>();
/** Google Search suggestion markup per item, shown with its suggestion (Google requires it with grounded results). */
const suggestHtml = new Map<string, string>();
const quoteWords = (b: PriceBatch) => b.items.map(priceWords).join('; ');

/** One call per batch, one after another; each item gets a suggestion, or a blank price with a retry. */
async function runSuggest(batches: PriceBatch[]): Promise<{ found: number; failed: number; html?: string; error?: string }> {
  let found = 0, failed = 0, html: string | undefined, error: string | undefined;
  for (const b of batches) {
    for (const it of b.items) { priceAsking.add(it.key); eachCopy(it.key, (i) => (i.suggestError = undefined)); }
    render();
    try {
      const r = await suggestPrices(b, (n, t) => { sent.push({ what: `Item words, to suggest prices: “${quoteWords(b)}”`, bytes: n, tokens: t }); persist(); });
      html ??= r.searchHtml;
      b.items.forEach((it, n) => {
        const c = r.perItem[n];
        if (c) { found++; if (r.searchHtml) suggestHtml.set(it.key, r.searchHtml); }
        else failed++;
        eachCopy(it.key, (i) => {
          if (c) i.suggested = { ...c, sources: r.sources, source: r.source, bytesSent: Math.round(r.bytesSent / b.items.length) };
          else i.suggestError = 'No price found on the web';
        });
      });
    } catch (e) {
      error = cloudError(e);
      failed += b.items.length;
      for (const it of b.items) eachCopy(it.key, (i) => (i.suggestError = error));
    } finally {
      for (const it of b.items) priceAsking.delete(it.key);
      render();
    }
  }
  announce(`${plural(found, 'price')} suggested${failed ? `, ${failed} without a price` : ''}.${found ? ' Accept, edit or skip each one.' : ''}`);
  return { found, failed, html, error };
}

const suggestOne = (it: Item) => void runSuggest([{ room: it.room, items: [it] }]);

const pricesDlg = $<HTMLDialogElement>('prices-dlg');
let pricesBatches: PriceBatch[] = [];
function openPrices(its: Item[]) {
  pricesBatches = priceBatches(its);
  if (!pricesBatches.length) return;
  const n = pricesBatches.reduce((s, b) => s + b.items.length, 0);
  $('prices-words').replaceChildren(...pricesBatches.flatMap((b, k) => [
    pricesBatches[k - 1]?.room === b.room ? null : el('li', { className: 'room' }, cap(b.room)),
    ...b.items.map((it) => el('li', {}, `“${priceWords(it)}”`)),
  ].filter((x): x is HTMLLIElement => !!x)));
  const size = pricesBatches.reduce((s, b) => s + new Blob([batchWords(b)]).size, 0);
  $('prices-calls').textContent = `${plural(n, 'item')} · ${plural(pricesBatches.length, 'request')} (one per room) · about ${bytes(size)}`;
  $('prices-result').textContent = '';
  $('prices-search').replaceChildren();
  $('prices-send').hidden = false;
  pricesDlg.showModal();
}
$('prices-send').addEventListener('click', async () => {
  const btn = $('prices-send');
  if (btn.getAttribute('aria-disabled') === 'true' || !pricesBatches.length) return;
  btn.setAttribute('aria-disabled', 'true');
  $('prices-result').textContent = 'Asking the web for prices…';
  try {
    const r = await runSuggest(pricesBatches);
    pricesBatches = [];
    btn.hidden = true;
    $('prices-result').textContent = `${plural(r.found, 'price')} suggested${r.failed ? `, ${r.failed} left blank` : ''}${r.error ? ` (${r.error})` : ''}.${r.found ? ' Accept, edit or skip each one on its card.' : ' Try again from any card.'}`;
    if (r.html) {
      const host = el('div');
      host.attachShadow({ mode: 'open' }).innerHTML = r.html;
      $('prices-search').replaceChildren(host);
    }
  } finally {
    btn.removeAttribute('aria-disabled');
  }
});

/** Under a kept item with no price: ask (showing the words), wait, a suggestion to accept, edit or skip, or a retry. */
function suggestStrip(it: Item, name: string): HTMLElement | null {
  if (it.decision !== 'keep' || unitPrice(it) !== undefined || !cloudConfigured) return null;
  const words = priceWords(it);
  if (priceAsking.has(it.key)) return attrs(el('div', { className: 'suggest' }, el('span', { className: 'muted' }, `Asking the web for a price for “${words}”…`)), { role: 'status' });
  const s = it.suggested;
  if (s) {
    const nm = [s.make, s.model].filter(Boolean).join(' ') || name;
    const accept = button('Accept', () => { eachCopy(it.key, (i) => { i.price = acceptSuggested(s); i.suggested = undefined; }); suggestHtml.delete(it.key); announce(`${name}: ${usd(s.usd)} accepted`); render(); }, 'primary', `accept:${it.key}`);
    const edit = button('Edit', () => {
      eachCopy(it.key, (i) => { i.price = acceptSuggested(s); i.manualUsd = s.usd; i.suggested = undefined; });
      suggestHtml.delete(it.key);
      render();
      const f = [...document.querySelectorAll<HTMLInputElement>('[data-k]')].find((e) => e.dataset.k === `price:${it.key}`);
      f?.focus(); f?.select();
    }, '', `edit:${it.key}`);
    const skip = button('Skip', () => { eachCopy(it.key, (i) => (i.suggested = undefined)); suggestHtml.delete(it.key); announce(`${name}: suggestion skipped`); render(); }, 'quiet', `skip:${it.key}`);
    accept.setAttribute('aria-label', `Accept ${nm}, ${usd(s.usd)}, for ${name}`);
    edit.setAttribute('aria-label', `Edit the suggested price for ${name}`);
    skip.setAttribute('aria-label', `Skip the suggested price for ${name}`);
    let search: HTMLElement | null = null;
    const html = suggestHtml.get(it.key);
    if (html) { search = el('div'); search.attachShadow({ mode: 'open' }).innerHTML = html; }
    return el('div', { className: 'suggest' },
      el('div', { className: 'suggest-head' }, tag(s.source), el('span', { className: 'match suggested' }, 'Suggestion'),
        s.url ? el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, nm) : el('strong', {}, nm),
        el('span', { className: 'suggest-usd' }, usd(s.usd))),
      s.why ? el('span', { className: 'muted' }, s.why) : null,
      el('div', { className: 'suggest-actions' }, accept, edit, skip), search);
  }
  const ask = button(withIcon('cloud', it.suggestError ? 'Try again' : 'Suggest a price'), () => suggestOne(it), it.suggestError ? '' : 'quiet', `suggest:${it.key}`);
  ask.setAttribute('aria-label', `${it.suggestError ? 'Try again: suggest' : 'Suggest'} a price for ${name}. Sends only: ${words}`);
  return el('div', { className: 'suggest' },
    it.suggestError ? el('span', { className: 'error' }, `No price yet: ${it.suggestError}`) : null,
    el('span', {}, 'Only these words leave your device: ', el('span', { className: 'words' }, `“${words}”`)),
    el('div', { className: 'suggest-actions' }, ask));
}

// ---------- export, share, delete ----------
function download(name: string, type: string, text: string) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  URL.revokeObjectURL(a.href);
}
const exportList = () => download('contents-list.csv', 'text/csv', toCsv(view(), photos));
// ---------- cover letter: PREFER_IN_CLOUD, streamed; owner details filled in on this device ----------
const letterDlg = $<HTMLDialogElement>('letter-dlg');
let letterText = '';
const letterDetails = () => ({ name: household, insurer, policy: policyNumber });
function openLetter() {
  const kept = view().filter((i) => i.decision === 'keep');
  const prompt = letterPrompt(view(), policyNow().listed);
  const can = cloudConfigured || deviceReady;
  $('letter-what').textContent = !kept.length ? 'Keep some items first.'
    : !can ? 'Needs the on-device model, or a deployment with the cloud set up.'
    : cloudConfigured ? `Sends only your kept list (${plural(kept.length, 'item')}, ${bytes(new Blob([prompt]).size)}). Your name, insurer and policy number are filled in on this device.`
    : 'Written on this device. Nothing is sent.';
  $('letter-send').hidden = !kept.length || !can;
  $('letter-text').textContent = letterText ? fillLetter(letterText, letterDetails()) : '';
  $('letter-tags').replaceChildren();
  $('letter-done').hidden = !letterText;
  letterDlg.showModal();
}
$('letter-send').addEventListener('click', async () => {
  const btn = $('letter-send');
  if (btn.getAttribute('aria-disabled') === 'true') return;
  btn.setAttribute('aria-disabled', 'true');
  $('letter-done').hidden = true;
  $('letter-tags').replaceChildren(el('span', { className: 'muted' }, 'Writing…'));
  const out = $('letter-text');
  const t0 = performance.now();
  try {
    const r = await writeLetter(letterPrompt(view(), policyNow().listed), (t) => { out.textContent = fillLetter(t, letterDetails()); }, (n, t) => { sent.push({ what: 'Kept list, to write the cover letter', bytes: n, tokens: t }); persist(); });
    letterText = r.text;
    out.textContent = fillLetter(r.text, letterDetails());
    $('letter-tags').replaceChildren(tag(r.source, performance.now() - t0)!);
    $('letter-done').hidden = false;
    announce(`Cover letter written ${r.source === 'on_device' ? 'on this device' : 'in the cloud'}.`);
  } catch (e) {
    $('letter-tags').replaceChildren(el('span', { className: 'error' }, `Not written: ${cloudError(e)}`));
  } finally {
    btn.removeAttribute('aria-disabled');
    render();
  }
});
$('letter-copy').addEventListener('click', () => void navigator.clipboard.writeText($('letter-text').textContent ?? '').then(() => announce('Letter copied.')));
$('letter-save').addEventListener('click', () => download('cover-letter.txt', 'text/plain', $('letter-text').textContent ?? ''));
const shareList = () => download('afterlist-items.json', 'application/json', JSON.stringify(toShared(items, DEVICE), null, 1));
async function wipe() {
  if (!confirm('Delete every photo, item and price from this device?')) return;
  restored = false; // stop a pending save from writing the old state back
  await save('v1', null);
  location.hash = '#/';
  location.reload();
}

const importInput = $<HTMLInputElement>('import');
importInput.addEventListener('change', async () => {
  const f = importInput.files?.[0];
  importInput.value = '';
  if (!f) return;
  try {
    const list = parseShared(await f.text());
    shared = [...shared.filter((i) => !i.devices.includes(list.device)), ...list.items];
    announce(`Added ${list.items.length} items from ${list.device}.`);
    render();
  } catch (e) {
    announce(`Couldn’t add that file: ${(e as Error).message}`);
  }
});

// Same Wi-Fi link: photos and list straight to another device, set up by QR code, no server in between.
async function openLinkDialog() {
  const [{ openLink }, { incoming, outgoing }] = await Promise.all([import('./linkui'), import('./handoff')]);
  openLink($<HTMLDialogElement>('link'), {
    name: () => myName,
    setName: (n) => { myName = n; persist(); },
    bundle: () => outgoing(photos, base64ById, items, DEVICE, myName),
    take: (b) => {
      const got = incoming(b, photos, shared, DEVICE, myName);
      photos = got.photos;
      for (const [id, jpeg] of got.jpegs) base64ById.set(id, jpeg);
      shared = got.shared;
      remerge();
      render();
      pump(); // photos the other device hadn't read yet are read here, on this device
      return got.added;
    },
    handed: (to, n) => { handed.push({ to, bytes: n }); render(); },
    announce,
  });
}

// ---------- small pieces ----------
function tag(source?: string, ms?: number) {
  if (!source) return null;
  const onDevice = source === 'on_device';
  return el('span', { className: `tag ${onDevice ? 'device' : 'cloud'}` }, `${onDevice ? 'On this device' : 'Cloud'}${ms ? ` · ${(ms / 1000).toFixed(1)} s` : ''}`);
}
const urlKey = (u: string) => { try { const x = new URL(u); return `${x.host.replace(/^www\./, '')}${x.pathname.replace(/\/$/, '')}`; } catch { return u; } };
/** The shop page behind a candidate was really fetched by URL context, not only named by the model. */
const pageTag = (r: Identified, c: Candidate) => (c.url && r.read.some((u) => urlKey(u) === urlKey(c.url)) ? el('span', { className: 'tag' }, 'Shop page read') : null);
/** Gemini's own thought summary: how it searched and compared. Plain text, never markup. */
const howMatched = (r: Identified) => (r.thinking ? [el('li', { className: 'how-matched' }, el('details', {}, el('summary', {}, 'How it matched'), el('p', {}, r.thinking)))] : []);
const roomTag = (room: string) => el('span', { className: 'tag room' }, cap(room));
function photoStatus(p: Photo) {
  if (p.status === 'done') return tag(p.source, p.ms);
  if (p.status === 'failed') return el('span', { className: 'tag failed' }, `Not read: ${p.error ?? ''}`);
  return el('span', { className: 'muted' }, p.status === 'scanning' ? 'Reading…' : deviceReady || consent.has(p.id) ? 'Waiting' : cloudOffer() ? 'Not read: no on-device model' : 'Needs on-device model');
}
const photoTitle = (p: Photo) => cap(p.found.map((f) => f.kind).join(', ') || p.name);
function button(label: Kid, onClick: () => void, className = '', key?: string) {
  const b = el('button', { type: 'button', className }, label);
  b.addEventListener('click', onClick);
  if (key) b.dataset.k = key;
  return b;
}
const withIcon = (name: IconName, text: string) => el('span', { className: 'with-icon' }, icon(name, 18), text);
function round(name: IconName, label: string, onClick: () => void) {
  const b = button(icon(name, 22), onClick, 'round', `round:${label}`);
  b.setAttribute('aria-label', label);
  return b;
}
function back(fallback: string) {
  return round('back', 'Back', () => { if (navigated) history.back(); else location.hash = fallback; });
}
const h1 = (text: string) => el('h1', { tabIndex: -1 }, text);
function sectionHead(title: string, link?: { text: string; href: string }) {
  return el('div', { className: 'section-head' }, el('h2', {}, title), link ? el('a', { href: link.href, className: 'see-all' }, link.text) : null);
}

// ---------- views ----------
interface View { node: Node; update?: () => void }

function homeView(): View {
  const v = view();
  const pr = policyNow();
  const pending = v.filter((i) => i.decision === 'pending').length;
  const kept = v.filter((i) => i.decision === 'keep').length;
  const rooms = ROOMS.filter((r) => v.some((i) => i.room === r) || photos.some((p) => p.room === r));
  const last = [...photos].reverse().find((p) => p.status === 'done');

  const pill = el('a', { href: '#/settings', className: `model-pill ${model}` }, el('span', { className: 'dot' }), modelShort());
  pill.setAttribute('aria-label', `${modelText()}. Settings`);
  const banner = (badge: Kid, text: string, act: string | (() => void)) => {
    const kids = [el('span', { className: 'badge' }, badge), el('span', { className: 'banner-text' }, text), icon('chevron')];
    return typeof act === 'string' ? el('a', { href: act, className: 'banner' }, ...kids) : button(el('span', { className: 'banner-inner' }, ...kids), act, 'banner');
  };
  const hero = el('section', { className: 'hero' },
    el('div', { className: 'hero-top' }, el('span', { className: 'brand' }, 'Afterlist'), pill),
    h1('Your list unlocks'),
    el('p', { className: 'hero-amount' }, usd(pr.unlocks)),
    ca ? el('p', { className: 'hero-sub' }, `+ ${usd(pr.advance)} paid without a list`) : null,
    pending ? banner(String(pending), `${plural(pending, 'item')} to review`, '#/items')
      : !v.length && !photos.length ? banner(icon('camera'), 'Add photos of your home', pickPhotos)
        : banner(icon('check'), 'Every item reviewed', '#/items'),
    el('div', { className: 'card summary' },
      el('div', { className: 'summary-main' },
        el('h2', {}, `${plural(kept, 'item')} listed`),
        el('p', { className: 'meta' }, icon('tag', 16), pr.unpriced ? `${pr.unpriced} without a price` : kept ? 'All priced' : 'Nothing kept yet')),
      el('div', { className: 'summary-foot' },
        el('div', {}, el('span', { className: 'muted' }, `Listed · limit ${usd(Number(limit) || 0)}`), el('strong', {}, usd(pr.listed))),
        button(withIcon('export', 'Export list'), exportList, 'primary'))),
  );

  const left = photos.filter((p) => p.status === 'waiting' || p.status === 'scanning').length;
  const add = el('section', { className: 'block' },
    sectionHead('Add to your list'),
    el('div', { className: 'chips-row' },
      button(withIcon('camera', 'Photos & videos'), pickPhotos, 'chip'),
      button(withIcon('pen', 'From memory'), openSay, 'chip'),
      el('a', { href: '#/items', className: 'chip' }, withIcon('list', 'All items')),
      button(withIcon('share', 'Share list'), shareList, 'chip')),
    left && deviceReady ? el('p', { className: 'muted' }, `Reading ${plural(left, 'photo')} on this device…`) : null,
    cloudScanButton(),
  );

  const roomsBlock = rooms.length ? el('section', { className: 'block' },
    sectionHead('Rooms', { text: 'See all', href: '#/items' }),
    attrs(el('div', { className: 'rooms-scroll' }, ...rooms.map((r) => {
      const ps = photos.filter((p) => p.room === r);
      const cover = (ps.find((p) => p.status === 'done' && p.url) ?? ps.find((p) => p.url))?.url;
      const n = v.filter((i) => i.room === r && i.decision !== 'reject').length;
      return el('a', { href: `#/items/${encodeURIComponent(r)}`, className: 'room-card' },
        cover ? el('img', { src: cover, alt: '', loading: 'lazy' }) : el('span', { className: 'room-fill' }),
        el('span', { className: 'room-count' }, plural(n, 'item')),
        el('span', { className: 'room-name' }, el('strong', {}, cap(r)), el('span', {}, plural(ps.length, 'photo'))));
    })), { 'data-keep-scroll': 'rooms' }),
  ) : null;

  const lastBlock = last ? el('section', { className: 'block' },
    sectionHead('Last read'),
    el('a', { href: `#/photo/${encodeURIComponent(last.id)}`, className: 'card row-card' },
      last.url ? el('img', { src: last.url, alt: '', className: 'row-thumb small' }) : el('span', { className: 'row-thumb small' }),
      el('span', { className: 'row-body' }, el('strong', { className: 'ellipsis' }, photoTitle(last)), el('span', { className: 'tags' }, roomTag(last.room), tag(last.source, last.ms))))) : null;

  return { node: el('div', { className: 'home' }, hero, homeSearch(), add, roomsBlock, lastBlock) };
}

/** Home's search: up to five matches from the list, then See all, then search shops. */
function homeSearch() {
  const count = el('p', { id: 'home-search-count', className: 'muted search-count' });
  const results = el('div', { className: 'search-results' });
  const refresh = () => {
    const hits = query.trim() ? searchItems(query, view()) : [];
    count.textContent = matchText(hits.length);
    results.replaceChildren(...[
      hits.length ? el('ul', { className: 'card-grid hits' }, ...hits.slice(0, 5).map((h) => el('li', {}, hitRow(h.item)))) : null,
      hits.length > 5 ? el('a', { href: '#/items', className: 'see-all' }, `See all ${hits.length} matches`) : null,
      shopsButton()].filter((x): x is NonNullable<typeof x> => x !== null));
    announceMatches(hits.length);
  };
  refresh();
  return el('section', { className: 'block search-block' }, el('h2', { className: 'visually-hidden' }, 'Search'), searchBox(refresh, 'home-search'), count, results);
}

/** With no on-device model, unread photos can be offered to the cloud again; it asks first. */
function cloudScanButton() {
  const ids = cloudOffer() ? unasked().map((p) => p.id) : [];
  return ids.length ? button(withIcon('cloud', `Scan ${plural(ids.length, 'unread photo')} in the cloud…`), () => void askCloud(ids), 'wide', 'cloud-scan') : null;
}

function photosView(): View {
  const done = photos.filter((p) => p.status === 'done');
  const inCloud = done.filter((p) => p.source === 'in_cloud').length;
  const head = el('div', { className: 'page-head' },
    el('div', {}, h1('Photos'), photos.length ? el('p', { className: 'muted' }, `${done.length - inCloud} of ${photos.length} read on this device${inCloud ? ` · ${inCloud} in the cloud` : ''}`) : null),
    round('plus', 'Add photos and videos', pickPhotos));
  if (!photos.length) {
    return { node: el('div', { className: 'page' }, head,
      button(el('span', { className: 'drop-inner' }, icon('photos', 40), el('strong', {}, 'Add photos and videos of your home'), el('span', { className: 'muted' }, 'or drop them here')), pickPhotos, 'drop')) };
  }
  const groups = ROOMS.map((r) => [r, photos.filter((p) => p.room === r)] as const).filter(([, ps]) => ps.length);
  return { node: el('div', { className: 'page' }, head, cloudScanButton(), ...groups.map(([r, ps]) => el('section', { className: 'group' },
    el('h2', { className: 'group-title' }, cap(r)),
    el('ul', { className: 'card-grid' }, ...ps.map((p) => el('li', {},
      el('a', { href: `#/photo/${encodeURIComponent(p.id)}`, className: `card row-card ${p.status}` },
        p.url ? el('img', { src: p.url, alt: '', loading: 'lazy', className: 'row-thumb' }) : el('span', { className: 'row-thumb' }),
        el('span', { className: 'row-body' }, roomTag(p.room), el('strong', { className: 'ellipsis' }, photoTitle(p)), photoStatus(p)),
        icon('chevron')))))))) };
}

function photoView(id: string): View {
  const p = photos.find((x) => x.id === id);
  if (!p) return { node: el('div', { className: 'page' }, el('div', { className: 'page-head' }, back('#/photos'), h1('Photo not found'))) };
  const sel = el('select', { className: 'pill-select' });
  sel.setAttribute('aria-label', 'Room');
  sel.dataset.k = `room:${p.id}`;
  for (const r of ROOMS) sel.append(el('option', { value: r, selected: r === p.room }, `Room: ${cap(r)}`));
  sel.addEventListener('change', () => { p.room = sel.value as Room; roomSetByUser.add(p.id); remerge(); render(); });
  const toRoom = el('a', { href: `#/items/${encodeURIComponent(p.room)}`, className: 'round' }, icon('list', 22));
  toRoom.setAttribute('aria-label', 'Items in this room');
  return { node: el('div', { className: 'page narrow' },
    el('div', { className: 'page-head' }, back('#/photos'), h1('Photo')),
    el('article', { className: 'card photo-detail' },
      p.url ? el('img', { src: p.url, alt: '' }) : el('div', { className: 'noimg' }),
      el('div', { className: 'photo-body' },
        el('div', { className: 'tags' }, roomTag(p.room), photoStatus(p)),
        el('h2', { className: 'ellipsis' }, p.name),
        p.found.length ? el('ul', { className: 'chips' }, ...p.found.map((f) => el('li', {}, f.count > 1 ? `${f.kind} ×${f.count}` : f.kind))) : null,
        el('div', { className: 'photo-actions' }, sel, toRoom)))) };
}

function itemsView(room?: Room): View {
  const all = view();
  const inRoom = room ? all.filter((i) => i.room === room) : all;
  const head = el('div', { className: 'page-head' }, back('#/'), h1(room ? cap(room) : 'All items'), round('pen', 'Add from memory', openSay));
  const meta = el('div', { className: 'items-meta' });
  const count = el('p', { id: 'items-search-count', className: 'muted search-count' });
  const body = el('div', {});
  // Typing redraws only the list below the field, so the field keeps focus and caret.
  const refresh = () => {
    const its = query.trim() ? searchItems(query, inRoom).map((h) => h.item) : inRoom;
    const pending = its.filter((i) => i.decision === 'pending');
    const keepAll = pending.length ? button('Keep all', () => { for (const it of pending) eachCopy(it.key, (i) => (i.decision = 'keep')); render(); }, 'toggle', 'keep-all') : null;
    const unpriced = cloudConfigured ? its.filter(needsPrice).length : 0;
    const suggestAll = unpriced ? button(withIcon('cloud', `Suggest prices (${unpriced})`), () => openPrices(its), 'toggle', 'suggest-all') : null;
    suggestAll?.setAttribute('aria-label', `Suggest prices for ${plural(unpriced, 'kept item')} without a price. Shows the words first.`);
    meta.replaceChildren(el('span', { className: 'muted' }, `${plural(its.length, 'item')} · ${its.filter((i) => i.decision === 'keep').length} kept`), keepAll ?? '', suggestAll ?? '');
    count.textContent = matchText(its.length);
    announceMatches(its.length);
    if (!inRoom.length) return body.replaceChildren(el('div', { className: 'card empty' }, el('strong', {}, 'Nothing listed yet'), button(withIcon('pen', 'Add from memory'), openSay, 'primary')), ...(query.trim() ? [shopsButton() ?? ''] : []));
    // Search results keep their best-first order; otherwise rooms in order.
    const groups = query.trim() ? [[null, its] as const] : (room ? [room] : ROOMS).map((r) => [r, its.filter((i) => i.room === r)] as const).filter(([, g]) => g.length);
    body.replaceChildren(...groups.map(([r, g]) => el('section', { className: 'group' },
      room || !r ? null : el('h2', { className: 'group-title' }, cap(r)),
      el('ul', { className: 'card-grid items' }, ...g.map(itemCard)))), shopsButton() ?? '');
  };
  refresh();
  return { node: el('div', { className: 'page' }, head, searchBox(refresh, 'items-search'), count, meta, body) };
}

function itemCard(it: Item) {
  const name = it.label ?? it.kind;
  const evidence = it.origin === 'spoken' ? 'From memory' : it.origin === 'shared' ? `From ${it.devices.join(', ')}` : `${plural(it.photoIds.length, 'photo')}${it.devices.length > 1 ? ` · ${it.devices.length} devices` : ''}`;
  const toggle = (label: string, d: 'keep' | 'reject') => {
    const on = it.decision === d;
    const b = button(on && d === 'keep' ? withIcon('check', label) : label, () => { const next = it.decision === d ? 'pending' : d; eachCopy(it.key, (i) => (i.decision = next)); render(); }, `toggle${on ? ' on' : ''}`, `${d}:${it.key}`);
    b.setAttribute('aria-pressed', String(on));
    return b;
  };
  let priceRow: HTMLElement | null = null;
  if (it.decision === 'keep') {
    const manual = el('input', { inputMode: 'numeric', value: it.manualUsd?.toString() ?? '', placeholder: '0' });
    manual.setAttribute('aria-label', `Your price for ${name}`);
    manual.dataset.k = `price:${it.key}`;
    manual.addEventListener('change', () => { const n = Number(manual.value.replace(/[^0-9.]/g, '')); eachCopy(it.key, (i) => (i.manualUsd = manual.value && n > 0 ? n : undefined)); render(); });
    priceRow = el('div', { className: 'price-row' },
      el('label', { className: 'money' }, el('span', { className: 'prefix' }, '$'), manual),
      it.photoIds.some((id) => base64ById.has(id)) && cloudConfigured ? button(it.price ? 'Change' : 'Find model', () => openPrice(it), 'quiet', `find:${it.key}`) : null);
  }
  let source: HTMLElement | null = null;
  if (it.price) {
    const p = it.price;
    const label = [p.make, p.model].filter(Boolean).join(' ') || name;
    const href = p.url || p.sources[0]?.uri;
    source = el('div', { className: 'price-source' }, tag(p.source),
      p.match ? el('span', { className: `match ${p.match}` }, p.match === 'exact' ? 'Exact' : 'Comparable') : null,
      href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label) : el('span', {}, label),
      el('span', { className: 'muted' }, usd(p.usd)));
  }
  const objects = it.objects && (it.objects.length > 1 || it.unsure?.length)
    ? el('ul', { className: 'objects' }, ...it.objects.map((o, n) => el('li', {}, thumb(o[0], `${name} ${n + 1}`), el('span', { className: 'muted' }, o.length > 1 ? `in ${o.length} photos` : '1 photo'))))
    : null;
  const ask = it.unsure?.[0];
  return el('li', { className: `card item ${it.decision}` },
    el('div', { className: 'item-head' },
      el('div', {}, el('strong', { className: 'item-name' }, it.count > 1 ? `${name} ×${it.count}` : name), el('span', { className: 'muted' }, query.trim() ? `${cap(it.room)} · ${evidence}` : evidence)),
      unitPrice(it) !== undefined ? el('strong', { className: 'line-total' }, usd(lineTotal(it))) : null),
    el('div', { className: 'item-actions' }, toggle('Keep', 'keep'), toggle('Not ours', 'reject')),
    priceRow, suggestStrip(it, name), source, objects, ask ? sameOne(name, ask.a, ask.b) : null);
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
  return el('div', { className: 'same-one' },
    el('strong', {}, `Same ${name}?`),
    el('div', { className: 'same-row' },
      thumb(a, `${name}, ${photos.find((p) => p.id === a.photoId)?.name ?? ''}`),
      thumb(b, `${name}, ${photos.find((p) => p.id === b.photoId)?.name ?? ''}`),
      button('Same', () => answer(true), 'toggle', `same:${a.id}`),
      button('Different', () => answer(false), 'toggle', `diff:${a.id}`)));
}

/** A labelled text field; [onInput] runs on every keystroke without rebuilding the view, so focus stays. */
function field(label: string, value: string, onInput: (v: string) => void, numeric = false) {
  const input = el('input', { value, inputMode: numeric ? 'numeric' : 'text', autocomplete: 'off' });
  input.addEventListener('input', () => onInput(input.value));
  return el('label', { className: 'field' }, el('span', {}, label), input);
}

function profileView(): View {
  const num = el('strong', { className: 'pc-number' });
  const lim = el('strong', {});
  const who = el('strong', { className: 'ellipsis' });
  const ins = el('span', { className: 'ellipsis' });
  const initials = el('span', { className: 'avatar' });
  const advance = el('div', { className: 'kv' }, el('span', { className: 'muted' }, 'Paid without a list'), el('strong', {}));
  const sw = el('input', { type: 'checkbox', checked: ca, id: 'ca' });
  sw.setAttribute('role', 'switch');
  sw.addEventListener('change', () => { ca = sw.checked; render(); });
  const update = () => {
    num.textContent = policyNumber || '—';
    lim.textContent = usd(Number(limit) || 0);
    who.textContent = household || 'Your household';
    ins.textContent = insurer;
    const ini = household.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
    initials.replaceChildren(ini || icon('person', 24));
    advance.hidden = !ca;
    advance.lastElementChild!.textContent = usd(policyNow().advance);
    persist();
  };
  const card = el('div', { className: 'policy-card' },
    el('div', { className: 'pc-top' }, el('div', {}, el('span', {}, 'Policy'), num), el('div', { className: 'pc-limit' }, el('span', {}, 'Limit'), lim)),
    el('div', { className: 'pc-who' }, initials, el('div', {}, who, ins)));
  return {
    update,
    node: el('div', { className: 'page narrow' },
      el('div', { className: 'page-head' }, h1('Profile')),
      card,
      el('h2', { className: 'block-title' }, 'Household'),
      el('div', { className: 'card form' },
        field('Household name', household, (v) => { household = v; update(); }),
        field('Insurer', insurer, (v) => { insurer = v; update(); }),
        field('Policy number', policyNumber, (v) => { policyNumber = v; update(); })),
      el('h2', { className: 'block-title' }, 'Policy'),
      el('div', { className: 'card form' },
        field('Contents limit (USD)', limit, (v) => { limit = v.replace(/[^0-9]/g, ''); update(); }, true),
        el('label', { className: 'switch-row', htmlFor: 'ca' }, el('span', {}, 'California total loss'), sw),
        advance),
      el('p', { className: 'muted with-icon' }, icon('phone', 16), 'Kept on this device only')),
  };
}

function settingsView(): View {
  const state = el('span', { id: 'model-state' });
  const dl = button(withIcon('export', 'Download on-device model'), () => void downloadModel(), 'primary wide');
  const bar = el('progress', { id: 'model-progress', max: 1, value: modelProgress });
  bar.setAttribute('aria-label', 'On-device model download');
  const dot = el('span', { className: 'badge-icon' }, icon('phone'));
  const ledgerDevice = el('strong', {});
  const ledgerCloud = el('strong', {});
  const ledgerLocal = el('strong', {});
  const ledgerRuns = el('strong', {});
  const localRow = el('div', { className: 'kv' }, el('span', { className: 'badge-icon' }, icon('wifi')), el('span', {}, 'Sent to your devices on this Wi-Fi'), ledgerLocal);
  const lines = el('ul', { className: 'ledger-lines' });
  const notice = el('p', { className: 'notice' }, 'Cloud not configured: pricing is off, everything else runs on this device.');
  const navRow = (name: IconName, text: string, act: () => void, cls = '') => button(el('span', { className: 'nav-row-inner' }, icon(name, 22), el('span', {}, text), icon('chevron', 18)), act, `nav-row ${cls}`, `nav:${text}`);
  const update = () => {
    state.textContent = modelText();
    dot.className = `badge-icon ${deviceReady ? 'device' : ''}`;
    dl.hidden = model !== 'downloadable';
    bar.hidden = model !== 'downloading';
    bar.value = modelProgress;
    notice.hidden = cloudConfigured;
    const done = photos.filter((p) => p.status === 'done' && p.source !== 'in_cloud').length;
    ledgerDevice.textContent = plural(done, 'photo');
    ledgerCloud.textContent = bytes(sent.reduce((s, x) => s + x.bytes, 0));
    localRow.hidden = !handed.length;
    ledgerLocal.textContent = bytes(handed.reduce((s, x) => s + x.bytes, 0));
    const all = calls.on_device + calls.in_cloud;
    ledgerRuns.textContent = all ? `${Math.round((100 * calls.on_device) / all)}% · ${calls.on_device} of ${all}` : '—';
    const ls = [...sent.map((s) => `${s.what} · ${bytes(s.bytes)}${s.tokens ? ` · ${s.tokens.toLocaleString('en-US')} tokens` : ''}`), ...handed.map((h) => `Photos and list to ${h.to}, on this Wi-Fi · ${bytes(h.bytes)}`)];
    lines.replaceChildren(...(ls.length ? ls.map((l) => el('li', {}, l)) : [el('li', {}, 'No photo has left this device')]));
  };
  return {
    update,
    node: el('div', { className: 'page narrow' },
      el('div', { className: 'page-head' }, h1('Settings')),
      el('h2', { className: 'block-title' }, 'On-device model'),
      el('div', { className: 'card pad stack' }, el('div', { className: 'kv' }, dot, state), dl, bar, notice),
      el('h2', { className: 'block-title' }, 'Where your data went'),
      el('div', { className: 'card pad stack' },
        el('div', { className: 'kv' }, el('span', { className: 'badge-icon device' }, icon('phone')), el('span', {}, 'Read on this device'), ledgerDevice),
        el('div', { className: 'kv' }, el('span', { className: 'badge-icon cloud' }, icon('cloud')), el('span', {}, 'Sent to cloud'), ledgerCloud),
        el('div', { className: 'kv' }, el('span', { className: 'badge-icon device' }, icon('check')), el('span', {}, 'AI runs on this device'), ledgerRuns),
        localRow, lines),
      el('h2', { className: 'block-title' }, 'Your list'),
      el('div', { className: 'card list-card' },
        navRow('export', 'Export list', exportList),
        navRow('pen', 'Write cover letter', openLetter),
        navRow('wifi', 'Connect a device on this Wi-Fi', () => void openLinkDialog()),
        navRow('share', 'Share list to another device', shareList),
        navRow('import', 'Add a list from another device', () => importInput.click())),
      el('div', { className: 'card list-card' }, navRow('trash', 'Delete everything from this device', () => void wipe(), 'danger'))),
  };
}

// ---------- routing and render ----------
type Route = { tab: 'home' | 'photos' | 'profile' | 'settings' } | { page: 'items'; room?: Room } | { page: 'photo'; id: string };
function route(): Route {
  const [a, b] = location.hash.replace(/^#\/?/, '').split('/');
  if (a === 'photos' || a === 'profile' || a === 'settings') return { tab: a };
  if (a === 'items') return { page: 'items', room: b && (ROOMS as readonly string[]).includes(decodeURIComponent(b)) ? (decodeURIComponent(b) as Room) : undefined };
  if (a === 'photo' && b) return { page: 'photo', id: decodeURIComponent(b) };
  return { tab: 'home' };
}
/** True once the owner has moved within the app, so Back can use the browser's history. */
let navigated = false;
window.addEventListener('hashchange', () => { navigated = true; render(); });

for (const a of document.querySelectorAll<HTMLAnchorElement>('.tabs a')) {
  const name = ({ home: 'home', photos: 'photos', profile: 'person', settings: 'settings' } as const)[a.dataset.tab as 'home'];
  a.prepend(icon(name, 24));
}

let mounted = '';
let mountedUpdate: (() => void) | null = null;
function render() {
  persist();
  const r = route();
  const key = location.hash || '#/';
  document.body.dataset.page = 'tab' in r ? 'tab' : 'page';
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.tabs a')) {
    if ('tab' in r && a.dataset.tab === r.tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  // Form views (Profile, Settings) are built once and then only updated, so typing never loses focus.
  if (key === mounted && mountedUpdate) return mountedUpdate();
  const routeChanged = key !== mounted;
  // Rebuilding the other views keeps focus on the same control and the rooms strip where it was.
  const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.k;
  const scrolls = [...document.querySelectorAll<HTMLElement>('[data-keep-scroll]')].map((e) => [e.dataset.keepScroll, e.scrollLeft] as const);
  const v = 'tab' in r ? { home: homeView, photos: photosView, profile: profileView, settings: settingsView }[r.tab]() : r.page === 'items' ? itemsView(r.room) : photoView(r.id);
  mounted = key;
  mountedUpdate = v.update ?? null;
  $('view').replaceChildren(v.node);
  v.update?.();
  if (routeChanged) {
    window.scrollTo(0, 0);
    if (navigated) $('view').querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  } else {
    for (const [k, x] of scrolls) { const e = document.querySelector<HTMLElement>(`[data-keep-scroll="${k}"]`); if (e) e.scrollLeft = x; }
    const f = focusKey ? [...document.querySelectorAll<HTMLElement>('[data-k]')].find((e) => e.dataset.k === focusKey) : undefined;
    f?.focus({ preventScroll: true });
    if (f instanceof HTMLInputElement && f.type === 'search') f.setSelectionRange(f.value.length, f.value.length);
  }
}

// ---------- persistence ----------
/** Nothing is saved until the stored state has been read, so an early render can't overwrite it. */
let restored = false;
let saveTimer = 0;
function persist() {
  if (!restored) return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (!restored) return;
    // Photos are stored as the small JPEGs read on this device; object URLs are rebuilt on load.
    void save('v1', {
      seq,
      photos: photos.map((p) => ({ ...p, url: '', status: p.status === 'scanning' ? 'waiting' : p.status })),
      jpegs: [...base64ById],
      items,
      shared,
      sent,
      calls,
      handed,
      name: myName,
      roomSetByUser: [...roomSetByUser],
      answers,
      limit,
      ca,
      household,
      insurer,
      policyNumber,
    });
  }, 400);
}

interface Saved { seq: number; photos: Photo[]; jpegs: [string, string][]; items: Item[]; shared?: Item[]; sent: typeof sent; calls?: typeof calls; handed?: typeof handed; name?: string; roomSetByUser: string[]; answers?: Record<string, boolean>; limit: string; ca: boolean; household?: string; insurer?: string; policyNumber?: string }
async function restore() {
  const st = await load<Saved>('v1');
  if (st) {
    seq = st.seq ?? 0;
    for (const [id, b64] of st.jpegs ?? []) base64ById.set(id, b64);
    photos = (st.photos ?? []).map((p) => ({ ...p, url: base64ById.has(p.id) ? `data:image/jpeg;base64,${base64ById.get(p.id)}` : '' }));
    items = st.items ?? [];
    shared = st.shared ?? [];
    sent.push(...(st.sent ?? []));
    handed.push(...(st.handed ?? []));
    Object.assign(calls, st.calls ?? {});
    if (st.name) myName = st.name;
    (st.roomSetByUser ?? []).forEach((id) => roomSetByUser.add(id));
    answers = st.answers ?? {};
    remerge();
    limit = st.limit ?? limit;
    ca = Boolean(st.ca);
    household = st.household ?? '';
    insurer = st.insurer ?? '';
    policyNumber = st.policyNumber ?? '';
  }
  restored = true;
}

render();
// Rebuild once the saved state is in, so form views show it.
void Promise.all([restore(), checkModel()]).then(() => { mounted = ''; render(); pump(); });
// Remote Config: settings can change without a release; the defaults hold until (and unless) it arrives.
void loadConfig().then(() => { mounted = ''; render(); });
