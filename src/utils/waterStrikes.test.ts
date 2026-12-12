import assert from 'node:assert/strict';
import test from 'node:test';
import { listWaterStrikes, strikePipeIds } from './waterStrikes';
import type { DrillingEvent, EventType, PipeRecord, WaterStrikeDetails } from '../types';

// F-1 criterion 2 (RF-202, tester BUG-2): one definition of a water strike.
// A strike is a pipe saved with waterStrike, or a "Water Strike" event. An
// event belongs to the pipe whose start-to-end time contains its timestamp,
// otherwise to the last pipe that ended before it. An event whose pipe is
// itself marked is the same strike, counted once, with the pipe's details.

const T0 = Date.parse('2026-12-12T08:00:00.000Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

/**
 * Pipe n (1-based) drills (n-1)*6 to n*6 m. It starts 20 minutes after the
 * previous one started and takes 10 minutes, so there is a 10 minute gap
 * between pipes: pipe n runs from minute (n-1)*20 to (n-1)*20 + 10.
 */
const pipeStart = (n: number) => (n - 1) * 20;
const pipeEnd = (n: number) => pipeStart(n) + 10;
const duringPipe = (n: number) => at(pipeStart(n) + 5);
const afterPipe = (n: number) => at(pipeEnd(n) + 5);

function pipe(n: number, strike?: Partial<WaterStrikeDetails> | true): PipeRecord {
  const record: PipeRecord = {
    id: `pipe-${n}`,
    boreholeId: 'bh',
    pipeNumber: n,
    startDepth: (n - 1) * 6,
    endDepth: n * 6,
    pipeLength: 6,
    startTime: at(pipeStart(n)),
    endTime: at(pipeEnd(n)),
    durationSeconds: 600,
    penetrationRate: 36,
    formation: 'Weathered Basalt',
    waterStrike: strike !== undefined,
    airPressure: 250,
    compressorPressure: 300,
    bitType: 'DTH Hammer',
    bitDiameter: 6.5,
    operator: 'driller',
    gpsCoordinates: { lat: 0, lng: 0 },
    remarks: '',
    synced: true,
  };
  if (strike !== undefined && strike !== true) {
    record.waterStrikeDetails = { depth: n * 6 - 3, flowRateLpm: 40, ...strike };
  }
  return record;
}

let eventSeq = 0;
function event(
  timestamp: string,
  depth: number,
  details: DrillingEvent['details'] = {},
  type: EventType = 'Water Strike',
): DrillingEvent {
  eventSeq += 1;
  return {
    id: `event-${eventSeq}`,
    boreholeId: 'bh',
    type,
    title: type,
    timestamp,
    isNPT: false,
    operator: 'driller',
    depthAtEvent: depth,
    details: type === 'Water Strike' ? { waterStrikeDepth: depth, ...details } : details,
    synced: true,
  };
}

const pipes = (count: number, marked: Record<number, Partial<WaterStrikeDetails> | true> = {}) =>
  Array.from({ length: count }, (_, i) => pipe(i + 1, marked[i + 1]));

test('no pipes and no events: no strikes', () => {
  const strikes = listWaterStrikes([], []);
  assert.deepEqual(strikes, []);
  assert.deepEqual(strikePipeIds(strikes), new Set());
  assert.deepEqual(strikePipeIds([]), new Set());
});

test('pipes with no strike and no events: no strikes', () => {
  assert.deepEqual(listWaterStrikes(pipes(4), []), []);
});

test('a pipe saved with a water strike is one strike with the pipe details', () => {
  const strikes = listWaterStrikes(
    pipes(3, { 2: { depth: 9.5, flowRateLpm: 75, staticWaterLevel: 4.2 } }),
    [],
  );
  assert.equal(strikes.length, 1);
  const [s] = strikes;
  assert.equal(s.source, 'pipe');
  assert.equal(s.pipeId, 'pipe-2');
  assert.equal(s.depth, 9.5);
  assert.equal(s.flowRateLpm, 75);
  assert.equal(s.staticWaterLevel, 4.2);
  assert.equal(typeof s.timestamp, 'string');
  assert.ok(!Number.isNaN(Date.parse(s.timestamp)), 'timestamp is a date');
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-2']));
});

test('a pipe strike without a static water level has none', () => {
  const [s] = listWaterStrikes(pipes(1, { 1: { depth: 3, flowRateLpm: 20 } }), []);
  assert.equal(s.flowRateLpm, 20);
  assert.equal(s.staticWaterLevel, undefined);
});

test('a pipe marked as a strike with no details is still a strike and gets no made-up flow', () => {
  const strikes = listWaterStrikes(pipes(2, { 2: true }), []);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].source, 'pipe');
  assert.equal(strikes[0].pipeId, 'pipe-2');
  assert.equal(strikes[0].flowRateLpm, undefined);
  assert.equal(strikes[0].staticWaterLevel, undefined);
  assert.ok(Number.isFinite(strikes[0].depth));
  assert.ok(strikes[0].depth >= 6 && strikes[0].depth <= 12, 'depth is within the pipe');
});

test('a Water Strike event during a pipe belongs to that pipe', () => {
  const ev = event(duringPipe(2), 8, { waterStrikeLpm: 55, staticWaterLevel: 3.1 });
  const strikes = listWaterStrikes(pipes(3), [ev]);
  assert.equal(strikes.length, 1);
  const [s] = strikes;
  assert.equal(s.source, 'event');
  assert.equal(s.pipeId, 'pipe-2');
  assert.equal(s.depth, 8);
  assert.equal(s.flowRateLpm, 55);
  assert.equal(s.staticWaterLevel, 3.1);
  assert.equal(s.timestamp, ev.timestamp);
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-2']));
});

test('an event strike with no flow or static level has neither: nothing is made up', () => {
  const [s] = listWaterStrikes(pipes(2), [event(duringPipe(1), 4)]);
  assert.equal(s.flowRateLpm, undefined);
  assert.equal(s.staticWaterLevel, undefined);
  assert.equal(s.depth, 4);
});

test('an event with only depthAtEvent is still listed at that depth', () => {
  const ev = event(duringPipe(1), 4);
  delete ev.details.waterStrikeDepth;
  const [s] = listWaterStrikes(pipes(2), [ev]);
  assert.equal(s.depth, 4);
});

test('an event between two pipes belongs to the last pipe that ended before it', () => {
  const strikes = listWaterStrikes(pipes(4), [event(afterPipe(2), 12)]);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].pipeId, 'pipe-2');
  assert.equal(strikes[0].source, 'event');
});

test('an event after the last pipe belongs to the last pipe', () => {
  const strikes = listWaterStrikes(pipes(3), [event(at(600), 18)]);
  assert.equal(strikes[0].pipeId, 'pipe-3');
});

test('attribution does not depend on the order the pipes or events are passed in', () => {
  const evs = [event(afterPipe(2), 12), event(duringPipe(4), 20)];
  const forward = listWaterStrikes(pipes(4), evs);
  const reversed = listWaterStrikes(pipes(4).reverse(), [...evs].reverse());
  assert.deepEqual(reversed, forward);
  assert.deepEqual(forward.map((s) => s.pipeId), ['pipe-2', 'pipe-4']);
});

test('an event before any pipe has no pipe but is still listed and counted', () => {
  const ev = event(at(-30), 0, { waterStrikeLpm: 10 });
  const strikes = listWaterStrikes(pipes(2), [ev]);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].pipeId, undefined);
  assert.equal(strikes[0].source, 'event');
  assert.equal(strikes[0].flowRateLpm, 10);
  assert.equal(strikes[0].timestamp, ev.timestamp);
  assert.deepEqual(strikePipeIds(strikes), new Set());
});

test('an event with no pipes at all is listed without a pipe', () => {
  const strikes = listWaterStrikes([], [event(at(5), 2.5)]);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].pipeId, undefined);
  assert.equal(strikes[0].depth, 2.5);
  assert.deepEqual(strikePipeIds(strikes), new Set());
});

test('an event on a pipe that is itself marked is one strike, with the pipe details', () => {
  const strikes = listWaterStrikes(
    pipes(3, { 2: { depth: 10, flowRateLpm: 80, staticWaterLevel: 5 } }),
    [event(duringPipe(2), 9, { waterStrikeLpm: 15, staticWaterLevel: 2 })],
  );
  assert.equal(strikes.length, 1);
  const [s] = strikes;
  assert.equal(s.pipeId, 'pipe-2');
  assert.equal(s.depth, 10);
  assert.equal(s.flowRateLpm, 80);
  assert.equal(s.staticWaterLevel, 5);
  assert.equal(s.source, 'pipe');
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-2']));
});

test('an event logged after a marked pipe ended, before the next started, is that same strike', () => {
  const strikes = listWaterStrikes(
    pipes(3, { 2: { depth: 10, flowRateLpm: 80 } }),
    [event(afterPipe(2), 12, { waterStrikeLpm: 15 })],
  );
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].pipeId, 'pipe-2');
  assert.equal(strikes[0].flowRateLpm, 80);
  assert.equal(strikes[0].depth, 10);
});

test('several events on one marked pipe are still that one strike', () => {
  const strikes = listWaterStrikes(
    pipes(3, { 2: { depth: 10, flowRateLpm: 80 } }),
    [event(duringPipe(2), 8), event(afterPipe(2), 12)],
  );
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].source, 'pipe');
});

test('the pipe details win even where the pipe has no static level and the event has one', () => {
  const strikes = listWaterStrikes(
    pipes(2, { 1: { depth: 4, flowRateLpm: 30 } }),
    [event(duringPipe(1), 4, { waterStrikeLpm: 99, staticWaterLevel: 1.5 })],
  );
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].flowRateLpm, 30);
  assert.equal(strikes[0].depth, 4);
});

test('two events on the same unmarked pipe are two strikes on one pipe', () => {
  const strikes = listWaterStrikes(pipes(3), [
    event(duringPipe(2), 7, { waterStrikeLpm: 10 }),
    event(afterPipe(2), 11, { waterStrikeLpm: 60 }),
  ]);
  assert.equal(strikes.length, 2);
  assert.deepEqual(strikes.map((s) => s.pipeId), ['pipe-2', 'pipe-2']);
  assert.deepEqual(strikes.map((s) => s.source), ['event', 'event']);
  assert.deepEqual(strikes.map((s) => s.flowRateLpm), [10, 60]);
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-2']));
});

test('a marked pipe and an event on a different pipe are two strikes', () => {
  const strikes = listWaterStrikes(pipes(4, { 3: { depth: 15, flowRateLpm: 40 } }), [
    event(duringPipe(1), 2, { waterStrikeLpm: 5 }),
  ]);
  assert.equal(strikes.length, 2);
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-1', 'pipe-3']));
});

test('strikes are listed shallowest first, whatever order they were recorded or passed in', () => {
  const marked = pipes(6, {
    5: { depth: 27, flowRateLpm: 90 },
    2: { depth: 8, flowRateLpm: 20 },
  });
  const evs = [
    event(duringPipe(6), 33, { waterStrikeLpm: 120 }),
    event(duringPipe(1), 1.5, { waterStrikeLpm: 2 }),
    event(duringPipe(3), 14, { waterStrikeLpm: 35 }),
  ];
  const expected = [1.5, 8, 14, 27, 33];
  assert.deepEqual(listWaterStrikes(marked, evs).map((s) => s.depth), expected);
  assert.deepEqual(listWaterStrikes([...marked].reverse(), [...evs].reverse()).map((s) => s.depth), expected);
  assert.deepEqual(
    listWaterStrikes(marked, evs).map((s) => s.source),
    ['event', 'pipe', 'event', 'pipe', 'event'],
  );
});

test('a deeper strike logged earlier in time still sorts after a shallower one', () => {
  // Depth, not time, orders the list: a late event reporting a shallow strike.
  const strikes = listWaterStrikes(pipes(4, { 1: { depth: 5, flowRateLpm: 10 } }), [
    event(duringPipe(4), 2, { waterStrikeLpm: 1 }),
  ]);
  assert.deepEqual(strikes.map((s) => s.depth), [2, 5]);
});

test('events that are not Water Strike are ignored, even if they carry strike-like details', () => {
  const others: EventType[] = [
    'Breakdown', 'Rod Connection', 'Bit Change', 'Refueling', 'Maintenance',
    'Change Formation', 'Take Photo', 'General Note', 'Drilling Paused',
  ];
  const evs = others.map((type, i) =>
    event(duringPipe(1 + (i % 3)), 5, { waterStrikeLpm: 50, waterStrikeDepth: 5, staticWaterLevel: 2 }, type),
  );
  const strikes = listWaterStrikes(pipes(3), evs);
  assert.deepEqual(strikes, []);
  assert.deepEqual(strikePipeIds(strikes), new Set());
});

test('other events do not hide or duplicate a real strike', () => {
  const strikes = listWaterStrikes(pipes(3, { 2: { depth: 9, flowRateLpm: 33 } }), [
    event(duringPipe(2), 9, { notes: 'hose burst' }, 'Breakdown'),
    event(duringPipe(3), 14, { fuelLiters: 100 }, 'Refueling'),
  ]);
  assert.equal(strikes.length, 1);
  assert.equal(strikes[0].source, 'pipe');
});

test('the inputs are not reordered or modified', () => {
  const ps = pipes(4, { 4: { depth: 21, flowRateLpm: 5 }, 1: { depth: 3, flowRateLpm: 5 } }).reverse();
  const evs = [event(duringPipe(3), 15), event(duringPipe(2), 9)];
  const psBefore = JSON.parse(JSON.stringify(ps));
  const evsBefore = JSON.parse(JSON.stringify(evs));
  listWaterStrikes(ps, evs);
  assert.deepEqual(JSON.parse(JSON.stringify(ps)), psBefore);
  assert.deepEqual(JSON.parse(JSON.stringify(evs)), evsBefore);
});

test('strikePipeIds leaves out strikes that have no pipe and lists each pipe once', () => {
  const strikes = listWaterStrikes(pipes(3, { 3: { depth: 15, flowRateLpm: 40 } }), [
    event(at(-10), 0),
    event(duringPipe(1), 2),
    event(afterPipe(1), 6),
  ]);
  assert.equal(strikes.length, 4);
  const ids = strikePipeIds(strikes);
  assert.ok(ids instanceof Set);
  assert.deepEqual(ids, new Set(['pipe-1', 'pipe-3']));
  assert.equal(ids.has(undefined as unknown as string), false);
});

// The outside tester's borehole: six 6 m pipes, 0-6 ... 30-36 m. Pipe 5
// (24-30 m) was saved with a water strike, and a Water Strike event at 24.0 m
// was logged after pipe 4 ended and before pipe 5 started. The Pipe Log said
// one strike and Downtime said another number.
test("the tester's borehole has two strikes, on pipes 4 and 5", () => {
  const ps = pipes(6, { 5: { depth: 27, flowRateLpm: 45, staticWaterLevel: 12 } });
  const ev = event(afterPipe(4), 24.0, { waterStrikeLpm: 30 });
  const strikes = listWaterStrikes(ps, [ev]);

  assert.equal(strikes.length, 2);
  assert.deepEqual(strikes.map((s) => s.depth), [24, 27]);
  assert.deepEqual(strikes.map((s) => s.source), ['event', 'pipe']);
  assert.deepEqual(strikes.map((s) => s.pipeId), ['pipe-4', 'pipe-5']);
  assert.deepEqual(strikes.map((s) => s.flowRateLpm), [30, 45]);
  assert.deepEqual(strikePipeIds(strikes), new Set(['pipe-4', 'pipe-5']));
});

test("every consumer of the tester's borehole gets the same two strikes", () => {
  const ps = pipes(6, { 5: { depth: 27, flowRateLpm: 45 } });
  const ev = event(afterPipe(4), 24.0, { waterStrikeLpm: 30 });
  // Each screen and report calls the same function with its own copy or
  // ordering of the same records; the count may not differ between them.
  const first = listWaterStrikes(ps, [ev]);
  const second = listWaterStrikes([...ps].reverse(), [ev]);
  const third = listWaterStrikes(ps.map((p) => ({ ...p })), [{ ...ev, details: { ...ev.details } }]);
  assert.equal(first.length, 2);
  assert.deepEqual(second, first);
  assert.deepEqual(third, first);
});

// Validate mode: values the tests above did not pin down.
test('a measured flow or static level of zero is kept as zero, not dropped as if missing', () => {
  const marked = listWaterStrikes([pipe(1, { flowRateLpm: 0, staticWaterLevel: 0 })], []);
  assert.equal(marked[0].flowRateLpm, 0);
  assert.equal(marked[0].staticWaterLevel, 0);
  const logged = listWaterStrikes(pipes(1), [event(duringPipe(1), 3, { waterStrikeLpm: 0, staticWaterLevel: 0 })]);
  assert.equal(logged[0].flowRateLpm, 0);
  assert.equal(logged[0].staticWaterLevel, 0);
});

test('an event with an unreadable timestamp is still a strike, on no pipe, and does not upset the order', () => {
  const strikes = listWaterStrikes(pipes(3, { 2: true }), [
    event('not a date', 1),
    event(duringPipe(3), 15),
  ]);
  assert.equal(strikes.length, 3);
  assert.deepEqual(strikes.map((s) => s.depth), [1, 12, 15]);
  assert.equal(strikes[0].pipeId, undefined);
  assert.deepEqual([...strikePipeIds(strikes)].sort(), ['pipe-2', 'pipe-3']);
});

test('a marked pipe with no details is listed at the depth the pipe ended', () => {
  const [strike] = listWaterStrikes(pipes(2, { 2: true }), []);
  assert.equal(strike.depth, 12);
  assert.equal(strike.timestamp, at(pipeEnd(2)));
});
