import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import type { AdminEvent } from './adminApi';
import type { ReportPhoto } from '../utils/reports';

// R-1, criteria 3, 7, 9 and 10: which events have a photo for the PDF, and how
// the photos are fetched. There is no configured project under node, so
// `getSupabase` is replaced by a stand-in (as in adminApiRefusal.test.ts).
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith('/supabaseClient')
      ? {
          url: 'data:text/javascript,export const getSupabase = () => globalThis.__testClient ?? null; export const PHOTO_BUCKET = "drilling-photos";',
          format: 'module',
          shortCircuit: true,
        }
      : next(specifier, context),
});

const ORG = '00000000-0000-4000-8000-00000000000a';
const AUTHOR = '00000000-0000-4000-8000-0000000000b1';
const load = () => import('./reportPhotos');

const event = (id: string, over: Partial<AdminEvent> = {}): AdminEvent => ({
  id, boreholeId: 'bh', type: 'General Note', title: `Title ${id}`, timestamp: '2026-12-01T09:05:00.000Z', isNPT: false,
  operator: 'Asha', depthAtEvent: 12.5, details: {}, synced: true, deletedAt: null, deletedBy: null, deleteReason: null,
  createdBy: AUTHOR, photoPath: `${id}.jpg`, ...over,
});
const series = (n: number) => Array.from({ length: n }, (_, i) => event(`e${i + 1}`));
const imageOf = (e: AdminEvent): ReportPhoto['image'] => ({ dataUrl: `data:image/jpeg;base64,${btoa(e.id)}`, width: 4, height: 3 });
const resultOf = (e: AdminEvent): ReportPhoto => ({ eventId: e.id, image: imageOf(e) });

/** The answer of `p`, or a failure when it never comes. The timer also keeps node alive meanwhile. */
function settled<T>(p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const never = new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error('never settled')), 10_000); });
  return Promise.race([p, never]).finally(() => clearTimeout(timer));
}
/** Lets everything that is ready to run, run. */
const idle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

test('photoEvents keeps live events with a photo, whatever their type, in their order', async () => {
  const { photoEvents } = await load();
  const events = [
    event('late', { timestamp: '2026-12-09T00:00:00.000Z', type: 'Breakdown', isNPT: true }),
    event('no-photo', { photoPath: null, type: 'Take Photo' }),
    event('early', { type: 'Take Photo' }),
    event('blank-path', { photoPath: '' }),
    event('deleted-office', { deletedAt: '2026-12-02T00:00:00.000Z', deletedBy: 'x', deleteReason: 'Logged twice' }),
    event('deleted-rig', { deletedAt: '2026-12-02T00:00:00.000Z' }),
    event('last'),
  ];
  const before = structuredClone(events);
  assert.deepEqual(photoEvents(events).map((e) => e.id), ['late', 'early', 'last']);
  assert.deepEqual(events, before, 'the list given is not changed');
  assert.deepEqual(photoEvents([]), []);
});

test('photos are asked for only for live events with a photo', async () => {
  const { loadReportPhotos } = await load();
  const asked: string[] = [];
  const events = [event('a'), event('gone', { deletedAt: '2026-12-02T00:00:00.000Z' }), event('none', { photoPath: null }), event('b')];
  const got = await settled(loadReportPhotos(ORG, events, { loadImage: async (e) => (asked.push(e.id), imageOf(e)) }));
  assert.deepEqual(asked.sort(), ['a', 'b']);
  assert.deepEqual(got, [resultOf(events[0]), resultOf(events[3])]);
});

test('with no photo to load the answer is empty and nothing is asked for', async () => {
  const { loadReportPhotos } = await load();
  let asked = 0;
  const loadImage = async () => (asked++, null);
  assert.deepEqual(await settled(loadReportPhotos(ORG, [], { loadImage })), []);
  assert.deepEqual(await settled(loadReportPhotos(ORG, [event('n', { photoPath: null })], { loadImage })), []);
  assert.equal(asked, 0);
});

test('results keep the order of the events when the photos arrive in another order, at most 4 at once', async () => {
  const { loadReportPhotos } = await load();
  const events = series(11);
  const waiting: { event: AdminEvent; finish: () => void }[] = [];
  let most = 0;
  const done = loadReportPhotos(ORG, events, {
    loadImage: (e) => new Promise((resolve) => {
      waiting.push({ event: e, finish: () => resolve(imageOf(e)) });
      most = Math.max(most, waiting.length);
    }),
  });
  // Always finish the one that started last, so the answers come out of order.
  for (let i = 0; i < events.length; i++) {
    await idle();
    assert.ok(waiting.length > 0, `a photo is being loaded after ${i} of ${events.length} finished`);
    waiting.pop()!.finish();
  }
  assert.deepEqual(await settled(done), events.map(resultOf));
  assert.ok(most <= 4, `${most} photos were loading at once`);
});

test('a loader that rejects, throws at once or has no image gives "not available" for that photo only', async () => {
  const { loadReportPhotos } = await load();
  const events = series(7);
  const got = await settled(loadReportPhotos(ORG, events, {
    loadImage: (e) => {
      if (e.id === 'e1') throw new Error('thrown at once');
      if (e.id === 'e3') return Promise.reject(new Error('refused'));
      if (e.id === 'e4') return Promise.reject(undefined);
      if (e.id === 'e6') return Promise.resolve(null);
      return Promise.resolve(imageOf(e));
    },
  }));
  const bad = ['e1', 'e3', 'e4', 'e6'];
  assert.deepEqual(got, events.map((e) => (bad.includes(e.id) ? { eventId: e.id, image: null } : resultOf(e))));
});

test('a loader that fails with an AbortError of its own, while nobody cancelled, is one photo not available', async () => {
  const { loadReportPhotos } = await load();
  const events = series(2);
  const got = await settled(loadReportPhotos(ORG, events, {
    signal: new AbortController().signal,
    loadImage: async (e) => {
      if (e.id === 'e1') throw new DOMException('the connection was reset', 'AbortError');
      return imageOf(e);
    },
  }));
  assert.deepEqual(got, [{ eventId: 'e1', image: null }, resultOf(events[1])]);
});

test('photos that never answer are given up after timeoutMs and do not hold back the others', async () => {
  const { loadReportPhotos } = await load();
  // More silent photos than may load at once: each must give its place up.
  const events = series(8);
  const got = await settled(loadReportPhotos(ORG, events, {
    timeoutMs: 20,
    loadImage: (e) => (Number(e.id.slice(1)) <= 6 ? new Promise(() => {}) : Promise.resolve(imageOf(e))),
  }));
  assert.deepEqual(got, events.map((e, i) => (i < 6 ? { eventId: e.id, image: null } : resultOf(e))));
});

test('onProgress counts every photo once, the failed ones too, up to the total', async () => {
  const { loadReportPhotos } = await load();
  const events = [...series(6), event('gone', { deletedAt: '2026-12-02T00:00:00.000Z' })];
  const calls: [number, number][] = [];
  await settled(loadReportPhotos(ORG, events, {
    timeoutMs: 20,
    onProgress: (done, total) => calls.push([done, total]),
    loadImage: (e) => {
      if (e.id === 'e2') return Promise.reject(new Error('refused'));
      if (e.id === 'e5') return new Promise(() => {});
      return Promise.resolve(imageOf(e));
    },
  }));
  assert.ok(calls.every(([, total]) => total === 6), `the total is the number of photos: ${JSON.stringify(calls)}`);
  // A first call with 0 done is allowed; the criteria do not say.
  assert.deepEqual(calls.map(([done]) => done).filter((d) => d > 0), [1, 2, 3, 4, 5, 6]);
});

test('a signal aborted beforehand rejects with an AbortError and asks for nothing', async () => {
  const { loadReportPhotos } = await load();
  let asked = 0;
  const cancel = new AbortController();
  cancel.abort();
  await assert.rejects(
    settled(loadReportPhotos(ORG, series(3), { signal: cancel.signal, loadImage: async (e) => (asked++, imageOf(e)) })),
    { name: 'AbortError' }
  );
  assert.equal(asked, 0);
});

test('aborting while photos load rejects with an AbortError at once, tells the loaders, and starts no more', async () => {
  const { loadReportPhotos } = await load();
  const cancel = new AbortController();
  const signals: (AbortSignal | undefined)[] = [];
  const finish: (() => void)[] = [];
  const done = loadReportPhotos(ORG, series(9), {
    signal: cancel.signal,
    loadImage: (e, signal) => new Promise((resolve) => {
      signals.push(signal);
      finish.push(() => resolve(imageOf(e)));
    }),
  });
  const refused = assert.rejects(settled(done), { name: 'AbortError' });
  await idle();
  const started = signals.length;
  assert.ok(started > 0, 'loading had begun');
  cancel.abort();
  // The loaders have still not answered: the cancel does not wait for them.
  await refused;
  assert.ok(signals.every((s) => s?.aborted), 'each loader was given a signal that is now aborted');
  finish.forEach((f) => f());
  await idle();
  assert.equal(signals.length, started, 'no further photo was asked for');
});

test('loaders that fail because of the abort do not turn it into a report without photos', async () => {
  const { loadReportPhotos } = await load();
  const cancel = new AbortController();
  const done = loadReportPhotos(ORG, series(3), {
    signal: cancel.signal,
    loadImage: () => new Promise((_, reject) => cancel.signal.addEventListener('abort', () => reject(new Error('network')))),
  });
  const refused = assert.rejects(settled(done), { name: 'AbortError' });
  await idle();
  cancel.abort();
  await refused;
});

test('the real loader asks for signed links of the active company, and a refused one is not available', async () => {
  const { loadReportPhotos } = await load();
  const paths: string[] = [];
  const other: string[] = [];
  const bucket = new Proxy({}, {
    get: (_, method) => method === 'createSignedUrl'
      ? async (path: string) => (paths.push(path), { data: null, error: { message: 'Object not found' } })
      : (...args: unknown[]) => { other.push(`${String(method)} ${args}`); throw new Error('not an existing signed link'); },
  });
  const buckets: string[] = [];
  const page = globalThis as { __testClient?: unknown };
  page.__testClient = { storage: { from: (name: string) => (buckets.push(name), bucket) } };
  try {
    const got = await settled(loadReportPhotos(ORG, [event('p1'), event('p2')]));
    assert.deepEqual(got, [{ eventId: 'p1', image: null }, { eventId: 'p2', image: null }]);
  } finally {
    delete page.__testClient;
  }
  assert.deepEqual(other, [], 'nothing but createSignedUrl is used');
  assert.deepEqual([...new Set(buckets)], ['drilling-photos']);
  for (const id of ['p1', 'p2']) assert.ok(paths.some((p) => p.startsWith(`${ORG}/${AUTHOR}/${id}`)), `${id} was asked for under the company`);
  // The path without a company is where photos from before companies are kept.
  for (const p of paths) assert.ok(p.startsWith(`${ORG}/${AUTHOR}/`) || p.startsWith(`${AUTHOR}/`), p);
});

test('without a timeoutMs a photo that shows no progress has 20 seconds, no more and no less', async (t) => {
  const { loadReportPhotos } = await load();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = series(2);
  let late = () => {};
  let got: ReportPhoto[] | undefined;
  void loadReportPhotos(ORG, events, {
    loadImage: (e) => new Promise((resolve) => { if (e.id === 'e1') late = () => resolve(imageOf(e)); }),
  }).then((r) => { got = r; });
  await idle();
  t.mock.timers.tick(19_999);
  late();
  await idle();
  assert.equal(got, undefined, 'still waiting for the second photo');
  t.mock.timers.tick(1);
  await idle();
  assert.deepEqual(got, [resultOf(events[0]), { eventId: 'e2', image: null }]);
});

test('the 20 seconds include the link: one that never comes is a photo not available', async (t) => {
  const { loadReportPhotos } = await load();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = globalThis as { __testClient?: unknown };
  page.__testClient = { storage: { from: () => ({ createSignedUrl: () => new Promise(() => {}) }) } };
  try {
    let got: ReportPhoto[] | undefined;
    void loadReportPhotos(ORG, series(1)).then((r) => { got = r; });
    await idle();
    t.mock.timers.tick(20_000);
    await idle();
    assert.deepEqual(got, [{ eventId: 'e1', image: null }]);
  } finally {
    delete page.__testClient;
  }
});

/** Loaders that wait to be told: each photo's activity call and answer, by event id. */
function byHand() {
  const active: Record<string, () => void> = {};
  const finish: Record<string, () => void> = {};
  const loadImage = (e: AdminEvent, _signal?: AbortSignal, onActivity?: () => void) =>
    new Promise<ReportPhoto['image']>((resolve) => {
      active[e.id] = () => { assert.ok(onActivity, 'the loader is given onActivity'); onActivity(); };
      finish[e.id] = () => resolve(imageOf(e));
    });
  return { active, finish, loadImage };
}

test('a photo that keeps showing progress is kept, however long it takes; a silent one beside it is not', async (t) => {
  const { loadReportPhotos } = await load();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = series(2);
  const { active, finish, loadImage } = byHand();
  const done: number[] = [];
  let got: ReportPhoto[] | undefined;
  void loadReportPhotos(ORG, events, { loadImage, onProgress: (n) => done.push(n) }).then((r) => { got = r; });
  await idle();
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(19_000);
    active.e1();
    await idle();
  }
  assert.deepEqual(done, [1], 'after 95 seconds only the silent photo is settled');
  finish.e1();
  await idle();
  assert.deepEqual(got, [resultOf(events[0]), { eventId: 'e2', image: null }]);
});

for (const [what, timeoutMs, limit] of [['by default 20 seconds', undefined, 20_000], ['a timeoutMs given', 500, 500]] as const) {
  test(`a photo that goes silent is given up that long after its last activity: ${what}`, async (t) => {
    const { loadReportPhotos } = await load();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { active, finish, loadImage } = byHand();
    const done: number[] = [];
    let got: ReportPhoto[] | undefined;
    void loadReportPhotos(ORG, series(1), { loadImage, timeoutMs, onProgress: (n) => done.push(n) }).then((r) => { got = r; });
    await idle();
    t.mock.timers.tick(limit * 0.75);
    active.e1();
    t.mock.timers.tick(limit - 1);
    await idle();
    assert.equal(got, undefined, 'still waiting');
    t.mock.timers.tick(1);
    await idle();
    assert.deepEqual(got, [{ eventId: 'e1', image: null }]);
    // What comes after that changes nothing.
    active.e1();
    finish.e1();
    t.mock.timers.tick(limit * 2);
    await idle();
    assert.deepEqual(got, [{ eventId: 'e1', image: null }]);
    assert.deepEqual(done, [1]);
  });
}

test('aborting still rejects at once when a photo has shown progress', async () => {
  const { loadReportPhotos } = await load();
  const { active, loadImage } = byHand();
  const cancel = new AbortController();
  const refused = assert.rejects(settled(loadReportPhotos(ORG, series(2), { loadImage, signal: cancel.signal })), { name: 'AbortError' });
  await idle();
  active.e1();
  cancel.abort();
  await refused;
  active.e1();
});

test('the real loader starts the 20 seconds again when the link arrives and for every piece of the download', async (t) => {
  const { loadReportPhotos } = await load();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let link = () => {};
  let pieces: ReadableStreamDefaultController<Uint8Array> | undefined;
  const page = globalThis as { __testClient?: unknown };
  page.__testClient = { storage: { from: () => ({
    createSignedUrl: () => new Promise((resolve) => { link = () => resolve({ data: { signedUrl: 'https://photos.invalid/p' }, error: null }); }),
  }) } };
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({ start: (c) => { pieces = c; } })));
  try {
    let got: ReportPhoto[] | undefined;
    void loadReportPhotos(ORG, series(1)).then((r) => { got = r; });
    await idle();
    t.mock.timers.tick(15_000);
    link();
    await idle();
    for (let i = 0; i < 3; i++) {
      t.mock.timers.tick(15_000);
      await idle();
      assert.equal(got, undefined, `not given up ${15 * (i + 2)} seconds after the start`);
      assert.ok(pieces, 'the photo is being downloaded');
      pieces.enqueue(new Uint8Array([1, 2, 3]));
      await idle();
    }
    t.mock.timers.tick(19_999);
    await idle();
    assert.equal(got, undefined, 'still waiting after the last piece');
    t.mock.timers.tick(1);
    await idle();
    assert.deepEqual(got, [{ eventId: 'e1', image: null }], 'and given up 20 seconds after it');
  } finally {
    delete page.__testClient;
  }
});
