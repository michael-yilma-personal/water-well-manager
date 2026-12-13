import assert from 'node:assert/strict';
import test from 'node:test';
import { linkedMembership } from './orgContext';

/**
 * F-2 criterion 2 (RF-230): "The field app notices that its account no longer
 * has an active membership in the device's organization (removed, deactivated,
 * or the organization is gone) ... the device learns this from what it can
 * already read": the memberships the server returns.
 */

type Status = 'invited' | 'active' | 'deactivated';
const m = (orgId: string, status: Status) => ({ orgId, name: `Org ${orgId}`, role: 'member', status });

const LINKED = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';

// --- it must not call a lost membership active ------------------------------------

test('an active membership of another organization does not make the linked one active', () => {
  assert.equal(linkedMembership([m(OTHER, 'active')], LINKED), 'removed');
  assert.equal(linkedMembership([m(OTHER, 'active'), m(LINKED, 'deactivated')], LINKED), 'deactivated');
});

test('no membership at all: the linked organization is gone or the account was removed', () => {
  assert.equal(linkedMembership([], LINKED), 'removed');
});

test('a deactivated membership of the linked organization is deactivated, not removed and not active', () => {
  assert.equal(linkedMembership([m(LINKED, 'deactivated')], LINKED), 'deactivated');
});

test('an invitation to the linked organization is not a membership: removed', () => {
  // Removed and invited again: the account cannot upload until it accepts.
  assert.equal(linkedMembership([m(LINKED, 'invited')], LINKED), 'removed');
});

test('an organization id that only resembles the linked one does not count', () => {
  assert.equal(linkedMembership([m(LINKED.toUpperCase(), 'active')], LINKED), 'removed');
  assert.equal(linkedMembership([m(`${LINKED} `, 'active')], LINKED), 'removed');
  assert.equal(linkedMembership([m(LINKED.slice(0, -1), 'active')], LINKED), 'removed');
});

test('a status the device does not know is not treated as active', () => {
  const odd = [{ ...m(LINKED, 'active'), status: 'suspended' as unknown as Status }];
  assert.notEqual(linkedMembership(odd, LINKED), 'active');
});

// --- it must not invent a loss -------------------------------------------------------

test('a device linked to no organization has nothing to lose: null, whatever the memberships', () => {
  assert.equal(linkedMembership([], null), null);
  assert.equal(linkedMembership([m(OTHER, 'active'), m(LINKED, 'deactivated')], null), null);
  assert.equal(linkedMembership([m(LINKED, 'deactivated')], ''), null);
});

test('an active membership of the linked organization is active, whatever else the account holds', () => {
  assert.equal(linkedMembership([m(LINKED, 'active')], LINKED), 'active');
  assert.equal(
    linkedMembership([m(OTHER, 'deactivated'), m('x', 'invited'), m(LINKED, 'active')], LINKED),
    'active'
  );
});

test('the subscription does not enter into it: an active membership with no access is still active', () => {
  assert.equal(linkedMembership([{ ...m(LINKED, 'active'), access: 'none' as const }], LINKED), 'active');
  assert.equal(linkedMembership([{ ...m(LINKED, 'active'), access: 'read_only' as const }], LINKED), 'active');
});

test('the list given is not changed', () => {
  const list = [m(OTHER, 'active'), m(LINKED, 'deactivated')];
  const copy = JSON.parse(JSON.stringify(list));
  linkedMembership(list, LINKED);
  assert.deepEqual(list, copy);
});
