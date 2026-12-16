import assert from 'node:assert/strict';
import test from 'node:test';
import { canOfficeDelete, canOfficeRestore, deleteReasonError, MAX_DELETE_REASON } from './officeDelete';

/**
 * D-1 (office deletion of records), validation: the dashboard and the database
 * must give the same answer about a reason (criteria 5, 7 and 14).
 *
 * The database side of the same table is in
 * supabase/tests/sql/63_office_delete_attacks.sql (section 4, table t.ws):
 * the 25 code points below, each alone, are a blank reason there (22023), and
 * each around a reason is trimmed away before the reason is stored. The two
 * files carry the same list on purpose. If one of them changes, the other
 * must, and whichever test goes red says which side moved.
 *
 * What is pinned here:
 *   - the list is what this JavaScript engine's trim() removes, no more and no
 *     less (so the list in the SQL test is the right one);
 *   - deleteReasonError treats each of them as blank, alone and in a run, and
 *     as padding around a reason;
 *   - characters that LOOK blank but are not trimmed by either side are a
 *     reason on both sides (zero-width space and friends);
 *   - the 500 is counted in characters (code points), as char_length counts
 *     it, not in UTF-16 units and not in bytes.
 */

/** White_Space plus the line terminators plus U+FEFF: what String.prototype.trim removes. */
const TRIMMED = [
  9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
  8232, 8233, 8239, 8287, 12288, 65279,
];

/** Invisible or blank-looking, but trimmed by neither side: a reason of these is a reason. */
const NOT_TRIMMED = [0x85, 0x180e, 0x200b, 0x200c, 0x200d, 0x2060];

const hex = (code: number) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
const refused = (reason: string) => {
  const message = deleteReasonError(reason);
  return typeof message === 'string' && message.trim() !== '';
};

test('the white space the tests list is exactly what this engine trims (25 code points, the list the database test uses)', () => {
  const found: number[] = [];
  for (let code = 0; code <= 0x10ffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    if (String.fromCodePoint(code).trim() === '') found.push(code);
  }
  assert.deepEqual(found, TRIMMED);
  assert.equal(TRIMMED.length, 25);
});

test('each kind of white space alone is a blank reason, once and repeated', () => {
  for (const code of TRIMMED) {
    const ch = String.fromCodePoint(code);
    assert.equal(refused(ch), true, `${hex(code)} alone`);
    assert.equal(refused(ch.repeat(3)), true, `${hex(code)} three times`);
    assert.equal(refused(ch.repeat(600)), true, `${hex(code)} 600 times is blank, not too long`);
  }
});

test('every kind of white space at once is still a blank reason', () => {
  const all = TRIMMED.map((code) => String.fromCodePoint(code)).join('');
  assert.equal(refused(all), true);
  assert.equal(refused(all + all), true);
});

test('a blank reason gets the "give a reason" answer, not the "too long" one, however long the white space', () => {
  const blank = deleteReasonError('');
  assert.equal(typeof blank, 'string');
  assert.equal(deleteReasonError('\t'.repeat(501)), blank);
  assert.equal(deleteReasonError(' \n'.repeat(1000)), blank);
  assert.notEqual(deleteReasonError('a'.repeat(501)), blank, 'too long is a different message');
});

test('each kind of white space around a reason is padding: it does not count towards the 500', () => {
  const full = 'a'.repeat(MAX_DELETE_REASON);
  for (const code of TRIMMED) {
    const ch = String.fromCodePoint(code);
    assert.equal(deleteReasonError(`${ch}Logged twice${ch}`), null, `${hex(code)} around a reason`);
    assert.equal(deleteReasonError(`${ch.repeat(5)}${full}${ch.repeat(5)}`), null, `${hex(code)} around 500`);
    assert.equal(refused(`${ch}${full}a${ch}`), true, `${hex(code)} around 501`);
  }
});

test('each kind of white space inside a reason counts as one character', () => {
  for (const code of TRIMMED) {
    const ch = String.fromCodePoint(code);
    assert.equal(deleteReasonError(`${'a'.repeat(249)}${ch}${'b'.repeat(250)}`), null, `${hex(code)}: 249 + 1 + 250`);
    assert.equal(refused(`${'a'.repeat(250)}${ch}${'b'.repeat(250)}`), true, `${hex(code)}: 250 + 1 + 250`);
  }
});

test('a character that only looks blank is a reason, as the database also holds (zero-width space, next line, word joiner)', () => {
  for (const code of NOT_TRIMMED) {
    const ch = String.fromCodePoint(code);
    assert.equal(ch.trim(), ch, `set-up: ${hex(code)} is not trimmed by this engine`);
    assert.equal(deleteReasonError(ch), null, `${hex(code)} alone`);
    assert.equal(deleteReasonError(` ${ch} `), null, `${hex(code)} inside padding`);
    assert.equal(deleteReasonError(ch.repeat(MAX_DELETE_REASON)), null, `${hex(code)} 500 times`);
    assert.equal(refused(ch.repeat(MAX_DELETE_REASON + 1)), true, `${hex(code)} 501 times`);
  }
});

test('the limit is 500', () => {
  assert.equal(MAX_DELETE_REASON, 500);
});

test('the 500 is counted in characters, not in UTF-16 units: 500 characters outside the basic plane are accepted', () => {
  const face = String.fromCodePoint(0x1f600);
  assert.equal(face.length, 2, 'set-up: one character, two UTF-16 units');
  assert.equal(deleteReasonError(face.repeat(500)), null, '500 characters, 1000 units');
  assert.equal(deleteReasonError(`\n\t ${face.repeat(500)} \t\n`), null);
  assert.equal(refused(face.repeat(501)), true);
  assert.equal(deleteReasonError(face.repeat(251)), null, '251 characters is 502 units and still fine');
});

test('the 500 is counted in characters, not in bytes: 500 accented letters are accepted', () => {
  const e = String.fromCodePoint(0xe9);
  assert.equal(deleteReasonError(e.repeat(500)), null, '500 characters, 1000 bytes of UTF-8');
  assert.equal(refused(e.repeat(501)), true);
  const han = String.fromCodePoint(0x4e95);
  assert.equal(deleteReasonError(han.repeat(500)), null, '500 characters, 1500 bytes of UTF-8');
  assert.equal(refused(han.repeat(501)), true);
});

test('a combining mark is a character of its own, as char_length counts it', () => {
  const eAcute = `e${String.fromCodePoint(0x301)}`;
  assert.equal(deleteReasonError(eAcute.repeat(250)), null, '250 letters each with a mark: 500');
  assert.equal(refused(`${eAcute.repeat(250)}x`), true, '501');
});

test('a "too long" message that states a length states it in characters after trimming', () => {
  const face = String.fromCodePoint(0x1f600);
  const message = deleteReasonError(`  ${face.repeat(501)}  `);
  assert.equal(typeof message, 'string');
  // 501 characters, 1002 UTF-16 units, 505 with the padding. Whatever numbers
  // the sentence carries, they are the length (501) or the limit (500).
  const numbers = ((message as string).match(/\d+/g) ?? []).map(Number);
  for (const n of numbers) assert.ok(n === 501 || n === 500, `the message names ${n}`);
});

// --- Restore is decided by "has a reason", as the database decides it (criterion 8) ------

test('Restore follows "the reason is not null": a deleted record whose reason is the empty string is an office deletion', () => {
  // office_restore_record restores where delete_reason is not null. The
  // database never stores an empty reason, but if a row ever carried one the
  // dashboard must not hide the only way to bring it back.
  const at = '2026-12-13T09:30:00.000Z';
  assert.equal(canOfficeRestore(true, false, { deletedAt: at, deleteReason: '' }), true);
  assert.equal(canOfficeRestore(false, false, { deletedAt: at, deleteReason: '' }), false);
  assert.equal(canOfficeRestore(true, true, { deletedAt: at, deleteReason: '' }), false);
});

test('a live record offers no Restore even if it carries a reason (a stale row on screen)', () => {
  assert.equal(canOfficeRestore(true, false, { deletedAt: null, deleteReason: 'Logged twice' }), false);
  assert.equal(canOfficeDelete(true, false, { deletedAt: null }), true);
});

test('an empty deletion time is "not deleted": Delete is offered and Restore is not', () => {
  assert.equal(canOfficeDelete(true, false, { deletedAt: '' as unknown as null }), true);
  assert.equal(canOfficeRestore(true, false, { deletedAt: '' as unknown as null, deleteReason: 'x' }), false);
});

test('the helpers ignore anything else on the record: an author, a deleter or a role on the row gives no right', () => {
  const at = '2026-12-13T09:30:00.000Z';
  const live = { deletedAt: null, deleteReason: null, createdBy: 'me', deletedBy: 'me', role: 'admin', superAdmin: true };
  const gone = { ...live, deletedAt: at, deleteReason: 'Logged twice' };
  assert.equal(canOfficeDelete(false, false, live), false);
  assert.equal(canOfficeRestore(false, false, gone), false);
  assert.equal(canOfficeDelete(true, true, live), false);
  assert.equal(canOfficeRestore(true, true, gone), false);
});
