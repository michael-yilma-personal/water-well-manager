/**
 * Reading the free-form JSON of a record (`details`, the pauses and the strike
 * of a pipe). The server stores it as it was sent, so a screen or an export
 * takes a value only when it is of the kind it expects. In the Excel export an
 * object would otherwise become a live formula, and on a screen it would stop
 * the page.
 */

export const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

export const plainText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The reasons of a pipe's pauses, one per pause. */
export const pauseReasons = (pauses: unknown): string[] =>
  Array.isArray(pauses) ? pauses.map((p) => plainText(p?.reason)) : [];
