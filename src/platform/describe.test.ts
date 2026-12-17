// W-1 criterion 5: the console's history in words, its details as "name: value".
import assert from 'node:assert/strict';
import test from 'node:test';
import { describeAction, describeDetails } from './describe';

test('an action is shown in words: the platform\'s own, then the application\'s, else as it is', () => {
  assert.equal(describeAction('org.create'), 'Company created');
  assert.equal(describeAction('subscription.suspend'), 'Subscription suspended');
  assert.equal(describeAction('record.office_delete', { 'record.office_delete': 'Record deleted in the office' }), 'Record deleted in the office');
  for (const unknown of ['something.new', 'constructor', '__proto__']) assert.equal(describeAction(unknown, {}), unknown);
});

test('details are "name: value" lines, and never JSON', () => {
  assert.equal(describeDetails({ reason: 'Asked by the customer', max_users_override: null }), 'Reason: Asked by the customer\nCustom user limit: none');
  assert.equal(describeDetails(null), '');
  assert.doesNotMatch(describeDetails({ a: { b: { c: [1, { d: true }] } }, e: [] }), /[{}[\]"]/);
});

test('of a before and an after, only what changed is shown, as old → new', () => {
  assert.equal(
    describeDetails({ before: { status: 'trial', plan_id: 'basic' }, after: { status: 'suspended', plan_id: 'basic' } }),
    'Status: trial → suspended');
});
