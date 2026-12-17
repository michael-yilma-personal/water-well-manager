/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { getSupabase, PHOTO_BUCKET } from '../services/supabaseClient';
import {
  rowToBorehole,
  rowToEvent,
  rowToPipe,
  type BoreholeRow,
  type DrillingEventRow,
  type PipeRecordRow,
} from '../services/mappers';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';
import { correctionRowFor, type PipeCorrection } from '../services/pipeCorrection';
import type { OfficeRecordKind } from '../services/officeDelete';
import { finiteNumber } from '../utils/untyped';

/**
 * Queries for the office dashboard: reads, plus corrections to a saved pipe.
 *
 * Everything here relies on RLS to scope results: an administrator's token sees
 * every crew's rows, a driller's token sees only their own. The dashboard sends
 * no filter of its own for that, so a misconfigured role cannot leak data
 * through a forgotten `where` clause.
 *
 * The one filter it does send is the active organization: someone who belongs
 * to two may read both, and the lists must not mix them.
 */

function client() {
  const c = getSupabase();
  if (!c) throw new Error('This copy of the app is not connected to a server, so no records can be shown.');
  return c;
}

/**
 * Who deleted a record from the office and why. Both are null on a live
 * record and on one its author deleted at the rig, and absent from a database
 * that does not have the columns yet.
 */
type OfficeDeletionRow = { deleted_by?: string | null; delete_reason?: string | null };

const officeDeletion = (row: OfficeDeletionRow) => ({
  deletedBy: row.deleted_by ?? null,
  deleteReason: row.delete_reason ?? null,
});

/**
 * A borehole plus the bookkeeping columns the dashboard displays.
 * `currentDepth` is the stored one, except where a pipe was deleted from the
 * office: there it is measured (see fetchMeasuredDepths).
 */
export interface AdminBorehole extends Borehole {
  createdBy: string;
  deletedAt: string | null;
  /**
   * The last time the server took a change to this borehole: `modified_at`,
   * which moves on every write, or `received_at` (set once, at insert) for a
   * row that has none.
   */
  lastReceivedAt: string;
}

/**
 * The measured depth of the boreholes that have a pipe deleted from the
 * office, by borehole id. Deleting there does not change the depth the phone
 * stored on the borehole, so for these the list measures as the borehole page
 * does. One request, whatever their number; the pipes come grouped by
 * borehole, so many boreholes do not run into the API's limit on rows.
 */
async function fetchMeasuredDepths(orgId: string): Promise<Map<string, number>> {
  const { data, error } = await client()
    .from('boreholes')
    .select('id, removed:pipe_records!inner(id), pipes:pipe_records(end_depth, deleted_at)')
    .eq('org_id', orgId)
    .not('removed.delete_reason', 'is', null);
  // A database without the column has no office deletions.
  if (error?.code === '42703') return new Map();
  if (error) throw new Error(error.message);

  return new Map(
    (data ?? []).map((b) => [
      b.id as string,
      measuredDepth(
        (b.pipes as Pick<PipeRecordRow, 'end_depth' | 'deleted_at'>[]).map((p) => ({
          endDepth: finiteNumber(p.end_depth) ?? 0,
          deletedAt: p.deleted_at ?? null,
        }))
      ),
    ])
  );
}

export async function fetchBoreholes(orgId: string): Promise<AdminBorehole[]> {
  const [{ data, error }, measured] = await Promise.all([
    client()
      .from('boreholes')
      .select('*')
      .eq('org_id', orgId)
      .order('modified_at', { ascending: false }),
    fetchMeasuredDepths(orgId),
  ]);
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    ...rowToBorehole(row as BoreholeRow),
    ...(measured.has((row as BoreholeRow).id) && {
      currentDepth: measured.get((row as BoreholeRow).id),
    }),
    createdBy: (row as BoreholeRow).created_by,
    deletedAt: (row as BoreholeRow).deleted_at ?? null,
    lastReceivedAt:
      (row as { modified_at?: string | null }).modified_at ??
      (row as { received_at: string }).received_at,
  }));
}

export interface AdminPipeRecord extends PipeRecord {
  deletedAt: string | null;
  /** The Records Manager who deleted it from the office. */
  deletedBy: string | null;
  /** Set on a record deleted from the office, and only there. */
  deleteReason: string | null;
  createdBy: string;
}

export async function fetchPipeRecords(boreholeId: string): Promise<AdminPipeRecord[]> {
  const { data, error } = await client()
    .from('pipe_records')
    .select('*')
    .eq('borehole_id', boreholeId)
    .order('pipe_number', { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    ...rowToPipe(row as PipeRecordRow),
    deletedAt: (row as PipeRecordRow).deleted_at ?? null,
    ...officeDeletion(row as OfficeDeletionRow),
    createdBy: (row as PipeRecordRow).created_by,
  }));
}

/**
 * Correct the End Pipe fields of a saved record.
 *
 * Sends only the correctable columns. RLS decides whether this account may
 * touch the row at all (its author, or a Supervisor/Administrator); a trigger
 * refuses any other column and stamps edited_by/edited_at. A row RLS hides
 * updates silently as zero rows, so that case is turned into an error here
 * rather than a "saved" that never happened.
 */
export async function savePipeCorrection(
  record: PipeRecord,
  correction: PipeCorrection
): Promise<void> {
  const { data, error } = await client()
    .from('pipe_records')
    .update(correctionRowFor(record, correction))
    .eq('id', record.id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) {
    throw new Error('This account is not allowed to edit that pipe record.');
  }
}

export interface AdminEvent extends DrillingEvent {
  deletedAt: string | null;
  /** As on AdminPipeRecord. */
  deletedBy: string | null;
  deleteReason: string | null;
  createdBy: string;
  photoPath: string | null;
}

export async function fetchEvents(boreholeId: string): Promise<AdminEvent[]> {
  const { data, error } = await client()
    .from('drilling_events')
    .select('*')
    .eq('borehole_id', boreholeId)
    .order('occurred_at', { ascending: true });
  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => ({
    ...rowToEvent(row as DrillingEventRow),
    deletedAt: (row as DrillingEventRow).deleted_at ?? null,
    ...officeDeletion(row as OfficeDeletionRow),
    createdBy: (row as DrillingEventRow).created_by,
    photoPath: (row as DrillingEventRow).photo_path ?? null,
  }));
}

/** A Drilling Paused event that has not been resumed yet. */
export function isOngoingPause(e: DrillingEvent & { deletedAt?: string | null }): boolean {
  return e.type === 'Drilling Paused' && !e.deletedAt && !e.details?.resumedAt;
}

/**
 * Rigs paused right now, keyed by borehole.
 *
 * The pause row is uploaded the moment the crew pauses, and gains
 * details.resumedAt when they resume, end or cancel the pipe - so an open one
 * means the rig was still stopped when the phone last had signal.
 */
export async function fetchOngoingPauses(orgId: string): Promise<Map<string, AdminEvent>> {
  const { data, error } = await client()
    .from('drilling_events')
    .select('*')
    .eq('org_id', orgId)
    .eq('type', 'Drilling Paused')
    .is('deleted_at', null)
    .is('details->>resumedAt', null)
    .order('occurred_at', { ascending: true });
  if (error) throw new Error(error.message);

  const byBorehole = new Map<string, AdminEvent>();
  for (const row of data ?? []) {
    const r = row as DrillingEventRow;
    byBorehole.set(r.borehole_id, {
      ...rowToEvent(r),
      deletedAt: null,
      deletedBy: null,
      deleteReason: null,
      createdBy: r.created_by,
      photoPath: r.photo_path ?? null,
    });
  }
  return byBorehole;
}

/**
 * Whether the signed-in person is a Records Manager of the organization:
 * an active Administrator the platform administrator has given the grant.
 * Only `true` is a yes.
 */
export async function fetchIsSuperAdmin(orgId: string): Promise<boolean> {
  const { data, error } = await client().rpc('is_org_super_admin', { org: orgId });
  if (error) throw new Error(error.message);
  return data === true;
}

/** The members of the organization who are Records Managers. An Administrator may read them. */
export async function fetchSuperAdminIds(orgId: string): Promise<Set<string>> {
  const { data, error } = await client().from('super_admins').select('user_id').eq('org_id', orgId);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => (row as { user_id: string }).user_id));
}

/**
 * A refusal of the two office functions, in the words of the dashboard where
 * those of the database differ. A request sent after the session has ended is
 * refused with the same code as one without the right.
 */
async function officeRefusal(error: { code?: string; message: string }): Promise<Error> {
  if (error.code !== '42501') return new Error(error.message);
  const { data } = await client().auth.getSession();
  return new Error(
    data.session
      ? 'Only a Records Manager can delete or restore a record.'
      : 'You are no longer signed in. Reload the page and sign in again.'
  );
}

/**
 * Delete a pipe record or an event from the office: a soft delete with a
 * reason, for Records Managers. The database decides and records who; a
 * refusal rejects with its sentence.
 */
export async function deleteRecordFromOffice(
  kind: OfficeRecordKind,
  id: string,
  reason: string
): Promise<void> {
  const { error } = await client().rpc('office_delete_record', {
    p_kind: kind,
    p_id: id,
    p_reason: reason.trim(),
  });
  if (error) throw await officeRefusal(error);
}

/** Bring back a record that was deleted from the office. */
export async function restoreRecordFromOffice(kind: OfficeRecordKind, id: string): Promise<void> {
  const { error } = await client().rpc('office_restore_record', { p_kind: kind, p_id: id });
  if (error) throw await officeRefusal(error);
}

export interface Profile {
  id: string;
  name: string;
  role: string;
  badge_number: string | null;
}

export async function fetchProfiles(): Promise<Map<string, Profile>> {
  const { data, error } = await client().from('profiles').select('*');
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((p) => [(p as Profile).id, p as Profile]));
}

/**
 * A viewable URL for a stored photo.
 *
 * The bucket is private, so this mints a short-lived signed URL. The thumbnail
 * is requested by default: it is roughly a thirtieth of the full image, and the
 * difference is what keeps a month of dashboard browsing inside the free tier's
 * egress allowance.
 *
 * Photos are stored under `<org>/<author>/<file>`; the ones uploaded before
 * organizations existed (and by installed older builds) are under
 * `<author>/<file>`, so that path is tried when the first has no object.
 */
export async function signedPhotoUrl(
  orgId: string,
  createdBy: string,
  fileName: string,
  variant: 'thumb' | 'full' = 'thumb'
): Promise<string | null> {
  const name =
    variant === 'thumb' ? fileName.replace(/\.jpg$/i, '_thumb.jpg') : fileName;
  const bucket = client().storage.from(PHOTO_BUCKET);
  for (const path of [`${orgId}/${createdBy}/${name}`, `${createdBy}/${name}`]) {
    const { data, error } = await bucket.createSignedUrl(path, 3600);
    if (!error && data?.signedUrl) return data.signedUrl;
  }
  return null;
}

/**
 * Depth as measured, not as reported.
 *
 * boreholes.current_depth is a convenience column a stale device may have
 * pushed; the pipe records are the drilling record itself, so the dashboard
 * recomputes from them.
 */
export function measuredDepth(pipes: Pick<AdminPipeRecord, 'endDepth' | 'deletedAt'>[]): number {
  const live = pipes.filter((p) => !p.deletedAt);
  return live.reduce((max, p) => Math.max(max, p.endDepth), 0);
}
