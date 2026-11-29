import { describe, expect, it } from 'vitest';
import { DEFAULTS, defaultStrings, readConfig } from './config';

describe('readConfig', () => {
  it('keeps every default when nothing came down', () => {
    expect(readConfig(() => undefined)).toEqual(DEFAULTS);
  });

  it('takes valid values', () => {
    const raw: Record<string, string> = { cloud_model: 'gemini-3.5-flash', cloud_scan_enabled: 'false', identify_thinking: 'false', ca_no_list_share: '0.5', ca_no_list_cap: '250000' };
    expect(readConfig((k) => raw[k])).toEqual({ cloudModel: 'gemini-3.5-flash', cloudScan: false, identifyThinking: false, noListShare: 0.5, noListCap: 250000 });
  });

  it('ignores malformed values instead of breaking the app', () => {
    const raw: Record<string, string> = { cloud_model: 'gpt-5', cloud_scan_enabled: 'maybe', ca_no_list_share: '1.5', ca_no_list_cap: '' };
    expect(readConfig((k) => raw[k])).toEqual(DEFAULTS);
  });

  it('round-trips the defaults through Remote Config strings', () => {
    const s = defaultStrings();
    expect(readConfig((k) => s[k])).toEqual(DEFAULTS);
  });
});
