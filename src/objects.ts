/**
 * Object boxes and an embedding per box, on this device (MediaPipe Tasks, WASM).
 * The models and runtime are served from this app's own origin (public/mediapipe); the photo never leaves.
 */
import { FilesetResolver, ImageEmbedder, ObjectDetector } from '@mediapipe/tasks-vision';
import { DETECTOR_KINDS, type Sighting } from './group';

const BASE = `${import.meta.env.BASE_URL}mediapipe`;
let ready: Promise<{ detector: ObjectDetector; embedder: ImageEmbedder }> | undefined;

function load() {
  ready ??= (async () => {
    const files = await FilesetResolver.forVisionTasks(BASE);
    const [detector, embedder] = await Promise.all([
      ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${BASE}/efficientdet_lite0.tflite` },
        scoreThreshold: 0.35,
        maxResults: 25,
        categoryAllowlist: Object.keys(DETECTOR_KINDS),
      }),
      ImageEmbedder.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${BASE}/mobilenet_v3_small.tflite` },
        l2Normalize: true,
      }),
    ]);
    return { detector, embedder };
  })();
  ready.catch(() => { ready = undefined; });
  return ready;
}

/** A little context around each box helps the embedding tell twins apart. */
const PAD = 0.08;

export async function findObjects(photoId: string, image: HTMLImageElement | ImageBitmap): Promise<Sighting[]> {
  const { detector, embedder } = await load();
  const W = image.width, H = image.height;
  const out: Sighting[] = [];
  for (const d of detector.detect(image).detections) {
    const b = d.boundingBox, c = d.categories[0];
    if (!b || !c) continue;
    const box = { x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H };
    // Tiny boxes are noise and embed badly.
    if (box.w * box.h < 0.004) continue;
    const roi = {
      left: Math.max(0, box.x - PAD * box.w), top: Math.max(0, box.y - PAD * box.h),
      right: Math.min(1, box.x + box.w * (1 + PAD)), bottom: Math.min(1, box.y + box.h * (1 + PAD)),
    };
    const e = embedder.embed(image, { regionOfInterest: roi }).embeddings[0]?.floatEmbedding;
    if (!e) continue;
    out.push({ id: `${photoId}#${out.length}`, photoId, label: c.categoryName, score: c.score, box, emb: Array.from(e, (v) => Math.round(v * 1e4) / 1e4) });
  }
  return out;
}

/** Load the image at `url` (object or data URL) and find its objects. */
export async function findObjectsAt(photoId: string, url: string): Promise<Sighting[]> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return findObjects(photoId, img);
}
