import assert from 'node:assert/strict';
import test from 'node:test';
import { decideSignOut, lostMembershipNotice } from './orgSwitch';

/**
 * F-2 criteria 2 and 3 (RF-230, RF-231):
 *
 *   "When records cannot be uploaded because the account has lost its
 *    membership (criterion 2), or are parked ("Not Sent"), Sign out is offered:
 *    a confirmation states how many records will be discarded from this phone
 *    ... Records merely waiting on a connection, or held by an inactive
 *    subscription, still block sign-out as today."
 *
 *   "... a blocking notice naming the reason and how many records on the phone
 *    cannot be uploaded"
 *
 * The rule takes no subscription input: records held by an inactive
 * subscription are pending records of an account that still has its
 * membership, so they are the `pending > 0, membershipLost false` rows.
 */

type Input = Parameters<typeof decideSignOut>[0];
const none: Input = { pending: 0, parked: 0, membershipLost: false, sessionGone: false };

// --- it must still refuse ---------------------------------------------------------

test('records waiting on a connection (or on the subscription) refuse sign-out', () => {
  assert.deepEqual(decideSignOut({ ...none, pending: 1 }), { kind: 'refuse', waiting: 1 });
  assert.deepEqual(decideSignOut({ ...none, pending: 7 }), { kind: 'refuse', waiting: 7 });
});

test('waiting records refuse sign-out whatever is parked next to them: parked work does not open the door', () => {
  for (const parked of [1, 3, 100]) {
    assert.deepEqual(decideSignOut({ ...none, pending: 2, parked }), { kind: 'refuse', waiting: 2 });
  }
});

test('a refusal counts only the waiting records, never the parked ones', () => {
  const rule = decideSignOut({ ...none, pending: 4, parked: 9 });
  assert.equal(rule.kind, 'refuse');
  assert.equal(rule.kind === 'refuse' && rule.waiting, 4);
});

test('every combination with waiting records and an account that can still upload is a refusal', () => {
  for (const pending of [1, 2, 50]) {
    for (const parked of [0, 1, 50]) {
      const rule = decideSignOut({ pending, parked, membershipLost: false, sessionGone: false });
      assert.equal(rule.kind, 'refuse', `pending ${pending}, parked ${parked}`);
    }
  }
});

// --- it must never discard silently -------------------------------------------------

test('no combination that holds unsent records is a plain allow', () => {
  for (const pending of [0, 1, 5]) {
    for (const parked of [0, 1, 5]) {
      for (const membershipLost of [false, true]) {
        for (const sessionGone of [false, true]) {
          const rule = decideSignOut({ pending, parked, membershipLost, sessionGone });
          if (pending + parked > 0) {
            assert.notEqual(rule.kind, 'allow', JSON.stringify({ pending, parked, membershipLost, sessionGone }));
          } else {
            assert.deepEqual(rule, { kind: 'allow' });
          }
        }
      }
    }
  }
});

test('a discard always states every record that would be lost', () => {
  for (const pending of [0, 1, 5]) {
    for (const parked of [0, 1, 5]) {
      for (const [membershipLost, sessionGone] of [[true, false], [false, true], [true, true]] as const) {
        const rule = decideSignOut({ pending, parked, membershipLost, sessionGone });
        if (pending + parked === 0) continue;
        assert.deepEqual(rule, { kind: 'discard', count: pending + parked });
      }
    }
  }
});

// --- what is offered ----------------------------------------------------------------

test('nothing unsent: sign-out is allowed with nothing to discard', () => {
  assert.deepEqual(decideSignOut(none), { kind: 'allow' });
});

test('a lost membership with nothing unsent is a plain sign-out', () => {
  assert.deepEqual(decideSignOut({ ...none, membershipLost: true }), { kind: 'allow' });
});

test('parked records only: sign-out is offered and discards exactly the parked ones', () => {
  assert.deepEqual(decideSignOut({ ...none, parked: 3 }), { kind: 'discard', count: 3 });
});

test('a lost membership: the waiting records can never upload, so they are discarded, with the parked ones', () => {
  assert.deepEqual(decideSignOut({ ...none, pending: 2, membershipLost: true }), { kind: 'discard', count: 2 });
  assert.deepEqual(decideSignOut({ ...none, pending: 2, parked: 3, membershipLost: true }), { kind: 'discard', count: 5 });
});

test('a session gone for good discards the same way (RF-130, unchanged)', () => {
  assert.deepEqual(decideSignOut({ ...none, pending: 2, parked: 1, sessionGone: true }), { kind: 'discard', count: 3 });
});

test('the rule is pure: the same input gives the same answer and the input is not changed', () => {
  const input: Input = { pending: 2, parked: 1, membershipLost: true, sessionGone: false };
  const copy = { ...input };
  assert.deepEqual(decideSignOut(input), decideSignOut(input));
  assert.deepEqual(input, copy);
});

// --- the notice -----------------------------------------------------------------------

test('the notice names the reason: deactivated and removed are told apart', () => {
  const deactivated = lostMembershipNotice('deactivated', 'Acme Drilling', 0);
  const removed = lostMembershipNotice('removed', 'Acme Drilling', 0);
  assert.match(deactivated, /deactivated/i);
  assert.doesNotMatch(removed, /deactivated/i);
  assert.match(removed, /no longer a member|removed|no longer exists/i);
  assert.notEqual(deactivated, removed);
});

test('the notice names the organization the phone is linked to', () => {
  assert.match(lostMembershipNotice('deactivated', 'Acme Drilling', 2), /Acme Drilling/);
  assert.match(lostMembershipNotice('removed', 'Acme Drilling', 2), /Acme Drilling/);
});

test('with no organization name known the notice still reads as a sentence: no "null", "undefined" or empty gap', () => {
  for (const name of [null, undefined, '']) {
    for (const reason of ['removed', 'deactivated'] as const) {
      const text = lostMembershipNotice(reason, name, 1);
      assert.doesNotMatch(text, /null|undefined|of {2}|of \./);
      assert.match(text, /organization/i);
    }
  }
});

test('the notice states how many records on the phone cannot be uploaded', () => {
  for (const reason of ['removed', 'deactivated'] as const) {
    assert.match(lostMembershipNotice(reason, 'Acme', 3), /\b3 record\(s\) on this phone cannot be uploaded/);
    assert.match(lostMembershipNotice(reason, 'Acme', 12), /\b12 record\(s\)/);
  }
});

test('the notice with unsent records says how to get out: sign out, and the Excel export first', () => {
  const text = lostMembershipNotice('removed', 'Acme', 3);
  assert.match(text, /sign out/i);
  assert.match(text, /excel/i);
});

test('with nothing unsent the notice gives no count and does not speak of discarding', () => {
  for (const reason of ['removed', 'deactivated'] as const) {
    const text = lostMembershipNotice(reason, 'Acme', 0);
    assert.doesNotMatch(text, /record\(s\)|\d|discard/i);
  }
});

test('a count that is not a positive number is never printed', () => {
  for (const unsent of [-1, Number.NaN, -0]) {
    assert.doesNotMatch(lostMembershipNotice('removed', 'Acme', unsent), /record\(s\)|NaN|-1/);
  }
});

test('the notice never claims the work is safe or synced', () => {
  for (const reason of ['removed', 'deactivated'] as const) {
    assert.doesNotMatch(lostMembershipNotice(reason, 'Acme', 3), /cloud synced|safe on the server|will upload/i);
  }
});
