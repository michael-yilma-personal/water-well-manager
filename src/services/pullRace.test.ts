import assert from 'node:assert/strict';
import test from 'node:test';
import { DrillingStorage, getOutbox, resetOutbox, type RemoteSnapshot } from './storage';
import { createPullRunner, type PullResult } from './pullTransport';
import type { OutboxItem } from './outbox';
import type { Borehole, DrillingEvent, PipeRecord } from '../types';

/**
 * F-2 criterion 1 (RF-234, tester NEW-6): a download never puts an older copy
 * over newer work on the device.
 *
 *   "A record this device changed after the download's request was sent,
 *    whether that change is still queued or was uploaded while the download
 *    was in flight, keeps the device's copy; the server's newer copy arrives
 *    with a later download."
 *
 * The tester's case: the borehole went 24 -> 30 m on the phone, the upsert was
 * queued, a download's request went out, the upsert was sent, and then the
 * download came back with the row as the server had it when it was asked
 * (24 m). The outbox was empty by then, so nothing protected the 30.
 *
 * These tests assert outcomes only. They drive the real outbox, the real
 * storage and the real pull runner, wired exactly as the app wires them
 * (pull, readWatermark, writeWatermark, merge), with a pull whose answer is
 * handed over by the test at the moment it chooses.
 */

const BH = '00000000-0000-4000-8000-0000000000a1';
const BH_OTHER = '00000000-0000-4000-8000-0000000000a2';
const PIPE_4 = '00000000-0000-4000-8000-0000000000f4';
const PIPE_5 = '00000000-0000-4000-8000-0000000000f5';
const PIPE_OTHER = '00000000-0000-4000-8000-0000000000f9';
const EVENT_1 = '00000000-0000-4000-8000-0000000000e1';

const T_OLD = '2026-12-12T19:39:43.000Z'; // the copy the server had when asked
const T_NEW = '2026-12-12T19:41:04.000Z'; // the device's newer work
const T_LATER = '2026-12-12T19:55:00.000Z'; // a still later change on the server

function borehole(over: Partial<Borehole> = {}): Borehole {
  return {
    id: BH,
    name: 'BH-RACE-01',
    project: 'Race',
    client: 'County',
    rigName: 'Rig #2',
    targetDepth: 120,
    currentDepth: 24,
    defaultPipeLength: 6,
    bitDiameter: 8.5,
    bitType: 'DTH Hammer',
    gpsCoordinates: { lat: -1.37, lng: 38.01 },
    status: 'active',
    createdAt: '2026-12-12T19:00:00.000Z',
    updatedAt: T_OLD,
    engineHoursStart: 100,
    compressorHoursStart: 80,
    currentEngineHours: 100,
    currentCompressorHours: 80,
    ...over,
  };
}

function pipe(over: Partial<PipeRecord> = {}): PipeRecord {
  return {
    id: PIPE_4,
    boreholeId: BH,
    pipeNumber: 4,
    startDepth: 18,
    endDepth: 24,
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
    gpsCoordinates: { lat: -1.37, lng: 38.01 },
    remarks: '',
    synced: true,
    ...over,
  };
}

function event(over: Partial<DrillingEvent> = {}): DrillingEvent {
  return {
    id: EVENT_1,
    boreholeId: BH,
    type: 'General Note',
    title: 'Note',
    timestamp: '2026-12-12T19:35:00.000Z',
    isNPT: false,
    operator: 'Driller',
    depthAtEvent: 20,
    details: { notes: 'as the server has it' },
    synced: true,
    ...over,
  };
}

function snapshot(over: Partial<RemoteSnapshot> = {}): RemoteSnapshot {
  return { boreholes: [], pipeRecords: [], events: [], shiftLogs: [], deletedIds: [], ...over };
}

/** Let every already-queued microtask and immediate run. No wall clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

interface Request {
  since: string | null;
  answer: (result: PullResult | null) => void;
  fail: (error: Error) => void;
}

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

  const requests: Request[] = [];
  const runner = createPullRunner({
    pull: (since) =>
      new Promise<PullResult | null>((answer, fail) => {
        requests.push({ since, answer, fail });
      }),
    readWatermark: () => DrillingStorage.getPullWatermark(),
    writeWatermark: (w) => DrillingStorage.setPullWatermark(w),
    merge: (s) => DrillingStorage.mergeRemote(s),
  });

  /** Start a download and wait until its request has gone out. */
  async function requestPull() {
    const before = requests.length;
    const done = runner();
    // A rejection is looked at by the test that expects it, not here.
    done.catch(() => undefined);
    await settle();
    assert.equal(requests.length, before + 1, 'the download request went out');
    return { request: requests[before], done };
  }

  /** The server answers the request; wait until the device has dealt with it. */
  async function answer(pull: { request: Request; done: Promise<boolean> }, s: RemoteSnapshot, watermark: string) {
    pull.request.answer({ snapshot: s, watermark });
    await pull.done;
    await settle();
  }

  /** A whole download, start to finish, nothing happening in between. */
  async function pullNow(s: RemoteSnapshot, watermark: string) {
    await answer(await requestPull(), s, watermark);
  }

  /** Upload everything queued; the server accepts all of it. */
  async function uploadAll(): Promise<OutboxItem[]> {
    const sent: OutboxItem[] = [];
    await getOutbox().drain(async (item) => void sent.push(item), Date.now());
    assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'the outbox is drained');
    return sent;
  }

  return { requests, runner, requestPull, answer, pullNow, uploadAll };
}

const localBorehole = (id: string = BH) => DrillingStorage.getBoreholes().find((b) => b.id === id);
const localPipe = (id: string) => DrillingStorage.getPipeRecords(BH).find((p) => p.id === id);
const localEvent = (id: string) => DrillingStorage.getEvents(BH).find((e) => e.id === id);

// --- (a) queued before the request, uploaded while the download is in flight --

test('the tester\'s case: depth 30 queued, download requested, upsert sent, download answers with depth 24: the device still has 30', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);
  assert.equal(localBorehole()?.currentDepth, 24);

  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true, 'the upsert is queued');

  const pull = await h.requestPull();
  const sent = await h.uploadAll();
  assert.equal(sent.some((i) => i.entity === 'borehole' && i.entityId === BH), true, 'the upsert was sent');

  // The server answers with the row as it was when the request arrived.
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30, 'the older server copy must not replace the device\'s newer work');
});

test('(a) a pipe corrected and queued before the request, uploaded in flight, keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite', remarks: 'corrected on the phone' }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  assert.equal(localPipe(PIPE_4)?.formation, 'Granite');
  assert.equal(localPipe(PIPE_4)?.remarks, 'corrected on the phone');
});

test('(a) an event changed and queued before the request, uploaded in flight, keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], events: [event()] }), T_OLD);

  DrillingStorage.saveEvent(event({ details: { notes: 'changed on the phone' } }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], events: [event()] }), T_OLD);

  assert.equal(localEvent(EVENT_1)?.details.notes, 'changed on the phone');
});

// --- (b) changed, queued and uploaded entirely while the download is in flight

test('(b) a borehole changed, queued and uploaded while the download is in flight keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30);
});

test('(b) a pipe ended and uploaded while the download is in flight: the pipe and the depth it reached both stay', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })], pipeRecords: [pipe()] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.savePipeRecord(
    pipe({ id: PIPE_5, pipeNumber: 5, startDepth: 24, endDepth: 30, endTime: T_NEW, synced: false })
  );
  assert.equal(localBorehole()?.currentDepth, 30, 'precondition: ending the pipe moved the borehole to 30');
  await h.uploadAll();

  // The server was asked before pipe 5 existed: 24 m and four pipes' worth.
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24 })], pipeRecords: [pipe()] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30, 'the next pipe would otherwise start at 24 and overlap');
  assert.equal(localPipe(PIPE_5)?.endDepth, 30);
  assert.equal(localPipe(PIPE_4)?.endDepth, 24);
});

test('(b) a pipe corrected and uploaded while the download is in flight keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite' }));
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  assert.equal(localPipe(PIPE_4)?.formation, 'Granite');
});

test('(b) an event changed and uploaded while the download is in flight keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], events: [event()] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.saveEvent(event({ details: { notes: 'changed on the phone' } }));
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], events: [event()] }), T_OLD);

  assert.equal(localEvent(EVENT_1)?.details.notes, 'changed on the phone');
});

test('(b) a pipe deleted and the deletion uploaded while the download is in flight does not come back', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.deletePipeRecord(PIPE_4);
  assert.equal(localPipe(PIPE_4), undefined, 'precondition: the pipe is gone from the device');
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  assert.equal(localPipe(PIPE_4), undefined, 'the server\'s older, still live copy must not bring it back');
});

// --- (c) still queued when the download answers (guard: passes before F-2) ----

test('(c) a record still queued when the download answers keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30);
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true, 'and it is still waiting to upload');
});

test('(c) a record queued while the download is in flight and not yet sent keeps the device\'s copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  const pull = await h.requestPull();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30);
  assert.equal(DrillingStorage.getPendingSyncCount() > 0, true);
});

test('(c) an upload that failed while the download was in flight leaves the record queued and the device\'s copy in place', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await getOutbox().drain(async () => {
    throw new Error('network down');
  }, Date.now());
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(localBorehole()?.currentDepth, 30);
  assert.equal(DrillingStorage.getUnsyncedCount() > 0, true, 'nothing was dropped from the outbox');
});

// --- (d) a record this device did not touch takes the server's copy -----------

test('(d) in the same download, a record this device did not touch takes the server\'s copy', async () => {
  const h = harness();
  await h.pullNow(
    snapshot({
      boreholes: [borehole(), borehole({ id: BH_OTHER, name: 'BH-OTHER', currentDepth: 12, updatedAt: T_OLD })],
      pipeRecords: [pipe(), pipe({ id: PIPE_OTHER, boreholeId: BH_OTHER, formation: 'Clay' })],
    }),
    T_OLD
  );

  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(
    pull,
    snapshot({
      boreholes: [
        borehole({ currentDepth: 24, updatedAt: T_OLD }),
        borehole({ id: BH_OTHER, name: 'BH-OTHER', currentDepth: 18, status: 'completed', updatedAt: T_NEW }),
      ],
      pipeRecords: [pipe({ id: PIPE_OTHER, boreholeId: BH_OTHER, formation: 'Corrected by the office' })],
    }),
    T_NEW
  );

  assert.equal(localBorehole(BH)?.currentDepth, 30, 'the touched record keeps the device\'s copy');
  assert.equal(localBorehole(BH_OTHER)?.currentDepth, 18, 'the untouched one takes the server\'s');
  assert.equal(localBorehole(BH_OTHER)?.status, 'completed');
  const other = DrillingStorage.getPipeRecords(BH_OTHER).find((p) => p.id === PIPE_OTHER);
  assert.equal(other?.formation, 'Corrected by the office');
});

test('(d) an untouched record takes the server\'s copy even when its updatedAt has not moved', async () => {
  // The protection is for work done on this device, not a comparison of
  // timestamps: a change made elsewhere that left updatedAt alone still lands.
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ status: 'active', updatedAt: T_OLD })] }), T_OLD);

  await h.pullNow(snapshot({ boreholes: [borehole({ status: 'suspended', updatedAt: T_OLD })] }), T_NEW);

  assert.equal(localBorehole()?.status, 'suspended');
});

test('(d) a record uploaded before the download was requested takes the server\'s copy from that download', async () => {
  // Having been edited here once does not shield a record for ever.
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);

  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite' }));
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.uploadAll();

  await h.pullNow(
    snapshot({
      boreholes: [borehole({ currentDepth: 30, status: 'completed', updatedAt: T_LATER })],
      pipeRecords: [pipe({ formation: 'Corrected by the office', editedAt: T_LATER })],
    }),
    T_LATER
  );

  assert.equal(localBorehole()?.status, 'completed');
  assert.equal(localPipe(PIPE_4)?.formation, 'Corrected by the office');
});

test('(d) a record deleted upstream that this device did not touch still disappears while another upload is in flight', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()], events: [event()] }), T_OLD);

  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24 })], deletedIds: [EVENT_1] }), T_NEW);

  assert.equal(localEvent(EVENT_1), undefined);
  assert.equal(localBorehole()?.currentDepth, 30);
});

// --- (e) the server's newer copy arrives with a later download ----------------

test('(e) after the race, a later download with the server\'s newer copy is applied', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);
  assert.equal(localBorehole()?.currentDepth, 30);

  await h.pullNow(
    snapshot({ boreholes: [borehole({ currentDepth: 36, status: 'completed', updatedAt: T_LATER })] }),
    T_LATER
  );

  assert.equal(localBorehole()?.currentDepth, 36);
  assert.equal(localBorehole()?.status, 'completed');
});

test('(e) after the race on a pipe, a later download with the office\'s correction is applied', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);
  const pull = await h.requestPull();
  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite' }));
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);
  assert.equal(localPipe(PIPE_4)?.formation, 'Granite');

  await h.pullNow(
    snapshot({ pipeRecords: [pipe({ formation: 'Corrected by the office', editedAt: T_LATER })] }),
    T_LATER
  );

  assert.equal(localPipe(PIPE_4)?.formation, 'Corrected by the office');
});

test('(e) the later download is asked from a point no later than what the raced download returned', async () => {
  // "The server's newer copy arrives with a later download": the watermark
  // must not have moved past rows the device declined to take.
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  const next = await h.requestPull();

  assert.notEqual(next.request.since, null, 'not a full download either');
  assert.equal(Date.parse(next.request.since as string) <= Date.parse(T_OLD), true, String(next.request.since));
  await h.answer(next, snapshot(), T_OLD);
});

// --- the protection leaves nothing behind -------------------------------------

test('keeping the device\'s copy queues nothing: the outbox is still empty after the raced download', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  const pull = await h.requestPull();
  await h.uploadAll();
  await h.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);

  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});

test('a download that failed in flight shields nothing afterwards: the next one is applied', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  const failing = await h.requestPull();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.uploadAll();
  failing.request.fail(new Error('network down'));
  await assert.rejects(failing.done);
  await settle();
  assert.equal(localBorehole()?.currentDepth, 30, 'a failed download changes nothing');

  await h.pullNow(
    snapshot({ boreholes: [borehole({ currentDepth: 30, status: 'completed', updatedAt: T_LATER })] }),
    T_LATER
  );

  assert.equal(localBorehole()?.status, 'completed');
});

test('a download with no session in flight changes nothing and shields nothing afterwards', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  const none = await h.requestPull();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.uploadAll();
  none.request.answer(null);
  assert.equal(await none.done, false);
  assert.equal(localBorehole()?.currentDepth, 30);

  await h.pullNow(
    snapshot({ boreholes: [borehole({ currentDepth: 30, status: 'completed', updatedAt: T_LATER })] }),
    T_LATER
  );

  assert.equal(localBorehole()?.status, 'completed');
});

test('two downloads overlapping the upload: the one asked first and answered last still cannot bring the older copy', async () => {
  const h = harness();
  await h.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);

  const first = await h.requestPull(); // asked before the upload
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await h.uploadAll();

  // A second download is asked for after the upload (badge pressed, timer).
  // If the runner lets only one run at a time, no second request goes out and
  // the first is simply answered.
  const before = h.requests.length;
  const second = h.runner();
  second.catch(() => undefined);
  await settle();
  if (h.requests.length > before) {
    h.requests[before].answer({
      snapshot: snapshot({ boreholes: [borehole({ currentDepth: 30, updatedAt: T_NEW })] }),
      watermark: T_NEW,
    });
    await settle();
  }

  first.request.answer({
    snapshot: snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }),
    watermark: T_OLD,
  });
  await first.done;
  await second.catch(() => undefined);
  await settle();

  assert.equal(localBorehole()?.currentDepth, 30);
});
