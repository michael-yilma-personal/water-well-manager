/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { blobToBase64, compressImage, JPEG_QUALITY } from '../services/photos';
import type { ReportPhoto } from '../utils/reports';
import { signedPhotoUrl, type AdminEvent } from './adminApi';

/** The longest edge of a photo in the PDF, in pixels: sharp at half a page's width. */
const REPORT_EDGE = 1000;
const AT_ONCE = 4;
/** How long one photo may go without progress before it is given up. */
const PHOTO_TIMEOUT_MS = 20_000;

type ReportImage = ReportPhoto['image'];

/** The events whose photo a report can include: live, with a photo, in the order given. */
export function photoEvents(events: AdminEvent[]): AdminEvent[] {
  return events.filter((e) => !e.deletedAt && e.photoPath);
}

/** The full stored photo, reduced. Null, or a rejection, when it cannot be had. */
async function loadStoredPhoto(
  orgId: string,
  event: AdminEvent,
  signal?: AbortSignal,
  onActivity?: () => void
): Promise<ReportImage> {
  const url = await signedPhotoUrl(orgId, event.createdBy, event.photoPath!, 'full');
  if (!url || signal?.aborted) return null;
  onActivity?.();
  const response = await fetch(url, { signal });
  if (!response.ok || !response.body) return null;
  // Read piece by piece, to tell a slow download from one that has stopped.
  const reader = response.body.getReader();
  const pieces: BlobPart[] = [];
  for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
    pieces.push(piece.value);
    onActivity?.();
  }
  const jpeg = await compressImage(new Blob(pieces), REPORT_EDGE, JPEG_QUALITY);
  const bitmap = await createImageBitmap(jpeg);
  const { width, height } = bitmap;
  bitmap.close();
  return { dataUrl: `data:image/jpeg;base64,${await blobToBase64(jpeg)}`, width, height };
}

/**
 * One photo, or null when its loader fails, makes no progress for `timeoutMs`
 * (each call of `onActivity` is progress) or is cancelled.
 * It does not wait for a loader that ignores its signal.
 */
function loadOne(
  load: (signal: AbortSignal, onActivity: () => void) => Promise<ReportImage>,
  timeoutMs: number,
  cancelled?: AbortSignal
): Promise<ReportImage> {
  return new Promise((resolve) => {
    const own = new AbortController();
    let finished = false;
    const finish = (image: ReportImage) => {
      finished = true;
      clearTimeout(timer);
      cancelled?.removeEventListener('abort', giveUp);
      resolve(image);
    };
    const giveUp = () => {
      finish(null);
      own.abort();
    };
    let timer = setTimeout(giveUp, timeoutMs);
    const onActivity = () => {
      if (finished) return;
      clearTimeout(timer);
      timer = setTimeout(giveUp, timeoutMs);
    };
    cancelled?.addEventListener('abort', giveUp);
    // Inside a promise, so that a loader that throws at once is caught too.
    Promise.resolve()
      .then(() => load(own.signal, onActivity))
      .then(finish, () => finish(null));
  });
}

/**
 * The photos of a borehole's events for the PDF, in the order of
 * `photoEvents(events)`. A photo that cannot be had is there with a null
 * image; only an aborted `signal` rejects, with an AbortError.
 */
export async function loadReportPhotos(
  orgId: string,
  events: AdminEvent[],
  options: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    loadImage?: (
      event: AdminEvent,
      signal?: AbortSignal,
      onActivity?: () => void
    ) => Promise<ReportImage>;
    timeoutMs?: number;
  } = {}
): Promise<ReportPhoto[]> {
  const {
    signal,
    onProgress,
    loadImage = (event, own, onActivity) => loadStoredPhoto(orgId, event, own, onActivity),
    timeoutMs = PHOTO_TIMEOUT_MS,
  } = options;
  const stopIfCancelled = () => {
    if (signal?.aborted) throw new DOMException('The export was cancelled.', 'AbortError');
  };

  const wanted = photoEvents(events);
  const photos = new Array<ReportPhoto>(wanted.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const i = next++;
      const event = wanted[i];
      const image = await loadOne((own, onActivity) => loadImage(event, own, onActivity), timeoutMs, signal);
      stopIfCancelled();
      photos[i] = { eventId: event.id, image };
      onProgress?.(++done, wanted.length);
    }
  };

  stopIfCancelled();
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return photos;
}
