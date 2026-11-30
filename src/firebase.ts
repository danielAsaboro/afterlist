import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, ThinkingLevel, type LanguageModelCreateOptions } from 'firebase/ai';
import { fetchAndActivate, getRemoteConfig, getString } from 'firebase/remote-config';
import { DEFAULTS, defaultStrings, KEYS, readConfig, takesThinkingLevel, type Config } from './config';
import { KINDS, ROOMS, isRoom, type Room } from './vocab';
import { cleanPrinted, parseCandidates, type Candidate, type Source } from './inventory';
import { parseLineOnDevice, type Fields } from './line';
import { callBytes, twoPass, type Pass, type Runner } from './cloudscan';
import { ChunkFold, type StreamChunk } from './stream';
import { PRICE_PROMPT, batchWords, parseSuggestions, priceWords, type PriceBatch } from './prices';
export type { ScanResult } from './cloudscan';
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
    // A token already registered in the console (VITE_APPCHECK_DEBUG_TOKEN, .env.local only), else the SDK prints a new one.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
  }
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
/** Live settings: code defaults (a build may set the model), then Remote Config once fetched. */
const base: Config = { ...DEFAULTS, cloudModel: env.VITE_CLOUD_MODEL || DEFAULTS.cloudModel };
export let config: Config = base;
/**
 * Reads the control plane down (never up): cloud model, cloud-scan kill switch, thinking on identify, SB 495 numbers.
 * Only with a configured project; the defaults keep the app whole if it fails or is offline.
 */
export async function loadConfig(): Promise<Config> {
  if (!cloudConfigured) return config;
  const rc = getRemoteConfig(app);
  rc.settings.minimumFetchIntervalMillis = env.DEV ? 60_000 : 3_600_000;
  rc.defaultConfig = defaultStrings(base);
  try { await fetchAndActivate(rc); } catch { /* offline or not set up: keep what we have */ }
  config = readConfig((k) => (Object.values(KEYS) as string[]).includes(k) ? getString(rc, k) : undefined, base);
  return config;
}

export const imageOptions: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};
const textOptions: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

// ---------- 1. Photo scan: ONLY_ON_DEVICE by default. ----------
// The cloud scan exists only for devices with no on-device model at all, and runs only on photos the
// owner said yes to, batch by batch (see `scanGated` in cloudscan.ts). It never runs as a fallback.
const scanSchema = {
  type: 'object',
  properties: {
    room: { type: 'string', enum: [...ROOMS] },
    kinds: { type: 'array', maxItems: 25, items: { type: 'string', enum: [...KINDS] } },
  },
  required: ['room', 'kinds'],
};
/**
 * The cloud refuses the on-device schema as "too many states" (a 60-word enum array with maxItems, bounded integers),
 * so its copy keeps the closed vocabulary and drops the limits; twoPass enforces them (25 kinds, counts 0–20).
 */
const cloudScanSchema = { ...scanSchema, properties: { ...scanSchema.properties, kinds: { type: 'array', items: scanSchema.properties.kinds.items } } };
const cloudCountSchema = (kinds: string[]) => ({ type: 'object', properties: Object.fromEntries(kinds.map((k) => [k, { type: 'integer' }])), required: kinds });
const countSchema = (kinds: string[]) => ({ type: 'object', properties: Object.fromEntries(kinds.map((k) => [k, { type: 'integer', minimum: 0, maximum: 20 }])), required: kinds });
export const COUNT_PROMPT = 'For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible.';
export const SCAN_PROMPT = `This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is.`;
const scanModel = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: imageOptions, promptOptions: { responseConstraint: scanSchema } } });

/** The count schema depends on what the first pass listed, so the model is built per photo (cheap). */
const countModel = (kinds: string[]) =>
  getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: imageOptions, promptOptions: { responseConstraint: countSchema(kinds) } } });

/** Same prompts and schemas, in the cloud. Built only after the owner's yes; the SDK sends nothing until called. */
const cloudJson = (schema: Record<string, unknown>) =>
  getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: config.cloudModel, generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 } } });

const imagePart = (base64: string) => ({ type: 'inlineData' as const, inlineData: { mimeType: 'image/jpeg', data: base64 } });

let heard: (s: Source) => void = () => {};
/** Hears where every model call ran, from the SDK's own inferenceSource (the "AI runs" count). */
export const onRan = (f: (s: Source) => void) => { heard = f; };
function sourceOf(r: { inferenceSource?: string }): Source {
  if (r.inferenceSource !== 'on_device' && r.inferenceSource !== 'in_cloud') throw new Error('Response did not report where it ran');
  heard(r.inferenceSource);
  return r.inferenceSource;
}

type Model = ReturnType<typeof getGenerativeModel>;
type Reply = { usageMetadata?: { totalTokenCount?: number; cachedContentTokenCount?: number } };
/** Tokens the cloud billed for a reply, from its own usage metadata. */
export const tokensOf = (r: Reply) => r.usageMetadata?.totalTokenCount ?? 0;
/**
 * Prompt tokens Gemini served from its implicit cache, as the reply reports them (0 when nothing was reused).
 * Only the reply says this; nothing here guesses it. Our prompts put the fixed instructions first so a hit is possible,
 * but most are shorter than the cache's minimum size, so this is usually 0.
 */
export const cachedOf = (r: Reply) => r.usageMetadata?.cachedContentTokenCount ?? 0;
/** Sends bytes once the request has gone out, and the reply's tokens (and cached prompt tokens) when one came back. */
export type OnSend = (bytes: number, tokens?: number, cached?: number) => void;
/**
 * [onSend] hears the bytes of each cloud request that went out: on a reply, or on a failure after the
 * request was made. An App Check refusal happens before the request, so nothing left and nothing is counted.
 */
async function pass(m: Model, prompt: string, base64: string, onSend?: OnSend): Promise<Pass> {
  const sent = onSend ? callBytes(base64, prompt) : 0;
  let r;
  try {
    r = await m.generateContent([prompt, imagePart(base64)]);
  } catch (e) {
    if (!/appCheck\//.test((e as Error).message)) onSend?.(sent);
    throw e;
  }
  onSend?.(sent, tokensOf(r.response), cachedOf(r.response));
  return { text: r.response.text(), source: sourceOf(r.response), bytesSent: sent };
}

/** Every call is on-device; an on-device failure is reported, never retried in the cloud. */
export const deviceScan: Runner = {
  where: 'on_device',
  list: (b) => pass(scanModel, SCAN_PROMPT, b),
  count: (b, kinds) => pass(countModel(kinds), COUNT_PROMPT, b),
};

/** Sends the downscaled photo (the same JPEG the on-device scan reads) twice: list, then count. */
export const cloudScan = (onSend: OnSend): Runner => ({
  where: 'in_cloud',
  list: async (b) => { if (!cloudConfigured || !config.cloudScan) throw new Error('Cloud scan is off on this deployment'); return pass(cloudJson(cloudScanSchema), SCAN_PROMPT, b, onSend); },
  count: (b, kinds) => pass(cloudJson(cloudCountSchema(kinds)), COUNT_PROMPT, b, onSend),
});

/** On this device only (the eval harness uses it). */
export const scanPhoto = (base64: string) => twoPass(deviceScan, base64);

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
const lineModel = () => getGenerativeModel(ai, {
  mode: InferenceMode.PREFER_ON_DEVICE,
  onDeviceParams: { createOptions: textOptions, promptOptions: { responseConstraint: lineSchema } },
  inCloudParams: { model: config.cloudModel, generationConfig: { responseMimeType: 'application/json', responseJsonSchema: lineSchema, temperature: 0 } },
});

export interface ParsedLine extends Fields {
  /** Where a model ran, or 'as_typed' when no model ran (read on this device by fixed rules, `line.ts`). */
  source: Source | 'as_typed';
  ms: number;
  bytesSent: number;
  tokens: number;
}
type LineOut = { room: string; kind: string; name: string; count: number };
const fromModel = (line: string, out: LineOut, r: { inferenceSource?: string } & Reply, t0: number, bytesSent: number): ParsedLine => {
  // The model never sees a price slot, so a price the owner said is kept from the rules.
  const { usd } = parseLineOnDevice(line);
  return { room: isRoom(out.room) ? out.room : ('other' as Room), kind: out.kind, name: out.name.trim() || line, count: Math.max(1, Math.min(50, Math.round(out.count) || 1)), ...(usd !== undefined ? { usd } : {}), ms: Math.round(performance.now() - t0), source: sourceOf(r), bytesSent, tokens: tokensOf(r) };
};

/**
 * The owner's line → fields, never a dead end. With an on-device model: the model, on this device.
 * Without one (or if it fails): fixed rules on this device, no model. Nothing is sent either way.
 */
export async function parseLine(line: string): Promise<ParsedLine> {
  const t0 = performance.now();
  if (await deviceAvailable(textOptions)) {
    try {
      const r = await lineModel().generateContent(LINE_PROMPT(line));
      return fromModel(line, JSON.parse(r.response.text()) as LineOut, r.response, t0, r.response.inferenceSource === 'in_cloud' ? new Blob([line]).size : 0);
    } catch { /* fall through to the rules */ }
  }
  return { ...parseLineOnDevice(line), source: 'as_typed', ms: Math.round(performance.now() - t0), bytesSent: 0, tokens: 0 };
}

/** The cloud copy drops the bounds the cloud may reject ("too many states"); `fromModel` clamps the count. */
const cloudLineSchema = { ...lineSchema, properties: { ...lineSchema.properties, name: { type: 'string' }, count: { type: 'integer' } } };
/**
 * Only on the owner's tap, after they have seen the exact words: the same prompt and schema in the cloud.
 * [onSend] hears the bytes once the words have gone out.
 */
export async function tidyLineInCloud(line: string, onSend: OnSend): Promise<ParsedLine> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  const t0 = performance.now();
  const bytes = new Blob([LINE_PROMPT(line)]).size;
  let r;
  try {
    r = await cloudJson(cloudLineSchema).generateContent(LINE_PROMPT(line));
  } catch (e) {
    if (!/app.?check/i.test(String(e))) onSend(bytes);
    throw new Error(cloudError(e));
  }
  onSend(bytes, tokensOf(r.response), cachedOf(r.response));
  return fromModel(line, JSON.parse(r.response.text()) as LineOut, r.response, t0, bytes);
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
    sourceOf(r.response);
    return cleanPrinted((JSON.parse(r.response.text()) as { text?: string }).text ?? '');
  } catch {
    return '';
  }
}

/** With thinking on, Gemini also returns a short summary of how it searched and compared ("How it matched"). */
const identifyModel = () => getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: config.cloudModel, tools: [{ googleSearch: {} }, { urlContext: {} }], generationConfig: { temperature: 0.2, ...(config.identifyThinking ? { thinkingConfig: { includeThoughts: true } } : {}) } } });

/** Fixed instructions first, the item last, so identify calls share their opening text (see `cachedOf`). Same on iOS and Android. */
export const IDENTIFY_PROMPT = (kind: string, label: string | undefined, printed: string) => `The owner of a home lost in a fire, flood or burglary must list one household item on a home insurance contents claim. The photo is a crop of that item.
Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match. If text printed on the item is given below, treat it as the strongest evidence.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products.

Item: ${label ?? kind}${printed ? `\nText printed on the item: "${printed}"` : ''}`;

export interface Identified { candidates: Candidate[]; sources: { title: string; uri: string }[]; source: Source; bytesSent: number; searchHtml?: string; tokens: number; cached: number; read: string[]; thinking?: string }

type Grounded = { text(): string; thoughtSummary?: () => string | undefined; inferenceSource?: string; usageMetadata?: { totalTokenCount?: number; cachedContentTokenCount?: number }; candidates?: { groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[]; searchEntryPoint?: { renderedContent?: string } }; urlContextMetadata?: { urlMetadata?: { retrievedUrl?: string; urlRetrievalStatus?: string }[] } }[] };
/** Candidates plus the proof: search sources, the Search suggestion, and the shop pages URL context actually read. */
function grounded(res: Grounded, bytesSent: number): Identified {
  const candidates = parseCandidates(res.text());
  if (!candidates.length) throw new Error('No match found');
  const c0 = res.candidates?.[0];
  const meta = c0?.groundingMetadata;
  const sources = (meta?.groundingChunks ?? []).flatMap((c) => (c.web?.uri ? [{ title: c.web.title ?? c.web.uri, uri: c.web.uri }] : [])).slice(0, 3);
  const read = (c0?.urlContextMetadata?.urlMetadata ?? []).flatMap((u) => (u.retrievedUrl && u.urlRetrievalStatus === 'URL_RETRIEVAL_STATUS_SUCCESS' ? [u.retrievedUrl] : []));
  return { candidates, sources, source: sourceOf(res), bytesSent, searchHtml: meta?.searchEntryPoint?.renderedContent, tokens: tokensOf(res), cached: cachedOf(res), read, thinking: res.thoughtSummary?.()?.trim() || undefined };
}

async function streamGrounded(m: Model, request: Parameters<Model['generateContentStream']>[0], bytesSent: number, onSend: OnSend, onThinking?: (soFar: string) => void): Promise<Identified> {
  const fold = new ChunkFold();
  try {
    const r = await m.generateContentStream(request);
    for await (const c of r.stream) {
      const soFar = fold.add(c as unknown as StreamChunk);
      if (soFar !== undefined) onThinking?.(soFar);
    }
  } catch (e) {
    if (!/appCheck\//.test((e as Error).message)) onSend(bytesSent, fold.usageSoFar ? tokensOf({ usageMetadata: fold.usageSoFar }) : undefined);
    throw e;
  }
  const res = fold.result();
  onSend(bytesSent, tokensOf(res), cachedOf(res));
  return grounded(res, bytesSent);
}

/**
 * [onSend] hears the bytes once the crop has gone out: on a reply, or on a failure after sending (not an App Check refusal).
 * [onThinking] hears "How it matched" as it streams (only when Remote Config has thinking on).
 */
export async function identifyItem(cropBase64: string, kind: string, label: string | undefined, printed: string, onSend: OnSend, onThinking?: (soFar: string) => void): Promise<Identified> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  const bytesSent = Math.round((cropBase64.length * 3) / 4) + new Blob([printed]).size;
  return streamGrounded(identifyModel(), [IDENTIFY_PROMPT(kind, label, printed), imagePart(cropBase64)], bytesSent, onSend, onThinking);
}

// ---------- 4. Search shops by the owner's words: ONLY_IN_CLOUD with Google Search. ----------
// Only the words the owner typed or said leave the device, shown to them first; no photo, no list.
/** Fixed instructions first, the owner's words last (see `cachedOf`). Same on iOS and Android. */
export const SHOP_PROMPT = (words: string) => `The owner of a home lost in a fire, flood or burglary must list one belonging on a home insurance contents claim. Their own words for it are at the end.
Find that product, or if it is not specific enough, the closest comparable new products. Search shops and the maker's catalogue.
Reply with only this JSON, no prose:
{"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words.

In their own words: "${words}"`;

/** [onSend] hears the bytes once the request has gone out, on a reply or on a failure after sending (not on an App Check refusal). */
export async function searchShops(words: string, onSend: OnSend, onThinking?: (soFar: string) => void): Promise<Identified> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  return streamGrounded(identifyModel(), SHOP_PROMPT(words), new Blob([words]).size, onSend, onThinking);
}

// ---------- 5. Cover letter: PREFER_IN_CLOUD, streamed. Only the kept list (rooms, names, counts, prices). ----------
// Cloud writes it; offline (or with the API off) the SDK falls back to the on-device model.
// The owner's name, insurer and policy number never leave: they replace placeholders afterwards (letter.ts).
const letterModel = () => getGenerativeModel(ai, {
  mode: cloudConfigured ? InferenceMode.PREFER_IN_CLOUD : InferenceMode.ONLY_ON_DEVICE,
  onDeviceParams: { createOptions: textOptions },
  inCloudParams: { model: config.cloudModel, generationConfig: { temperature: 0.3 } },
});

export interface Letter { text: string; source: Source; bytesSent: number; tokens: number; cached: number }
/** Streams the letter into [onText]. [onSend] hears the bytes once the request went to the cloud (not when it ran on device). */
export async function writeLetter(prompt: string, onText: (soFar: string) => void, onSend: OnSend): Promise<Letter> {
  const r = await letterModel().generateContentStream(prompt);
  let text = '';
  for await (const chunk of r.stream) { text += chunk.text(); onText(text); }
  const res = await r.response;
  const source = sourceOf(res);
  const bytesSent = source === 'in_cloud' ? new Blob([prompt]).size : 0;
  const cached = source === 'in_cloud' ? cachedOf(res) : 0;
  if (bytesSent) onSend(bytesSent, tokensOf(res), cached);
  return { text, source, bytesSent, tokens: source === 'in_cloud' ? tokensOf(res) : 0, cached };
}

// ---------- 6. Suggest prices for kept items: ONLY_IN_CLOUD with Google Search, words only. ----------
// One call per room batch. Only each item's name and room leave the device (batchWords), shown to the owner first; no photo.
export interface Suggestions { perItem: (Candidate | undefined)[]; sources: { title: string; uri: string }[]; source: Source; bytesSent: number; searchHtml?: string; tokens: number; cached: number }

/**
 * Price lookups are simple and run in batches, so they think at the LOW level: less quota and a faster reply.
 * No thought summary here ("How it matched" is only on identify and search shops). Older models that reject a level get none.
 */
const priceModel = () => getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: config.cloudModel, tools: [{ googleSearch: {} }, { urlContext: {} }], generationConfig: { temperature: 0.2, ...(takesThinkingLevel(config.cloudModel) ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}) } } });

/** [onSend] hears the bytes once the request has gone out, on a reply or on a failure after sending (not on an App Check refusal). */
export async function suggestPrices(batch: PriceBatch, onSend: OnSend): Promise<Suggestions> {
  if (!cloudConfigured) throw new Error('Cloud is not configured on this deployment');
  const words = batchWords(batch);
  const bytesSent = new Blob([words]).size;
  let r;
  try {
    r = await priceModel().generateContent(PRICE_PROMPT(batch.items.map(priceWords)));
  } catch (e) {
    if (!/appCheck\//.test((e as Error).message)) onSend(bytesSent);
    throw e;
  }
  onSend(bytesSent, tokensOf(r.response), cachedOf(r.response));
  const perItem = parseSuggestions(r.response.text(), batch.items.length);
  const meta = r.response.candidates?.[0]?.groundingMetadata;
  const sources = (meta?.groundingChunks ?? []).flatMap((c) => (c.web?.uri ? [{ title: c.web.title ?? c.web.uri, uri: c.web.uri }] : [])).slice(0, 3);
  return { perItem, sources, source: sourceOf(r.response), bytesSent, searchHtml: meta?.searchEntryPoint?.renderedContent, tokens: tokensOf(r.response), cached: cachedOf(r.response) };
}

/** A cloud failure in words the owner can act on; the SDK's own message is long and technical. */
export function cloudError(e: unknown): string {
  const m = (e as Error)?.message ?? String(e);
  if (/\[429|quota|RESOURCE_EXHAUSTED/i.test(m)) return 'The cloud is over its limit right now. Try again later.';
  if (/appCheck\//.test(m)) return 'This app couldn’t prove it is genuine (App Check). Nothing was sent.';
  if (/fetch-error|network|Failed to fetch/i.test(m)) return 'Couldn’t reach the cloud. Check the connection and try again.';
  return m.length > 140 ? `${m.slice(0, 140)}…` : m;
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
