/** Hand truth for one household, as the labelling page (../hackathon/label) writes it. */
export interface TObject {
  id: string;
  /** Where it is, in the family's words ("Kids' bedroom"); `room` is the app's vocabulary room. */
  space: string;
  room: string;
  /** App vocabulary kind, or a free word when the vocabulary has none (scored as out of vocabulary). */
  kind: string;
  name: string;
  /** Identical, interchangeable set (4 matching dining chairs): one entry, n units. */
  n?: number;
  /** Year (or YYYY-MM) bought; age drives ACV. */
  bought?: string;
  condition?: 'new' | 'good' | 'fair' | 'poor';
  /** Replacement cost new, per unit, USD, checked by the owner on `url`. */
  rcv?: number;
  url?: string;
  /** Exact = the same model is sold today; lkq = like kind and quality substitute. */
  match?: 'exact' | 'lkq';
  /** Seen in old photos but no longer owned. */
  gone?: boolean;
  /** walk = from the hand walkthrough; photo = added while labelling. */
  origin?: 'walk' | 'photo';
}
export interface TLabel { id: string; x?: number; y?: number }
export interface TPhoto { room: string; space?: string; light?: 'day' | 'dim' | 'night' | 'flash'; labels: TLabel[]; done?: boolean; notHome?: boolean; skip?: boolean }
export interface Truth { household?: string; objects: TObject[]; photos: Record<string, TPhoto> }

export function readTruth(j: Partial<Truth>): Truth {
  return { household: j.household, objects: j.objects ?? [], photos: Object.fromEntries(Object.entries(j.photos ?? {}).filter(([, p]) => !p.skip)) };
}
