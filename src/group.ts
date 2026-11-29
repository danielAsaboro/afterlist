/**
 * Same object across photos.
 * Every photo gets object boxes and an embedding per box, on the device.
 * Boxes of the same kind in the same room are joined when they look alike, never two boxes from one photo
 * (a photo can't show the same sofa twice). Each group is one real thing.
 * Pairs that are close but not sure become a "Same one?" question for the owner, whose answer always wins.
 */

export interface Box { x: number; y: number; w: number; h: number }

/** One detected object in one photo. Box is normalised to 0..1. */
export interface Sighting { id: string; photoId: string; label: string; score: number; box: Box; emb: number[] }

/** Detector label (COCO, as MediaPipe names them) → our kinds it can stand for. Books are too many to count. */
export const DETECTOR_KINDS: Record<string, string[]> = {
  couch: ['sofa', 'armchair'],
  chair: ['chair', 'armchair', 'stool'],
  bed: ['bed'],
  'dining table': ['dining table', 'coffee table', 'side table', 'desk'],
  tv: ['television', 'computer monitor'],
  laptop: ['laptop'],
  microwave: ['microwave'],
  oven: ['oven or stove'],
  toaster: ['toaster'],
  refrigerator: ['refrigerator'],
  clock: ['clock'],
  vase: ['vase'],
  'potted plant': ['potted plant'],
  bicycle: ['bicycle'],
  backpack: ['clothes or bags'],
  handbag: ['clothes or bags'],
  suitcase: ['luggage', 'clothes or bags'],
  'teddy bear': ['toys'],
  'cell phone': ['phone'],
  'hair drier': ['hair dryer or straightener'],
  'sports ball': ['sports equipment'], 'baseball bat': ['sports equipment'], 'baseball glove': ['sports equipment'],
  skateboard: ['sports equipment'], surfboard: ['sports equipment'], 'tennis racket': ['sports equipment'],
  skis: ['sports equipment'], snowboard: ['sports equipment'],
  // Cups, bowls and cutlery are left out, like books: too many to count one by one.
};

export const standsFor = (label: string, kind: string) => DETECTOR_KINDS[label]?.includes(kind) ?? false;

/** Cosine on MobileNet-V3 small, calibrated on 30 home photos: no different object of the same kind scored 0.6 or more. */
export const SAME = 0.6;
export const UNSURE = 0.45;
/** Detector score at which a single sighting is enough to count an object. */
export const SURE = 0.5;

export function cosine(a: number[], b: number[]): number {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? d / Math.sqrt(na * nb) : 0;
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}~${b}` : `${b}~${a}`);

export interface Grouping {
  /** Each group is one real object: its sightings, best first (biggest, most confident). */
  groups: Sighting[][];
  /** Close pairs from different groups the owner should settle, most alike first. */
  unsure: { a: Sighting; b: Sighting; sim: number }[];
}

/**
 * Constrained agglomerative grouping (single link, most alike first).
 * `answers` holds the owner's verdicts by `pairKey`: true joins, false keeps apart, whatever the score.
 */
export function group(sightings: Sighting[], answers: Record<string, boolean> = {}, same = SAME, unsure = UNSURE): Grouping {
  const n = sightings.length;
  const parent = sightings.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const photosOf = sightings.map((s) => new Set([s.photoId]));
  const apart = new Set<string>();
  const sims: { i: number; j: number; sim: number; said?: boolean }[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (sightings[i].photoId === sightings[j].photoId) continue;
    const said = answers[pairKey(sightings[i].id, sightings[j].id)];
    sims.push({ i, j, sim: cosine(sightings[i].emb, sightings[j].emb), said });
  }
  // Owner's "not the same" binds whole groups apart, so record them first.
  for (const p of sims) if (p.said === false) apart.add(pairKey(sightings[p.i].id, sightings[p.j].id));
  const blocked = (ri: number, rj: number) => {
    for (let a = 0; a < n; a++) if (find(a) === ri) for (let b = 0; b < n; b++) if (find(b) === rj && apart.has(pairKey(sightings[a].id, sightings[b].id))) return true;
    return false;
  };
  const join = (i: number, j: number) => {
    const ri = find(i), rj = find(j);
    if (ri === rj) return false;
    for (const p of photosOf[rj]) if (photosOf[ri].has(p)) return false;
    if (blocked(ri, rj)) return false;
    parent[rj] = ri;
    for (const p of photosOf[rj]) photosOf[ri].add(p);
    return true;
  };
  sims.sort((a, b) => Number(b.said === true) - Number(a.said === true) || b.sim - a.sim);
  for (const p of sims) if (p.said === true || (p.said === undefined && p.sim >= same)) join(p.i, p.j);

  const byRoot = new Map<number, Sighting[]>();
  sightings.forEach((s, i) => { const r = find(i); byRoot.set(r, [...(byRoot.get(r) ?? []), s]); });
  const weight = (s: Sighting) => s.box.w * s.box.h * s.score;
  const groups = [...byRoot.values()].map((g) => g.sort((a, b) => weight(b) - weight(a)));

  const asked = new Set<string>();
  const out: Grouping['unsure'] = [];
  for (const p of sims.filter((p) => p.said === undefined && p.sim >= unsure && p.sim < same).sort((a, b) => b.sim - a.sim)) {
    const ri = find(p.i), rj = find(p.j);
    const k = ri < rj ? `${ri}~${rj}` : `${rj}~${ri}`;
    if (ri === rj || asked.has(k)) continue;
    // Only ask when a yes could actually join them.
    if ([...photosOf[rj]].some((x) => photosOf[ri].has(x)) || blocked(ri, rj)) continue;
    asked.add(k);
    out.push({ a: sightings[p.i], b: sightings[p.j], sim: p.sim });
  }
  return { groups, unsure: out };
}
