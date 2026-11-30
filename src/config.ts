/**
 * Settings that can change without a new release, from Firebase Remote Config.
 * Every value has a safe default here, so the app behaves the same with no fetch, offline, or with no project.
 * Nothing about the household is sent: Remote Config only reads these values down.
 */
export interface Config {
  /** Cloud Gemini model for identify, search shops, the letter and the cloud scan. */
  cloudModel: string;
  /** Kill switch: off, phones with no on-device model are never offered the cloud scan. */
  cloudScan: boolean;
  /** Thought summaries on identify and search shops ("How it matched"). */
  identifyThinking: boolean;
  /** California SB 495: share of the contents limit paid without a list, and its cap. */
  noListShare: number;
  noListCap: number;
}

export const DEFAULTS: Config = { cloudModel: 'gemini-3.5-flash-lite', cloudScan: true, identifyThinking: true, noListShare: 0.6, noListCap: 350_000 };

/** Remote Config parameter names, as set in the console. */
export const KEYS = { cloudModel: 'cloud_model', cloudScan: 'cloud_scan_enabled', identifyThinking: 'identify_thinking', noListShare: 'ca_no_list_share', noListCap: 'ca_no_list_cap' } as const;

/** Reads raw strings (missing = undefined) into a config; anything malformed keeps its default. */
export function readConfig(raw: (key: string) => string | undefined, base: Config = DEFAULTS): Config {
  const str = (k: string, d: string) => { const v = raw(k)?.trim(); return v && /^gemini-[a-z0-9.-]+$/.test(v) ? v : d; };
  const bool = (k: string, d: boolean) => { const v = raw(k)?.trim().toLowerCase(); return v === 'true' ? true : v === 'false' ? false : d; };
  const num = (k: string, d: number, lo: number, hi: number) => { const v = Number(raw(k)); return raw(k)?.trim() && Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
  return {
    cloudModel: str(KEYS.cloudModel, base.cloudModel),
    cloudScan: bool(KEYS.cloudScan, base.cloudScan),
    identifyThinking: bool(KEYS.identifyThinking, base.identifyThinking),
    noListShare: num(KEYS.noListShare, base.noListShare, 0, 1),
    noListCap: num(KEYS.noListCap, base.noListCap, 0, 10_000_000),
  };
}

/**
 * Gemini 3 and later take a thinking level; Gemini 2.x and older reject it (they take a token budget instead).
 * A Remote Config switch to an older model must not break price suggestions, so the level is set only where it is accepted.
 */
export const takesThinkingLevel = (model: string) => !/^gemini-[0-2](\.|-)/.test(model);

/** Remote Config's defaults map, as strings. */
export const defaultStrings = (c: Config = DEFAULTS): Record<string, string> =>
  Object.fromEntries((Object.keys(KEYS) as (keyof Config)[]).map((k) => [KEYS[k], String(c[k])]));
