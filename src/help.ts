/**
 * The words behind each ⓘ, in one place. Mirrored word for word in android/…/Help.kt and ios/Afterlist/Help.swift.
 * Facts, not advice: no valuations, no legal advice. California numbers come from Remote Config, never hard-coded here.
 */
export type HelpKey = 'unlocks' | 'limit' | 'california' | 'match' | 'suggestion' | 'data' | 'model';

export interface Help {
  /** Short name; the icon is announced as "About <topic>". */
  topic: string;
  text: string;
}

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pct = (share: number) => `${Math.round(share * 100)}%`;

export function help(key: HelpKey, noList: { share: number; cap: number }): Help {
  switch (key) {
    case 'unlocks':
      return { topic: 'what your list unlocks', text: 'The total of the prices you’ve kept, up to your contents limit, minus anything paid without a list. It’s worked out from your own prices, not an offer from your insurer.' };
    case 'limit':
      return { topic: 'contents limit', text: 'The most your policy pays for your belongings, often called contents or personal property coverage. Check your policy documents for your exact limit.' };
    case 'california':
      return { topic: 'California total loss', text: `If your California home is a total loss in a declared state of emergency, state law (SB 495) has insurers pay at least ${pct(noList.share)} of your contents limit, up to ${usd(noList.cap)}, without a list. Your list covers the rest. Ask your insurer whether this applies to your claim.` };
    case 'match':
      return { topic: 'Exact and Comparable', text: 'Exact: the same make and model you had. Comparable: a similar item at today’s price, when yours isn’t sold any more or you’re not sure of the model. Your exported list shows which is which.' };
    case 'suggestion':
      return { topic: 'suggested prices', text: 'A price found on the web from the item’s name and room only. It doesn’t count in your totals until you tap Accept or Edit.' };
    case 'data':
      return { topic: 'where your data went', text: '“On this device” means the AI ran here and nothing left. “Cloud” means it ran on Google’s servers. Every byte sent is counted below, one line per request.' };
    case 'model':
      return { topic: 'the on-device model', text: 'A small AI model on this device that reads your photos without uploading them. Without it you can still type or speak your items.' };
  }
}

export const HELP_KEYS: HelpKey[] = ['unlocks', 'limit', 'california', 'match', 'suggestion', 'data', 'model'];
