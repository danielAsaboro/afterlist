import { describe, expect, it } from 'vitest';
import { DEFAULTS, defaultStrings, readConfig, takesThinkingLevel } from './config';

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

describe('takesThinkingLevel', () => {
  it('Gemini 3 and later take a level; 2.x and older do not', () => {
    expect(takesThinkingLevel('gemini-3.5-flash-lite')).toBe(true);
    expect(takesThinkingLevel('gemini-3-flash-preview')).toBe(true);
    expect(takesThinkingLevel('gemini-2.5-flash')).toBe(false);
    expect(takesThinkingLevel('gemini-1.5-pro')).toBe(false);
  });
});
