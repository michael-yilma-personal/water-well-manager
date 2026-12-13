import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decideSignOut,
  decideSignOutAfterReread,
  membershipRestoredNotice,
  pendingBlocksSwitchText,
} from './orgSwitch';

/**
 * F-2 fix round (REVIEW_FINDINGS):
 *
 *   RF-245  "A membership restored after records parked: Sign out, confirmed
 *            before the next re-check, re-reads, finds the membership active
 *            and still discards the parked records ... Fix: every read that
 *            turns lost into not lost re-arms parked work and syncs;
 *            `handleSignOut` then returns without signing out or discarding,
 *            with a notice."
 *   RF-248  "A lost member who picks another organization with unsent work is
 *            told to wait until the records are sent; they never will be. Fix:
 *            in the lost state the text says to sign out (export first)
 *            instead."
 *
 * Interface: `decideSignOutAfterReread` answers `{ kind: 'restored', uploading }`
 * only when `wasLost && !isLost && !sessionGone && pending + parked > 0`, and
 * otherwise what `decideSignOut` answers; `membershipRestoredNotice`;
 * `pendingBlocksSwitchText` (the two ordinary texts byte-identical to before).
 *
 * Negative cases first.
 */

type Input = Parameters<typeof decideSignOutAfterReread>[0];
const COUNTS = [0, 1, 5];
const BOOLS = [false, true];

function* grid(): Generator<Input> {
  for (const pending of COUNTS)
    for (const parked of COUNTS)
      for (const wasLost of BOOLS)
        for (const isLost of BOOLS)
          for (const sessionGone of BOOLS) yield { pending, parked, wasLost, isLost, sessionGone };
}

// --- it must not answer 'restored' ------------------------------------------------

test('a membership that is still lost after the read is never "restored": the records are discarded as before', () => {
  for (const pending of COUNTS) {
    for (const parked of COUNTS) {
      const rule = decideSignOutAfterReread({ pending, parked, wasLost: true, isLost: true, sessionGone: false });
      assert.notEqual(rule.kind, 'restored');
      assert.deepEqual(rule, pending + parked > 0 ? { kind: 'discard', count: pending + parked } : { kind: 'allow' });
    }
  }
});

test('with the session gone nothing can upload, so a membership read as active is not "restored"', () => {
  for (const pending of COUNTS) {
    for (const parked of COUNTS) {
      const rule = decideSignOutAfterReread({ pending, parked, wasLost: true, isLost: false, sessionGone: true });
      assert.notEqual(rule.kind, 'restored', `pending ${pending}, parked ${parked}`);
      assert.deepEqual(rule, pending + parked > 0 ? { kind: 'discard', count: pending + parked } : { kind: 'allow' });
    }
  }
});

test('a membership that was never lost is not "restored": parked records are discarded on a confirmed sign-out, as today', () => {
  assert.deepEqual(
    decideSignOutAfterReread({ pending: 0, parked: 3, wasLost: false, isLost: false, sessionGone: false }),
    { kind: 'discard', count: 3 }
  );
});

test('a membership that was never lost: records waiting on a connection still refuse sign-out', () => {
  assert.deepEqual(
    decideSignOutAfterReread({ pending: 2, parked: 1, wasLost: false, isLost: false, sessionGone: false }),
    { kind: 'refuse', waiting: 2 }
  );
});

test('a membership lost only now (it was not when Sign out was pressed) is not "restored"', () => {
  for (const pending of COUNTS) {
    for (const parked of COUNTS) {
      const rule = decideSignOutAfterReread({ pending, parked, wasLost: false, isLost: true, sessionGone: false });
      assert.notEqual(rule.kind, 'restored');
    }
  }
});

test('restored with nothing unsent: there is nothing to protect, the sign-out goes ahead', () => {
  assert.deepEqual(
    decideSignOutAfterReread({ pending: 0, parked: 0, wasLost: true, isLost: false, sessionGone: false }),
    { kind: 'allow' }
  );
});

test('"restored" is answered in exactly one situation: was lost, is not, a session, something unsent', () => {
  for (const input of grid()) {
    const expected =
      input.wasLost && !input.isLost && !input.sessionGone && input.pending + input.parked > 0;
    assert.equal(decideSignOutAfterReread(input).kind === 'restored', expected, JSON.stringify(input));
  }
});

test('in every other situation the answer is decideSignOut\'s, on the membership as it is now', () => {
  for (const input of grid()) {
    const rule = decideSignOutAfterReread(input);
    if (rule.kind === 'restored') continue;
    assert.deepEqual(
      rule,
      decideSignOut({
        pending: input.pending,
        parked: input.parked,
        membershipLost: input.isLost,
        sessionGone: input.sessionGone,
      }),
      JSON.stringify(input)
    );
  }
});

test('whether it was lost before does not change a decision made on a membership that is lost now', () => {
  for (const pending of COUNTS)
    for (const parked of COUNTS)
      for (const sessionGone of BOOLS)
        assert.deepEqual(
          decideSignOutAfterReread({ pending, parked, wasLost: true, isLost: true, sessionGone }),
          decideSignOutAfterReread({ pending, parked, wasLost: false, isLost: true, sessionGone })
        );
});

// --- RF-245: restored ------------------------------------------------------------------

test('RF-245: restored after records parked: no discard, no sign-out, no refusal - "restored"', () => {
  const rule = decideSignOutAfterReread({ pending: 0, parked: 4, wasLost: true, isLost: false, sessionGone: false });
  assert.deepEqual(rule, { kind: 'restored', uploading: 4 });
});

test('"restored" counts every unsent record, pending and parked: whether parked work was re-armed in between does not matter', () => {
  const before = decideSignOutAfterReread({ pending: 1, parked: 4, wasLost: true, isLost: false, sessionGone: false });
  const rearmed = decideSignOutAfterReread({ pending: 5, parked: 0, wasLost: true, isLost: false, sessionGone: false });
  assert.deepEqual(before, { kind: 'restored', uploading: 5 });
  assert.deepEqual(rearmed, before);
});

test('no situation in which the membership came back with records on the phone discards them or allows the sign-out', () => {
  for (const pending of COUNTS) {
    for (const parked of COUNTS) {
      if (pending + parked === 0) continue;
      const rule = decideSignOutAfterReread({ pending, parked, wasLost: true, isLost: false, sessionGone: false });
      assert.notEqual(rule.kind, 'discard');
      assert.notEqual(rule.kind, 'allow');
    }
  }
});

test('the decision is pure: the same input gives the same answer and the input is not changed', () => {
  const input: Input = { pending: 2, parked: 3, wasLost: true, isLost: false, sessionGone: false };
  const copy = { ...input };
  assert.deepEqual(decideSignOutAfterReread(input), decideSignOutAfterReread(input));
  assert.deepEqual(input, copy);
});

// --- the notice ---------------------------------------------------------------------------

test('the restored notice says the membership is active again, in which organization, and how many records upload', () => {
  const text = membershipRestoredNotice('Founding Drillers', 3);
  assert.match(text, /membership of Founding Drillers is active again/);
  assert.match(text, /\b3 record\(s\)/);
  assert.match(text, /are being uploaded/);
});

test('the restored notice says nothing was discarded and the person is still signed in', () => {
  const text = membershipRestoredNotice('Org', 1);
  assert.match(text, /still signed in/);
  assert.match(text, /nothing was discarded/);
});

test('the restored notice never says the records were discarded, removed, lost, or already synced', () => {
  for (const held of [false, true]) {
    const text = membershipRestoredNotice('Org', 2, held);
    assert.doesNotMatch(text, /will be (permanently )?discarded|were discarded|have been discarded|cannot be uploaded|signed out|synced/i, text);
  }
});

test('while the subscription is not active the restored notice does not claim an upload: the records are kept until renewal', () => {
  const text = membershipRestoredNotice('Org', 2, true);
  assert.doesNotMatch(text, /being uploaded/);
  assert.match(text, /kept until the subscription is renewed/);
  assert.match(text, /active again/);
  assert.match(text, /\b2 record\(s\)/);
});

test('with no organization name known the restored notice still reads as a sentence: no "null", "undefined" or gap', () => {
  for (const name of [null, undefined, '']) {
    const text = membershipRestoredNotice(name, 2);
    assert.doesNotMatch(text, /null|undefined|of {2}|of \./, text);
    assert.match(text, /active again/);
  }
});

test('the restored notice states the count given, not another', () => {
  assert.match(membershipRestoredNotice('Org', 12), /\b12 record\(s\)/);
  assert.doesNotMatch(membershipRestoredNotice('Org', 12), /\b1 record\(s\)|\b2 record\(s\)/);
});

// --- RF-248: the text when unsent work blocks a change of organization ----------------------

test('the two ordinary texts are byte-identical to what they were', () => {
  assert.equal(
    pendingBlocksSwitchText(3, { membershipLost: false, heldForSubscription: false }),
    '3 record(s) still uploading. Wait until they are sent.'
  );
  assert.equal(
    pendingBlocksSwitchText(3, { membershipLost: false, heldForSubscription: true }),
    '3 record(s) are kept on this phone until the subscription is renewed.'
  );
});

test('RF-248: with the membership lost the text never says the records are uploading or to wait', () => {
  for (const held of [false, true]) {
    const text = pendingBlocksSwitchText(2, { membershipLost: true, heldForSubscription: held });
    assert.doesNotMatch(text, /still uploading|Wait until|until they are sent|until the subscription is renewed/i, text);
  }
});

test('RF-248: with the membership lost it says the records cannot be uploaded, to sign out, and the Excel export first', () => {
  const text = pendingBlocksSwitchText(2, { membershipLost: true, heldForSubscription: false });
  assert.match(text, /\b2 record\(s\)/);
  assert.match(text, /cannot be uploaded/);
  assert.match(text, /sign out/i);
  assert.match(text, /export[^.]*Excel/i);
});

test('RF-248: a lost membership decides the text even when the subscription is also not active', () => {
  assert.equal(
    pendingBlocksSwitchText(2, { membershipLost: true, heldForSubscription: true }),
    pendingBlocksSwitchText(2, { membershipLost: true, heldForSubscription: false })
  );
});

test('every text states the count it was given', () => {
  for (const membershipLost of [false, true])
    for (const heldForSubscription of [false, true])
      assert.ok(
        pendingBlocksSwitchText(41, { membershipLost, heldForSubscription }).startsWith('41 record(s) ')
      );
});
