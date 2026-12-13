import assert from 'node:assert/strict';
import test from 'node:test';
import { Outbox, PermanentSyncError, type OutboxItem, type OutboxWatch } from './outbox';
import { createPullRunner, withoutRecords, type PullResult } from './pullTransport';
import type { RemoteSnapshot } from './storage';
import type { Borehole, DrillingEvent, PipeRecord, ShiftLog } from '../types';

/**
 * F-2 criteria 1 and 11 (RF-234): the pull's part of "a download never puts an
 * older copy over newer work on the device", at the level of the two exports:
 *
 *   `withoutRecords(snapshot, ids)`  pure; the snapshot without those records.
 *   `createPullRunner(deps)`         with the optional `deps.getOutbox`.
 *
 * and the watermark sentence of criterion 1:
 *
 *   "the watermark is held back when a withheld row's work was already
 *    uploaded; rows withheld because they are still queued or parked come back
 *    when their own upload moves `modified_at`"
 *
 * `pullRace.test.ts` drives the same thing through the real storage; here the
 * runner is given its queue, so what it asks of the queue is on record.
 */

function uid(tag: string): string {
  const hex = [...tag].reduce((a, c) => a + c.charCodeAt(0).toString(16), '').padEnd(12, '0').slice(0, 12);
  return `00000000-0000-4000-8000-${hex}`;
}

const A = uid('aaaaaa');
const B = uid('bbbbbb');
const C = uid('cccccc');
const D = uid('dddddd');
const E = uid('eeeeee');

const W0 = '2026-12-12T19:00:00.000Z';
const W1 = '2026-12-12T19:39:43.000Z';
const W2 = '2026-12-12T19:41:04.000Z';

const row = <T>(id: string, extra: object = {}) => ({ id, ...extra }) as unknown as T;

function snap(over: Partial<RemoteSnapshot> = {}): RemoteSnapshot {
  return { boreholes: [], pipeRecords: [], events: [], shiftLogs: [], deletedIds: [], ...over };
}

function installLocalStorage() {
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
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

// --- withoutRecords ------------------------------------------------------------

test('withoutRecords with no ids removes nothing and reports 0', () => {
  const s = snap({
    boreholes: [row<Borehole>(A)],
    pipeRecords: [row<PipeRecord>(B)],
    events: [row<DrillingEvent>(C)],
    shiftLogs: [row<ShiftLog>(D)],
    deletedIds: [E],
  });
  const out = withoutRecords(s, new Set());
  assert.deepEqual(out.snapshot, s);
  assert.equal(out.withheld, 0);
});

test('withoutRecords with ids that are not in the snapshot removes nothing', () => {
  const s = snap({ boreholes: [row<Borehole>(A)], deletedIds: [B] });
  const out = withoutRecords(s, new Set([C, D, 'not-a-uuid', '']));
  assert.deepEqual(out.snapshot, s);
  assert.equal(out.withheld, 0);
});

test('withoutRecords does not match on anything but the whole id', () => {
  const s = snap({ boreholes: [row<Borehole>(A)], pipeRecords: [row<PipeRecord>(B, { boreholeId: A })] });
  const out = withoutRecords(s, new Set([A.slice(0, 20), A.toUpperCase() === A ? 'x' : A.toUpperCase()]));
  assert.equal(out.withheld, 0);
  assert.equal(out.snapshot.boreholes.length, 1);
});

test('withoutRecords removes a borehole by its own id only: its pipes and events stay', () => {
  const s = snap({
    boreholes: [row<Borehole>(A)],
    pipeRecords: [row<PipeRecord>(B, { boreholeId: A })],
    events: [row<DrillingEvent>(C, { boreholeId: A })],
  });
  const out = withoutRecords(s, new Set([A]));
  assert.deepEqual(out.snapshot.boreholes, []);
  assert.equal(out.snapshot.pipeRecords.length, 1);
  assert.equal(out.snapshot.events.length, 1);
  assert.equal(out.withheld, 1);
});

test('withoutRecords removes the records from every list, live or deleted, and counts each row', () => {
  const s = snap({
    boreholes: [row<Borehole>(A), row<Borehole>(E)],
    pipeRecords: [row<PipeRecord>(B)],
    events: [row<DrillingEvent>(C)],
    shiftLogs: [row<ShiftLog>(D)],
    deletedIds: [uid('ffffff'), uid('gggggg')],
  });
  const out = withoutRecords(s, new Set([A, B, C, D, uid('ffffff')]));
  assert.deepEqual(out.snapshot, snap({ boreholes: [row<Borehole>(E)], deletedIds: [uid('gggggg')] }));
  assert.equal(out.withheld, 5);
});

test('withoutRecords keeps the order of what it leaves', () => {
  const s = snap({ pipeRecords: [row<PipeRecord>(A), row<PipeRecord>(B), row<PipeRecord>(C), row<PipeRecord>(D)] });
  const out = withoutRecords(s, new Set([B]));
  assert.deepEqual(out.snapshot.pipeRecords.map((p) => p.id), [A, C, D]);
});

test('withoutRecords is pure: the snapshot and the set given are left as they were', () => {
  const s = snap({
    boreholes: [row<Borehole>(A)],
    pipeRecords: [row<PipeRecord>(B)],
    deletedIds: [C],
  });
  const copy = JSON.parse(JSON.stringify(s)) as RemoteSnapshot;
  const ids = new Set([A, B, C]);
  Object.freeze(s.boreholes);
  Object.freeze(s.pipeRecords);
  Object.freeze(s.deletedIds);
  Object.freeze(s);

  const out = withoutRecords(s, ids);

  assert.deepEqual(s, copy);
  assert.deepEqual([...ids].sort(), [A, B, C].sort());
  assert.notEqual(out.snapshot, s);
  assert.equal(out.withheld, 3);
});

// --- createPullRunner, given its queue -------------------------------------------

interface Rig {
  outbox: Outbox;
  run: () => Promise<boolean>;
  merged: RemoteSnapshot[];
  written: string[];
  asked: (string | null)[];
  watches: { started: number; stopped: number };
  /** Hand the pending request its answer. */
  answer: (result: PullResult | null) => void;
  fail: (error: Error) => void;
  watermark: { value: string | null };
}

function rig(startWatermark: string | null = W0): Rig {
  installLocalStorage();
  const outbox = new Outbox();
  const watches = { started: 0, stopped: 0 };
  const merged: RemoteSnapshot[] = [];
  const written: string[] = [];
  const asked: (string | null)[] = [];
  const watermark = { value: startWatermark };
  const waiting: { answer: (r: PullResult | null) => void; fail: (e: Error) => void }[] = [];

  const counted = {
    pending: () => outbox.pending(),
    parked: () => outbox.parked(),
    watch: (): OutboxWatch => {
      const real = outbox.watch();
      watches.started += 1;
      let stopped = false;
      return {
        ids: () => real.ids(),
        stop: () => {
          if (!stopped) watches.stopped += 1;
          stopped = true;
          real.stop();
        },
      };
    },
  };

  const run = createPullRunner({
    pull: (since) =>
      new Promise<PullResult | null>((answer, fail) => {
        asked.push(since);
        waiting.push({ answer, fail });
      }),
    readWatermark: () => watermark.value,
    writeWatermark: (w) => {
      written.push(w);
      watermark.value = w;
    },
    merge: (s) => void merged.push(s),
    getOutbox: () => counted,
  });

  return {
    outbox,
    run,
    merged,
    written,
    asked,
    watches,
    watermark,
    answer: (result) => waiting.shift()!.answer(result),
    fail: (error) => waiting.shift()!.fail(error),
  };
}

const sendAll = async (_item: OutboxItem) => undefined;
const refuseAll = async () => {
  throw new PermanentSyncError('refused');
};

// Negative cases first: what must not be merged, what must not be written.

test('a download the server refused merges nothing, writes no watermark and leaves no watch open', async () => {
  const r = rig();
  const done = r.run();
  await settle();
  r.fail(new Error('permission denied'));

  await assert.rejects(done, /permission denied/);
  assert.deepEqual(r.merged, []);
  assert.deepEqual(r.written, []);
  assert.deepEqual(r.watches, { started: 1, stopped: 1 });
});

test('a pull that throws before it returns a promise leaves no watch open either', async () => {
  installLocalStorage();
  const outbox = new Outbox();
  let stopped = 0;
  const run = createPullRunner({
    pull: () => {
      throw new Error('broke at once');
    },
    readWatermark: () => null,
    writeWatermark: () => assert.fail('no watermark'),
    merge: () => assert.fail('no merge'),
    getOutbox: () => ({
      pending: () => outbox.pending(),
      parked: () => outbox.parked(),
      watch: () => {
        const real = outbox.watch();
        return { ids: real.ids, stop: () => void (stopped++, real.stop()) };
      },
    }),
  });
  await assert.rejects(run(), /broke at once/);
  assert.equal(stopped, 1);
});

test('a watermark that cannot be read leaves no watch open', async () => {
  installLocalStorage();
  const outbox = new Outbox();
  let started = 0;
  let stopped = 0;
  const run = createPullRunner({
    pull: async () => assert.fail('not asked'),
    readWatermark: () => {
      throw new Error('storage broke');
    },
    writeWatermark: () => assert.fail('no watermark'),
    merge: () => assert.fail('no merge'),
    getOutbox: () => ({
      pending: () => outbox.pending(),
      parked: () => outbox.parked(),
      watch: () => {
        started++;
        const real = outbox.watch();
        return { ids: real.ids, stop: () => void (stopped++, real.stop()) };
      },
    }),
  });
  await assert.rejects(run(), /storage broke/);
  assert.equal(stopped, started, 'every watch that was started was stopped');
});

test('a download with nothing to do (no session) merges nothing, resolves false and leaves no watch open', async () => {
  const r = rig();
  const done = r.run();
  await settle();
  r.answer(null);

  assert.equal(await done, false);
  assert.deepEqual(r.merged, []);
  assert.deepEqual(r.written, []);
  assert.deepEqual(r.watches, { started: 1, stopped: 1 });
});

test('a failed download shields nothing afterwards: work queued after it failed is not on any watch', async () => {
  const r = rig();
  const failed = r.run();
  await settle();
  r.fail(new Error('network down'));
  await assert.rejects(failed);

  // Queued and sent after the failure, before the next download is asked for.
  r.outbox.enqueue('upsert', 'borehole', A, {});
  await r.outbox.drain(sendAll, Date.now());

  const next = r.run();
  await settle();
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { status: 'completed' })] }), watermark: W1 });
  assert.equal(await next, true);

  assert.equal(r.merged.length, 1);
  assert.deepEqual(r.merged[0].boreholes.map((b) => b.id), [A], 'the server copy is applied');
  assert.deepEqual(r.written, [W1]);
  assert.deepEqual(r.watches, { started: 2, stopped: 2 });
});

test('the watch is open while the request is out and stopped once the download is dealt with', async () => {
  const r = rig();
  const done = r.run();
  await settle();
  assert.deepEqual(r.watches, { started: 1, stopped: 0 }, 'open while the request is out');
  r.answer({ snapshot: snap(), watermark: W1 });
  await done;
  assert.deepEqual(r.watches, { started: 1, stopped: 1 });
});

test('a row whose work was uploaded while the download was in flight is not merged and the watermark is held back', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, { currentDepth: 30 });
  const done = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());
  assert.equal(r.outbox.depth(), 0, 'precondition: uploaded');

  r.answer({
    snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 24 }), row<Borehole>(B)] }),
    watermark: W1,
  });
  assert.equal(await done, true);

  assert.deepEqual(r.merged[0].boreholes.map((b) => b.id), [B], 'only the untouched row is merged');
  assert.deepEqual(r.written, [], 'the watermark must not move past a row the device declined');
  assert.equal(r.watermark.value, W0);
});

test('a deletion uploaded while the download was in flight: the server\'s still-live row is not merged and the watermark is held back', async () => {
  const r = rig(W0);
  const done = r.run();
  await settle();
  r.outbox.enqueue('delete', 'pipeRecord', A, {});
  await r.outbox.drain(sendAll, Date.now());

  r.answer({ snapshot: snap({ pipeRecords: [row<PipeRecord>(A)] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].pipeRecords, []);
  assert.deepEqual(r.written, []);
});

test('an upstream deletion of a record whose work was uploaded in flight is not applied by this download', async () => {
  const r = rig(W0);
  const done = r.run();
  await settle();
  r.outbox.enqueue('upsert', 'event', A, {});
  await r.outbox.drain(sendAll, Date.now());

  r.answer({ snapshot: snap({ deletedIds: [A, B] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].deletedIds, [B]);
  assert.deepEqual(r.written, [], 'it arrives with the next download instead');
});

test('after the watermark was held back, the next download asks the same window again and then moves on', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const raced = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 24 })] }), watermark: W1 });
  await raced;

  const next = r.run();
  await settle();
  assert.deepEqual(r.asked, [W0, W0], 'asked from the same point');
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 30 })] }), watermark: W2 });
  await next;

  assert.deepEqual(r.merged[1].boreholes.map((b) => b.id), [A], 'the server copy arrives with the later download');
  assert.deepEqual(r.written, [W2]);
});

test('a row withheld because its work is still queued does not hold the watermark', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const done = r.run();
  await settle();
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A), row<Borehole>(B)] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].boreholes.map((b) => b.id), [B]);
  assert.deepEqual(r.written, [W1]);
  assert.equal(r.outbox.depth(), 1, 'and it is still queued');
});

test('a row withheld because its work is parked does not hold the watermark', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'pipeRecord', A, {});
  await r.outbox.drain(refuseAll, Date.now());
  assert.equal(r.outbox.parked().length, 1, 'precondition: parked');

  const done = r.run();
  await settle();
  r.answer({ snapshot: snap({ pipeRecords: [row<PipeRecord>(A)] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].pipeRecords, []);
  assert.deepEqual(r.written, [W1], 'a parked record would otherwise stop every later download for ever');
});

test('one withheld row still queued and another already uploaded: the watermark is held back', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const done = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());
  r.outbox.enqueue('upsert', 'pipeRecord', B, {});

  r.answer({
    snapshot: snap({ boreholes: [row<Borehole>(A)], pipeRecords: [row<PipeRecord>(B), row<PipeRecord>(C)] }),
    watermark: W1,
  });
  await done;

  assert.deepEqual(r.merged[0].boreholes, []);
  assert.deepEqual(r.merged[0].pipeRecords.map((p) => p.id), [C]);
  assert.deepEqual(r.written, []);
});

test('a record uploaded in flight and then changed again, still queued when the answer comes: withheld, watermark moves', async () => {
  // Its own second upload moves modified_at, so it comes down afterwards.
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, { currentDepth: 30 });
  const done = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());
  r.outbox.enqueue('upsert', 'borehole', A, { currentDepth: 36 });

  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 24 })] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].boreholes, []);
  assert.deepEqual(r.written, [W1]);
});

test('work uploaded in flight for a record the download did not return does not hold the watermark', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const done = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());

  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(B)] }), watermark: W1 });
  await done;

  assert.deepEqual(r.merged[0].boreholes.map((b) => b.id), [B]);
  assert.deepEqual(r.written, [W1], 'nothing was declined, so nothing is owed');
});

test('a download with no work on the device is merged whole and its watermark written', async () => {
  const r = rig(W0);
  const s = snap({ boreholes: [row<Borehole>(A)], pipeRecords: [row<PipeRecord>(B)], deletedIds: [C] });
  const done = r.run();
  await settle();
  r.answer({ snapshot: s, watermark: W1 });
  await done;

  assert.deepEqual(r.merged, [s]);
  assert.deepEqual(r.written, [W1]);
});

test('a download that returns no watermark writes none, raced or not', async () => {
  const r = rig(null);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const done = r.run();
  await settle();
  await r.outbox.drain(sendAll, Date.now());
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A)] }), watermark: null });

  assert.equal(await done, true);
  assert.deepEqual(r.written, []);
  assert.deepEqual(r.merged[0].boreholes, []);
});

test('the snapshot the server returned is not altered by the runner', async () => {
  const r = rig(W0);
  r.outbox.enqueue('upsert', 'borehole', A, {});
  const s = snap({ boreholes: [row<Borehole>(A), row<Borehole>(B)], deletedIds: [A] });
  const copy = JSON.parse(JSON.stringify(s)) as RemoteSnapshot;
  const done = r.run();
  await settle();
  r.answer({ snapshot: s, watermark: W1 });
  await done;

  assert.deepEqual(s, copy);
});

// --- two downloads overlapping ----------------------------------------------------

test('two downloads overlapping: each has its own watch, both are stopped, and the one asked first still withholds', async () => {
  const r = rig(W0);
  const first = r.run(); // asked before the work
  await settle();
  r.outbox.enqueue('upsert', 'borehole', A, { currentDepth: 30 });
  await r.outbox.drain(sendAll, Date.now());
  const second = r.run(); // asked after the upload: A is not its business
  await settle();
  assert.deepEqual(r.watches, { started: 2, stopped: 0 });

  // The second answers first, with the row as uploaded.
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 24 })] }), watermark: W1 });
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A, { currentDepth: 30 })] }), watermark: W2 });
  await Promise.all([first, second]);

  assert.deepEqual(r.watches, { started: 2, stopped: 2 });
  const fromFirst = r.merged.find((m) => m.boreholes.length === 0);
  const fromSecond = r.merged.find((m) => m.boreholes.length === 1);
  assert.notEqual(fromFirst, undefined, 'the download asked before the upload withheld the row');
  assert.equal((fromSecond?.boreholes[0] as unknown as { currentDepth: number }).currentDepth, 30);
  assert.deepEqual(r.written, [W2], 'only the download that declined nothing moved the watermark');
});

test('two downloads overlapping, the first failing: the second is unaffected and no watch stays open', async () => {
  const r = rig(W0);
  const first = r.run();
  await settle();
  const second = r.run();
  await settle();
  r.fail(new Error('network down'));
  r.answer({ snapshot: snap({ boreholes: [row<Borehole>(A)] }), watermark: W1 });

  await assert.rejects(first);
  assert.equal(await second, true);
  assert.deepEqual(r.merged.map((m) => m.boreholes.map((b) => b.id)), [[A]]);
  assert.deepEqual(r.written, [W1]);
  assert.deepEqual(r.watches, { started: 2, stopped: 2 });
});

// --- the default queue --------------------------------------------------------------

test('without getOutbox the runner protects the work of the storage\'s own queue', async () => {
  installLocalStorage();
  const { getOutbox, resetOutbox } = await import('./storage');
  resetOutbox();
  getOutbox().clear();
  const merged: RemoteSnapshot[] = [];
  const written: string[] = [];
  let answer!: (r: PullResult) => void;
  const run = createPullRunner({
    pull: () => new Promise<PullResult | null>((resolve) => (answer = resolve)),
    readWatermark: () => W0,
    writeWatermark: (w) => void written.push(w),
    merge: (s) => void merged.push(s),
  });

  getOutbox().enqueue('upsert', 'borehole', A, {});
  const done = run();
  await settle();
  await getOutbox().drain(sendAll, Date.now());
  answer({ snapshot: snap({ boreholes: [row<Borehole>(A), row<Borehole>(B)] }), watermark: W1 });
  await done;

  assert.deepEqual(merged[0].boreholes.map((b) => b.id), [B]);
  assert.deepEqual(written, []);
});
