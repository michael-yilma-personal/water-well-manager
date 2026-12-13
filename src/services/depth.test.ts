import assert from 'node:assert/strict';
import test from 'node:test';
import { effectiveDepth } from './depth';
import type { Borehole, PipeRecord } from '../types';

/**
 * F-2 criterion 1 (RF-234, tester NEW-6): the depth the field app shows and
 * starts the next pipe from is never less than the deepest end depth of the
 * borehole's saved pipes.
 *
 *   effectiveDepth(borehole: Pick<Borehole, 'id' | 'currentDepth'>, pipes: PipeRecord[]): number
 *
 * Pure: the larger of `currentDepth` and the largest `endDepth` among that
 * borehole's pipes; pipes of other boreholes ignored; never NaN. Deleted pipes
 * are the caller's business: a PipeRecord carries no deleted flag.
 */

const BH = '00000000-0000-4000-8000-0000000000a1';
const OTHER_BH = '00000000-0000-4000-8000-0000000000a2';

function bh(currentDepth: unknown, id: string = BH): Pick<Borehole, 'id' | 'currentDepth'> {
  return { id, currentDepth: currentDepth as number };
}

let seq = 0;
function pipe(endDepth: unknown, boreholeId: string = BH, over: Partial<PipeRecord> = {}): PipeRecord {
  seq += 1;
  const end = endDepth as number;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    boreholeId,
    pipeNumber: seq,
    startDepth: typeof end === 'number' && Number.isFinite(end) ? Math.max(0, end - 6) : 0,
    endDepth: end,
    pipeLength: 6,
    startTime: '2026-12-12T19:30:00.000Z',
    endTime: '2026-12-12T19:41:00.000Z',
    durationSeconds: 600,
    penetrationRate: 36,
    formation: 'Topsoil & Alluvium',
    waterStrike: false,
    airPressure: 250,
    compressorPressure: 300,
    bitType: 'DTH Hammer',
    bitDiameter: 8.5,
    operator: 'Driller',
    gpsCoordinates: { lat: 0, lng: 0 },
    remarks: '',
    synced: true,
    ...over,
  };
}

test('with no pipes the depth is the borehole\'s currentDepth', () => {
  assert.equal(effectiveDepth(bh(18.2), []), 18.2);
  assert.equal(effectiveDepth(bh(0), []), 0);
});

test('the tester\'s case: a stale currentDepth of 24 with pipes saved to 30 gives 30', () => {
  const pipes = [pipe(6), pipe(12), pipe(18), pipe(24), pipe(30)];
  assert.equal(effectiveDepth(bh(24), pipes), 30);
});

test('a currentDepth of 0 with pipes saved gives the deepest pipe', () => {
  assert.equal(effectiveDepth(bh(0), [pipe(4.55), pipe(9.1)]), 9.1);
});

test('a currentDepth ahead of the pipes is kept', () => {
  // Depth can be set without a pipe on this device (a borehole taken over at
  // depth, pipes logged on another phone and not downloaded yet).
  assert.equal(effectiveDepth(bh(36), [pipe(24), pipe(30)]), 36);
});

test('currentDepth equal to the deepest pipe gives that depth', () => {
  assert.equal(effectiveDepth(bh(30), [pipe(24), pipe(30)]), 30);
});

test('the deepest pipe counts, wherever it is in the list', () => {
  assert.equal(effectiveDepth(bh(6), [pipe(30), pipe(6), pipe(18)]), 30);
  assert.equal(effectiveDepth(bh(6), [pipe(6), pipe(30), pipe(18)]), 30);
  assert.equal(effectiveDepth(bh(6), [pipe(18), pipe(6), pipe(30)]), 30);
});

test('it is the deepest endDepth that counts, not the highest pipe number or the last one saved', () => {
  const pipes = [pipe(30, BH, { pipeNumber: 1 }), pipe(12, BH, { pipeNumber: 9 })];
  assert.equal(effectiveDepth(bh(0), pipes), 30);
});

test('pipes of another borehole are ignored', () => {
  assert.equal(effectiveDepth(bh(24), [pipe(24), pipe(90, OTHER_BH)]), 24);
});

test('only another borehole\'s pipes: the depth is the borehole\'s own currentDepth', () => {
  assert.equal(effectiveDepth(bh(12), [pipe(90, OTHER_BH), pipe(120, OTHER_BH)]), 12);
});

test('the same pipes give each borehole its own depth', () => {
  const pipes = [pipe(30), pipe(48, OTHER_BH)];
  assert.equal(effectiveDepth(bh(24, BH), pipes), 30);
  assert.equal(effectiveDepth(bh(24, OTHER_BH), pipes), 48);
});

test('a startDepth deeper than every endDepth does not count: only endDepth does', () => {
  assert.equal(effectiveDepth(bh(10), [pipe(12, BH, { startDepth: 99 })]), 12);
});

test('a NaN currentDepth with pipes gives the deepest pipe, not NaN', () => {
  assert.equal(effectiveDepth(bh(Number.NaN), [pipe(24), pipe(30)]), 30);
});

test('an undefined or null currentDepth with pipes gives the deepest pipe', () => {
  assert.equal(effectiveDepth(bh(undefined), [pipe(30)]), 30);
  assert.equal(effectiveDepth(bh(null), [pipe(30)]), 30);
});

test('a pipe with a NaN or missing endDepth is skipped, the others still count', () => {
  assert.equal(effectiveDepth(bh(24), [pipe(Number.NaN), pipe(30), pipe(undefined)]), 30);
  assert.equal(effectiveDepth(bh(24), [pipe(30), pipe(Number.NaN)]), 30);
});

test('only unusable pipe depths: the depth is currentDepth', () => {
  assert.equal(effectiveDepth(bh(24), [pipe(Number.NaN), pipe(undefined), pipe(null)]), 24);
});

test('nothing usable at all still gives a finite number, never NaN', () => {
  const cases: [unknown, PipeRecord[]][] = [
    [Number.NaN, []],
    [undefined, []],
    [null, []],
    [Number.NaN, [pipe(Number.NaN)]],
    [undefined, [pipe(undefined)]],
    [Number.NaN, [pipe(90, OTHER_BH)]],
  ];
  for (const [current, pipes] of cases) {
    const depth = effectiveDepth(bh(current), pipes);
    assert.equal(typeof depth, 'number', `currentDepth ${String(current)}`);
    assert.ok(Number.isFinite(depth), `currentDepth ${String(current)} gave ${depth}`);
  }
});

test('an infinite value is not a depth', () => {
  assert.equal(effectiveDepth(bh(24), [pipe(Number.POSITIVE_INFINITY), pipe(30)]), 30);
  assert.equal(effectiveDepth(bh(Number.POSITIVE_INFINITY), [pipe(30)]), 30);
});

test('the result is never less than currentDepth or than any of the borehole\'s pipes', () => {
  const depths = [0, 4.55, 9.1, 24, 30, 30.01, 119.99];
  for (const current of depths) {
    for (const deepest of depths) {
      const pipes = [pipe(deepest), pipe(Math.max(0, deepest - 4.55)), pipe(500, OTHER_BH)];
      const depth = effectiveDepth(bh(current), pipes);
      assert.equal(depth, Math.max(current, deepest), `currentDepth ${current}, deepest pipe ${deepest}`);
    }
  }
});

test('pure: the borehole and the pipes are left as they were', () => {
  const borehole = bh(24);
  const pipes = [pipe(30), pipe(6), pipe(18)];
  const before = JSON.stringify({ borehole, pipes });

  effectiveDepth(borehole, pipes);
  effectiveDepth(Object.freeze(borehole), Object.freeze(pipes.map((p) => Object.freeze(p))) as PipeRecord[]);

  assert.equal(JSON.stringify({ borehole, pipes }), before);
});
