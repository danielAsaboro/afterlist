import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  type GenerativeModel,
  type LanguageModelCreateOptions,
} from 'firebase/ai';
import type { Attempt, PageAnalyzer, PageImage, Source } from './analyzer';
import { PAGE_PROMPT, pageSchema, parsePage } from './schema';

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

/**
 * Without a project the SDK still needs non-empty identifiers to construct a
 * model. On-device calls never use them; cloud calls are disabled in that
 * case (see `cloudReady`), so these placeholders never reach the network.
 */
const app = initializeApp(
  cloudConfigured ? firebaseConfig : { apiKey: 'unconfigured', projectId: 'unconfigured', appId: 'unconfigured' },
);

if (cloudConfigured) {
  if (env.DEV && env.VITE_APPCHECK_DEBUG === 'true') {
    // Prints a debug token in the console to register in the Firebase console.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_SITE_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });

export const CLOUD_MODEL: string = env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';

export const createOptions: LanguageModelCreateOptions = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

const onDeviceParams = { createOptions, promptOptions: { responseConstraint: pageSchema } };
const inCloudParams = {
  model: CLOUD_MODEL,
  generationConfig: {
    responseMimeType: 'application/json',
    responseJsonSchema: pageSchema,
    temperature: 0.2,
  },
};

const preferDevice = getGenerativeModel(ai, { mode: InferenceMode.PREFER_ON_DEVICE, onDeviceParams, inCloudParams });
const onlyDevice = getGenerativeModel(ai, { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams, inCloudParams });
const onlyCloud = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams });

/** Must run on a user gesture. Resolves when the model is ready. */
export function initializeDeviceModel(onProgress: (fraction: number) => void): Promise<void> {
  return onlyDevice.initializeDeviceModel(onProgress);
}

async function run(model: GenerativeModel, image: PageImage): Promise<Attempt> {
  const t0 = performance.now();
  const result = await model.generateContent([PAGE_PROMPT, { type: 'inlineData', inlineData: { mimeType: image.mimeType, data: image.base64 } }]);
  const ms = Math.round(performance.now() - t0);
  const source = result.response.inferenceSource as Source | undefined;
  if (source !== 'on_device' && source !== 'in_cloud') throw new Error('Response did not report where it ran');
  return { page: parsePage(result.response.text()), source, ms };
}

export function createFirebaseAnalyzer(opts: { failDevice?: boolean } = {}): PageAnalyzer {
  return {
    label: 'Firebase AI Logic',
    cloudReady: cloudConfigured,
    async firstPass(image, allowCloud) {
      if (opts.failDevice) throw new Error('simulated on-device failure (dev ?failDevice)');
      return run(allowCloud ? preferDevice : onlyDevice, image);
    },
    cloudPass(image) {
      if (!cloudConfigured) return Promise.reject(new Error('cloud is not configured'));
      return run(onlyCloud, image);
    },
  };
}
