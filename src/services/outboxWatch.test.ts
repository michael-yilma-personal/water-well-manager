import assert from 'node:assert/strict';
import test from 'node:test';
import { Outbox, PermanentSyncError, type OutboxItem } from './outbox';

/**
 * F-2 criteria 1, 4 and 11: the two additions to the outbox.
 *
 *   `Outbox.watch()`        which records this device worked on since a moment
 *                           (RF-234), read by the download.
 *   `Outbox.discardWhere()` remove the queued work of a record that was removed
 *                           from the device for good (RF-232).
 *
 * Negative cases first: what a watch must not report, what a discard must not
 * touch.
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

const sorted = (ids: Set<string>) => [...ids].sort();
const sendAll = async (_item: OutboxItem) => undefined;

// --- watch: what it must not report -------------------------------------------

test('a watch on an empty queue reports nothing', () => {
  harness();
  const watch = new Outbox().watch();
  assert.deepEqual(sorted(watch.ids()), []);
  watch.stop();
});

test('a stopped watch reports nothing queued after the stop', () => {
  harness();
  const ob = new Outbox();
  const watch = ob.watch();
  ob.enqueue('upsert', 'pipeRecord', uid('before'), {});
  watch.stop();
  ob.enqueue('upsert', 'pipeRecord', uid('after'), {});
  ob.enqueue('delete', 'event', uid('after-del'), {});

  assert.deepEqual(sorted(watch.ids()), [uid('before')]);
});

test('stopping a watch twice is harmless and does not stop another watch', () => {
  harness();
  const ob = new Outbox();
  const first = ob.watch();
  const second = ob.watch();
  first.stop();
  first.stop();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});

  assert.deepEqual(sorted(first.ids()), []);
  assert.deepEqual(sorted(second.ids()), [uid('bh')]);
  second.stop();
});

test('a watch does not report a record that was sent before the watch began', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('sent-earlier'), {});
  await ob.drain(sendAll, Date.now());

  const watch = ob.watch();
  assert.deepEqual(sorted(watch.ids()), [], 'having been edited here once does not mark a record for ever');
  watch.stop();
});

test('a watch does not report work the queue refused: demo data and a non-uuid id', () => {
  harness();
  const ob = new Outbox();
  const watch = ob.watch();
  const errors = console.error;
  console.error = () => undefined;
  try {
    assert.equal(ob.enqueue('upsert', 'borehole', uid('demo'), { isDemo: true }), null);
    assert.equal(ob.enqueue('upsert', 'borehole', 'bh-1786022504143', {}), null);
  } finally {
    console.error = errors;
  }
  assert.deepEqual(sorted(watch.ids()), []);
  watch.stop();
});

test('the set a watch hands out is a copy: changing it changes nothing the watch reports', () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});
  const watch = ob.watch();

  const handed = watch.ids();
  handed.clear();
  handed.add(uid('forged'));

  assert.deepEqual(sorted(watch.ids()), [uid('bh')]);
  watch.stop();
});

test('two watches are independent: each reports only from its own start', () => {
  harness();
  const ob = new Outbox();
  const early = ob.watch();
  ob.enqueue('upsert', 'pipeRecord', uid('one'), {});
  early.stop();
  const late = ob.watch();
  ob.enqueue('upsert', 'pipeRecord', uid('two'), {});

  assert.deepEqual(sorted(early.ids()), [uid('one')]);
  assert.deepEqual(sorted(late.ids()), [uid('one'), uid('two')].sort(), 'one is still unsent when the late watch starts');
  late.stop();
});

// --- watch: what it must report -------------------------------------------------

test('a watch starts with every record unsent at that moment, pending and parked', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('parked'), {});
  await ob.drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(ob.parked().length, 1, 'precondition: parked');
  ob.enqueue('upsert', 'borehole', uid('pending'), {});

  const watch = ob.watch();
  assert.deepEqual(sorted(watch.ids()), [uid('parked'), uid('pending')].sort());
  watch.stop();
});

test('a record unsent when the watch began is still reported after it was sent', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});
  const watch = ob.watch();
  await ob.drain(sendAll, Date.now());
  assert.equal(ob.depth(), 0, 'precondition: the queue is empty');

  assert.deepEqual(sorted(watch.ids()), [uid('bh')]);
  watch.stop();
});

test('a record queued and sent entirely while the watch is open is reported', async () => {
  harness();
  const ob = new Outbox();
  const watch = ob.watch();
  ob.enqueue('upsert', 'pipeRecord', uid('p'), {});
  await ob.drain(sendAll, Date.now());

  assert.deepEqual(sorted(watch.ids()), [uid('p')]);
  watch.stop();
  assert.deepEqual(sorted(watch.ids()), [uid('p')], 'the ids seen so far stay readable after stop');
});

test('a deletion queued while the watch is open is reported, also when it cancelled an unsent upsert', () => {
  harness();
  const ob = new Outbox();
  const watch = ob.watch();
  ob.enqueue('upsert', 'pipeRecord', uid('made-then-deleted'), {});
  ob.enqueue('delete', 'pipeRecord', uid('made-then-deleted'), {});
  ob.enqueue('delete', 'event', uid('deleted'), {});

  assert.deepEqual(sorted(watch.ids()), [uid('deleted'), uid('made-then-deleted')].sort());
  watch.stop();
});

test('a watch reports the record\'s id, not the operation\'s', () => {
  harness();
  const ob = new Outbox();
  const watch = ob.watch();
  const item = ob.enqueue('upsert', 'pipeRecord', uid('rec'), {});

  assert.notEqual(item, null);
  assert.equal(watch.ids().has(uid('rec')), true);
  assert.equal(watch.ids().has((item as OutboxItem).id), false);
  watch.stop();
});

test('a watch is not persisted: nothing about it is written to the device', () => {
  const store = harness();
  const ob = new Outbox();
  const before = [...store.keys()].sort();
  const watch = ob.watch();
  watch.stop();
  assert.deepEqual([...store.keys()].sort(), before);
});

// --- discardWhere: what it must not touch -----------------------------------------

test('discardWhere leaves every item the match does not accept, in order and unchanged', () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('keep-1'), { n: 1 });
  ob.enqueue('upsert', 'pipeRecord', uid('drop'), { n: 2 });
  ob.enqueue('delete', 'event', uid('keep-2'), { n: 3 });
  const before = JSON.parse(JSON.stringify(ob.pending())) as OutboxItem[];

  const removed = ob.discardWhere((item) => item.entityId === uid('drop'));

  assert.equal(removed, 1);
  assert.deepEqual(
    JSON.parse(JSON.stringify(ob.pending())),
    before.filter((i) => i.entityId !== uid('drop'))
  );
});

test('discardWhere with a match that accepts nothing removes nothing, writes nothing and tells nobody', () => {
  const store = harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});
  const stored = store.get('wwdm_outbox');
  let told = 0;
  ob.subscribe(() => void told++);

  assert.equal(ob.discardWhere(() => false), 0);

  assert.equal(ob.depth(), 1);
  assert.equal(store.get('wwdm_outbox'), stored);
  assert.equal(told, 0);
});

test('discardWhere on an empty queue returns 0', () => {
  harness();
  assert.equal(new Outbox().discardWhere(() => true), 0);
});

test('discardWhere does not un-park or re-arm what it keeps', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('pkeep'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('pdrop'), {});
  await ob.drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  assert.equal(ob.parked().length, 2);

  assert.equal(ob.discardWhere((i) => i.entityId === uid('pdrop')), 1);

  assert.deepEqual(ob.parked().map((i) => i.entityId), [uid('pkeep')]);
  assert.equal(ob.depth(), 0, 'the kept parked item did not become pending');
  assert.equal(ob.parked()[0].attempts, 1);
});

// --- discardWhere: what it must do -------------------------------------------------

test('discardWhere removes pending and parked matches alike and returns how many', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'pipeRecord', uid('parked'), { boreholeId: 'x' });
  await ob.drain(async () => {
    throw new PermanentSyncError('refused');
  }, Date.now());
  ob.enqueue('upsert', 'event', uid('pending'), { boreholeId: 'x' });
  ob.enqueue('upsert', 'event', uid('other'), { boreholeId: 'y' });

  const removed = ob.discardWhere((i) => (i.payload as { boreholeId?: string }).boreholeId === 'x');

  assert.equal(removed, 2);
  assert.equal(ob.parked().length, 0);
  assert.deepEqual(ob.pending().map((i) => i.entityId), [uid('other')]);
});

test('discardWhere is written to the device: a restarted app does not find the work again', () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('drop'), {});
  ob.enqueue('upsert', 'borehole', uid('keep'), {});
  ob.discardWhere((i) => i.entityId === uid('drop'));

  const restarted = new Outbox();
  assert.deepEqual(restarted.pending().map((i) => i.entityId), [uid('keep')]);
});

test('discardWhere tells the listeners, so the badge follows at once', () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});
  const depths: number[] = [];
  ob.subscribe(() => void depths.push(ob.depth()));

  ob.discardWhere(() => true);

  assert.deepEqual(depths, [0], 'told once, and the count the listener reads is already the new one');
});

test('a listener that throws does not stop discardWhere', () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('bh'), {});
  ob.subscribe(() => {
    throw new Error('listener broke');
  });
  assert.equal(ob.discardWhere(() => true), 1);
  assert.equal(ob.depth(), 0);
});

// --- discardWhere against an upload in flight ---------------------------------------

test('an item discarded while its own upload is in flight does not come back when that upload fails', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upload', 'photo', uid('photo'), { fileName: 'a.jpg' });
  ob.enqueue('upsert', 'pipeRecord', uid('keep'), {});

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const draining = ob.drain(async (item) => {
    if (item.entityId === uid('photo')) {
      await gate;
      throw new Error('network down');
    }
  }, Date.now());

  ob.discardWhere((i) => i.entity === 'photo');
  release();
  await draining;

  assert.equal(ob.pending().some((i) => i.entity === 'photo'), false);
  assert.equal(ob.parked().some((i) => i.entity === 'photo'), false);
  assert.equal(new Outbox().pending().some((i) => i.entity === 'photo'), false, 'nor on the device');
});

test('an item discarded while its own upload is in flight stays gone when that upload succeeds, and the rest is intact', async () => {
  harness();
  const ob = new Outbox();
  ob.enqueue('upload', 'photo', uid('photo'), { fileName: 'a.jpg' });

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const draining = ob.drain(async () => {
    await gate;
  }, Date.now());

  ob.discardWhere((i) => i.entity === 'photo');
  ob.enqueue('upsert', 'pipeRecord', uid('queued-meanwhile'), {});
  release();
  await draining;

  assert.deepEqual(new Outbox().pending().map((i) => i.entityId), [uid('queued-meanwhile')]);
});

test('work discarded while an earlier item is uploading is not sent by that same round', async () => {
  // RF-232: "an upload left behind would create or update, on the server, a
  // project the person has just deleted". The round took its list before the
  // delete; what was discarded since must not go out with it.
  harness();
  const ob = new Outbox();
  ob.enqueue('upsert', 'borehole', uid('other-bh'), {});
  ob.enqueue('upsert', 'borehole', uid('del-bh'), {});
  ob.enqueue('upsert', 'pipeRecord', uid('del-pi'), { boreholeId: uid('del-bh') });

  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const attempted: string[] = [];
  const draining = ob.drain(async (item) => {
    attempted.push(item.entityId);
    if (item.entityId === uid('other-bh')) await gate;
  }, Date.now());

  // The person deletes the project while the first upload is on the wire.
  ob.discardWhere((i) => i.entityId === uid('del-bh') || i.entityId === uid('del-pi'));
  release();
  const result = await draining;

  assert.deepEqual(attempted, [uid('other-bh')], 'the discarded work was sent after it was discarded');
  assert.equal(result.sent, 1);
});
