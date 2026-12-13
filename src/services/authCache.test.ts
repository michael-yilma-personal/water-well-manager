import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCachedAccess,
  getCachedMembershipLost,
  getCachedOrgId,
  setCachedAccess,
  setCachedMembershipLost,
  setCachedOrgId,
  signOut,
  undoSignIn,
} from './auth';

/**
 * F-2 criterion 2 (RF-230): the device remembers that its account lost its
 * membership of the device's organization, so that a phone opened offline does
 * not take records it already knows it cannot upload. And it must forget:
 * the flag is about one account and one organization, never the next.
 *
 * Under the test runner no Supabase project is configured, so `signOut` and
 * `undoSignIn` run their device-side part only.
 */

function harness() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  return store;
}

const ORG_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const ORG_B = 'aaaaaaaa-0000-4000-8000-000000000002';
const KEY = 'wwdm_active_org_membership_lost';

// --- it must not report a loss that was not read -------------------------------------

test('a device that never read a loss reports none', () => {
  harness();
  assert.equal(getCachedMembershipLost(), null);
});

test('a stored value that is neither reason is not a loss', () => {
  const store = harness();
  for (const forged of ['', 'active', 'true', '1', 'REMOVED', 'removed ', 'null', '{"reason":"removed"}']) {
    store.set(KEY, forged);
    assert.equal(getCachedMembershipLost(), null, JSON.stringify(forged));
  }
});

// --- it must forget -----------------------------------------------------------------

test('the flag does not survive a sign-out', async () => {
  harness();
  setCachedOrgId(ORG_A, 'Org A');
  setCachedMembershipLost('removed');
  await signOut();

  assert.equal(getCachedMembershipLost(), null);
  assert.equal(getCachedOrgId(), null);
});

test('after a sign-out, a different account linking the device to an organization starts with no loss', async () => {
  harness();
  setCachedOrgId(ORG_A, 'Org A');
  setCachedMembershipLost('deactivated');
  await signOut();
  setCachedOrgId(ORG_B, 'Org B');

  assert.equal(getCachedMembershipLost(), null);
});

test('making an organization the device\'s own clears a loss read for the previous one, with no sign-out between', () => {
  harness();
  setCachedOrgId(ORG_A, 'Org A');
  setCachedMembershipLost('removed');

  setCachedOrgId(ORG_B, 'Org B');

  assert.equal(getCachedMembershipLost(), null);
  assert.equal(getCachedOrgId(), ORG_B);
});

test('setting null clears the flag and leaves the organization and the access level alone', () => {
  harness();
  setCachedOrgId(ORG_A, 'Org A');
  setCachedAccess('read_only');
  setCachedMembershipLost('removed');

  setCachedMembershipLost(null);

  assert.equal(getCachedMembershipLost(), null);
  assert.equal(getCachedOrgId(), ORG_A);
  assert.equal(getCachedAccess(), 'read_only');
});

// --- it must remember ------------------------------------------------------------------

test('each reason is stored and read back as itself', () => {
  harness();
  setCachedMembershipLost('removed');
  assert.equal(getCachedMembershipLost(), 'removed');
  setCachedMembershipLost('deactivated');
  assert.equal(getCachedMembershipLost(), 'deactivated');
});

test('the flag is kept on the device, so it is still there after a restart', () => {
  const store = harness();
  setCachedMembershipLost('deactivated');
  assert.equal(store.get(KEY), 'deactivated');
});

test('reading or writing the access level does not clear the flag', () => {
  harness();
  setCachedMembershipLost('removed');
  setCachedAccess(null);
  setCachedAccess('full');
  getCachedAccess();
  assert.equal(getCachedMembershipLost(), 'removed');
});

test('a sign-in that was undone on a linked device leaves the flag of the account that stays', async () => {
  // RF-127: only the new session goes; the identity, organization and queued
  // work of the device stay, and so does what is known about them.
  harness();
  setCachedOrgId(ORG_A, 'Org A');
  setCachedMembershipLost('removed');

  await undoSignIn('11111111-0000-4000-8000-000000000001');

  assert.equal(getCachedMembershipLost(), 'removed');
  assert.equal(getCachedOrgId(), ORG_A);
});

test('a first sign-in that was undone leaves no flag behind', async () => {
  harness();
  setCachedMembershipLost('removed');
  await undoSignIn(null);
  assert.equal(getCachedMembershipLost(), null);
});
