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

// --- F-2 criterion 8 (RF-237, tester NEW-9) ----------------------------------
// geoErrorMessage(code, permission?: 'granted' | 'prompt' | 'denied'): when
// finding the position times out or fails while the location permission is
// still unanswered or denied, the message is the permission one. Otherwise as
// before.

type Permission = 'granted' | 'prompt' | 'denied';
const withPermission = geoErrorMessage as (code: number | undefined, permission?: Permission) => string;

for (const permission of ['prompt', 'denied'] as const) {
  test(`a timeout while the permission is '${permission}' gives exactly the permission message`, () => {
    assert.equal(withPermission(TIMEOUT, permission), geoErrorMessage(PERMISSION_DENIED));
  });

  test(`position unavailable while the permission is '${permission}' gives exactly the permission message`, () => {
    assert.equal(withPermission(POSITION_UNAVAILABLE, permission), geoErrorMessage(PERMISSION_DENIED));
  });

  test(`with the permission '${permission}' a timeout no longer suggests waiting or open sky`, () => {
    assert.doesNotMatch(withPermission(TIMEOUT, permission), /timed out|time out|timeout|too long|open sky/i);
    assert.match(withPermission(TIMEOUT, permission), /permission|denied|not allowed|blocked/i);
  });
}

test('with the permission granted, a timeout and position unavailable keep their own messages', () => {
  assert.equal(withPermission(TIMEOUT, 'granted'), geoErrorMessage(TIMEOUT));
  assert.equal(withPermission(POSITION_UNAVAILABLE, 'granted'), geoErrorMessage(POSITION_UNAVAILABLE));
  assert.match(withPermission(TIMEOUT, 'granted'), /timed out|time out|timeout|too long/i);
  assert.doesNotMatch(withPermission(TIMEOUT, 'granted'), /permission|denied/i);
  assert.doesNotMatch(withPermission(POSITION_UNAVAILABLE, 'granted'), /permission|denied/i);
});

test('with no permission given (it could not be read), codes 2 and 3 keep their own messages', () => {
  assert.equal(withPermission(TIMEOUT, undefined), geoErrorMessage(TIMEOUT));
  assert.equal(withPermission(POSITION_UNAVAILABLE, undefined), geoErrorMessage(POSITION_UNAVAILABLE));
  assert.notEqual(withPermission(TIMEOUT, undefined), geoErrorMessage(PERMISSION_DENIED));
  assert.notEqual(withPermission(POSITION_UNAVAILABLE, undefined), geoErrorMessage(PERMISSION_DENIED));
});

test('permission denied (code 1) is the same message whatever the permission value', () => {
  const expected = geoErrorMessage(PERMISSION_DENIED);
  for (const permission of ['granted', 'prompt', 'denied', undefined] as const) {
    assert.equal(withPermission(PERMISSION_DENIED, permission), expected, `permission ${permission}`);
  }
  assert.match(expected, /permission|denied|not allowed|blocked/i);
});

test('an unknown code or no code keeps the not supported / unknown message whatever the permission value', () => {
  const fallback = geoErrorMessage(undefined);
  for (const permission of ['granted', 'prompt', 'denied', undefined] as const) {
    for (const code of [undefined, 0, 4, 99, -1, 1.5, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(withPermission(code, permission), fallback, `code ${code}, permission ${permission}`);
    }
  }
});

test('a permission value that is none of the three changes nothing', () => {
  const odd = withPermission as (code: number | undefined, permission?: unknown) => string;
  for (const permission of ['', 'unknown', 'PROMPT', 'Denied', null, 0, 1, true, {}]) {
    assert.equal(odd(TIMEOUT, permission), geoErrorMessage(TIMEOUT), `permission ${JSON.stringify(permission)}`);
    assert.equal(
      odd(POSITION_UNAVAILABLE, permission),
      geoErrorMessage(POSITION_UNAVAILABLE),
      `permission ${JSON.stringify(permission)}`
    );
  }
});

test('with a permission value there are still exactly the same four messages, none blank', () => {
  const known = new Set([
    geoErrorMessage(PERMISSION_DENIED),
    geoErrorMessage(POSITION_UNAVAILABLE),
    geoErrorMessage(TIMEOUT),
    geoErrorMessage(undefined),
  ]);
  for (const permission of ['granted', 'prompt', 'denied', undefined] as const) {
    for (const code of [1, 2, 3, undefined, 0, 99]) {
      const message = withPermission(code, permission);
      assert.ok(message.trim().length > 0);
      assert.ok(known.has(message), `code ${code}, permission ${permission}: ${message}`);
    }
  }
});

// --- F-2 criterion 8: geoPermission() ------------------------------------------
// "The state of the location permission, or undefined where it cannot be read".
// What it returns is handed to geoErrorMessage, so anything it cannot vouch for
// must be undefined: a guess of 'prompt' would turn a real timeout under open
// sky into "permission denied".

import { geoPermission } from './geolocation';

function withNavigator<T>(value: unknown, run: () => Promise<T>): Promise<T> {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
  return run().finally(() => {
    if (had) Object.defineProperty(globalThis, 'navigator', had);
    else delete (globalThis as { navigator?: unknown }).navigator;
  });
}

test('geoPermission is undefined where there is no Permissions API', async () => {
  assert.equal(await withNavigator({}, geoPermission), undefined);
  assert.equal(await withNavigator({ permissions: {} }, geoPermission), undefined);
  assert.equal(await withNavigator({ permissions: null }, geoPermission), undefined);
});

test('geoPermission is undefined where there is no navigator at all', async () => {
  assert.equal(await withNavigator(undefined, geoPermission), undefined);
});

test('geoPermission is undefined when the query is refused, rejecting or throwing', async () => {
  const rejecting = { permissions: { query: () => Promise.reject(new TypeError('not supported')) } };
  const throwing = {
    permissions: {
      query: () => {
        throw new TypeError('not supported');
      },
    },
  };
  assert.equal(await withNavigator(rejecting, geoPermission), undefined);
  assert.equal(await withNavigator(throwing, geoPermission), undefined);
});

test('geoPermission is undefined for a state that is none of the three, or no status', async () => {
  for (const status of [null, undefined, {}, { state: 'unknown' }, { state: '' }, { state: 'PROMPT' }, { state: 1 }]) {
    const nav = { permissions: { query: async () => status } };
    assert.equal(await withNavigator(nav, geoPermission), undefined, JSON.stringify(status));
  }
});

for (const state of ['granted', 'prompt', 'denied'] as const) {
  test(`geoPermission reports '${state}' as the browser gives it`, async () => {
    const nav = { permissions: { query: async () => ({ state }) } };
    assert.equal(await withNavigator(nav, geoPermission), state);
  });
}

test('geoPermission asks about geolocation and nothing else', async () => {
  const asked: unknown[] = [];
  const nav = {
    permissions: {
      query: async (descriptor: unknown) => {
        asked.push(descriptor);
        return { state: 'prompt' };
      },
    },
  };
  await withNavigator(nav, geoPermission);
  assert.deepEqual(asked, [{ name: 'geolocation' }]);
});

test('geoPermission never rejects', async () => {
  const hostile = {
    get permissions(): never {
      throw new Error('getter broke');
    },
  };
  assert.equal(await withNavigator(hostile, geoPermission), undefined);
});
