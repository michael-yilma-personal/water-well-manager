-- Task D-1, validation of criteria 1 to 4 (the Super Administrator grant):
-- what 62_super_admins.sql does not pin down. Written after the migration
-- existed, from the criteria and from the question "what should end the
-- grant, or must not give it, and is not tried yet". Check names carry
-- [D-1 cN] for acceptance criterion N.
--
--   1. More ends of the role (criterion 3): the membership set back to
--      'invited' and accepted again; a member with records removed through
--      the member function (which deactivates instead of removing); an
--      account with grants in two organizations deleted; every membership of
--      an organization removed at once; a ban in the founding organization
--      and outside it; a membership row pointed at another account or
--      organization.
--   2. One fact about the whole table after a long story: every grant row
--      belongs to a membership that is an active Administrator's, and no
--      grant came back.
--   3. What is NOT an end (criterion 3 lists the ends): the platform
--      administrator who gave the grant leaving.
--   4. NULL arguments of the two platform functions (criterion 1), and other
--      statement shapes against the table (criterion 2).
--   5. Audit (criterion 4): exactly one row per grant ended, for each of the
--      ends above.
--
-- ASSUMED where the criteria leave a choice or are silent:
--   * platform_set_super_admin with a NULL p_super: the criteria do not say.
--     Asserted: it neither gives nor takes (refused with 22023, or nothing
--     happens).
--   * Pointing a membership row at another account or organization is done by
--     no function of the product. Asserted: however it ends (refused, or
--     carried out), the other account or organization has no grant.
--   * A ban outside the founding organization leaves the membership as it is
--     (Phase 1: only the founding membership follows the ban), so the grant
--     stays with it. Asserted only as "the grant is there exactly when the
--     membership is still an active Administrator's".
-- plan: 41
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql
\ir inc/members.sql

create table t.founding as select id from public.organizations where is_founding;
grant select on t.founding to public;
create function t.f() returns uuid language sql stable as $$ select id from t.founding $$;

-- More of a cast: a second Administrator of A; an Administrator of both
-- organizations; a second platform administrator; and an Administrator of the
-- founding organization, whose membership follows the legacy profile and the
-- account's ban. None of them has written a record, so their accounts can be
-- deleted. (a_admin wrote one before becoming Administrator.) a_keeper is an
-- Administrator of A who never holds the grant and never changes, so that the
-- last-administrator rule is never in the way of a story.
create table t.more (actor text, org text, primary key (actor, org));
insert into t.more values ('a_admin2', 'org_a'), ('a_keeper', 'org_a'), ('ab_admin', 'org_a'), ('ab_admin', 'org_b');
insert into auth.users (id, email) select distinct t.uid(actor), actor || '@db-test.invalid' from t.more;
delete from public.memberships where user_id in (select t.uid(actor) from t.more);
insert into public.memberships (org_id, user_id, role, status)
  select t.uid(org), t.uid(actor), 'Administrator', 'active' from t.more;
insert into auth.users (id, email) values (t.uid('padmin2'), 'padmin2@db-test.invalid'), (t.uid('f_admin'), 'f_admin@db-test.invalid');
delete from public.memberships where user_id = t.uid('padmin2');
insert into public.platform_admins (user_id) values (t.uid('padmin2'));
update public.profiles set role = 'Administrator' where id = t.uid('f_admin');
insert into t.labels
  select t.uid(actor), actor from (select actor from t.accounts union select actor from t.more
                                   union select 'padmin2' union select 'f_admin') x
  union all select t.a(), 'org_a' union all select t.b(), 'org_b' union all select t.f(), 'founding';

select t.ok('[D-1 setup] a new account made Administrator through its legacy profile is an active Administrator of the founding organization',
  $$ select t.mo('f_admin', t.f()) like 'Administrator/active/%' $$);
select t.ok('[D-1 setup] nobody holds the grant, and no audit row about grants exists',
  $$ select t.grants() = '' and t.grant_audit() = '' $$);

create function t.mem(org uuid, actor text, setc text) returns text language sql stable as $$
  select format('update public.memberships set %s where org_id = %L and user_id = %L', setc, org, t.uid(actor)) $$;
create function t.grant_audit_what() returns text language sql stable as $$
  select regexp_replace(t.grant_audit(), ' by [^ ]+', '', 'g') $$;

-- ---------------------------------------------------------------------------
-- 1. More ends of the role
-- ---------------------------------------------------------------------------

select t.seq('[D-1 c3][c4] a Super Administrator whose membership is set back to invited loses the grant (one revoke), and accepting the invitation again does not bring it back',
  array['padmin', null, 'a_admin2', 'a_admin2'],
  array[t.give(t.a(), 'a_admin2'), t.mem(t.a(), 'a_admin2', $$status = 'invited'$$),
        format('select public.accept_membership(%L)', t.a()),
        t.must(format('select public.is_org_admin(%1$L) and not public.is_org_super_admin(%1$L)', t.a()))],
  $$ select t.grants() = '' and t.grant_audit_what() = 'grant org_a:a_admin2 > revoke org_a:a_admin2' $$);

select t.seq('[D-1 c3][c4] a Super Administrator who has logged records, removed through the member function, is deactivated instead: the grant is gone all the same (one revoke)',
  array['padmin', 'service'],
  array[t.give(t.a(), 'a_admin'), t.remove(t.a(), t.uid('a_admin'), t.uid('a_admin2'))],
  $$ select t.mo('a_admin', t.a()) like 'Administrator/deactivated/%' and t.grants() = ''
        and t.grant_audit_what() = 'grant org_a:a_admin > revoke org_a:a_admin' $$);
select t.seq_throws('[D-1 c3][c6] ... and reactivated by the member function, that Administrator cannot delete a record: 42501',
  array['padmin', 'service', 'service', 'a_admin'],
  array[t.give(t.a(), 'a_admin'), t.remove(t.a(), t.uid('a_admin'), t.uid('a_admin2')),
        t.set_status(t.a(), t.uid('a_admin'), 'active', t.uid('a_admin2')),
        format('select public.office_delete_record(''pipe_record'', %L, ''Logged twice'')', t.rid('pipe_records', 'a_driller'))], '42501');

select t.seq('[D-1 c3][c4] an account holding the grant in two organizations is deleted: both grants are gone, one revoke for each organization',
  array['padmin', 'padmin', null],
  array[t.give(t.a(), 'ab_admin'), t.give(t.b(), 'ab_admin'), format('delete from auth.users where id = %L', t.uid('ab_admin'))],
  format($$ select t.grants() = ''
               and (select count(*) from public.audit_log where action = 'super_admin.revoke' and target = %1$L) = 2
               and (select count(*) from public.audit_log where action = 'super_admin.revoke' and target = %1$L and org_id = %2$L) = 1
               and (select count(*) from public.audit_log where action = 'super_admin.revoke' and target = %1$L and org_id = %3$L) = 1 $$,
         t.uid('ab_admin')::text, t.a(), t.b()));

select t.seq('[D-1 c3][c4] every membership of an organization removed in one statement: each of its grants is gone with one revoke, and another organization''s grant stays',
  array['padmin', 'padmin', 'padmin', null],
  array[t.give(t.b(), 'b_admin'), t.give(t.b(), 'ab_admin'), t.give(t.a(), 'a_admin'),
        format('delete from public.memberships where org_id = %L', t.b())],
  $$ select t.grants() = 'org_a:a_admin'
        and t.grant_audit_what() in ('grant org_b:b_admin > grant org_b:ab_admin > grant org_a:a_admin > revoke org_b:b_admin > revoke org_b:ab_admin',
                                     'grant org_b:b_admin > grant org_b:ab_admin > grant org_a:a_admin > revoke org_b:ab_admin > revoke org_b:b_admin') $$);

-- A ban. In the founding organization the membership follows it.
select t.seq('[D-1 c3][c4] in the founding organization a ban ends the grant with exactly one revoke, and the unban writes nothing more',
  array['padmin', null, null],
  array[t.give(t.f(), 'f_admin'),
        format('update auth.users set banned_until = now() + interval ''876000 hours'' where id = %L', t.uid('f_admin')),
        format('update auth.users set banned_until = null where id = %L', t.uid('f_admin'))],
  $$ select t.grants() = '' and t.mo('f_admin', t.f()) like 'Administrator/active/%'
        and t.grant_audit() = 'grant founding:f_admin by padmin > revoke founding:f_admin by nobody' $$);
select t.seq('[D-1 c3][c4] in the founding organization the legacy profile made a Supervisor ends the grant with exactly one revoke, and made an Administrator again writes nothing more',
  array['padmin', null, null],
  array[t.give(t.f(), 'f_admin'),
        format('update public.profiles set role = ''Supervisor'' where id = %L', t.uid('f_admin')),
        format('update public.profiles set role = ''Administrator'' where id = %L', t.uid('f_admin'))],
  $$ select t.grants() = '' and t.mo('f_admin', t.f()) like 'Administrator/active/%'
        and t.grant_audit() = 'grant founding:f_admin by padmin > revoke founding:f_admin by nobody' $$);
select t.seq('[D-1 c3] outside the founding organization a ban of the account: the grant is there exactly when the membership is still an active Administrator''s',
  array['padmin', null],
  array[t.give(t.a(), 'a_admin2'),
        format('update auth.users set banned_until = now() + interval ''876000 hours'' where id = %L', t.uid('a_admin2'))],
  $$ select case when t.grants_follow_roles() <> 'true' then 'a grant without an active Administrator: ' || t.grants_follow_roles()
                 when (t.grants() = 'org_a:a_admin2') is distinct from (t.mo('a_admin2', t.a()) like 'Administrator/active/%')
                   then 'grants: ' || t.grants() || ', membership: ' || t.mo('a_admin2', t.a())
                 else 'true' end $$);

-- A membership row pointed elsewhere. No function of the product does this.
select t.seq(format('[D-1 c3] a Super Administrator''s membership row pointed at %s gives that %s no grant', what, what2),
  array['padmin', null],
  array[t.give(t.a(), 'a_admin2'), t.mem(t.a(), 'a_admin2', setc)],
  format($$ select case when exists (select 1 from public.super_admins where %s) then 'the grant followed: ' || t.grants()
                        when t.grants_follow_roles() <> 'true' then 'a grant without an active Administrator: ' || t.grants_follow_roles()
                        else 'true' end $$, bad), array['23503', '23505', '42501'])
from (values
  ('another account', 'account',
     format('user_id = %L', t.uid('stranger')), format('user_id = %L', t.uid('stranger'))),
  ('another organization', 'organization',
     format('org_id = %L', t.uid('org_b')), format('org_id = %L and user_id = %L', t.uid('org_b'), t.uid('a_admin2')))) v(what, what2, setc, bad)
order by what;

-- ---------------------------------------------------------------------------
-- 2. After a long story, the whole table
-- ---------------------------------------------------------------------------

create function t.story() returns text[] language sql stable as $$
  select array[
    t.give(t.a(), 'a_admin'), t.give(t.a(), 'a_admin2'), t.give(t.a(), 'ab_admin'), t.give(t.b(), 'ab_admin'),
    t.give(t.b(), 'b_admin'), t.give(t.f(), 'f_admin'),
    -- each of these ends one role
    t.set_role(t.a(), t.uid('a_admin2'), 'Supervisor', t.uid('a_keeper')),
    t.mem(t.a(), 'ab_admin', $s$status = 'deactivated'$s$),
    t.mem(t.b(), 'b_admin', $s$status = 'invited'$s$),
    format('update auth.users set banned_until = now() + interval ''876000 hours'' where id = %L', t.uid('f_admin')),
    t.remove(t.a(), t.uid('a_admin'), t.uid('a_keeper'))]
$$;
create function t.story_back() returns text[] language sql stable as $$
  select array[
    t.set_role(t.a(), t.uid('a_admin2'), 'Administrator', t.uid('a_keeper')),
    t.mem(t.a(), 'ab_admin', $s$status = 'active'$s$),
    t.mem(t.b(), 'b_admin', $s$status = 'active'$s$),
    format('update auth.users set banned_until = null where id = %L', t.uid('f_admin')),
    t.set_status(t.a(), t.uid('a_admin'), 'active', t.uid('a_keeper'))]
$$;
create function t.story_actors(n int) returns text[] language sql immutable as $$
  -- The six grants are given by the platform administrator; everything after
  -- them has no signed-in caller (the member functions are called with the
  -- service key, the rest by the connecting role).
  select array(select case when i <= 6 then 'padmin' end from generate_series(1, n) i) $$;

select t.seq('[D-1 c3] six grants, then five roles end in five different ways: only the grant whose role did not end is left, and every grant row is an active Administrator''s',
  t.story_actors(11), t.story(),
  $$ select case when t.grants_follow_roles() <> 'true' then 'a grant without an active Administrator: ' || t.grants_follow_roles()
                 when t.grants() <> 'org_b:ab_admin' then 'grants: ' || t.grants() else 'true' end $$);
select t.seq('[D-1 c3] ... and with all five Administrators again, none of the five grants came back',
  t.story_actors(16), t.story() || t.story_back(),
  $$ select case when (select count(*) from public.memberships m
                       where m.status = 'active' and m.role = 'Administrator'
                         and (m.org_id, m.user_id) in ((t.a(), t.uid('a_admin')), (t.a(), t.uid('a_admin2')), (t.a(), t.uid('ab_admin')),
                                                       (t.b(), t.uid('b_admin')), (t.f(), t.uid('f_admin')))) <> 5
                   then 'not checked: not all five are active Administrators again'
                 when t.grants() <> 'org_b:ab_admin' then 'grants: ' || t.grants() else 'true' end $$);
select t.seq('[D-1 c4] ... and the audit log holds six grants and five revokes, one for each role that ended, and nothing for becoming an Administrator again',
  t.story_actors(16), t.story() || t.story_back(),
  $$ select (select count(*) from public.audit_log where action = 'super_admin.grant') = 6
        and (select count(*) from public.audit_log where action = 'super_admin.revoke') = 5
        and (select count(distinct (org_id, target)) from public.audit_log where action = 'super_admin.revoke') = 5
        and not exists (select 1 from public.audit_log where action = 'super_admin.revoke' and org_id = t.b() and target = t.uid('ab_admin')::text) $$);

-- ---------------------------------------------------------------------------
-- 3. What is not an end of the role
-- ---------------------------------------------------------------------------

select t.seq('[D-1 c3] the platform administrator who gave the grant leaves (no longer a platform administrator, account deleted): the grant stays, and its holder is still a Super Administrator',
  array['padmin2', null, null, 'a_admin2'],
  array[t.give(t.a(), 'a_admin2'),
        format('delete from public.platform_admins where user_id = %L', t.uid('padmin2')),
        format('delete from auth.users where id = %L', t.uid('padmin2')),
        t.must(format('select public.is_org_super_admin(%L)', t.a()))],
  $$ select t.grants() = 'org_a:a_admin2' and (select count(*) from public.audit_log where action = 'super_admin.revoke') = 0 $$);
select t.seq_throws('[D-1 c1] an account that is no longer a platform administrator cannot give the grant: 42501',
  array[null, 'padmin2'],
  array[format('delete from public.platform_admins where user_id = %L', t.uid('padmin2')), t.give(t.a(), 'a_admin2')], '42501');
select t.seq('[D-1 c1] ... nor take away one it gave while it was (the grant is still there)',
  array['padmin2', null, 'padmin2'],
  array[t.give(t.a(), 'a_admin2'), format('delete from public.platform_admins where user_id = %L', t.uid('padmin2')),
        t.give(t.a(), 'a_admin2', false)],
  $$ select t.grants() = 'org_a:a_admin2' $$, array['42501']);
select t.seq('[D-1 c3] a Super Administrator of A who is ALSO made a member of B as a Supervisor keeps the grant in A and has none in B',
  array['padmin', null, 'a_admin2'],
  array[t.give(t.a(), 'a_admin2'),
        format('insert into public.memberships (org_id, user_id, role, status) values (%L, %L, ''Supervisor'', ''active'')', t.b(), t.uid('a_admin2')),
        t.must(format('select public.is_org_super_admin(%L) and not public.is_org_super_admin(%L)', t.a(), t.b()))],
  $$ select t.grants() = 'org_a:a_admin2' $$);

-- ---------------------------------------------------------------------------
-- 4. NULL arguments, and other statement shapes against the table
-- ---------------------------------------------------------------------------

select t.throws(format('[D-1 c1] platform_set_super_admin with %s cannot give a grant: 22023', what), 'padmin',
  format('select public.platform_set_super_admin(%s, %s, true)', org, usr), '22023')
from (values
  ('a NULL organization',      'null', quote_literal(t.uid('a_admin'))),
  ('a NULL user',              quote_literal(t.a()), 'null'),
  ('NULL for both',            'null', 'null')) v(what, org, usr)
order by what;
select t.seq(format('[D-1 c1] platform_set_super_admin with a NULL p_super %s', what),
  actors, stmts, format('select t.grants() = %L and t.grant_audit_what() = %L', want, want_audit), array['22023'])
from (values
  ('gives nothing to an Administrator without the grant', array['padmin'],
     array[format('select public.platform_set_super_admin(%L, %L, null)', t.a(), t.uid('a_admin'))], '', ''),
  ('takes nothing from a Super Administrator', array['padmin', 'padmin'],
     array[t.give(t.a(), 'a_admin'), format('select public.platform_set_super_admin(%L, %L, null)', t.a(), t.uid('a_admin'))],
     'org_a:a_admin', 'grant org_a:a_admin')) v(what, actors, stmts, want, want_audit)
order by what;
select t.seq('[D-1 c1] taking a grant with a NULL organization or a NULL user takes nobody''s grant and is not an error',
  array['padmin', 'padmin', 'padmin', 'padmin', 'padmin'],
  array[t.give(t.a(), 'a_admin'), t.give(t.b(), 'b_admin'),
        format('select public.platform_set_super_admin(null, %L, false)', t.uid('a_admin')),
        format('select public.platform_set_super_admin(%L, null, false)', t.a()),
        'select public.platform_set_super_admin(null, null, false)'],
  $$ select t.grants() = 'org_a:a_admin, org_b:b_admin' and t.grant_audit_what() = 'grant org_a:a_admin > grant org_b:b_admin' $$);
select t.throws(format('[D-1 c1] %s calling platform_set_super_admin with every argument NULL is told 42501, before anything else', what), actor,
  'select public.platform_set_super_admin(null, null, null)', '42501')
from (values ('a_admin', 'an Administrator'), ('a_super', 'a Supervisor'), ('service', 'the service role'), ('anon', 'a signed-out client')) v(actor, what)
order by actor;
select t.seq('[D-1 c1] platform_super_admins(NULL) returns no row to a platform administrator, whoever holds a grant',
  array['padmin', 'padmin'],
  array[t.give(t.a(), 'a_admin'), t.must('select count(*) = 0 from public.platform_super_admins(null)')], 'select true');
select t.throws('[D-1 c1] platform_super_admins(NULL) is refused with 42501 for an Administrator', 'a_admin',
  'select * from public.platform_super_admins(null)', '42501');

-- Criterion 2 with the statement shapes 62 does not try.
select t.seq(format('[D-1 c2] %s cannot %s', who, what),
  array['padmin', actor], array[t.give(t.a(), 'a_admin'), stmt],
  format($$ select t.grants() = 'org_a:a_admin' and (select granted_by = %L from public.super_admins) $$, t.uid('padmin')),
  array['42501'])
from (values ('a_admin', 'a Super Administrator'), ('a_admin2', 'an Administrator'), ('padmin', 'a platform administrator, past the function')) a(actor, who)
cross join lateral (values
  ('rewrite a grant with an upsert (INSERT ... ON CONFLICT DO UPDATE)',
     format('insert into public.super_admins (org_id, user_id, granted_by) values (%L, %L, %L) on conflict (org_id, user_id) do update set granted_by = excluded.granted_by, granted_at = now() - interval ''1 year''',
            t.a(), t.uid('a_admin'), t.uid(a.actor))),
  ('give a colleague the grant by copying a row (INSERT ... SELECT)',
     format('insert into public.super_admins (org_id, user_id, granted_by) select org_id, %L, granted_by from public.super_admins', t.uid('a_admin2'))),
  ('empty the table (TRUNCATE)', 'truncate public.super_admins')) v(what, stmt)
order by actor, what;

rollback;
select 'done';
