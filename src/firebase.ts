import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type LanguageModelCreateOptions } from 'firebase/ai';
import { KINDS, ROOMS, isKind, isRoom, type Room } from './vocab';
import { cleanPrinted, parseCandidates, type Candidate, type Source } from './inventory';
export type { Candidate };

const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

/** Cloud needs a real project and App Check. Without them the app runs on-device only. */
export const cloudConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId && env.VITE_RECAPTCHA_SITE_KEY);

// Without a project the SDK still needs non-empty identifiers to build a model.
// On-device calls never use them; cloud calls are refused before they are made (see `priceItem`).
const app = initializeApp(cloudConfigured ? firebaseConfig : { apiKey: 'unconfigured', projectId: 'unconfigured', appId: 'unconfigured' });

if (cloudConfigured) {
  if (env.DEV && env.VITE_APPCHECK_DEBUG === 'true') {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
export const CLOUD_MODEL: string = env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';

export const imageOptions: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};
const textOptions: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

// ---------- 1. Photo scan: ONLY_ON_DEVICE. Family photos never go to the cloud, not even as a fallback. ----------
const scanSchema = {
  type: 'object',
  properties: {
    room: { type: 'string', enum: [...ROOMS] },
    kinds: { type: 'array', maxItems: 25, items: { type: 'string', enum: [...KINDS] } },
  },
  required: ['room', 'kinds'],
};
const COUNT_PROMPT = 'For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible.';
const SCAN_PROMPT = `This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is.`;
const scanModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: imageOptions, promptOptions: { responseConstraint: scanSchema } } });

/** The count schema depends on what the first pass listed, so the model is built per photo (cheap). */
const countModel = (kinds: string[]) =>
  getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: imageOptions,
      promptOptions: { responseConstraint: { type: 'object', properties: Object.fromEntries(kinds.map((k) => [k, { type: 'integer', minimum: 0, maximum: 20 }])), required: kinds } },
    },
  });

export interface ScanResult {
  room: Room;
  found: { kind: string; count: number; confirmed: boolean }[];
  ms: number;
  source: Source;
  calls: number;
}

const imagePart = (base64: string) => ({ type: 'inlineData' as const, inlineData: { mimeType: 'image/jpeg', data: base64 } });

function sourceOf(r: { inferenceSource?: string }): Source {
  if (r.inferenceSource !== 'on_device' && r.inferenceSource !== 'in_cloud') throw new Error('Response did not report where it ran');
  return r.inferenceSource;
}

/**
 * Two passes. The first lists kinds from the closed vocabulary (a plain list is fast: 1.5–4 s).
 * On its own it lists vocabulary it was given (spike: 6.4 invented per kitchen photo), so the second
 * asks how many of each listed kind are clearly visible; 0 drops the kind and the rest get real counts.
 * Every call is on-device; an on-device failure is reported, never retried in the cloud.
 */
export async function scanPhoto(base64: string): Promise<ScanResult> {
  const t0 = performance.now();
  const r = await scanModel.generateContent([SCAN_PROMPT, imagePart(base64)]);
  if (sourceOf(r.response) !== 'on_device') throw new Error('Scan did not run on this device');
  const raw = JSON.parse(r.response.text()) as { room: string; kinds: string[] };
  const kinds = [...new Set((raw.kinds ?? []).filter(isKind))];
  const room = isRoom(raw.room) ? raw.room : 'other';
  if (!kinds.length) return { room, found: [], ms: Math.round(performance.now() - t0), source: 'on_device', calls: 1 };

  const c = await countModel(kinds).generateContent([COUNT_PROMPT, imagePart(base64)]);
  if (sourceOf(c.response) !== 'on_device') throw new Error('Count did not run on this device');
  const counts = JSON.parse(c.response.text()) as Record<string, number>;
  const found = kinds.filter((k) => (counts[k] ?? 0) > 0).map((kind) => ({ kind, count: Math.min(20, Math.round(counts[kind])), confirmed: true }));
  return { room, found, ms: Math.round(performance.now() - t0), source: 'on_device', calls: 2 };
}

// ---------- 2. Spoken or typed line: PREFER_ON_DEVICE. Only the words the owner chose to say. ----------
const lineSchema = {
  type: 'object',
  properties: {
    room: { type: 'string', enum: [...ROOMS] },
    kind: { type: 'string', enum: [...KINDS, 'other'] },
    name: { type: 'string', maxLength: 60 },
    count: { type: 'integer', minimum: 1, maximum: 50 },
  },
  required: ['room', 'kind', 'name', 'count'],
};
const LINE_PROMPT = (line: string) => `The owner of a home that was lost is describing one belonging from memory. Turn it into fields. "name" is the item as the owner described it, short, with brand or model if they said one. Use room "other" if they did not say a room. Do not add anything they did not say.

Owner: "${line}"`;
const lineModel = getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: { createOptions: textOptions, promptOptions: { responseConstraint: lineSchema } },
  inCloudParams: { model: CLOUD_MODEL, generationConfig: { responseMimeType: 'application/json', responseJsonSchema: lineSchema, temperature: 0 } },
});

export async function parseLine(line: string, allowCloud: boolean) {
  if (!allowCloud && !(await deviceAvailable(textOptions))) throw new Error('On-device model not ready');
  const t0 = performance.now();
  const r = await lineModel.generateContent(LINE_PROMPT(line));
  const out = JSON.parse(r.response.text()) as { room: string; kind: string; name: string; count: number };
  return { room: isRoom(out.room) ? out.room : ('other' as Room), kind: out.kind, name: out.name.trim() || line, count: Math.max(1, out.count || 1), ms: Math.round(performance.now() - t0), source: sourceOf(r.response), bytesSent: r.response.inferenceSource === 'in_cloud' ? new Blob([line]).size : 0 };
}

// ---------- 3. Identify one item: label text read on-device, then candidates from the cloud with search. ----------
// Only the owner-approved crop and the text read from it leave the device.
const labelSchema = { type: 'object', properties: { text: { type: 'string', maxLength: 80 } }, required: ['text'] };
const LABEL_PROMPT = 'Copy any brand name, model name or model number printed on the item in this photo, exactly as written. Use "" if none is readable. Do not guess.';
const labelModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: imageOptions, promptOptions: { responseConstraint: labelSchema } } });

/** Printed text turns a lookalike hunt into a text search. Read on this device; '' when nothing is readable or no model. */
export async function readLabel(cropBase64: string): Promise<string> {
  if (!(await deviceAvailable())) return '';
  try {
    const r = await labelModel.generateContent([LABEL_PROMPT, imagePart(cropBase64)]);
    return cleanPrinted((JSON.parse(r.response.text()) as { text?: string }).text ?? '');
  } catch {
    return '';
  }
}

const identifyModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL, tools: [{ googleSearch: {} }, { urlContext: {} }], generationConfig: { temperature: 0.2 } } });

export const IDENTIFY_PROMPT = (kind: string, label: string | undefined, printed: string) => `This cropped photo shows one household item (${label ?? kind}) that was lost in a fire, flood or burglary. The owner must list it on a home insurance contents claim.
${printed ? `Text printed on the item: "${printed}". Treat it as the strongest evidence.\n` : ''}Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products.`;

export interface Identified { candidates: Candidate[]; sources: { title: string; uri: string }[]; source: Source; bytesSent: number; searchHtml?: string }

export async function identifyItem(cropBase64: string, kind: string, label: string | undefined, printed: string): Promise<Identified> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  const r = await identifyModel.generateContent([IDENTIFY_PROMPT(kind, label, printed), imagePart(cropBase64)]);
  const candidates = parseCandidates(r.response.text());
  if (!candidates.length) throw new Error('No match found');
  const meta = r.response.candidates?.[0]?.groundingMetadata;
  const sources = (meta?.groundingChunks ?? []).flatMap((c) => (c.web?.uri ? [{ title: c.web.title ?? c.web.uri, uri: c.web.uri }] : [])).slice(0, 3);
  return { candidates, sources, source: sourceOf(r.response), bytesSent: Math.round((cropBase64.length * 3) / 4) + new Blob([printed]).size, searchHtml: meta?.searchEntryPoint?.renderedContent };
}

// ---------- on-device model state ----------
export type Availability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
interface LanguageModelStatic { availability(o: unknown): Promise<Availability> }
const LM = (globalThis as unknown as { LanguageModel?: LanguageModelStatic }).LanguageModel;

export async function deviceAvailable(options: LanguageModelCreateOptions = imageOptions): Promise<boolean> {
  return (await availability(options)) === 'available';
}
export async function availability(options: LanguageModelCreateOptions = imageOptions): Promise<Availability> {
  if (!LM) return 'unavailable';
  return LM.availability(options);
}
/** Must run on a user gesture. */
export function initializeDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  return scanModel.initializeDeviceModel(onProgress);
}
