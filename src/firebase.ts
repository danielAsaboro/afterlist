import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type LanguageModelCreateOptions } from 'firebase/ai';
import { KINDS, ROOMS, isKind, isRoom, type Room } from './vocab';
import type { Price, Source } from './inventory';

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
    items: { type: 'array', maxItems: 20, items: { type: 'object', properties: { kind: { type: 'string', enum: [...KINDS] }, count: { type: 'integer', minimum: 1, maximum: 20 } }, required: ['kind', 'count'] } },
  },
  required: ['room', 'items'],
};
const CHECK_PROMPT = 'For each kind of thing, answer true only if it is clearly visible in this photo, otherwise false.';
const SCAN_PROMPT = `This is a photo of a room in someone's home. For each kind of belonging you can clearly see, give its kind from the list and how many. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is.`;
const scanModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: imageOptions, promptOptions: { responseConstraint: scanSchema } } });

/** The checklist schema depends on what the first pass listed, so the model is built per photo (cheap). */
const checklistModel = (kinds: string[]) =>
  getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: imageOptions,
      promptOptions: { responseConstraint: { type: 'object', properties: Object.fromEntries(kinds.map((k) => [k, { type: 'boolean' }])), required: kinds } },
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
 * Two passes. The first lists kinds from the closed vocabulary; on its own it tends to list vocabulary
 * it was given (spike: 6.4 invented per kitchen photo). The second asks for true/false on every listed kind
 * in one call, which removes most of those (2–4 s instead of one call per kind).
 * Every call is on-device; an on-device failure is reported, never retried in the cloud.
 */
export async function scanPhoto(base64: string): Promise<ScanResult> {
  const t0 = performance.now();
  const r = await scanModel.generateContent([SCAN_PROMPT, imagePart(base64)]);
  if (sourceOf(r.response) !== 'on_device') throw new Error('Scan did not run on this device');
  const raw = JSON.parse(r.response.text()) as { room: string; items: { kind: string; count: number }[] };
  const listed = new Map<string, number>();
  for (const it of raw.items ?? []) if (isKind(it.kind) && it.count > 0) listed.set(it.kind, Math.max(listed.get(it.kind) ?? 0, Math.min(it.count, 20)));
  const room = isRoom(raw.room) ? raw.room : 'other';
  if (!listed.size) return { room, found: [], ms: Math.round(performance.now() - t0), source: 'on_device', calls: 1 };

  const kinds = [...listed.keys()];
  const c = await checklistModel(kinds).generateContent([CHECK_PROMPT, imagePart(base64)]);
  if (sourceOf(c.response) !== 'on_device') throw new Error('Check did not run on this device');
  const seen = JSON.parse(c.response.text()) as Record<string, boolean>;
  const found = kinds.filter((k) => seen[k] === true).map((kind) => ({ kind, count: listed.get(kind)!, confirmed: true }));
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

// ---------- 3. Price one item: ONLY_IN_CLOUD with Google Search grounding. Only the owner-approved crop leaves. ----------
const priceModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL, tools: [{ googleSearch: {} }], generationConfig: { temperature: 0.2 } } });

const PRICE_PROMPT = (kind: string, label?: string) => `This cropped photo shows one household item (${label ?? kind}) that was lost and must be listed on a home insurance contents claim.
Identify its make and model if you can tell, otherwise describe it in a few words. Then search for what it costs to buy a comparable new one today in the United States.
Reply with only this JSON, no prose: {"make": string, "model": string, "usd": number}
Use "" for make or model you cannot tell. usd is one typical new replacement price in US dollars.`;

export async function priceItem(cropBase64: string, kind: string, label?: string): Promise<Price & { searchHtml?: string }> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  const r = await priceModel.generateContent([PRICE_PROMPT(kind, label), imagePart(cropBase64)]);
  const text = r.response.text();
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)) as { make?: string; model?: string; usd?: number };
  const meta = r.response.candidates?.[0]?.groundingMetadata;
  const sources = (meta?.groundingChunks ?? []).flatMap((c) => (c.web?.uri ? [{ title: c.web.title ?? c.web.uri, uri: c.web.uri }] : [])).slice(0, 3);
  if (!(typeof json.usd === 'number' && json.usd > 0)) throw new Error('No price found');
  return { make: json.make ?? '', model: json.model ?? '', usd: Math.round(json.usd), sources, source: sourceOf(r.response), bytesSent: Math.round((cropBase64.length * 3) / 4), searchHtml: meta?.searchEntryPoint?.renderedContent };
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
