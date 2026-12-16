import assert from 'node:assert/strict';
import test from 'node:test';

// P4-3, written before the module. Assumed, in src/platform/api.ts (built like src/saas/api.ts):
//   createPlatformApi(deps: Deps): Api
// `adminRole` is the application's administrator role: configuration, never a name inside src/platform.
type Deps = { getClient: () => unknown; fetch: typeof fetch; functionsUrl: string; apiKey: string; adminRole: string };
type Api = {
  isPlatformAdmin(): Promise<boolean>;
  listOrganizations(): Promise<unknown[]>; // id, name, createdAt, plan, status, startsAt, endsAt, graceDays, maxUsersOverride, featuresOverride, notes, access, members
  listMembers(orgId: string): Promise<unknown[]>; // id, name, email, role, status
  listPlans(): Promise<unknown[]>; // id, name, maxUsers, features, isActive
  listAudit(orgId?: string): Promise<unknown[]>; // id, at, actorId, actorEmail, orgId, orgName, action, target, targetEmail, details (P4-5)
  createOrganization(input: { name: string; plan: string; status: string; endsAt?: string | null }): Promise<string>;
  updateSubscription(orgId: string, action: string, args?: Record<string, unknown>): Promise<unknown>; // args as the function takes them (ends_at, plan, max_users, features, notes)
  addFirstAdmin(orgId: string, input: { email: string; name: string; password: string }): Promise<{ id: string; outcome: string }>;
  // D-1 (criteria 1 and 16), written before the two methods existed.
  superAdmins(orgId: string): Promise<string[]>; // the user ids holding the grant in the organization
  setSuperAdmin(orgId: string, userId: string, value: boolean): Promise<void>;
  // D-2, written before the four methods existed.
  isPlatformSuperAdmin(): Promise<boolean>; // only `true` is a yes
  deleteOrganization(orgId: string, reason: string): Promise<void>;
  restoreOrganization(orgId: string): Promise<void>;
  listDeletedOrganizations(): Promise<{ orgId: string; deletedAt: string; deletedByEmail: string | null; reason: string }[]>;
};

const ORG = 'aaaaaaaa-0000-0000-0000-000000000001';
const USER = 'bbbbbbbb-0000-0000-0000-000000000002';
const FUNCTIONS_URL = 'https://functions.test/functions/v1';
const DENIED = { data: null, error: { code: '42501', message: 'Platform administrators only.' } };

type Result = { data: unknown; error: unknown };
type Options = { client?: boolean; rpc?: Result; table?: Result; status?: number; body?: unknown };

// The specifier is computed so that the type check passes before the module exists.
async function setup(o: Options = {}) {
  const { createPlatformApi } = (await import(['.', 'api'].join('/'))) as { createPlatformApi: (deps: Deps) => Api };
  const rpcCalls: { fn: string; args: unknown }[] = [];
  const queries: { table: string; calls: unknown[][] }[] = [];
  const requests: { url: string; method: string; headers: Headers; body: unknown }[] = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'token-1' } }, error: null }) },
    rpc: async (fn: string, args?: unknown) => {
      rpcCalls.push({ fn, args });
      return o.rpc ?? { data: null, error: null };
    },
    // A query builder: every method is recorded and chains; awaiting it gives the result.
    from: (table: string) => {
      const calls: unknown[][] = [];
      queries.push({ table, calls });
      const q: unknown = new Proxy({}, {
        get: (_, key) => key === 'then'
          ? (ok: (r: Result) => unknown, no: (e: unknown) => unknown) => Promise.resolve(o.table ?? { data: [], error: null }).then(ok, no)
          : (...args: unknown[]) => { calls.push([key, ...args]); return q; },
      });
      return q;
    },
  };
  const fetchStub = async (input: unknown, init: RequestInit = {}) => {
    requests.push({ url: String(input), method: init.method ?? 'GET', headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(o.body ?? {}), { status: o.status ?? 200 });
  };
  const api = createPlatformApi({
    getClient: () => (o.client === false ? null : client),
    fetch: fetchStub as typeof fetch,
    functionsUrl: FUNCTIONS_URL,
    apiKey: 'anon-key',
    adminRole: 'app-admin-role',
  });
  return { api, rpcCalls, queries, requests };
}

test('isPlatformAdmin is the answer of is_platform_admin(), and an error or no connection is never a yes', async () => {
  const yes = await setup({ rpc: { data: true, error: null } });
  assert.equal(await yes.api.isPlatformAdmin(), true);
  assert.equal(yes.rpcCalls[0].fn, 'is_platform_admin');
  for (const data of [false, null]) assert.equal(await (await setup({ rpc: { data, error: null } })).api.isPlatformAdmin(), false);
  await assert.rejects((await setup({ rpc: { data: true, error: { code: 'XX000', message: 'boom' } } })).api.isPlatformAdmin(), /boom/);
  await assert.rejects((await setup({ client: false })).api.isPlatformAdmin());
});

test('listOrganizations returns the rows of platform_organizations() in camelCase, nulls kept for an organization without a subscription', async () => {
  const rows = [
    { org_id: ORG, name: 'Acme', created_at: '2026-11-01T00:00:00+00:00', plan_id: 'basic', status: 'trial', starts_at: '2026-11-01T00:00:00+00:00',
      ends_at: '2026-12-01T00:00:00+00:00', grace_days: 7, max_users_override: 12, features_override: { x: true }, notes: 'call back', access: 'full', members: 3 },
    { org_id: USER, name: 'Bare', created_at: '2026-11-02T00:00:00+00:00', plan_id: null, status: null, starts_at: null,
      ends_at: null, grace_days: null, max_users_override: null, features_override: null, notes: null, access: 'none', members: 0 },
  ];
  const { api, rpcCalls } = await setup({ rpc: { data: rows, error: null } });
  assert.deepEqual(await api.listOrganizations(), [
    { id: ORG, name: 'Acme', createdAt: '2026-11-01T00:00:00+00:00', plan: 'basic', status: 'trial', startsAt: '2026-11-01T00:00:00+00:00',
      endsAt: '2026-12-01T00:00:00+00:00', graceDays: 7, maxUsersOverride: 12, featuresOverride: { x: true }, notes: 'call back', access: 'full', members: 3 },
    { id: USER, name: 'Bare', createdAt: '2026-11-02T00:00:00+00:00', plan: null, status: null, startsAt: null,
      endsAt: null, graceDays: null, maxUsersOverride: null, featuresOverride: null, notes: null, access: 'none', members: 0 },
  ]);
  assert.equal(rpcCalls[0].fn, 'platform_organizations');
});

test('listMembers asks platform_members for the organization given and returns id, name, email, role, status', async () => {
  const rows = [{ user_id: USER, name: null, email: 'a@example.com', role: 'some-role', status: 'invited' }];
  const { api, rpcCalls } = await setup({ rpc: { data: rows, error: null } });
  assert.deepEqual(await api.listMembers(ORG), [{ id: USER, name: null, email: 'a@example.com', role: 'some-role', status: 'invited' }]);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_members', args: { p_org: ORG } }]);
});

test('listPlans reads the plans table in camelCase', async () => {
  const rows = [{ id: 'basic', name: 'Basic', max_users: 5, features: { x: true }, is_active: true }];
  const { api, queries } = await setup({ table: { data: rows, error: null } });
  assert.deepEqual(await api.listPlans(), [{ id: 'basic', name: 'Basic', maxUsers: 5, features: { x: true }, isActive: true }]);
  assert.deepEqual(queries.map((q) => q.table), ['plans']);
});

// P4-5 changed the source: platform_audit(p_org, p_limit) instead of the audit_log table. It orders
// and limits on the server (supabase/tests/sql/59_platform.sql); the API passes the organization.
test('listAudit reads platform_audit, for one organization only when one is given, with the actor, organization and target names', async () => {
  const rows = [{ id: 9, at: '2026-11-25T10:00:00+00:00', actor_id: USER, actor_email: 'p@example.com', org_id: ORG, org_name: 'Acme',
    action: 'member.role', target: USER, target_email: 'p@example.com', details: { plan: 'basic' } }];
  const { api, rpcCalls, queries } = await setup({ rpc: { data: rows, error: null } });
  assert.deepEqual(await api.listAudit(), [{ id: 9, at: '2026-11-25T10:00:00+00:00', actorId: USER, actorEmail: 'p@example.com', orgId: ORG,
    orgName: 'Acme', action: 'member.role', target: USER, targetEmail: 'p@example.com', details: { plan: 'basic' } }]);
  await api.listAudit(ORG);
  assert.deepEqual(queries, [], 'not the table');
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['platform_audit', 'platform_audit']);
  const args = rpcCalls.map((c) => ({ p_org: null, ...(c.args as object) }) as { p_org: unknown; p_limit?: unknown });
  assert.deepEqual(args.map((a) => a.p_org), [null, ORG]);
  for (const a of args) assert.ok(a.p_limit === undefined || (typeof a.p_limit === 'number' && a.p_limit >= 1 && a.p_limit <= 1000), 'a limit between 1 and 1000');
});

test('createOrganization calls platform_create_organization and returns the new id; no end date is sent as null', async () => {
  const { api, rpcCalls } = await setup({ rpc: { data: ORG, error: null } });
  assert.equal(await api.createOrganization({ name: 'Acme', plan: 'basic', status: 'trial', endsAt: '2026-12-01T00:00:00Z' }), ORG);
  await api.createOrganization({ name: 'Bare', plan: 'basic', status: 'active' });
  assert.deepEqual(rpcCalls.map((c) => ({ fn: c.fn, args: { p_ends_at: null, ...(c.args as object) } })), [
    { fn: 'platform_create_organization', args: { p_ends_at: '2026-12-01T00:00:00Z', p_name: 'Acme', p_plan: 'basic', p_status: 'trial' } },
    { fn: 'platform_create_organization', args: { p_ends_at: null, p_name: 'Bare', p_plan: 'basic', p_status: 'active' } },
  ]);
});

test('updateSubscription passes the organization, the action and the arguments unchanged', async () => {
  const { api, rpcCalls } = await setup();
  await api.updateSubscription(ORG, 'override', { max_users: null, notes: 'agreed by phone' });
  await api.updateSubscription(ORG, 'suspend');
  assert.deepEqual(rpcCalls.map((c) => ({ fn: c.fn, args: { p_args: {}, ...(c.args as object) } })), [
    { fn: 'platform_update_subscription', args: { p_args: { max_users: null, notes: 'agreed by phone' }, p_org: ORG, p_action: 'override' } },
    { fn: 'platform_update_subscription', args: { p_args: {}, p_org: ORG, p_action: 'suspend' } },
  ]);
});

test('a refusal by the database rejects every call with the server message, and a list is never returned empty instead', async () => {
  const { api } = await setup({ rpc: DENIED, table: DENIED });
  const calls = [
    () => api.listOrganizations(), () => api.listMembers(ORG), () => api.listPlans(), () => api.listAudit(),
    () => api.createOrganization({ name: 'Acme', plan: 'basic', status: 'trial' }), () => api.updateSubscription(ORG, 'extend', {}),
  ];
  for (const call of calls) await assert.rejects(call(), /Platform administrators only\./);
});

test('addFirstAdmin posts the person to saas-members with the configured administrator role and the session token', async () => {
  const { api, requests } = await setup({ status: 201, body: { id: USER, outcome: 'created' } });
  const person = { email: 'a@example.com', name: 'A', password: 'long-enough-1' };
  assert.deepEqual(await api.addFirstAdmin(ORG, person), { id: USER, outcome: 'created' });
  assert.equal(requests.length, 1);
  const [r] = requests;
  assert.equal(r.method, 'POST');
  assert.equal(r.url, `${FUNCTIONS_URL}/saas-members`);
  assert.equal(r.headers.get('authorization'), 'Bearer token-1');
  assert.equal(r.headers.get('apikey'), 'anon-key');
  assert.deepEqual(r.body, { org_id: ORG, ...person, role: 'app-admin-role' });
});

test('addFirstAdmin rejects a non-2xx answer with the function sentence and the status', async () => {
  for (const [status, error] of [[402, 'The subscription does not allow changes'], [409, 'The user limit is reached']] as const) {
    const { api } = await setup({ status, body: { error } });
    await assert.rejects(api.addFirstAdmin(ORG, { email: 'a@example.com', name: 'A', password: 'long-enough-1' }),
      (e: Error & { status?: number }) => e instanceof Error && e.message === error && e.status === status);
  }
});

// ---------------------------------------------------------------------------
// D-1: the Super Administrator grant (criteria 1 and 16). Written before the
// methods existed, from the task's interface:
//   superAdmins(orgId)                   -> platform_super_admins(p_org), a set of user ids
//   setSuperAdmin(orgId, userId, value)  -> platform_set_super_admin(p_org, p_user, p_super)
// The database decides who may call and who may be given the grant
// (supabase/tests/sql/62_super_admins.sql); here: the right function, the right
// arguments, and a refusal that is never swallowed.
// Assumed: a function returning `setof uuid` answers with a JSON array of strings.
// ---------------------------------------------------------------------------

const OTHER = 'cccccccc-0000-0000-0000-000000000003';
const NOT_ADMIN = { data: null, error: { code: '22023', message: 'Only an active Administrator can be made a Super Administrator.' } };

test('superAdmins asks platform_super_admins for the organization given and returns the user ids', async () => {
  const { api, rpcCalls, queries, requests } = await setup({ rpc: { data: [USER, OTHER], error: null } });
  assert.deepEqual(await api.superAdmins(ORG), [USER, OTHER]);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_super_admins', args: { p_org: ORG } }]);
  assert.deepEqual(queries, [], 'through the function, not the super_admins table');
  assert.deepEqual(requests, [], 'and not through an Edge Function');
});

test('superAdmins of an organization without any is an empty list, for an empty answer and for none', async () => {
  for (const data of [[], null]) assert.deepEqual(await (await setup({ rpc: { data, error: null } })).api.superAdmins(ORG), []);
});

test('superAdmins asks about the organization it is given each time, never a remembered one', async () => {
  const { api, rpcCalls } = await setup({ rpc: { data: [], error: null } });
  await api.superAdmins(ORG);
  await api.superAdmins(OTHER);
  assert.deepEqual(rpcCalls.map((c) => c.args), [{ p_org: ORG }, { p_org: OTHER }]);
});

test('setSuperAdmin gives the grant: platform_set_super_admin with the organization, the user and p_super true', async () => {
  const { api, rpcCalls, queries, requests } = await setup();
  await api.setSuperAdmin(ORG, USER, true);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_set_super_admin', args: { p_org: ORG, p_user: USER, p_super: true } }]);
  assert.deepEqual(queries, [], 'never a write to the super_admins table');
  assert.deepEqual(requests, []);
});

test('setSuperAdmin takes the grant away: p_super is sent as false, not left out', async () => {
  const { api, rpcCalls } = await setup();
  await api.setSuperAdmin(ORG, USER, false);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_set_super_admin', args: { p_org: ORG, p_user: USER, p_super: false } }]);
  assert.equal((rpcCalls[0].args as { p_super: unknown }).p_super, false);
});

test('setSuperAdmin does not swap the organization and the user, and makes one call per change', async () => {
  const { api, rpcCalls } = await setup();
  await api.setSuperAdmin(OTHER, USER, true);
  await api.setSuperAdmin(ORG, OTHER, false);
  assert.deepEqual(rpcCalls, [
    { fn: 'platform_set_super_admin', args: { p_org: OTHER, p_user: USER, p_super: true } },
    { fn: 'platform_set_super_admin', args: { p_org: ORG, p_user: OTHER, p_super: false } },
  ]);
});

test('someone who is not a platform administrator is refused by both: the server message, never an empty list or a silent success', async () => {
  const { api } = await setup({ rpc: DENIED, table: DENIED });
  await assert.rejects(api.superAdmins(ORG), /Platform administrators only\./);
  await assert.rejects(api.setSuperAdmin(ORG, USER, true), /Platform administrators only\./);
  await assert.rejects(api.setSuperAdmin(ORG, USER, false), /Platform administrators only\./);
});

test('setSuperAdmin for someone who is not an active Administrator rejects with the sentence the database gave', async () => {
  const { api, rpcCalls } = await setup({ rpc: NOT_ADMIN });
  await assert.rejects(api.setSuperAdmin(ORG, USER, true),
    (e: Error) => e instanceof Error && e.message === 'Only an active Administrator can be made a Super Administrator.');
  assert.equal(rpcCalls.length, 1, 'asked once, not tried again');
});

test('without a connection superAdmins and setSuperAdmin reject', async () => {
  const { api, rpcCalls } = await setup({ client: false });
  await assert.rejects(api.superAdmins(ORG));
  await assert.rejects(api.setSuperAdmin(ORG, USER, true));
  assert.deepEqual(rpcCalls, []);
});

// ---- D-2: deleting an organization from the console ----

const FOUNDING_REFUSED = { data: null, error: { code: '22023', message: 'The founding organization cannot be deleted.' } };
const GONE = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.is_platform_super_admin' } };

test('isPlatformSuperAdmin is the answer of is_platform_super_admin(): only true is a yes', async () => {
  const yes = await setup({ rpc: { data: true, error: null } });
  assert.equal(await yes.api.isPlatformSuperAdmin(), true);
  assert.deepEqual(yes.rpcCalls.map((c) => c.fn), ['is_platform_super_admin'], 'its own question, not is_platform_admin');
  assert.deepEqual(yes.queries, [], 'not read from the platform_admins table');
  for (const data of [false, null, undefined, 'true', 1, {}, [true]]) {
    assert.equal(await (await setup({ rpc: { data, error: null } })).api.isPlatformSuperAdmin(), false, JSON.stringify(data));
  }
});

test('isPlatformSuperAdmin rejects on an error, on a missing migration and without a connection: never a yes', async () => {
  await assert.rejects((await setup({ rpc: { data: true, error: { code: 'XX000', message: 'boom' } } })).api.isPlatformSuperAdmin(), /boom/);
  await assert.rejects((await setup({ rpc: GONE })).api.isPlatformSuperAdmin(), /Could not find the function/);
  await assert.rejects((await setup({ client: false })).api.isPlatformSuperAdmin(), /Not connected/);
});

test('deleteOrganization calls platform_delete_organization once with the organization and the reason, and touches no table', async () => {
  const { api, rpcCalls, queries, requests } = await setup();
  assert.equal(await api.deleteOrganization(ORG, 'Asked by the customer'), undefined);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_delete_organization', args: { p_org: ORG, p_reason: 'Asked by the customer' } }]);
  assert.deepEqual(queries, []);
  assert.deepEqual(requests, []);
});

test('restoreOrganization calls platform_restore_organization once with the organization alone, and touches no table', async () => {
  const { api, rpcCalls, queries, requests } = await setup();
  assert.equal(await api.restoreOrganization(ORG), undefined);
  assert.deepEqual(rpcCalls, [{ fn: 'platform_restore_organization', args: { p_org: ORG } }]);
  assert.deepEqual(queries, []);
  assert.deepEqual(requests, []);
});

test('deleteOrganization and restoreOrganization act on the organization they are given each time, never a remembered one', async () => {
  const { api, rpcCalls } = await setup();
  await api.deleteOrganization(ORG, 'first');
  await api.deleteOrganization(OTHER, 'second');
  await api.restoreOrganization(ORG);
  await api.restoreOrganization(OTHER);
  assert.deepEqual(rpcCalls.map((c) => c.args), [{ p_org: ORG, p_reason: 'first' }, { p_org: OTHER, p_reason: 'second' }, { p_org: ORG }, { p_org: OTHER }]);
});

test('listDeletedOrganizations returns the rows of platform_deleted_organizations() in camelCase, in the order given, null where the account is gone', async () => {
  const rows = [
    { org_id: ORG, deleted_at: '2026-12-15T10:00:00+00:00', deleted_by_email: 'p@example.com', reason: 'Asked by the customer' },
    { org_id: OTHER, deleted_at: '2026-12-14T10:00:00+00:00', deleted_by_email: null, reason: 'Duplicate' },
  ];
  const { api, rpcCalls, queries } = await setup({ rpc: { data: rows, error: null } });
  assert.deepEqual(await api.listDeletedOrganizations(), [
    { orgId: ORG, deletedAt: '2026-12-15T10:00:00+00:00', deletedByEmail: 'p@example.com', reason: 'Asked by the customer' },
    { orgId: OTHER, deletedAt: '2026-12-14T10:00:00+00:00', deletedByEmail: null, reason: 'Duplicate' },
  ]);
  assert.deepEqual(rpcCalls.map((c) => c.fn), ['platform_deleted_organizations']);
  assert.deepEqual(queries, [], 'through the function, not the organization_deletions table');
});

test('listDeletedOrganizations is an empty list when nothing is deleted, for an empty answer and for none', async () => {
  for (const data of [[], null]) assert.deepEqual(await (await setup({ rpc: { data, error: null } })).api.listDeletedOrganizations(), []);
});

test('a platform administrator without the super level is refused by delete and restore with the server sentence and its code, asked once', async () => {
  for (const call of [(a: Api) => a.deleteOrganization(ORG, 'reason'), (a: Api) => a.restoreOrganization(ORG), (a: Api) => a.listDeletedOrganizations()]) {
    const { api, rpcCalls } = await setup({ rpc: DENIED });
    await assert.rejects(call(api), (e: Error & { code?: string }) => e instanceof Error && e.message === 'Platform administrators only.' && e.code === '42501');
    assert.equal(rpcCalls.length, 1);
  }
});

test('deleteOrganization rejects with the sentence the database gave for a refused organization', async () => {
  const { api } = await setup({ rpc: FOUNDING_REFUSED });
  await assert.rejects(api.deleteOrganization(ORG, 'reason'), /^Error: The founding organization cannot be deleted\.$/);
});

test('without a connection deleteOrganization, restoreOrganization and listDeletedOrganizations reject', async () => {
  const { api, rpcCalls } = await setup({ client: false });
  await assert.rejects(api.deleteOrganization(ORG, 'reason'), /Not connected/);
  await assert.rejects(api.restoreOrganization(ORG), /Not connected/);
  await assert.rejects(api.listDeletedOrganizations(), /Not connected/);
  assert.deepEqual(rpcCalls, []);
});
