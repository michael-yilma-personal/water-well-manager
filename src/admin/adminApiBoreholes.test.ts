import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

/**
 * RF-279 (D-1, criterion 17: "Totals follow"): the depth in the dashboard's
 * borehole list. A record deleted from the office does not change the depth
 * the phone stored on the borehole, so for a borehole that has one the list
 * must show the deepest LIVE pipe, as the borehole page does; every other
 * borehole keeps the stored depth.
 *
 * The real Supabase client runs here; only the network is replaced, by a
 * stand-in that holds rows and applies the filters it is sent. It knows the
 * PostgREST syntax used here and no more: that the real server accepts the
 * request is for e2e/office_delete_e2e.py to show, on staging.
 */

// Under node there is no configured project, so `getSupabase` is replaced.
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

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

type Pipe = { end_depth: number | null; deleted_at: string | null; delete_reason: string | null };
type Hole = { id: string; org_id: string; current_depth: number; modified_at: string; deleted_at?: string | null; pipes: Pipe[] };

const live = (end_depth: number | null): Pipe => ({ end_depth, deleted_at: null, delete_reason: null });
const byOffice = (end_depth: number): Pipe => ({ end_depth, deleted_at: '2026-12-15T08:00:00Z', delete_reason: 'Logged twice' });
const byAuthor = (end_depth: number): Pipe => ({ end_depth, deleted_at: '2026-12-14T08:00:00Z', delete_reason: null });
const hole = (id: string, current_depth: number, pipes: Pipe[], more: Partial<Hole> = {}): Hole =>
  ({ id, org_id: A, current_depth, modified_at: '2026-12-15T08:00:00Z', pipes, ...more });

type Failure = { status: number; code: string; message: string };

/** The list for `org`, as depths by id, and the requests it took. */
async function list(holes: Hole[], opts: { org?: string; pipesFail?: Failure; holesFail?: Failure } = {}) {
  const requests: URL[] = [];
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchStub: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(init?.method ?? 'GET', 'GET', 'the list only reads');
    assert.equal(url.pathname, '/rest/v1/boreholes');
    requests.push(url);
    const select = url.searchParams.get('select') ?? '*';
    const withPipes = select.includes('pipe_records');
    const failure = withPipes ? opts.pipesFail : opts.holesFail;
    if (failure) return answer(failure.status, { code: failure.code, message: failure.message, details: null, hint: null });

    const org = url.searchParams.get('org_id');
    let rows = holes.filter((h) => org === null || org === `eq.${h.org_id}`);
    if (!withPipes) return answer(200, rows.map(({ pipes: _pipes, ...row }) => ({ name: `Hole ${row.id}`, created_by: 'u', recorded_at: row.modified_at, ...row })));
    // `alias:pipe_records!inner(...)` with `alias.delete_reason=not.is.null`
    // keeps the boreholes that have such a pipe.
    const inner = /(\w+):pipe_records!inner/.exec(select)?.[1];
    const picked = (p: Pipe) => !inner || url.searchParams.get(`${inner}.delete_reason`) !== 'not.is.null' || p.delete_reason !== null;
    if (inner) rows = rows.filter((h) => h.pipes.some(picked));
    const all = /(\w+):pipe_records\(/.exec(select)?.[1] ?? 'pipe_records';
    return answer(200, rows.map((h) => ({
      id: h.id,
      ...(inner && { [inner]: h.pipes.filter(picked).map((_, i) => ({ id: `${h.id}-${i}` })) }),
      [all]: h.pipes.map(({ end_depth, deleted_at }) => ({ end_depth, deleted_at })),
    })));
  };
  (globalThis as { __testClient?: unknown }).__testClient = createClient('http://drill-unit-test.invalid', 'key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: fetchStub },
  });
  const { fetchBoreholes } = await import('./adminApi');
  const rows = await fetchBoreholes(opts.org ?? A);
  return { rows, requests, depths: Object.fromEntries(rows.map((r) => [r.id, r.currentDepth])) };
}

test('a borehole whose deepest pipe was deleted from the office is listed with the depth of its deepest live pipe', async () => {
  const { depths } = await list([hole('h', 18, [live(6), live(12), byOffice(18)])]);
  assert.deepEqual(depths, { h: 12 });
});

test('the order of the pipes and which one was deleted do not matter: the deepest live one counts', async () => {
  const { depths } = await list([
    hole('shallow-deleted', 18, [live(18), byOffice(6), live(12)]),
    hole('middle-deleted', 18, [live(6), byOffice(12), live(18)]),
    hole('deepest-first', 18, [byOffice(18), live(12), live(6)]),
  ]);
  assert.deepEqual(depths, { 'shallow-deleted': 18, 'middle-deleted': 18, 'deepest-first': 12 });
});

test('a pipe its author deleted at the rig is not live either, where the office deleted another', async () => {
  const { depths } = await list([hole('h', 24, [live(6), byOffice(12), byAuthor(18), byAuthor(24)])]);
  assert.deepEqual(depths, { h: 6 });
});

test('with every pipe deleted the depth is 0: neither the stored depth nor nothing at all', async () => {
  const { depths } = await list([hole('h', 12, [byOffice(6), byOffice(12)])]);
  assert.deepEqual(depths, { h: 0 });
});

test('a borehole with no pipe deleted from the office keeps the stored depth, whatever its pipes say', async () => {
  const { depths } = await list([
    hole('no-pipes', 30, []),
    hole('behind', 30, [live(6)]),
    hole('author-deleted', 30, [live(6), byAuthor(30)]),
    hole('touched', 30, [live(6), byOffice(30)]),
  ]);
  assert.deepEqual(depths, { 'no-pipes': 30, behind: 30, 'author-deleted': 30, touched: 6 });
});

test('a live pipe without an end depth counts as 0, not as an error', async () => {
  const { depths } = await list([hole('h', 12, [live(null), byOffice(12)])]);
  assert.deepEqual(depths, { h: 0 });
});

test('every request names the organization asked for, and nothing of another one is listed', async () => {
  const holes = [hole('a', 18, [live(6), byOffice(18)]), hole('b', 18, [live(12), byOffice(18)], { org_id: B })];
  const first = await list(holes, { org: A });
  assert.deepEqual(first.depths, { a: 6 });
  assert.ok(first.requests.every((u) => u.searchParams.get('org_id') === `eq.${A}`), first.requests.map((u) => u.search).join(' '));
  assert.deepEqual((await list(holes, { org: B })).depths, { b: 12 });
});

test('the newest change comes first and a deleted borehole stays in the list, marked, as before', async () => {
  const { rows, requests } = await list([hole('gone', 6, [live(6)], { deleted_at: '2026-12-15T09:00:00Z' }), hole('h', 6, [live(6)])]);
  assert.ok(requests.some((u) => u.searchParams.get('order') === 'modified_at.desc' && u.searchParams.get('select') === '*'));
  assert.deepEqual(rows.map((r) => [r.id, r.deletedAt]), [['gone', '2026-12-15T09:00:00Z'], ['h', null]]);
});

test('the number of requests does not grow with the number of boreholes', async () => {
  const many = Array.from({ length: 40 }, (_, i) => hole(`h${i}`, 18, [live(6), byOffice(18)]));
  const one = await list(many.slice(0, 1));
  const all = await list(many);
  assert.equal(all.requests.length, one.requests.length);
  assert.ok(all.rows.every((r) => r.currentDepth === 6));
});

test('on a database without the office-deletion columns the list opens with the stored depths', async () => {
  const { depths } = await list([hole('h', 18, [live(6)])],
    { pipesFail: { status: 400, code: '42703', message: 'column pipe_records_1.delete_reason does not exist' } });
  assert.deepEqual(depths, { h: 18 });
});

test('any other failure rejects with the server message: a depth that could not be measured is not shown as if it were', async () => {
  const holes = [hole('h', 18, [live(6), byOffice(18)])];
  await assert.rejects(list(holes, { pipesFail: { status: 500, code: '57014', message: 'canceling statement due to statement timeout' } }), /statement timeout/);
  await assert.rejects(list(holes, { holesFail: { status: 401, code: 'PGRST301', message: 'JWT expired' } }), /JWT expired/);
});
