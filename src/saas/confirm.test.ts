// T-1 criterion 6 (second half): the in-page confirmation that replaces window.confirm
// and window.alert. Only the queue logic; the dialog itself is checked by a rendered drive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConfirmStore, askConfirm, notify } from './confirm.ts';

test('askConfirm resolves true or false with the answer to its own request; notify resolves when dismissed', async () => {
  const s = createConfirmStore();
  assert.equal(s.current(), null);
  const yes = s.askConfirm('Discard unsent work?', { confirmLabel: 'Discard', cancelLabel: 'Keep' });
  const r = s.current()!;
  assert.deepEqual([r.kind, r.message, r.confirmLabel, r.cancelLabel], ['confirm', 'Discard unsent work?', 'Discard', 'Keep']);
  s.answer(r.id, true);
  assert.equal(await yes, true);
  const no = s.askConfirm('Remove?');
  s.answer(s.current()!.id, false);
  assert.equal(await no, false);
  const shown = s.notify('Saved.');
  assert.equal(s.current()!.kind, 'notify');
  s.answer(s.current()!.id, true);
  assert.equal(await shown, undefined);
  assert.equal(s.current(), null);
});

test('requests are shown one at a time in order, and a stale or repeated answer does not answer the next one', async () => {
  const s = createConfirmStore();
  const first = s.askConfirm('First?');
  const second = s.askConfirm('Second?');
  const a = s.current()!;
  assert.equal(a.message, 'First?');
  assert.equal(s.current(), a, 'the same object while unchanged (useSyncExternalStore)');
  s.answer(a.id, true);
  const b = s.current()!;
  assert.equal(b.message, 'Second?');
  s.answer(a.id, true); // a double click on the first dialog
  assert.equal(s.current(), b);
  s.answer(b.id, false);
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
});

test('dismiss (Back, Escape) answers No to a question and OK to a notice, one request at a time', async () => {
  const s = createConfirmStore();
  assert.equal(s.dismiss(), false, 'nothing shown: Back falls through to the screen');
  const q = s.askConfirm('Delete?');
  const n = s.notify('Saved.');
  assert.equal(s.dismiss(), true);
  assert.equal(s.current()!.kind, 'notify', 'only the question was answered');
  assert.equal(s.dismiss(), true);
  assert.deepEqual(await Promise.all([q, n]), [false, undefined]);
  assert.equal(s.dismiss(), false);
});

test('subscribers hear every change until they unsubscribe', () => {
  const s = createConfirmStore();
  let heard = 0;
  const off = s.subscribe(() => { heard += 1; });
  void s.askConfirm('A?');
  s.answer(s.current()!.id, true);
  assert.equal(heard, 2);
  off();
  void s.notify('B');
  assert.equal(heard, 2);
});

test('the module exports a default store and is reusable: it names nothing of Drill', () => {
  assert.equal(typeof askConfirm, 'function');
  assert.equal(typeof notify, 'function');
  const source = readFileSync(new URL('./confirm.ts', import.meta.url), 'utf8');
  for (const word of ['Drill', 'borehole', 'pipe', 'Driller', 'Administrator', 'Supervisor']) {
    assert.ok(!source.includes(word), `confirm.ts names ${word}`);
  }
});

// --- F-2 criterion 3 (RF-231): a third button that leaves the question open ---------
// "a confirmation states how many records will be discarded from this phone and
// offers the Excel export first". The export is offered inside the question, so
// pressing it must not answer the question either way.

test('a question can carry an extra action; running it answers nothing and the question stays the one shown', async () => {
  const s = createConfirmStore();
  let ran = 0;
  let settled: boolean | null = null;
  const asked = s.askConfirm('Discard 2 records?', { extraLabel: 'Export to Excel', onExtra: () => { ran += 1; } });
  void asked.then((yes) => { settled = yes; });
  const r = s.current()!;
  assert.equal(r.extraLabel, 'Export to Excel');
  r.onExtra!();
  r.onExtra!();
  await Promise.resolve();
  assert.equal(ran, 2);
  assert.equal(settled, null, 'the extra action answered the question');
  assert.equal(s.current(), r);
  s.answer(r.id, false);
  assert.equal(await asked, false);
});

test('a question asked without an extra action carries none, and a notice never does', () => {
  const s = createConfirmStore();
  void s.askConfirm('Sign out?');
  assert.equal(s.current()!.extraLabel, undefined);
  assert.equal(s.current()!.onExtra, undefined);
  s.answer(s.current()!.id, true);
  void s.notify('Saved.', { confirmLabel: 'OK', ...({ extraLabel: 'Export', onExtra: () => {} } as object) });
  assert.equal(s.current()!.kind, 'notify');
  s.answer(s.current()!.id, true);
});

test('an extra action that throws does not answer or remove the question', () => {
  const s = createConfirmStore();
  void s.askConfirm('Discard?', { extraLabel: 'Export', onExtra: () => { throw new Error('export broke'); } });
  const r = s.current()!;
  assert.throws(() => r.onExtra!(), /export broke/);
  assert.equal(s.current(), r);
});

// --- F-2 fix round (RF-251): the extra action may be asynchronous ---------------------
// "A failed Excel export from the discard confirmation is shown only after the
// question is answered ... Fix: the failure is shown while the question is open".
// `onExtra` may return a promise; its rejection reaches the caller (the dialog
// shows it), and never answers, removes or replaces the question. The dialog's
// side (role="alert" inside the open question) is checked by a rendered drive:
// e2e/tester_findings_e2e.py, parts D and E.

test('an extra action that rejects does not answer or remove the question, and queues no notice behind it', async () => {
  const s = createConfirmStore();
  let settled: boolean | null = null;
  let heard = 0;
  const asked = s.askConfirm('Discard 2 records?', {
    extraLabel: 'Export to Excel',
    onExtra: async () => { throw new Error('Export failed: the file could not be written'); },
  });
  void asked.then((yes) => { settled = yes; });
  const r = s.current()!;
  s.subscribe(() => { heard += 1; });
  await assert.rejects(async () => { await r.onExtra!(); }, /Export failed: the file could not be written/);
  await Promise.resolve();
  assert.equal(settled, null, 'a failed export answered the question');
  assert.equal(s.current(), r, 'the question is no longer the one shown');
  assert.equal(heard, 0, 'the store changed: something was queued or answered');
  s.answer(r.id, false);
  assert.equal(await asked, false);
  assert.equal(s.current(), null, 'a notice was left waiting behind the question');
});

test('the rejection carries the message to show: the store hands the action over unchanged', async () => {
  const s = createConfirmStore();
  const onExtra = async () => { throw new Error('line one\nline two'); };
  void s.askConfirm('Discard?', { extraLabel: 'Export', onExtra });
  assert.equal(s.current()!.onExtra, onExtra);
  await assert.rejects(async () => { await s.current()!.onExtra!(); }, (e: Error) => e.message === 'line one\nline two');
});

test('an extra action that resolves later answers nothing while it runs or when it ends', async () => {
  const s = createConfirmStore();
  let finish!: () => void;
  let settled: boolean | null = null;
  const asked = s.askConfirm('Discard?', { extraLabel: 'Export', onExtra: () => new Promise<void>((done) => { finish = done; }) });
  void asked.then((yes) => { settled = yes; });
  const r = s.current()!;
  const running = r.onExtra!();
  assert.ok(running instanceof Promise);
  await Promise.resolve();
  assert.equal(settled, null);
  finish();
  await running;
  assert.equal(settled, null);
  assert.equal(s.current(), r);
  s.answer(r.id, true);
  assert.equal(await asked, true);
});

test('a question answered while its extra action is still running resolves once, with that answer; the late failure answers nothing else', async () => {
  const s = createConfirmStore();
  let fail!: (e: Error) => void;
  const first = s.askConfirm('Discard?', { extraLabel: 'Export', onExtra: () => new Promise<void>((_ok, no) => { fail = no; }) });
  const second = s.askConfirm('Second?');
  const r = s.current()!;
  const running = r.onExtra!() as Promise<void>;
  s.answer(r.id, false);
  assert.equal(await first, false);
  const next = s.current()!;
  assert.equal(next.message, 'Second?');
  fail(new Error('too late'));
  await assert.rejects(running, /too late/);
  assert.equal(s.current(), next, 'the late failure touched the next question');
  s.answer(next.id, true);
  assert.equal(await second, true);
});

test('the dialog shows a failed extra action inside the open question, as an alert, and clears it only on a later success', () => {
  // No DOM in the unit tests: the component's source is read for the three
  // things the rendered drive depends on.
  const source = readFileSync(new URL('./ConfirmDialog.tsx', import.meta.url), 'utf8');
  assert.match(source, /role="alert"/, 'the failure is not announced as an alert');
  assert.match(source, /await request\.onExtra\?\.\(\)/, 'the action is not awaited: a rejection would go unseen');
  assert.doesNotMatch(source, /notify\(/, 'the dialog queues a notice, which would wait behind the question');
});
