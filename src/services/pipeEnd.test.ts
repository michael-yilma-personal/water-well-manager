import assert from 'node:assert/strict';
import test from 'node:test';
import { pipeEndMetrics } from './pipeEnd';
import type { PipePause } from '../types';

// F-1 criterion 1 (RF-201, tester BUG-1): the end of a pipe is the moment
// End Pipe is pressed. pipeEndMetrics is pure: everything it returns comes
// from the timer, the pipe length and the endIso it is given.

const T0 = Date.parse('2026-09-27T08:00:00.000Z');
const at = (min: number, sec = 0) => new Date(T0 + min * 60_000 + sec * 1000).toISOString();
const pause = (start: string, end: string | undefined, n = 1): PipePause => ({
  start,
  ...(end === undefined ? {} : { end }),
  reason: 'Weather',
  eventId: `ev-${n}`,
});

test('a pipe with no pauses drills from its start to the moment End Pipe was pressed', () => {
  const m = pipeEndMetrics({ startTime: at(0) }, 6, at(30));
  assert.equal(m.durationSeconds, 1800);
  assert.equal(m.pausedSeconds, 0);
  assert.deepEqual(m.pauses, []);
  assert.equal(m.penetrationRate, 12);
});

test('an empty pauses list is the same as no pauses', () => {
  const m = pipeEndMetrics({ startTime: at(0), pauses: [] }, 6, at(30));
  assert.equal(m.durationSeconds, 1800);
  assert.equal(m.pausedSeconds, 0);
  assert.deepEqual(m.pauses, []);
});

test('the returned endTime is exactly the endIso passed in', () => {
  const endIso = '2026-09-27T08:17:42.123Z';
  assert.equal(pipeEndMetrics({ startTime: at(0) }, 6, endIso).endTime, endIso);
  const paused = pipeEndMetrics({ startTime: at(0), pauses: [pause(at(5), undefined)] }, 6, endIso);
  assert.equal(paused.endTime, endIso);
});

test('a closed pause comes off the drilling time and is reported as paused time', () => {
  const pauses = [pause(at(10), at(25))];
  const m = pipeEndMetrics({ startTime: at(0), pauses }, 6, at(40));
  assert.equal(m.durationSeconds, 25 * 60);
  assert.equal(m.pausedSeconds, 15 * 60);
  assert.deepEqual(m.pauses, pauses);
});

test('several pauses all come off the drilling time', () => {
  const pauses = [pause(at(5), at(10), 1), pause(at(20), at(22), 2), pause(at(25), at(25, 30), 3)];
  const m = pipeEndMetrics({ startTime: at(0), pauses }, 6, at(30));
  assert.equal(m.pausedSeconds, 7 * 60 + 30);
  assert.equal(m.durationSeconds, 30 * 60 - (7 * 60 + 30));
  assert.equal(m.durationSeconds + m.pausedSeconds, 30 * 60);
  assert.deepEqual(m.pauses, pauses);
  // 6 m in 1350 s = 16 m/hr
  assert.equal(m.penetrationRate, 16);
});

test('ending while paused closes the open pause at endIso and counts it as paused', () => {
  const m = pipeEndMetrics({ startTime: at(0), pauses: [pause(at(10), undefined)] }, 6, at(18));
  assert.equal(m.pauses.length, 1);
  assert.equal(m.pauses[0].end, at(18));
  assert.equal(m.pauses[0].start, at(10));
  assert.equal(m.pauses[0].reason, 'Weather');
  assert.equal(m.pauses[0].eventId, 'ev-1');
  assert.equal(m.pausedSeconds, 8 * 60);
  assert.equal(m.durationSeconds, 10 * 60);
  assert.equal(m.penetrationRate, 36);
});

test('an earlier closed pause is kept as it was when a later open one is closed', () => {
  const m = pipeEndMetrics(
    { startTime: at(0), pauses: [pause(at(2), at(4), 1), pause(at(10), undefined, 2)] },
    6,
    at(15),
  );
  assert.equal(m.pauses.length, 2);
  assert.equal(m.pauses[0].end, at(4));
  assert.equal(m.pauses[1].end, at(15));
  assert.equal(m.pausedSeconds, 7 * 60);
  assert.equal(m.durationSeconds, 8 * 60);
});

test('no returned pause is left open', () => {
  const m = pipeEndMetrics({ startTime: at(0), pauses: [pause(at(1), undefined)] }, 6, at(2));
  assert.ok(m.pauses.every((p) => typeof p.end === 'string' && p.end.length > 0));
});

test('the timer passed in is not modified', () => {
  const open = pause(at(10), undefined);
  const timer = { startTime: at(0), pauses: [open] };
  const before = JSON.parse(JSON.stringify(timer));
  pipeEndMetrics(timer, 6, at(18));
  assert.deepEqual(JSON.parse(JSON.stringify(timer)), before);
  assert.equal(open.end, undefined);
  assert.equal(timer.pauses.length, 1);
});

test('duration is at least one second when End Pipe is pressed at the start instant', () => {
  const m = pipeEndMetrics({ startTime: at(0) }, 6, at(0));
  assert.equal(m.durationSeconds, 1);
  assert.equal(m.pausedSeconds, 0);
  assert.ok(Number.isFinite(m.penetrationRate));
  // 6 m over the one-second floor: 6 / (1 / 3600)
  assert.equal(m.penetrationRate, 21600);
});

test('duration is at least one second when the whole pipe was spent paused', () => {
  const m = pipeEndMetrics({ startTime: at(0), pauses: [pause(at(0), undefined)] }, 6, at(12));
  assert.equal(m.durationSeconds, 1);
  assert.equal(m.pausedSeconds, 12 * 60);
  assert.ok(Number.isFinite(m.penetrationRate));
});

test('an endIso before the start never gives negative or zero time', () => {
  const m = pipeEndMetrics({ startTime: at(10) }, 6, at(0));
  assert.equal(m.durationSeconds, 1);
  assert.equal(m.pausedSeconds, 0);
  assert.ok(Number.isFinite(m.penetrationRate) && m.penetrationRate >= 0);
});

test('penetration rate is pipe length over drilling hours, rounded to 2 decimals', () => {
  // 4.55 m in 1234 s = 13.2739... m/hr
  assert.equal(pipeEndMetrics({ startTime: at(0) }, 4.55, at(20, 34)).penetrationRate, 13.27);
  // 6 m in 420 s = 51.4285... m/hr
  assert.equal(pipeEndMetrics({ startTime: at(0) }, 6, at(7)).penetrationRate, 51.43);
  // 3 m in 1 h
  assert.equal(pipeEndMetrics({ startTime: at(0) }, 3, at(60)).penetrationRate, 3);
});

test('paused time is not drilling time for the rate either', () => {
  // 6 m, 60 minutes elapsed, 30 of them paused: 12 m/hr, not 6.
  const m = pipeEndMetrics({ startTime: at(0), pauses: [pause(at(10), at(40))] }, 6, at(60));
  assert.equal(m.penetrationRate, 12);
});

test('seconds are whole numbers', () => {
  const m = pipeEndMetrics(
    { startTime: '2026-09-27T08:00:00.250Z', pauses: [pause('2026-09-27T08:01:00.100Z', '2026-09-27T08:02:00.900Z')] },
    6,
    '2026-09-27T08:10:00.750Z',
  );
  assert.ok(Number.isInteger(m.durationSeconds));
  assert.ok(Number.isInteger(m.pausedSeconds));
});

// The outside tester's run: End Pipe pressed about 31 s after the start with a
// 9 s pause; the dialog then stayed open and the saved pipe grew with it.
const TESTER = {
  startTime: '2026-12-12T16:39:50.692Z',
  pauses: [pause('2026-12-12T16:40:06.570Z', '2026-12-12T16:40:15.698Z')],
};
const TESTER_END = '2026-12-12T16:40:21.500Z';

test("the tester's pipe: about 21 s drilling and 9 s paused at the press", () => {
  const m = pipeEndMetrics(TESTER, 6, TESTER_END);
  assert.equal(m.endTime, TESTER_END);
  assert.equal(m.pausedSeconds, 9);
  // 30.808 s elapsed less 9.128 s paused = 21.68 s; whole seconds either way.
  assert.ok(m.durationSeconds === 21 || m.durationSeconds === 22, `durationSeconds ${m.durationSeconds}`);
  const fromShown = Math.round((6 / (m.durationSeconds / 3600)) * 100) / 100;
  const fromExact = 996.31; // 6 / (21.68 / 3600)
  assert.ok(
    m.penetrationRate === fromShown || m.penetrationRate === fromExact,
    `penetrationRate ${m.penetrationRate}`,
  );
  assert.deepEqual(m.pauses, TESTER.pauses);
});

test('the result does not depend on the clock: the same press gives the same metrics a minute or a day later', (t) => {
  assert.equal(pipeEndMetrics.length, 3, 'takes the timer, the length and endIso; no clock');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(TESTER_END) });
  const atPress = pipeEndMetrics(TESTER, 6, TESTER_END);
  t.mock.timers.setTime(Date.parse(TESTER_END) + 60_000);
  const aMinuteLater = pipeEndMetrics(TESTER, 6, TESTER_END);
  t.mock.timers.setTime(Date.parse(TESTER_END) + 86_400_000);
  const aDayLater = pipeEndMetrics(TESTER, 6, TESTER_END);
  t.mock.timers.setTime(Date.parse(TESTER.startTime) - 3_600_000);
  const clockSetBack = pipeEndMetrics(TESTER, 6, TESTER_END);
  assert.deepEqual(aMinuteLater, atPress);
  assert.deepEqual(aDayLater, atPress);
  assert.deepEqual(clockSetBack, atPress);
});

test('ending while paused does not depend on the clock either', (t) => {
  const timer = { startTime: at(0), pauses: [pause(at(10), undefined)] };
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(18)) });
  const atPress = pipeEndMetrics(timer, 6, at(18));
  t.mock.timers.setTime(Date.parse(at(48)));
  const later = pipeEndMetrics(timer, 6, at(18));
  assert.deepEqual(later, atPress);
  assert.equal(later.pauses[0].end, at(18));
  assert.equal(later.pausedSeconds, 8 * 60);
});

// Validate mode: malformed input. The interface promises durationSeconds of at
// least 1 and a rate in m/hr; a timer read back from a damaged store, or an
// unreadable press instant, must not turn that into NaN in a saved record.
test('an unreadable endIso or start time never gives NaN seconds or a NaN rate', () => {
  for (const [startTime, endIso] of [
    [at(0), 'not a date'],
    ['garbage', at(5)],
    ['', at(5)],
  ]) {
    const m = pipeEndMetrics({ startTime, pauses: [] }, 4.55, endIso);
    assert.ok(
      Number.isFinite(m.durationSeconds) && m.durationSeconds >= 1,
      `durationSeconds ${m.durationSeconds} for start ${JSON.stringify(startTime)}, end ${JSON.stringify(endIso)}`,
    );
    assert.ok(Number.isFinite(m.pausedSeconds) && m.pausedSeconds >= 0, `pausedSeconds ${m.pausedSeconds}`);
    assert.ok(Number.isFinite(m.penetrationRate), `penetrationRate ${m.penetrationRate}`);
  }
});

test('a pipe length of zero gives a rate of zero, not NaN or Infinity', () => {
  const m = pipeEndMetrics({ startTime: at(0), pauses: [] }, 0, at(0));
  assert.equal(m.penetrationRate, 0);
  assert.equal(m.durationSeconds, 1);
});
