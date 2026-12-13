import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_ATTEMPTS,
  Outbox,
  PermanentSyncError,
  PermissionRefusedError,
  SubscriptionHeldError,
  type OutboxItem,
} from './outbox';
import { createSupabaseTransport } from './syncTransport';
import { createPhotoTransport } from './photoTransport';

/**
 * F-2 second fix round, RF-257 (REVIEW_FINDINGS; the Test Engineer's D-3):
 *
 *   "records refused and parked while the membership was deactivated, when
 *    the re-read after the refusal already finds it active (the lost notice
 *    never shown), stay "Not Sent" until the badge is pressed. ... Fix: work
 *    parked by a permission refusal is re-armed once when the read that
 *    follows finds the membership active; a second refusal parks it for good
 *    (no loop)."
 *
 * Interface: `PermissionRefusedError extends PermanentSyncError`, thrown for
 * Postgres 42501 and for the photo storage policy refusal;
 * `Outbox.rearmPermissionRefused(): number`.
 *
 * Negative cases carry the weight: what is never re-armed, and that nothing is
 * re-armed twice.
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

const refusedForPermission = async () => {
  throw new PermissionRefusedError('new row violates row-level security policy');
};
const refusedOtherwise = async () => {
  throw new PermanentSyncError('check constraint violated');
};
const networkDown = async () => {
  throw new Error('network down');
};
const accepted = async () => undefined;

/** Fail `how` for the listed records, accept the rest. */
const only =
  (ids: string[], how: (item: OutboxItem) => Promise<void>) =>
  async (item: OutboxItem) => {
    if (ids.includes(item.entityId)) await how(item);
  };

const onDevice = () => new Outbox();
const NOW = 1_000_000;

// --- the error --------------------------------------------------------------------------------

test('a permission refusal is a permanent failure: the item parks on the first attempt, never dropped', async () => {
  harness();
  const err = new PermissionRefusedError('refused');
  assert.ok(err instanceof PermanentSyncError);
  assert.ok(err instanceof Error);
  assert.equal(err.message, 'refused');

  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { n: 1 });
  const result = await ob.drain(refusedForPermission, NOW);
  assert.deepEqual(result, { sent: 0, failed: 1, parked: 1 });
  assert.equal(ob.depth(), 0);
  assert.deepEqual(ob.parked().map((i) => [i.entityId, i.payload, i.attempts]), [[uid('a'), { n: 1 }, 1]]);
  assert.equal(onDevice().parked().length, 1, 'parked on the device too');
});

test('the record transport reports Postgres 42501 as a permission refusal, and no other permanent code as one', async () => {
  const send = (error: { code?: string; message: string }) =>
    createSupabaseTransport({
      getClient: () =>
        ({ from: () => ({ upsert: () => Promise.resolve({ error }) }) }) as never,
      getUserId: async () => '11111111-2222-3333-4444-555555555555',
    })({
      id: 'op-1',
      op: 'upsert',
      entity: 'borehole',
      entityId: uid('a'),
      payload: { id: uid('a'), name: 'BH', gpsCoordinates: { lat: 0, lng: 0 } },
      attempts: 0,
      enqueuedAt: '2026-12-12T08:00:00.000Z',
      nextAttemptAt: 0,
    });

  await assert.rejects(send({ code: '42501', message: 'new row violates row-level security policy' }), (err: Error) => {
    assert.ok(err instanceof PermissionRefusedError, `${err.name}: ${err.message}`);
    return true;
  });
  for (const code of ['23514', '23502', '22P02']) {
    await assert.rejects(send({ code, message: 'refused' }), (err: Error) => {
      assert.ok(err instanceof PermanentSyncError, `${code}: ${err.name}`);
      assert.ok(!(err instanceof PermissionRefusedError), `${code} is not a permission refusal`);
      return true;
    });
  }
  // The subscription's refusal and a failure with no code are neither.
  await assert.rejects(send({ code: 'SS002', message: 'lapsed' }), (err: Error) => err instanceof SubscriptionHeldError);
  await assert.rejects(
    send({ message: 'fetch failed' }),
    (err: Error) => !(err instanceof PermanentSyncError) && !(err instanceof SubscriptionHeldError)
  );
});

test('the photo transport reports a storage policy refusal as a permission refusal, a lapse as held, and a network failure as neither', async () => {
  const req = (result: unknown) => {
    const r: { result: unknown; onsuccess?: () => void } = { result };
    queueMicrotask(() => r.onsuccess?.());
    return r;
  };
  const db = { transaction: () => ({ objectStore: () => ({ get: () => req({ content: 'AAAA' }) }) }) };
  const g = globalThis as Record<string, unknown>;
  g.indexedDB = { open: () => req(db) };
  g.window = g;

  const send = (message: string, access: string) =>
    createPhotoTransport({
      getClient: () => ({ storage: { from: () => ({ upload: async () => ({ error: { message } }) }) } }) as never,
      getUserId: async () => '11111111-2222-3333-4444-555555555555',
      getAccess: () => access,
    } as never)({
      id: 'op-1',
      op: 'upload',
      entity: 'photo',
      entityId: uid('p'),
      payload: { photoId: 'p1' },
      attempts: 0,
      enqueuedAt: '2026-12-12T08:00:00.000Z',
      nextAttemptAt: 0,
    });

  await assert.rejects(
    send('new row violates row-level security policy', 'full'),
    (err: Error) => err instanceof PermissionRefusedError
  );
  await assert.rejects(
    send('new row violates row-level security policy', 'read_only'),
    (err: Error) => err instanceof SubscriptionHeldError && !(err instanceof PermanentSyncError)
  );
  await assert.rejects(send('fetch failed', 'full'), (err: Error) => !(err instanceof PermanentSyncError));
});

// --- re-armed once -----------------------------------------------------------------------------

test('RF-257: work parked by a permission refusal is re-armed: pending again, due at once, attempts cleared, payload and order intact', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), { depth: 30 });
  ob.enqueue('upsert', 'pipeRecord', uid('p1'), { n: 1 });
  ob.enqueue('upload', 'photo', uid('ph'), { photoId: 'x' });
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.parked().length, 3, 'precondition: all parked');

  assert.equal(ob.rearmPermissionRefused(), 3);

  for (const queue of [ob, onDevice()]) {
    assert.equal(queue.parked().length, 0);
    assert.deepEqual(
      queue.pending().map((i) => [i.entityId, i.payload, i.attempts, i.nextAttemptAt]),
      [
        [uid('bh'), { depth: 30 }, 0, 0],
        [uid('p1'), { n: 1 }, 0, 0],
        [uid('ph'), { photoId: 'x' }, 0, 0],
      ]
    );
  }
  // And a round then sends them, in order.
  const sent: string[] = [];
  const result = await ob.drain(async (i) => void sent.push(i.entityId), NOW);
  assert.deepEqual(sent, [uid('bh'), uid('p1'), uid('ph')]);
  assert.deepEqual(result, { sent: 3, failed: 0, parked: 0 });
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-257: a second call re-arms nothing, whether or not a round ran in between', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  assert.equal(ob.rearmPermissionRefused(), 0, 'nothing is parked any more');
  assert.equal(ob.depth(), 1, 'and the record is queued once, not twice');
});

test('RF-257: refused again after its one automatic try, the item is parked for good: no loop', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { n: 1 });
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  const again = await ob.drain(refusedForPermission, NOW);
  assert.deepEqual(again, { sent: 0, failed: 1, parked: 1 });

  for (let i = 0; i < 5; i++) assert.equal(ob.rearmPermissionRefused(), 0, `call ${i + 2}`);
  assert.equal(ob.depth(), 0);
  assert.deepEqual(ob.parked().map((i) => [i.entityId, i.payload]), [[uid('a'), { n: 1 }]], 'kept for the badge, never dropped');
});

test('RF-257: the app\'s loop ends: refuse, read active, re-arm, refuse again sends each record twice and then stops', async () => {
  harness();
  const ob = new Outbox();
  for (const t of ['a', 'b', 'c']) ob.enqueue('upsert', 'pipeRecord', uid(t), {});
  let sends = 0;
  let rounds = 0;
  // What the app does after a round that parked something, with a membership that reads active every time.
  for (;;) {
    const result = await ob.drain(async () => {
      sends += 1;
      throw new PermissionRefusedError('refused');
    }, NOW);
    rounds += 1;
    assert.ok(rounds < 20, 'the loop must end');
    if (result.parked === 0 || ob.rearmPermissionRefused() === 0) break;
  }
  assert.equal(sends, 6, 'each of the three records: its own try and one automatic second try');
  assert.equal(ob.parked().length, 3);
});

test('RF-257: that it was re-armed once survives a reload: parked again, a restarted app does not re-arm it', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);

  // The app restarts between the re-arm and the round that refuses it again.
  const restarted = onDevice();
  assert.equal(restarted.depth(), 1);
  await restarted.drain(refusedForPermission, NOW);
  assert.equal(restarted.rearmPermissionRefused(), 0);
  assert.equal(onDevice().rearmPermissionRefused(), 0, 'nor after another restart');
  assert.equal(onDevice().parked().length, 1);
});

test('RF-257: a permission refusal survives a reload: parked by one run of the app, re-armed by the next, once', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), { n: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('b'), { n: 2 });
  await ob.drain(only([uid('a')], refusedForPermission), NOW);

  const restarted = onDevice();
  assert.equal(restarted.parked().length, 1, 'precondition: a was refused for permission, b was sent');
  assert.equal(restarted.rearmPermissionRefused(), 1);
  assert.equal(restarted.rearmPermissionRefused(), 0);
  assert.deepEqual(onDevice().pending().map((i) => i.entityId), [uid('a')]);
});

// --- what is never re-armed ---------------------------------------------------------------------

test('RF-257: only permission-refused items are re-armed: other parked items stay parked, untouched', async () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('perm'), { n: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('check'), { n: 2 });
  ob.enqueue('upsert', 'pipeRecord', uid('net'), { n: 3 });
  // One refused for permission, one for a constraint, one never getting through.
  const byRecord = async (item: OutboxItem) => {
    if (item.entityId === uid('perm')) return refusedForPermission();
    if (item.entityId === uid('check')) return refusedOtherwise();
    return networkDown();
  };
  let now = NOW;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await ob.drain(byRecord, now);
    now = ob.pending()[0]?.nextAttemptAt ?? now;
  }
  assert.deepEqual(ob.parked().map((i) => i.entityId).sort(), [uid('check'), uid('net'), uid('perm')].sort(), 'precondition');
  const others = () =>
    JSON.stringify((JSON.parse(store.get('wwdm_outbox')!) as OutboxItem[]).filter((i) => i.entityId !== uid('perm')));
  const before = others();

  assert.equal(ob.rearmPermissionRefused(), 1);

  assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('perm')]);
  assert.deepEqual(ob.parked().map((i) => i.entityId).sort(), [uid('check'), uid('net')].sort());
  assert.equal(others(), before, 'the other parked items are exactly as they were on the device');
});

test('RF-257: an item refused for good for any other reason is never re-armed, however often it is asked', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedOtherwise, NOW);
  for (let i = 0; i < 3; i++) assert.equal(ob.rearmPermissionRefused(), 0);
  assert.equal(ob.parked().length, 1);
  assert.equal(ob.depth(), 0);
  assert.equal(onDevice().rearmPermissionRefused(), 0, 'nor after a reload');
});

test('RF-257: an item given up on after MAX_ATTEMPTS network failures is never re-armed', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  let now = NOW;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await ob.drain(networkDown, now);
    now = ob.pending()[0]?.nextAttemptAt ?? now;
  }
  assert.equal(ob.parked().length, 1, 'precondition');
  assert.equal(ob.rearmPermissionRefused(), 0);
  assert.equal(ob.parked()[0].attempts, MAX_ATTEMPTS);
});

test('RF-257: a plain object that merely says `permission` without being permanent does not park, so there is nothing to re-arm', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(async () => {
    throw Object.assign(new Error('odd'), { permission: true });
  }, NOW);
  assert.equal(ob.parked().length, 0);
  assert.equal(ob.rearmPermissionRefused(), 0);
  assert.equal(ob.pending()[0].attempts, 1, 'an ordinary failure');
});

test('RF-257: pending work is not touched by a re-arm: its attempts and backoff stand', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('perm'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('slow'), {});
  await ob.drain(async (item) => {
    if (item.entityId === uid('perm')) throw new PermissionRefusedError('refused');
    throw new Error('network down');
  }, NOW);
  const slow = () => ob.pending().find((i) => i.entityId === uid('slow'))!;
  const { attempts, nextAttemptAt } = slow();
  assert.ok(attempts === 1 && nextAttemptAt > NOW, 'precondition: backed off');

  assert.equal(ob.rearmPermissionRefused(), 1);
  assert.equal(slow().attempts, attempts);
  assert.equal(slow().nextAttemptAt, nextAttemptAt);
});

test('RF-257: with nothing to re-arm the call returns 0, writes nothing to the device and tells nobody', async () => {
  const store = harness();
  const ob = new Outbox();
  assert.equal(ob.rearmPermissionRefused(), 0, 'an empty queue');
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  await ob.drain(only([uid('a')], refusedOtherwise), NOW);
  const before = JSON.stringify([...store.entries()]);
  let writes = 0;
  const real = (globalThis as unknown as { localStorage: { setItem: (k: string, v: string) => void } }).localStorage;
  const setItem = real.setItem;
  real.setItem = (k, v) => {
    writes += 1;
    setItem(k, v);
  };
  assert.equal(ob.rearmPermissionRefused(), 0);
  real.setItem = setItem;
  assert.equal(writes, 0);
  assert.equal(JSON.stringify([...store.entries()]), before);
});

test('RF-257: after its one automatic try, an item refused for another reason is parked as that, and is not re-armed', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  await ob.drain(refusedOtherwise, NOW);
  assert.equal(ob.parked().length, 1);
  assert.equal(ob.rearmPermissionRefused(), 0);
});

test('RF-257: an item whose automatic try fails on the network keeps its turn in the queue, and is not re-armed a second time when refused later', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  await ob.drain(networkDown, NOW);
  assert.equal(ob.depth(), 1, 'a network failure does not park it');
  await ob.drain(refusedForPermission, ob.pending()[0].nextAttemptAt);
  assert.equal(ob.parked().length, 1);
  assert.equal(ob.rearmPermissionRefused(), 0, 'it had its automatic try');
});

// --- against the badge press (retryParked) ----------------------------------------------------

test('RF-257 against the badge: the badge re-arms first, then the re-arm finds nothing parked: each record is queued once', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  await ob.drain(refusedForPermission, NOW);
  ob.retryParked();
  assert.equal(ob.rearmPermissionRefused(), 0);
  assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('a'), uid('b')]);
  const sent: string[] = [];
  await ob.drain(async (i) => void sent.push(i.entityId), NOW);
  assert.deepEqual(sent, [uid('a'), uid('b')], 'each sent once');
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-257 against the badge: the re-arm first, then the badge: each record is queued once and sent once', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 2);
  ob.retryParked();
  const sent: string[] = [];
  await ob.drain(async (i) => void sent.push(i.entityId), NOW);
  assert.deepEqual(sent, [uid('a'), uid('b')]);
  assert.equal(ob.depth() + ob.parked().length, 0);
});

test('RF-257 against the badge: an item refused again after the badge re-armed it is not re-armed for ever: the automatic tries end', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  ob.retryParked(); // the badge, before the account read answered
  let automatic = 0;
  for (let i = 0; i < 10; i++) {
    await ob.drain(refusedForPermission, NOW);
    automatic += ob.rearmPermissionRefused();
  }
  assert.ok(automatic <= 1, `at most its one automatic try, got ${automatic}`);
  assert.equal(ob.parked().length, 1);
});

test('RF-257 against the badge: an item that used its automatic try is not given another by a later badge press and refusal', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  await ob.drain(refusedForPermission, NOW);
  ob.retryParked();
  await ob.drain(refusedForPermission, NOW);
  assert.equal(ob.rearmPermissionRefused(), 0);
  assert.equal(ob.parked().length, 1);
  // The badge still works: someone asking gets another go.
  ob.retryParked();
  assert.equal(ob.depth(), 1);
  await ob.drain(accepted, NOW);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-257 against the badge: after the badge, an item that then fails for another reason for good is not re-armed as a permission refusal', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  ob.retryParked();
  await ob.drain(refusedOtherwise, NOW);
  assert.equal(ob.rearmPermissionRefused(), 0);
  assert.equal(ob.parked().length, 1);
});

test('RF-257 against the badge: after the badge, an item given up on after MAX_ATTEMPTS network failures is not re-armed as a permission refusal', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  await ob.drain(refusedForPermission, NOW);
  ob.retryParked();
  let now = NOW;
  for (let i = 0; i < MAX_ATTEMPTS; i++) {
    await ob.drain(networkDown, now);
    now = ob.pending()[0]?.nextAttemptAt ?? now;
  }
  assert.equal(ob.parked().length, 1, 'precondition: parked by the network, not by permission');
  assert.equal(ob.rearmPermissionRefused(), 0);
});

// --- while a round is running --------------------------------------------------------------------

test('RF-257: re-armed while a round is running, the work is not lost: pending afterwards, sent by the next round', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('perm'), { n: 1 });
  await ob.drain(refusedForPermission, NOW);
  ob.enqueue('upsert', 'pipeRecord', uid('other'), {});

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const sent: string[] = [];
  const round = ob.drain(async (item) => {
    sent.push(item.entityId);
    await gate;
  }, NOW);
  assert.equal(ob.rearmPermissionRefused(), 1);
  release();
  await round;

  assert.deepEqual(sent, [uid('other')], 'the round took its list before the re-arm');
  assert.deepEqual(onDevice().pending().map((i) => [i.entityId, i.payload]), [[uid('perm'), { n: 1 }]]);
  const next: string[] = [];
  await ob.drain(async (i) => void next.push(i.entityId), NOW);
  assert.deepEqual(next, [uid('perm')]);
  assert.equal(onDevice().depth() + onDevice().parked().length, 0);
});

test('RF-257: an item parked for permission during a round and re-armed before the round ends is still there afterwards, re-armed', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('a'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('b'), {});
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const round = ob.drain(async (item) => {
    if (item.entityId === uid('a')) throw new PermissionRefusedError('refused');
    await gate;
  }, NOW);
  for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
  assert.equal(ob.parked().length, 1, 'precondition: a is parked, b is on the wire');
  assert.equal(ob.rearmPermissionRefused(), 1);
  release();
  await round;
  assert.deepEqual(onDevice().pending().map((i) => i.entityId), [uid('a')]);
  assert.equal(onDevice().parked().length, 0);
  assert.equal(onDevice().rearmPermissionRefused(), 0);
});
