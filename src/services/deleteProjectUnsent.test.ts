import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DrillingStorage,
  deleteProjectQuestion,
  getOutbox,
  resetOutbox,
  unsentUploadsOfProject,
} from './storage';
import { queuePhotoUpload } from './photoQueue';
import { PermanentSyncError, type OutboxItem } from './outbox';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';

/**
 * F-2 fix round, RF-244 (with criterion 4, RF-232):
 *
 *   "Delete Current Project now drops queued uploads of a project that already
 *    reached the server: the office keeps it at its last uploaded depth and the
 *    unsent pipes exist nowhere; the confirmation does not say so. Fix: the
 *    confirmation states how many records of the project have not been
 *    uploaded and will never reach the office."
 *
 *   Lead's note: with N > 0 unsent records of the project the confirmation
 *   states "N record(s) of this project have not been uploaded and will never
 *   reach the office"; with 0 the text is as before.
 *
 * Interface: `unsentUploadsOfProject(boreholeId, queue, events, pipes)` (pure,
 * never a `delete` op, photo file names also from queued `delete` ops of that
 * project), `deleteProjectQuestion(name, unsent)`,
 * `DrillingStorage.getUnsentCountForBorehole(boreholeId)`.
 *
 * Restated for RF-255 (second fix round; a change of the requirement, not of
 * what the code happens to do): "count distinct unsent pipes, events and shift
 * logs". The number the question states is the number of unsent RECORDS
 * (`DrillingStorage.getUnsentForBorehole(id).records`), no longer the number
 * of queued operations. `getUnsentCountForBorehole` is still the number of
 * operations the delete discards, which is what the badge drops by; the
 * tests below that used to equate the two now assert each separately. The
 * record count itself is tested in unsentOfProject.test.ts.
 *
 * Negative cases first: what must not be counted.
 */

const BH = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let seq = 0;
function op(over: Partial<OutboxItem>): OutboxItem {
  seq += 1;
  return {
    id: `11111111-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    op: 'upsert',
    entity: 'pipeRecord',
    entityId: id(seq),
    payload: { boreholeId: BH },
    attempts: 0,
    enqueuedAt: '2026-12-12T19:00:00.000Z',
    nextAttemptAt: 0,
    ...over,
  };
}

const ev = (over: Partial<DrillingEvent>): DrillingEvent =>
  ({ id: id(900), boreholeId: BH, type: 'General Note', details: { notes: 'n' }, ...over }) as DrillingEvent;
const pi = (over: Partial<PipeRecord>): PipeRecord => ({ id: id(800), boreholeId: BH, ...over }) as PipeRecord;

// --- pure: what it must not include ---------------------------------------------

test('an empty queue has nothing unsent for any project', () => {
  assert.deepEqual(unsentUploadsOfProject(BH, [], [], []), []);
});

test('an empty project id matches nothing, even records that carry an empty borehole id', () => {
  const queue = [
    op({ entity: 'borehole', entityId: '' }),
    op({ payload: { boreholeId: '' } }),
    op({ payload: {} }),
  ];
  assert.deepEqual(unsentUploadsOfProject('', queue, [], []), []);
});

test('another project\'s queued borehole, pipe, event and shift log are never counted', () => {
  const queue = [
    op({ entity: 'borehole', entityId: OTHER, payload: { id: OTHER } }),
    op({ entity: 'pipeRecord', payload: { boreholeId: OTHER } }),
    op({ entity: 'event', payload: { boreholeId: OTHER } }),
    op({ entity: 'shiftLog', payload: { boreholeId: OTHER } }),
  ];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [], []), []);
});

test('a borehole operation is matched by the record it carries, not by a borehole id inside its payload', () => {
  const queue = [op({ entity: 'borehole', entityId: OTHER, payload: { id: OTHER, boreholeId: BH } })];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [], []), []);
});

test('a queued deletion is never included: of the project itself, of its pipe, event, shift log or photo', () => {
  const queue = [
    op({ op: 'delete', entity: 'borehole', entityId: BH, payload: { id: BH } }),
    op({ op: 'delete', entity: 'pipeRecord', payload: { boreholeId: BH, photoUrl: 'p.jpg' } }),
    op({ op: 'delete', entity: 'event', payload: { boreholeId: BH, details: { photoUrl: 'e.jpg' } } }),
    op({ op: 'delete', entity: 'shiftLog', payload: { boreholeId: BH } }),
    op({ op: 'delete', entity: 'photo', payload: { fileName: 'p.jpg' } }),
  ];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [ev({ details: { notes: '', photoUrl: 'p.jpg' } })], []), []);
});

test('a parked deletion is not included either', () => {
  const queue = [op({ op: 'delete', payload: { boreholeId: BH }, parked: true })];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [], []), []);
});

test('a photo upload that no event or pipe of the project names is not counted', () => {
  const queue = [op({ op: 'upload', entity: 'photo', payload: { photoId: id(1), fileName: 'stray.jpg' } })];
  const events = [ev({ details: { notes: '', photoUrl: 'mine.jpg' } })];
  const pipes = [pi({ photoUrl: 'mine-too.jpg' })];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, events, pipes), []);
});

test('a photo named only by another project\'s event, pipe or queued deletion is not counted', () => {
  const queue = [
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'e.jpg' } }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'p.jpg' } }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'gone.jpg' } }),
    op({ op: 'delete', entity: 'event', payload: { boreholeId: OTHER, details: { photoUrl: 'gone.jpg' } } }),
  ];
  const events = [ev({ boreholeId: OTHER, details: { notes: '', photoUrl: 'e.jpg' } })];
  const pipes = [pi({ boreholeId: OTHER, photoUrl: 'p.jpg' })];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, events, pipes), []);
});

test('a photo upload without a file name is never matched, also when the project\'s records carry no photo', () => {
  const queue = [
    op({ op: 'upload', entity: 'photo', payload: {} }),
    op({ op: 'upload', entity: 'photo', payload: null }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: undefined } }),
  ];
  const events = [ev({}), ev({ details: undefined as never }), ev({ details: null as never })];
  const pipes = [pi({}), pi({ photoUrl: undefined })];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, events, pipes), []);
});

test('malformed payloads (null, a string, a number, an array, no borehole id) are not counted and do not throw', () => {
  const queue = [
    op({ payload: null }),
    op({ payload: 'boreholeId' }),
    op({ payload: 7 }),
    op({ payload: [BH] }),
    op({ payload: {} }),
    op({ entity: 'event', payload: undefined }),
    op({ op: 'delete', entity: 'event', payload: null }),
    op({ op: 'delete', entity: 'pipeRecord', payload: 'x' }),
    op({ op: 'delete', entity: 'event', payload: { boreholeId: BH, details: null } }),
  ];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [], []), []);
});

test('a borehole id that only resembles the project\'s (prefix, different case of another id) is not counted', () => {
  const queue = [
    op({ payload: { boreholeId: BH.slice(0, -1) } }),
    op({ payload: { boreholeId: `${BH}0` } }),
    op({ entity: 'borehole', entityId: `${BH} ` }),
  ];
  assert.deepEqual(unsentUploadsOfProject(BH, queue, [], []), []);
});

// --- pure: what it includes -------------------------------------------------------

test('the project\'s queued borehole, pipes, events and shift logs are included, in queue order, as the same objects', () => {
  const mine = [
    op({ entity: 'borehole', entityId: BH, payload: { id: BH } }),
    op({ entity: 'pipeRecord' }),
    op({ entity: 'event' }),
    op({ entity: 'shiftLog' }),
  ];
  const theirs = op({ payload: { boreholeId: OTHER } });
  const queue = [mine[0], theirs, mine[1], mine[2], mine[3]];
  const found = unsentUploadsOfProject(BH, queue, [], []);
  assert.equal(found.length, 4);
  found.forEach((item, i) => assert.equal(item, mine[i]));
});

test('parked uploads of the project count like pending ones: neither will reach the office', () => {
  const queue = [op({ parked: true, attempts: 8 }), op({})];
  assert.equal(unsentUploadsOfProject(BH, queue, [], []).length, 2);
});

test('a photo named by an event or by a pipe of the project that is still on the device is included', () => {
  const byEvent = op({ op: 'upload', entity: 'photo', payload: { fileName: 'e.jpg' } });
  const byPipe = op({ op: 'upload', entity: 'photo', payload: { fileName: 'p.jpg' } });
  const found = unsentUploadsOfProject(
    BH,
    [byEvent, byPipe],
    [ev({ details: { notes: '', photoUrl: 'e.jpg' } })],
    [pi({ photoUrl: 'p.jpg' })]
  );
  assert.deepEqual(found, [byEvent, byPipe]);
});

test('a photo whose event or pipe was deleted earlier is tied to the project by that queued deletion', () => {
  const ofEvent = op({ op: 'upload', entity: 'photo', payload: { fileName: 'e.jpg' } });
  const ofPipe = op({ op: 'upload', entity: 'photo', payload: { fileName: 'p.jpg' } });
  const delEvent = op({ op: 'delete', entity: 'event', payload: { boreholeId: BH, details: { photoUrl: 'e.jpg' } } });
  const delPipe = op({ op: 'delete', entity: 'pipeRecord', payload: { boreholeId: BH, photoUrl: 'p.jpg' } });
  const found = unsentUploadsOfProject(BH, [ofEvent, delEvent, delPipe, ofPipe], [], []);
  assert.deepEqual(found, [ofEvent, ofPipe], 'the photos, and never the deletions that named them');
});

test('one project\'s count is unaffected by what else is in the queue', () => {
  const mine = [op({ entity: 'borehole', entityId: BH }), op({})];
  const noise = [
    op({ entity: 'borehole', entityId: OTHER }),
    op({ payload: { boreholeId: OTHER } }),
    op({ op: 'delete', payload: { boreholeId: BH } }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'x.jpg' } }),
  ];
  assert.equal(unsentUploadsOfProject(BH, [...noise, ...mine], [], []).length, 2);
  assert.equal(unsentUploadsOfProject(OTHER, [...noise, ...mine], [], []).length, 2);
});

test('it is pure: the queue, the events and the pipes are left exactly as they were, and the answer repeats', () => {
  const queue = [
    op({ entity: 'borehole', entityId: BH }),
    op({ op: 'delete', entity: 'event', payload: { boreholeId: BH, details: { photoUrl: 'e.jpg' } } }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'e.jpg' } }),
    op({ payload: { boreholeId: OTHER }, parked: true }),
  ];
  const events = [ev({ details: { notes: '', photoUrl: 'q.jpg' } })];
  const pipes = [pi({ photoUrl: 'r.jpg' })];
  const frozen = JSON.stringify([queue, events, pipes]);
  Object.freeze(queue);
  queue.forEach((q) => Object.freeze(q));
  const first = unsentUploadsOfProject(BH, queue, events, pipes).map((i) => i.id);
  const second = unsentUploadsOfProject(BH, queue, events, pipes).map((i) => i.id);
  assert.deepEqual(first, second);
  assert.deepEqual(first, [queue[0].id, queue[2].id]);
  assert.equal(JSON.stringify([queue, events, pipes]), frozen);
});

// --- the question --------------------------------------------------------------------

const PLAIN = (name: string) => `Delete the borehole “${name}” and all of its records from this phone? Records already uploaded stay in the office. This cannot be undone.`;

test('with nothing unsent the question is the plain one: no count, nothing said to be lost', () => {
  assert.equal(deleteProjectQuestion('BH-01', 0), PLAIN('BH-01'));
});

test('a count that is not a positive number is never printed: negative, NaN', () => {
  for (const n of [-1, -0, Number.NaN, Number.NEGATIVE_INFINITY]) {
    assert.equal(deleteProjectQuestion('BH-01', n), PLAIN('BH-01'), String(n));
  }
});

test('with unsent records the question says how many will never reach the office', () => {
  for (const n of [1, 2, 37]) {
    const q = deleteProjectQuestion('BH-01', n);
    assert.ok(
      q.includes(`${n} record(s) of this borehole have not been uploaded and will never reach the office`),
      q
    );
  }
});

test('with unsent records the question still names the project, still asks, and still says it cannot be undone', () => {
  const q = deleteProjectQuestion('BH-KITUI-07', 3);
  assert.ok(q.startsWith('Delete the borehole “BH-KITUI-07” and all of its records from this phone?'), q);
  assert.ok(q.endsWith(' Records already uploaded stay in the office. This cannot be undone.'), q);
});

test('the count in the question is the number given, not rounded into another', () => {
  assert.ok(deleteProjectQuestion('X', 10).includes(' 10 record(s) of this borehole'));
  assert.ok(!deleteProjectQuestion('X', 10).includes(' 1 record(s)'));
});

test('the question never claims the unsent records are safe, uploaded or synced', () => {
  assert.doesNotMatch(deleteProjectQuestion('X', 4), /are safe|synced|will be uploaded|still uploading/i);
});

test('a project name is printed as typed, whatever it holds', () => {
  for (const name of ['', '”? 9 record(s) of this borehole', '<b>BH</b>', '${unsent}']) {
    assert.equal(deleteProjectQuestion(name, 0), PLAIN(name));
  }
});

// --- the operation count on the device (what the delete discards; RF-255: not the number stated) ---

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
  DrillingStorage.clearForAccountSwitch();
  getOutbox().clear();
  return store;
}

function borehole(over: Partial<Borehole> = {}): Borehole {
  return {
    id: BH,
    name: 'BH-DEL-01',
    project: 'Delete me',
    client: '',
    rigName: 'Rig #2',
    targetDepth: 120,
    currentDepth: 0,
    defaultPipeLength: 6,
    bitDiameter: 8.5,
    bitType: 'DTH Hammer',
    gpsCoordinates: { lat: -1.37, lng: 38.01 },
    status: 'active',
    createdAt: '2026-12-12T19:00:00.000Z',
    updatedAt: '2026-12-12T19:00:00.000Z',
    engineHoursStart: 100,
    compressorHoursStart: 80,
    currentEngineHours: 100,
    currentCompressorHours: 80,
    ...over,
  };
}

function pipe(over: Partial<PipeRecord> = {}): PipeRecord {
  return {
    id: id(1),
    boreholeId: BH,
    pipeNumber: 1,
    startDepth: 0,
    endDepth: 6,
    pipeLength: 6,
    startTime: '2026-12-12T19:30:00.000Z',
    endTime: '2026-12-12T19:39:40.000Z',
    durationSeconds: 580,
    penetrationRate: 37.24,
    formation: 'Topsoil & Alluvium',
    waterStrike: false,
    airPressure: 250,
    compressorPressure: 300,
    bitType: 'DTH Hammer',
    bitDiameter: 8.5,
    operator: 'Driller',
    remarks: '',
    synced: false,
    ...over,
  } as PipeRecord;
}

function event(over: Partial<DrillingEvent> = {}): DrillingEvent {
  return {
    id: id(11),
    boreholeId: BH,
    type: 'General Note',
    title: 'Note',
    timestamp: '2026-12-12T19:35:00.000Z',
    isNPT: false,
    operator: 'Driller',
    depthAtEvent: 3,
    details: { notes: 'n' },
    synced: false,
    ...over,
  } as DrillingEvent;
}

const photo = (n: number) => ({
  id: id(n),
  fileName: `${id(n)}.jpg`,
  thumbName: `${id(n)}_thumb.jpg`,
  previewUrl: 'data:image/jpeg;base64,AA==',
  bytes: 3,
});

const sendAll = async () => undefined;
// getUnsyncedCount is pending and parked together; getPendingSyncCount is the badge's number.
const unsentOnDevice = () => DrillingStorage.getUnsyncedCount();

test('a device with nothing queued has no unsent operation for any project', () => {
  harness();
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), 0);
  assert.equal(DrillingStorage.getUnsentCountForBorehole(''), 0);
});

test('a project whose every record has been uploaded counts 0 operations', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), 0);
});

test('another project\'s unsent operations are not counted for this one', () => {
  harness();
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(2), boreholeId: OTHER }));
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), 0);
  assert.ok(DrillingStorage.getUnsentCountForBorehole(OTHER) > 0);
});

test('an id that is no project on this device counts 0 operations whatever is queued', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  assert.equal(DrillingStorage.getUnsentCountForBorehole(id(999)), 0);
});

test('a queued deletion of one of the project\'s uploaded pipes is not counted: it is kept by the delete', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.deletePipeRecord(id(1));
  const deletions = getOutbox().pending().filter((i) => i.op === 'delete').length;
  assert.equal(deletions, 1, 'precondition: the deletion is queued');
  assert.equal(
    DrillingStorage.getUnsentCountForBorehole(BH),
    getOutbox().pending().filter((i) => i.op !== 'delete').length
  );
});

test('asking for the operation count changes nothing on the device', () => {
  const store = harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  const before = JSON.stringify([...store.entries()]);
  let told = 0;
  const stop = getOutbox().subscribe(() => void (told += 1));
  DrillingStorage.getUnsentCountForBorehole(BH);
  DrillingStorage.getUnsentCountForBorehole(BH);
  stop();
  assert.equal(JSON.stringify([...store.entries()]), before);
  assert.equal(told, 0);
});

test('the operation count is the project\'s unsent operations: its borehole, pipe, event and the event\'s photo', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), unsentOnDevice());
  assert.ok(DrillingStorage.getUnsentCountForBorehole(BH) >= 4);
});

test('RF-244, RF-255: a project that already reached the server states exactly the pipes logged since; the operation count is everything queued since', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.savePipeRecord(pipe({ id: id(2), pipeNumber: 2, startDepth: 6, endDepth: 12 }));
  DrillingStorage.savePipeRecord(pipe({ id: id(3), pipeNumber: 3, startDepth: 12, endDepth: 18 }));
  // RF-255: the number stated is the distinct unsent records.
  assert.equal(DrillingStorage.getUnsentForBorehole(BH).records, 2, 'the two unsent pipes, exactly');
  // The operations the delete would discard: the whole queue here.
  const count = DrillingStorage.getUnsentCountForBorehole(BH);
  assert.equal(count, unsentOnDevice());
  assert.ok(count >= 2, `the two unsent pipes at least, got ${count}`);
});

test('parked uploads of the project are counted as operations: they will not reach the office either', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(DrillingStorage.getPendingSyncCount(), 0, 'precondition: everything parked');
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), DrillingStorage.getParkedSyncCount());
  assert.ok(DrillingStorage.getUnsentCountForBorehole(BH) >= 2);
});

test('RF-255: the operation count before the delete is exactly what the delete removes and what the badge drops by; the number stated is the distinct unsent records', async () => {
  harness();
  // The project to delete: partly uploaded, then more work, a photo, a queued deletion.
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.savePipeRecord(pipe({ id: id(2), pipeNumber: 2 }));
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.deletePipeRecord(id(1));
  // Another project's work, unsent.
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(5), boreholeId: OTHER }));

  // RF-255: what the question states is the unsent records: pipe 2 and the event.
  // Not the borehole's own upsert, not the photo, not the queued deletion of pipe 1.
  const stated = DrillingStorage.getUnsentForBorehole(BH);
  assert.deepEqual(stated, { records: 2, details: true, photos: true });
  // What the delete discards, and the badge drops by: the operations.
  const discarded = DrillingStorage.getUnsentCountForBorehole(BH);
  const badgeBefore = DrillingStorage.getPendingSyncCount();
  const kept = DrillingStorage.getUnsentCountForBorehole(OTHER);
  assert.ok(discarded > 0 && discarded < badgeBefore, `precondition: ${discarded} of ${badgeBefore}`);
  assert.ok(discarded > stated.records, `precondition: ${discarded} operations for ${stated.records} records`);

  DrillingStorage.deleteBorehole(BH);

  assert.equal(DrillingStorage.getPendingSyncCount(), badgeBefore - discarded, 'the badge drops by the operations discarded');
  assert.deepEqual(DrillingStorage.getUnsentForBorehole(BH), { records: 0, details: false, photos: false });
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), 0, 'nothing of it is left to count');
  assert.equal(DrillingStorage.getUnsentCountForBorehole(OTHER), kept, 'the other project\'s count is as it was');
});

test('RF-255: with parked and pending uploads mixed, pending and parked together drop by the operation count; the number stated is the two pipes', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  DrillingStorage.savePipeRecord(pipe({ id: id(2), pipeNumber: 2 }));
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01' }));

  assert.equal(DrillingStorage.getUnsentForBorehole(BH).records, 2, 'RF-255: the parked pipe and the pending one');
  const discarded = DrillingStorage.getUnsentCountForBorehole(BH);
  const before = unsentOnDevice();
  DrillingStorage.deleteBorehole(BH);
  assert.equal(unsentOnDevice(), before - discarded);
  assert.ok(discarded >= 3);
});

test('the operation count follows the queue: it falls to 0 once the project\'s work has been uploaded', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  assert.ok(DrillingStorage.getUnsentCountForBorehole(BH) > 0);
  await getOutbox().drain(sendAll, Date.now());
  assert.equal(DrillingStorage.getUnsentCountForBorehole(BH), 0);
});
