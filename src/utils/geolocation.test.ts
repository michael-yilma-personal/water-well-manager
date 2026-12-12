import assert from 'node:assert/strict';
import test from 'node:test';
import { geoErrorMessage } from './geolocation';

// F-1 criterion 5 (RF-205, tester BUG-6): Auto-Detect GPS never fails
// silently. Codes are those of GeolocationPositionError.
const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

test('permission denied is named as such', () => {
  assert.match(geoErrorMessage(PERMISSION_DENIED), /permission|denied|not allowed|blocked/i);
});

test('position unavailable is named as such', () => {
  assert.match(geoErrorMessage(POSITION_UNAVAILABLE), /unavailable|not available|could not (be )?(determine|find|get)/i);
});

test('a timeout is named as such', () => {
  assert.match(geoErrorMessage(TIMEOUT), /timed out|time out|timeout|too long/i);
});

test('no code at all gives the not supported / unknown message', () => {
  assert.match(geoErrorMessage(undefined), /not supported|unsupported|unknown/i);
});

test('an unknown code gives the same message as no code', () => {
  const fallback = geoErrorMessage(undefined);
  for (const code of [0, 4, 99, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(geoErrorMessage(code), fallback, `code ${code}`);
  }
});

test('the three reasons and the fallback are four different messages', () => {
  const messages = [
    geoErrorMessage(PERMISSION_DENIED),
    geoErrorMessage(POSITION_UNAVAILABLE),
    geoErrorMessage(TIMEOUT),
    geoErrorMessage(undefined),
  ];
  assert.equal(new Set(messages).size, 4);
});

test('a reason is not described as another reason', () => {
  assert.doesNotMatch(geoErrorMessage(PERMISSION_DENIED), /timed out|timeout/i);
  assert.doesNotMatch(geoErrorMessage(TIMEOUT), /permission|denied/i);
  assert.doesNotMatch(geoErrorMessage(POSITION_UNAVAILABLE), /permission|denied|timed out|timeout/i);
});

test('no message is empty or blank', () => {
  for (const code of [1, 2, 3, undefined, 0, 99, -1, Number.NaN]) {
    const message = geoErrorMessage(code);
    assert.equal(typeof message, 'string', `code ${code}`);
    assert.ok(message.trim().length > 0, `code ${code}`);
  }
});
