import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// RF-294: the database refuses an office delete or restore with 42501 both
// when the right is missing and when the session has ended. Under node there
// is no configured project, so `getSupabase` is replaced by a stand-in.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.endsWith('/supabaseClient')
      ? {
          url: 'data:text/javascript,export const getSupabase = () => globalThis.__testClient ?? null; export const PHOTO_BUCKET = "drilling-photos";',
          format: 'module',
          shortCircuit: true,
        }
      : next(specifier, context),
});

const ID = '00000000-0000-4000-8000-0000000000aa';

/** What the dashboard says when the server refuses: for a delete and for a restore. */
async function said(code: string, session: object | null): Promise<string[]> {
  (globalThis as { __testClient?: unknown }).__testClient = {
    rpc: async () => ({ data: null, error: { code, message: 'the words of the server' } }),
    auth: { getSession: async () => ({ data: { session }, error: null }) },
  };
  const { deleteRecordFromOffice, restoreRecordFromOffice } = await import('./adminApi');
  const messageOf = (attempt: Promise<void>) => attempt.then(() => 'resolved', (e: Error) => e.message);
  return [
    await messageOf(deleteRecordFromOffice('pipe_record', ID, 'Logged twice')),
    await messageOf(restoreRecordFromOffice('pipe_record', ID)),
  ];
}

test('RF-294: 42501 with a session names the Records Manager right', async () => {
  for (const text of await said('42501', { access_token: 'x' })) assert.match(text, /only a records manager/i);
});

test('RF-294: 42501 without a session says to sign in again, and not to ask for a right', async () => {
  for (const text of await said('42501', null)) {
    assert.match(text, /sign in again/i);
    assert.doesNotMatch(text, /records manager/i);
  }
});

test('any other refusal keeps the words of the server, with or without a session', async () => {
  assert.deepEqual(await said('SS002', { access_token: 'x' }), Array(2).fill('the words of the server'));
  assert.deepEqual(await said('SS002', null), Array(2).fill('the words of the server'));
});
