import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DrillingStorage,
  deleteProjectQuestion,
  getOutbox,
  resetOutbox,
  unsentOfProject,
  unsentUploadsOfProject,
  type UnsentOfProject,
} from './storage';
import { queuePhotoUpload } from './photoQueue';
import { PermanentSyncError, type OutboxItem } from './outbox';
import type { Borehole, DrillingEvent, PipeRecord, ShiftLog } from '../types';

/**
 * F-2 second fix round, RF-255 (REVIEW_FINDINGS):
 *
 *   "The unsent count in the Delete Current Project question counts outbox
 *    operations (the borehole's own upsert, photo uploads), not records.
 *    Fix: count distinct unsent pipes, events and shift logs; when only the
 *    project's own details or photos are unsent, say so without a number of
 *    records."
 *
 * Interface: `unsentOfProject(uploads): { records, details, photos }`,
 * `DrillingStorage.getUnsentForBorehole(boreholeId)`,
 * `deleteProjectQuestion(name, unsent: number | UnsentOfProject)`.
 *
 * The number stated is no longer the number of operations the delete discards
 * (that is `getUnsentCountForBorehole`, and what the badge drops by): the two
 * are asserted separately here.
 */

const BH = '00000000-0000-4000-8000-0000000000c1';
const OTHER = '00000000-0000-4000-8000-0000000000c2';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let seq = 0;
function op(over: Partial<OutboxItem>): OutboxItem {
  seq += 1;
  return {
    id: `22222222-0000-4000-8000-${String(seq).padStart(12, '0')}`,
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

const NOTHING: UnsentOfProject = { records: 0, details: false, photos: false };

// --- unsentOfProject: what is not a record ------------------------------------------------------

test('nothing unsent is no records, no details, no photos', () => {
  assert.deepEqual(unsentOfProject([]), NOTHING);
});

test('RF-255: the project\'s own upsert is not a record: it is the project\'s details', () => {
  assert.deepEqual(unsentOfProject([op({ entity: 'borehole', entityId: BH })]), {
    records: 0,
    details: true,
    photos: false,
  });
});

test('RF-255: a photo upload is not a record: it is photos, however many there are', () => {
  const uploads = [
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'a.jpg' } }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'b.jpg' } }),
  ];
  assert.deepEqual(unsentOfProject(uploads), { records: 0, details: false, photos: true });
});

test('RF-255: a queued deletion is never counted, of a pipe, an event, a shift log, the project or a photo', () => {
  const uploads = [
    op({ op: 'delete', entity: 'pipeRecord' }),
    op({ op: 'delete', entity: 'event' }),
    op({ op: 'delete', entity: 'shiftLog' }),
    op({ op: 'delete', entity: 'borehole', entityId: BH }),
    op({ op: 'delete', entity: 'photo' }),
  ];
  assert.deepEqual(unsentOfProject(uploads), NOTHING);
});

// --- unsentOfProject: what is a record ------------------------------------------------------------

test('RF-255: each unsent pipe, event and shift log is one record', () => {
  const uploads = [op({ entity: 'pipeRecord' }), op({ entity: 'event' }), op({ entity: 'shiftLog' })];
  assert.deepEqual(unsentOfProject(uploads), { records: 3, details: false, photos: false });
});

test('RF-255: a record with a parked operation and one queued since is one record, not two', () => {
  const pipe = id(7001);
  const uploads = [
    op({ entity: 'pipeRecord', entityId: pipe, parked: true, attempts: 8 }),
    op({ entity: 'pipeRecord', entityId: pipe }),
  ];
  assert.equal(unsentOfProject(uploads).records, 1);
});

test('RF-255: a record counts once however many operations it has, and others are still counted', () => {
  const pipe = id(7002);
  const uploads = [
    op({ entity: 'pipeRecord', entityId: pipe, parked: true }),
    op({ entity: 'pipeRecord', entityId: pipe, parked: true }),
    op({ entity: 'pipeRecord', entityId: pipe }),
    op({ entity: 'pipeRecord' }),
    op({ entity: 'event' }),
  ];
  assert.equal(unsentOfProject(uploads).records, 3);
});

test('RF-255: a pipe and an event that happen to share an id are two records', () => {
  const same = id(7003);
  const uploads = [op({ entity: 'pipeRecord', entityId: same }), op({ entity: 'event', entityId: same })];
  assert.equal(unsentOfProject(uploads).records, 2);
});

test('RF-255: parked records count like pending ones', () => {
  const uploads = [op({ parked: true }), op({ entity: 'event', parked: true }), op({})];
  assert.equal(unsentOfProject(uploads).records, 3);
});

test('RF-255: records, details and photos together: the number is of records only', () => {
  const uploads = [
    op({ entity: 'borehole', entityId: BH }),
    op({ entity: 'pipeRecord' }),
    op({ entity: 'pipeRecord' }),
    op({ entity: 'event' }),
    op({ op: 'upload', entity: 'photo', payload: { fileName: 'a.jpg' } }),
    op({ op: 'delete', entity: 'pipeRecord' }),
  ];
  assert.deepEqual(unsentOfProject(uploads), { records: 3, details: true, photos: true });
  assert.equal(uploads.filter((u) => u.op !== 'delete').length, 5, 'five operations, three records');
});

test('unsentOfProject is pure: its argument is left as it was and the answer repeats', () => {
  const uploads = [op({ entity: 'borehole', entityId: BH }), op({}), op({ op: 'upload', entity: 'photo' })];
  const frozen = JSON.stringify(uploads);
  Object.freeze(uploads);
  uploads.forEach((u) => Object.freeze(u));
  assert.deepEqual(unsentOfProject(uploads), unsentOfProject(uploads));
  assert.equal(JSON.stringify(uploads), frozen);
});

test('unsentOfProject does not throw on a payload that is null, a string or missing', () => {
  const uploads = [op({ payload: null }), op({ payload: 'x' }), op({ entity: 'event', payload: undefined })];
  assert.equal(unsentOfProject(uploads).records, 3);
});

test('RF-255: counted from what unsentUploadsOfProject returns, another project\'s records never enter the number', () => {
  const queue = [
    op({ entity: 'borehole', entityId: BH }),
    op({ entity: 'pipeRecord', payload: { boreholeId: BH } }),
    op({ entity: 'borehole', entityId: OTHER }),
    op({ entity: 'pipeRecord', payload: { boreholeId: OTHER } }),
    op({ entity: 'event', payload: { boreholeId: OTHER } }),
    op({ entity: 'shiftLog', payload: { boreholeId: OTHER } }),
  ];
  assert.deepEqual(unsentOfProject(unsentUploadsOfProject(BH, queue, [], [])), { records: 1, details: true, photos: false });
  assert.deepEqual(unsentOfProject(unsentUploadsOfProject(OTHER, queue, [], [])), {
    records: 3,
    details: true,
    photos: false,
  });
});

// --- the question ------------------------------------------------------------------------------------

const PLAIN = (name: string) => `Delete the borehole “${name}” and all of its records from this phone? Records already uploaded stay in the office. This cannot be undone.`;
const WITH = (name: string, lost: string) =>
  `Delete the borehole “${name}” and all of its records from this phone? ${lost} Records already uploaded stay in the office. This cannot be undone.`;
const DETAILS_AND_PHOTOS = 'Changes to this borehole and photos that have not been uploaded will never reach the office.';
const DETAILS = 'Changes to this borehole that have not been uploaded will never reach the office.';
const PHOTOS = 'Photos of this borehole that have not been uploaded will never reach the office.';

test('RF-255: nothing unsent, given as an object, asks the plain question', () => {
  assert.equal(deleteProjectQuestion('BH-01', NOTHING), PLAIN('BH-01'));
});

test('RF-255: only the project\'s own details unsent: the details sentence, and no number', () => {
  const q = deleteProjectQuestion('BH-01', { records: 0, details: true, photos: false });
  assert.equal(q, WITH('BH-01', DETAILS));
  assert.doesNotMatch(q, /\d+ record\(s\)/);
  assert.doesNotMatch(q.replace('BH-01', ''), /\d/, 'no number of anything');
  assert.doesNotMatch(q, /photo/i);
});

test('RF-255: only photos unsent: the photos sentence, and no number', () => {
  const q = deleteProjectQuestion('BH-01', { records: 0, details: false, photos: true });
  assert.equal(q, WITH('BH-01', PHOTOS));
  assert.doesNotMatch(q.replace('BH-01', ''), /\d/);
  assert.doesNotMatch(q, /Changes to this borehole/);
});

test('RF-255: details and photos unsent, no record: the sentence naming both, and no number', () => {
  const q = deleteProjectQuestion('BH-01', { records: 0, details: true, photos: true });
  assert.equal(q, WITH('BH-01', DETAILS_AND_PHOTOS));
  assert.doesNotMatch(q.replace('BH-01', ''), /\d/);
});

test('RF-255: with unsent records the question states their number, whatever else is unsent', () => {
  for (const [details, photos] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ] as const) {
    for (const records of [1, 2, 37]) {
      const q = deleteProjectQuestion('BH-01', { records, details, photos });
      assert.equal(
        q,
        WITH('BH-01', `${records} record(s) of this borehole have not been uploaded and will never reach the office.`),
        `${records} ${details} ${photos}`
      );
    }
  }
});

test('RF-255: a number and an object saying the same ask the same question', () => {
  for (const n of [0, 1, 5]) {
    assert.equal(
      deleteProjectQuestion('BH-01', n),
      deleteProjectQuestion('BH-01', { records: n, details: false, photos: false })
    );
  }
});

test('RF-255: a plain number is a number of records: it never produces the details or photos sentence', () => {
  for (const n of [0, 1, 4]) {
    const q = deleteProjectQuestion('BH-01', n);
    assert.doesNotMatch(q, /Changes to this borehole|Photos of this borehole/);
  }
});

test('RF-255: a record count that is not a positive number is never printed, also in an object: the details and photos still are said', () => {
  for (const records of [-1, Number.NaN, Number.NEGATIVE_INFINITY]) {
    assert.equal(deleteProjectQuestion('BH-01', { records, details: false, photos: false }), PLAIN('BH-01'), String(records));
    assert.equal(
      deleteProjectQuestion('BH-01', { records, details: true, photos: false }),
      WITH('BH-01', DETAILS),
      String(records)
    );
  }
});

test('RF-255: every form of the question names the project, asks, and ends on "This cannot be undone."', () => {
  const forms: (number | UnsentOfProject)[] = [
    0,
    3,
    { records: 0, details: true, photos: false },
    { records: 0, details: false, photos: true },
    { records: 0, details: true, photos: true },
    { records: 2, details: true, photos: true },
  ];
  for (const unsent of forms) {
    const q = deleteProjectQuestion('BH-KITUI-07', unsent);
    assert.ok(q.startsWith('Delete the borehole “BH-KITUI-07” and all of its records from this phone?'), q);
    assert.ok(q.endsWith(' Records already uploaded stay in the office. This cannot be undone.'), q);
    assert.doesNotMatch(q, /are safe|synced|will be uploaded|still uploading/i);
  }
});

test('RF-255: whenever anything is unsent the question says it will never reach the office', () => {
  for (const unsent of [
    { records: 1, details: false, photos: false },
    { records: 0, details: true, photos: false },
    { records: 0, details: false, photos: true },
    { records: 0, details: true, photos: true },
  ]) {
    assert.match(deleteProjectQuestion('X', unsent), /have not been uploaded.* will never reach the office\./);
  }
});

// --- on the device -----------------------------------------------------------------------------------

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
    name: 'BH-DEL-02',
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

const shiftLog = (over: Partial<ShiftLog> = {}): ShiftLog =>
  ({
    id: id(21),
    boreholeId: BH,
    date: '2026-12-12',
    shiftName: 'Day',
    drillerName: 'Driller',
    supervisorName: 'Supervisor',
    startDepth: 0,
    endDepth: 6,
    metersDrilledToday: 6,
    productiveHours: 5,
    nonProductiveHours: 1,
    fuelUsedLiters: 40,
    notes: '',
    ...over,
  }) as ShiftLog;

const photo = (n: number) => ({
  id: id(n),
  fileName: `${id(n)}.jpg`,
  thumbName: `${id(n)}_thumb.jpg`,
  previewUrl: 'data:image/jpeg;base64,AA==',
  bytes: 3,
});

const sendAll = async () => undefined;
const stated = (boreholeId: string = BH) => DrillingStorage.getUnsentForBorehole(boreholeId);
const operations = (boreholeId: string = BH) => DrillingStorage.getUnsentCountForBorehole(boreholeId);

test('RF-255: a device with nothing queued has nothing unsent for any project, also for an empty or unknown id', () => {
  harness();
  assert.deepEqual(stated(BH), NOTHING);
  assert.deepEqual(stated(''), NOTHING);
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  assert.deepEqual(stated(id(999)), NOTHING);
  assert.deepEqual(stated(''), NOTHING);
});

test('RF-255: a project whose every record has been uploaded has nothing unsent', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  assert.deepEqual(stated(), NOTHING);
});

test('RF-255: one unsent pipe on an uploaded project is 1 record, although more than one operation is queued for it', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.savePipeRecord(pipe({ id: id(2), pipeNumber: 2, startDepth: 6, endDepth: 12 }));

  assert.equal(stated().records, 1);
  const pipesQueued = getOutbox().pending().filter((i) => i.entity === 'pipeRecord').length;
  assert.equal(pipesQueued, 1, 'precondition: exactly one pipe is queued');
  assert.equal(operations(), getOutbox().pending().length, 'the operation count is the whole queue');
  assert.ok(
    deleteProjectQuestion('BH-DEL-02', stated()).includes(' 1 record(s) of this borehole have not been uploaded'),
    deleteProjectQuestion('BH-DEL-02', stated())
  );
});

test('RF-255: a new project with one pipe states 1 record, not 2: its own upsert is not a record', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  assert.deepEqual(stated(), { records: 1, details: true, photos: false });
  assert.equal(operations(), 2, 'two operations: the borehole and the pipe');
});

test('RF-255: a project with only its own details unsent states no record, and the question is the details sentence', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.saveBorehole(borehole({ client: 'County', updatedAt: '2026-12-12T20:00:00.000Z' }));

  assert.deepEqual(stated(), { records: 0, details: true, photos: false });
  assert.equal(operations(), 1, 'one operation is still discarded with the project');
  assert.equal(deleteProjectQuestion('BH-DEL-02', stated()), WITH('BH-DEL-02', DETAILS));
});

test('RF-255: a brand-new project with no record at all states no record: only its details are unsent', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  assert.deepEqual(stated(), { records: 0, details: true, photos: false });
});

test('RF-255: a pipe, an event and a shift log unsent are 3 records; the event\'s photo and the project\'s upsert add none', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.saveShiftLog(shiftLog());
  assert.deepEqual(stated(), { records: 3, details: true, photos: true });
  assert.ok(operations() >= 5, `operations: ${operations()}`);
});

test('RF-255: only a photo of an uploaded event still waiting: photos, no record, and the photos sentence', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  // Everything but the photo gets through.
  await getOutbox().drain(async (item) => {
    if (item.entity === 'photo') throw new Error('too slow a link for a photo');
  }, Date.now());
  assert.deepEqual(stated(), { records: 0, details: false, photos: true });
  assert.equal(deleteProjectQuestion('BH-DEL-02', stated()), WITH('BH-DEL-02', PHOTOS));
});

// Restated for RF-258. This test used to require a parked and a pending operation
// for the one pipe as its precondition: the state RF-258 forbids ("there is never
// more than one upsert in the queue for one (entity type, record id), parked or
// live"). The record count it protects (RF-255) is unchanged: one pipe is one record.
test('RF-258: a pipe parked and then corrected is one operation and one record (RF-255)', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(async (item) => {
    if (item.entity === 'pipeRecord') throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(getOutbox().parked().length, 1, 'precondition: the pipe is parked');
  assert.equal(stated().records, 1, 'precondition: parked, it is one record');

  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite' }));

  const forPipe = [...getOutbox().pending(), ...getOutbox().parked()].filter((i) => i.entityId === id(1));
  assert.equal(forPipe.length, 1, 'RF-258: one operation for the one pipe');
  assert.equal(forPipe[0].op, 'upsert');
  assert.equal((forPipe[0].payload as { formation: string }).formation, 'Granite', 'carrying the correction');
  assert.notEqual(forPipe[0].parked, true, 'and live: the correction is new work');
  assert.equal(stated().records, 1);
  // Saving a pipe queues its borehole ahead of it, so the project has two operations: one per record.
  assert.equal(operations(), 2, 'the borehole and the pipe, one operation each');
});

test('RF-255: a queued deletion of an uploaded pipe is not an unsent record', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.deletePipeRecord(id(1));
  assert.equal(getOutbox().pending().filter((i) => i.op === 'delete').length, 1, 'precondition');
  assert.equal(stated().records, 0);
});

test('RF-255: another project\'s unsent records are not stated for this one', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-02' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(2), boreholeId: OTHER }));
  DrillingStorage.saveEvent(event({ id: id(12), boreholeId: OTHER }));
  assert.equal(stated(BH).records, 0);
  assert.equal(stated(OTHER).records, 2);
});

test('RF-255: asking changes nothing on the device and tells nobody', () => {
  const store = harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  const before = JSON.stringify([...store.entries()]);
  let told = 0;
  const stop = getOutbox().subscribe(() => void (told += 1));
  stated();
  stated();
  stop();
  assert.equal(JSON.stringify([...store.entries()]), before);
  assert.equal(told, 0);
});

test('RF-255: the number stated is the records; the badge drops by the operations discarded; the two differ and both hold', async () => {
  harness();
  // The project to delete: uploaded, then two pipes, an event with a photo, a changed
  // borehole, and a queued deletion of an uploaded pipe.
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(sendAll, Date.now());
  DrillingStorage.savePipeRecord(pipe({ id: id(2), pipeNumber: 2, startDepth: 6, endDepth: 12 }));
  DrillingStorage.savePipeRecord(pipe({ id: id(3), pipeNumber: 3, startDepth: 12, endDepth: 18 }));
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.deletePipeRecord(id(1));
  // Another project's work, unsent.
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-02' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(5), boreholeId: OTHER }));

  const said = stated();
  const discarded = operations();
  const badgeBefore = DrillingStorage.getPendingSyncCount();
  const otherBefore = [stated(OTHER), operations(OTHER)];
  assert.deepEqual(said, { records: 3, details: true, photos: true }, 'two pipes and the event');
  assert.ok(discarded > said.records, `operations ${discarded} include the borehole and the photo`);
  assert.ok(discarded < badgeBefore, 'precondition: the other project and the deletion stay');

  DrillingStorage.deleteBorehole(BH);

  assert.equal(DrillingStorage.getPendingSyncCount(), badgeBefore - discarded, 'the badge drops by the operations discarded');
  assert.notEqual(DrillingStorage.getPendingSyncCount(), badgeBefore - said.records, 'which is not the number stated');
  assert.deepEqual(stated(), NOTHING, 'nothing of it is left unsent');
  assert.deepEqual([stated(OTHER), operations(OTHER)], otherBefore, 'the other project is as it was');
});

test('RF-255: once the project\'s work is uploaded nothing is stated any more', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  assert.equal(stated().records, 1);
  await getOutbox().drain(sendAll, Date.now());
  assert.deepEqual(stated(), NOTHING);
});
