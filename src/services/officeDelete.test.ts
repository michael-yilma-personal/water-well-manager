import assert from 'node:assert/strict';
import test from 'node:test';
import { canOfficeDelete, canOfficeRestore, deleteReasonError } from './officeDelete';

/**
 * D-1 (office deletion of records), the pure helpers of the dashboard:
 *
 *   deleteReasonError(reason)                       criteria 5, 7, 14: null when
 *                                                   the trimmed reason has 1 to
 *                                                   500 characters, otherwise
 *                                                   the message to show
 *   canOfficeDelete(superAdmin, readOnly, record)   criteria 14, 15: Delete is
 *                                                   offered on a live row, to a
 *                                                   Super Administrator, while
 *                                                   the organization is not
 *                                                   read-only
 *   canOfficeRestore(superAdmin, readOnly, record)  criteria 8, 14, 15: Restore
 *                                                   is offered on a row deleted
 *                                                   FROM THE OFFICE (it has a
 *                                                   reason), to a Super
 *                                                   Administrator, not read-only
 *
 * `superAdmin` is the answer of is_org_super_admin for the organization on
 * screen (fetchIsSuperAdmin in src/admin/adminApi.ts). The helpers take no
 * role: an Administrator without the grant, a Supervisor and the crew are all
 * simply "not a Super Administrator" (criterion 15).
 *
 * Written from the criteria before the module existed.
 */

const AT = '2026-12-13T09:30:00.000Z';
const live = { deletedAt: null, deleteReason: null };
const officeDeleted = { deletedAt: AT, deleteReason: 'Logged twice' };
const rigDeleted = { deletedAt: AT, deleteReason: null };
const RECORDS = [live, officeDeleted, rigDeleted];
const BOOLEANS = [true, false];

// --- deleteReasonError ---------------------------------------------------------

test('a reason of one character is accepted', () => {
  assert.equal(deleteReasonError('x'), null);
});

test('an ordinary sentence is accepted', () => {
  assert.equal(deleteReasonError('Pipe 7 was logged twice by mistake.'), null);
});

test('an empty reason is refused with a message to show', () => {
  const message = deleteReasonError('');
  assert.equal(typeof message, 'string');
  assert.notEqual((message as string).trim(), '', 'the message is not blank');
});

test('a reason of nothing but white space is refused', () => {
  for (const blank of [' ', '     ', '\t', '\n', ' \t \r\n ']) {
    const message = deleteReasonError(blank);
    assert.equal(typeof message, 'string', `${JSON.stringify(blank)} is blank`);
    assert.notEqual((message as string).trim(), '');
  }
});

test('the length is counted after trimming: surrounding white space does not count', () => {
  assert.equal(deleteReasonError('   x   '), null);
  assert.equal(deleteReasonError(`  ${'a'.repeat(500)}  `), null, '500 characters inside padding');
  assert.equal(deleteReasonError(`\n${'a'.repeat(500)}\n`), null);
});

test('exactly 500 characters is accepted and 501 is refused', () => {
  assert.equal(deleteReasonError('a'.repeat(500)), null);
  const message = deleteReasonError('a'.repeat(501));
  assert.equal(typeof message, 'string');
  assert.notEqual((message as string).trim(), '');
});

test('padding does not rescue a reason that is too long once trimmed', () => {
  assert.equal(typeof deleteReasonError(`  ${'a'.repeat(501)}  `), 'string');
  assert.equal(typeof deleteReasonError('a'.repeat(5000)), 'string');
});

test('white space inside the reason counts towards the 500', () => {
  assert.equal(deleteReasonError(`${'a'.repeat(249)}  ${'b'.repeat(249)}`), null, '249 + 2 + 249 = 500');
  assert.equal(typeof deleteReasonError(`${'a'.repeat(250)}  ${'b'.repeat(249)}`), 'string', '501');
});

test('hostile text is only text: it is judged by its length', () => {
  assert.equal(deleteReasonError("'); drop table pipe_records; --"), null);
  assert.equal(deleteReasonError('<script>alert(1)</script>'), null);
});

test('the same reason always gets the same answer (no state between calls)', () => {
  assert.equal(deleteReasonError(''), deleteReasonError(''));
  assert.equal(deleteReasonError('a'.repeat(501)), deleteReasonError('a'.repeat(501)));
  assert.equal(deleteReasonError('fine'), null);
  assert.equal(deleteReasonError('fine'), null);
});

// --- canOfficeDelete -----------------------------------------------------------

test('a Super Administrator may delete a live record while the organization has full access', () => {
  assert.equal(canOfficeDelete(true, false, { deletedAt: null }), true);
  assert.equal(canOfficeDelete(true, false, live), true);
});

test('anyone who is not a Super Administrator may not delete (an Administrator without the grant, a Supervisor, the crew)', () => {
  assert.equal(canOfficeDelete(false, false, { deletedAt: null }), false);
  assert.equal(canOfficeDelete(false, false, live), false);
});

test('nobody may delete while the organization is read-only, the Super Administrator included', () => {
  assert.equal(canOfficeDelete(true, true, { deletedAt: null }), false);
  assert.equal(canOfficeDelete(false, true, { deletedAt: null }), false);
});

test('a record that is already deleted offers no Delete, however it was deleted and whoever asks', () => {
  for (const superAdmin of BOOLEANS) {
    for (const readOnly of BOOLEANS) {
      assert.equal(canOfficeDelete(superAdmin, readOnly, officeDeleted), false);
      assert.equal(canOfficeDelete(superAdmin, readOnly, rigDeleted), false);
      assert.equal(canOfficeDelete(superAdmin, readOnly, { deletedAt: AT }), false);
    }
  }
});

test('Delete is offered in exactly one case of all: Super Administrator, full access, live record', () => {
  const offered: string[] = [];
  for (const superAdmin of BOOLEANS) {
    for (const readOnly of BOOLEANS) {
      for (const record of RECORDS) {
        if (canOfficeDelete(superAdmin, readOnly, record)) offered.push(JSON.stringify({ superAdmin, readOnly, record }));
      }
    }
  }
  assert.deepEqual(offered, [JSON.stringify({ superAdmin: true, readOnly: false, record: live })]);
});

// --- canOfficeRestore ----------------------------------------------------------

test('a Super Administrator may restore a record that was deleted from the office', () => {
  assert.equal(canOfficeRestore(true, false, officeDeleted), true);
});

test('a record deleted by its author at the rig (deleted, no reason) offers no Restore, not even to a Super Administrator', () => {
  assert.equal(canOfficeRestore(true, false, rigDeleted), false);
});

test('a live record offers no Restore', () => {
  assert.equal(canOfficeRestore(true, false, live), false);
  // A reason on a row that is not deleted does not make it restorable.
  assert.equal(canOfficeRestore(true, false, { deletedAt: null, deleteReason: 'stale' }), false);
});

test('anyone who is not a Super Administrator may not restore an office deletion', () => {
  assert.equal(canOfficeRestore(false, false, officeDeleted), false);
});

test('nobody may restore while the organization is read-only, the Super Administrator included', () => {
  assert.equal(canOfficeRestore(true, true, officeDeleted), false);
  assert.equal(canOfficeRestore(false, true, officeDeleted), false);
});

test('Restore is offered in exactly one case of all: Super Administrator, full access, deleted from the office', () => {
  const offered: string[] = [];
  for (const superAdmin of BOOLEANS) {
    for (const readOnly of BOOLEANS) {
      for (const record of RECORDS) {
        if (canOfficeRestore(superAdmin, readOnly, record)) offered.push(JSON.stringify({ superAdmin, readOnly, record }));
      }
    }
  }
  assert.deepEqual(offered, [JSON.stringify({ superAdmin: true, readOnly: false, record: officeDeleted })]);
});

test('one record never offers both actions, and a rig-deleted one offers neither', () => {
  for (const record of RECORDS) {
    assert.equal(canOfficeDelete(true, false, record) && canOfficeRestore(true, false, record), false, JSON.stringify(record));
  }
  assert.equal(canOfficeDelete(true, false, rigDeleted), false);
  assert.equal(canOfficeRestore(true, false, rigDeleted), false);
});

test('the helpers answer with a boolean, never undefined, in every case', () => {
  for (const superAdmin of BOOLEANS) {
    for (const readOnly of BOOLEANS) {
      for (const record of RECORDS) {
        assert.equal(typeof canOfficeDelete(superAdmin, readOnly, record), 'boolean');
        assert.equal(typeof canOfficeRestore(superAdmin, readOnly, record), 'boolean');
      }
    }
  }
});

test('the helpers do not change the record they are shown', () => {
  const record = { deletedAt: AT, deleteReason: 'Logged twice' };
  canOfficeDelete(true, false, record);
  canOfficeRestore(true, false, record);
  assert.deepEqual(record, { deletedAt: AT, deleteReason: 'Logged twice' });
});
