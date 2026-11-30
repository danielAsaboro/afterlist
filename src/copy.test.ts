import { describe, expect, it } from 'vitest';
import { groupDigits, listSummary, plural, usd } from './copy';

describe('copy', () => {
  it('formats money as US dollars with separators', () => {
    expect(usd(1299)).toBe('$1,299');
    expect(usd(150000)).toBe('$150,000');
  });
  it('pluralises with separators', () => {
    expect(plural(1, 'item')).toBe('1 item');
    expect(plural(1200, 'photo')).toBe('1,200 photos');
  });
  it('groups digits in a money field', () => {
    expect(groupDigits('150000')).toBe('150,000');
    expect(groupDigits('$1,2a3')).toBe('123');
    expect(groupDigits('')).toBe('');
  });
  it('builds the list summary line', () => {
    expect(listSummary(5, 1, 6588)).toBe('5 items · 1 to review · $6,588 listed');
    expect(listSummary(1, 0, 0)).toBe('1 item · $0 listed');
  });
});
