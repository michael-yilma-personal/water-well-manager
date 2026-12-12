/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Numbers as typed into a form field. Pure: no DOM.
 *
 * A field is kept as text so that it can be empty; these turn the text into
 * the number to save, or undefined when there is nothing usable to save.
 */

/** The number typed, or undefined when the text is empty or not a finite number. */
export function typedNumber(text: string): number | undefined {
  if (typeof text !== 'string' || text.trim() === '') return undefined;
  const n = Number(text);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * As typedNumber, but a number with a fraction is undefined too. For values
 * stored in an integer column (an event's duration in minutes): the database
 * rejects a decimal there for good, so the record would never upload.
 */
export function typedWholeNumber(text: string): number | undefined {
  const n = typedNumber(text);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
}
