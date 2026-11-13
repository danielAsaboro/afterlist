import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PageImage } from './analyzer';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Longest side of the image sent to a model. */
const MAX_SIDE = 1600;
const JPEG_QUALITY = 0.85;

export interface SourcePage {
  number: number;
  /** Lazily rendered model input. */
  render(): Promise<PageImage>;
  /** Object URL of a preview image, for the side-by-side view. */
  previewUrl(): Promise<string>;
}

async function canvasToImage(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<{ image: PageImage; blob: Blob }> {
  const blob =
    'convertToBlob' in canvas
      ? await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
      : await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode page'))), 'image/jpeg', JPEG_QUALITY));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { image: { mimeType: 'image/jpeg', base64: btoa(bin), bytes: buf.length }, blob };
}

function memo(fn: () => Promise<{ image: PageImage; blob: Blob }>) {
  let p: Promise<{ image: PageImage; blob: Blob; url: string }> | undefined;
  return () => (p ??= fn().then((r) => ({ ...r, url: URL.createObjectURL(r.blob) })));
}

async function pdfPages(file: File): Promise<SourcePage[]> {
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: SourcePage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const get = memo(async () => {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = MAX_SIDE / Math.max(base.width, base.height);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      page.cleanup();
      return canvasToImage(canvas);
    });
    pages.push({ number: n, render: async () => (await get()).image, previewUrl: async () => (await get()).url });
  }
  return pages;
}

async function imagePage(file: File): Promise<SourcePage[]> {
  const get = memo(async () => {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvasToImage(canvas);
  });
  return [{ number: 1, render: async () => (await get()).image, previewUrl: async () => (await get()).url }];
}

export function isSupported(file: File): boolean {
  return file.type === 'application/pdf' || file.type.startsWith('image/');
}

export async function openFile(file: File): Promise<SourcePage[]> {
  if (file.type === 'application/pdf') return pdfPages(file);
  if (file.type.startsWith('image/')) return imagePage(file);
  throw new Error('Open a PDF or an image');
}
