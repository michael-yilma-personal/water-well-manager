-- Task D-2: deleting an organization from the platform console
-- (docs/saas/IMPLEMENTATION_STATUS.md, "Deleting a company from the console").
-- Check names carry [D-2 cN] for acceptance criterion N. Written from the
-- criteria, before the migration existed.
--
--   padmin    a platform administrator WITHOUT the super level
--   sadmin, sadmin2   super platform administrators, members of nothing
--   smember   a super platform administrator who is also a Driller of A
--   a_admin   Administrator of A and its Super Administrator (task D-1)
--
-- ASSUMED, where the criteria are silent:
--   * The reason is stored trimmed ("1 to 500 characters after trimming").
--     White space is what the console's trim() removes: were the two to
--     disagree, the dialog would offer a button the server refuses, or the
--     server would store a reason nobody can see.
--   * A null organization does not exist, and a null reason is a blank one.
--   * The service role is one of "everyone else" for the three functions: it
--     is refused with 42501 like any caller who is not a platform
--     administrator. On the table it is not "anyone through the API": the rule
--     of Phase 1 (criterion 25, 15_privileges.sql) is that it holds ALL on
--     every table in public, and that is left standing. No Edge Function may
--     hand the reason on; there is none that reads the table.
--   * A signed-out client asking is_platform_super_admin() is told false or
--     refused; both are "not true".
--   * Which refusal a member of a deleted organization meets per statement:
--     what a suspended organization's member meets today. An upload raises
--     SS002; a change of a row they can no longer read changes nothing.
--   * accept_membership() during the deletion may work or be refused; either
--     way it gives no access.
--   * The account of whoever deleted the organization can be deleted; the
--     organization stays deleted and the list shows no email (the interface
--     types it as "string or null").
--   * The service key can write platform_admins today (saas_core grants it
--     everything there, pinned by 15_privileges.sql), so also is_super. That is
--     not asserted either way; see the report of the task.
-- plan: 401
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql
\ir inc/company.sql

create function t.f() returns uuid language sql stable security definer as $$ select public.founding_org_id() $$;
create table t.before_super as select count(*) as n from public.platform_admins;

select t.did(format('[D-2 setup] %s is given the super level in the database, as the owner does', a), null,
  format('select t.platform_admin(%L, true)', a), 1)
from unnest(array['sadmin', 'sadmin2', 'smember']) a order by a;
insert into public.memberships (org_id, user_id, role, status) select t.a(), id, 'Driller', 'active' from auth.users where id = t.uid('smember');
select t.did('[D-2 setup] the Administrator of A is its Super Administrator (D-1)', 'padmin', t.give(t.a(), 'a_admin'), 1);
insert into t.names values (t.a(), 'A'), (t.b(), 'B'), (t.f(), 'founding'), (t.uid('padmin'), 'padmin'),
  (t.uid('sadmin'), 'sadmin'), (t.uid('sadmin2'), 'sadmin2'), (t.uid('smember'), 'smember');

-- Photos: of two members of A, of the member of both, and in B.
create function t.photo(org uuid, actor text) returns text language sql immutable as $$
  select org || '/' || t.uid(actor) || '/d2.jpg' $$;
insert into storage.objects (bucket_id, name, owner)
  select 'drilling-photos', t.photo(org, actor), t.uid(actor)
  from (values (t.a(), 'a_driller'), (t.a(), 'a_super'), (t.a(), 'dual'), (t.b(), 'dual'), (t.b(), 'b_driller')) v(org, actor);

-- Who tries, and who may not.
create table t.others (actor text primary key, what text);
insert into t.others values
  ('padmin',    'a platform administrator without the super level'),
  ('a_admin',   'the organization''s Super Administrator'),
  ('b_admin',   'an Administrator of another organization'),
  ('a_super',   'a Supervisor of the organization'),
  ('a_driller', 'a Driller of the organization'),
  ('a_exadmin', 'a deactivated Administrator of the organization'),
  ('stranger',  'an account without a membership'),
  ('service',   'the service role');
grant select on t.others, t.names, t.before_super to public;

-- ---------------------------------------------------------------------------
-- The interface
-- ---------------------------------------------------------------------------

select t.ok('[D-2 c1] platform_admins.is_super is boolean, not null, default false',
  $$ select exists (select 1 from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
       where a.attrelid = 'public.platform_admins'::regclass and a.attname = 'is_super' and a.atttypid = 'boolean'::regtype
         and a.attnotnull and pg_get_expr(d.adbin, d.adrelid) = 'false') $$);
select t.ok('[D-2] organization_deletions is (org_id uuid primary key, deleted_at timestamptz, deleted_by uuid, reason text), with row level security',
  $$ select (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) from pg_attribute a
             where a.attrelid = 'public.organization_deletions'::regclass and a.attnum > 0 and not a.attisdropped)
            = 'org_id uuid, deleted_at timestamp with time zone, deleted_by uuid, reason text'
        and (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.organization_deletions'::regclass and contype = 'p') = 'PRIMARY KEY (org_id)'
        and (select relrowsecurity from pg_class where oid = 'public.organization_deletions'::regclass) $$);
select t.ok(format('[D-2] %s returns %s, has a fixed search_path if it runs with its owner''s rights%s', fn, ret, case when fn like 'platform%' then ', and a signed-out client cannot call it' end),
  format($$ select pg_get_function_result(p.oid) = %L and (not p.prosecdef or exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%%'))
               and has_function_privilege('authenticated', p.oid, 'execute') and (p.proname = 'is_platform_super_admin' or not has_function_privilege('anon', p.oid, 'execute'))
            from pg_proc p where p.oid = %L::regprocedure $$, ret, 'public.' || fn))
from (values ('is_platform_super_admin()', 'boolean'), ('platform_delete_organization(uuid,text)', 'void'),
             ('platform_restore_organization(uuid)', 'void'),
             ('platform_deleted_organizations()', 'TABLE(org_id uuid, deleted_at timestamp with time zone, deleted_by_email text, reason text)')) v(fn, ret)
order by fn;

-- ---------------------------------------------------------------------------
-- Criterion 1: the super level
-- ---------------------------------------------------------------------------

select t.ok(format('[D-2 c1] is_platform_super_admin() is true for %s', what), actor, 'select public.is_platform_super_admin() is true')
from (values ('sadmin', 'a platform administrator whose is_super is true'), ('smember', 'one who is also a member of an organization')) v(actor, what) order by actor;
select t.ok(format('[D-2 c1] ... and false, not null, for %s', what), actor, 'select public.is_platform_super_admin() is false')
from t.others where actor <> 'service' order by actor;
select t.seq(format('[D-2 c1] ... and never true for %s', what), array[actor], array[$$ do $d$ begin
    if public.is_platform_super_admin() then raise exception 'it says true'; end if; end $d$ $$], 'select to_regprocedure(''public.is_platform_super_admin()'') is not null', array['42501'])
from (values ('anon', 'a signed-out client'), ('service', 'the service role')) v(actor, what) order by actor;
select t.ok('[D-2 c1] every platform administrator that existed before starts without it, and so does one added without naming it',
  $$ select (select n >= 1 from t.before_super)
        and not exists (select 1 from public.platform_admins where is_super and user_id not in (t.uid('sadmin'), t.uid('sadmin2'), t.uid('smember'))) $$);
select t.seq('[D-2 c1] taken away in the database, it ends at once, and with it both rights', array[null, 'sadmin'],
  array[format('update public.platform_admins set is_super = false where user_id = %L', t.uid('sadmin')), t.must('not public.is_platform_super_admin() and public.is_platform_admin()')], 'select true');
select t.seq_throws(format('[D-2 c1][c3] ... %s is refused from then on: 42501', what), array[null, null, 'sadmin'],
  array[t.must('true'), format(how, t.uid('sadmin')), t.kill(t.a())], '42501')
from (values ('someone whose super level was taken away', 'update public.platform_admins set is_super = false where user_id = %L'),
             ('someone who is no longer a platform administrator', 'delete from public.platform_admins where user_id = %L')) v(what, how) order by what;

create table t.forgers (actor text primary key, what text);
insert into t.forgers select * from t.others where actor in ('padmin', 'a_admin', 'a_driller', 'stranger');
insert into t.forgers values ('anon', 'a signed-out client'), ('sadmin', 'a super platform administrator');
grant select on t.forgers to public;
select t.throws(format('[D-2 c1] %s cannot %s through the API: 42501', f.what, w.what), f.actor, format(w.q, t.uid(f.actor)), '42501')
from t.forgers f cross join (values
  ('give themselves the super level',        'update public.platform_admins set is_super = true where user_id = %L'),
  ('give everyone the super level',          'update public.platform_admins set is_super = true'),
  ('take the super level from the others',   'update public.platform_admins set is_super = false where user_id <> %L'),
  ('insert a super platform administrator',  'insert into public.platform_admins (user_id, is_super) values (%L, true) on conflict (user_id) do update set is_super = true')) w(what, q)
order by f.actor, w.what;

-- ---------------------------------------------------------------------------
-- Criterion 3: who is refused
-- ---------------------------------------------------------------------------

select t.throws(format('[D-2 c3] %s cannot delete %s: 42501', o.what, c.what), o.actor, t.kill(c.org, c.reason), '42501')
from t.others o cross join (values
  ('the organization', t.a(), 'x'), ('the founding organization', t.f(), 'x'), ('an organization that does not exist (42501 comes first)', t.uid('nowhere'), 'x'),
  ('with a blank reason (42501 comes first)', t.a(), '   '), ('with too long a reason (42501 comes first)', t.a(), repeat('r', 501))) c(what, org, reason)
order by o.actor, c.what;
select t.throws(format('[D-2 c3] %s cannot restore %s: 42501', o.what, c.what), o.actor, t.unkill(c.org), '42501')
from t.others o cross join (values ('an organization that is not deleted', t.a()), ('one that does not exist (42501 comes first)', t.uid('nowhere'))) c(what, org)
order by o.actor, c.what;
select t.seq_throws(format('[D-2 c3] %s cannot restore a deleted organization: 42501', what), array['sadmin', actor], array[t.kill(t.a()), t.unkill(t.a())], '42501')
from t.others order by actor;
select t.throws(format('[D-2 c3] a signed-out client cannot call %s: 42501', q), 'anon', q, '42501')
from (values (t.kill(t.a())), (t.unkill(t.a())), ('select * from public.platform_deleted_organizations()')) v(q) order by q;
select t.ok('[D-2 c3] the refusal says the same for an organization that exists and one that does not',
  $$ select count(distinct m) = 1 and min(m) !~* 'does not exist|no such'
     from (select lower((t._try('a_admin', t.kill(o), false)).msg) as m from unnest(array[t.a(), t.b(), t.uid('nowhere')]) o) x $$);
select t.throws(format('[D-2 c3] a super platform administrator cannot delete %s: 22023', what), 'sadmin', t.kill(org, reason), '22023')
from (values ('an organization that does not exist', t.uid('nowhere'), 'x'), ('a null organization', null, 'x'),
             ('with an empty reason', t.a(), ''), ('with a reason of spaces', t.a(), '     '), ('with no reason (null)', t.a(), null),
             ('with a reason of 501 characters', t.a(), repeat('r', 501)), ('with a reason of 501 characters between spaces', t.a(), '  ' || repeat('r', 501) || '  '),
             ('the founding organization', t.f(), 'x')) v(what, org, reason) order by what;
select t.throws('[D-2 c3] a super platform administrator cannot restore an organization that does not exist: 22023', 'sadmin', t.unkill(t.uid('nowhere')), '22023');
select t.seq('[D-2 c3] after the refused deletion the founding organization is as it was', array[null, 'sadmin'],
  array[t.keep_world('w'), t.attempt('perform public.platform_delete_organization(public.founding_org_id(), ''x'')')],
  $$ select case when t.deletion(t.f()) <> 'not deleted' then t.deletion(t.f()) when public.org_access(t.f()) <> 'full' then public.org_access(t.f()) when t.trail() <> '' then t.trail() else t.world_is('w') end $$);
select t.rows(format('[D-2 c3] %s is answered by platform_deleted_organizations(): nothing is deleted yet', what), actor, 'select * from public.platform_deleted_organizations()', 0)
from (values ('sadmin', 'a super platform administrator'), ('padmin', 'one without the super level')) v(actor, what) order by actor;
select t.throws(format('[D-2 c3][c6] %s is refused by platform_deleted_organizations(): 42501', what), actor, 'select * from public.platform_deleted_organizations()', '42501')
from t.others where actor <> 'padmin' order by actor;

-- ---------------------------------------------------------------------------
-- Criterion 2: delete
-- ---------------------------------------------------------------------------

select t.seq('[D-2 c2] deleting marks the organization with who, when and why (trimmed), and changes no other row anywhere', array[null, 'sadmin'],
  array[t.keep_world('w'), t.kill(t.a(), '   Contract ended   ')],
  format($$ select case when t.deletion(t.a()) <> %L then t.deletion(t.a()) when t.deletion(t.b()) <> 'not deleted' then 'B: ' || t.deletion(t.b()) else t.world_is('w') end $$,
         format('%s/%s/Contract ended', t.uid('sadmin'), now())));
select t.seq(format('[D-2 c2] a reason of %s is accepted and stored whole', what), array['sadmin'], array[t.kill(t.a(), reason)],
  format($$ select reason = %L from public.organization_deletions where org_id = %L $$, btrim(reason), t.a()))
from (values ('1 character', 'x'), ('500 characters', repeat('r', 500)), ('500 characters between spaces', ' ' || repeat('r', 500) || ' '),
             ('500 characters that are not ASCII', repeat('é', 500)), ('quotes and markup', '<b>O''Neil</b>; drop table x; --')) v(what, reason) order by what;
select t.seq(format('[D-2 c2][c6] deleting one that is already deleted (%s) is not an error, keeps who, when and why, and writes no second audit row', what),
  array['sadmin', null, null, actor],
  array[t.kill(t.a()), format('update public.organization_deletions set deleted_at = ''2026-12-01 10:00:00+00'' where org_id = %L', t.a()), t.keep_world('w'), t.kill(t.a(), 'Something else')],
  format($$ select case when t.deletion(t.a()) <> %L then t.deletion(t.a()) when t.trail() <> 'delete A by sadmin' then t.trail() else t.world_is('w') end $$,
         format('%s/%s/Contract ended', t.uid('sadmin'), '2026-12-01 10:00:00+00'::timestamptz)))
from (values ('sadmin', 'by the same person'), ('sadmin2', 'by another')) v(actor, what) order by actor;
-- Validation: every character JavaScript's trim() removes (ECMAScript white
-- space and line terminators).
create table t.blanks as select cp, chr(cp) as ch from unnest(array[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196,
  8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279]) cp;
select t.throws('[D-2 c3] a reason of nothing but white space of any kind is blank: 22023', 'sadmin', t.kill(t.a(), (select string_agg(ch, '' order by cp) from t.blanks)), '22023');
select t.seq('[D-2 c2] 500 characters between white space of any kind are accepted, and stored without it', array['sadmin'],
  array[t.kill(t.a(), (select string_agg(ch, '' order by cp) from t.blanks) || repeat('r', 500) || (select string_agg(ch, '' order by cp desc) from t.blanks))],
  $$ select reason = repeat('r', 500) from public.organization_deletions where org_id = t.a() $$);
select t.seq('[D-2 c2] white space inside a reason is kept', array['sadmin'], array[t.kill(t.a(), E' two\n\tlines ')],
  $$ select reason = E'two\n\tlines' from public.organization_deletions where org_id = t.a() $$);
select t.seq('[D-2 c2] an organization without a subscription can be deleted, and restored', array[null, 'sadmin', 'sadmin', 'sadmin'],
  array[format('delete from public.subscriptions where org_id = %L', t.b()), t.kill(t.b()), t.must(format('exists (select 1 from public.platform_deleted_organizations() where org_id = %L)', t.b())), t.unkill(t.b())],
  $$ select t.deletion(t.b()) = 'not deleted' and public.org_access(t.b()) = 'none' $$);
select t.seq(format('[D-2 c3] platform_deleted_organizations() gives %s every deleted organization with when, the email of who, and why', what), array['sadmin', 'sadmin2', actor],
  array[t.kill(t.a()), t.kill(t.b(), 'Duplicate'), t.must(format($$ (select count(*) = 2
     and bool_or(org_id = %L and deleted_at = now() and deleted_by_email = 'sadmin@db-test.invalid' and reason = 'Contract ended')
     and bool_or(org_id = %L and deleted_at = now() and deleted_by_email = 'sadmin2@db-test.invalid' and reason = 'Duplicate')
     from public.platform_deleted_organizations()) $$, t.a(), t.b()))], 'select true')
from (values ('sadmin', 'a super platform administrator'), ('padmin', 'a platform administrator without the super level')) v(actor, what) order by actor;
select t.seq('[D-2 c2] the account that deleted the organization can itself be deleted: the organization stays deleted, with when and why and no email', array['sadmin', null, 'sadmin2'],
  array[t.kill(t.a()), format('delete from auth.users where id = %L', t.uid('sadmin')),
        t.must($$ (select count(*) = 1 and bool_and(deleted_by_email is null and deleted_at = now() and reason = 'Contract ended') from public.platform_deleted_organizations()) $$)],
  $$ select public.org_access(t.a()) = 'none' $$);

-- ---------------------------------------------------------------------------
-- Criterion 4: locked out
-- ---------------------------------------------------------------------------

select t.seq(format('[D-2 c4] org_access() of a deleted organization is none when its subscription is %s', st), array[null, 'sadmin'],
  array[format('select t.state(%L)', st), t.kill(t.a())], $$ select public.org_access(t.a()) = 'none' $$)
from t.states order by st;
select t.seq(format('[D-2 c4] ... also when the subscription becomes %s after the deletion', st), array['sadmin', null],
  array[t.kill(t.a()), format('select t.state(%L)', st)], $$ select public.org_access(t.a()) = 'none' $$)
from t.states order by st;
select t.seq(format('[D-2 c4] ... also after the platform action %s from %s', act, st), array[null, 'sadmin', 'padmin'],
  array[format('select t.state(%L)', st), t.kill(t.a()), format('select public.platform_update_subscription(%L, %L, %L)', t.a(), act, args)],
  $$ select public.org_access(t.a()) = 'none' and t.deletion(t.a()) <> 'not deleted' $$)
from (values ('reactivate', '{"ends_at": null}'), ('activate', '{"ends_at": null}'), ('start_trial', '{}'),
             ('extend', '{"ends_at": "2099-01-01T00:00:00Z"}')) v(act, args) cross join (values ('active'), ('suspended'), ('expired')) s(st) order by act, st;
select t.seq(format('[D-2 c4] org_access() of an organization that is not deleted is %s when its subscription is %s, as before, while another is deleted', want, s.st),
  array[null, 'sadmin'], array[format('select t.state(%L)', s.st), t.kill(t.b())], format('select public.org_access(t.a()) = %L', want))
from t.states s join (values ('trial', 'full'), ('active', 'full'), ('grace', 'full'), ('expired', 'read_only'), ('suspended', 'none'), ('canceled', 'none')) w(st, want) using (st) order by s.st;
select t.ok('[D-2 c4] ... and none, not null, for an organization that does not exist and for null, as before',
  $$ select public.org_access(t.uid('nowhere')) = 'none' and public.org_access(null) = 'none' $$);
select t.seq(format('[D-2 c4] %s asking for the access level of the deleted organization is told none', what), array['sadmin', actor],
  array[t.kill(t.a()), t.must(format('public.org_access(%L) = ''none''', t.a()))], 'select true')
from (values ('a_admin', 'its Administrator'), ('a_driller', 'its Driller'), ('service', 'the member function (service role), which refuses to manage members unless it is full')) v(actor, what) order by actor;
select t.seq('[D-2 c4] my_organizations() tells a member of both: none for the deleted one, full for the other', array['sadmin', 'dual'],
  array[t.kill(t.a()), t.must(format('(select count(*) filter (where (to_jsonb(m) ->> ''access'') = ''none'' and to_jsonb(m)::text like ''%%'' || %L || ''%%'') = 1
     and count(*) filter (where (to_jsonb(m) ->> ''access'') = ''full'' and to_jsonb(m)::text like ''%%'' || %L || ''%%'') = 1 from public.my_organizations() m)', t.a(), t.b()))], 'select true');

-- Reads, each role and each table.
-- `tag` is the fixture set the actor authored in A (smember authored none).
create table t.cast_a (actor text primary key, tag text, what text);
insert into t.cast_a values ('a_driller', 'a_driller', 'a Driller'), ('a_logger', 'a_logger', 'a Data Logger'), ('a_super', 'a_super', 'a Supervisor'),
  ('a_admin', 'a_admin', 'the Super Administrator'), ('dual', 'dual_a', 'a Driller who is also in another organization'),
  ('smember', null, 'a Driller who is also a super platform administrator');
grant select on t.cast_a to public;
select t.ok(format('[D-2 c4] precondition: before the deletion %s of the organization reads its records', what), actor,
  format('select (select count(*) from public.boreholes where org_id = %1$L) > 0 and (select count(*) from public.shift_logs where org_id = %1$L) > 0', t.a()))
from t.cast_a where actor <> 'smember' order by actor;
select t.seq(format('[D-2 c4] %s of a deleted organization reads none of its %s, by list or by id', what, tbl), array['sadmin', actor],
  array[t.kill(t.a()), t.must(format('not exists (select 1 from public.%1$I where org_id = %2$L) and not exists (select 1 from public.%1$I where id in (%3$L, %4$L))',
                                     tbl, t.a(), t.rid(tbl, tag), t.rid(tbl, 'a_driller')))], 'select true')
from t.cast_a cross join t.tables order by actor, tbl;
select t.seq(format('[D-2 c4] a super platform administrator still reads no %s, before and after deleting', tbl), array['sadmin', 'sadmin', 'sadmin'],
  array[t.must(format('not exists (select 1 from public.%I)', tbl)), t.kill(t.a()), t.must(format('not exists (select 1 from public.%I)', tbl))], 'select true')
from t.tables order by tbl;

-- Writes. SS002 is what makes a phone keep its unsent work.
select t.seq_throws(format('[D-2 c4] %s uploading to %s of a deleted organization gets SS002, so a phone holds it', what, tbl), array['sadmin', actor],
  array[t.kill(t.a()), t.ins(tbl, t.uid('new ' || tbl), t.rid('boreholes', tag), t.uid(actor), t.a())], 'SS002')
from t.cast_a cross join t.tables where actor <> 'smember' order by actor, tbl;
select t.seq_throws('[D-2 c4] ... also a super platform administrator who is a member: SS002', array['sadmin', 'smember'],
  array[t.kill(t.a()), t.ins('boreholes', t.uid('new hole'), null, t.uid('smember'), t.a())], 'SS002');
select t.seq_throws(format('[D-2 c4] ... an installed build, which names no organization: SS002 (%s)', tbl), array['sadmin', 'a_driller'],
  array[t.kill(t.a()), t.ins(tbl, t.uid('new ' || tbl), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))], 'SS002')
from t.tables order by tbl;
select t.seq_throws(format('[D-2 c4] ... sending again a %s that the server already has: SS002', tbl), array['sadmin', 'a_driller'],
  array[t.kill(t.a()), t.ins(tbl, t.rid(tbl, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')) || format(' on conflict (id) do update set %I = ''resent''', col)], 'SS002')
from t.tables order by tbl;
select t.seq(format('[D-2 c4] %s of a deleted organization changes nothing by %s (%s)', a.what, w.what, tbl), array['sadmin', null, a.actor],
  array[t.kill(t.a()), t.keep_world('w'), format('update public.%I set %s where org_id = %L', tbl, w.s, t.a())],
  $$ select t.world_is('w') $$, array['42501', 'SS002'])
from t.cast_a a cross join t.tables cross join (values ('soft-deleting its records', 'deleted_at = now()'), ('moving its records to another organization', format('org_id = %L', t.b()))) w(what, s)
order by a.actor, w.what, tbl;
select t.seq('[D-2 c4] a Supervisor''s correction of a pipe record of a deleted organization changes nothing', array['sadmin', null, 'a_super'],
  array[t.kill(t.a()), t.keep_world('w'), format('update public.pipe_records set formation = ''Dolerite'' where id = %L', t.rid('pipe_records', 'a_driller'))],
  $$ select t.world_is('w') $$, array['42501', 'SS002']);
select t.seq_throws(format('[D-2 c4] nobody removes a row of a deleted organization''s %s: 42501', tbl), array['sadmin', 'a_admin'],
  array[t.kill(t.a()), format('delete from public.%I where org_id = %L', tbl, t.a())], '42501') from t.tables order by tbl;

-- The office functions of task D-1.
select t.seq_throws(format('[D-2 c4] the Super Administrator cannot delete a %s of a deleted organization from the office: SS002', kind), array['sadmin', 'a_admin'],
  array[t.kill(t.a()), t.del(kind, 'a_driller')], 'SS002') from t.kinds order by kind;
select t.seq_throws(format('[D-2 c4] ... nor restore a %s that was deleted from the office before: SS002', kind), array['a_admin', 'sadmin', 'a_admin'],
  array[t.del(kind, 'a_driller'), t.kill(t.a()), t.res(kind, 'a_driller')], 'SS002') from t.kinds order by kind;

-- Memberships, while it is deleted.
select t.seq(format('[D-2 c4] %s during the deletion gives no access: no record read, none written', what), array['sadmin', who, 'a_invited', null, 'a_invited'],
  array[t.kill(t.a()), t.attempt(q), t.must('not exists (select 1 from public.boreholes) and not exists (select 1 from public.pipe_records)'), t.keep_world('w'),
        t.ins('boreholes', t.uid('new hole'), null, t.uid('a_invited'), t.a())],
  $$ select case when public.org_access(t.a()) <> 'none' then public.org_access(t.a()) else t.world_is('w') end $$, array['SS002', '42501'])
from (values ('accepting an invitation', 'a_invited', format('perform public.accept_membership(%L)', t.a())),
             ('a membership made active by the service role', 'service', format('update public.memberships set status = ''active'', role = ''Administrator'' where org_id = %L and user_id = %L', t.a(), t.uid('a_invited')))) v(what, who, q) order by what;

-- Photos.
select t.ok('[D-2 c4] precondition: before the deletion the author and the Administrator read the photo', format($$ select
  (t._try('a_driller', %1$L, false)).n = 1 and (t._try('a_admin', %1$L, false)).n = 1 $$, format('select 1 from storage.objects where name = %L', t.photo(t.a(), 'a_driller'))));
select t.seq(format('[D-2 c4] %s of a deleted organization reads none of its photos', what), array['sadmin', actor],
  array[t.kill(t.a()), t.must(format('not exists (select 1 from storage.objects where bucket_id = ''drilling-photos'' and name like %L)', t.a() || '/%'))], 'select true')
from t.cast_a order by actor;
select t.seq_throws(format('[D-2 c4] %s cannot add a photo to a deleted organization: 42501', what), array['sadmin', actor],
  array[t.kill(t.a()), format('insert into storage.objects (bucket_id, name, owner) values (''drilling-photos'', %L, %L)', t.a() || '/' || t.uid(actor) || '/new.jpg', t.uid(actor))], '42501')
from t.cast_a order by actor;
select t.seq(format('[D-2 c4] a photo of a deleted organization is not %s by its author', what), array['sadmin', null, 'a_driller'],
  array[t.kill(t.a()), t.keep_world('w'), format(q, t.photo(t.a(), 'a_driller'))], $$ select t.world_is('w') $$, array['42501'])
from (values ('removed', 'delete from storage.objects where name = %L'), ('renamed', 'update storage.objects set name = name || ''x'' where name = %L')) v(what, q) order by what;

-- Another organization keeps full use.
select t.seq(format('[D-2 c4] while A is deleted, %s reads all the %s of B they could, and uploads there', what, tbl), array['sadmin', actor, actor],
  array[t.kill(t.a()), t.must(format('(select count(*) from public.%I where org_id = %L) = %s', tbl, t.b(), n)),
        t.ins(tbl, t.uid('new ' || tbl), t.rid('boreholes', hole), t.uid(actor), t.b())], format('select exists (select 1 from public.%I where id = %L and org_id = %L)', tbl, t.uid('new ' || tbl), t.b()))
from (values ('dual', 'a member of both', 3, 'dual_b'), ('b_driller', 'a Driller of B', 1, 'b_driller')) v(actor, what, n, hole) cross join t.tables order by actor, tbl;
select t.seq('[D-2 c4] ... and the member of both reads and adds photos there', array['sadmin', 'dual', 'dual'],
  array[t.kill(t.a()), t.must(format('exists (select 1 from storage.objects where name = %L)', t.photo(t.b(), 'dual'))),
        format('insert into storage.objects (bucket_id, name, owner) values (''drilling-photos'', %L, %L)', t.b() || '/' || t.uid('dual') || '/new.jpg', t.uid('dual'))], 'select true');

-- ---------------------------------------------------------------------------
-- Criterion 5: restore
-- ---------------------------------------------------------------------------

select t.seq('[D-2 c5] restored (by another super platform administrator): nothing anywhere differs from before the deletion, and it is no longer listed', array[null, 'sadmin', 'sadmin2', 'sadmin2'],
  array[t.keep_world('w'), t.kill(t.a()), t.unkill(t.a()), t.must('not exists (select 1 from public.platform_deleted_organizations())')],
  $$ select case when t.deletion(t.a()) <> 'not deleted' then t.deletion(t.a()) when public.org_access(t.a()) <> 'full' then public.org_access(t.a()) else t.world_is('w') end $$);
select t.seq(format('[D-2 c5] restored with a subscription that is %s, the access is %s again', s.st, want), array[null, 'sadmin', 'sadmin'],
  array[format('select t.state(%L)', s.st), t.kill(t.a()), t.unkill(t.a())], format('select public.org_access(t.a()) = %L', want))
from t.states s join (values ('trial', 'full'), ('active', 'full'), ('grace', 'full'), ('expired', 'read_only'), ('suspended', 'none'), ('canceled', 'none')) w(st, want) using (st) order by s.st;
select t.seq('[D-2 c5] suspended while it was deleted, it is restored as suspended: none', array['sadmin', 'padmin', 'sadmin'],
  array[t.kill(t.a()), format('select public.platform_update_subscription(%L, ''suspend'')', t.a()), t.unkill(t.a())], $$ select public.org_access(t.a()) = 'none' and t.deletion(t.a()) = 'not deleted' $$);
select t.seq(format('[D-2 c5] restored, %s reads exactly the records they could read before', s.actor), array['sadmin', 'sadmin', s.actor],
  array[t.kill(t.a()), t.unkill(t.a()), t.must((select string_agg(format('(select count(*) from public.%I) = %s', tbl, s.n), ' and ') from t.tables))], 'select true')
from t.sees s where s.actor <> 'anon' order by s.actor;
select t.seq(format('[D-2 c5] restored, the %s a phone had held is accepted', tbl), array['sadmin', 'sadmin', 'a_driller'],
  array[t.kill(t.a()), t.unkill(t.a()), t.ins(tbl, t.uid('held ' || tbl), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), t.a())],
  format('select count(*) = 1 from public.%I where id = %L', tbl, t.uid('held ' || tbl))) from t.tables order by tbl;
select t.seq('[D-2 c5] restored, the photos are read again and the Super Administrator''s grant works again', array['sadmin', 'sadmin', 'a_admin', 'a_admin'],
  array[t.kill(t.a()), t.unkill(t.a()), t.must(format('exists (select 1 from storage.objects where name = %L)', t.photo(t.a(), 'a_driller'))), t.del('pipe_record', 'a_driller')],
  format('select deleted_by = %L from public.pipe_records where id = %L', t.uid('a_admin'), t.id('pipe_record', 'a_driller')));
select t.seq('[D-2 c5] restoring A does not restore B', array['sadmin', 'sadmin', 'sadmin'], array[t.kill(t.a()), t.kill(t.b()), t.unkill(t.a())],
  $$ select public.org_access(t.a()) = 'full' and public.org_access(t.b()) = 'none' and t.deletion(t.b()) <> 'not deleted' $$);
select t.seq(format('[D-2 c5][c6] restoring %s is not an error, changes nothing and writes no audit row', what), array[null, 'sadmin'],
  array[t.keep_world('w'), t.unkill(org)], $$ select case when t.trail() <> '' then t.trail() else t.world_is('w') end $$)
from (values ('an organization that is not deleted', t.a()), ('the founding organization, which never is', t.f())) v(what, org) order by what;
select t.seq('[D-2 c2][c5] restored and deleted again, it is deleted anew: by the second person, with the second reason', array['sadmin', 'sadmin', 'sadmin2'],
  array[t.kill(t.a()), t.unkill(t.a()), t.kill(t.a(), 'Second time')],
  format('select t.deletion(t.a()) = %L and public.org_access(t.a()) = ''none''', format('%s/%s/Second time', t.uid('sadmin2'), now())));

-- ---------------------------------------------------------------------------
-- Criterion 6: audit and privacy
-- ---------------------------------------------------------------------------

select t.seq('[D-2 c6] one audit row for each delete and restore that changed something, with the caller and the organization; none for a repeat', 
  array['sadmin', 'sadmin2', 'sadmin2', 'sadmin', 'sadmin', 'sadmin2'],
  array[t.kill(t.a()), t.kill(t.a()), t.unkill(t.a()), t.unkill(t.a()), t.kill(t.b()), t.kill(t.a())],
  $$ select case when t.trail() = 'delete A by sadmin > restore A by sadmin2 > delete B by sadmin > delete A by sadmin2' then 'true' else t.trail() end $$);
select t.seq(format('[D-2 c6] a refused %s writes no audit row', what), array[actor], array[t.attempt(q)], $$ select t.trail() = '' and t.deletion(t.a()) = 'not deleted' $$)
from (values ('deletion (no super level)', 'padmin', format('perform public.platform_delete_organization(%L, ''x'')', t.a())),
             ('deletion (blank reason)', 'sadmin', format('perform public.platform_delete_organization(%L, '' '')', t.a()))) v(what, actor, q) order by what;
select t.seq('[D-2 c6] the reason is in organization_deletions and in no other table, the audit log included, also after a restore and a second deletion', array['sadmin', 'sadmin', 'sadmin'],
  array[t.kill(t.a(), 'SECRETREASON one'), t.unkill(t.a()), t.kill(t.a(), 'SECRETREASON two')],
  $$ select case when t.holding('SECRETREASON') = 'organization_deletions' then 'true' else 'found in: ' || t.holding('SECRETREASON') end $$);
select t.seq('[D-2 c6] precondition and rule: an Administrator of another, live organization that was deleted and restored reads both audit rows, and not the reason', array['sadmin', 'sadmin', 'a_admin'],
  array[t.kill(t.a(), 'SECRETREASON'), t.unkill(t.a()), t.must(format($$ (select count(*) filter (where action in ('org.delete', 'org.restore')) = 2
     and not coalesce(bool_or(strpos(to_jsonb(l)::text, 'SECRETREASON') > 0), false) from public.audit_log l where org_id = %L) $$, t.a()))], 'select true');
create table t.readers (actor text primary key, what text);
insert into t.readers select * from t.others where actor in ('padmin', 'a_admin', 'a_driller');
insert into t.readers values ('anon', 'a signed-out client'), ('sadmin', 'a super platform administrator');
select t.seq_throws(format('[D-2 c6] %s cannot %s through the API: 42501', r.what, w.what), array['sadmin', r.actor], array[t.kill(t.a()), format(w.q, t.a(), t.b())], '42501')
from t.readers r cross join (values
  ('read organization_deletions',            'select * from public.organization_deletions where org_id in (%1$L, %2$L)'),
  ('read who is deleted, without the reason', 'select org_id from public.organization_deletions where org_id = %1$L'),
  ('undo a deletion by removing its row',    'delete from public.organization_deletions where org_id = %1$L'),
  ('rewrite a deletion',                     'update public.organization_deletions set reason = ''x'' where org_id = %1$L'),
  ('delete an organization by adding a row', 'insert into public.organization_deletions (org_id, deleted_at, reason) values (%2$L, now(), ''x'')'),
  ('empty the table',                        'truncate public.organization_deletions')) w(what, q)
order by r.actor, w.what;
select t.ok('[D-2 c6] no policy and no privilege on organization_deletions for a signed-in or a signed-out client, on the table or on a column',
  $$ select not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'organization_deletions')
        and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['select', 'insert', 'update', 'references']) p
                        where has_any_column_privilege(r, 'public.organization_deletions', p))
        and not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['delete', 'truncate', 'trigger']) p
                        where has_table_privilege(r, 'public.organization_deletions', p)) $$);

rollback;
select 'done';
