/**
 * The reason a position could not be read, in words a driller can act on.
 * Codes are those of GeolocationPositionError (1, 2, 3); anything else,
 * including no code at all, is the "not supported / unknown" message.
 */
export function geoErrorMessage(code: number | undefined): string {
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
