// Prepare one household's photo export for labelling and eval. Nothing leaves this Mac.
//   node --import ./experiments/eval/hooks.mjs experiments/eval/prep.ts <set> <export-folder>
// Copies every JPEG/HEIC/PNG into $EVAL_DATA/<set>/photos (default ../hackathon/eval-data, outside the repo) as JPEG (long side ≤ 1600, via sips),
// reads EXIF from the original, and writes photos.json sorted by capture time.
import fs from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { readExif, type Exif } from './exif.ts';

const [set, src] = process.argv.slice(2);
if (!set || !src || !/^[a-z0-9-]+$/.test(set)) { console.error('usage: prep.ts <set: a-z0-9-> <export-folder>'); process.exit(1); }
const APP = resolve(import.meta.dirname, '../..');
const OUT = resolve(process.env.EVAL_DATA ?? resolve(APP, '../hackathon/eval-data'), set);
fs.mkdirSync(join(OUT, 'photos'), { recursive: true });

const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : /\.(jpe?g|heic|heif|png)$/i.test(e.name) ? [join(d, e.name)] : []);
const files = walk(resolve(src));
const prev = fs.existsSync(join(OUT, 'photos.json')) ? JSON.parse(fs.readFileSync(join(OUT, 'photos.json'), 'utf8')) as { file: string }[] : [];
const known = new Map(prev.map((p) => [p.file, p]));
const out: ({ file: string; from: string; w: number; h: number } & Exif)[] = [];
const used = new Set<string>();
let i = 0;
for (const f of files) {
  i++;
  let name = basename(f, extname(f)).replace(/[^\w.-]+/g, '_') + '.jpg';
  for (let k = 2; used.has(name); k++) name = `${basename(f, extname(f)).replace(/[^\w.-]+/g, '_')}_${k}.jpg`;
  used.add(name);
  const dest = join(OUT, 'photos', name);
  if (!fs.existsSync(dest)) {
    const d0 = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', f], { encoding: 'utf8' });
    const big = Math.max(Number(/pixelWidth: (\d+)/.exec(d0)?.[1]), Number(/pixelHeight: (\d+)/.exec(d0)?.[1])) > 1600;
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', ...(big ? ['-Z', '1600'] : []), f, '--out', dest], { stdio: 'ignore' });
  }
  let ex: Exif = /\.jpe?g$/i.test(f) ? readExif(fs.readFileSync(f)) : {};
  if (!ex.takenAt) ex = { ...readExif(fs.readFileSync(dest)), ...ex };
  const dims = execFileSync('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', dest], { encoding: 'utf8' });
  const w = Number(/pixelWidth: (\d+)/.exec(dims)?.[1]), h = Number(/pixelHeight: (\d+)/.exec(dims)?.[1]);
  out.push({ ...(known.get(name) ?? {}), file: name, from: basename(f), w, h, ...ex });
  if (i % 50 === 0) console.log(`${i}/${files.length}`);
}
out.sort((a, b) => (a.takenAt ?? '9').localeCompare(b.takenAt ?? '9') || a.file.localeCompare(b.file));
fs.writeFileSync(join(OUT, 'photos.json'), JSON.stringify(out, null, 1));
const dated = out.filter((p) => p.takenAt).length, placed = out.filter((p) => p.lat !== undefined).length;
const years = [...new Set(out.flatMap((p) => p.takenAt ? [p.takenAt.slice(0, 4)] : []))].sort();
console.log(`${out.length} photos → ${OUT}\n  dated ${dated}, with place ${placed}, years ${years.join(' ')}`);
