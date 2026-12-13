import assert from 'node:assert/strict';
import test from 'node:test';
import { DrillingStorage, getOutbox, resetOutbox } from './storage';
import { queuePhotoUpload } from './photoQueue';
import { PermanentSyncError, type OutboxItem } from './outbox';
import type { Borehole, DrillingEvent, PipeRecord, ShiftLog } from '../types';

/**
 * F-2 criterion 4 (RF-232, tester NEW-3; corrected 2026-12-12, RF-242):
 *
 *   "After Delete Current Project, the outbox holds no operation that would
 *    create or update that project or its pipes, events or photos; the badge
 *    count reflects that at once. A project that never reached the server
 *    leaves no upload queued. (... Delete Current Project is a device-only
 *    delete today and queues nothing for the server ... A deletion already
 *    queued for one of its pipes or events is kept too, since that record may
 *    be on the server.)"
 *
 * Negative cases first: another project's queued work, and queued deletions.
 */

const BH = '00000000-0000-4000-8000-0000000000a1';
const OTHER = '00000000-0000-4000-8000-0000000000a2';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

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

function shiftLog(over: Partial<ShiftLog> = {}): ShiftLog {
  return {
    id: id(21),
    boreholeId: BH,
    date: '2026-12-12',
    shiftName: 'Day Shift (06:00 - 18:00)',
    drillerName: 'Driller',
    ...over,
  } as ShiftLog;
}

const photo = (n: number) => ({
  id: id(n),
  fileName: `${id(n)}.jpg`,
  thumbName: `${id(n)}_thumb.jpg`,
  previewUrl: 'data:image/jpeg;base64,AA==',
  bytes: 3,
});

const all = (): OutboxItem[] => [...getOutbox().pending(), ...getOutbox().parked()];
const shape = (items: OutboxItem[]) => items.map((i) => `${i.op} ${i.entity} ${i.entityId}${i.parked ? ' parked' : ''}`).sort();

/** Does this operation create or update the project, or anything logged under it? */
function touches(item: OutboxItem, boreholeId: string, photoFiles: string[]): boolean {
  if (item.op === 'delete') return false;
  if (item.entity === 'borehole') return item.entityId === boreholeId;
  if (item.entity === 'photo') return photoFiles.includes((item.payload as { fileName: string }).fileName);
  return (item.payload as { boreholeId?: string }).boreholeId === boreholeId;
}

/** Two projects, each with a borehole, a pipe, an event with a photo and a shift log, all unsent. */
function twoProjects() {
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.saveShiftLog(shiftLog());

  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01', project: 'Keep me' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(2), boreholeId: OTHER }));
  queuePhotoUpload(photo(32));
  DrillingStorage.saveEvent(event({ id: id(12), boreholeId: OTHER, details: { notes: 'n', photoUrl: photo(32).fileName } }));
  DrillingStorage.saveShiftLog(shiftLog({ id: id(22), boreholeId: OTHER }));
}

// --- what it must not remove ---------------------------------------------------

test('deleting a project leaves another project\'s queued work exactly as it was', () => {
  harness();
  twoProjects();
  const others = () => all().filter((i) => touches(i, OTHER, [photo(32).fileName]));
  const before = JSON.parse(JSON.stringify(others())) as OutboxItem[];
  assert.equal(before.length, 5, 'precondition: borehole, pipe, event, photo and shift log of the other project are queued');

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(JSON.parse(JSON.stringify(others())), before);
});

test('deleting a project leaves another project\'s parked work parked', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01' }));
  DrillingStorage.savePipeRecord(pipe({ id: id(2), boreholeId: OTHER }));
  await getOutbox().drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  const parked = shape(getOutbox().parked());
  assert.equal(parked.length, 2, 'precondition: parked');
  DrillingStorage.saveBorehole(borehole());

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(getOutbox().parked()), parked);
  assert.equal(DrillingStorage.getPendingSyncCount(), 0);
});

test('a deletion already queued for one of the project\'s pipes is kept', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(async () => undefined, Date.now()); // the pipe reached the server
  DrillingStorage.deletePipeRecord(id(1));
  assert.equal(all().some((i) => i.op === 'delete' && i.entityId === id(1)), true, 'precondition');

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(
    shape(all().filter((i) => i.op === 'delete')),
    [`delete pipeRecord ${id(1)}`],
    'that record may be on the server'
  );
});

test('a deletion already queued for one of the project\'s events is kept', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.saveEvent(event());
  await getOutbox().drain(async () => undefined, Date.now());
  DrillingStorage.deleteEvent(id(11));

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(all().filter((i) => i.op === 'delete')), [`delete event ${id(11)}`]);
});

test('a parked deletion of one of the project\'s pipes is kept, still parked', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  await getOutbox().drain(async () => undefined, Date.now());
  DrillingStorage.deletePipeRecord(id(1));
  await getOutbox().drain(async (item) => {
    if (item.op === 'delete') throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(getOutbox().parked().length, 1, 'precondition: the deletion is parked');

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(getOutbox().parked()), [`delete pipeRecord ${id(1)} parked`]);
});

test('deleting a project queues nothing new for the server', () => {
  harness();
  twoProjects();
  const before = new Set(all().map((i) => i.id));

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(all().filter((i) => !before.has(i.id)), []);
});

test('deleting an id that is no project on this device removes no queued work', () => {
  harness();
  twoProjects();
  const before = shape(all());

  DrillingStorage.deleteBorehole('00000000-0000-4000-8000-00000000dead');
  DrillingStorage.deleteBorehole('');

  assert.deepEqual(shape(all()), before);
});

test('a photo upload that belongs to no record of the deleted project is kept', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  queuePhotoUpload(photo(39)); // not named by any event or pipe of this project

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(all()), [`upload photo ${id(39)}`]);
});

// --- what it must remove ---------------------------------------------------------

test('after deleting a project the outbox holds no operation that would create or update it, its pipes, events, shift logs or photos', () => {
  harness();
  twoProjects();
  const mine = () => all().filter((i) => touches(i, BH, [photo(31).fileName]));
  assert.equal(mine().length, 5, 'precondition: all five are queued');

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(mine()), []);
});

test('a project that never reached the server leaves no upload queued', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  DrillingStorage.savePipeRecord(pipe({ id: id(3), pipeNumber: 2, startDepth: 6, endDepth: 12 }));
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.saveShiftLog(shiftLog());
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true);

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(all()), []);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('parked uploads of the deleted project go too', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  DrillingStorage.savePipeRecord(pipe());
  DrillingStorage.saveEvent(event());
  await getOutbox().drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(DrillingStorage.getParkedSyncCount(), 3, 'precondition: parked');

  DrillingStorage.deleteBorehole(BH);

  assert.equal(DrillingStorage.getParkedSyncCount(), 0);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('the upload of a photo attached to one of the project\'s pipes goes too', () => {
  harness();
  DrillingStorage.saveBorehole(borehole());
  queuePhotoUpload(photo(33));
  DrillingStorage.savePipeRecord(pipe({ photoUrl: photo(33).fileName }));

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(shape(all()), []);
});

test('the badge count drops at once: listeners are told, and read the new count', () => {
  harness();
  twoProjects();
  const counts: number[] = [];
  const stop = getOutbox().subscribe(() => void counts.push(DrillingStorage.getUnsyncedCount()));
  const before = DrillingStorage.getUnsyncedCount();

  DrillingStorage.deleteBorehole(BH);
  stop();

  assert.equal(counts.length >= 1, true, 'the listeners were told');
  assert.equal(counts[0], before - 5, 'five operations of the deleted project are no longer counted');
  assert.equal(DrillingStorage.getUnsyncedCount(), before - 5);
});

test('the deletion survives a restart: a new queue read from the device does not hold the project\'s uploads', () => {
  harness();
  twoProjects();
  DrillingStorage.deleteBorehole(BH);

  resetOutbox();

  assert.deepEqual(shape(all().filter((i) => touches(i, BH, [photo(31).fileName]))), []);
  assert.equal(all().filter((i) => touches(i, OTHER, [photo(32).fileName])).length, 5);
});

// --- against an upload in flight -----------------------------------------------------

test('a project deleted while its photo is uploading: the photo does not come back into the queue when that upload fails', async () => {
  harness();
  DrillingStorage.saveBorehole(borehole({ id: OTHER, name: 'BH-KEEP-01' }));
  await getOutbox().drain(async () => undefined, Date.now());
  DrillingStorage.saveBorehole(borehole());
  await getOutbox().drain(async () => undefined, Date.now()); // the project itself is on the server
  queuePhotoUpload(photo(31));
  DrillingStorage.saveEvent(event({ details: { notes: 'n', photoUrl: photo(31).fileName } }));
  DrillingStorage.savePipeRecord(pipe({ id: id(2), boreholeId: OTHER }));

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const draining = getOutbox().drain(async (item) => {
    if (item.entity === 'photo') {
      await gate;
      throw new Error('network down');
    }
  }, Date.now());

  DrillingStorage.deleteBorehole(BH);
  release();
  await draining;

  assert.deepEqual(shape(all().filter((i) => touches(i, BH, [photo(31).fileName]))), []);
  resetOutbox();
  assert.deepEqual(shape(all().filter((i) => touches(i, BH, [photo(31).fileName]))), [], 'nor after a restart');
  assert.equal(DrillingStorage.getParkedSyncCount(), 0, 'and nothing of it was parked');
});

// --- the project itself still goes ------------------------------------------------

test('the project and everything logged under it are gone from the device, the other project is whole', () => {
  harness();
  twoProjects();

  DrillingStorage.deleteBorehole(BH);

  assert.deepEqual(DrillingStorage.getBoreholes().map((b) => b.id), [OTHER]);
  assert.equal(DrillingStorage.getPipeRecords(BH).length, 0);
  assert.equal(DrillingStorage.getEvents(BH).length, 0);
  assert.equal(DrillingStorage.getShiftLogs(BH).length, 0);
  assert.equal(DrillingStorage.getPipeRecords(OTHER).length, 1);
  assert.equal(DrillingStorage.getEvents(OTHER).length, 1);
  assert.equal(DrillingStorage.getShiftLogs(OTHER).length, 1);
});
