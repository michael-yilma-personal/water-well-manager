import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCachedAccess,
  getCachedMembershipLost,
  getCachedOrgId,
  getCachedOrgName,
  getCachedUserId,
  getLinkedStanding,
  setCachedAccess,
  setCachedMembershipLost,
  setCachedOrgId,
  undoSignIn,
} from './auth';
import { Outbox } from './outbox';

/**
 * F-2 third fix round, RF-259 (REVIEW_FINDINGS):
 *
 *   "A sign-in that is undone (the new account's profile unreadable) leaves
 *    the "membership lost" flag and the cached access of the wrong account on
 *    the device; offline, the linked account then sees the lost notice and a
 *    confirmed sign-out would discard records it could have uploaded."
 *
 * Interface: `getLinkedStanding(): { access, membershipLost }` and
 * `undoSignIn(previousId, before?): Promise<boolean>`. When a sign-in by a
 * DIFFERENT account is undone, the flag and cached access are put back to
 * `before` and it resolves true; a same-account undo keeps what was read; a
 * first link (`previousId` null) signs out fully.
 *
 * Under the test runner no Supabase project is configured, so the device-side
 * part runs alone. A sign-in is modelled by what it leaves on the device: the
 * new account's id as the cached user id, and what its memberships said.
 */

const USER_KEY = 'wwdm_auth_user_id';
const LINKED = '11111111-0000-4000-8000-000000000001';
const OTHER = '22222222-0000-4000-8000-000000000002';
const ORG = 'aaaaaaaa-0000-4000-8000-000000000001';
const PIPE = '00000000-0000-4000-8000-0000000000e1';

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

type Access = 'full' | 'read_only' | 'none' | null;
type Lost = 'removed' | 'deactivated' | null;

/** A device linked to LINKED in ORG, with what is known of that account. */
function linkedDevice(access: Access, lost: Lost) {
  const store = harness();
  store.set(USER_KEY, LINKED);
  setCachedOrgId(ORG, 'Org A');
  setCachedAccess(access);
  setCachedMembershipLost(lost);
  return store;
}

/** What a sign-in leaves before it is undone: the account's id and what its memberships said. */
function signedInAs(store: Map<string, string>, id: string, access: Access, lost: Lost) {
  store.set(USER_KEY, id);
  setCachedAccess(access);
  setCachedMembershipLost(lost);
}

const ACCESSES: Access[] = ['full', 'read_only', 'none', null];
const LOSSES: Lost[] = ['removed', 'deactivated', null];

// --- getLinkedStanding ------------------------------------------------------------------------------

test('RF-259: getLinkedStanding reads the cached access and the membership-lost flag, for every combination', () => {
  for (const access of ACCESSES) {
    for (const membershipLost of LOSSES) {
      linkedDevice(access, membershipLost);
      assert.deepEqual(getLinkedStanding(), { access, membershipLost });
    }
  }
});

test('RF-259: on a device that has read nothing the standing is no access level and no loss', () => {
  harness();
  assert.deepEqual(getLinkedStanding(), { access: null, membershipLost: null });
});

test('RF-259: a stored flag that is neither reason is not reported as a loss by getLinkedStanding', () => {
  const store = linkedDevice('full', null);
  for (const forged of ['', 'true', 'REMOVED', 'active', '{"reason":"removed"}']) {
    store.set('wwdm_active_org_membership_lost', forged);
    assert.equal(getLinkedStanding().membershipLost, null, JSON.stringify(forged));
  }
});

test('RF-259: reading the standing changes nothing on the device, and a standing read earlier does not follow later changes', () => {
  const store = linkedDevice('read_only', 'deactivated');
  const before = JSON.stringify([...store.entries()]);
  const standing = getLinkedStanding();
  getLinkedStanding();
  assert.equal(JSON.stringify([...store.entries()]), before);

  setCachedAccess('none');
  setCachedMembershipLost('removed');
  assert.deepEqual(standing, { access: 'read_only', membershipLost: 'deactivated' });
});

// --- a sign-in by a different account, undone ---------------------------------------------------------

test('RF-259: undoing a sign-in by a different account puts back the flag and the access of the account that stays, and answers true', async () => {
  // The finding: the other account has no membership of the device's organization.
  const store = linkedDevice('full', null);
  const before = getLinkedStanding();
  signedInAs(store, OTHER, 'none', 'removed');

  assert.equal(await undoSignIn(LINKED, before), true);

  assert.equal(getCachedMembershipLost(), null, 'the linked account lost nothing');
  assert.equal(getCachedAccess(), 'full');
  assert.equal(getCachedUserId(), LINKED, 'the device is linked to the account it was');
  assert.equal(getCachedOrgId(), ORG);
  assert.equal(getCachedOrgName(), 'Org A');
});

test('RF-259: every standing is put back exactly, whatever the other account\'s memberships said', async () => {
  for (const access of ACCESSES) {
    for (const lost of LOSSES) {
      for (const [otherAccess, otherLost] of [
        ['none', 'removed'],
        ['read_only', 'deactivated'],
        ['full', null],
        [null, null],
      ] as [Access, Lost][]) {
        const store = linkedDevice(access, lost);
        const before = getLinkedStanding();
        signedInAs(store, OTHER, otherAccess, otherLost);

        assert.equal(await undoSignIn(LINKED, before), true);

        const label = JSON.stringify({ access, lost, otherAccess, otherLost });
        assert.deepEqual(getLinkedStanding(), { access, membershipLost: lost }, label);
        assert.equal(getCachedUserId(), LINKED, label);
      }
    }
  }
});

test('RF-259: a loss the linked account really had is not forgiven because another account, an active member, tried to sign in', async () => {
  const store = linkedDevice('none', 'deactivated');
  const before = getLinkedStanding();
  signedInAs(store, OTHER, 'full', null);

  assert.equal(await undoSignIn(LINKED, before), true);

  assert.equal(getCachedMembershipLost(), 'deactivated');
  assert.equal(getCachedAccess(), 'none');
});

test('RF-259: the undo leaves the queued work of the account that stays exactly as it was', async () => {
  const store = linkedDevice('full', null);
  new Outbox().enqueue('upsert', 'pipeRecord', PIPE, { n: 1 });
  const queue = store.get('wwdm_outbox');
  const before = getLinkedStanding();
  signedInAs(store, OTHER, 'none', 'removed');

  await undoSignIn(LINKED, before);

  assert.equal(store.get('wwdm_outbox'), queue);
  assert.equal(new Outbox().depth(), 1);
});

test('RF-259: without a standing to put back, undoing a different account\'s sign-in answers false and restores only the link', async () => {
  const store = linkedDevice('full', null);
  signedInAs(store, OTHER, 'none', 'removed');

  assert.equal(await undoSignIn(LINKED), false);

  assert.equal(getCachedUserId(), LINKED);
  assert.equal(getCachedOrgId(), ORG);
});

// --- the same account, undone ---------------------------------------------------------------------------

test('RF-259: undoing a sign-in by the same account keeps what was just read about it, and answers false', async () => {
  // The linked account signed in again; its memberships were read; its profile was unreadable.
  const store = linkedDevice('full', null);
  const before = getLinkedStanding();
  signedInAs(store, LINKED, 'none', 'deactivated');

  assert.equal(await undoSignIn(LINKED, before), false);

  assert.equal(getCachedMembershipLost(), 'deactivated', 'the loss is the linked account\'s own: it stays');
  assert.equal(getCachedAccess(), 'none');
  assert.equal(getCachedUserId(), LINKED);
  assert.equal(getCachedOrgId(), ORG);
});

test('RF-259: undoing a sign-in by the same account keeps a restored membership too: the old loss is not put back', async () => {
  const store = linkedDevice('none', 'removed');
  const before = getLinkedStanding();
  signedInAs(store, LINKED, 'full', null);

  assert.equal(await undoSignIn(LINKED, before), false);

  assert.equal(getCachedMembershipLost(), null);
  assert.equal(getCachedAccess(), 'full');
});

// --- a first link, undone --------------------------------------------------------------------------------

test('RF-259: undoing a first link signs out fully: no account, organization, access or flag is left, and it answers false', async () => {
  for (const before of [undefined, { access: 'full', membershipLost: null }, { access: 'none', membershipLost: 'removed' }] as const) {
    const store = harness();
    // The device was linked to nobody; the new account's sign-in left this.
    store.set(USER_KEY, OTHER);
    setCachedOrgId(ORG, 'Org A');
    setCachedAccess('read_only');
    setCachedMembershipLost('deactivated');

    assert.equal(await undoSignIn(null, before as never), false);

    assert.equal(getCachedUserId(), null, 'not linked');
    assert.equal(getCachedOrgId(), null);
    assert.equal(getCachedOrgName(), null);
    assert.equal(getCachedAccess(), null, 'a standing handed in is not written to an unlinked device');
    assert.equal(getCachedMembershipLost(), null);
    assert.deepEqual(getLinkedStanding(), { access: null, membershipLost: null });
  }
});

test('RF-259: undoing a first link keeps queued work on the device', async () => {
  const store = harness();
  new Outbox().enqueue('upsert', 'pipeRecord', PIPE, { n: 1 });
  store.set(USER_KEY, OTHER);
  await undoSignIn(null);
  assert.equal(new Outbox().depth(), 1);
});
