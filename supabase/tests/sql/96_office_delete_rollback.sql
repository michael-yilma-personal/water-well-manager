-- Task D-1, criterion 13 (migration hygiene): drill_office_delete applied
-- again, rolled back and rolled forward, inside one transaction that is
-- rolled back.
--
--   "Re-runnable"                  a second application changes nothing in
--                                  the catalog and keeps an office deletion
--                                  that was already made
--   "the rollback removes what     the five functions, the super_admins table
--    it added and follows the      and the two columns are gone, nothing else
--    existing rollback             is: the record tables and memberships behave
--    conventions"                  as before the migration; the script can be
--                                  run twice; rows of the record tables are not
--                                  removed
--
-- Here, where only one database exists (CI), "what it added" is checked by
-- name. supabase/tests/local.sh compares the whole catalog with a snapshot
-- taken before the migration was ever applied.
--
-- Not asserted, because the criteria do not say: whether a record deleted
-- from the office is live or deleted after the rollback (its deleted_by and
-- delete_reason are gone with the columns either way), and whether the audit
-- rows remain.
--
-- The grants go with the table: rolled forward again nobody is a Super
-- Administrator until a platform administrator says so again. That follows
-- from "removes what it added", and is checked.
--
-- run.sh passes the file paths as psql variables and refuses to run this file
-- when one of them is missing or contains transaction control.
-- plan: 55
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/catalog.sql

create table t.kinds (kind text primary key, tbl text not null, col text not null);
insert into t.kinds values
  ('pipe_record',    'pipe_records',    'formation'),
  ('drilling_event', 'drilling_events', 'title');
grant select on t.kinds to public;

create function t.has_col(tbl text, col text) returns boolean language sql stable as $$
  select exists (select 1 from pg_attribute where attrelid = to_regclass('public.' || tbl) and attname = col and not attisdropped) $$;
create function t.office_fns() returns text language sql stable as $$
  select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text), 'none')
  from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('office_delete_record', 'office_restore_record', 'is_org_super_admin', 'platform_set_super_admin', 'platform_super_admins') $$;
-- Who holds the grant, read without naming a table that may not exist:
-- '<org>:<user>, ...', 'nobody', or 'no table'.
create function t.grants() returns text language plpgsql stable as $f$
declare r text;
begin
  if to_regclass('public.super_admins') is null then return 'no table'; end if;
  execute $q$ select coalesce(string_agg(org_id::text || ':' || user_id::text || ':' || coalesce(granted_by::text, '-') || ':' || granted_at::text, ', '
                                        order by org_id, user_id), 'nobody') from public.super_admins $q$ into r;
  return r;
end
$f$;
create function t.give(org text, actor text) returns text language sql stable as $$
  select format('select public.platform_set_super_admin(%L, %L, true)', t.uid(org), t.uid(actor)) $$;
-- deleted_at / deleted_by / delete_reason of one fixture record, read without
-- naming a column that may not exist.
create function t.del3(tbl text, tag text) returns text language plpgsql stable as $f$
declare j jsonb;
begin
  execute format('select to_jsonb(r) from public.%I r where id = %L', tbl, t.rid(tbl, tag)) into j;
  return format('%s/%s/%s', case when j ->> 'deleted_at' is null then 'live' else 'deleted' end,
                coalesce(j ->> 'deleted_by', '-'), coalesce(j ->> 'delete_reason', '-'));
end
$f$;

select t.ok('[D-1 c13] precondition: the migration is applied (the five functions, the super_admins table and all four columns exist): ' || t.office_fns(),
  $$ select to_regprocedure('public.office_delete_record(text,uuid,text)') is not null
        and to_regprocedure('public.office_restore_record(text,uuid)') is not null
        and to_regprocedure('public.is_org_super_admin(uuid)') is not null
        and to_regprocedure('public.platform_set_super_admin(uuid,uuid,boolean)') is not null
        and to_regprocedure('public.platform_super_admins(uuid)') is not null
        and to_regclass('public.super_admins') is not null
        and t.has_col('pipe_records', 'deleted_by') and t.has_col('pipe_records', 'delete_reason')
        and t.has_col('drilling_events', 'deleted_by') and t.has_col('drilling_events', 'delete_reason') $$);

-- Two grants and an office deletion made before the second application, and
-- a rig deletion.
select t.did(format('[D-1 c13] setup: a platform administrator makes the Administrator of %s a Super Administrator', org), 'padmin',
  t.give(org, actor), 1)
from (values ('org_a', 'a_admin'), ('org_b', 'b_admin')) v(org, actor) order by org;
select t.did(format('[D-1 c13] setup: the Super Administrator deletes a %s from the office', kind), 'a_admin',
  format('select public.office_delete_record(%L, %L, ''Before the second application'')', kind, t.rid(tbl, 'a_driller')), 1)
from t.kinds order by kind;
select t.did(format('[D-1 c13] setup: a Driller deletes their own %s at the rig', kind), 'a_driller2',
  format('update public.%I set deleted_at = now() where id = %L', tbl, t.rid(tbl, 'a_driller2')), 1)
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Applied a second time
-- ---------------------------------------------------------------------------

select t.keep_catalog('applied');
create table t.counts as
  select 'pipe_records'::text as tbl, count(*) as n from public.pipe_records
  union all select 'drilling_events', count(*) from public.drilling_events;
create table t.granted as select t.grants() as g;
grant select on t.counts, t.granted to public;

\i :mig_drill_office_delete

select t.keep_catalog('twice');
select t.same_catalog('[D-1 c13] a second application of drill_office_delete changes nothing in the catalog', 'applied', 'twice');
select t.ok('[D-1 c13] ... and keeps both grants, with who gave them and when',
  $$ select t.grants() = (select g from t.granted) and (select count(*) = 2 from public.super_admins) $$);
select t.ok(format('[D-1 c13] ... and keeps the office deletion of a %s, with who and why (found: %s)', kind, t.del3(tbl, 'a_driller')),
  format($$ select t.del3(%L, 'a_driller') = %L $$, tbl, format('deleted/%s/Before the second application', t.uid('a_admin'))))
from t.kinds order by kind;
select t.ok(format('[D-1 c13] ... and leaves a rig deletion of a %s unstamped, and a live one live', kind),
  format($$ select t.del3(%1$L, 'a_driller2') = 'deleted/-/-' and t.del3(%1$L, 'a_logger') = 'live/-/-' $$, tbl))
from t.kinds order by kind;
select t.rows(format('[D-1 c13] ... the functions still work after the second application: the %s is restored', kind), 'a_admin',
  format('select public.office_restore_record(%L, %L)', kind, t.rid(tbl, 'a_driller')), 1)
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Rolled back
-- ---------------------------------------------------------------------------

\i :rollback_drill_office_delete

select t.ok('[D-1 c13] after the rollback: none of the five functions is left in public (left: ' || t.office_fns() || ')',
  $$ select t.office_fns() = 'none' $$);
select t.ok('[D-1 c13] after the rollback: the super_admins table is gone, and no policy of that name is left',
  $$ select t.grants() = 'no table'
        and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'super_admins') $$);
select t.ok(format('[D-1 c13] after the rollback: %s has neither deleted_by nor delete_reason', tbl),
  format($$ select not t.has_col(%1$L, 'deleted_by') and not t.has_col(%1$L, 'delete_reason') $$, tbl))
from t.kinds order by tbl;
select t.ok(format('[D-1 c13] after the rollback: %s keeps deleted_at, modified_at and every row', tbl),
  format($$ select t.has_col(%1$L, 'deleted_at') and t.has_col(%1$L, 'modified_at')
               and (select count(*) from public.%1$I) = (select n from t.counts where tbl = %1$L) and (select n from t.counts where tbl = %1$L) >= 10 $$, tbl))
from t.kinds order by tbl;
select t.ok('[D-1 c13] after the rollback: no trigger on a record table calls a function that no longer exists, and the guard and touch triggers of earlier migrations are in place',
  $$ select (select count(*) from pg_trigger tg
             where not tg.tgisinternal and tg.tgrelid in ('public.pipe_records'::regclass, 'public.drilling_events'::regclass)
               and tg.tgname in ('pipe_records_guard_update', 'pipe_records_touch_modified_at', 'drilling_events_touch_modified_at')
               and tg.tgenabled <> 'D') = 3
        and not exists (select 1 from pg_trigger tg where not tg.tgisinternal
                          and tg.tgrelid in ('public.pipe_records'::regclass, 'public.drilling_events'::regclass)
                          and not exists (select 1 from pg_proc p where p.oid = tg.tgfoid)) $$);

select t.ok('[D-1 c13] after the rollback: no trigger on memberships, profiles or accounts calls a function that no longer exists',
  $$ select not exists (select 1 from pg_trigger tg where not tg.tgisinternal
                          and tg.tgrelid in ('public.memberships'::regclass, 'public.profiles'::regclass, 'auth.users'::regclass)
                          and not exists (select 1 from pg_proc p where p.oid = tg.tgfoid)) $$);

-- Memberships behave as they did before the migration: the role of someone
-- who was a Super Administrator can end in every way.
select t.rows(format('[D-1 c13] after the rollback: %s', what), actor, q, 1)
from (values
  ('a former Super Administrator can be demoted', null,
     format('update public.memberships set role = ''Supervisor'' where org_id = %L and user_id = %L', t.uid('org_b'), t.uid('b_admin'))),
  ('a former Super Administrator can be deactivated', null,
     format('update public.memberships set status = ''deactivated'' where org_id = %L and user_id = %L', t.uid('org_b'), t.uid('b_admin'))),
  ('a former Super Administrator''s membership can be removed', null,
     format('delete from public.memberships where org_id = %L and user_id = %L', t.uid('org_b'), t.uid('b_admin'))),
  ('a former Super Administrator''s account can be deleted', null,
     format('delete from auth.users where id = %L', t.uid('b_admin'))),
  ('the member function still changes a role', 'service',
     format('select public.saas_set_member_role(%L, %L, ''Administrator'', %L)', t.uid('org_a'), t.uid('a_super'), t.uid('a_admin')))) v(what, actor, q)
order by what;

-- The record tables behave as they did before the migration.
select t.rows(format('[D-1 c13] after the rollback: the field app''s upsert of a %s goes through', kind), 'a_logger',
  t.ins(tbl, t.rid(tbl, 'a_logger'), t.rid('boreholes', 'a_logger'), t.uid('a_logger'))
    || format(' on conflict (id) do update set %I = ''resent'', deleted_at = excluded.deleted_at', col), 1)
from t.kinds order by kind;
select t.rows(format('[D-1 c13] after the rollback: a new %s is uploaded', kind), 'a_logger',
  t.ins(tbl, t.uid('after rollback ' || kind), t.rid('boreholes', 'a_logger'), t.uid('a_logger')), 1)
from t.kinds order by kind;
select t.rows(format('[D-1 c13] after the rollback: the author soft-deletes their own %s', kind), 'a_logger',
  format('update public.%I set deleted_at = now() where id = %L', tbl, t.rid(tbl, 'a_logger')), 1)
from t.kinds order by kind;
select t.rows(format('[D-1 c13] after the rollback: the author takes back their own rig deletion of a %s', kind), 'a_driller2',
  format('update public.%I set deleted_at = null where id = %L', tbl, t.rid(tbl, 'a_driller2')), 1)
from t.kinds order by kind;
select t.throws('[D-1 c13] after the rollback: an Administrator still cannot soft-delete someone else''s pipe record', 'a_admin',
  format('update public.pipe_records set deleted_at = now() where id = %L', t.rid('pipe_records', 'a_logger')), '42501');
select t.ok('[D-1 c13] after the rollback: a Supervisor still corrects a pipe record and is stamped as editor', 'a_super',
  format('with u as (update public.pipe_records set formation = ''Dolerite'' where id = %L returning edited_by) select edited_by = %L from u',
         t.rid('pipe_records', 'a_logger'), t.uid('a_super')));
select t.throws(format('[D-1 c13] after the rollback: nobody can DELETE a %s', kind), 'a_admin',
  format('delete from public.%I where id = %L', tbl, t.rid(tbl, 'a_logger')), '42501')
from t.kinds order by kind;

-- The rollback conventions: a script that can be run again.
select t.keep_catalog('rolled back');

\i :rollback_drill_office_delete

select t.keep_catalog('rolled back twice');
select t.same_catalog('[D-1 c13] the rollback script run a second time changes nothing', 'rolled back', 'rolled back twice');

-- ---------------------------------------------------------------------------
-- Rolled forward again
-- ---------------------------------------------------------------------------

\i :mig_drill_office_delete

select t.keep_catalog('forward');
select t.same_catalog('[D-1 c13] rolled forward again, the catalog is what it was with the migration applied', 'applied', 'forward');
select t.ok(format('[D-1 c13] rolled forward again: deleted_by and delete_reason are null on every row of %s', tbl),
  format($$ select count(*) > 0 and bool_and((to_jsonb(r) ->> 'deleted_by') is null and (to_jsonb(r) ->> 'delete_reason') is null
                                              and to_jsonb(r) ? 'deleted_by' and to_jsonb(r) ? 'delete_reason')
            from public.%I r $$, tbl))
from t.kinds order by tbl;
select t.ok('[D-1 c13] rolled forward again: nobody holds the grant (it went with the table)',
  $$ select t.grants() = 'nobody' $$);
select t.throws(format('[D-1 c13][D-1 c6] rolled forward again: the Administrator who WAS a Super Administrator is refused when deleting a %s: 42501', kind), 'a_admin',
  format('select public.office_delete_record(%L, %L, ''Without the grant'')', kind, t.rid(tbl, 'a_super')), '42501')
from t.kinds order by kind;
select t.did('[D-1 c13] rolled forward again: a platform administrator gives the grant again', 'padmin', t.give('org_a', 'a_admin'), 1);
select t.did(format('[D-1 c13] rolled forward again: the Super Administrator deletes a %s from the office', kind), 'a_admin',
  format('select public.office_delete_record(%L, %L, ''After rolling forward'')', kind, t.rid(tbl, 'a_super')), 1)
from t.kinds order by kind;
select t.ok(format('[D-1 c13] ... and it is stored with who and why (found: %s)', t.del3(tbl, 'a_super')),
  format($$ select t.del3(%L, 'a_super') = %L $$, tbl, format('deleted/%s/After rolling forward', t.uid('a_admin'))))
from t.kinds order by kind;
select t.throws(format('[D-1 c13] ... a rig deletion of a %s is still not restorable from the office: OD001', kind), 'a_admin',
  format('select public.office_restore_record(%L, %L)', kind, t.rid(tbl, 'a_driller2')), 'OD001')
from t.kinds order by kind;

rollback;
select 'done';
