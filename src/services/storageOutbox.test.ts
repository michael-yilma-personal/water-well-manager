import assert from 'node:assert/strict';
import test from 'node:test';
import { DrillingStorage, getOutbox, resetOutbox } from './storage';
import { PermanentSyncError } from './outbox';
import type { PipeRecord, DrillingEvent } from '../types';


/** Deterministic, valid UUIDs for fixtures - the outbox rejects other shapes. */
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

function pipe(overrides: Partial<PipeRecord> = {}): PipeRecord {
  return {
    id: '',
    boreholeId: '00000000-0000-4000-8000-00000000bb01',
    pipeNumber: 1,
    startDepth: 0,
    endDepth: 4.55,
    pipeLength: 4.55,
    startTime: new Date().toISOString(),
    endTime: new Date().toISOString(),
    durationSeconds: 900,
    penetrationRate: 18.2,
    formation: 'Topsoil & Alluvium',
    waterStrike: false,
    airPressure: 240,
    compressorPressure: 210,
    bitType: 'DTH Hammer - Button Bit',
    bitDiameter: 8.5,
    operator: 'James Wanjala',
    remarks: '',
    synced: false,
    ...overrides,
  } as PipeRecord;
}

test('saving a real pipe record queues it for upload', () => {
  harness();
  // Reading first seeds demo data; clear the queue so we measure only our save.
  DrillingStorage.getPipeRecords();
  getOutbox().clear();

  const saved = DrillingStorage.savePipeRecord(pipe({ id: '' }));

  const queued = getOutbox().pending();
  const forPipe = queued.filter((q) => q.entity === 'pipeRecord');
  assert.equal(forPipe.length, 1);
  assert.equal(forPipe[0].entityId, saved.id);
  assert.equal(forPipe[0].op, 'upsert');
});

test('seeded demo records are never queued', () => {
  harness();
  // Triggers demo seeding of boreholes, pipes and events.
  DrillingStorage.getBoreholes();
  DrillingStorage.getPipeRecords();
  DrillingStorage.getEvents();

  assert.equal(
    getOutbox().depth(),
    0,
    'demo seed data must not be pushed - every install ships identical ids'
  );
});

test('the pending badge reflects queue depth, not the stale synced flag', () => {
  harness();
  DrillingStorage.getPipeRecords();
  getOutbox().clear();
  assert.equal(DrillingStorage.getPendingSyncCount(), 0);

  DrillingStorage.savePipeRecord(pipe({ id: '' }));
  DrillingStorage.savePipeRecord(pipe({ id: '', pipeNumber: 2 }));

  // Two pipes, plus the borehole row each save touches if depth advanced.
  assert.ok(
    DrillingStorage.getPendingSyncCount() >= 2,
    `expected at least 2 pending, got ${DrillingStorage.getPendingSyncCount()}`
  );
});

test('the parent borehole is queued ahead of the record that references it', () => {
  harness();
  // A borehole that reached storage without being queued - restored from a
  // backup, or created before syncing existed.
  DrillingStorage.getBoreholes();
  localStorage.setItem(
    'wwdm_boreholes',
    JSON.stringify([
      {
        id: '00000000-0000-4000-8000-00000000bh01'.replace('bh01', 'aa01'),
        name: 'BH-REAL',
        currentDepth: 0,
        gpsCoordinates: { lat: 0, lng: 0 },
      },
    ])
  );
  DrillingStorage.getPipeRecords();
  getOutbox().clear();

  DrillingStorage.savePipeRecord(
    pipe({ id: '', boreholeId: '00000000-0000-4000-8000-00000000aa01' })
  );

  const order = getOutbox().pending().map((q) => q.entity);
  const boreholeAt = order.indexOf('borehole');
  const pipeAt = order.indexOf('pipeRecord');
  assert.notEqual(boreholeAt, -1, 'parent must be queued at all');
  assert.ok(
    boreholeAt < pipeAt,
    `the queue drains oldest-first, so a child sent first hits a foreign key ` +
      `violation. Got order: ${order.join(', ')}`
  );
});

test('deleting a saved record queues a delete', () => {
  harness();
  DrillingStorage.getPipeRecords();
  const saved = DrillingStorage.savePipeRecord(pipe({ id: '' }));
  getOutbox().clear();

  DrillingStorage.deletePipeRecord(saved.id);

  const queued = getOutbox().pending();
  assert.equal(queued.length, 1);
  assert.equal(queued[0].op, 'delete');
  assert.equal(queued[0].entityId, saved.id);
});

test('deleting a demo record does not queue anything', () => {
  harness();
  const demoPipes = DrillingStorage.getPipeRecords();
  getOutbox().clear();
  assert.ok(demoPipes.length > 0, 'expected seeded demo pipes');

  DrillingStorage.deletePipeRecord(demoPipes[0].id);

  assert.equal(getOutbox().depth(), 0, 'a demo row has no server-side counterpart');
});

test('saved events are queued and carry a uuid', () => {
  harness();
  DrillingStorage.getEvents();
  getOutbox().clear();

  const saved = DrillingStorage.saveEvent({
    id: '',
    boreholeId: '00000000-0000-4000-8000-00000000bb01',
    type: 'Breakdown',
    title: 'Hydraulic hose burst',
    timestamp: new Date().toISOString(),
    depthAtEvent: 91,
    durationMinutes: 25,
    isNPT: true,
    operator: 'James Wanjala',
    details: {},
    synced: false,
  } as DrillingEvent);

  assert.match(
    saved.id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'ids must be globally unique so two rigs cannot collide'
  );
  const queued = getOutbox().pending().filter((q) => q.entity === 'event');
  assert.equal(queued.length, 1);
  assert.equal(queued[0].entityId, saved.id);
});

test('linking a device clears sample data but keeps real records', () => {
  harness();
  DrillingStorage.getBoreholes();
  DrillingStorage.getPipeRecords();
  DrillingStorage.getEvents();
  const seededPipes = DrillingStorage.getPipeRecords().length;
  assert.ok(seededPipes > 0, 'expected seeded demo pipes');

  // A record the crew actually logged, on a real borehole.
  const real = DrillingStorage.savePipeRecord(pipe({ id: '', boreholeId: '00000000-0000-4000-8000-00000000bb01' }));

  const removed = DrillingStorage.clearDemoData();

  assert.ok(removed >= seededPipes, `removed ${removed}`);
  const left = DrillingStorage.getPipeRecords();
  assert.equal(left.length, 1, 'only the real record survives');
  assert.equal(left[0].id, real.id);
  assert.ok(
    DrillingStorage.getBoreholes().every((b) => !b.isDemo),
    'no demo boreholes remain'
  );
});

test('clearing sample data leaves no dangling active borehole', () => {
  harness();
  DrillingStorage.getBoreholes();
  DrillingStorage.setActiveBorehole('bh-2026-04');

  DrillingStorage.clearDemoData();

  const active = localStorage.getItem('wwdm_active_borehole_id');
  assert.ok(
    active === null || DrillingStorage.getBoreholes().some((b) => b.id === active),
    `active borehole ${active} no longer exists`
  );
});


/**
 * The badge reads a single count. Parking removes an item from that count while
 * the record is still sitting on the phone, so a permanent rejection turns the
 * header green over work that never left the device - the exact reassurance a
 * driller must not be given falsely.
 */
test('work parked by a permanent rejection is still counted as unsent', async () => {
  harness();
  DrillingStorage.getPipeRecords();
  getOutbox().clear();

  DrillingStorage.savePipeRecord(pipe({ id: '' }));
  assert.equal(DrillingStorage.getPendingSyncCount(), 1);

  // The server refuses it for good - RLS, a check constraint, a stale schema.
  await getOutbox().drain(async () => {
    throw new PermanentSyncError('insufficient_privilege');
  });

  // The record never reached the server, yet the count driving the badge
  // has dropped to zero - parking silently removes it.
  assert.equal(DrillingStorage.getPendingSyncCount(), 0);
  assert.equal(DrillingStorage.getParkedSyncCount(), 1);
  // ...so the count the header renders must not read zero.
  assert.equal(DrillingStorage.getUnsyncedCount(), 1);
});

/**
 * Handing the phone to another driller.
 *
 * Leaving the previous account's records behind is not merely untidy: the
 * transport stamps created_by at drain time, so a record logged by one driller
 * and uploaded after someone else signs in is attributed to the wrong person.
 * The records are already on the server by this point - the caller refuses to
 * switch while anything is unsent - so clearing them locally loses nothing.
 */
test('switching accounts clears the previous driller records from the device', () => {
  harness();
  DrillingStorage.getPipeRecords();
  DrillingStorage.savePipeRecord(pipe({ id: '' }));
  assert.equal(DrillingStorage.getPipeRecords().length > 0, true);

  DrillingStorage.clearForAccountSwitch();

  assert.deepEqual(DrillingStorage.getPipeRecords(), []);
  assert.deepEqual(DrillingStorage.getEvents(), []);
  assert.deepEqual(DrillingStorage.getShiftLogs(), []);
});

test('switching accounts resets the pull watermark', () => {
  harness();
  DrillingStorage.setPullWatermark('2026-08-30T10:00:00.000Z');

  DrillingStorage.clearForAccountSwitch();

  // Left in place, the next account would start downloading from a moment it
  // was never present for and never see any of its own earlier work.
  assert.equal(DrillingStorage.getPullWatermark(), null);
});

test('switching accounts keeps this phone settings', () => {
  harness();
  const settings = DrillingStorage.getSettings();
  // false: the default is true, so only a non-default value proves it was kept.
  DrillingStorage.saveSettings({ ...settings, sunlightMode: false });

  DrillingStorage.clearForAccountSwitch();

  // Screen brightness and beeps belong to the handset, not the account.
  assert.equal(DrillingStorage.getSettings().sunlightMode, false);
});

// RF-185: phones from before the light default stored the dark look without
// choosing it. They switch to light once; a later choice of dark is kept.
test('dark settings from an earlier version switch to light once, then the choice is kept', async () => {
  const store = harness();
  store.set('wwdm_settings', JSON.stringify({
    sunlightMode: false, soundEnabled: false, vibrationEnabled: true, defaultPipeLength: 4.55,
    defaultFormation: 'Weathered Basalt', defaultBitType: 'DTH Hammer - Button Bit',
    defaultBitDiameter: 8.5, autoSyncWhenOnline: true,
  }));

  const first = DrillingStorage.getSettings();
  assert.equal(first.sunlightMode, true);
  assert.equal(first.soundEnabled, false, 'only the look is switched');

  DrillingStorage.saveSettings({ ...first, sunlightMode: false });
  assert.equal(DrillingStorage.getSettings().sunlightMode, false);

  // Next start of the app: a fresh module over the same stored data. The query
  // string forces a new instance; TypeScript cannot resolve it, hence the cast.
  const fresh = './storage.ts?restart=rf185';
  const { DrillingStorage: restarted } = (await import(fresh)) as typeof import('./storage');
  assert.notEqual(restarted, DrillingStorage, 'must be a fresh module instance');
  assert.equal(restarted.getSettings().sunlightMode, false);
});

/**
 * Parked work must not be able to trap a driller in an account.
 *
 * A record rejected for good - an administrator's upload, which RLS forbids -
 * never leaves the queue. Blocking sign-out on it means the phone can neither
 * upload nor be handed over, so the only way out is a reinstall, which takes
 * every record with it. Retryable work still blocks; dead work does not.
 */
test('discarding parked work leaves retryable work alone', async () => {
  harness();
  DrillingStorage.getPipeRecords();
  getOutbox().clear();

  const doomed = DrillingStorage.savePipeRecord(pipe({ id: '', pipeNumber: 1 }));
  const merelyOffline = DrillingStorage.savePipeRecord(pipe({ id: '', pipeNumber: 2 }));

  await getOutbox().drain(async (op) => {
    if (op.entityId === doomed.id) throw new PermanentSyncError('42501 insufficient_privilege');
    throw new Error('offline');
  });

  assert.equal(DrillingStorage.getParkedSyncCount(), 1);
  assert.equal(DrillingStorage.getPendingSyncCount(), 1);

  getOutbox().discardParked();

  assert.equal(DrillingStorage.getParkedSyncCount(), 0);
  assert.equal(DrillingStorage.getPendingSyncCount(), 1, 'the offline record is still owed');
  assert.equal(getOutbox().pending()[0].entityId, merelyOffline.id);
});

test('switching accounts discards work that could never be uploaded', async () => {
  harness();
  DrillingStorage.getPipeRecords();
  getOutbox().clear();
  DrillingStorage.savePipeRecord(pipe({ id: '' }));

  await getOutbox().drain(async () => {
    throw new PermanentSyncError('42501 insufficient_privilege');
  });
  assert.equal(DrillingStorage.getParkedSyncCount(), 1);

  DrillingStorage.clearForAccountSwitch();

  // Left behind, it would upload under the next driller's name - the
  // misattribution the guard exists to prevent.
  assert.equal(DrillingStorage.getParkedSyncCount(), 0);
  assert.equal(DrillingStorage.getUnsyncedCount(), 0);
});
