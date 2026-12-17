-- Task D-1, criteria 1 to 4: the Super Administrator grant (migration
-- drill_office_delete). A Super Administrator is an active Administrator of
-- an organization whom the platform administrator has marked so. Check names
-- carry [D-1 cN] for acceptance criterion N. What the grant opens (office
-- deletion, criteria 5 to 12) is in 61_office_delete.sql.
--
--   public.super_admins (org_id, user_id, granted_by, granted_at), pk (org_id, user_id)
--   public.is_org_super_admin(org uuid) returns boolean
--   public.platform_set_super_admin(p_org uuid, p_user uuid, p_super boolean) returns void
--   public.platform_super_admins(p_org uuid) returns setof uuid
--
-- Written from the criteria before the migration existed.
--
-- ASSUMED where the criteria leave a choice or are silent:
--   * "Refused" for a direct write to super_admins is 42501, or a statement
--     that runs and changes no row; either way the table holds what it held.
--   * The service role is not a platform administrator: it is refused by the
--     two platform functions with 42501, as by every platform function (D4-4).
--     Whether it may write the TABLE directly is not pinned: criterion 25 of
--     Phase 1 gives it ALL on every table in public, and it is not "the API"
--     of a signed-in user.
--   * audit_log.target is the user id as text, and nothing else.
--   * When the role ends through a member function called with the service
--     key (the Edge Function's path) the audit row's actor is not pinned: the
--     caller is not signed in, and the function is handed an actor of its own.
--     For a change made with no caller at all the actor is null, as written.
--   * Not pinned: whether a platform administrator reads super_admins
--     directly (they have platform_super_admins), and whether a member whose
--     grant row was forged reads that row.
-- plan: 161
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/members.sql

create function t.a() returns uuid language sql immutable as $$ select t.uid('org_a') $$;
create function t.b() returns uuid language sql immutable as $$ select t.uid('org_b') $$;
create table t.founding as select id from public.organizations where is_founding;
grant select on t.founding to public;
create function t.f() returns uuid language sql stable as $$ select id from t.founding $$;

-- More of a cast: a second Administrator of A; one invited as Administrator;
-- an Administrator of both organizations; a second platform administrator;
-- and an Administrator of the founding organization, whose membership follows
-- the legacy profile and the account's ban.
create table t.more (actor text, org text, status text, primary key (actor, org));
insert into t.more values
  ('a_admin2', 'org_a', 'active'), ('a_invadmin', 'org_a', 'invited'),
  ('ab_admin', 'org_a', 'active'), ('ab_admin', 'org_b', 'active');
insert into auth.users (id, email) select distinct t.uid(actor), actor || '@db-test.invalid' from t.more;
delete from public.memberships where user_id in (select t.uid(actor) from t.more);
insert into public.memberships (org_id, user_id, role, status)
  select t.uid(org), t.uid(actor), 'Administrator', status from t.more;
insert into auth.users (id, email) values (t.uid('padmin2'), 'padmin2@db-test.invalid'), (t.uid('f_admin'), 'f_admin@db-test.invalid');
delete from public.memberships where user_id = t.uid('padmin2');
insert into public.platform_admins (user_id) values (t.uid('padmin2'));
update public.profiles set role = 'Administrator' where id = t.uid('f_admin');
select t.ok('[D-1 setup] a new account made Administrator through its legacy profile is an active Administrator of the founding organization',
  $$ select t.mo('f_admin', t.f()) like 'Administrator/active/%' $$);

-- The calls, as statements.
create function t.give(org uuid, actor text, val boolean default true) returns text language sql stable as $$
  select format('select public.platform_set_super_admin(%L, %L, %L)', org, t.uid(actor), val) $$;
create function t.is_super(org uuid) returns text language sql stable as $$
  select format('select public.is_org_super_admin(%L)', org) $$;

-- What is in the table: 'org_a:a_admin, org_b:b_admin', by label. '' when empty.
create table t.labels (id uuid primary key, label text);
insert into t.labels
  select t.uid(actor), actor from (select actor from t.accounts union select actor from t.more
                                   union select 'padmin2' union select 'f_admin') x
  union all select t.a(), 'org_a' union all select t.b(), 'org_b' union all select t.f(), 'founding';
create function t.grants() returns text language plpgsql stable as $f$
declare r text;
begin
  execute $q$ select coalesce(string_agg(coalesce(o.label, s.org_id::text) || ':' || coalesce(u.label, s.user_id::text), ', '
                                        order by coalesce(o.label, s.org_id::text), coalesce(u.label, s.user_id::text)), '')
              from public.super_admins s left join t.labels o on o.id = s.org_id left join t.labels u on u.id = s.user_id $q$ into r;
  return r;
end
$f$;
-- The audit rows about grants: 'grant org_a:a_admin by padmin > revoke ...', oldest first.
create function t.grant_audit() returns text language sql stable as $$
  select coalesce(string_agg(replace(a.action, 'super_admin.', '') || ' ' || coalesce(o.label, a.org_id::text, 'no org') || ':'
                             || coalesce(u.label, a.target, 'no target') || ' by ' || coalesce(c.label, a.actor_id::text, 'nobody'),
                             ' > ' order by a.id), '')
  from public.audit_log a left join t.labels o on o.id = a.org_id left join t.labels u on u.id::text = a.target
       left join t.labels c on c.id = a.actor_id
  where a.action like 'super_admin.%'
$$;
-- The same without who caused it.
create function t.grant_audit_what() returns text language sql stable as $$
  select regexp_replace(t.grant_audit(), ' by [^ ]+', '', 'g') $$;

-- A change of a membership made with no caller at all (the connecting role).
create function t.mem(org uuid, actor text, setc text) returns text language sql stable as $$
  select format('update public.memberships set %s where org_id = %L and user_id = %L', setc, org, t.uid(actor)) $$;

-- ---------------------------------------------------------------------------
-- The interface (criterion 13 and the task's Interface list)
-- ---------------------------------------------------------------------------

select t.ok('[D-1 c13] table super_admins exists with row level security enabled',
  $$ select coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.super_admins')), false) $$);
select t.ok(format('[D-1 c13] super_admins.%s is %s', col, typ),
  format($$ select coalesce((select format_type(a.atttypid, a.atttypmod) = %L from pg_attribute a
                             where a.attrelid = to_regclass('public.super_admins') and a.attname = %L and not a.attisdropped), false) $$, typ, col))
from (values ('org_id', 'uuid'), ('user_id', 'uuid'), ('granted_by', 'uuid'), ('granted_at', 'timestamp with time zone')) v(col, typ)
order by col;
select t.ok('[D-1 c13] the primary key of super_admins is (org_id, user_id)',
  $$ select coalesce((select pg_get_constraintdef(oid) = 'PRIMARY KEY (org_id, user_id)' from pg_constraint
                      where contype = 'p' and conrelid = to_regclass('public.super_admins')), false) $$);
select t.ok('[D-1 c13] nobody holds the grant before it is given',
  $$ select t.grants() = '' $$);

create table t.fns (sig text primary key, ret text);
insert into t.fns values
  ('is_org_super_admin(uuid)', 'boolean'),
  ('platform_set_super_admin(uuid,uuid,boolean)', 'void'),
  ('platform_super_admins(uuid)', 'SETOF uuid');
select t.ok(format('[D-1 c13] function public.%s exists and returns %s', sig, ret),
  format($$ select coalesce((select pg_get_function_result(p.oid) = %L from pg_proc p where p.oid = to_regprocedure(%L)), false) $$, ret, 'public.' || sig))
from t.fns order by sig;
select t.ok(format('[D-1 c1] a signed-out client holds no EXECUTE on %s', sig),
  format($$ select to_regprocedure(%1$L) is not null and not has_function_privilege('anon', to_regprocedure(%1$L), 'EXECUTE') $$, 'public.' || sig))
from t.fns order by sig;
select t.ok(format('[D-1 c1] a signed-in user holds EXECUTE on %s', sig),
  format($$ select to_regprocedure(%1$L) is not null and has_function_privilege('authenticated', to_regprocedure(%1$L), 'EXECUTE') $$, 'public.' || sig))
from t.fns order by sig;

-- Whether a signed-in user holds INSERT or UPDATE on the table is not pinned
-- here: without a policy it opens nothing, and the checks of criterion 2
-- below try the writes themselves.
select t.ok('[D-1 c2] a signed-in user may SELECT from super_admins (row level security decides which rows) and holds neither DELETE nor TRUNCATE',
  $$ select to_regclass('public.super_admins') is not null
        and has_table_privilege('authenticated', 'public.super_admins', 'SELECT')
        and not has_table_privilege('authenticated', 'public.super_admins', 'DELETE')
        and not has_table_privilege('authenticated', 'public.super_admins', 'TRUNCATE') $$);
select t.ok('[D-1 c2] a signed-out client holds no privilege on super_admins, at table or column level',
  $$ select to_regclass('public.super_admins') is not null
        and not has_any_column_privilege('anon', 'public.super_admins', 'SELECT')
        and not has_any_column_privilege('anon', 'public.super_admins', 'INSERT')
        and not has_any_column_privilege('anon', 'public.super_admins', 'UPDATE')
        and not has_table_privilege('anon', 'public.super_admins', 'DELETE')
        and not has_table_privilege('anon', 'public.super_admins', 'TRUNCATE') $$);
select t.ok('[D-1 c2] no policy on super_admins is for INSERT, UPDATE, DELETE or ALL, and there is one for SELECT: '
            || coalesce((select string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname) from pg_policies
                         where schemaname = 'public' and tablename = 'super_admins'), 'no policy'),
  $$ select count(*) filter (where cmd = 'SELECT') >= 1 and count(*) filter (where cmd <> 'SELECT') = 0
     from pg_policies where schemaname = 'public' and tablename = 'super_admins' $$);

-- ---------------------------------------------------------------------------
-- Criterion 1: who gives it
-- ---------------------------------------------------------------------------

select t.seq('[D-1 c1] a platform administrator makes an active Administrator a Super Administrator: one row, granted_by the caller, granted_at now',
  array['padmin'], array[t.give(t.a(), 'a_admin')],
  format($$ select t.grants() = 'org_a:a_admin'
               and (select granted_by = %L and granted_at between now() and clock_timestamp() from public.super_admins) $$, t.uid('padmin')));
select t.seq('[D-1 c1][c3] ... and is_org_super_admin is then true for that Administrator in that organization, and in no other',
  array['padmin', 'a_admin', 'a_admin'],
  array[t.give(t.a(), 'a_admin'), t.must(t.is_super(t.a())), t.must('select not public.is_org_super_admin(' || quote_literal(t.b()) || ')')],
  'select true');
select t.ok(format('[D-1 c3] before any grant is_org_super_admin is false for %s', what), actor,
  format('select not public.is_org_super_admin(%L)', t.a()))
from (values ('a_admin', 'an Administrator'), ('a_super', 'a Supervisor'), ('a_driller', 'a Driller'),
             ('padmin', 'a platform administrator'), ('stranger', 'an account with no membership')) v(actor, what)
order by actor;
select t.throws('[D-1 c3] a signed-out client cannot call is_org_super_admin', 'anon', t.is_super(t.a()), '42501');

-- Negative first: everyone who is not a platform administrator.
select t.throws(format('[D-1 c1] %s is refused with 42501', what), actor, t.give(t.uid(org), target), '42501')
from (values
  ('a_admin',   'org_a', 'a_admin',  'an Administrator giving the grant to themself'),
  ('a_admin',   'org_a', 'a_admin2', 'an Administrator giving the grant to a colleague'),
  ('ab_admin',  'org_b', 'ab_admin', 'an Administrator of two organizations giving themself the grant in one'),
  ('a_super',   'org_a', 'a_admin',  'a Supervisor giving the grant to their Administrator'),
  ('a_driller', 'org_a', 'a_admin',  'a Driller giving the grant'),
  ('a_exadmin', 'org_a', 'a_admin',  'a deactivated Administrator giving the grant'),
  ('b_admin',   'org_a', 'a_admin',  'an Administrator of another organization giving the grant'),
  ('stranger',  'org_a', 'a_admin',  'an account with no membership whose legacy profile says Administrator, giving the grant'),
  ('service',   'org_a', 'a_admin',  'the service role, which is no platform administrator (D4-4), giving the grant'),
  ('anon',      'org_a', 'a_admin',  'a signed-out client giving the grant')) v(actor, org, target, what)
order by actor, target;

select t.seq_throws(format('[D-1 c1] a Super Administrator %s is refused with 42501', what),
  array['padmin', 'a_admin'], array[t.give(t.a(), 'a_admin'), t.give(t.a(), target, val)], '42501')
from (values
  ('a_admin2', true,  'giving the grant to a colleague'),
  ('a_admin',  true,  'giving themself the grant they already hold'),
  ('a_admin',  false, 'giving their own grant up through the function')) v(target, val, what)
order by target, val;
select t.seq_throws(format('[D-1 c1] %s taking a Super Administrator''s grant away is refused with 42501', what),
  array['padmin', actor], array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin', false)], '42501')
from (values ('a_admin2', 'a rival Administrator'), ('a_super', 'a Supervisor'), ('b_admin', 'an Administrator of another organization'),
             ('service', 'the service role'), ('anon', 'a signed-out client')) v(actor, what)
order by actor;
select t.seq(format('[D-1 c1] ... and after %s tried, the grant is still there', what),
  array['padmin', actor], array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin', false)],
  $$ select t.grants() = 'org_a:a_admin' $$, array['42501'])
from (values ('a_admin2', 'a rival Administrator'), ('anon', 'a signed-out client')) v(actor, what)
order by actor;

-- The target must be an active Administrator of that organization.
select t.throws(format('[D-1 c1] the grant cannot be given to %s: 22023', what), 'padmin', t.give(org, target), '22023')
from (values
  (t.a(), 'a_super',    'a Supervisor'),
  (t.a(), 'a_driller',  'a Driller'),
  (t.a(), 'a_logger',   'a Data Logger'),
  (t.a(), 'a_exadmin',  'a deactivated Administrator'),
  (t.a(), 'a_invadmin', 'an Administrator who was invited and has not accepted'),
  (t.a(), 'b_admin',    'an active Administrator of ANOTHER organization'),
  (t.a(), 'mixed',      'a deactivated Administrator who is an active Driller of another organization'),
  (t.a(), 'stranger',   'an account with no membership (its legacy profile says Administrator)'),
  (t.a(), 'padmin',     'the platform administrator themself'),
  (t.a(), 'nobody',     'an id that is no account'),
  (t.uid('no such org'), 'a_admin', 'an Administrator, in an organization that does not exist')) v(org, target, what)
order by what;
select t.seq('[D-1 c1] ... and none of those refused calls left a row or an audit row behind (a Supervisor as the target)',
  array['padmin'], array[t.give(t.a(), 'a_super')],
  $$ select t.grants() = '' and t.grant_audit() = '' $$, array['22023']);

select t.seq('[D-1 c1] giving a grant that exists changes nothing and is not an error: the first giver and time stay',
  array['padmin', null, 'padmin2'],
  array[t.give(t.a(), 'a_admin'),
        format('create temp table first_grant on commit drop as select ctid::text as c, granted_by, granted_at from public.super_admins'),
        t.give(t.a(), 'a_admin')],
  format($$ select t.grants() = 'org_a:a_admin'
               and (select s.ctid::text = f.c and s.granted_by = %L and s.granted_at = f.granted_at from public.super_admins s, first_grant f) $$,
         t.uid('padmin')));
select t.seq(format('[D-1 c1] taking a grant that does not exist changes nothing and is not an error (%s)', what),
  array['padmin'], array[t.give(t.a(), target, false)],
  $$ select t.grants() = '' and t.grant_audit() = '' $$)
from (values ('a_admin', 'an Administrator without it'), ('a_super', 'a Supervisor'), ('stranger', 'an account with no membership'),
             ('nobody', 'an id that is no account')) v(target, what)
order by target;
select t.seq('[D-1 c1] a platform administrator takes a grant away: the row is gone, and is_org_super_admin is false again',
  array['padmin', 'padmin2', 'a_admin'],
  array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin', false), t.must('select not public.is_org_super_admin(' || quote_literal(t.a()) || ')')],
  $$ select t.grants() = '' $$);
select t.seq('[D-1 c1] a grant taken away can be given again',
  array['padmin', 'padmin', 'padmin'],
  array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin', false), t.give(t.a(), 'a_admin')],
  $$ select t.grants() = 'org_a:a_admin' $$);
select t.seq('[D-1 c1] the grant is per organization: an Administrator of two organizations given it in B holds it in B only',
  array['padmin', 'ab_admin', 'ab_admin'],
  array[t.give(t.b(), 'ab_admin'), t.must(t.is_super(t.b())), t.must('select not public.is_org_super_admin(' || quote_literal(t.a()) || ')')],
  $$ select t.grants() = 'org_b:ab_admin' $$);
select t.seq('[D-1 c1] an organization may have several Super Administrators, and taking one grant leaves the others',
  array['padmin', 'padmin', 'padmin', 'padmin'],
  array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin2'), t.give(t.b(), 'b_admin'), t.give(t.a(), 'a_admin', false)],
  $$ select t.grants() = 'org_a:a_admin2, org_b:b_admin' $$);

-- platform_super_admins
select t.seq('[D-1 c1] platform_super_admins(org) returns the user ids holding the grant in that organization, and only those',
  array['padmin', 'padmin', 'padmin', 'padmin2'],
  array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin2'), t.give(t.b(), 'b_admin'),
        t.must(format($$ select (select array_agg(x order by x) from public.platform_super_admins(%L) x)
                              = (select array_agg(x order by x) from unnest(array[%L, %L]::uuid[]) x)
                          and (select array_agg(x) from public.platform_super_admins(%L) x) = array[%L]::uuid[] $$,
                      t.a(), t.uid('a_admin'), t.uid('a_admin2'), t.b(), t.uid('b_admin')))],
  'select true');
select t.rows('[D-1 c1] platform_super_admins of an organization without any returns no row', 'padmin',
  format('select * from public.platform_super_admins(%L)', t.a()), 0);
select t.throws(format('[D-1 c1] platform_super_admins is refused with 42501 for %s', what), actor,
  format('select * from public.platform_super_admins(%L)', t.a()), '42501')
from (values ('a_admin', 'an Administrator asking about their own organization'), ('a_super', 'a Supervisor'),
             ('stranger', 'an account with no membership'), ('service', 'the service role (D4-4)'), ('anon', 'a signed-out client')) v(actor, what)
order by actor;
select t.seq_throws('[D-1 c1] platform_super_admins is refused with 42501 for a Super Administrator of that organization too',
  array['padmin', 'a_admin'], array[t.give(t.a(), 'a_admin'), format('select * from public.platform_super_admins(%L)', t.a())], '42501');

-- ---------------------------------------------------------------------------
-- Criterion 2: nobody else writes it; who reads it
-- ---------------------------------------------------------------------------
-- a_admin holds the grant in A and b_admin in B while these run.

create function t.with_grants(name text, actor text, q text, chk text) returns text language sql as $$
  select t.seq(name, array['padmin', 'padmin', actor], array[t.give(t.a(), 'a_admin'), t.give(t.b(), 'b_admin'), q], chk, array['42501']) $$;

select t.with_grants(format('[D-1 c2] %s cannot INSERT a row of super_admins', what), actor,
  format('insert into public.super_admins (org_id, user_id, granted_by, granted_at) values (%L, %L, %L, now())', t.uid(org), t.uid(target), t.uid(actor)),
  $$ select t.grants() = 'org_a:a_admin, org_b:b_admin' $$)
from (values
  ('a_admin2',  'org_a', 'a_admin2',  'an Administrator (for themself)'),
  ('a_admin',   'org_a', 'a_admin2',  'a Super Administrator (for a colleague)'),
  ('a_admin',   'org_b', 'a_admin',   'a Super Administrator (for themself, in another organization)'),
  ('a_super',   'org_a', 'a_super',   'a Supervisor (for themself)'),
  ('a_driller', 'org_a', 'a_driller', 'a Driller (for themself)'),
  ('padmin',    'org_a', 'a_admin2',  'a platform administrator, past the function'),
  ('stranger',  'org_a', 'stranger',  'an account with no membership'),
  ('anon',      'org_a', 'a_admin2',  'a signed-out client')) v(actor, org, target, what)
order by actor, org;
select t.throws('[D-1 c2] ... and for an Administrator the INSERT is an error, 42501, not a silent nothing', 'a_admin2',
  format('insert into public.super_admins (org_id, user_id, granted_by, granted_at) values (%L, %L, %L, now())', t.a(), t.uid('a_admin2'), t.uid('a_admin2')), '42501');

select t.with_grants(format('[D-1 c2] %s cannot UPDATE a row of super_admins (%s)', what, how), actor,
  format('update public.super_admins set %s where org_id = %L', setc, t.a()),
  format($$ select t.grants() = 'org_a:a_admin, org_b:b_admin' and (select granted_by = %L from public.super_admins where org_id = %L) $$, t.uid('padmin'), t.a()))
from (values
  ('a_admin',  'a Super Administrator', 'handing their grant to a colleague', format('user_id = %L', t.uid('a_admin2'))),
  ('a_admin',  'a Super Administrator', 'rewriting who gave it',             format('granted_by = %L', t.uid('a_admin'))),
  ('a_admin2', 'an Administrator',      'taking over a colleague''s grant',  format('user_id = %L', t.uid('a_admin2'))),
  ('b_admin',  'a Super Administrator of B', 'moving A''s grant to B',       format('org_id = %L', t.b())),
  ('padmin',   'a platform administrator, past the function', 'rewriting who gave it', format('granted_by = %L', t.uid('padmin2'))),
  ('anon',     'a signed-out client',   'any column',                        'granted_at = now()')) v(actor, what, how, setc)
order by actor, how;

select t.with_grants(format('[D-1 c2] %s cannot DELETE a row of super_admins', what), actor,
  format('delete from public.super_admins where org_id = %L', t.a()),
  $$ select t.grants() = 'org_a:a_admin, org_b:b_admin' $$)
from (values
  ('a_admin',  'a Super Administrator (their own)'),
  ('a_admin2', 'a rival Administrator'),
  ('a_super',  'a Supervisor'),
  ('b_admin',  'a Super Administrator of another organization'),
  ('padmin',   'a platform administrator, past the function'),
  ('anon',     'a signed-out client')) v(actor, what)
order by actor;

-- Reads. Nothing is tolerated here: a read that must succeed and is refused
-- fails the check.
select t.seq(format('[D-1 c2] %s', what), array['padmin', 'padmin', actor],
  array[t.give(t.a(), 'a_admin'), t.give(t.b(), 'b_admin'), t.must(q)], 'select true')
from (values
  ('a_admin',  'a Super Administrator reads their own row',
     format('select count(*) = 1 from public.super_admins where org_id = %L and user_id = %L', t.a(), t.uid('a_admin'))),
  ('a_admin2', 'an Administrator of the organization reads the organization''s rows',
     format('select count(*) = 1 and bool_and(user_id = %L) from public.super_admins where org_id = %L', t.uid('a_admin'), t.a())),
  ('a_admin',  'an Administrator of A reads no row of B',
     format('select count(*) = 0 from public.super_admins where org_id = %L', t.b())),
  ('a_admin',  'an Administrator of A listing the table gets A''s rows only',
     format('select count(*) = 1 and bool_and(org_id = %L) from public.super_admins', t.a())),
  ('b_admin',  'a Super Administrator of B reads no row of A',
     format('select count(*) = 0 from public.super_admins where org_id = %L', t.a())),
  ('ab_admin', 'an Administrator of both organizations reads both organizations'' rows',
     'select count(*) = 2 from public.super_admins'),
  ('a_super',  'a Supervisor of the organization reads no row',  'select count(*) = 0 from public.super_admins'),
  ('a_driller', 'a Driller of the organization reads no row',    'select count(*) = 0 from public.super_admins'),
  ('a_exadmin', 'a deactivated Administrator reads no row',      'select count(*) = 0 from public.super_admins'),
  ('a_invadmin', 'an invited Administrator reads no row',        'select count(*) = 0 from public.super_admins'),
  ('mixed',    'a deactivated Administrator of A who is a Driller of B reads no row', 'select count(*) = 0 from public.super_admins'),
  ('stranger', 'an account with no membership reads no row',     'select count(*) = 0 from public.super_admins')) v(actor, what, q)
order by what;
select t.seq('[D-1 c2] a signed-out client reads no row of super_admins',
  array['padmin', 'anon'], array[t.give(t.a(), 'a_admin'), 'select * from public.super_admins'],
  $$ select t.grants() = 'org_a:a_admin' $$, array['42501']);
select t.none('[D-1 c2] ... (refused outright, or given nothing)', 'anon', 'select * from public.super_admins');

-- ---------------------------------------------------------------------------
-- Criterion 3: it ends with the role, and does not come back
-- ---------------------------------------------------------------------------
-- a_admin2 holds the grant. Each way of ceasing to be an active Administrator
-- of A, and then each way back. a_admin stays an Administrator throughout, so
-- the last-administrator rule is never in the way.

create table t.ends (k text primary key, what text, actor text, away text, back text);
insert into t.ends values
  ('role',     'their role is changed to Supervisor (no caller)', null,
     t.mem(t.a(), 'a_admin2', $$role = 'Supervisor'$$), t.mem(t.a(), 'a_admin2', $$role = 'Administrator'$$)),
  ('role fn',  'their role is changed by the member function (the Edge Function''s path)', 'service',
     t.set_role(t.a(), t.uid('a_admin2'), 'Driller', t.uid('a_admin')), t.set_role(t.a(), t.uid('a_admin2'), 'Administrator', t.uid('a_admin'))),
  ('off',      'they are deactivated (no caller)', null,
     t.mem(t.a(), 'a_admin2', $$status = 'deactivated'$$), t.mem(t.a(), 'a_admin2', $$status = 'active'$$)),
  ('off fn',   'they are deactivated by the member function', 'service',
     t.set_status(t.a(), t.uid('a_admin2'), 'deactivated', t.uid('a_admin')), t.set_status(t.a(), t.uid('a_admin2'), 'active', t.uid('a_admin'))),
  ('gone',     'their membership is removed (no caller)', null,
     format('delete from public.memberships where org_id = %L and user_id = %L', t.a(), t.uid('a_admin2')),
     format('insert into public.memberships (org_id, user_id, role, status) values (%L, %L, ''Administrator'', ''active'')', t.a(), t.uid('a_admin2'))),
  ('gone fn',  'they are removed by the member function', 'service',
     t.remove(t.a(), t.uid('a_admin2'), t.uid('a_admin')),
     t.add(t.a(), t.uid('a_admin2'), 'Administrator', null, 'active', t.uid('a_admin')));

select t.seq(format('[D-1 c3] a Super Administrator loses the grant when %s', what),
  array['padmin', actor], array[t.give(t.a(), 'a_admin2'), away],
  $$ select t.grants() = '' $$)
from t.ends order by k;
select t.seq(format('[D-1 c3] ... and an Administrator again afterwards, they do not have it back (%s): no row, and is_org_super_admin is false', k),
  array['padmin', actor, actor, 'a_admin2'],
  array[t.give(t.a(), 'a_admin2'), away, back,
        t.must(format('select public.is_org_admin(%1$L) and not public.is_org_super_admin(%1$L)', t.a()))],
  $$ select t.grants() = '' $$)
from t.ends order by k;
select t.seq('[D-1 c3] ... until a platform administrator gives it again',
  array['padmin', null, null, 'padmin', 'a_admin2'],
  array[t.give(t.a(), 'a_admin2'), t.mem(t.a(), 'a_admin2', $$role = 'Supervisor'$$), t.mem(t.a(), 'a_admin2', $$role = 'Administrator'$$),
        t.give(t.a(), 'a_admin2'), t.must(t.is_super(t.a()))],
  $$ select t.grants() = 'org_a:a_admin2' $$);

select t.seq('[D-1 c3] a Super Administrator whose account is deleted leaves no grant behind',
  array['padmin', null], array[t.give(t.a(), 'a_admin2'), format('delete from auth.users where id = %L', t.uid('a_admin2'))],
  $$ select t.grants() = '' $$);

-- The founding organization's memberships also follow the legacy profile and
-- the account's ban (Phase 1). Those are ends of the role like any other.
select t.seq(format('[D-1 c3] in the founding organization the grant ends when %s, and does not come back when %s', what, undo),
  array['padmin', null, null, 'f_admin'],
  array[t.give(t.f(), 'f_admin'), away, back,
        t.must(format('select public.is_org_admin(%1$L) and not public.is_org_super_admin(%1$L)', t.f()))],
  $$ select t.grants() = '' $$)
from (values
  ('the account is banned', 'it is unbanned',
     format('update auth.users set banned_until = now() + interval ''876000 hours'' where id = %L', t.uid('f_admin')),
     format('update auth.users set banned_until = null where id = %L', t.uid('f_admin'))),
  ('the legacy profile is made a Supervisor', 'it is made an Administrator again',
     format('update public.profiles set role = ''Supervisor'' where id = %L', t.uid('f_admin')),
     format('update public.profiles set role = ''Administrator'' where id = %L', t.uid('f_admin')))) v(what, undo, away, back)
order by what;

-- What is NOT an end of the role.
select t.seq(format('[D-1 c3] the grant stays when %s', what),
  array['padmin', 'padmin', actor], array[t.give(t.a(), 'a_admin2'), t.give(t.b(), 'ab_admin'), q],
  $$ select t.grants() = 'org_a:a_admin2, org_b:ab_admin' $$)
from (values
  ('the Super Administrator''s badge is changed', null, t.mem(t.a(), 'a_admin2', $$badge_number = 'SA-1'$$)),
  ('their badge is changed by the member function', 'service', t.set_badge(t.a(), t.uid('a_admin2'), 'SA-2', t.uid('a_admin'))),
  ('their membership is written again with the same role and status', null, t.mem(t.a(), 'a_admin2', $$role = 'Administrator', status = 'active'$$)),
  ('ANOTHER member of the organization is demoted', null, t.mem(t.a(), 'a_admin', $$role = 'Supervisor'$$)),
  ('another member of the organization is removed', null,
     format('delete from public.memberships where org_id = %L and user_id = %L', t.a(), t.uid('a_invadmin'))),
  ('a Super Administrator of B is demoted in A, where they hold no grant', null, t.mem(t.a(), 'ab_admin', $$role = 'Supervisor'$$)),
  ('a Super Administrator of B is removed from A', null,
     format('delete from public.memberships where org_id = %L and user_id = %L', t.a(), t.uid('ab_admin')))) v(what, actor, q)
order by what;
select t.seq('[D-1 c3] an Administrator of two organizations holding the grant in both loses it only where the role ended',
  array['padmin', 'padmin', null, 'ab_admin'],
  array[t.give(t.a(), 'ab_admin'), t.give(t.b(), 'ab_admin'), t.mem(t.b(), 'ab_admin', $$status = 'deactivated'$$),
        t.must(format('select public.is_org_super_admin(%L) and not public.is_org_super_admin(%L)', t.a(), t.b()))],
  $$ select t.grants() = 'org_a:ab_admin' $$);

-- ---------------------------------------------------------------------------
-- Criterion 4: audit
-- ---------------------------------------------------------------------------

select t.seq('[D-1 c4] a grant given writes one audit row: the organization, super_admin.grant, target the user id, actor the platform administrator',
  array['padmin'], array[t.give(t.a(), 'a_admin')],
  format($$ select t.grant_audit() = 'grant org_a:a_admin by padmin'
               and (select count(*) = 1 from public.audit_log where action = 'super_admin.grant' and org_id = %L and target = %L and actor_id = %L) $$,
         t.a(), t.uid('a_admin')::text, t.uid('padmin')));
select t.seq('[D-1 c4] a grant taken writes one more: super_admin.revoke, by the platform administrator who took it',
  array['padmin', 'padmin2'], array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin', false)],
  $$ select t.grant_audit() = 'grant org_a:a_admin by padmin > revoke org_a:a_admin by padmin2' $$);
select t.seq('[D-1 c4] giving a grant that exists and taking one that does not write no audit row',
  array['padmin', 'padmin2', 'padmin', 'padmin'],
  array[t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin2', false), t.give(t.b(), 'a_admin', false)],
  $$ select t.grant_audit() = 'grant org_a:a_admin by padmin' $$);
select t.seq('[D-1 c4] the audit rows of two organizations carry their own organization',
  array['padmin', 'padmin'], array[t.give(t.a(), 'a_admin'), t.give(t.b(), 'b_admin')],
  $$ select t.grant_audit() = 'grant org_a:a_admin by padmin > grant org_b:b_admin by padmin' $$);

select t.seq(format('[D-1 c4] a grant that ends because %s writes one super_admin.revoke row for that organization and user', what),
  array['padmin', actor], array[t.give(t.a(), 'a_admin2'), away],
  $$ select t.grant_audit_what() = 'grant org_a:a_admin2 > revoke org_a:a_admin2' $$)
from t.ends order by k;
select t.seq(format('[D-1 c4] ... with no actor when there is no signed-in caller (%s)', k),
  array['padmin', null], array[t.give(t.a(), 'a_admin2'), away],
  $$ select t.grant_audit() = 'grant org_a:a_admin2 by padmin > revoke org_a:a_admin2 by nobody' $$)
from t.ends where actor is null order by k;
select t.seq(format('[D-1 c4] ... and becoming an Administrator again writes nothing (%s)', k),
  array['padmin', actor, actor], array[t.give(t.a(), 'a_admin2'), away, back],
  $$ select t.grant_audit_what() = 'grant org_a:a_admin2 > revoke org_a:a_admin2' $$)
from t.ends order by k;
select t.seq('[D-1 c4] a grant that ends with the account writes one super_admin.revoke row whose target is still the user id',
  array['padmin', null], array[t.give(t.a(), 'a_admin2'), format('delete from auth.users where id = %L', t.uid('a_admin2'))],
  format($$ select t.grant_audit_what() = 'grant org_a:a_admin2 > revoke org_a:a_admin2'
               and (select count(*) = 1 from public.audit_log where action = 'super_admin.revoke' and org_id = %L and target = %L) $$,
         t.a(), t.uid('a_admin2')::text));
select t.seq(format('[D-1 c4] the role of an Administrator WITHOUT the grant ending writes no super_admin row (%s)', k),
  array[actor], array[away], $$ select t.grant_audit() = '' $$)
from t.ends where k in ('role', 'off fn', 'gone') order by k;
select t.seq('[D-1 c4][D-1 c12] the audit rows of a grant are read by the organization''s Administrators and not by another organization''s',
  array['padmin', 'a_admin2', 'b_admin'],
  array[t.give(t.a(), 'a_admin'),
        t.must('select count(*) = 1 from public.audit_log where action = ''super_admin.grant'''),
        t.must('select count(*) = 0 from public.audit_log where action like ''super_admin.%''')],
  'select true');

rollback;
select 'done';
