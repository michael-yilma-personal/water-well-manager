-- Task D-2 on the foundation alone: saas_core, saas_members,
-- saas_subscriptions, saas_platform, saas_platform_audit and
-- saas_platform_super, nothing of Drill's. "Part of the reusable foundation:
-- it names nothing of Drill's" - here there is no founding organization, no
-- is_founding column and no founding_org_id(), and delete and restore must
-- work all the same. Run by supabase/tests/local.sh only.
-- plan: 11
begin;
\ir ../lib/helpers.sql
\ir ../sql/inc/steps.sql
\ir ../sql/inc/company.sql

create function t.a() returns uuid language sql immutable as $$ select t.uid('org_a') $$;
insert into public.organizations (id, name) values (t.a(), 'Org A');
insert into auth.users (id, email) select t.uid(x), x || '@db-test.invalid' from unnest(array['c_admin', 'padmin']) x;
insert into public.memberships (org_id, user_id, role, status) values (t.a(), t.uid('c_admin'), 'admin', 'active');
insert into public.platform_admins (user_id) values (t.uid('padmin'));
insert into public.subscriptions (org_id, plan_id, status) values (t.a(), 'standard', 'active');
insert into t.names values (t.a(), 'A'), (t.uid('sadmin'), 'sadmin');

select t.ok('[D-2] foundation alone: precondition, nothing of Drill''s is here and the organization has full access',
  $$ select to_regclass('public.boreholes') is null and to_regprocedure('public.founding_org_id()') is null and public.org_access(t.a()) = 'full'
        and not exists (select 1 from pg_attribute where attrelid = 'public.organizations'::regclass and attname = 'is_founding') $$);
select t.did('[D-2] foundation alone: the super level is given in the database', null, $$ select t.platform_admin('sadmin', true) $$, 1);
select t.throws(format('[D-2 c3] foundation alone: %s cannot delete an organization: 42501', a), a, t.kill(t.a()), '42501') from unnest(array['c_admin', 'padmin', 'anon']) a order by a;
select t.throws('[D-2 c3] foundation alone: an organization that does not exist: 22023', 'sadmin', t.kill(t.uid('nowhere')), '22023');
select t.seq('[D-2 c2][c4] foundation alone: a super platform administrator deletes the organization, and its access is none', array['sadmin', 'c_admin'],
  array[t.kill(t.a()), t.must($$ public.org_access(t.a()) = 'none' $$)], $$ select t.trail() = 'delete A by sadmin' $$);
select t.ok('[D-2 c4] foundation alone: ... and is full for an organization that is not deleted', $$ select public.org_access(t.a()) = 'full' $$);
select t.seq('[D-2 c5] foundation alone: ... restored, its access is full and no other row has changed', array[null, 'sadmin', 'sadmin'],
  array[t.keep_world('w'), t.kill(t.a()), t.unkill(t.a())], $$ select case when public.org_access(t.a()) <> 'full' then public.org_access(t.a()) else t.world_is('w') end $$);
select t.seq('[D-2 c3] foundation alone: a platform administrator without the super level reads the deleted list', array['sadmin', 'padmin'],
  array[t.kill(t.a()), t.must($$ (select count(*) = 1 and bool_and(deleted_by_email = 'sadmin@db-test.invalid' and reason = 'Contract ended') from public.platform_deleted_organizations()) $$)], 'select true');
select t.ok('[D-2 c6] foundation alone: organization_deletions has no policy', $$ select to_regclass('public.organization_deletions') is not null and not exists (select 1 from pg_policies where tablename = 'organization_deletions') $$);

rollback;
select 'done';
