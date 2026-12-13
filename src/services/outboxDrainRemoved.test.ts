import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_ATTEMPTS, Outbox, PermanentSyncError, type OutboxItem } from './outbox';

/**
 * F-2 fix round, RF-243:
 *
 *   "Work discarded by Delete Current Project is still uploaded by a drain
 *    already in flight ... The server then holds a project the person just
 *    deleted. Fix: before each send, `drain` skips an item no longer in the
 *    queue (also covers `clear()`)."
 *
 * Interface: an item removed from the queue during the round is not sent
 * (`discardWhere`, `clear()`, `discardParked()`).
 *
 * And what the skip must not do: drop, skip or lose work that is still (or
 * again) in the queue (RF-245 re-arms parked work while a round may be running).
 */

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
  return store;
}

/** A round whose first send waits for `release()`; `sent` lists what the transport was given. */
function heldRound(ob: Outbox, first: string, fail: (item: OutboxItem) => Error | null = () => null) {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const sent: { entityId: string; payload: unknown }[] = [];
  const round = ob.drain(async (item) => {
    sent.push({ entityId: item.entityId, payload: JSON.parse(JSON.stringify(item.payload ?? null)) });
    if (item.entityId === first) await gate;
    const err = fail(item);
    if (err) throw err;
  }, Date.now());
  return { release, round, sent, ids: () => sent.map((s) => s.entityId) };
}

const onDevice = () => new Outbox();

// --- removed during the round: not sent ----------------------------------------------

test('clear() during a round: nothing still waiting is sent after it', async () => {
  harness();
  const ob = new Outbox();
  for (const t of ['a', 'b', 'c']) ob.enqueue('upsert', 'pipeRecord', uid(t), { n: t });
  const r = heldRound(ob, uid('a'));
  ob.clear();
  r.release();
  const result = await r.round;
  assert.deepEqual(r.ids(), [uid('a')], 'only the item already on the wire');
  assert.deepEqual(result, { sent: 1, failed: 0, parked: 0 });
  assert.equal(ob.depth(), 0);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0, 'and nothing is written back to the device');
});

test('clear() during a round: the item on the wire does not come back when its upload fails, pending or parked', async () => {
  for (const err of [new Error('network down'), new PermanentSyncError('refused')]) {
    harness();
    const ob = new Outbox();
    ob.enqueue('upsert', 'borehole', uid('a'), {});
    ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
    const r = heldRound(ob, uid('a'), (item) => (item.entityId === uid('a') ? err : null));
    ob.clear();
    r.release();
    await r.round;
    assert.deepEqual(r.ids(), [uid('a')]);
    assert.equal(ob.pending().length + ob.parked().length, 0, err.message);
    assert.equal(onDevice().pending().length + onDevice().parked().length, 0, err.message);
  }
});

test('discardWhere during a round: of several items waiting, only the discarded ones are skipped, the rest go in order', async () => {
  harness();
  const ob = new Outbox();
  for (const t of ['a', 'gone1', 'keep1', 'gone2', 'keep2']) ob.enqueue('upsert', 'pipeRecord', uid(t), {});
  const r = heldRound(ob, uid('a'));
  assert.equal(ob.discardWhere((i) => i.entityId === uid('gone1') || i.entityId === uid('gone2')), 2);
  r.release();
  const result = await r.round;
  assert.deepEqual(r.ids(), [uid('a'), uid('keep1'), uid('keep2')]);
  assert.deepEqual(result, { sent: 3, failed: 0, parked: 0 }, 'a skipped item is neither sent nor failed');
  assert.equal(ob.depth(), 0);
});

test('a skipped item is not counted as a failure, is not parked, and is not written back', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('gone'), {});
  const r = heldRound(ob, uid('a'));
  ob.discardWhere((i) => i.entityId === uid('gone'));
  r.release();
  const result = await r.round;
  assert.equal(result.failed, 0);
  assert.equal(result.parked, 0);
  assert.equal(ob.parked().length, 0);
  assert.deepEqual(onDevice().pending(), []);
});

test('discardParked() during a round: an item that failed for good earlier in the round and was then discarded stays gone', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('refused'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('slow'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('last'), {});
  const r = heldRound(ob, uid('slow'), (item) =>
    item.entityId === uid('refused') ? new PermanentSyncError('refused') : null
  );
  // `refused` is parked by now (it is first); the round waits on `slow`.
  await Promise.resolve();
  await new Promise((done) => setTimeout(done, 0));
  assert.equal(ob.parked().length, 1, 'precondition: parked during this round');
  ob.discardParked();
  r.release();
  const result = await r.round;
  assert.deepEqual(r.ids(), [uid('refused'), uid('slow'), uid('last')], 'sent once each, the parked one not again');
  assert.equal(result.parked, 1);
  assert.equal(ob.parked().length, 0);
  assert.equal(onDevice().parked().length + onDevice().pending().length, 0);
});

// --- still in the queue: must be sent, must not be lost ----------------------------------

test('discardParked() during a round does not stop the work still waiting from being sent', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('parked'), {});
  await ob.drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  const r = heldRound(ob, uid('a'));
  ob.discardParked();
  r.release();
  const result = await r.round;
  assert.deepEqual(r.ids(), [uid('a'), uid('b')]);
  assert.equal(result.sent, 2);
  assert.equal(ob.depth(), 0);
});

test('discardParked() during a round: an item that then fails keeps its attempt and backoff, in memory and on the device', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  const r = heldRound(ob, uid('a'), (item) => (item.entityId === uid('b') ? new Error('network down') : null));
  ob.discardParked();
  r.release();
  const result = await r.round;
  assert.deepEqual(result, { sent: 1, failed: 1, parked: 0 });
  const [left] = ob.pending();
  assert.equal(left.entityId, uid('b'));
  assert.equal(left.attempts, 1);
  assert.equal(left.lastError, 'network down');
  const [stored] = onDevice().pending();
  assert.equal(stored.entityId, uid('b'));
  assert.equal(stored.attempts, 1);
  assert.ok(stored.nextAttemptAt > 0);
});

test('a discard that matches nothing during a round changes nothing: every item is sent', async () => {
  harness();
  const ob = new Outbox();
  for (const t of ['a', 'b', 'c']) ob.enqueue('upsert', 'pipeRecord', uid(t), {});
  const r = heldRound(ob, uid('a'));
  assert.equal(ob.discardWhere(() => false), 0);
  r.release();
  assert.deepEqual((await r.round).sent, 3);
  assert.deepEqual(r.ids(), [uid('a'), uid('b'), uid('c')]);
});

test('a record discarded and queued again during the round is not lost: the old payload is never sent, the new one waits and goes with the next round', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('x'), { depth: 6 });
  const r = heldRound(ob, uid('a'));
  ob.discardWhere((i) => i.entityId === uid('x'));
  const again = ob.enqueue('upsert', 'pipeRecord', uid('x'), { depth: 12 });
  r.release();
  await r.round;

  assert.equal(
    r.sent.some((s) => s.entityId === uid('x') && (s.payload as { depth: number }).depth === 6),
    false,
    'the discarded payload went out'
  );
  const sentInRound = r.sent.some((s) => s.entityId === uid('x'));
  if (!sentInRound) {
    assert.deepEqual(ob.pending().map((i) => i.id), [again!.id], 'it is still queued');
    assert.deepEqual(onDevice().pending().map((i) => i.entityId), [uid('x')], 'and on the device');
    const next = heldRound(ob, 'none');
    next.release();
    assert.equal((await next.round).sent, 1);
    assert.deepEqual(next.sent, [{ entityId: uid('x'), payload: { depth: 12 } }]);
  }
  assert.equal(ob.depth(), 0);
});

test('an item put back under the same operation id during the round is still sent, once, with what the queue holds', async () => {
  // The skip compares operation ids. Whatever restores an item (the device's
  // stored queue read again) restores it under its own id.
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('x'), { depth: 6 });
  const saved = store.get('wwdm_outbox')!;
  const r = heldRound(ob, uid('a'));
  ob.discardWhere((i) => i.entityId === uid('x'));
  // Put back exactly as it was stored, under the same id.
  const xStored = (JSON.parse(saved) as OutboxItem[]).find((i) => i.entityId === uid('x'))!;
  (ob as unknown as { items: OutboxItem[] }).items.push(xStored);
  r.release();
  const result = await r.round;
  assert.deepEqual(r.ids(), [uid('a'), uid('x')], 'an item that is in the queue was skipped');
  assert.equal(result.sent, 2);
  assert.equal(ob.depth(), 0, 'a sent item is still queued: it would be sent twice');
  assert.equal(onDevice().depth(), 0);
});

test('an upsert edited while it waits in the round goes out once, with the latest payload', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('x'), { depth: 6 });
  const r = heldRound(ob, uid('a'));
  ob.enqueue('upsert', 'pipeRecord', uid('x'), { depth: 12 });
  r.release();
  await r.round;
  assert.deepEqual(r.sent.filter((s) => s.entityId === uid('x')), [{ entityId: uid('x'), payload: { depth: 12 } }]);
  assert.equal(ob.depth(), 0);
});

test('work queued during a round is not dropped by it: it is pending afterwards', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  const r = heldRound(ob, uid('a'));
  ob.enqueue('upsert', 'pipeRecord', uid('new'), {});
  r.release();
  await r.round;
  const waiting = ob.pending().map((i) => i.entityId);
  assert.deepEqual(waiting.filter((x) => x !== uid('new')), []);
  assert.equal(r.ids().includes(uid('new')) || waiting.includes(uid('new')), true, 'sent or still queued, never lost');
  assert.deepEqual(onDevice().pending().map((i) => i.entityId), waiting);
});

test('RF-245: parked work re-armed while a round is running is not lost: pending afterwards, sent by the next round', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('parked'), { depth: 6 });
  await ob.drain(async () => {
    throw new PermanentSyncError('membership deactivated');
  }, Date.now());
  assert.equal(ob.parked().length, 1, 'precondition');
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  const r = heldRound(ob, uid('a'));
  ob.retryParked();
  r.release();
  await r.round;
  if (!r.ids().includes(uid('parked'))) {
    assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('parked')]);
    assert.equal(ob.pending()[0].attempts, 0);
    assert.equal(onDevice().pending().length, 1, 'written to the device as pending');
    assert.equal(onDevice().parked().length, 0);
    const next = heldRound(ob, 'none');
    next.release();
    assert.equal((await next.round).sent, 1);
  }
  assert.equal(ob.depth() + ob.parked().length, 0);
});

test('RF-245: an item refused for good while the rest was being re-armed is parked, not dropped; a second re-arm sends it', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('a'), {});
  const r = heldRound(ob, uid('a'), () => new PermanentSyncError('membership deactivated'));
  ob.retryParked(); // nothing parked yet: the refusal is still on the wire
  r.release();
  const result = await r.round;
  assert.equal(result.parked, 1);
  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('a')]);
  ob.retryParked();
  assert.equal((await ob.drain(async () => undefined, Date.now())).sent, 1);
});

test('an ordinary round is unchanged: every due item sent once in order, a failure parks after MAX_ATTEMPTS', async () => {
  harness();
  const ob = new Outbox();
  for (const t of ['a', 'b', 'c']) ob.enqueue('upsert', 'pipeRecord', uid(t), {});
  const seen: string[] = [];
  const result = await ob.drain(async (item) => {
    seen.push(item.entityId);
    if (item.entityId === uid('b')) throw new Error('network down');
  }, Date.now());
  assert.deepEqual(seen, [uid('a'), uid('b'), uid('c')]);
  assert.deepEqual(result, { sent: 2, failed: 1, parked: 0 });
  let now = Date.now();
  for (let i = 1; i < MAX_ATTEMPTS; i++) {
    now += 7 * 3600 * 1000;
    await ob.drain(async () => {
      throw new Error('network down');
    }, now);
  }
  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('b')]);
});
