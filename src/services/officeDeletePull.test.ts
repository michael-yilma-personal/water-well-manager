import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DrillingStorage, getOutbox, resetOutbox } from './storage';
import { createPullRunner, createSupabasePull } from './pullTransport';
import type { OutboxItem } from './outbox';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';

/**
 * D-1 criterion 18 (office deletion of records), the field device's side:
 *
 *   "At its next download the author's device drops a record deleted from the
 *    office and gets it back after a restore; an edit of that record still
 *    queued on the device is neither parked nor does it undo the deletion. No
 *    field-app code change is expected."
 *
 * The device learns of an office deletion the only way it learns of anything:
 * the row comes down with `deleted_at` set. After D-1 that row also carries
 * `deleted_by` and `delete_reason`, two columns the field app has never seen.
 * These tests drive the real download (createSupabasePull over a stand-in for
 * the query builder), the real pull runner, the real storage and the real
 * outbox, wired as the app wires them, and assert outcomes only.
 *
 * What the SERVER does with the queued edit (accepts it, keeps the record
 * deleted) is criterion 11 and is tested in the database suite
 * (supabase/tests/sql/61_office_delete.sql). Here the server is a stand-in
 * that behaves as criterion 11 says.
 */

const ME = '11111111-2222-4333-8444-555555555555';
const ADMIN = '99999999-2222-4333-8444-555555555555';
const BH = '00000000-0000-4000-8000-0000000000a1';
const PIPE_3 = '00000000-0000-4000-8000-0000000000f3';
const PIPE_4 = '00000000-0000-4000-8000-0000000000f4';
const EVENT_1 = '00000000-0000-4000-8000-0000000000e1';

const T0 = '2026-12-13T08:00:00.000Z'; // uploaded from the rig
const T_DELETED = '2026-12-13T09:30:00.000Z'; // deleted from the office
const T_REPLAYED = '2026-12-13T09:45:00.000Z'; // the phone's queued edit arrives
const T_RESTORED = '2026-12-13T10:15:00.000Z'; // restored from the office

type Row = Record<string, unknown> & { id: string };

function boreholeRow(over: Partial<Row> = {}): Row {
  return {
    id: BH,
    name: 'BH-OFFICE-01',
    project: 'Office delete',
    client: 'County',
    rig_name: 'Rig #2',
    target_depth: 120,
    current_depth: 24,
    default_pipe_length: 6,
    bit_diameter: 8.5,
    bit_type: 'DTH Hammer',
    status: 'active',
    created_by: ME,
    recorded_at: T0,
    received_at: T0,
    modified_at: T0,
    deleted_at: null,
    ...over,
  };
}

/** A pipe record as the server sends it after D-1: the two new columns are there. */
function pipeRow(over: Partial<Row> = {}): Row {
  return {
    id: PIPE_4,
    borehole_id: BH,
    pipe_number: 4,
    start_depth: 18,
    end_depth: 24,
    pipe_length: 6,
    start_time: '2026-12-13T07:30:00.000Z',
    end_time: '2026-12-13T07:40:00.000Z',
    duration_seconds: 600,
    penetration_rate: 36,
    formation: 'Topsoil & Alluvium',
    water_strike: false,
    air_pressure: 250,
    compressor_pressure: 300,
    bit_type: 'DTH Hammer',
    bit_diameter: 8.5,
    operator: 'Driller',
    remarks: '',
    created_by: ME,
    recorded_at: T0,
    received_at: T0,
    modified_at: T0,
    deleted_at: null,
    deleted_by: null,
    delete_reason: null,
    ...over,
  };
}

function eventRow(over: Partial<Row> = {}): Row {
  return {
    id: EVENT_1,
    borehole_id: BH,
    type: 'General Note',
    title: 'Note',
    occurred_at: '2026-12-13T07:35:00.000Z',
    depth_at_event: 20,
    is_npt: false,
    operator: 'Driller',
    details: { notes: 'as the server has it' },
    created_by: ME,
    recorded_at: T0,
    received_at: T0,
    modified_at: T0,
    deleted_at: null,
    deleted_by: null,
    delete_reason: null,
    ...over,
  };
}

/** What `office_delete_record` leaves on a row (criterion 5). */
const officeDeleted = (at: string = T_DELETED): Partial<Row> => ({
  deleted_at: at,
  deleted_by: ADMIN,
  delete_reason: 'Logged twice',
  modified_at: at,
});

/** What `office_restore_record` leaves on a row (criterion 8). */
const restored = (at: string = T_RESTORED): Partial<Row> => ({
  deleted_at: null,
  deleted_by: null,
  delete_reason: null,
  modified_at: at,
});

/** Let every already-queued microtask and immediate run. No wall clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

/**
 * The server, as far as a download can see it: the rows of each table, which a
 * test changes between downloads. Stand-in for from().select().eq().gte().order().
 */
function harness() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  resetOutbox();
  DrillingStorage.clearDemoData();
  getOutbox().clear();

  const server: Record<string, Row[]> = {
    boreholes: [boreholeRow()],
    pipe_records: [],
    drilling_events: [],
    shift_logs: [],
  };

  const client = {
    from(table: string) {
      let lowerBound: string | null = null;
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        gte: (_col: string, value: string) => {
          lowerBound = value;
          return builder;
        },
        order: () => builder,
        then: (resolve: (v: unknown) => void) =>
          resolve({
            data: (server[table] ?? []).filter(
              (row) => lowerBound === null || String(row.modified_at) >= lowerBound
            ),
            error: null,
          }),
      };
      return builder;
    },
  };

  const pull = createSupabasePull({
    getClient: () => client as unknown as SupabaseClient,
    getUserId: async () => ME,
  });
  const runner = createPullRunner({
    pull,
    readWatermark: () => DrillingStorage.getPullWatermark(),
    writeWatermark: (w) => DrillingStorage.setPullWatermark(w),
    merge: (s) => DrillingStorage.mergeRemote(s),
  });

  /** One whole download. */
  async function download(): Promise<void> {
    assert.equal(await runner(), true, 'the download ran');
    await settle();
  }

  /** Upload everything queued; the server accepts all of it (criterion 11). */
  async function uploadAll(): Promise<OutboxItem[]> {
    const sent: OutboxItem[] = [];
    await getOutbox().drain(async (item) => void sent.push(item), Date.now());
    return sent;
  }

  return { server, pull, download, uploadAll };
}

const localPipe = (id: string): PipeRecord | undefined =>
  DrillingStorage.getPipeRecords(BH).find((p) => p.id === id);
const localEvent = (id: string): DrillingEvent | undefined =>
  DrillingStorage.getEvents(BH).find((e) => e.id === id);
const localBorehole = (): Borehole | undefined => DrillingStorage.getBoreholes().find((b) => b.id === BH);

// --- the download itself ----------------------------------------------------------

test('a pipe row deleted from the office (deleted_at, deleted_by, delete_reason) comes down as a deletion, not a record', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow({ id: PIPE_3, pipe_number: 3 }), pipeRow(officeDeleted())];

  const result = await h.pull(null);

  assert.deepEqual(result?.snapshot.pipeRecords.map((p) => p.id), [PIPE_3]);
  assert.equal(result?.snapshot.deletedIds.includes(PIPE_4), true);
  assert.equal(result?.snapshot.deletedIds.includes(PIPE_3), false);
});

test('an event row deleted from the office comes down as a deletion, not a record', async () => {
  const h = harness();
  h.server.drilling_events = [eventRow(officeDeleted())];

  const result = await h.pull(null);

  assert.deepEqual(result?.snapshot.events, []);
  assert.deepEqual(result?.snapshot.deletedIds, [EVENT_1]);
});

test('the office deletion moves the watermark, so the next download asks from there', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow(officeDeleted())];

  const result = await h.pull(null);

  assert.equal(result?.watermark, T_DELETED);
});

test('a restored row (the three columns null again) comes down as a live record with its fields intact', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow(restored())];
  h.server.drilling_events = [eventRow(restored())];

  const result = await h.pull(null);

  assert.deepEqual(result?.snapshot.deletedIds, []);
  const [pipe] = result?.snapshot.pipeRecords ?? [];
  assert.equal(pipe?.id, PIPE_4);
  assert.equal(pipe?.pipeNumber, 4);
  assert.equal(pipe?.endDepth, 24);
  assert.equal(pipe?.formation, 'Topsoil & Alluvium');
  const [event] = result?.snapshot.events ?? [];
  assert.equal(event?.id, EVENT_1);
  assert.equal(event?.details.notes, 'as the server has it');
  assert.equal(result?.watermark, T_RESTORED);
});

// --- on the device -----------------------------------------------------------------

test('the device drops a pipe record deleted from the office at its next download, and gets it back after a restore', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow({ id: PIPE_3, pipe_number: 3, start_depth: 12, end_depth: 18 }), pipeRow()];
  await h.download();
  assert.equal(localPipe(PIPE_4)?.endDepth, 24, 'the device holds the record');

  h.server.pipe_records[1] = pipeRow(officeDeleted());
  await h.download();

  assert.equal(localPipe(PIPE_4), undefined, 'the record deleted from the office is gone from the device');
  assert.equal(localPipe(PIPE_3)?.endDepth, 18, 'its neighbour is untouched');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'the download queued nothing');

  h.server.pipe_records[1] = pipeRow(restored());
  await h.download();

  assert.equal(localPipe(PIPE_4)?.endDepth, 24, 'the restored record is back');
  assert.equal(localPipe(PIPE_4)?.pipeNumber, 4);
  assert.equal(DrillingStorage.getPipeRecords(BH).length, 2);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'and nothing is queued to go back up');
});

test('the device drops an event deleted from the office at its next download, and gets it back after a restore', async () => {
  const h = harness();
  h.server.drilling_events = [eventRow()];
  await h.download();
  assert.equal(localEvent(EVENT_1)?.title, 'Note');

  h.server.drilling_events = [eventRow(officeDeleted())];
  await h.download();

  assert.equal(localEvent(EVENT_1), undefined);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);

  h.server.drilling_events = [eventRow(restored())];
  await h.download();

  assert.equal(localEvent(EVENT_1)?.details.notes, 'as the server has it');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('a device that first signs in after the deletion never shows the record, and shows it once restored', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow(officeDeleted())];
  h.server.drilling_events = [eventRow(officeDeleted())];
  await h.download();

  assert.equal(localBorehole()?.name, 'BH-OFFICE-01');
  assert.deepEqual(DrillingStorage.getPipeRecords(BH), []);
  assert.deepEqual(DrillingStorage.getEvents(BH), []);

  h.server.pipe_records = [pipeRow(restored())];
  h.server.drilling_events = [eventRow(restored())];
  await h.download();

  assert.equal(DrillingStorage.getPipeRecords(BH).length, 1);
  assert.equal(DrillingStorage.getEvents(BH).length, 1);
});

test('deleting and restoring twice leaves one copy of the record on the device, not two', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow()];
  await h.download();

  for (const [gone, back] of [
    ['2026-12-13T09:30:00.000Z', '2026-12-13T10:15:00.000Z'],
    ['2026-12-13T11:00:00.000Z', '2026-12-13T11:30:00.000Z'],
  ]) {
    h.server.pipe_records = [pipeRow(officeDeleted(gone))];
    await h.download();
    assert.equal(localPipe(PIPE_4), undefined);
    h.server.pipe_records = [pipeRow(restored(back))];
    await h.download();
    assert.equal(DrillingStorage.getPipeRecords(BH).filter((p) => p.id === PIPE_4).length, 1);
  }
});

// --- an edit still queued on the device ----------------------------------------------

test('an edit of a pipe record still queued when the office deletes it is uploaded, not parked, and the record then leaves the device', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow()];
  await h.download();

  // The driller corrects the record with no signal: queued.
  DrillingStorage.savePipeRecord({ ...localPipe(PIPE_4)!, remarks: 'corrected on the phone' });
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true, 'the edit is queued');

  // Meanwhile the office deletes the record. The download brings the deletion.
  h.server.pipe_records = [pipeRow(officeDeleted())];
  await h.download();

  assert.equal(DrillingStorage.getParkedSyncCount(), 0, 'the download parks nothing');
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true, 'the edit is still waiting to be sent');

  // The edit is sent. The server takes it and keeps the record deleted
  // (criterion 11); its modified_at moves, as on every write.
  const sent = await h.uploadAll();
  assert.equal(sent.some((i) => i.entity === 'pipeRecord' && i.entityId === PIPE_4), true, 'the edit was sent');
  assert.equal(DrillingStorage.getParkedSyncCount(), 0, 'the edit is not parked');
  assert.equal(DrillingStorage.getPendingSyncCount(), 0, 'nothing is left queued');
  h.server.pipe_records = [
    pipeRow({ ...officeDeleted(), remarks: 'corrected on the phone', modified_at: T_REPLAYED }),
  ];

  await h.download();

  assert.equal(localPipe(PIPE_4), undefined, 'the record is gone from the device: the edit did not undo the deletion');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'and nothing was queued to put it back');
});

test('... and after a restore that record comes back with the edit the phone had sent', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow()];
  await h.download();
  DrillingStorage.savePipeRecord({ ...localPipe(PIPE_4)!, remarks: 'corrected on the phone' });
  h.server.pipe_records = [pipeRow(officeDeleted())];
  await h.download();
  await h.uploadAll();
  h.server.pipe_records = [
    pipeRow({ ...officeDeleted(), remarks: 'corrected on the phone', modified_at: T_REPLAYED }),
  ];
  await h.download();
  assert.equal(localPipe(PIPE_4), undefined);

  h.server.pipe_records = [pipeRow({ ...restored(), remarks: 'corrected on the phone' })];
  await h.download();

  assert.equal(localPipe(PIPE_4)?.remarks, 'corrected on the phone');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('an edit of an event still queued when the office deletes it is uploaded, not parked, and the event then leaves the device', async () => {
  const h = harness();
  h.server.drilling_events = [eventRow()];
  await h.download();

  DrillingStorage.saveEvent({ ...localEvent(EVENT_1)!, details: { notes: 'changed on the phone' } });
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true);

  h.server.drilling_events = [eventRow(officeDeleted())];
  await h.download();
  assert.equal(DrillingStorage.getParkedSyncCount(), 0);

  const sent = await h.uploadAll();
  assert.equal(sent.some((i) => i.entityId === EVENT_1), true, 'the edit was sent');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'neither queued nor parked');
  h.server.drilling_events = [
    eventRow({ ...officeDeleted(), details: { notes: 'changed on the phone' }, modified_at: T_REPLAYED }),
  ];

  await h.download();

  assert.equal(localEvent(EVENT_1), undefined, 'the edit did not undo the deletion');
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('the phone\'s own delete of a record the office already deleted is sent, not parked, and the record stays gone', async () => {
  const h = harness();
  h.server.pipe_records = [pipeRow()];
  await h.download();

  DrillingStorage.deletePipeRecord(BH, PIPE_4);
  assert.equal(localPipe(PIPE_4), undefined);
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true, 'the phone\'s delete is queued');

  h.server.pipe_records = [pipeRow(officeDeleted())];
  await h.download();
  await h.uploadAll();
  assert.equal(DrillingStorage.getParkedSyncCount(), 0, 'the delete is not parked');

  // Criterion 7: the office's deletion holds, reason and all.
  h.server.pipe_records = [pipeRow({ ...officeDeleted(), modified_at: T_REPLAYED })];
  await h.download();

  assert.equal(localPipe(PIPE_4), undefined);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});
