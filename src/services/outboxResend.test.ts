import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_ATTEMPTS,
  NoSessionError,
  Outbox,
  PermanentSyncError,
  SubscriptionHeldError,
  type OutboxItem,
} from './outbox';
import { DrillingStorage, getOutbox, resetOutbox, type RemoteSnapshot } from './storage';
import { createPullRunner, type PullResult } from './pullTransport';
import type { Borehole, PipeRecord } from '../types';

/**
 * F-2 second fix round, RF-252 (REVIEW_FINDINGS):
 *
 *   "a second upsert for a record whose first upsert is on the wire is folded
 *    into the same queue slot, and the slot is removed when the first send
 *    succeeds. The newer payload is never sent; the next download then puts
 *    the server's older row over the device's copy. ... Fix in F-2: an item
 *    changed while it is being sent stays queued and is sent again."
 *
 * Asserted here, as outcomes: what the server was given and in what order,
 * what is left queued (in memory and on the device), and what the round
 * reports. Every send is held by the test and released when it chooses; no
 * wall clock.
 *
 * Then the round tried against its neighbours: a download in flight (RF-234),
 * work discarded during the round (RF-243).
 */

function uid(tag: string): string {
  const hex = [...tag].reduce((a, c) => a + c.charCodeAt(0).toString(16), '').padEnd(12, '0').slice(0, 12);
  return `00000000-0000-4000-8000-${hex}`;
}

function memoryStorage() {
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
  return store;
}

/** Let every already-queued microtask and immediate run. No wall clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

interface Send {
  op: string;
  entity: string;
  entityId: string;
  /** The payload as it was when the transport was given the item. */
  payload: unknown;
  ok: () => Promise<void>;
  fail: (err: Error) => Promise<void>;
}

/** A round in which every send waits for the test: `sends` grows as items go on the wire. */
function wire(ob: Outbox, now: number = Date.now()) {
  const sends: Send[] = [];
  const round = ob.drain(
    (item: OutboxItem) =>
      new Promise<void>((resolve, reject) => {
        sends.push({
          op: item.op,
          entity: item.entity,
          entityId: item.entityId,
          payload: JSON.parse(JSON.stringify(item.payload ?? null)),
          ok: async () => {
            resolve();
            await settle();
          },
          fail: async (err) => {
            reject(err);
            await settle();
          },
        });
      }),
    now
  );
  return { sends, round, payloads: () => sends.map((s) => s.payload) };
}

const onDevice = () => new Outbox();
const A = uid('a');
const B = uid('b');

// --- the item on the wire is edited ---------------------------------------------------

test('RF-252: an upsert replaced while that same upsert is on the wire is sent again in the round: both payloads, in order, and the queue is empty', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  assert.deepEqual(w.payloads(), [{ depth: 24 }], 'precondition: the first payload is on the wire');

  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  assert.equal(ob.depth(), 1, 'still one slot for the record');
  await w.sends[0].ok();

  assert.deepEqual(w.payloads(), [{ depth: 24 }, { depth: 30 }], 'the newer payload goes out after the first send succeeded');
  assert.equal(w.sends[1].entityId, A);
  assert.equal(w.sends[1].op, 'upsert');
  await w.sends[1].ok();
  const result = await w.round;

  assert.equal(ob.depth(), 0, 'nothing is left queued');
  assert.equal(ob.parked().length, 0);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0, 'nor on the device');
  assert.equal(w.sends.length, 2, 'and it is not sent a third time');
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 }, 'one record sent, counted once');
});

test('RF-252: until the re-send completes the record is still queued, in memory and on the device, with the newer payload', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();

  // The first send has succeeded; the newer payload is on the wire now.
  assert.equal(w.sends.length, 2);
  assert.deepEqual(ob.pending().map((i) => i.payload), [{ depth: 30 }], 'the badge still counts it');
  assert.deepEqual(onDevice().pending().map((i) => i.payload), [{ depth: 30 }], 'an app closed now still has it to send');

  await w.sends[1].ok();
  await w.round;
  assert.equal(ob.depth(), 0);
});

test('RF-252: edited twice during one send, it is sent once more, with the last payload', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', A, { formation: 'Clay' });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', A, { formation: 'Sand' });
  ob.enqueue('upsert', 'pipeRecord', A, { formation: 'Granite' });
  await w.sends[0].ok();
  assert.deepEqual(w.payloads(), [{ formation: 'Clay' }, { formation: 'Granite' }]);
  await w.sends[1].ok();
  const result = await w.round;
  assert.equal(w.sends.length, 2, 'the state in between is never sent');
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
  assert.equal(ob.depth(), 0);
});

test('RF-252: edited again while the re-send is on the wire, it goes a third time; the round ends on a send with no edit during it', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', A, { v: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', A, { v: 2 });
  await w.sends[0].ok();
  ob.enqueue('upsert', 'pipeRecord', A, { v: 3 });
  await w.sends[1].ok();
  assert.deepEqual(w.payloads(), [{ v: 1 }, { v: 2 }, { v: 3 }]);
  await w.sends[2].ok();
  const result = await w.round;
  assert.equal(w.sends.length, 3);
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 }, 'still one record, counted once');
  assert.equal(ob.depth(), 0);
  assert.equal(onDevice().depth(), 0);
});

test('RF-252: the items behind it go after the re-send, in order, each once', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'pipeRecord', B, { n: 5 });
  ob.enqueue('upsert', 'event', uid('c'), {});
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  for (let i = 0; i < 4; i++) await w.sends[i]?.ok();
  const result = await w.round;
  assert.deepEqual(
    w.sends.map((s) => [s.entityId, s.payload]),
    [
      [A, { depth: 24 }],
      [A, { depth: 30 }],
      [B, { n: 5 }],
      [uid('c'), {}],
    ]
  );
  assert.deepEqual(result, { sent: 3, failed: 0, parked: 0 });
  assert.equal(ob.depth(), 0);
});

// --- what must not be sent again -------------------------------------------------------

test('an upsert that was not edited during its send is sent once', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  await w.sends[0].ok();
  const result = await w.round;
  assert.equal(w.sends.length, 1);
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
});

test('an edit made before the round (the item was waiting, not on the wire) does not make it go twice', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'borehole', A, { depth: 27 });
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  const w = wire(ob);
  await settle();
  await w.sends[0].ok();
  const result = await w.round;
  assert.deepEqual(w.payloads(), [{ depth: 30 }]);
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
});

test('an edit made in an earlier round (in flight, the send then failed) does not make the next round send it twice', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const first = wire(ob, 1_000);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await first.sends[0].fail(new Error('network down'));
  await first.round;
  assert.equal(first.sends.length, 1, 'a failed send is not followed by a re-send in the same round');

  const due = ob.pending()[0].nextAttemptAt;
  const second = wire(ob, due);
  await settle();
  await second.sends[0].ok();
  const result = await second.round;
  assert.deepEqual(second.payloads(), [{ depth: 30 }]);
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
  assert.equal(ob.depth(), 0);
});

test('an edit to another record during a send does not send the item on the wire again', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'pipeRecord', B, { n: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', B, { n: 2 });
  ob.enqueue('upsert', 'pipeRecord', uid('new'), {});
  await w.sends[0].ok();
  await w.sends[1].ok();
  await w.round;
  assert.deepEqual(w.sends.map((s) => [s.entityId, s.payload]), [
    [A, { depth: 24 }],
    [B, { n: 2 }],
  ]);
  assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('new')], 'work queued during the round waits for the next');
});

test('the same record id under another entity is another record: its edit does not re-send the item on the wire', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 1 });
  await w.sends[0].ok();
  await w.round;
  assert.equal(w.sends.length, 1);
  assert.deepEqual(ob.pending().map((i) => [i.entity, i.entityId]), [['pipeRecord', A]]);
});

// --- the re-send fails -------------------------------------------------------------------

test('RF-252: a re-send that fails is an ordinary failure: one attempt, backed off, and the newer payload stays queued', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const now = 5_000;
  const w = wire(ob, now);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].fail(new Error('network down'));
  const result = await w.round;

  assert.deepEqual(result, { sent: 0, failed: 1, parked: 0 }, 'not counted as sent: its last state did not arrive');
  for (const queue of [ob, onDevice()]) {
    const [item] = queue.pending();
    assert.equal(queue.pending().length, 1);
    assert.deepEqual(item.payload, { depth: 30 });
    assert.equal(item.attempts, 1);
    assert.ok(item.nextAttemptAt > now, 'it waits for its backoff');
    assert.equal(item.lastError, 'network down');
    assert.notEqual(item.parked, true);
  }

  // And the next round delivers it, once.
  const next = wire(ob, ob.pending()[0].nextAttemptAt);
  await settle();
  await next.sends[0].ok();
  assert.deepEqual(await next.round, { sent: 1, failed: 0, parked: 0 });
  assert.deepEqual(next.payloads(), [{ depth: 30 }]);
  assert.equal(ob.depth(), 0);
});

test('RF-252: a re-send refused for good parks the newer payload, never drops it', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].fail(new PermanentSyncError('refused'));
  const result = await w.round;
  assert.deepEqual(result, { sent: 0, failed: 1, parked: 1 });
  assert.deepEqual(ob.parked().map((i) => i.payload), [{ depth: 30 }]);
  assert.deepEqual(onDevice().parked().map((i) => i.payload), [{ depth: 30 }]);
});

test('RF-252: a re-send that finds no session leaves the newer payload queued with no attempt counted', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].fail(new NoSessionError('no session'));
  await w.round;
  const [item] = onDevice().pending();
  assert.deepEqual(item.payload, { depth: 30 });
  assert.equal(item.attempts, 0);
  assert.equal(item.nextAttemptAt, 0);
});

test('RF-252: a re-send held for the subscription leaves the newer payload queued, uncounted, and stops the round like any held item', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'pipeRecord', B, {});
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].fail(new SubscriptionHeldError('lapsed'));
  const result = await w.round;
  assert.deepEqual(result, { sent: 0, failed: 0, parked: 0 });
  assert.equal(w.sends.length, 2, 'nothing behind it is sent');
  assert.deepEqual(onDevice().pending().map((i) => [i.entityId, i.payload, i.attempts]), [
    [A, { depth: 30 }, 0],
    [B, {}, 0],
  ]);
});

test('the first send fails after an edit: nothing is sent again in the round and the newer payload waits', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].fail(new Error('network down'));
  const result = await w.round;
  assert.equal(w.sends.length, 1);
  assert.deepEqual(result, { sent: 0, failed: 1, parked: 0 });
  assert.deepEqual(onDevice().pending().map((i) => [i.payload, i.attempts]), [[{ depth: 30 }, 1]]);
});

test('a re-send that keeps failing is parked after MAX_ATTEMPTS with the newest payload, like any item', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  let now = 0;
  const w = wire(ob, now);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].fail(new Error('network down'));
  await w.round;
  for (let i = 1; i < MAX_ATTEMPTS; i++) {
    now = ob.pending()[0].nextAttemptAt;
    await ob.drain(async () => {
      throw new Error('network down');
    }, now);
  }
  assert.equal(ob.depth(), 0);
  assert.deepEqual(ob.parked().map((i) => [i.payload, i.attempts]), [[{ depth: 30 }, MAX_ATTEMPTS]]);
});

// --- edited in flight, then removed (RF-243) -----------------------------------------------

test('RF-252 against RF-243: edited in flight and then discarded, it is not sent again and does not come back', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'pipeRecord', B, {});
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  assert.equal(ob.discardWhere((i) => i.entityId === A), 1);
  await w.sends[0].ok();
  await w.sends[1].ok();
  const result = await w.round;
  assert.deepEqual(w.sends.map((s) => [s.entityId, s.payload]), [
    [A, { depth: 24 }],
    [B, {}],
  ], 'the discarded record\'s newer payload never leaves the device');
  assert.equal(ob.depth() + ob.parked().length, 0);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
  assert.equal(result.failed, 0);
});

test('RF-252 against RF-243: edited in flight and then the device cleared, nothing more is sent', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  ob.enqueue('upsert', 'pipeRecord', B, {});
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  ob.clear();
  await w.sends[0].ok();
  await w.round;
  assert.equal(w.sends.length, 1);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-252 against RF-243: discarded while its re-send is on the wire, it does not come back when that re-send fails', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  assert.equal(w.sends.length, 2, 'precondition: the re-send is on the wire');
  ob.discardWhere((i) => i.entityId === A);
  await w.sends[1].fail(new Error('network down'));
  await w.round;
  assert.equal(ob.depth() + ob.parked().length, 0);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-252 against RF-243: discarded in flight and queued again, the old slot is not re-sent; the new one waits for the next round', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 27 });
  ob.discardWhere((i) => i.entityId === A);
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.round;
  assert.deepEqual(w.payloads(), [{ depth: 24 }]);
  assert.deepEqual(onDevice().pending().map((i) => i.payload), [{ depth: 30 }], 'the work queued after the discard is not lost');
});

// --- a deletion queued while the upsert is on the wire ----------------------------------------

test('RF-252: a delete queued while the record\'s upsert is on the wire: the upsert is not sent again, the delete is queued and goes next', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('delete', 'pipeRecord', A, { n: 1 });
  await w.sends[0].ok();
  const result = await w.round;
  assert.equal(w.sends.length, 1, 'only the upsert that was already on the wire');
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
  assert.deepEqual(onDevice().pending().map((i) => [i.op, i.entityId]), [['delete', A]], 'the server may hold the record: the deletion must still reach it');

  const next = wire(ob);
  await settle();
  await next.sends[0].ok();
  await next.round;
  assert.deepEqual(next.sends.map((s) => s.op), ['delete']);
  assert.equal(ob.depth(), 0);
});

test('RF-252: edited and then deleted while the upsert is on the wire: the edit is never sent, the delete stays queued', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 2 });
  ob.enqueue('delete', 'pipeRecord', A, { n: 2 });
  await w.sends[0].ok();
  await w.round;
  assert.deepEqual(w.payloads(), [{ n: 1 }]);
  assert.deepEqual(onDevice().pending().map((i) => i.op), ['delete']);
});

test('RF-252: a delete queued while the upsert is on the wire is kept when that upsert fails; the upsert does not come back', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('delete', 'pipeRecord', A, { n: 1 });
  await w.sends[0].fail(new Error('network down'));
  await w.round;
  assert.deepEqual(onDevice().pending().map((i) => i.op), ['delete']);
  assert.equal(onDevice().parked().length, 0);
});

test('an upsert queued while the record\'s delete is on the wire is not folded into it: it is queued and goes after', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('delete', 'pipeRecord', A, { n: 1 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'pipeRecord', A, { n: 2 });
  await w.sends[0].ok();
  await w.round;
  assert.deepEqual(w.sends.map((s) => s.op), ['delete'], 'a delete is not sent twice');
  assert.deepEqual(onDevice().pending().map((i) => [i.op, i.payload]), [['upsert', { n: 2 }]]);
});

// --- the watch (RF-234) ----------------------------------------------------------------------

test('RF-252: edited in flight with a watch open, the record\'s id is still reported after the round', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  const watch = ob.watch();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  await w.sends[1].ok();
  await w.round;
  assert.equal(ob.depth(), 0);
  assert.deepEqual([...watch.ids()], [A]);
  watch.stop();
});

test('RF-252: a watch opened while the re-send is on the wire reports the record: its last state is not on the server yet', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  await w.sends[0].ok();
  assert.equal(w.sends.length, 2, 'precondition: the first send is done, the re-send is on the wire');
  const watch = ob.watch();
  await w.sends[1].ok();
  await w.round;
  assert.deepEqual([...watch.ids()], [A]);
  watch.stop();
});

test('RF-252: an edit in flight is told to the listeners, so the badge and the worker follow', async () => {
  memoryStorage();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', A, { depth: 24 });
  const w = wire(ob);
  await settle();
  let told = 0;
  const stop = ob.subscribe(() => void (told += 1));
  ob.enqueue('upsert', 'borehole', A, { depth: 30 });
  stop();
  assert.equal(told, 1);
  await w.sends[0].ok();
  await w.sends[1].ok();
  await w.round;
});

// --- with the device's records and a download in flight (RF-234) ------------------------------

const BH = '00000000-0000-4000-8000-0000000000a1';
const PIPE_4 = '00000000-0000-4000-8000-0000000000f4';
const T_OLD = '2026-12-12T19:39:43.000Z';
const T_MID = '2026-12-12T19:40:10.000Z';
const T_NEW = '2026-12-12T19:41:04.000Z';

function borehole(over: Partial<Borehole> = {}): Borehole {
  return {
    id: BH,
    name: 'BH-RESEND-01',
    project: 'Resend',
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

function snapshot(over: Partial<RemoteSnapshot> = {}): RemoteSnapshot {
  return { boreholes: [], pipeRecords: [], events: [], shiftLogs: [], deletedIds: [], ...over };
}

interface Request {
  answer: (result: PullResult | null) => void;
}

/** The real outbox, storage and pull runner, wired as the app wires them; the test answers each download. */
function device() {
  memoryStorage();
  resetOutbox();
  DrillingStorage.clearDemoData();
  getOutbox().clear();
  const requests: Request[] = [];
  const runner = createPullRunner({
    pull: () => new Promise<PullResult | null>((answer) => void requests.push({ answer })),
    readWatermark: () => DrillingStorage.getPullWatermark(),
    writeWatermark: (w) => DrillingStorage.setPullWatermark(w),
    merge: (s) => DrillingStorage.mergeRemote(s),
  });
  async function requestPull() {
    const before = requests.length;
    const done = runner();
    done.catch(() => undefined);
    await settle();
    assert.equal(requests.length, before + 1, 'the download request went out');
    return { request: requests[before], done };
  }
  async function answer(pull: { request: Request; done: Promise<boolean> }, s: RemoteSnapshot, watermark: string) {
    pull.request.answer({ snapshot: s, watermark });
    await pull.done;
    await settle();
  }
  return { requestPull, answer, pullNow: async (s: RemoteSnapshot, w: string) => answer(await requestPull(), s, w) };
}

const localBorehole = () => DrillingStorage.getBoreholes().find((b) => b.id === BH);
const localPipe = () => DrillingStorage.getPipeRecords(BH).find((p) => p.id === PIPE_4);
const depthsSent = (sends: Send[]) =>
  sends.filter((s) => s.entity === 'borehole').map((s) => (s.payload as Borehole).currentDepth);

test('RF-252, the reviewer\'s case on the device: depth 27 on the wire, 30 saved meanwhile: the server is given 27 and then 30, and nothing is left queued', async () => {
  const d = device();
  await d.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 27, updatedAt: T_MID }));
  const w = wire(getOutbox());
  await settle();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  for (let i = 0; i < 3; i++) await w.sends[i]?.ok();
  await w.round;
  assert.deepEqual(depthsSent(w.sends), [27, 30]);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
  assert.equal(localBorehole()?.currentDepth, 30);
});

test('RF-252 with a download in flight: asked while the first send is on the wire, answered after the round with the older row: the device keeps its copy', async () => {
  const d = device();
  await d.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 27, updatedAt: T_MID }));
  const w = wire(getOutbox());
  await settle();
  const pull = await d.requestPull();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  for (let i = 0; i < 3; i++) await w.sends[i]?.ok();
  await w.round;
  assert.deepEqual(depthsSent(w.sends), [27, 30]);

  await d.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 24, updatedAt: T_OLD })] }), T_OLD);
  assert.equal(localBorehole()?.currentDepth, 30);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0, 'and keeping it queued nothing');
});

test('RF-252 with a download in flight: asked while the re-send is on the wire, it brings the row as the first send left it: the device keeps its copy', async () => {
  const d = device();
  await d.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 27, updatedAt: T_MID }));
  const w = wire(getOutbox());
  await settle();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await w.sends[0].ok();
  assert.deepEqual(depthsSent(w.sends), [27, 30], 'precondition: the server holds 27, the 30 is on the wire');

  // The server is asked now: it answers with what the first send left there.
  const pull = await d.requestPull();
  await w.sends[1].ok();
  await w.round;
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
  await d.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 27, updatedAt: T_MID })] }), T_MID);

  assert.equal(localBorehole()?.currentDepth, 30, 'the row the first send left on the server must not replace the newer work');
});

test('RF-252 with a download in flight: a pipe corrected twice, the second time while the first correction is on the wire, keeps the last correction', async () => {
  const d = device();
  await d.pullNow(snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);
  DrillingStorage.savePipeRecord(pipe({ formation: 'Sand' }));
  const w = wire(getOutbox());
  await settle();
  const first = w.sends[0];
  const pull = await d.requestPull();
  DrillingStorage.savePipeRecord(pipe({ formation: 'Granite', remarks: 'second correction' }));
  // Release whatever goes on the wire until the round ends.
  let released = 0;
  const ended = w.round.then(() => true);
  await first.ok();
  released += 1;
  while (released < w.sends.length) {
    await w.sends[released].ok();
    released += 1;
  }
  assert.equal(await ended, true);

  const pipeSends = w.sends.filter((s) => s.entity === 'pipeRecord').map((s) => (s.payload as PipeRecord).formation);
  assert.equal(pipeSends[pipeSends.length - 1], 'Granite', `the last pipe payload the server was given: ${pipeSends}`);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);

  await d.answer(pull, snapshot({ boreholes: [borehole()], pipeRecords: [pipe()] }), T_OLD);
  assert.equal(localPipe()?.formation, 'Granite');
  assert.equal(localPipe()?.remarks, 'second correction');
});

test('RF-252 with a download in flight: the re-send fails; the download\'s older row does not replace the device\'s copy, which is still queued', async () => {
  const d = device();
  await d.pullNow(snapshot({ boreholes: [borehole({ currentDepth: 24 })] }), T_OLD);
  DrillingStorage.saveBorehole(borehole({ currentDepth: 27, updatedAt: T_MID }));
  const w = wire(getOutbox());
  await settle();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  await w.sends[0].ok();
  const pull = await d.requestPull();
  await w.sends[1].fail(new Error('network down'));
  await w.round;
  await d.answer(pull, snapshot({ boreholes: [borehole({ currentDepth: 27, updatedAt: T_MID })] }), T_MID);
  assert.equal(localBorehole()?.currentDepth, 30);
  const queued = getOutbox().pending().filter((i) => i.entity === 'borehole');
  assert.equal(queued.length, 1);
  assert.equal((queued[0].payload as Borehole).currentDepth, 30);
});

test('RF-252 against RF-243 on the device: a project edited while its upload is on the wire and then deleted sends nothing more of itself', async () => {
  device();
  DrillingStorage.saveBorehole(borehole({ currentDepth: 24 }));
  DrillingStorage.savePipeRecord(pipe({ synced: false }));
  const w = wire(getOutbox());
  await settle();
  assert.equal(w.sends.length, 1, 'precondition: one item of the project is on the wire');
  const onWire = w.sends[0];
  DrillingStorage.saveBorehole(borehole({ currentDepth: 30, updatedAt: T_NEW }));
  DrillingStorage.savePipeRecord(pipe({ synced: false, formation: 'Granite' }));
  DrillingStorage.deleteBorehole(BH);
  await onWire.ok();
  await w.round;
  assert.equal(w.sends.length, 1, `nothing after the item that was already on the wire: ${w.sends.map((s) => s.entity)}`);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});
