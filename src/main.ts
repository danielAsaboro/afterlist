import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import './style.css';
import { routePage, type Outcome, type PageAnalyzer } from './analyzer';
import { cloudConfigured, createFirebaseAnalyzer, createOptions, initializeDeviceModel } from './firebase';
import { createFixtureAnalyzer } from './fixture';
import { isSupported, openFile, type SourcePage } from './pages';
import { renderPage } from './render';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const useFixture = import.meta.env.DEV && params.has('fixture');

const analyzer: PageAnalyzer = useFixture
  ? createFixtureAnalyzer()
  : createFirebaseAnalyzer({ failDevice: import.meta.env.DEV && params.has('failDevice') });

$('fixture-notice').hidden = !analyzer.fixture;
$('cloud-notice').hidden = analyzer.fixture === true || cloudConfigured;

// ---------- announcements ----------
const announcer = $('announcer');
let announceTimer = 0;
function announce(text: string) {
  // Clear then set so repeated identical messages are still spoken.
  announcer.textContent = '';
  clearTimeout(announceTimer);
  announceTimer = window.setTimeout(() => (announcer.textContent = text), 50);
}

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const spokenSecs = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;
const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Visible provenance tag and the spoken sentence for one page. */
function describe(o: Outcome): { tag: string; spoken: string; kind: 'device' | 'cloud' | 'failed' } {
  const fx = analyzer.fixture ? ' (fixture)' : '';
  switch (o.route) {
    case 'device':
      return { kind: 'device', tag: `On this device · ${secs(o.ms)}${fx}`, spoken: `processed on this device, ${spokenSecs(o.ms)}${fx}.` };
    case 'device-kept':
      return { kind: 'device', tag: `On this device · ${secs(o.ms)} · ${o.reason}${fx}`, spoken: `processed on this device, ${spokenSecs(o.ms)}. Flagged complex: ${o.reason}${fx}.` };
    case 'cloud-flagged':
    case 'cloud-after-error':
    case 'cloud-unavailable':
      return { kind: 'cloud', tag: `Cloud · ${o.reason} · ${secs(o.ms)}${fx}`, spoken: `sent to cloud: ${o.reason}. ${spokenSecs(o.ms)}${fx}.` };
    case 'failed':
      return { kind: 'failed', tag: `Not read · ${o.reason}`, spoken: `could not be read: ${o.reason}.` };
  }
}

// ---------- on-device model state ----------
type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface LanguageModelStatic {
  availability(o: unknown): Promise<Availability>;
}
const LM = (globalThis as unknown as { LanguageModel?: LanguageModelStatic }).LanguageModel;
const modelState = $('model-state');
const modelBtn = $<HTMLButtonElement>('model-download');
const modelProgress = $<HTMLProgressElement>('model-progress');
let deviceReady = false;

function setModel(state: Availability | 'checking' | 'error', detail?: string) {
  deviceReady = state === 'available';
  modelBtn.hidden = state !== 'downloadable';
  modelProgress.hidden = state !== 'downloading';
  modelState.textContent = {
    checking: 'Checking on-device model…',
    unavailable: 'On-device model not available in this browser',
    downloadable: 'On-device model not downloaded',
    downloading: 'Downloading on-device model…',
    available: 'On-device model ready',
    error: `On-device model error: ${detail ?? ''}`,
  }[state];
  $('model').dataset.state = state;
}

async function checkModel() {
  if (analyzer.fixture) {
    modelState.textContent = 'Fixture mode';
    return;
  }
  if (!LM) return setModel('unavailable');
  try {
    setModel(await LM.availability(createOptions));
  } catch (e) {
    setModel('error', (e as Error).message);
  }
}

modelBtn.addEventListener('click', async () => {
  setModel('downloading');
  announce('Downloading on-device model.');
  let lastSpoken = 0;
  try {
    await initializeDeviceModel((f) => {
      modelProgress.value = f;
      modelState.textContent = `Downloading on-device model… ${Math.round(f * 100)}%`;
      const pct = Math.floor(f * 4) * 25;
      if (pct > lastSpoken && pct < 100) {
        lastSpoken = pct;
        announce(`Model download ${pct} percent.`);
      }
    });
    await checkModel();
    if (deviceReady) announce('On-device model ready.');
  } catch (e) {
    setModel('error', (e as Error).message);
    announce(modelState.textContent ?? '');
  }
});

// ---------- document ----------
interface PageState {
  source: SourcePage;
  outcome?: Outcome;
  status: 'waiting' | 'reading' | 'done';
}
let pages: PageState[] = [];
let docName = '';
let reading = false;
let runId = 0;

const fileInput = $<HTMLInputElement>('file');
const readBtn = $<HTMLButtonElement>('read');
const lock = $<HTMLInputElement>('lock');
const reader = $('reader');
const pageList = $('page-list');

function pageNavItem(p: PageState): HTMLLIElement {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = `#page-${p.source.number}`;
  const label = document.createElement('span');
  label.textContent = `Page ${p.source.number}`;
  const status = document.createElement('span');
  status.className = 'page-status';
  if (p.status === 'reading') status.textContent = 'Reading…';
  else if (p.outcome) {
    const d = describe(p.outcome);
    status.textContent = d.kind === 'device' ? 'On device' : d.kind === 'cloud' ? 'Cloud' : 'Not read';
    li.dataset.kind = d.kind;
  } else status.textContent = 'Not read yet';
  const sep = document.createElement('span');
  sep.className = 'visually-hidden';
  sep.textContent = ', ';
  a.append(label, sep, status);
  a.addEventListener('click', (ev) => {
    const target = document.getElementById(`page-${p.source.number}`);
    if (!target) return;
    ev.preventDefault();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
    history.replaceState(null, '', a.href);
  });
  li.append(a);
  return li;
}

function renderNav() {
  pageList.replaceChildren(...pages.map(pageNavItem));
}

function pageSection(p: PageState): HTMLElement {
  const n = p.source.number;
  const sec = document.createElement('section');
  sec.className = 'page';
  sec.id = `page-${n}`;
  sec.tabIndex = -1;
  const head = document.createElement('p');
  head.className = 'provenance';
  const num = document.createElement('span');
  num.className = 'page-num';
  num.textContent = `Page ${n}`;
  const tag = document.createElement('span');
  tag.className = 'tag';
  head.append(num, ' ', tag);

  const body = document.createElement('div');
  body.className = 'page-body';
  const preview = document.createElement('img');
  preview.className = 'preview';
  preview.alt = '';
  preview.setAttribute('aria-hidden', 'true');
  p.source.previewUrl().then((u) => (preview.src = u));

  if (p.outcome) {
    const d = describe(p.outcome);
    tag.textContent = d.tag;
    sec.setAttribute('aria-label', `Page ${n}, ${d.spoken.replace(/\.$/, '')}`);
    sec.dataset.kind = d.kind;
    if (p.outcome.page) body.append(renderPage(p.outcome.page));
  } else {
    tag.textContent = p.status === 'reading' ? 'Reading…' : 'Not read yet';
    sec.setAttribute('aria-label', `Page ${n}, ${tag.textContent}`);
    sec.dataset.kind = 'waiting';
  }
  sec.append(head, body, preview);
  return sec;
}

function updatePage(p: PageState) {
  const old = document.getElementById(`page-${p.source.number}`);
  const fresh = pageSection(p);
  const hadFocus = old && old.contains(document.activeElement);
  if (old) old.replaceWith(fresh);
  else reader.append(fresh);
  if (hadFocus) fresh.focus();
  renderNav();
  renderLedger();
}

function renderLedger() {
  const done = pages.filter((p) => p.outcome);
  const device = done.filter((p) => p.outcome!.source === 'on_device').length;
  const cloud = done.filter((p) => p.outcome!.source === 'in_cloud').length;
  const sent = done.filter((p) => p.outcome!.sentBytes > 0);
  const total = sent.reduce((s, p) => s + p.outcome!.sentBytes, 0);
  const pl = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
  $('ledger-device').textContent = pl(device);
  $('ledger-cloud').textContent = cloud || total ? `${pl(cloud)} · ${kb(total)}` : pl(0);
  const list = $('ledger-sent');
  if (!sent.length) {
    const li = document.createElement('li');
    li.textContent = 'Nothing';
    list.replaceChildren(li);
  } else {
    list.replaceChildren(
      ...sent.map((p) => {
        const li = document.createElement('li');
        li.textContent = `Page ${p.source.number} image, ${kb(p.outcome!.sentBytes)}: ${p.outcome!.reason}`;
        return li;
      }),
    );
  }
}

async function load(file: File) {
  if (!isSupported(file)) {
    announce('That file is not a PDF or an image.');
    return;
  }
  runId++;
  reading = false;
  setReadBtn();
  announce(`Opening ${file.name}.`);
  try {
    const src = await openFile(file);
    pages = src.map((source) => ({ source, status: 'waiting' }));
  } catch (e) {
    announce(`Could not open ${file.name}: ${(e as Error).message}`);
    return;
  }
  docName = file.name;
  $('doc-name').textContent = docName;
  reader.replaceChildren();
  pages.forEach((p) => reader.append(pageSection(p)));
  renderNav();
  renderLedger();
  $('open').hidden = true;
  $('doc').hidden = false;
  readBtn.focus();
  announce(`${file.name} opened, ${pages.length} page${pages.length === 1 ? '' : 's'}. Press Read document to start.`);
}

function setReadBtn() {
  readBtn.textContent = reading ? 'Reading…' : pages.some((p) => !p.outcome) ? 'Read document' : 'Read again';
  readBtn.setAttribute('aria-disabled', String(reading));
}

async function readAll() {
  if (reading) return;
  reading = true;
  const id = ++runId;
  const todo = pages.some((p) => !p.outcome) ? pages.filter((p) => !p.outcome) : pages;
  setReadBtn();
  let first = true;
  for (const p of todo) {
    if (id !== runId) return;
    p.status = 'reading';
    updatePage(p);
    let outcome: Outcome;
    try {
      const image = await p.source.render();
      outcome = await routePage(analyzer, image, { locked: lock.checked });
    } catch (e) {
      outcome = { route: 'failed', ms: 0, reason: (e as Error).message, sentBytes: 0 };
    }
    if (id !== runId) return;
    p.outcome = outcome;
    p.status = 'done';
    updatePage(p);
    announce(`Page ${p.source.number} ${describe(outcome).spoken}`);
    // Move into the reading view once, only if the user is still on the Read button.
    if (first && document.activeElement === readBtn) document.getElementById(`page-${p.source.number}`)?.focus();
    first = false;
  }
  reading = false;
  setReadBtn();
}

readBtn.addEventListener('click', () => {
  if (!reading && pages.every((p) => p.outcome)) pages.forEach((p) => (p.outcome = undefined));
  readAll();
});

lock.addEventListener('change', () => {
  announce(lock.checked ? 'Locked. Pages in this document stay on this device.' : 'Unlocked. Hard pages may be sent to cloud.');
});

fileInput.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  if (f) load(f);
  fileInput.value = '';
});

$('open-another').addEventListener('click', () => {
  runId++;
  reading = false;
  pages = [];
  lock.checked = false;
  $('doc').hidden = true;
  $('open').hidden = false;
  fileInput.focus();
});

const drop = $('drop');
for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const t of ['dragleave', 'drop']) drop.addEventListener(t, () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files[0];
  if (f) load(f);
});

checkModel();
