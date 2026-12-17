-- Task D-2, criterion 8 (hygiene): saas_platform_super applied again, rolled
-- back and rolled forward, inside one transaction that is rolled back.
--
--   "Re-runnable"                  a second application changes nothing in the
--                                  catalog, keeps who has the super level and
--                                  keeps a deletion that was already made
--   "with a rollback that puts     org_access() answers from the subscription
--    org_access() back"            alone again; the four functions, the table
--                                  and the column are gone, nothing else is;
--                                  the script can be run twice
--
-- Here, where only one database exists (CI), "what it added" is checked by
-- name and org_access() by its answers. supabase/tests/local.sh compares the
-- whole catalog with a snapshot taken before the migration was ever applied.
--
--   "the rollback refuses, with a clear message and changing nothing, while
--    any organization is deleted" (clarified 2026-12-15, (c))
--                                  tried with one and with two organizations
--                                  deleted, before they are restored here. The
--                                  script waiting for a deletion in flight is
--                                  in lib/company_concurrency.py
--
-- run.sh passes the file paths as psql variables and refuses to run this file
-- when one of them is missing or contains transaction control.
-- plan: 38
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql
\ir inc/company.sql
\ir inc/catalog.sql

create function t.left_over() returns text language sql stable as $$
  select coalesce(string_agg(x, ', ' order by x), 'none') from (
    select p.oid::regprocedure::text as x from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('is_platform_super_admin', 'platform_delete_organization', 'platform_restore_organization', 'platform_deleted_organizations')
    union all select 'organization_deletions' where to_regclass('public.organization_deletions') is not null
    union all select 'platform_admins.is_super' from pg_attribute where attrelid = 'public.platform_admins'::regclass and attname = 'is_super' and not attisdropped) v $$;
-- Who has the super level, read without naming a column that may not exist.
create function t.supers() returns text language sql stable as $$
  select coalesce(string_agg(coalesce(n.label, p.user_id::text), ', ' order by n.label), 'nobody')
  from public.platform_admins p left join t.names n on n.id = p.user_id where (to_jsonb(p) ->> 'is_super')::boolean $$;
insert into t.names values (t.a(), 'A'), (t.b(), 'B'), (t.uid('padmin'), 'padmin'), (t.uid('sadmin'), 'sadmin');
create table t.expected as select * from (values ('trial', 'full'), ('active', 'full'), ('grace', 'full'), ('expired', 'read_only'), ('suspended', 'none'), ('canceled', 'none')) v(st, want);

select t.ok('[D-2 c8] precondition: the migration is applied (four functions, the table, the column): ' || t.left_over(),
  $$ select t.left_over() = 'is_platform_super_admin(), organization_deletions, platform_admins.is_super, platform_delete_organization(uuid,text), platform_deleted_organizations(), platform_restore_organization(uuid)' $$);
select t.did('[D-2 c8] setup: one platform administrator is given the super level', null, $$ select t.platform_admin('sadmin', true) $$, 1);
select t.did('[D-2 c8] setup: they delete organization A', 'sadmin', t.kill(t.a(), 'Before the second application'), 1);

-- ---------------------------------------------------------------------------
-- Applied a second time
-- ---------------------------------------------------------------------------

select t.keep_catalog('applied');
select t.did('[D-2 c8] setup: every row is copied', null, t.keep_world('applied'), 1);

\i :mig_saas_platform_super

select t.keep_catalog('twice');
select t.same_catalog('[D-2 c8] a second application of saas_platform_super changes nothing in the catalog', 'applied', 'twice');
select t.ok('[D-2 c8] ... writes no row of any table', $$ select t.world_is('applied') = 'true' $$);
select t.ok('[D-2 c8] ... and keeps who has the super level (found: ' || t.supers() || ')', $$ select t.supers() = 'sadmin' $$);
select t.ok('[D-2 c8] ... and keeps the deletion, with who, when and why (found: ' || t.deletion(t.a()) || '), and its effect',
  format($$ select t.deletion(t.a()) = %L and public.org_access(t.a()) = 'none' and public.org_access(t.b()) = 'full' $$, format('%s/%s/Before the second application', t.uid('sadmin'), now())));

-- ---------------------------------------------------------------------------
-- Refused while an organization is deleted
-- ---------------------------------------------------------------------------

-- The script's text, so that its refusal can be caught like any other.
\set rollback_text `cat :'rollback_saas_platform_super'`
create function t.refusal(script text) returns text language plpgsql as $f$
begin
  execute script;
  raise exception using errcode = 'TR001';
exception
  when sqlstate 'TR001' then return 'it ran to its end';
  when others then return sqlerrm;
end
$f$;
create table t.script as select :'rollback_text'::text as body;
create function t.refusal() returns text language sql as $$ select t.refusal(body) from t.script $$;

select t.throws('[D-2 c8] the rollback refuses while an organization is deleted', null, (select body from t.script), 'P0001');
select t.ok('[D-2 c8] ... and says that one is deleted and to restore it first (says: ' || t.refusal() || ')',
  $$ select t.refusal() ~* 'deleted' and t.refusal() ~* 'restore' $$);
select t.keep_catalog('refused');
select t.same_catalog('[D-2 c8] ... and changes nothing in the catalog', 'applied', 'refused');
select t.ok('[D-2 c8] ... and no row of any table', $$ select t.world_is('applied') = 'true' $$);
select t.ok('[D-2 c8] ... and the organization stays deleted and locked out, and who has the super level keeps it',
  format($$ select t.deletion(t.a()) = %L and public.org_access(t.a()) = 'none' and t.supers() = 'sadmin' $$, format('%s/%s/Before the second application', t.uid('sadmin'), now())));
select t.seq('[D-2 c8] ... also when a second one is deleted, and when the first is restored and the second is not: every one must be restored',
  array['sadmin', null, 'sadmin', null],
  array[t.kill(t.b()), t.must($$ t.refusal() ~* 'deleted' $$), t.unkill(t.a()), t.must($$ t.refusal() ~* 'deleted' $$)],
  $$ select public.org_access(t.a()) = 'full' and public.org_access(t.b()) = 'none' $$);

select t.did('[D-2 c8] ... and the organization can be restored', 'sadmin', t.unkill(t.a()), 1);
select t.ok('[D-2 c8] ... after which the script no longer refuses (undone here, run for good below)', $$ select t.refusal() = 'it ran to its end' $$);

-- ---------------------------------------------------------------------------
-- Rolled back
-- ---------------------------------------------------------------------------

\i :rollback_saas_platform_super

select t.ok('[D-2 c8] after the rollback: none of the four functions, the table and the column is left (left: ' || t.left_over() || ')', $$ select t.left_over() = 'none' $$);
select t.seq(format('[D-2 c8] after the rollback: org_access() is %s with a subscription that is %s', want, st), array[null],
  array[format('select t.state(%L)', st)], format('select public.org_access(t.a()) = %L', want)) from t.expected order by st;
select t.ok('[D-2 c8] after the rollback: org_access() is none for an organization that does not exist, and for null',
  $$ select public.org_access(t.uid('nowhere')) = 'none' and public.org_access(null) = 'none' $$);
select t.ok('[D-2 c8] after the rollback: org_access() may be called by those who could before: signed-in users and the service role, not a signed-out client',
  $$ select has_function_privilege('authenticated', 'public.org_access(uuid)', 'execute') and has_function_privilege('service_role', 'public.org_access(uuid)', 'execute')
        and not has_function_privilege('anon', 'public.org_access(uuid)', 'execute') $$);
select t.ok('[D-2 c8] after the rollback: every row of every other table is as it was', $$ select t.world_is('applied', '{public.platform_admins}') = 'true' $$);
select t.ok('[D-2 c8] after the rollback: both are still platform administrators', who, 'select public.is_platform_admin()') from unnest(array['padmin', 'sadmin']) who order by who;
select t.rows('[D-2 c8] after the rollback: the platform administrator still reads the organizations', 'padmin',
  'select * from public.platform_organizations()', (select count(*) from public.organizations));
select t.rows('[D-2 c8] after the rollback: a Driller uploads a record', 'a_driller', t.ins('boreholes', t.uid('after rollback'), null, t.uid('a_driller')), 1);
select t.rows('[D-2 c8] after the rollback: ... and a Supervisor reads the organization''s', 'a_super', 'select * from public.boreholes', 7);
select t.seq_throws('[D-2 c8] after the rollback: a suspended organization is still refused: SS002', array[null, 'a_driller'],
  array[$$ select t.state('suspended') $$, t.ins('boreholes', t.uid('after rollback'), null, t.uid('a_driller'))], 'SS002');

select t.keep_catalog('rolled back');

\i :rollback_saas_platform_super

select t.keep_catalog('rolled back twice');
select t.same_catalog('[D-2 c8] the rollback script run a second time changes nothing', 'rolled back', 'rolled back twice');

-- ---------------------------------------------------------------------------
-- Rolled forward again
-- ---------------------------------------------------------------------------

\i :mig_saas_platform_super

select t.keep_catalog('forward');
select t.same_catalog('[D-2 c8] rolled forward again, the catalog is what it was with the migration applied', 'applied', 'forward');
select t.ok('[D-2 c1][c8] rolled forward again: nobody has the super level (found: ' || t.supers() || ')', $$ select t.supers() = 'nobody' $$);
select t.throws('[D-2 c3][c8] rolled forward again: who had it is refused: 42501', 'sadmin', t.kill(t.a()), '42501');
select t.seq('[D-2 c8] rolled forward again: given it again, they delete and restore', array[null, 'sadmin', null, 'sadmin'],
  array[$$ select t.platform_admin('sadmin', true) $$, t.kill(t.a()), t.must($$ public.org_access(t.a()) = 'none' $$), t.unkill(t.a())], $$ select public.org_access(t.a()) = 'full' $$);

rollback;
select 'done';
