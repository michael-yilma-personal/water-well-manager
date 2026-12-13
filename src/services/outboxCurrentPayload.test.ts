import assert from 'node:assert/strict';
import test from 'node:test';
import { Outbox, type OutboxEntity, type OutboxItem } from './outbox';
import { DrillingStorage, currentRecordPayload, getOutbox, resetOutbox } from './storage';
import type { Borehole, DrillingEvent, PipeRecord, ShiftLog } from '../types';

/**
 * F-2 fourth fix round, RF-261 and RF-262 (REVIEW_FINDINGS).
 *
 * RF-261: "RF-258 is [...] not closed for queues stored by earlier builds:
 * `collapseUpserts` keeps the survivor by `enqueuedAt`, and builds up to HEAD
 * folded an edit into the first live upsert without moving its `enqueuedAt`,
 * so after an un-park the older slot can hold the newest payload and the
 * collapse deletes it. [...] Fix: the surviving upsert's payload is what the
 * device holds for that record now, not chosen by `enqueuedAt`; a test whose
 * stored queue is produced by the old fold rule."
 *
 * RF-262: "A throw inside `collapseUpserts` or its write in the constructor
 * stops the queue from opening. Fix: the normalisation never throws."
 * Accepted by the Lead: a resolver that throws falls back to the `enqueuedAt`
 * choice for that record; a write that fails in the constructor leaves the
 * stored bytes unchanged and the in-memory queue collapsed.
 *
 * The stored queues below are written by hand in the shape an earlier build
 * stored them: two upserts for one record, the newest payload (v3) folded into
 * the FIRST slot, whose `enqueuedAt` is the older one. Chosen by `enqueuedAt`,
 * the survivor would carry v2 and v3 would be lost.
 */

const KEY = 'wwdm_outbox';
const PIPES = 'wwdm_pipe_records';
const BOREHOLES = 'wwdm_boreholes';
const EVENTS = 'wwdm_events';
const SHIFT_LOGS = 'wwdm_shift_logs';

function uid(tag: string): string {
  const hex = [...tag].reduce((a, c) => a + c.charCodeAt(0).toString(16), '').padEnd(12, '0').slice(0, 12);
  return `00000000-0000-4000-8000-${hex}`;
}

type Store = Map<string, string>;
type LocalStorageLike = { setItem: (k: string, v: string) => void; getItem: (k: string) => string | null };
const ls = () => (globalThis as unknown as { localStorage: LocalStorageLike }).localStorage;

function harness(): Store {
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
  return store;
}

const BH = uid('bh');
const A = uid('a');
const B = uid('b');
const NOW = 1_000_000;
const LATER = NOW + 7 * 3600 * 1000;
const T = (minute: number) => `2026-12-10T08:${String(minute).padStart(2, '0')}:00.000Z`;

function pipe(id: string, version: string, over: Partial<PipeRecord> = {}): PipeRecord {
  return {
    id,
    boreholeId: BH,
    pipeNumber: 1,
    startDepth: 0,
    endDepth: 4.55,
    pipeLength: 4.55,
    startTime: T(0),
    endTime: T(1),
    durationSeconds: 900,
    penetrationRate: 18.2,
    formation: 'Topsoil & Alluvium',
    waterStrike: false,
    airPressure: 240,
    compressorPressure: 210,
    bitType: 'DTH Hammer - Button Bit',
    bitDiameter: 8.5,
    operator: 'James Wanjala',
    remarks: version,
    synced: false,
    ...over,
  } as PipeRecord;
}

function borehole(id: string, name: string): Borehole {
  return {
    id,
    name,
    project: 'P',
    client: 'C',
    rigName: 'R',
    targetDepth: 100,
    currentDepth: 50,
    defaultPipeLength: 4.55,
    bitDiameter: 8.5,
    bitType: 'DTH',
    gpsCoordinates: { latitude: 0, longitude: 0 },
    status: 'active',
    createdAt: T(0),
    updatedAt: T(0),
    engineHoursStart: 0,
    compressorHoursStart: 0,
    currentEngineHours: 0,
    currentCompressorHours: 0,
  } as unknown as Borehole;
}

let opSeq = 0;
function op(over: Partial<OutboxItem>): OutboxItem {
  opSeq += 1;
  return {
    id: `44444444-0000-4000-8000-${String(opSeq).padStart(12, '0')}`,
    op: 'upsert',
    entity: 'pipeRecord',
    entityId: A,
    payload: {},
    attempts: 0,
    enqueuedAt: T(1),
    nextAttemptAt: 0,
    ...over,
  };
}

const stored = (store: Store) => JSON.parse(store.get(KEY) ?? '[]') as OutboxItem[];
const all = (ob: Outbox) => [...ob.pending(), ...ob.parked()];
const upsertsOf = (items: OutboxItem[], entityId: string, entity: OutboxEntity = 'pipeRecord') =>
  items.filter((i) => i.op === 'upsert' && i.entity === entity && i.entityId === entityId);
const version = (payload: unknown) => (payload as { remarks?: unknown } | null)?.remarks;

function server() {
  const log: [string, unknown][] = [];
  const accept = async (item: OutboxItem) => {
    log.push([item.entityId, structuredClone(item.payload)]);
  };
  return { log, accept, versionsOf: (id: string) => log.filter(([e]) => e === id).map(([, p]) => version(p)) };
}

/**
 * A device on which pipe `A` was saved three times through the real storage
 * (so its stored row is v3), whose stored queue is then replaced by `queue`,
 * as an earlier build left it.
 */
function device(queue: OutboxItem[], rows: PipeRecord[] = [pipe(A, 'v1'), pipe(A, 'v2'), pipe(A, 'v3')]): Store {
  const store = harness();
  for (const row of rows) DrillingStorage.savePipeRecord(row);
  store.set(KEY, JSON.stringify(queue));
  resetOutbox();
  return store;
}

/** Count the writes of the queue's key while `fn` runs. */
function queueWrites<X>(fn: () => X): [X, number] {
  const target = ls();
  const setItem = target.setItem;
  let writes = 0;
  target.setItem = (k, v) => {
    if (k === KEY) writes += 1;
    setItem(k, v);
  };
  try {
    return [fn(), writes];
  } finally {
    target.setItem = setItem;
  }
}

const UNPARK: Record<string, (ob: Outbox) => void> = {
  retryParked: (ob) => ob.retryParked(),
  rearmPermissionRefused: (ob) => void ob.rearmPermissionRefused(),
};

// The reviewer's three queues, as the old fold rule stored them: v3 in the slot with the OLDER enqueuedAt.
const OLD_FOLD: Record<string, { queue: () => OutboxItem[]; parked: boolean; liveAt: number }> = {
  '[v3 live, v2 live]': {
    queue: () => [
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1) }),
      op({ payload: pipe(A, 'v2'), enqueuedAt: T(2) }),
    ],
    parked: false,
    liveAt: NOW,
  },
  '[v3 parked, v2 parked]': {
    queue: () => [
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1), parked: true, refusal: 'permission', attempts: 1, lastError: 'rls' }),
      op({ payload: pipe(A, 'v2'), enqueuedAt: T(2), parked: true, refusal: 'permission', attempts: 1, lastError: 'rls' }),
    ],
    parked: true,
    liveAt: NOW,
  },
  '[v3 live backing off, v2 parked]': {
    queue: () => [
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1), attempts: 2, nextAttemptAt: NOW + 60_000, lastError: 'network down' }),
      op({ payload: pipe(A, 'v2'), enqueuedAt: T(2), parked: true, refusal: 'permission', attempts: 1, lastError: 'rls' }),
    ],
    parked: false,
    liveAt: NOW + 60_000,
  },
};

// --- RF-261: the survivor carries what the device holds now ---------------------------------------------

for (const [name, legacy] of Object.entries(OLD_FOLD)) {
  test(`RF-261 ${name}: the fixture is the case: chosen by enqueuedAt alone (no resolver) the survivor carries v2`, () => {
    device(legacy.queue());
    const ob = new Outbox();
    assert.equal(upsertsOf(all(ob), A).length, 1);
    assert.equal(version(all(ob)[0].payload), 'v2', 'with no resolver the payload is the enqueuedAt choice');
  });

  test(`RF-261 ${name}: loaded through getOutbox() with the device holding v3: one upsert carrying v3, in memory and stored`, () => {
    const store = device(legacy.queue());
    const row = JSON.parse(store.get(PIPES)!).find((r: PipeRecord) => r.id === A);
    assert.equal(row.remarks, 'v3', 'the device holds v3');
    const ob = getOutbox();
    for (const items of [all(ob), stored(store)]) {
      assert.equal(items.length, 1, 'one operation left');
      assert.equal(upsertsOf(items, A).length, 1, 'one upsert for the record');
      assert.deepEqual(items[0].payload, row, 'it carries the row the device holds');
      assert.equal(Boolean(items[0].parked), legacy.parked, 'live when any was live, parked when all were');
    }
  });

  for (const [how, unpark] of Object.entries(UNPARK)) {
    test(`RF-261 ${name}: drained (after ${how}), the transport received v3 only and the queue is empty`, async () => {
      const store = device(legacy.queue());
      const ob = getOutbox();
      const s = server();
      if (legacy.parked) {
        await ob.drain(s.accept, LATER);
        assert.deepEqual(s.log, [], 'parked: nothing is sent before it is un-parked');
      }
      unpark(ob);
      assert.equal(upsertsOf(all(ob), A).length, 1, 'still one upsert after the un-park');
      assert.equal(upsertsOf(stored(store), A).length, 1);
      if (legacy.liveAt > NOW) {
        await ob.drain(s.accept, NOW);
        assert.deepEqual(s.log, [], 'backing off: not sent before its time');
      }
      await ob.drain(s.accept, legacy.liveAt);
      await ob.drain(s.accept, LATER);
      assert.deepEqual(s.versionsOf(A), ['v3'], 'v3, once, and never v2');
      assert.equal(all(ob).length, 0);
      assert.deepEqual(stored(store), []);
      resetOutbox();
      assert.equal(all(getOutbox()).length, 0, 'nothing comes back at the next start');
    });
  }
}

test('RF-261 [v3 live backing off, v2 parked]: the survivor keeps its place, is live with the live one\'s attempts and backoff, and only its payload comes from the device', () => {
  const queue = [
    op({ entityId: B, payload: pipe(B, 'first') }),
    ...OLD_FOLD['[v3 live backing off, v2 parked]'].queue(),
    op({ entity: 'event', entityId: uid('e'), payload: { id: uid('e') } }),
  ];
  const newerId = queue[2].id;
  const store = device(queue);
  const ob = getOutbox();
  for (const items of [all(ob), stored(store)]) {
    assert.deepEqual(items.map((i) => i.entityId), [B, A, uid('e')], 'at the first slot\'s position');
    const [survivor] = upsertsOf(items, A);
    assert.equal(survivor.id, newerId, 'the survivor is still the one chosen by enqueuedAt');
    assert.equal(survivor.enqueuedAt, T(2));
    assert.ok(!survivor.parked);
    assert.equal(survivor.refusal, undefined);
    assert.equal(survivor.attempts, 2);
    assert.equal(survivor.nextAttemptAt, NOW + 60_000);
    assert.equal(version(survivor.payload), 'v3');
    assert.equal(version(items[0].payload), 'first', 'the other record is as it was');
  }
  assert.equal(ob.depth(), 3);
});

test('RF-261: the device no longer holds the record (row gone, list gone, list unreadable): the enqueuedAt choice, and no throw', async () => {
  const without: Record<string, (store: Store) => void> = {
    'the row was removed': (store) =>
      store.set(PIPES, JSON.stringify(JSON.parse(store.get(PIPES)!).filter((r: PipeRecord) => r.id !== A))),
    'the list is absent': (store) => void store.delete(PIPES),
    'the list is not JSON': (store) => void store.set(PIPES, '[{'),
    'the list is not a list': (store) => void store.set(PIPES, JSON.stringify({ [A]: pipe(A, 'v3') })),
    'the list holds no objects': (store) => void store.set(PIPES, JSON.stringify([null, 7, 'x', [A]])),
  };
  for (const [name, remove] of Object.entries(without)) {
    const store = device(OLD_FOLD['[v3 live, v2 live]'].queue());
    remove(store);
    const pipesBefore = store.get(PIPES);
    let ob!: Outbox;
    assert.doesNotThrow(() => (ob = getOutbox()), name);
    assert.equal(upsertsOf(all(ob), A).length, 1, name);
    assert.equal(version(all(ob)[0].payload), 'v2', `${name}: the newest by enqueuedAt`);
    assert.equal(upsertsOf(stored(store), A).length, 1, name);
    assert.equal(store.get(PIPES), pipesBefore, `${name}: the list is left as it was`);
    const s = server();
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.versionsOf(A), ['v2'], name);
  }
});

test('RF-261 negative: a record with ONE upsert is not rewritten, even when the device\'s row differs from the queued payload', async () => {
  for (const item of [
    op({ payload: pipe(A, 'v2') }),
    op({ payload: pipe(A, 'v2'), parked: true, refusal: 'permission', attempts: 1 }),
  ]) {
    const store = device([op({ entityId: B, payload: pipe(B, 'other') }), item, op({ op: 'delete', payload: pipe(A, 'gone') })]);
    assert.equal(version(currentRecordPayload('pipeRecord', A)), 'v3', 'the device holds something else');
    const raw = store.get(KEY);
    const [ob, writes] = queueWrites(() => getOutbox());
    assert.equal(writes, 0, 'the queue is not written at load');
    assert.equal(store.get(KEY), raw, 'the stored bytes are the same');
    assert.equal(version(upsertsOf(all(ob), A)[0].payload), 'v2', 'the queued payload is kept');

    ob.rearmPermissionRefused();
    ob.retryParked();
    assert.equal(version(upsertsOf(all(ob), A)[0].payload), 'v2', 'and un-parking does not replace it either');
    assert.equal(version(upsertsOf(stored(store), A)[0].payload), 'v2');
    const s = server();
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.versionsOf(A), ['v2', 'gone']);
  }
});

test('RF-261 negative: the resolver is asked only about records that had more than one upsert, with their entity and id', () => {
  const store = harness();
  store.set(
    KEY,
    JSON.stringify([
      op({ entityId: B, payload: { v: 'single' } }),
      op({ payload: { v: 3 }, enqueuedAt: T(1) }),
      op({ entity: 'event', entityId: A, payload: { v: 'event' } }),
      op({ op: 'delete', entityId: uid('d'), payload: {} }),
      op({ op: 'upload', entity: 'photo', entityId: uid('p'), payload: {} }),
      op({ op: 'upload', entity: 'photo', entityId: uid('p'), payload: {} }),
      op({ payload: { v: 2 }, enqueuedAt: T(2) }),
    ])
  );
  const asked: string[] = [];
  const ob = new Outbox({
    currentPayload: (entity, entityId) => {
      asked.push(`${entity}:${entityId}`);
      return { v: `current ${entity}` };
    },
  });
  assert.deepEqual([...new Set(asked)], [`pipeRecord:${A}`]);
  assert.deepEqual(
    all(ob).map((i) => [i.op, i.entity, i.entityId, i.payload]),
    [
      ['upsert', 'pipeRecord', B, { v: 'single' }],
      ['upsert', 'pipeRecord', A, { v: 'current pipeRecord' }],
      ['upsert', 'event', A, { v: 'event' }],
      ['delete', 'pipeRecord', uid('d'), {}],
      ['upload', 'photo', uid('p'), {}],
      ['upload', 'photo', uid('p'), {}],
    ],
    'only the doubled record changed; the same-id event, the deletion and the uploads are as they were'
  );
});

test('RF-261: an event and a pipe sharing an id are two records: each doubled one gets its own row from the device', () => {
  const store = harness();
  DrillingStorage.savePipeRecord(pipe(A, 'pipe v3'));
  DrillingStorage.saveEvent({ id: A, boreholeId: BH, title: 'event v3' } as unknown as DrillingEvent);
  store.set(
    KEY,
    JSON.stringify([
      op({ payload: pipe(A, 'pipe v3'), enqueuedAt: T(1) }),
      op({ entity: 'event', payload: { id: A, title: 'event v3' }, enqueuedAt: T(1) }),
      op({ payload: pipe(A, 'pipe v2'), enqueuedAt: T(2) }),
      op({ entity: 'event', payload: { id: A, title: 'event v2' }, enqueuedAt: T(2) }),
    ])
  );
  resetOutbox();
  const items = all(getOutbox());
  assert.equal(items.length, 2);
  assert.equal(version(upsertsOf(items, A, 'pipeRecord')[0].payload), 'pipe v3');
  assert.equal((upsertsOf(items, A, 'event')[0].payload as DrillingEvent).title, 'event v3');
});

test('RF-261: of two doubled records, the one the device holds carries its row and the one it does not hold the enqueuedAt choice', () => {
  const store = device([
    op({ payload: pipe(A, 'v3'), enqueuedAt: T(1) }),
    op({ entityId: B, payload: pipe(B, 'b3'), enqueuedAt: T(1) }),
    op({ payload: pipe(A, 'v2'), enqueuedAt: T(2) }),
    op({ entityId: B, payload: pipe(B, 'b2'), enqueuedAt: T(2) }),
  ]);
  const ob = getOutbox();
  for (const items of [all(ob), stored(store)]) {
    assert.deepEqual(items.map((i) => version(i.payload)), ['v3', 'b2']);
  }
});

test('RF-261: after such a load the next save folds into the survivor: one upsert, and the transport receives the new save only', async () => {
  const store = device(OLD_FOLD['[v3 live, v2 live]'].queue());
  DrillingStorage.savePipeRecord(pipe(A, 'v4'));
  assert.equal(upsertsOf(stored(store), A).length, 1);
  const s = server();
  await getOutbox().drain(s.accept, NOW);
  assert.deepEqual(s.versionsOf(A), ['v4']);
});

// --- un-parking in a session uses the resolver too --------------------------------------------------------

for (const [how, unpark] of Object.entries(UNPARK)) {
  test(`RF-261: ${how} collapses a queue doubled in memory with the device's row, not the enqueuedAt choice`, async () => {
    // The queue cannot be doubled through `enqueue`, and a stored one is
    // collapsed at load. The collapse of an un-park is reached here by turning
    // a loaded parked upsert of another record into a second one of `A`,
    // through the item the queue hands out.
    const store = device([
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1), parked: true, refusal: 'permission', attempts: 1 }),
      op({ entityId: B, payload: pipe(A, 'v2'), enqueuedAt: T(2), parked: true, refusal: 'permission', attempts: 1 }),
    ]);
    const asked: string[] = [];
    const ob = new Outbox({
      currentPayload: (entity, entityId) => {
        asked.push(`${entity}:${entityId}`);
        return currentRecordPayload(entity, entityId);
      },
    });
    assert.equal(all(ob).length, 2, 'two records at load: nothing to collapse');
    assert.deepEqual(asked, []);
    ob.parked()[1].entityId = A;

    unpark(ob);
    assert.deepEqual([...new Set(asked)], [`pipeRecord:${A}`], 'the device was asked');
    for (const items of [all(ob), stored(store)]) {
      assert.equal(items.length, 1);
      assert.equal(version(items[0].payload), 'v3');
      assert.ok(!items[0].parked);
    }
    const s = server();
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.versionsOf(A), ['v3']);
  });

  test(`RF-261: ${how} on a queue doubled in memory, the device no longer holding the record: the enqueuedAt choice`, () => {
    const store = device([
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1), parked: true, refusal: 'permission', attempts: 1 }),
      op({ entityId: B, payload: pipe(A, 'v2'), enqueuedAt: T(2), parked: true, refusal: 'permission', attempts: 1 }),
    ]);
    store.delete(PIPES);
    const ob = getOutbox();
    ob.parked()[1].entityId = A;
    unpark(ob);
    assert.deepEqual(stored(store).map((i) => version(i.payload)), ['v2']);
  });
}

// --- currentRecordPayload ----------------------------------------------------------------------------------

test('currentRecordPayload: for each kind of record it is the row storage enqueued for it, after a first save and after an edit', () => {
  harness();
  const queuedFor = (entity: OutboxEntity, id: string) => {
    const items = upsertsOf(all(getOutbox()), id, entity);
    assert.equal(items.length, 1, `${entity}: one upsert queued`);
    return items[0].payload;
  };
  const same = (entity: OutboxEntity, id: string) => {
    const current = currentRecordPayload(entity, id);
    assert.ok(current !== undefined, `${entity}: held`);
    assert.deepEqual(current, JSON.parse(JSON.stringify(queuedFor(entity, id))), entity);
  };

  DrillingStorage.saveBorehole(borehole(BH, 'BH one'));
  same('borehole', BH);
  DrillingStorage.saveBorehole({ ...borehole(BH, 'BH renamed'), currentDepth: 60 });
  same('borehole', BH);
  assert.equal((currentRecordPayload('borehole', BH) as Borehole).name, 'BH renamed');

  DrillingStorage.savePipeRecord(pipe(A, 'v1'));
  same('pipeRecord', A);
  DrillingStorage.savePipeRecord(pipe(A, 'v2', { endDepth: 70 }));
  same('pipeRecord', A);
  same('borehole', BH); // its depth moved with the pipe
  assert.equal((currentRecordPayload('borehole', BH) as Borehole).currentDepth, 70);

  const created = DrillingStorage.savePipeRecord(pipe('', 'new'));
  same('pipeRecord', created.id);

  const ev = DrillingStorage.saveEvent({ id: '', boreholeId: BH, title: 'e1' } as unknown as DrillingEvent);
  same('event', ev.id);
  DrillingStorage.saveEvent({ ...ev, title: 'e2' });
  same('event', ev.id);
  assert.equal((currentRecordPayload('event', ev.id) as DrillingEvent).title, 'e2');

  const log = { id: uid('s'), boreholeId: BH, date: '2026-12-10', shiftName: 'Day' } as unknown as ShiftLog;
  DrillingStorage.saveShiftLog(log);
  same('shiftLog', log.id);
  DrillingStorage.saveShiftLog({ ...log, shiftName: 'Night' });
  same('shiftLog', log.id);
  assert.equal((currentRecordPayload('shiftLog', log.id) as ShiftLog).shiftName, 'Night');
});

test('currentRecordPayload: undefined for an unknown id, for a deleted record, for the id under another kind, for photo, and for anything that is not a kind of record', () => {
  const store = harness();
  DrillingStorage.saveBorehole(borehole(BH, 'BH one'));
  DrillingStorage.savePipeRecord(pipe(A, 'v1'));
  assert.ok(currentRecordPayload('pipeRecord', A) !== undefined);

  assert.equal(currentRecordPayload('pipeRecord', uid('nobody')), undefined);
  assert.equal(currentRecordPayload('pipeRecord', ''), undefined);
  assert.equal(currentRecordPayload('pipeRecord', undefined as never), undefined);
  assert.equal(currentRecordPayload('pipeRecord', BH), undefined, 'a borehole\'s id is not a pipe');
  for (const entity of ['borehole', 'event', 'shiftLog'] as const) {
    assert.equal(currentRecordPayload(entity, A), undefined, `${entity}: a pipe's id`);
  }
  assert.equal(currentRecordPayload('photo', A), undefined, 'photo, even with a record\'s id');
  assert.equal(currentRecordPayload('photo', uid('p')), undefined);
  for (const hostile of ['', 'pipe', 'PIPERECORD', '__proto__', 'constructor', 'toString', null, undefined, 7, {}]) {
    assert.doesNotThrow(() => currentRecordPayload(hostile as never, A), String(hostile));
    assert.equal(currentRecordPayload(hostile as never, A), undefined, String(hostile));
  }

  DrillingStorage.deletePipeRecord(A);
  assert.equal(currentRecordPayload('pipeRecord', A), undefined, 'deleted from the device');
  assert.ok(store.has(PIPES));
});

test('currentRecordPayload: a demo row is not returned (demo data is never queued)', () => {
  const store = harness();
  const demo = DrillingStorage.getPipeRecords().find((r) => r.isDemo);
  assert.ok(demo, 'the seeded list holds demo rows');
  assert.equal(currentRecordPayload('pipeRecord', demo.id), undefined);
  const demoBorehole = DrillingStorage.getBoreholes().find((b) => b.isDemo);
  assert.ok(demoBorehole);
  assert.equal(currentRecordPayload('borehole', demoBorehole.id), undefined);
  store.set(PIPES, JSON.stringify([{ ...pipe(A, 'v3'), isDemo: true }]));
  assert.equal(currentRecordPayload('pipeRecord', A), undefined);
  store.set(PIPES, JSON.stringify([{ ...pipe(A, 'v3'), isDemo: false }]));
  assert.equal(version(currentRecordPayload('pipeRecord', A)), 'v3', 'a real row is');
});

test('currentRecordPayload: no side effects: an empty device is not seeded with demo data and no list is rewritten', () => {
  const store = harness();
  const target = ls();
  const setItem = target.setItem;
  let writes = 0;
  target.setItem = (k, v) => {
    writes += 1;
    setItem(k, v);
  };
  for (const entity of ['borehole', 'pipeRecord', 'event', 'shiftLog', 'photo'] as const) {
    assert.equal(currentRecordPayload(entity, A), undefined, entity);
  }
  assert.equal(store.size, 0, 'nothing was seeded');

  // Lists the getters would rewrite: rows without an id (healed), unreadable text.
  const idless = JSON.stringify([{ ...pipe('', 'no id'), id: undefined }, pipe(A, 'v3'), null]);
  const lists: Record<string, string> = {
    [PIPES]: idless,
    [EVENTS]: JSON.stringify([{ boreholeId: BH, title: 'no id' }, { id: A, title: 'held' }]),
    [BOREHOLES]: '{not json',
    [SHIFT_LOGS]: 'null',
  };
  for (const [k, v] of Object.entries(lists)) store.set(k, v);
  writes = 0;
  assert.equal(version(currentRecordPayload('pipeRecord', A)), 'v3');
  assert.equal((currentRecordPayload('event', A) as DrillingEvent).title, 'held');
  assert.doesNotThrow(() => currentRecordPayload('borehole', A));
  assert.equal(currentRecordPayload('borehole', A), undefined);
  assert.equal(currentRecordPayload('shiftLog', A), undefined);
  assert.equal(writes, 0, 'nothing was written');
  for (const [k, v] of Object.entries(lists)) assert.equal(store.get(k), v, `${k} is as it was`);
  assert.equal(store.has(KEY), false, 'and no queue was created');
  target.setItem = setItem;
});

test('currentRecordPayload: loading a doubled queue through getOutbox() on a device with no lists seeds nothing', () => {
  const store = harness();
  store.set(KEY, JSON.stringify(OLD_FOLD['[v3 live, v2 live]'].queue()));
  const ob = getOutbox();
  assert.equal(all(ob).length, 1);
  assert.deepEqual([...store.keys()], [KEY], 'only the queue is on the device');
});

// --- demo rows ---------------------------------------------------------------------------------------------------

test('RF-261: a demo row is never what a doubled record ends on: with the device\'s row marked demo, the enqueuedAt choice', async () => {
  const store = device(OLD_FOLD['[v3 live, v2 live]'].queue());
  store.set(PIPES, JSON.stringify([{ ...pipe(A, 'demo'), isDemo: true }]));
  const ob = getOutbox();
  for (const items of [all(ob), stored(store)]) {
    assert.equal(items.length, 1);
    assert.equal(version(items[0].payload), 'v2');
    assert.notEqual((items[0].payload as PipeRecord).isDemo, true);
  }
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.versionsOf(A), ['v2']);
});

test('RF-261: a resolver that answers undefined, null or a demo row leaves the enqueuedAt choice', () => {
  for (const answer of [undefined, null, { ...pipe(A, 'demo'), isDemo: true }]) {
    const store = harness();
    store.set(KEY, JSON.stringify(OLD_FOLD['[v3 parked, v2 parked]'].queue()));
    const ob = new Outbox({ currentPayload: () => answer });
    for (const items of [all(ob), stored(store)]) {
      assert.equal(items.length, 1, JSON.stringify(answer));
      assert.equal(version(items[0].payload), 'v2', JSON.stringify(answer));
      assert.equal(items[0].parked, true);
    }
  }
});

// --- RF-262: the normalisation never throws ----------------------------------------------------------------

test('RF-262: a resolver that throws does not stop the queue from opening: one upsert, the enqueuedAt choice, stored', async () => {
  for (const [name, legacy] of Object.entries(OLD_FOLD)) {
    const store = harness();
    store.set(KEY, JSON.stringify(legacy.queue()));
    let ob!: Outbox;
    assert.doesNotThrow(() => {
      ob = new Outbox({
        currentPayload: () => {
          throw new Error('storage unavailable');
        },
      });
    }, name);
    for (const items of [all(ob), stored(store)]) {
      assert.equal(items.length, 1, name);
      assert.equal(version(items[0].payload), 'v2', name);
      assert.equal(Boolean(items[0].parked), legacy.parked, name);
    }
    assert.doesNotThrow(() => ob.retryParked(), name);
    assert.doesNotThrow(() => ob.rearmPermissionRefused(), name);
    const s = server();
    await ob.drain(s.accept, LATER);
    assert.deepEqual(s.versionsOf(A), ['v2'], name);
  }
});

test('RF-262: a resolver that throws for one record falls back for that record only', () => {
  const store = harness();
  store.set(
    KEY,
    JSON.stringify([
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1) }),
      op({ entityId: B, payload: pipe(B, 'b3'), enqueuedAt: T(1) }),
      op({ payload: pipe(A, 'v2'), enqueuedAt: T(2) }),
      op({ entityId: B, payload: pipe(B, 'b2'), enqueuedAt: T(2) }),
    ])
  );
  const ob = new Outbox({
    currentPayload: (_entity, entityId) => {
      if (entityId === A) throw new TypeError('boom');
      return pipe(B, 'b3');
    },
  });
  for (const items of [all(ob), stored(store)]) {
    assert.deepEqual(items.map((i) => version(i.payload)), ['v2', 'b3']);
  }
});

test('RF-262: a resolver whose answer cannot be inspected (a throwing isDemo) falls back and does not throw', () => {
  const store = harness();
  store.set(KEY, JSON.stringify(OLD_FOLD['[v3 live, v2 live]'].queue()));
  const hostile = Object.defineProperty({}, 'isDemo', {
    get() {
      throw new Error('no');
    },
  });
  let ob!: Outbox;
  assert.doesNotThrow(() => (ob = new Outbox({ currentPayload: () => hostile })));
  assert.equal(all(ob).length, 1);
  assert.equal(version(all(ob)[0].payload), 'v2');
  assert.equal(stored(store).length, 1);
});

test('RF-262: an enqueuedAt that cannot be compared, with the device holding the record: the queue opens with one upsert carrying the device\'s row', () => {
  for (const hostile of [{ toString: 'x' }, { toString: 1, valueOf: 2 }, null, 12345, [T(9)]]) {
    const store = device([
      op({ payload: pipe(A, 'v3'), enqueuedAt: T(1), parked: true }),
      op({ payload: pipe(A, 'v2'), enqueuedAt: hostile as never }),
    ]);
    let ob!: Outbox;
    assert.doesNotThrow(() => (ob = getOutbox()), JSON.stringify(hostile));
    for (const items of [all(ob), stored(store)]) {
      assert.equal(upsertsOf(items, A).length, 1, JSON.stringify(hostile));
      assert.equal(version(items[0].payload), 'v3', JSON.stringify(hostile));
      assert.ok(!items[0].parked, 'one was live');
    }
  }
});

for (const [name, legacy] of Object.entries(OLD_FOLD)) {
  test(`RF-262 ${name}: the write fails at load (quota): the queue opens, the stored bytes are unchanged, the queue in memory is collapsed and carries v3`, async () => {
    const store = device(legacy.queue());
    const raw = store.get(KEY);
    const target = ls();
    const setItem = target.setItem;
    let refused = 0;
    target.setItem = (k, v) => {
      if (k === KEY) {
        refused += 1;
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
      setItem(k, v);
    };
    let ob!: Outbox;
    assert.doesNotThrow(() => (ob = getOutbox()));
    assert.ok(refused >= 1, 'the write was tried');
    assert.equal(store.get(KEY), raw, 'the stored queue is byte for byte what it was');
    assert.equal(all(ob).length, 1, 'in memory: one upsert');
    assert.equal(version(all(ob)[0].payload), 'v3');
    assert.equal(Boolean(all(ob)[0].parked), legacy.parked);
    assert.equal(ob.depth() + ob.parked().length, 1, 'the badge counts one');

    // Storage accepts writes again: the collapsed queue is what goes out and what is stored.
    target.setItem = setItem;
    ob.retryParked();
    assert.equal(stored(store).length, 1);
    const s = server();
    await ob.drain(s.accept, LATER);
    assert.deepEqual(s.versionsOf(A), ['v3']);
    assert.deepEqual(stored(store), []);
  });
}

test('RF-262: the write fails at load and the app is closed before another: the next start collapses the same stored queue again, to v3', () => {
  const store = device(OLD_FOLD['[v3 live backing off, v2 parked]'].queue());
  const raw = store.get(KEY);
  const target = ls();
  const setItem = target.setItem;
  target.setItem = (k, v) => {
    if (k === KEY) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    setItem(k, v);
  };
  assert.doesNotThrow(() => getOutbox());
  target.setItem = setItem;
  assert.equal(store.get(KEY), raw);

  resetOutbox();
  const ob = getOutbox();
  assert.equal(all(ob).length, 1);
  assert.equal(stored(store).length, 1);
  assert.equal(version(stored(store)[0].payload), 'v3');
  assert.equal(stored(store)[0].attempts, 2);
});
