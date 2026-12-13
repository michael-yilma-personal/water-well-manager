import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_ATTEMPTS,
  Outbox,
  PermanentSyncError,
  PermissionRefusedError,
  type OutboxItem,
} from './outbox';
import { DrillingStorage, getOutbox, resetOutbox } from './storage';
import { decideSignOut } from './orgSwitch';
import type { Borehole, PipeRecord } from '../types';

/**
 * F-2 third fix round, RF-258 (REVIEW_FINDINGS; the Test Engineer's D-4), as
 * decided by the Lead ("supersede"):
 *
 *   "There is never more than one upsert in the queue for one (entity type,
 *    record id), parked or live, and it carries the newest payload; an older
 *    payload is never sent after a newer one. An upsert enqueued for a record
 *    whose existing upsert is PARKED replaces it with a live item at the same
 *    queue position (new operation id, attempts 0, no backoff, no
 *    parked/refusal/rearmed/lastError, same orgId); watches see the record as
 *    touched; the badge moves from "Not Sent" to pending at once. An upsert
 *    for a record whose upsert is live folds into the slot as before (plus
 *    RF-252). A queue stored with two upserts for one record by an earlier
 *    build is normalised when it is loaded and when parked work is un-parked:
 *    the newest by enqueuedAt survives (the later in the queue on a tie) at
 *    the oldest slot's position; if any of them was live the survivor is live
 *    with the live one's attempts and backoff; if all were parked it stays
 *    parked. Consequence, intended: a borehole whose upsert parked heals when
 *    the next pipe is saved (borehole then pipe are sent, in that order);
 *    Sign out goes from "discard" to "refuse while uploading" after such an
 *    edit."
 *
 * The server is modelled as the last payload accepted per record, and every
 * send (accepted or not) is logged: "never an older payload after a newer one"
 * is asserted on the log, not only on the end state.
 */

const KEY = 'wwdm_outbox';
const ORG_KEY = 'wwdm_active_org';
const ORG_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const ORG_B = 'aaaaaaaa-0000-4000-8000-000000000002';

function uid(tag: string): string {
  const hex = [...tag].reduce((a, c) => a + c.charCodeAt(0).toString(16), '').padEnd(12, '0').slice(0, 12);
  return `00000000-0000-4000-8000-${hex}`;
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
  return store;
}

const NOW = 1_000_000;
const onDevice = () => new Outbox();
const stored = (store: Map<string, string>) => JSON.parse(store.get(KEY) ?? '[]') as OutboxItem[];
const all = (ob: Outbox) => [...ob.pending(), ...ob.parked()];
const upsertsOf = (items: OutboxItem[], entityId: string, entity = 'pipeRecord') =>
  items.filter((i) => i.op === 'upsert' && i.entity === entity && i.entityId === entityId);

const refusedForPermission = async () => {
  throw new PermissionRefusedError('new row violates row-level security policy');
};
const refusedOtherwise = async () => {
  throw new PermanentSyncError('check constraint violated');
};
const networkDown = async () => {
  throw new Error('network down');
};

/** A server that keeps the last payload it accepted per record, and a log of every send. */
function server() {
  const held = new Map<string, unknown>();
  const log: [string, unknown][] = [];
  const accept = async (item: OutboxItem) => {
    log.push([item.entityId, structuredClone(item.payload)]);
    held.set(item.entityId, structuredClone(item.payload));
  };
  return { held, log, accept, of: (entityId: string) => log.filter(([e]) => e === entityId).map(([, p]) => p) };
}

/** Park the upsert of `a` in each of the ways an upsert can park. */
const WAYS: Record<string, (ob: Outbox) => Promise<void>> = {
  'a permission refusal': async (ob) => void (await ob.drain(refusedForPermission, NOW)),
  'another refusal for good': async (ob) => void (await ob.drain(refusedOtherwise, NOW)),
  [`${MAX_ATTEMPTS} network failures`]: async (ob) => {
    let now = NOW;
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await ob.drain(networkDown, now);
      now = ob.pending()[0]?.nextAttemptAt ?? now;
    }
  },
  'a permission refusal, its automatic try, and a second refusal': async (ob) => {
    await ob.drain(refusedForPermission, NOW);
    ob.rearmPermissionRefused();
    await ob.drain(refusedForPermission, NOW);
  },
};

const UNPARK: Record<string, (ob: Outbox) => void> = {
  rearmPermissionRefused: (ob) => void ob.rearmPermissionRefused(),
  retryParked: (ob) => ob.retryParked(),
};

// --- an upsert for a record whose upsert is parked ----------------------------------------------

for (const [way, park] of Object.entries(WAYS)) {
  test(`RF-258: an upsert for a record whose upsert parked by ${way} replaces it: one live item, new operation, no marks, on the device too`, async () => {
    const store = harness();
    const ob = new Outbox();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await park(ob);
    assert.equal(ob.parked().length, 1, 'precondition: parked');
    assert.equal(ob.depth(), 0, 'precondition: nothing pending');
    const parkedId = ob.parked()[0].id;

    const returned = ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });

    for (const items of [all(ob), stored(store), all(onDevice())]) {
      assert.equal(items.length, 1, 'one operation for the one record');
      const [item] = items;
      assert.deepEqual(item.payload, { v: 2 }, 'the newest payload');
      assert.notEqual(item.id, parkedId, 'a new operation id');
      assert.match(item.id, /^[0-9a-f-]{36}$/);
      assert.equal(item.attempts, 0);
      assert.equal(item.nextAttemptAt, 0, 'no backoff');
      for (const mark of ['parked', 'refusal', 'rearmed', 'lastError'] as const) {
        assert.ok(!item[mark], `${mark} is not carried over: ${JSON.stringify(item[mark])}`);
      }
      assert.equal(item.op, 'upsert');
      assert.equal(item.entity, 'pipeRecord');
      assert.equal(item.entityId, uid('a'));
    }
    assert.equal(returned?.id, ob.pending()[0].id, 'enqueue returns the live item');
    assert.equal(ob.parked().length, 0);
    assert.equal(ob.depth(), 1, 'the badge counts it as pending');
  });

  test(`RF-258: after ${way} and a correction, only the correction is ever sent, whatever un-parks afterwards`, async () => {
    harness();
    const ob = new Outbox();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await park(ob);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    const s = server();
    await ob.drain(s.accept, NOW);
    assert.equal(ob.rearmPermissionRefused(), 0, 'nothing parked is left to re-arm');
    ob.retryParked();
    await ob.drain(s.accept, NOW);
    await onDevice().drain(s.accept, NOW);
    assert.deepEqual(s.of(uid('a')), [{ v: 2 }], 'the parked payload never goes out');
    assert.equal(onDevice().depth() + onDevice().parked().length, 0);
  });
}

test('RF-258: the superseding item takes the parked one\'s place in the queue, so a parent stays ahead of its children', async () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), { depth: 6 });
  ob.enqueue('upsert', 'pipeRecord', uid('p1'), { n: 1 });
  ob.enqueue('upload', 'photo', uid('ph'), { photoId: 'x' });
  ob.enqueue('upsert', 'pipeRecord', uid('p2'), { n: 2 });
  // The borehole is refused, the rest never gets through.
  await ob.drain(async (item) => (item.entity === 'borehole' ? refusedOtherwise() : networkDown()), NOW);
  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('bh')], 'precondition');

  ob.enqueue('upsert', 'borehole', uid('bh'), { depth: 12 });

  const order = [uid('bh'), uid('p1'), uid('ph'), uid('p2')];
  assert.deepEqual(stored(store).map((i) => i.entityId), order, 'on the device');
  assert.deepEqual(ob.pending().map((i) => i.entityId), order);
  const sent: string[] = [];
  await ob.drain(async (i) => void sent.push(i.entityId), NOW + 10 * 3600 * 1000);
  assert.deepEqual(sent, order, 'the borehole first');
});

test('RF-258: the superseding item keeps the organization the record was captured in, not the one the device is in now', async () => {
  const store = harness();
  store.set(ORG_KEY, ORG_A);
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  assert.equal(ob.pending()[0].orgId, ORG_A, 'precondition: stamped at enqueue');
  await ob.drain(refusedForPermission, NOW);

  store.set(ORG_KEY, ORG_B);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  assert.equal(ob.pending()[0].orgId, ORG_A);
  assert.equal(onDevice().pending()[0].orgId, ORG_A);

  // Also with no organization cached at all at the moment of the correction.
  await ob.drain(refusedForPermission, NOW);
  store.delete(ORG_KEY);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.equal(ob.pending()[0].orgId, ORG_A);
});

test('RF-258: a parked upsert that carried no organization (an earlier build) is not given the device\'s current one by a correction', async () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  assert.equal(ob.pending()[0].orgId, undefined, 'precondition: no organization cached');
  await ob.drain(refusedOtherwise, NOW);
  store.set(ORG_KEY, ORG_B);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  assert.equal(ob.pending()[0].orgId, undefined, 'the same orgId: none');
});

test('RF-258: the correction tells the listeners at once and a running watch holds the record', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedForPermission, NOW);
  let told = 0;
  let seenAtTelling: [number, number] | null = null;
  const stop = ob.subscribe(() => {
    told += 1;
    seenAtTelling = [ob.depth(), ob.parked().length];
  });
  const watch = ob.watch();

  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });

  stop();
  assert.equal(told, 1, 'told once');
  assert.deepEqual(seenAtTelling, [1, 0], 'and what a listener reads then is 1 pending, 0 not sent');
  assert.ok(watch.ids().has(uid('a')));
  // The watch still holds it after it was sent: the device's copy is the newer one.
  await ob.drain(async () => undefined, NOW);
  assert.ok(watch.ids().has(uid('a')));
  watch.stop();
});

test('RF-258: the badge moves from "Not Sent" to pending when a parked pipe is corrected, and Sign out from discard to refuse', async () => {
  harness();
  DrillingStorage.clearDemoData();
  DrillingStorage.clearForAccountSwitch();
  getOutbox().clear();
  DrillingStorage.saveBorehole(borehole());
  await getOutbox().drain(async () => undefined, Date.now());
  DrillingStorage.savePipeRecord(pipe());
  // Saving a pipe queues its borehole ahead of it; only the pipe is refused.
  await getOutbox().drain(async (item) => {
    if (item.entity === 'pipeRecord') await refusedForPermission();
  }, Date.now());
  const counts = () => ({
    pending: DrillingStorage.getPendingSyncCount(),
    parked: DrillingStorage.getParkedSyncCount(),
  });
  const rule = () => decideSignOut({ ...counts(), membershipLost: false, sessionGone: false });
  assert.deepEqual(counts(), { pending: 0, parked: 1 }, 'precondition: "Not Sent"');
  assert.deepEqual(rule(), { kind: 'discard', count: 1 }, 'precondition: sign-out would discard it');
  let told = 0;
  const stop = getOutbox().subscribe(() => void (told += 1));

  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite' }));

  stop();
  assert.ok(told >= 1, 'the badge is told at once');
  // The borehole (queued ahead of every pipe saved) and the pipe.
  assert.deepEqual(counts(), { pending: 2, parked: 0 });
  // The pipe keeps the parked one's place; its borehole, already on the server, is queued behind it.
  assert.deepEqual(
    getOutbox().pending().map((i) => [i.entity, i.entityId]).sort(),
    [['borehole', BH], ['pipeRecord', PIPE]]
  );
  assert.deepEqual(rule(), { kind: 'refuse', waiting: 2 }, 'the correction is uploading: sign-out is refused');
  const s = server();
  await getOutbox().drain(s.accept, Date.now());
  assert.equal((s.held.get(PIPE) as PipeRecord).formation, 'Granite');
  assert.equal(s.of(PIPE).length, 1, 'sent once, the correction only');
  assert.deepEqual(counts(), { pending: 0, parked: 0 });
  assert.deepEqual(rule(), { kind: 'allow' });
});

// --- what is not superseded -----------------------------------------------------------------------

test('RF-258: an upsert for another record leaves a parked upsert parked and untouched', async () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedForPermission, NOW);
  const before = JSON.stringify(stored(store)[0]);

  ob.enqueue('upsert', 'pipeRecord', uid('b'), { v: 1 });

  assert.equal(JSON.stringify(stored(store)[0]), before);
  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('a')]);
  assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('b')]);
});

test('RF-258: the rule is per entity type: an event sharing a parked pipe\'s id does not replace the pipe', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('same'), { pipe: 1 });
  await ob.drain(refusedOtherwise, NOW);

  ob.enqueue('upsert', 'event', uid('same'), { event: 1 });

  assert.deepEqual(ob.parked().map((i) => [i.entity, i.payload]), [['pipeRecord', { pipe: 1 }]]);
  assert.deepEqual(ob.pending().map((i) => [i.entity, i.payload]), [['event', { event: 1 }]]);
});

test('RF-258: an upsert does not replace a parked photo upload or a parked deletion of the same id', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upload', 'photo', uid('x'), { photoId: 'x' });
  ob.enqueue('delete', 'pipeRecord', uid('y'), {});
  await ob.drain(refusedOtherwise, NOW);
  assert.equal(ob.parked().length, 2, 'precondition');

  ob.enqueue('upsert', 'photo', uid('x'), { v: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('y'), { v: 1 });

  assert.deepEqual(ob.parked().map((i) => [i.op, i.entityId]), [['upload', uid('x')], ['delete', uid('y')]]);
  assert.equal(ob.depth(), 2);
});

test('RF-258: a write that is never queued (demo data, a non-uuid id) replaces nothing: the parked upsert stays as it was', async () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  const before = store.get(KEY);
  const realError = console.error;
  console.error = () => undefined;
  try {
    assert.equal(ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2, isDemo: true }), null);
    assert.equal(ob.enqueue('upsert', 'pipeRecord', 'pipe-123', { v: 2 }), null);
  } finally {
    console.error = realError;
  }
  assert.equal(store.get(KEY), before);
  assert.deepEqual(ob.parked().map((i) => i.payload), [{ v: 1 }]);
});

test('RF-258: an upsert for a record whose upsert is live folds into the slot as before: same operation, same place, attempts and backoff kept', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('b'), { v: 1 });
  await ob.drain(networkDown, NOW);
  const before = ob.pending()[0];
  const { id, attempts, nextAttemptAt } = before;
  assert.ok(attempts === 1 && nextAttemptAt > NOW, 'precondition: backed off');

  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });

  const items = all(onDevice());
  assert.deepEqual(items.map((i) => [i.entityId, i.payload]), [[uid('a'), { v: 2 }], [uid('b'), { v: 1 }]]);
  assert.equal(items[0].id, id);
  assert.equal(items[0].attempts, attempts);
  assert.equal(items[0].nextAttemptAt, nextAttemptAt);
});

// --- the superseding item is new work ---------------------------------------------------------------

test('RF-258: a correction refused for permission is new work: it gets its own one automatic try, and no more', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 0, 'precondition: v1 used its automatic try');

  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  let sends = 0;
  let automatic = 0;
  for (let i = 0; i < 10; i++) {
    await ob.drain(async () => {
      sends += 1;
      throw new PermissionRefusedError('refused');
    }, NOW);
    automatic += ob.rearmPermissionRefused();
  }
  assert.equal(automatic, 1, 'one automatic try for the correction');
  assert.equal(sends, 2, 'its own try and the automatic one: no loop');
  assert.deepEqual(ob.parked().map((i) => i.payload), [{ v: 2 }], 'kept, with the newest payload');
  assert.equal(all(ob).length, 1);
});

test('RF-258: a correction that is refused in its turn parks with the correction, and the next correction replaces that one', async () => {
  harness();
  const ob = new Outbox();
  const s = server();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  await ob.drain(refusedOtherwise, NOW);
  assert.deepEqual(all(ob).map((i) => [i.payload, !!i.parked]), [[{ v: 2 }, true]]);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.deepEqual(all(onDevice()).map((i) => [i.payload, !!i.parked]), [[{ v: 3 }, false]]);
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
});

// --- P1 and P2 of the third validation, for both ways of un-parking ----------------------------------

for (const [name, unpark] of Object.entries(UNPARK)) {
  test(`RF-258 (P1, ${name}): parked, corrected, then un-parked: the server receives the correction only and ends on it`, async () => {
    harness();
    const ob = new Outbox();
    const s = server();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await ob.drain(refusedForPermission, NOW);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    unpark(ob);
    assert.equal(upsertsOf(all(ob), uid('a')).length, 1, 'one upsert for the record');
    await ob.drain(s.accept, NOW);
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.of(uid('a')), [{ v: 2 }]);
    assert.deepEqual(s.held.get(uid('a')), { v: 2 });
    assert.equal(onDevice().depth() + onDevice().parked().length, 0);
  });

  test(`RF-258 (P2, ${name}): parked, corrected, un-parked, corrected again: never the older payload after the newer (the reviewer's [{v:3},{v:2}])`, async () => {
    harness();
    const ob = new Outbox();
    const s = server();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await ob.drain(refusedForPermission, NOW);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    unpark(ob);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
    assert.equal(upsertsOf(all(ob), uid('a')).length, 1, 'one upsert for the record');
    assert.equal(upsertsOf(all(onDevice()), uid('a')).length, 1, 'on the device too');
    await ob.drain(s.accept, NOW);
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
    assert.deepEqual(s.held.get(uid('a')), { v: 3 });
  });

  test(`RF-258 (${name}): un-parked first, then corrected twice: one slot, the last correction is what the server ends on`, async () => {
    harness();
    const ob = new Outbox();
    const s = server();
    ob.enqueue('upsert', 'borehole', uid('bh'), { d: 1 });
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await ob.drain(refusedForPermission, NOW);
    unpark(ob);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
    assert.equal(all(ob).length, 2);
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.log, [[uid('bh'), { d: 1 }], [uid('a'), { v: 3 }]], 'the borehole first, each once');
  });

  test(`RF-258 (${name}): with a restart between every step the result is the same`, async () => {
    harness();
    const s = server();
    onDevice().enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await onDevice().drain(refusedForPermission, NOW);
    onDevice().enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    unpark(onDevice());
    onDevice().enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
    unpark(onDevice());
    assert.equal(all(onDevice()).length, 1);
    await onDevice().drain(s.accept, NOW);
    await onDevice().drain(s.accept, NOW);
    assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
  });

  test(`RF-258 (${name}): a correction made while the un-parked item is on the wire goes out after it, never before`, async () => {
    harness();
    const ob = new Outbox();
    const s = server();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await ob.drain(refusedForPermission, NOW);
    unpark(ob);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    const round = ob.drain(async (item) => {
      const snapshot = structuredClone(item);
      if (first) {
        first = false;
        await gate;
      }
      await s.accept(snapshot);
    }, NOW);
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
    assert.equal(all(ob).length, 1, 'folded into the slot on the wire');
    release();
    await round;
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.of(uid('a')), [{ v: 1 }, { v: 2 }]);
    assert.deepEqual(s.held.get(uid('a')), { v: 2 });
    assert.equal(onDevice().depth() + onDevice().parked().length, 0);
  });
}

// --- healing ------------------------------------------------------------------------------------------

const BH = '00000000-0000-4000-8000-0000000000d1';
const PIPE = '00000000-0000-4000-8000-0000000000d2';

function borehole(over: Partial<Borehole> = {}): Borehole {
  return {
    id: BH,
    name: 'BH-HEAL-01',
    project: 'Heal',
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
  } as Borehole;
}

function pipe(over: Partial<PipeRecord> = {}): PipeRecord {
  return {
    id: PIPE,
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

test(`RF-258: a borehole parked after ${MAX_ATTEMPTS} network failures heals when the next pipe is saved: borehole then pipe are sent, nothing parked`, async () => {
  harness();
  DrillingStorage.clearDemoData();
  DrillingStorage.clearForAccountSwitch();
  getOutbox().clear();
  DrillingStorage.saveBorehole(borehole());
  let now = NOW;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await getOutbox().drain(networkDown, now);
    now = getOutbox().pending()[0]?.nextAttemptAt ?? now;
  }
  assert.equal(DrillingStorage.getParkedSyncCount(), 1, 'precondition: the borehole is "Not Sent"');
  assert.equal(DrillingStorage.getPendingSyncCount(), 0);

  DrillingStorage.savePipeRecord(pipe());

  assert.equal(DrillingStorage.getParkedSyncCount(), 0, 'nothing is "Not Sent" any more');
  assert.equal(DrillingStorage.getPendingSyncCount(), 2, 'the borehole and the pipe are pending');
  const sent: [string, string, unknown][] = [];
  const result = await getOutbox().drain(
    async (item) => void sent.push([item.entity, item.entityId, structuredClone(item.payload)]),
    now
  );
  assert.deepEqual(sent.map(([entity, entityId]) => [entity, entityId]), [['borehole', BH], ['pipeRecord', PIPE]], 'in that order, each once');
  assert.equal((sent[0][2] as Borehole).currentDepth, 6, 'the borehole as it is now, with the pipe\'s depth');
  assert.deepEqual(result, { sent: 2, failed: 0, parked: 0 });
  assert.equal(DrillingStorage.getPendingSyncCount() + DrillingStorage.getParkedSyncCount(), 0);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0, 'on the device too');
});

test('RF-258: the same healing at queue level: the superseded borehole goes out ahead of the pipe queued after it', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), { depth: 0 });
  await WAYS[`${MAX_ATTEMPTS} network failures`](ob);
  assert.equal(ob.parked().length, 1, 'precondition');
  // What saving a pipe does: the parent first, then the pipe.
  ob.enqueue('upsert', 'borehole', uid('bh'), { depth: 6 });
  ob.enqueue('upsert', 'pipeRecord', uid('p1'), { n: 1 });
  const s = server();
  const result = await ob.drain(s.accept, NOW);
  assert.deepEqual(s.log, [[uid('bh'), { depth: 6 }], [uid('p1'), { n: 1 }]]);
  assert.deepEqual(result, { sent: 2, failed: 0, parked: 0 });
  assert.equal(ob.parked().length, 0);
});

// --- while the superseding item is on the wire --------------------------------------------------------

/** A transport that holds its first send until released, and logs what each send carried when it started. */
function gated(s: ReturnType<typeof server>, outcome: () => Promise<void> = async () => undefined) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let first = true;
  const transport = async (item: OutboxItem) => {
    const snapshot = structuredClone(item);
    if (first) {
      first = false;
      await gate;
      await outcome();
    }
    await s.accept(snapshot);
  };
  return { transport, release };
}

test('RF-258: an edit while the superseding item is on the wire: that item goes again with the edit (RF-252), one slot throughout', async () => {
  harness();
  const ob = new Outbox();
  const s = server();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  const g = gated(s);
  const round = ob.drain(g.transport, NOW);

  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.equal(all(ob).length, 1, 'one upsert while it is on the wire');
  assert.equal(all(onDevice()).length, 1);
  assert.equal(ob.parked().length, 0);
  g.release();
  const result = await round;

  assert.deepEqual(s.of(uid('a')), [{ v: 2 }, { v: 3 }], 'what was on the wire, then the edit');
  assert.deepEqual(s.held.get(uid('a')), { v: 3 });
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-258: an edit while the superseding item is on the wire and that send then fails: one live slot with the edit, sent by the next round', async () => {
  harness();
  const ob = new Outbox();
  const s = server();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  const g = gated(s, networkDown);
  const round = ob.drain(g.transport, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  g.release();
  await round;

  assert.deepEqual(all(onDevice()).map((i) => [i.payload, !!i.parked]), [[{ v: 3 }, false]]);
  await ob.drain(s.accept, NOW + 10 * 3600 * 1000);
  assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
});

test('RF-258: an edit while an item is on the wire that is then refused: it parks with the edit, and the next edit replaces it', async () => {
  harness();
  const ob = new Outbox();
  const s = server();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  const g = gated(s, refusedForPermission);
  const round = ob.drain(g.transport, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  g.release();
  await round;
  assert.deepEqual(all(onDevice()).map((i) => [i.payload, !!i.parked]), [[{ v: 2 }, true]], 'one upsert, parked, the newest payload');

  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.deepEqual(all(onDevice()).map((i) => [i.payload, !!i.parked]), [[{ v: 3 }, false]]);
  ob.rearmPermissionRefused();
  ob.retryParked();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
});

test('RF-258: a parked upsert corrected while a round is sending something else: sent once, with the correction, by this round or the next', async () => {
  harness();
  const ob = new Outbox();
  const s = server();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('b'), { v: 1 });
  const g = gated(s);
  const round = ob.drain(g.transport, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  ob.retryParked();
  g.release();
  await round;
  assert.equal(upsertsOf(all(onDevice()), uid('a')).length + s.of(uid('a')).length, 1, 'either still queued once or sent once');
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 2 }]);
  assert.deepEqual(s.of(uid('b')), [{ v: 1 }]);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

// --- a delete for a record whose upsert is parked -------------------------------------------------------

for (const [way, park] of Object.entries(WAYS)) {
  test(`RF-258: a delete for a record whose upsert parked by ${way}: no upsert of it is left, parked or live, and none is ever sent`, async () => {
    harness();
    const ob = new Outbox();
    ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
    await park(ob);
    assert.equal(ob.parked().length, 1, 'precondition');

    ob.enqueue('delete', 'pipeRecord', uid('a'), { v: 1 });

    for (const queue of [ob, onDevice()]) {
      assert.equal(upsertsOf(all(queue), uid('a')).length, 0);
      assert.equal(queue.parked().length, 0, 'nothing "Not Sent"');
      assert.deepEqual(queue.pending().map((i) => [i.op, i.entityId]), [['delete', uid('a')]], 'the deletion is still queued');
    }
    const sent: string[] = [];
    const transport = async (i: OutboxItem) => void sent.push(i.op);
    await ob.drain(transport, NOW);
    assert.equal(ob.rearmPermissionRefused(), 0);
    ob.retryParked();
    await ob.drain(transport, NOW);
    assert.deepEqual(sent, ['delete']);
  });
}

test('RF-258: a delete after a parked upsert was corrected removes the correction too; a pipe of another record is untouched', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('b'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  ob.enqueue('delete', 'pipeRecord', uid('a'), {});
  assert.equal(upsertsOf(all(ob), uid('a')).length, 0);
  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('b')]);
  assert.deepEqual(ob.pending().map((i) => [i.op, i.entityId]), [['delete', uid('a')]]);
});

test('RF-258: a record saved again after its deletion was queued has one upsert, queued after the deletion', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 1 });
  await ob.drain(refusedOtherwise, NOW);
  ob.enqueue('delete', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 2 });
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.deepEqual(all(ob).map((i) => [i.op, i.payload]), [['delete', {}], ['upsert', { v: 3 }]]);
});

// --- a queue stored with two upserts for one record by an earlier build -------------------------------

let opSeq = 0;
function op(over: Partial<OutboxItem>): OutboxItem {
  opSeq += 1;
  return {
    id: `33333333-0000-4000-8000-${String(opSeq).padStart(12, '0')}`,
    op: 'upsert',
    entity: 'pipeRecord',
    entityId: uid('a'),
    payload: {},
    attempts: 0,
    enqueuedAt: '2026-12-10T08:00:00.000Z',
    nextAttemptAt: 0,
    ...over,
  };
}
const T = (minute: number) => `2026-12-10T08:${String(minute).padStart(2, '0')}:00.000Z`;

function legacy(items: OutboxItem[]) {
  const store = harness();
  store.set(KEY, JSON.stringify(items));
  return store;
}

test('RF-258 legacy (parked, then live): loaded, one live upsert with the newer payload at the older slot\'s place, the live one\'s attempts and backoff', async () => {
  const store = legacy([
    op({ entity: 'borehole', entityId: uid('bh'), payload: { d: 1 }, enqueuedAt: T(0) }),
    op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true, attempts: 1, refusal: 'permission', lastError: 'refused' }),
    op({ entityId: uid('b'), payload: { n: 1 }, enqueuedAt: T(2) }),
    op({ payload: { v: 2 }, enqueuedAt: T(3), attempts: 3, nextAttemptAt: 777_000 }),
  ]);
  const ob = new Outbox();

  for (const items of [all(ob), stored(store)]) {
    assert.deepEqual(
      items.map((i) => [i.entityId, i.payload]),
      [[uid('bh'), { d: 1 }], [uid('a'), { v: 2 }], [uid('b'), { n: 1 }]],
      'one upsert for the record, at the oldest slot\'s position'
    );
    const [, survivor] = items;
    assert.ok(!survivor.parked, 'live');
    assert.equal(survivor.attempts, 3);
    assert.equal(survivor.nextAttemptAt, 777_000);
    assert.ok(!survivor.refusal);
  }
  assert.equal(ob.parked().length, 0);
  assert.equal(ob.rearmPermissionRefused(), 0, 'nothing parked to re-arm');
  ob.retryParked();
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.log, [[uid('bh'), { d: 1 }], [uid('a'), { v: 2 }], [uid('b'), { n: 1 }]], 'the older payload is never sent');
});

test('RF-258 legacy (live, then parked, the parked one newer): the survivor carries the newer payload and is live with the live one\'s attempts and backoff', async () => {
  const store = legacy([
    op({ payload: { v: 1 }, enqueuedAt: T(1), attempts: 2, nextAttemptAt: 555_000 }),
    op({ payload: { v: 2 }, enqueuedAt: T(2), parked: true, attempts: 8, refusal: 'permission' }),
  ]);
  const ob = new Outbox();
  for (const items of [all(ob), stored(store)]) {
    assert.equal(items.length, 1);
    assert.deepEqual(items[0].payload, { v: 2 });
    assert.ok(!items[0].parked, 'live, because one of them was');
    assert.equal(items[0].attempts, 2);
    assert.equal(items[0].nextAttemptAt, 555_000);
    assert.ok(!items[0].refusal, 'a live item carries no refusal');
  }
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 2 }]);
});

test('RF-258 legacy (two live): loaded, the newer survives at the older slot\'s place, live', async () => {
  const store = legacy([
    op({ payload: { v: 1 }, enqueuedAt: T(1) }),
    op({ entityId: uid('b'), payload: { n: 1 }, enqueuedAt: T(2) }),
    op({ payload: { v: 2 }, enqueuedAt: T(3), attempts: 1, nextAttemptAt: 30_000 }),
  ]);
  const ob = new Outbox();
  for (const items of [all(ob), stored(store)]) {
    assert.deepEqual(items.map((i) => [i.entityId, i.payload, !!i.parked]), [
      [uid('a'), { v: 2 }, false],
      [uid('b'), { n: 1 }, false],
    ]);
  }
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 2 }], 'sent once, the newer payload');
});

test('RF-258 legacy (two live, the reviewer\'s order: the newer payload in the earlier slot): the server does not end on the older state', async () => {
  // What the earlier build left after the next edit folded into the older slot.
  legacy([op({ payload: { v: 3 }, enqueuedAt: T(5) }), op({ payload: { v: 2 }, enqueuedAt: T(2) })]);
  const ob = new Outbox();
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
});

test('RF-258 legacy (two parked): loaded, one upsert with the newer payload, still parked, with its own marks; un-parked, only it is sent', async () => {
  for (const [name, unpark] of Object.entries(UNPARK)) {
    const store = legacy([
      op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true, attempts: 8, lastError: 'network down' }),
      op({ entityId: uid('b'), payload: { n: 1 }, enqueuedAt: T(2) }),
      op({ payload: { v: 2 }, enqueuedAt: T(3), parked: true, attempts: 1, refusal: 'permission' }),
    ]);
    const ob = new Outbox();
    for (const items of [all(ob), stored(store)]) {
      assert.equal(upsertsOf(items, uid('a')).length, 1, name);
      const [survivor] = upsertsOf(items, uid('a'));
      assert.deepEqual(survivor.payload, { v: 2 });
      assert.equal(survivor.parked, true, 'all were parked: it stays parked');
      assert.equal(survivor.refusal, 'permission');
      assert.equal(survivor.attempts, 1);
    }
    assert.deepEqual(stored(store).map((i) => i.entityId), [uid('a'), uid('b')], 'at the oldest slot\'s position');
    assert.equal(ob.depth(), 1, 'the badge: only the other pipe is pending');

    unpark(ob);
    const s = server();
    await ob.drain(s.accept, NOW);
    assert.deepEqual(s.log, [[uid('a'), { v: 2 }], [uid('b'), { n: 1 }]], name);
    assert.equal(onDevice().depth() + onDevice().parked().length, 0, name);
  }
});

test('RF-258 legacy: on equal enqueuedAt the later in the queue survives', () => {
  for (const marks of [
    [{}, {}],
    [{ parked: true }, {}],
    [{}, { parked: true }],
    [{ parked: true }, { parked: true }],
  ] as Partial<OutboxItem>[][]) {
    const store = legacy([
      op({ payload: { v: 'first' }, enqueuedAt: T(1), ...marks[0] }),
      op({ payload: { v: 'second' }, enqueuedAt: T(1), ...marks[1] }),
    ]);
    const ob = new Outbox();
    assert.deepEqual(all(ob).map((i) => i.payload), [{ v: 'second' }], JSON.stringify(marks));
    assert.deepEqual(stored(store).map((i) => i.payload), [{ v: 'second' }]);
    assert.equal(ob.parked().length, marks.every((m) => m.parked) ? 1 : 0, JSON.stringify(marks));
  }
});

test('RF-258 legacy: three upserts of one record become one; the newest by enqueuedAt wherever it stood', async () => {
  for (const order of [
    [1, 2, 3],
    [3, 1, 2],
    [2, 3, 1],
  ]) {
    const store = legacy([
      op({ entity: 'borehole', entityId: uid('bh'), enqueuedAt: T(0) }),
      ...order.map((v) => op({ payload: { v }, enqueuedAt: T(v), parked: v !== 2 })),
      op({ entityId: uid('b'), enqueuedAt: T(9) }),
    ]);
    const ob = new Outbox();
    assert.deepEqual(
      stored(store).map((i) => [i.entity, i.entityId]),
      [['borehole', uid('bh')], ['pipeRecord', uid('a')], ['pipeRecord', uid('b')]],
      String(order)
    );
    const [survivor] = upsertsOf(all(ob), uid('a'));
    assert.deepEqual(survivor.payload, { v: 3 }, String(order));
    assert.ok(!survivor.parked, 'one of the three was live');
  }
});

test('RF-258 legacy: only upserts of the same record and entity type are merged; deletions, photo uploads and a same-id event stay', () => {
  const items = [
    op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true }),
    op({ op: 'delete', payload: {}, enqueuedAt: T(2) }),
    op({ op: 'upload', entity: 'photo', payload: { photoId: 'x' }, enqueuedAt: T(3) }),
    op({ entity: 'event', payload: { e: 1 }, enqueuedAt: T(4) }),
    op({ entityId: uid('b'), payload: { n: 1 }, enqueuedAt: T(5), parked: true }),
    op({ payload: { v: 2 }, enqueuedAt: T(6) }),
  ];
  const store = legacy(items);
  new Outbox();
  assert.deepEqual(
    stored(store).map((i) => [i.op, i.entity, i.entityId, i.payload, !!i.parked]),
    [
      ['upsert', 'pipeRecord', uid('a'), { v: 2 }, false],
      ['delete', 'pipeRecord', uid('a'), {}, false],
      ['upload', 'photo', uid('a'), { photoId: 'x' }, false],
      ['upsert', 'event', uid('a'), { e: 1 }, false],
      ['upsert', 'pipeRecord', uid('b'), { n: 1 }, true],
    ]
  );
});

test('RF-258 legacy: a stored queue with one upsert per record is loaded as it is and not rewritten', () => {
  const items = [
    op({ entity: 'borehole', entityId: uid('bh'), enqueuedAt: T(0) }),
    op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true, attempts: 8, lastError: 'x' }),
    op({ entityId: uid('b'), enqueuedAt: T(2), attempts: 2, nextAttemptAt: 99 }),
    op({ op: 'delete', entityId: uid('b'), enqueuedAt: T(3) }),
  ];
  const store = legacy(items);
  const raw = store.get(KEY);
  let writes = 0;
  const ls = (globalThis as unknown as { localStorage: { setItem: (k: string, v: string) => void } }).localStorage;
  const setItem = ls.setItem;
  ls.setItem = (k, v) => {
    writes += 1;
    setItem(k, v);
  };
  const ob = new Outbox();
  ls.setItem = setItem;
  assert.equal(writes, 0);
  assert.equal(store.get(KEY), raw);
  assert.deepEqual(all(ob).length, 4);
});

test('RF-258 legacy: a doubled queue whose items lack enqueuedAt, or hold a hostile one, still loads to one upsert per record without throwing', () => {
  for (const stamps of [
    [undefined, undefined],
    [T(1), undefined],
    [null, T(1)],
    [12345, 67890],
    [true, [T(1)]],
    ['', '__proto__'],
  ]) {
    const store = legacy([
      op({ payload: { v: 1 }, enqueuedAt: stamps[0] as never, parked: true }),
      op({ payload: { v: 2 }, enqueuedAt: stamps[1] as never }),
    ]);
    const ob = new Outbox();
    assert.equal(all(ob).length, 1, JSON.stringify(stamps));
    assert.equal(stored(store).length, 1, JSON.stringify(stamps));
    assert.ok(!all(ob)[0].parked, 'one was live');
  }
});

test('RF-258 legacy: a doubled queue with an enqueuedAt that cannot be turned into text does not stop the app from opening its queue', () => {
  // "A corrupt queue must not brick the app" (outbox.ts, `read`). JSON can hold
  // an object whose `toString` is not a function.
  for (const hostile of [{ toString: 'x' }, { toString: 1, valueOf: 2 }]) {
    legacy([
      op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true }),
      op({ payload: { v: 2 }, enqueuedAt: hostile as never }),
    ]);
    let ob!: Outbox;
    assert.doesNotThrow(() => (ob = new Outbox()), JSON.stringify(hostile));
    assert.ok(upsertsOf(all(ob), uid('a')).length <= 1, 'and never two upserts for the record');
  }
});

test('RF-258 legacy: a stored queue that is not a list, or not JSON, is an empty queue', () => {
  for (const raw of ['{', '{"a":1}', 'null', '"x"', '']) {
    const store = harness();
    store.set(KEY, raw);
    const ob = new Outbox();
    assert.equal(all(ob).length, 0, raw);
    assert.equal(ob.rearmPermissionRefused(), 0);
    ob.retryParked();
  }
});

test('RF-258 legacy: after loading a doubled queue, the next correction folds into the survivor: still one upsert, the correction is what is sent', async () => {
  legacy([
    op({ payload: { v: 1 }, enqueuedAt: T(1), parked: true, refusal: 'permission', attempts: 1 }),
    op({ payload: { v: 2 }, enqueuedAt: T(2) }),
  ]);
  const ob = new Outbox();
  ob.rearmPermissionRefused();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { v: 3 });
  assert.equal(all(onDevice()).length, 1);
  const s = server();
  await ob.drain(s.accept, NOW);
  assert.deepEqual(s.of(uid('a')), [{ v: 3 }]);
});

// --- the invariant, over random sequences ---------------------------------------------------------------

/** Deterministic PRNG (mulberry32): the same seed is the same sequence on every run. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RECORDS: [OutboxItem['entity'], string][] = [
  ['borehole', uid('r0')],
  ['pipeRecord', uid('r1')],
  ['pipeRecord', uid('r2')],
  ['event', uid('r2')], // shares its id with a pipe: two records
  ['shiftLog', uid('r3')],
];
const keyOf = (entity: string, entityId: string) => `${entity}:${entityId}`;

test('RF-258 property: over random enqueue/refuse/re-arm/retry/restart/drain sequences there is at most one upsert per record after every step, no send carries an older payload than an earlier send, and the server ends on the last payload enqueued', async () => {
  const SEEDS = 300;
  const STEPS = 60;
  for (let seed = 1; seed <= SEEDS; seed++) {
    const rand = prng(seed);
    const pick = <X>(xs: X[]): X => xs[Math.floor(rand() * xs.length)];
    const store = harness();
    let ob = new Outbox();
    const history: string[] = [];
    const where = () => `seed ${seed}, steps: ${history.join(' > ')}`;

    const lastEnqueued = new Map<string, number>();
    const lastSent = new Map<string, number>(); // highest version any send carried, accepted or not
    const held = new Map<string, number>(); // what the server accepted last
    let clock = NOW;

    const enqueue = () => {
      const [entity, entityId] = pick(RECORDS);
      const k = keyOf(entity, entityId);
      const v = (lastEnqueued.get(k) ?? 0) + 1;
      lastEnqueued.set(k, v);
      ob.enqueue('upsert', entity, entityId, { v });
      return k;
    };

    const check = () => {
      for (const [label, items] of [['memory', all(ob)], ['device', stored(store)]] as const) {
        const seen = new Set<string>();
        for (const item of items) {
          if (item.op !== 'upsert') continue;
          const k = keyOf(item.entity, item.entityId);
          assert.ok(!seen.has(k), `two upserts for ${k} in ${label}; ${where()}`);
          seen.add(k);
          assert.equal(
            (item.payload as { v: number }).v,
            lastEnqueued.get(k),
            `the upsert of ${k} in ${label} does not carry the newest payload; ${where()}`
          );
        }
      }
    };

    /** One round. Each send: accepted, a network failure, a permission refusal or another refusal; sometimes an edit arrives mid-send. */
    const round = async (outcomes: string[], editing: boolean) => {
      await ob.drain(async (item) => {
        const k = keyOf(item.entity, item.entityId);
        const v = (item.payload as { v: number }).v;
        assert.ok(v >= (lastSent.get(k) ?? 0), `${k}: v${v} sent after v${lastSent.get(k)}; ${where()}`);
        lastSent.set(k, v);
        if (editing && rand() < 0.3) {
          await Promise.resolve();
          history.push(`(mid-send edit ${enqueue()})`);
          check();
        }
        const outcome = pick(outcomes);
        if (outcome === 'network') throw new Error('network down');
        if (outcome === 'permission') throw new PermissionRefusedError('refused');
        if (outcome === 'refused') throw new PermanentSyncError('refused');
        held.set(k, v);
      }, clock);
    };

    for (let step = 0; step < STEPS; step++) {
      const action = pick(['enqueue', 'enqueue', 'enqueue', 'drain', 'drain', 'refuse', 'rearm', 'retry', 'restart']);
      clock += 7 * 3600 * 1000; // past every backoff
      if (action === 'enqueue') history.push(`enqueue ${enqueue()}`);
      else if (action === 'drain') {
        history.push('drain');
        await round(['ok', 'ok', 'network', 'permission', 'refused'], true);
      } else if (action === 'refuse') {
        history.push('refuse');
        await round(['permission', 'refused'], true);
      } else if (action === 'rearm') {
        history.push('rearm');
        ob.rearmPermissionRefused();
      } else if (action === 'retry') {
        history.push('retry');
        ob.retryParked();
      } else {
        history.push('restart');
        ob = new Outbox();
      }
      check();
    }

    // The connection and the membership come back: everything goes out.
    for (let i = 0; i < 5 && all(ob).length > 0; i++) {
      ob.retryParked();
      clock += 7 * 3600 * 1000;
      await round(['ok'], false);
      check();
    }
    assert.equal(all(ob).length, 0, `the queue empties; ${where()}`);
    assert.equal(stored(store).length, 0, `on the device too; ${where()}`);
    for (const [k, v] of lastEnqueued) {
      assert.equal(held.get(k), v, `the server holds v${held.get(k)} of ${k}, the last enqueued is v${v}; ${where()}`);
    }
  }
});

test('RF-258 property, with deletions: a record deleted and saved again never has two upserts, and no upsert of a version older than one already sent goes out', async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rand = prng(1000 + seed);
    const pick = <X>(xs: X[]): X => xs[Math.floor(rand() * xs.length)];
    harness();
    let ob = new Outbox();
    const version = new Map<string, number>();
    const lastSent = new Map<string, number>();
    let clock = NOW;
    for (let step = 0; step < 50; step++) {
      clock += 7 * 3600 * 1000;
      const action = pick(['upsert', 'upsert', 'upsert', 'delete', 'drain', 'refuse', 'rearm', 'retry', 'restart']);
      const [entity, entityId] = pick(RECORDS);
      const k = keyOf(entity, entityId);
      if (action === 'upsert') {
        version.set(k, (version.get(k) ?? 0) + 1);
        ob.enqueue('upsert', entity, entityId, { v: version.get(k) });
      } else if (action === 'delete') ob.enqueue('delete', entity, entityId, {});
      else if (action === 'drain' || action === 'refuse') {
        await ob.drain(async (item) => {
          if (item.op === 'upsert') {
            const ik = keyOf(item.entity, item.entityId);
            const v = (item.payload as { v: number }).v;
            assert.ok(v >= (lastSent.get(ik) ?? 0), `seed ${seed}: ${ik} v${v} after v${lastSent.get(ik)}`);
            lastSent.set(ik, v);
          }
          const outcome = action === 'refuse' ? pick(['permission', 'refused']) : pick(['ok', 'ok', 'network', 'permission']);
          if (outcome === 'network') throw new Error('network down');
          if (outcome === 'permission') throw new PermissionRefusedError('refused');
          if (outcome === 'refused') throw new PermanentSyncError('refused');
        }, clock);
      } else if (action === 'rearm') ob.rearmPermissionRefused();
      else if (action === 'retry') ob.retryParked();
      else ob = new Outbox();

      const seen = new Set<string>();
      for (const item of all(ob)) {
        if (item.op !== 'upsert') continue;
        const ik = keyOf(item.entity, item.entityId);
        assert.ok(!seen.has(ik), `seed ${seed}, step ${step} (${action}): two upserts for ${ik}`);
        seen.add(ik);
      }
    }
  }
});
