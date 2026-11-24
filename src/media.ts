/** Photos and video frames become small JPEGs in memory. Nothing here touches the network. */
const MAX_SIDE = 768;

function toJpegBase64(source: CanvasImageSource, w: number, h: number, crop?: { x: number; y: number; w: number; h: number }): string {
  const sx = crop?.x ?? 0, sy = crop?.y ?? 0, sw = crop?.w ?? w, sh = crop?.h ?? h;
  const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext('2d')!.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export async function imageFileToJpeg(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  try {
    return toJpegBase64(bmp, bmp.width, bmp.height);
  } finally {
    bmp.close();
  }
}

/** One frame every `everySec` seconds, at most `max` frames. */
export async function videoFrames(file: File, everySec = 2, max = 12): Promise<{ base64: string; dataUrl: string; at: number }[]> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.src = url;
  try {
    await new Promise<void>((res, rej) => { v.onloadedmetadata = () => res(); v.onerror = () => rej(new Error('Cannot read this video')); });
    const out: { base64: string; dataUrl: string; at: number }[] = [];
    const step = Math.max(everySec, v.duration / max);
    for (let t = Math.min(0.5, v.duration / 2); t < v.duration && out.length < max; t += step) {
      await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = t; });
      const base64 = toJpegBase64(v, v.videoWidth, v.videoHeight);
      out.push({ base64, dataUrl: `data:image/jpeg;base64,${base64}`, at: t });
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Crop in natural-pixel coordinates of the image at `url`. */
export async function cropToJpeg(url: string, crop: { x: number; y: number; w: number; h: number }): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  return toJpegBase64(img, img.naturalWidth, img.naturalHeight, crop);
}
