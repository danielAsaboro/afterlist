import { describe, expect, it } from 'vitest';
import { DEFAULTS } from './config';
import { HELP_KEYS, help } from './help';

const noList = { share: DEFAULTS.noListShare, cap: DEFAULTS.noListCap };

describe('help', () => {
  it('reads the California share and cap from config, not hard-coded', () => {
    expect(help('california', noList).text).toContain('at least 60% of your contents limit, up to $350,000');
    expect(help('california', { share: 0.5, cap: 250_000 }).text).toContain('at least 50% of your contents limit, up to $250,000');
  });

  it('keeps every explanation short', () => {
    for (const k of HELP_KEYS) {
      const { topic, text } = help(k, noList);
      expect(topic.length).toBeGreaterThan(0);
      expect(text.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(3);
      expect(text.length).toBeLessThanOrEqual(260);
    }
  });

  it('points to the policy, never a value of its own', () => {
    expect(help('limit', noList).text).toContain('Check your policy documents');
    expect(help('limit', noList).text).not.toMatch(/\$\d/);
  });
});
