import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { transformSync } from 'esbuild';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * D-1 criteria 14 and 15 (RF-275): what the note under an office-deleted
 * record says about who deleted it.
 *
 * OfficeDeletionNote is private to AdminApp.tsx, and the application code is
 * not changed for a test. So the component's own source text is taken out of
 * the file, compiled and rendered: the real code runs, not a copy of it. It
 * uses nothing but its props. If it is renamed, moved or starts to use
 * something else of the file, this test fails and says so; if it is ever
 * exported, import it here instead.
 */

type Props = {
  record: { deletedAt: string | null; deletedBy: string | null; deleteReason: string | null };
  profiles: Map<string, { name?: string | null }>;
};

const source = readFileSync(new URL('./AdminApp.tsx', import.meta.url), 'utf8');
const found = source.match(/^function OfficeDeletionNote\([\s\S]*?^\}$/m);
assert.ok(found, 'function OfficeDeletionNote was not found in AdminApp.tsx');
const compiled = transformSync(found[0], { loader: 'tsx', jsx: 'automatic', format: 'cjs' }).code;
const Note = new Function('require', `${compiled}\nreturn OfficeDeletionNote;`)(
  createRequire(import.meta.url)
) as FunctionComponent<Props>;

const BOSS = '00000000-0000-4000-8000-0000000000b0';
const AT = '2026-12-13T09:00:00.000Z';

/** The note's text, tags removed and white space collapsed as a browser does. */
const text = (record: Props['record'], profiles: Props['profiles'] = new Map()) =>
  renderToStaticMarkup(createElement(Note, { record, profiles }))
    .replace(/<[^>]*>/g, ' ')
    .replace(/[ \t\r\n]+/g, ' ')
    .trim();
const deleted = { deletedAt: AT, deletedBy: BOSS, deleteReason: 'Logged twice' };
const named = (name?: string | null) => new Map([[BOSS, { name }]]);

test('the note of an office-deleted record says who, when and why', () => {
  const said = text(deleted, named('Sara Super'));
  assert.ok(said.startsWith('Deleted by Sara Super ·'), said);
  assert.ok(said.includes(new Date(AT).toLocaleString().replace(/\s+/g, ' ')) || said.includes(new Date(AT).toLocaleString()), said);
  assert.ok(said.endsWith('Reason: Logged twice'), said);
});

test('a deleter whose profile name is empty or blank is called "a Super Administrator", never left out', () => {
  for (const name of ['', ' ', ' \t\n ', ' ']) {
    const said = text(deleted, named(name));
    assert.ok(said.startsWith('Deleted by a Super Administrator ·'), `${JSON.stringify(name)}: ${said}`);
  }
});

test('a deleter whose profile is not readable, has no name, or whose account is gone is called "a Super Administrator"', () => {
  for (const said of [
    text(deleted),
    text(deleted, named(null)),
    text(deleted, named(undefined)),
    text({ ...deleted, deletedBy: null }, named('Sara Super')),
  ]) {
    assert.ok(said.startsWith('Deleted by a Super Administrator ·'), said);
    assert.ok(said.endsWith('Reason: Logged twice'), said);
  }
});

test('a live record and one its author deleted at the rig have no note', () => {
  assert.equal(text({ deletedAt: null, deletedBy: null, deleteReason: null }, named('Sara Super')), '');
  assert.equal(text({ deletedAt: AT, deletedBy: null, deleteReason: null }, named('Sara Super')), '');
});
