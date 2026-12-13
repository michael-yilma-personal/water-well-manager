/**
 * The reason a position could not be read, in words a driller can act on.
 * Codes are those of GeolocationPositionError (1, 2, 3); anything else,
 * including no code at all, is the "not supported / unknown" message.
 *
 * `permission` is the state of the location permission when it is known. While
 * it is unanswered or denied, a position that is unavailable or timed out is
 * the permission's doing (RF-237): the person is told to allow it, not to
 * stand under open sky.
 */
export function geoErrorMessage(
  code: number | undefined,
  permission?: 'granted' | 'prompt' | 'denied'
): string {
  if ((code === 2 || code === 3) && (permission === 'prompt' || permission === 'denied')) {
    return geoErrorMessage(1);
  }
  switch (code) {
    case 1:
      return 'Location permission denied. Allow location access for this app, or type the coordinates.';
    case 2:
      return 'Position unavailable. Check that location (GPS) is switched on, or type the coordinates.';
    case 3:
      return 'Finding the position timed out. Try again under open sky, or type the coordinates.';
    default:
      return 'Location is not supported on this device (or failed for an unknown reason). Type the coordinates.';
  }
}

/**
 * The state of the location permission, or undefined where it cannot be read
 * (a WebView without the Permissions API, or one that refuses the query).
 */
export async function geoPermission(): Promise<'granted' | 'prompt' | 'denied' | undefined> {
  try {
    const status = await navigator.permissions?.query?.({ name: 'geolocation' });
    const state = status?.state;
    return state === 'granted' || state === 'prompt' || state === 'denied' ? state : undefined;
  } catch {
    return undefined;
  }
}
