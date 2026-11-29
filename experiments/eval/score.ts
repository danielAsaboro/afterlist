// Scores one cached run against the hand truth. Uses the app's own merge and grouping code.
//   node --import ./experiments/eval/hooks.mjs experiments/eval/score.ts <set> [--scan base] [--sight base] [--same 0.6] [--unsure 0.45] [--json out.json]
// Truth: $EVAL_DATA/<set>/truth.json (default ../hackathon/eval-data), written by the labelling page.
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { mergeItems, type Item, type Photo } from '../../src/inventory.ts';
import { DETECTOR_KINDS, SAME, UNSURE, group, pairKey, type Sighting } from '../../src/group.ts';
import { isKind, type Room } from '../../src/vocab.ts';
import { readTruth, type Truth, type TObject } from './truth.ts';

const argv = process.argv.slice(2);
const set = argv[0];
const opt = (k: string, d: string) => { const i = argv.indexOf('--' + k); return i > 0 ? argv[i + 1] : d; };
const DIR = resolve(process.env.EVAL_DATA ?? resolve(import.meta.dirname, '../../../hackathon/eval-data'), set ?? '');
if (!set || !fs.existsSync(join(DIR, 'photos.json'))) { console.error('usage: score.ts <set> [--scan tag] [--sight tag]'); process.exit(1); }
const scanTag = opt('scan', 'base'), sightTag = opt('sight', 'base');
const same = Number(opt('same', String(SAME))), unsure = Number(opt('unsure', String(UNSURE)));
const read = <T,>(p: string, d: T): T => fs.existsSync(join(DIR, p)) ? JSON.parse(fs.readFileSync(join(DIR, p), 'utf8')) : d;

const meta = read<{ file: string; takenAt?: string }[]>('photos.json', []);
const truth: Truth = readTruth(read('truth.json', {}));
const scans = read<Record<string, any>>(`raw/scan-${scanTag}.json`, {});
const sights = read<Record<string, any>>(`raw/sight-${sightTag}.json`, {});
const objById = new Map(truth.objects.map((o) => [o.id, o]));

// Only photos the labeller finished and the pipeline read count.
const labelled = meta.filter((p) => truth.photos[p.file]?.done);
const run = labelled.filter((p) => scans[p.file] && !scans[p.file].error);
const failed = labelled.filter((p) => scans[p.file]?.error).length;
const missingRun = labelled.filter((p) => !scans[p.file]).length;

// ---- the app's pipeline on the cached output, grouping thresholds from the command line ----
const photos: Photo[] = run.map((p) => ({
  id: p.file, name: p.file, url: '', room: scans[p.file].room as Room, device: 'eval', status: 'done',
  ms: scans[p.file].ms, source: 'on_device', found: scans[p.file].found.map((f: any) => ({ ...f, confirmed: true })),
  sightings: sights[p.file]?.s ?? [],
}));
const withThresholds = (answers: Record<string, boolean>): Item[] => {
  // mergeItems uses the module constants; regroup here with the requested thresholds, same code path.
  const items = mergeItems(photos, [], answers);
  if (same === SAME && unsure === UNSURE) return items;
  return regroup(items, answers);
};
function regroup(items: Item[], answers: Record<string, boolean>): Item[] {
  for (const it of items) {
    if (!it.objects) continue;
    const g = group(sightingsFor(it), answers, same, unsure);
    it.objects = g.groups.filter((x) => x.length > 1 || x[0].score >= 0.5).map((x) => x.map((s) => ({ id: s.id, photoId: s.photoId, box: s.box })));
    it.unsure = g.unsure.map((u) => ({ a: { id: u.a.id, photoId: u.a.photoId, box: u.a.box }, b: { id: u.b.id, photoId: u.b.photoId, box: u.b.box }, sim: u.sim }));
    let maxSingle = 0; for (const p of photos) if (p.room === it.room) for (const f of p.found) if (f.kind === it.kind) maxSingle = Math.max(maxSingle, f.count);
    it.count = Math.max(maxSingle, it.objects.length);
  }
  return items;
}
function sightingsFor(it: Item): Sighting[] {
  const out: Sighting[] = [];
  for (const p of photos) {
    if (p.room !== it.room) continue;
    const kinds = new Set(p.found.map((f) => f.kind));
    for (const s of p.sightings ?? []) if (DETECTOR_KINDS[s.label]?.find((k) => kinds.has(k)) === it.kind) out.push(s);
  }
  return out;
}

// ---- truth views ----
const roomOfPhoto = (f: string) => truth.photos[f].room as Room;
const labelsIn = (f: string) => truth.photos[f].labels.filter((l) => objById.has(l.id));
const visible = new Map<string, TObject>(); // objects seen in ≥1 scored photo
for (const p of run) for (const l of labelsIn(p.file)) visible.set(l.id, objById.get(l.id)!);
const units = (o: TObject) => o.n ?? 1;

/** Which truth object a detector box shows: a labelled point inside it, else the only candidate of a kind it can stand for. */
function assign(s: Sighting): string | undefined {
  const cands = labelsIn(s.photoId).filter((l) => (DETECTOR_KINDS[s.label] ?? []).includes(objById.get(l.id)!.kind));
  const inside = cands.filter((l) => l.x !== undefined && l.x >= s.box.x && l.x <= s.box.x + s.box.w && l.y! >= s.box.y && l.y! <= s.box.y + s.box.h);
  if (inside.length === 1) return inside[0].id;
  if (inside.length > 1) return undefined;
  const unpointed = cands.filter((l) => l.x === undefined);
  return cands.length === 1 && unpointed.length === 1 ? cands[0].id : undefined;
}

// ---- metrics ----
type Tally = { hit: number; n: number };
const tally = () => ({ hit: 0, n: 0 });
const bump = (m: Map<string, Tally>, k: string, hit: boolean) => { const t = m.get(k) ?? tally(); t.n++; if (hit) t.hit++; m.set(k, t); };
const pct = (t?: Tally) => !t || !t.n ? '–' : `${Math.round((100 * t.hit) / t.n)}% (${t.hit}/${t.n})`;

// 1. Photo level: did the scan list each labelled object's kind? What did it list that isn't there?
const recallKind = new Map<string, Tally>(), recallRoom = new Map<string, Tally>(), recallLight = new Map<string, Tally>();
const allPhoto = tally();
const inventedBy = new Map<string, { inv: number; photos: number }>();
let invented = 0, roomRight = 0, homePhotos = 0, outOfVocab = 0;
const inventedKinds = new Map<string, number>();
for (const p of run) {
  const s = scans[p.file], t = truth.photos[p.file];
  if (!t.notHome) { homePhotos++; if (s.room === t.room) roomRight++; }
  const listed = new Set<string>(s.found.map((f: any) => f.kind));
  const present = new Set<string>();
  for (const l of labelsIn(p.file)) {
    const o = objById.get(l.id)!;
    if (!isKind(o.kind)) { outOfVocab++; continue; }
    present.add(o.kind);
  }
  for (const k of present) {
    const hit = listed.has(k);
    allPhoto.n++; if (hit) allPhoto.hit++;
    bump(recallKind, k, hit); bump(recallRoom, t.room, hit); bump(recallLight, t.light ?? '?', hit);
  }
  const inv = [...listed].filter((k) => !present.has(k));
  invented += inv.length;
  for (const k of inv) inventedKinds.set(k, (inventedKinds.get(k) ?? 0) + 1);
  for (const key of [t.notHome ? 'not home' : t.room, `light:${t.light ?? '?'}`]) { const v = inventedBy.get(key) ?? { inv: 0, photos: 0 }; v.inv += inv.length; v.photos++; inventedBy.set(key, v); }
}

// 2. List level, by room + kind: what a claim would carry.
const score = (items: Item[]) => {
  const truthCount = new Map<string, number>(), appCount = new Map<string, number>();
  for (const o of visible.values()) if (!o.gone && isKind(o.kind)) { const k = `${o.room}|${o.kind}`; truthCount.set(k, (truthCount.get(k) ?? 0) + units(o)); }
  for (const it of items) appCount.set(`${it.room}|${it.kind}`, it.count);
  let matched = 0, extra = 0, absErr = 0, tTotal = 0;
  const byRoom = new Map<string, { matched: number; truth: number; extra: number }>();
  for (const k of new Set([...truthCount.keys(), ...appCount.keys()])) {
    const t = truthCount.get(k) ?? 0, a = appCount.get(k) ?? 0, room = k.split('|')[0];
    matched += Math.min(t, a); extra += Math.max(0, a - t); absErr += Math.abs(a - t); tTotal += t;
    const r = byRoom.get(room) ?? { matched: 0, truth: 0, extra: 0 };
    r.matched += Math.min(t, a); r.truth += t; r.extra += Math.max(0, a - t); byRoom.set(room, r);
  }
  // Room-agnostic: kind detection without the room filing.
  const tk = new Map<string, number>(), ak = new Map<string, number>();
  for (const [k, v] of truthCount) tk.set(k.split('|')[1], (tk.get(k.split('|')[1]) ?? 0) + v);
  for (const [k, v] of appCount) ak.set(k.split('|')[1], (ak.get(k.split('|')[1]) ?? 0) + v);
  let mk = 0; for (const [k, v] of tk) mk += Math.min(v, ak.get(k) ?? 0);
  // Gone: things in old photos the family no longer owns. Listing more of that kind (any room) than they own overclaims.
  const goneKinds = new Set([...visible.values()].filter((o) => o.gone && isKind(o.kind)).map((o) => o.kind));
  const goneListed = [...goneKinds].filter((k) => (ak.get(k) ?? 0) > (tk.get(k) ?? 0)).length;
  return { matched, extra, absErr, tTotal, byRoom, roomAgnostic: tTotal ? mk / tTotal : 0, lines: items.length, goneListed };
};

// 3. Same object across photos: B-cubed over boxes the labels pin to one object.
const bcubed = (items: Item[]) => {
  const cluster = new Map<string, number>();
  let c = 0;
  for (const it of items) for (const g of it.objects ?? []) { c++; for (const s of g) cluster.set(s.id, c); }
  const pts: { id: string; obj: string; cl: number }[] = [];
  let unassigned = 0, dropped = 0;
  for (const p of photos) for (const s of p.sightings ?? []) {
    const obj = assign(s);
    if (!obj || objById.get(obj)?.n) { unassigned++; continue; }
    const cl = cluster.get(s.id);
    if (cl === undefined) { dropped++; continue; }
    pts.push({ id: s.id, obj, cl });
  }
  let P = 0, R = 0;
  for (const a of pts) {
    const inCl = pts.filter((b) => b.cl === a.cl), sameObj = pts.filter((b) => b.obj === a.obj);
    P += inCl.filter((b) => b.obj === a.obj).length / inCl.length;
    R += sameObj.filter((b) => b.cl === a.cl).length / sameObj.length;
  }
  const n = pts.length;
  const multi = new Set(pts.map((p) => p.obj).filter((o, _, a) => a.filter((x) => x === o).length > 1)).size;
  return { n, unassigned, dropped, objects: new Set(pts.map((p) => p.obj)).size, multi, wrongMerge: n ? 1 - P / n : 0, wrongSplit: n ? 1 - R / n : 0 };
};

// Owner answers every "Same one?" from the truth (an honest owner). Repeat until no new questions.
const oracle = () => {
  const answers: Record<string, boolean> = {};
  let asked = 0;
  for (let round = 0; round < 20; round++) {
    const items = withThresholds(answers);
    const qs = items.flatMap((i) => i.unsure ?? []).filter((u) => answers[pairKey(u.a.id, u.b.id)] === undefined);
    if (!qs.length) return { items, asked };
    const byId = new Map(photos.flatMap((p) => (p.sightings ?? []).map((s) => [s.id, s] as const)));
    for (const u of qs) {
      const a = assign(byId.get(u.a.id)!), b = assign(byId.get(u.b.id)!);
      // An owner who can't tell (unlabelled box) answers "not the same": the cautious choice for a sworn list.
      answers[pairKey(u.a.id, u.b.id)] = a !== undefined && a === b;
      asked++;
    }
  }
  return { items: withThresholds(answers), asked };
};

const base = withThresholds({});
const L = score(base), B = bcubed(base);
const O = oracle(), LO = score(O.items), BO = bcubed(O.items);
const questions = base.reduce((s, i) => s + (i.unsure?.length ?? 0), 0);

// 4. Time and last seen.
const ms = run.map((p) => scans[p.file].ms).sort((a, b) => a - b);
const sms = run.map((p) => sights[p.file]?.ms).filter((x): x is number => typeof x === 'number').sort((a, b) => a - b);
const qtl = (a: number[], f: number) => a.length ? a[Math.floor(f * (a.length - 1))] : NaN;
const taken = new Map(meta.map((p) => [p.file, p.takenAt]));
const lastSeen = (files: string[]) => files.map((f) => taken.get(f)).filter(Boolean).sort().at(-1);

// 5. Price: only owner-checked truth prices exist until the cloud is configured.
const priced = [...visible.values()].filter((o) => o.rcv);
const appPriced = base.filter((i) => i.price || i.manualUsd).length;

const f1 = (x: number) => (100 * x).toFixed(1) + '%';
const allObjects = truth.objects.filter((o) => !o.gone);
const r = {
  set, scan: scanTag, sight: sightTag, same, unsure,
  photos: { labelled: labelled.length, scored: run.length, scanErrors: failed, notRun: missingRun },
  photoLevel: { kindRecall: allPhoto.n ? allPhoto.hit / allPhoto.n : 0, inventedPerPhoto: run.length ? invented / run.length : 0, roomAccuracy: homePhotos ? roomRight / homePhotos : 0, notHomePhotos: run.length - homePhotos, outOfVocabLabels: outOfVocab },
  list: { recall: L.tTotal ? L.matched / L.tTotal : 0, roomAgnosticRecall: L.roomAgnostic, extraUnits: L.extra, countError: L.tTotal ? L.absErr / L.tTotal : 0, truthUnits: L.tTotal, lines: L.lines, goneListed: L.goneListed,
    homeCoverage: allObjects.length ? L.matched / allObjects.reduce((s, o) => s + units(o), 0) : 0, homeObjects: allObjects.length, neverPhotographed: allObjects.filter((o) => !visible.has(o.id)).length },
  grouping: { ...B, questions },
  afterAnswers: { asked: O.asked, recall: LO.tTotal ? LO.matched / LO.tTotal : 0, extraUnits: LO.extra, countError: LO.tTotal ? LO.absErr / LO.tTotal : 0, wrongMerge: BO.wrongMerge, wrongSplit: BO.wrongSplit },
  time: { scanMedianMs: qtl(ms, 0.5), scanP90Ms: qtl(ms, 0.9), sightMedianMs: qtl(sms, 0.5) },
  price: { truthPriced: priced.length, appPriced, note: appPriced ? '' : 'not measured: no cloud project yet, so the app proposes no prices' },
  byKind: Object.fromEntries([...recallKind].sort((a, b) => b[1].n - a[1].n).map(([k, t]) => [k, t])),
  byRoom: Object.fromEntries([...recallRoom].map(([k, t]) => [k, { photoRecall: t, invPerPhoto: (inventedBy.get(k)?.inv ?? 0) / (inventedBy.get(k)?.photos || 1), list: L.byRoom.get(k) }])),
  byLight: Object.fromEntries([...recallLight].map(([k, t]) => [k, { photoRecall: t, invPerPhoto: (inventedBy.get('light:' + k)?.inv ?? 0) / (inventedBy.get('light:' + k)?.photos || 1) }])),
  topInvented: [...inventedKinds].sort((a, b) => b[1] - a[1]).slice(0, 8),
  lastSeen: { objectsWithDate: [...visible.values()].filter((o) => lastSeen(run.filter((p) => labelsIn(p.file).some((l) => l.id === o.id)).map((p) => p.file))).length },
};

const lines = [
  `## ${set} · scan-${scanTag} · sight-${sightTag} · same ${same} / unsure ${unsure}`,
  `${r.photos.scored} photos scored (${r.photos.labelled} labelled, ${r.photos.scanErrors} scan errors, ${r.photos.notRun} not run) · ${truth.objects.length} objects in the hand inventory, ${visible.size} seen in scored photos`,
  '',
  '| Measure | Value |', '|---|---|',
  `| Detection recall, per photo (kind listed where a labelled object is) | ${f1(r.photoLevel.kindRecall)} |`,
  `| Invented kinds per photo | ${r.photoLevel.inventedPerPhoto.toFixed(2)} |`,
  `| Room right, per photo | ${f1(r.photoLevel.roomAccuracy)} |`,
  `| List recall (room + kind + count, objects seen in photos) | ${f1(r.list.recall)} (room-agnostic ${f1(r.list.roomAgnosticRecall)}) |`,
  `| Invented units on the list | ${r.list.extraUnits} on ${r.list.lines} lines (${r.list.truthUnits} true units) |`,
  `| Count error (Σ|app−truth| / truth) | ${f1(r.list.countError)} |`,
  `| Kinds the family no longer owns that the list still claims | ${r.list.goneListed} |`,
  `| Whole-home coverage (incl. never photographed: ${r.list.neverPhotographed}) | ${f1(r.list.homeCoverage)} |`,
  `| Wrong-merge (1 − B³ precision) | ${f1(r.grouping.wrongMerge)} on ${r.grouping.n} boxes / ${r.grouping.objects} objects (${r.grouping.multi} seen twice+) |`,
  `| Wrong-split (1 − B³ recall) | ${f1(r.grouping.wrongSplit)} (${r.grouping.unassigned} boxes not pinned, ${r.grouping.dropped} dropped as faint) |`,
  `| "Same one?" questions | ${r.grouping.questions} |`,
  `| After an honest owner answers (${r.afterAnswers.asked} answers) | recall ${f1(r.afterAnswers.recall)}, count error ${f1(r.afterAnswers.countError)}, merge ${f1(r.afterAnswers.wrongMerge)}, split ${f1(r.afterAnswers.wrongSplit)} |`,
  `| Price error | ${r.price.note || '…'} (${r.price.truthPriced} hand-checked prices ready) |`,
  `| Time per photo | scan median ${r.time.scanMedianMs} ms, p90 ${r.time.scanP90Ms} ms; boxes+embeddings median ${r.time.sightMedianMs} ms |`,
  '',
  '| Room | Photo recall | Invented / photo | List recall | Extra units |', '|---|---|---|---|---|',
  ...Object.entries(r.byRoom).map(([k, v]) => `| ${k} | ${pct(v.photoRecall)} | ${v.invPerPhoto.toFixed(2)} | ${v.list ? `${v.list.matched}/${v.list.truth}` : '–'} | ${v.list?.extra ?? 0} |`),
  '',
  '| Light | Photo recall | Invented / photo |', '|---|---|---|',
  ...Object.entries(r.byLight).map(([k, v]) => `| ${k} | ${pct(v.photoRecall)} | ${v.invPerPhoto.toFixed(2)} |`),
  '',
  `Recall by kind: ${Object.entries(r.byKind).map(([k, t]) => `${k} ${pct(t as Tally)}`).join(' · ')}`,
  `Most invented: ${r.topInvented.map(([k, n]) => `${k} ${n}`).join(' · ')}`,
];
console.log(lines.join('\n'));
const jsonOut = opt('json', '');
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(r, null, 1));
fs.mkdirSync(join(DIR, 'scores'), { recursive: true });
fs.writeFileSync(join(DIR, 'scores', `${scanTag}__${sightTag}__${same}_${unsure}.json`), JSON.stringify(r, null, 1));
