/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Office deletion of records (task D-1): what the dashboard offers, and the
 * reason it asks for. A Super Administrator may delete a live pipe record or
 * event with a reason, and restore one that was deleted from the office.
 *
 * These only decide what is shown. The database decides what happens
 * (office_delete_record and office_restore_record), and refuses whoever is
 * not a Super Administrator whatever the dashboard offered.
 */

/** The kinds of record the office may delete, as the database functions name them. */
export type OfficeRecordKind = 'pipe_record' | 'drilling_event';

export const MAX_DELETE_REASON = 500;

/**
 * Null when the trimmed reason has 1 to 500 characters, otherwise the message
 * to show. The database trims the same white space and counts the same way
 * (characters, not UTF-16 units), so the two agree.
 */
export function deleteReasonError(reason: string): string | null {
  const length = Array.from(reason.trim()).length;
  if (length === 0) return 'Give a reason for deleting this record.';
  if (length > MAX_DELETE_REASON) {
    return `The reason is ${length} characters long. Keep it to ${MAX_DELETE_REASON} or fewer.`;
  }
  return null;
}

/** Delete is offered on a live record, to a Super Administrator, while the organization is not read-only. */
export function canOfficeDelete(
  superAdmin: boolean,
  readOnly: boolean,
  record: { deletedAt: string | null }
): boolean {
  return superAdmin && !readOnly && !record.deletedAt;
}

/**
 * Restore is offered on a record that was deleted from the office: it has a
 * reason. One its author deleted at the rig has none and stays deleted.
 */
export function canOfficeRestore(
  superAdmin: boolean,
  readOnly: boolean,
  record: { deletedAt: string | null; deleteReason: string | null }
): boolean {
  return superAdmin && !readOnly && !!record.deletedAt && record.deleteReason !== null;
}
