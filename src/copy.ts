/**
 * The words and number formats every screen shares, in one place, so the same thing is called the same everywhere.
 * Mirrored in android/…/Copy.kt and ios/Afterlist/Copy.swift. The ⓘ texts live in help.ts.
 */

/** Money is always US dollars in US format, whatever the device's region: "$1,299". */
export const usd = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
/** "1 item", "3 items". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** Digits only, with thousands separators, for a money field: "150000" → "150,000". */
export const groupDigits = (s: string) => { const d = s.replace(/[^0-9]/g, ''); return d ? Number(d).toLocaleString('en-US') : ''; };

export const TERMS = {
  contentsLimit: 'Contents limit',
  listed: 'Listed',
  toReview: 'to review',
  kept: 'kept',
  notOurs: 'Not ours',
  keep: 'Keep',
  withoutPrice: 'without a price',
  fromMemory: 'From memory',
  onDevice: 'On this device',
  cloud: 'Cloud',
  keptOnDevice: 'Kept on this device only',
} as const;

/** The summary line under a list page's title: "5 items · 1 to review · $6,588 listed". */
export function listSummary(items: number, toReview: number, listedUsd: number) {
  return [plural(items, 'item'), toReview ? `${toReview} ${TERMS.toReview}` : null, `${usd(listedUsd)} ${TERMS.listed.toLowerCase()}`].filter(Boolean).join(' · ');
}
