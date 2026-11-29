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
