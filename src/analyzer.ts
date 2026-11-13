import type { PageStructure } from './schema';

export type Source = 'on_device' | 'in_cloud';

export interface PageImage {
  mimeType: 'image/jpeg' | 'image/png';
  base64: string;
  /** Decoded byte size of the image. */
  bytes: number;
}

export interface Attempt {
  page: PageStructure;
  /** Read from `response.inferenceSource`, never assumed. */
  source: Source;
  ms: number;
}

/**
 * The one seam both paths implement. Swap the prompt, the schema or the
 * split here without touching routing or UI.
 */
export interface PageAnalyzer {
  /** Human label for where results come from, e.g. "Firebase AI Logic". */
  readonly label: string;
  /** True only for the dev fixture: no model runs, and the UI says so. */
  readonly fixture?: boolean;
  /** Whether a cloud call can be made at all (config present). */
  readonly cloudReady: boolean;
  /**
   * First pass. allowCloud=true → PREFER_ON_DEVICE (the SDK may still pick
   * cloud if the on-device model is not available). allowCloud=false →
   * ONLY_ON_DEVICE (throws rather than leave the device).
   */
  firstPass(image: PageImage, allowCloud: boolean): Promise<Attempt>;
  /** Cloud pass (ONLY_IN_CLOUD). Same schema. */
  cloudPass(image: PageImage): Promise<Attempt>;
}

export type Route =
  /** Done on the device. */
  | 'device'
  /** Flagged as hard but kept on the device (locked or no cloud). */
  | 'device-kept'
  /** Flagged as hard on-device, redone in the cloud. */
  | 'cloud-flagged'
  /** On-device call threw; redone in the cloud. */
  | 'cloud-after-error'
  /** SDK chose cloud because the on-device model was not available. */
  | 'cloud-unavailable'
  | 'failed';

export interface Outcome {
  route: Route;
  page?: PageStructure;
  source?: Source;
  /** Total wall time for this page, all attempts. */
  ms: number;
  /** Why the page went (or did not go) to the cloud, or why it failed. */
  reason?: string;
  /** Bytes of page content that left the device for this page. */
  sentBytes: number;
}

export interface RouteOptions {
  locked: boolean;
}

const short = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  return m.length > 120 ? m.slice(0, 117) + '…' : m;
};

export async function routePage(
  analyzer: PageAnalyzer,
  image: PageImage,
  { locked }: RouteOptions,
  now: () => number = () => performance.now(),
): Promise<Outcome> {
  const start = now();
  const allowCloud = !locked && analyzer.cloudReady;
  const elapsed = () => Math.round(now() - start);
  const keptReason = locked ? 'document is locked to this device' : 'cloud is not configured';

  const toCloud = async (reason: string, route: Route): Promise<Outcome> => {
    try {
      const c = await analyzer.cloudPass(image);
      return { route, page: c.page, source: c.source, ms: elapsed(), reason, sentBytes: c.source === 'in_cloud' ? image.bytes : 0 };
    } catch (e) {
      // The image was sent even though the call failed.
      return { route: 'failed', ms: elapsed(), reason: `cloud failed: ${short(e)}`, sentBytes: image.bytes };
    }
  };

  let first: Attempt;
  try {
    first = await analyzer.firstPass(image, allowCloud);
  } catch (e) {
    // Web PREFER_ON_DEVICE does not retry in the cloud when the on-device call throws.
    if (allowCloud) return toCloud(`on-device failed: ${short(e)}`, 'cloud-after-error');
    return { route: 'failed', ms: elapsed(), reason: `on-device failed: ${short(e)}; not sent, ${keptReason}`, sentBytes: 0 };
  }

  if (first.source === 'in_cloud') {
    return { route: 'cloud-unavailable', page: first.page, source: 'in_cloud', ms: elapsed(), reason: 'on-device model not ready', sentBytes: image.bytes };
  }

  if (first.page.needsCloud) {
    const why = first.page.needsCloudReason || 'complex page';
    if (allowCloud) {
      const c = await toCloud(why, 'cloud-flagged');
      if (c.route !== 'failed') return c;
      // Keep the on-device result rather than show nothing.
      return { route: 'device-kept', page: first.page, source: 'on_device', ms: elapsed(), reason: `${why}; ${c.reason}`, sentBytes: c.sentBytes };
    }
    return { route: 'device-kept', page: first.page, source: 'on_device', ms: elapsed(), reason: `${why}; kept here, ${keptReason}`, sentBytes: 0 };
  }

  return { route: 'device', page: first.page, source: 'on_device', ms: elapsed(), sentBytes: 0 };
}
