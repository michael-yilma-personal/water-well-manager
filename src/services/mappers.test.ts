import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import {
  boreholeToRow,
  rowToBorehole,
  pipeToRow,
  rowToPipe,
  eventToRow,
  rowToEvent,
  shiftLogToRow,
  rowToShiftLog,
} from './mappers';
import type { Borehole, PipeRecord, DrillingEvent, ShiftLog } from '../types';

const UID = '11111111-2222-3333-4444-555555555555';

const borehole: Borehole = {
  id: 'aaaaaaaa-0000-0000-0000-000000000001',
  name: 'BH-2026-04 (Kibera Community Well #3)',
  project: 'Eastern Water Supply Project',
  client: 'Nairobi Water & Sanitation Co.',
  rigName: 'Rig #4 - Schramm T685WS',
  targetDepth: 160,
  currentDepth: 86.45,
  defaultPipeLength: 4.55,
  bitDiameter: 8.5,
  bitType: 'DTH Hammer - Button Bit',
  gpsCoordinates: { lat: -1.3142, lng: 36.7845, elevation: 1680, accuracy: 4.2, timestamp: '2026-08-01T09:00:00.000Z' },
  status: 'active',
  createdAt: '2026-08-01T09:00:00.000Z',
  updatedAt: '2026-08-05T09:00:00.000Z',
  engineHoursStart: 4120,
  compressorHoursStart: 3080.5,
  currentEngineHours: 4144.2,
  currentCompressorHours: 3101.8,
  casingInstalledDepth: 24,
};

const pipeRecord: PipeRecord = {
  id: 'bbbbbbbb-0000-0000-0000-000000000001',
  boreholeId: borehole.id,
  pipeNumber: 10,
  startDepth: 40.95,
  endDepth: 45.5,
  pipeLength: 4.55,
  startTime: '2026-08-05T08:00:00.000Z',
  endTime: '2026-08-05T08:32:00.000Z',
  durationSeconds: 1920,
  pausedSeconds: 600,
  pauses: [
    {
      start: '2026-08-05T08:10:00.000Z',
      end: '2026-08-05T08:20:00.000Z',
      reason: 'Waiting on fuel or water',
      eventId: 'eeeeeeee-0000-0000-0000-000000000001',
    },
  ],
  penetrationRate: 8.53,
  formation: 'Fractured Basalt (Water Bearing)',
  waterStrike: true,
  waterStrikeDetails: {
    depth: 44.5,
    flowRateLpm: 180,
    staticWaterLevel: 22,
    ec: 480,
    ph: 7.1,
    notes: 'Strong aquifer strike. Clean water.',
  },
  airPressure: 248,
  compressorPressure: 219,
  bitType: 'DTH Hammer - Button Bit',
  bitDiameter: 8.5,
  operator: 'James Wanjala',
  gpsCoordinates: { lat: -1.3142, lng: 36.7845, elevation: 1680 },
  remarks: 'Hard band at 43m',
  photoUrl: 'user/photo-1.jpg',
  synced: false,
};

const event: DrillingEvent = {
  id: 'cccccccc-0000-0000-0000-000000000001',
  boreholeId: borehole.id,
  type: 'Breakdown',
  title: 'Hydraulic hose burst',
  timestamp: '2026-08-05T11:15:00.000Z',
  durationMinutes: 45,
  isNPT: true,
  operator: 'James Wanjala',
  depthAtEvent: 91,
  details: {
    fuelLiters: 30,
    fuelCost: 32000,
    fuelCurrency: 'KES',
    engineHours: 4144.2,
    waterStrikeLpm: 180,
    notes: 'Replaced hose, resumed after 45 min',
  },
  synced: false,
};

const shiftLog: ShiftLog = {
  id: 'dddddddd-0000-0000-0000-000000000001',
  boreholeId: borehole.id,
  date: '2026-08-05',
  shiftName: 'Day Shift (06:00 - 18:00)',
  drillerName: 'James Wanjala',
  supervisorName: 'Eng. Sarah Omondi',
  startDepth: 45.5,
  endDepth: 91,
  metersDrilledToday: 45.5,
  productiveHours: 10.6,
  nonProductiveHours: 2.2,
  fuelUsedLiters: 180,
  notes: 'Normal operations',
};

/**
 * Round-tripping is the test that matters: a field the mapper forgets is a
 * field the driller measured and the admin never sees.
 */

test('borehole survives a round trip through the row shape', () => {
  const back = rowToBorehole(boreholeToRow(borehole, UID));
  assert.deepEqual(back, borehole);
});

test('pipe record survives a round trip, including water strike detail', () => {
  const back = rowToPipe(pipeToRow(pipeRecord, UID));
  assert.deepEqual({ ...back, synced: false }, pipeRecord);
});

test('drilling event survives a round trip, including the details blob', () => {
  const back = rowToEvent(eventToRow(event, UID));
  assert.deepEqual({ ...back, synced: false }, event);
});

test('shift log survives a round trip', () => {
  const back = rowToShiftLog(shiftLogToRow(shiftLog, UID));
  assert.deepEqual(back, shiftLog);
});

test('rows are stamped with the authoring user so RLS can enforce ownership', () => {
  assert.equal(boreholeToRow(borehole, UID).created_by, UID);
  assert.equal(pipeToRow(pipeRecord, UID).created_by, UID);
  assert.equal(eventToRow(event, UID).created_by, UID);
  assert.equal(shiftLogToRow(shiftLog, UID).created_by, UID);
});

test('rows carry a device timestamp for ordering reports', () => {
  // received_at is assigned by the server; recorded_at is what the rig saw.
  assert.equal(pipeToRow(pipeRecord, UID).recorded_at, pipeRecord.endTime);
  assert.equal(eventToRow(event, UID).recorded_at, event.timestamp);
  assert.equal(boreholeToRow(borehole, UID).recorded_at, borehole.updatedAt);
});

test('who corrected a pipe is stamped by the server, never sent by a phone', () => {
  // A phone claiming "edited by the office" would be forging the audit trail.
  const row = pipeToRow({ ...pipeRecord, editedAt: '2026-09-28T12:00:00.000Z', editedBy: UID }, UID) as Record<string, unknown>;
  assert.ok(!('edited_by' in row) && !('edited_at' in row));
  const back = rowToPipe({ ...pipeToRow(pipeRecord, UID), edited_by: UID, edited_at: '2026-09-28T12:00:00.000Z' });
  assert.equal(back.editedBy, UID);
  assert.equal(back.editedAt, '2026-09-28T12:00:00.000Z');
});

test('demo and sync bookkeeping never reach the server', () => {
  const row = pipeToRow({ ...pipeRecord, isDemo: true }, UID) as Record<string, unknown>;
  assert.ok(!('isDemo' in row), 'isDemo is a local concept');
  assert.ok(!('synced' in row), 'synced is a local concept');
});

test('optional fields stay absent rather than becoming null noise', () => {
  const minimal: PipeRecord = {
    ...pipeRecord,
    waterStrikeDetails: undefined,
    photoUrl: undefined,
    pausedSeconds: undefined,
    pauses: undefined,
  };
  const back = rowToPipe(pipeToRow(minimal, UID));
  assert.equal(back.waterStrikeDetails, undefined);
  assert.equal(back.photoUrl, undefined);
  assert.equal(back.pauses, undefined);
});

test('a pipe never paused reports zero paused time, not unknown', () => {
  // The office reads null as "this device predates pausing", 0 as "no pause".
  const row = pipeToRow({ ...pipeRecord, pausedSeconds: undefined, pauses: undefined }, UID);
  assert.equal(row.paused_seconds, 0);
});

// RF-301: Postgres `numeric` holds NaN and Infinity, and the API sends those as
// strings. Reading a row, such a value counts as an empty column.
const NUMERIC_COLUMNS = {
  borehole: ['target_depth', 'current_depth', 'default_pipe_length', 'bit_diameter', 'engine_hours_start',
    'compressor_hours_start', 'current_engine_hours', 'current_compressor_hours', 'casing_installed_depth'],
  pipe: ['start_depth', 'end_depth', 'pipe_length', 'duration_seconds', 'paused_seconds', 'penetration_rate',
    'air_pressure', 'compressor_pressure', 'bit_diameter'],
  event: ['depth_at_event', 'duration_minutes'],
  shiftLog: ['start_depth', 'end_depth', 'meters_drilled_today', 'productive_hours', 'non_productive_hours',
    'fuel_used_liters'],
};

test('RF-301: a numeric column that holds no finite number is read as an empty column, in every row mapper', () => {
  const readers: { [K in keyof typeof NUMERIC_COLUMNS]: [object, (row: never) => object] } = {
    borehole: [boreholeToRow(borehole, UID), rowToBorehole],
    pipe: [pipeToRow(pipeRecord, UID), rowToPipe],
    event: [eventToRow({ ...event, durationMinutes: 45 }, UID), rowToEvent],
    shiftLog: [shiftLogToRow(shiftLog, UID), rowToShiftLog],
  };
  for (const [kind, columns] of Object.entries(NUMERIC_COLUMNS) as [keyof typeof NUMERIC_COLUMNS, string[]][]) {
    const [row, read] = readers[kind];
    for (const column of columns) {
      assert.ok(column in row, `${kind}.${column} is a column of the row`);
      const reading = (value: unknown) => read({ ...row, [column]: value } as never);
      const empty = reading(null);
      for (const value of ['NaN', 'Infinity', '-Infinity', NaN, Infinity, { t: 'n', f: '1+1' }, [5]]) {
        assert.deepEqual(reading(value), empty, `${kind}.${column} = ${JSON.stringify(value) ?? String(value)}`);
      }
      // A number sent as text is read as that number or as an empty column: never as text.
      const asText = reading('12');
      assert.ok(isDeepStrictEqual(asText, empty) || isDeepStrictEqual(asText, reading(12)), `${kind}.${column} = "12"`);
    }
  }
});

test('RF-301: an empty numeric column is 0, and absent where the field is optional', () => {
  const empty = (row: object, columns: string[]) => ({ ...row, ...Object.fromEntries(columns.map((c) => [c, null])) });
  const hole = rowToBorehole(empty(boreholeToRow(borehole, UID), NUMERIC_COLUMNS.borehole) as never);
  assert.deepEqual(
    [hole.targetDepth, hole.currentDepth, hole.defaultPipeLength, hole.bitDiameter, hole.engineHoursStart,
      hole.compressorHoursStart, hole.currentEngineHours, hole.currentCompressorHours, 'casingInstalledDepth' in hole],
    [0, 0, 0, 0, 0, 0, 0, 0, false]);
  const pipe = rowToPipe(empty(pipeToRow(pipeRecord, UID), NUMERIC_COLUMNS.pipe) as never);
  assert.deepEqual(
    [pipe.startDepth, pipe.endDepth, pipe.pipeLength, pipe.durationSeconds, pipe.penetrationRate, pipe.airPressure,
      pipe.compressorPressure, pipe.bitDiameter, 'pausedSeconds' in pipe],
    [0, 0, 0, 0, 0, 0, 0, 0, false]);
  const ev = rowToEvent(empty(eventToRow(event, UID), NUMERIC_COLUMNS.event) as never);
  assert.deepEqual([ev.depthAtEvent, 'durationMinutes' in ev], [0, false]);
  const log = rowToShiftLog(empty(shiftLogToRow(shiftLog, UID), NUMERIC_COLUMNS.shiftLog) as never);
  assert.deepEqual(
    [log.startDepth, log.endDepth, log.metersDrilledToday, log.productiveHours, log.nonProductiveHours, log.fuelUsedLiters],
    [0, 0, 0, 0, 0, 0]);
});

test('RF-301: what the app writes is not filtered: a row carries the record\'s numbers as they are', () => {
  assert.equal(boreholeToRow(borehole, UID).current_depth, borehole.currentDepth);
  assert.equal(pipeToRow(pipeRecord, UID).end_depth, pipeRecord.endDepth);
  assert.equal(eventToRow(event, UID).depth_at_event, event.depthAtEvent);
  assert.equal(shiftLogToRow(shiftLog, UID).fuel_used_liters, shiftLog.fuelUsedLiters);
});
