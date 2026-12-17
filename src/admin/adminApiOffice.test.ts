import assert from 'node:assert/strict';
import test from 'node:test';
import * as adminApi from './adminApi';

/**
 * D-1 (office deletion of records), validation: the dashboard's calls to the
 * database, as far as they can be tried without one.
 *
 * Under node there is no Supabase project configured, so the client is absent.
 * That is the one behaviour of these functions a unit test can reach, and it
 * matters: a function that RESOLVED without a connection would tell the
 * dashboard "you are not a Super Administrator" (or worse, "deleted") when in
 * truth nothing was asked. They must reject, so the caller shows an error.
 *
 * What these functions send and how they read the answer is covered against a
 * real database by e2e/office_delete_e2e.py.
 */

const ORG = '00000000-0000-4000-8000-00000000000a';
const RECORD = '00000000-0000-4000-8000-0000000000aa';

test('the dashboard offers the office functions of the interface list', () => {
  assert.equal(typeof adminApi.fetchIsSuperAdmin, 'function');
  assert.equal(typeof adminApi.deleteRecordFromOffice, 'function');
  assert.equal(typeof adminApi.restoreRecordFromOffice, 'function');
});

test('deleting takes a kind, an id and a reason; restoring takes a kind and an id and no reason', () => {
  assert.equal(adminApi.deleteRecordFromOffice.length, 3);
  assert.equal(adminApi.restoreRecordFromOffice.length, 2);
  assert.equal(adminApi.fetchIsSuperAdmin.length, 1);
});

test('without a connection, asking "am I a Super Administrator" rejects: it never answers yes and never answers no', async () => {
  await assert.rejects(adminApi.fetchIsSuperAdmin(ORG), Error);
});

test('without a connection, an office delete rejects: it never reports a deletion that did not happen', async () => {
  await assert.rejects(adminApi.deleteRecordFromOffice('pipe_record', RECORD, 'Logged twice'), Error);
  await assert.rejects(adminApi.deleteRecordFromOffice('drilling_event', RECORD, 'Logged twice'), Error);
});

test('without a connection, an office restore rejects: it never reports a restore that did not happen', async () => {
  await assert.rejects(adminApi.restoreRecordFromOffice('pipe_record', RECORD), Error);
  await assert.rejects(adminApi.restoreRecordFromOffice('drilling_event', RECORD), Error);
});

test('the refusal without a connection carries a sentence to show, not an empty message', async () => {
  for (const attempt of [
    () => adminApi.fetchIsSuperAdmin(ORG),
    () => adminApi.deleteRecordFromOffice('pipe_record', RECORD, 'Logged twice'),
    () => adminApi.restoreRecordFromOffice('pipe_record', RECORD),
  ]) {
    await assert.rejects(attempt(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.notEqual(error.message.trim(), '');
      return true;
    });
  }
});
