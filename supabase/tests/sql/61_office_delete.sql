-- Task D-1: office deletion of records (migration drill_office_delete).
-- A Super Administrator (an active Administrator of the organization whom the
-- platform administrator has given the grant; see 62_super_admins.sql) may
-- delete and restore a pipe record or a drilling event from the office, as a
-- soft delete with a required reason. An Administrator without the grant may
-- not. Check names carry
-- [D-1 cN] for acceptance criterion N of the task (criteria 5 to 13; the grant itself, criteria 1 to 4, is in 62_super_admins.sql).
--
--   public.office_delete_record(p_kind text, p_id uuid, p_reason text) returns void
--   public.office_restore_record(p_kind text, p_id uuid) returns void
--   p_kind: 'pipe_record' | 'drilling_event'
--   pipe_records and drilling_events gain deleted_by uuid, delete_reason text
--
-- Written from the criteria before the migration existed.
--
-- ASSUMED where the criteria leave a choice or are silent:
--   * Criterion 9 names the contents of audit_log.details, not its keys. The
--     keys asserted are `borehole_id` and `reason`, and for a restore also
--     `deleted_by` and `deleted_at` (the values being undone).
--   * "Trimming" a reason is tested with spaces only. The dashboard's helper
--     trims every kind of white space; whether the function treats a reason of
--     tabs or line breaks alone as blank is not pinned here.
--   * A NULL kind is an unknown kind (22023), a NULL id names no record
--     (42501) and a NULL reason is a blank one (22023): the functions do not
--     answer a NULL argument by silently doing nothing.
--   * A caller who is not a member anywhere and sends an unknown kind may be
--     answered with 42501 or 22023: no record can be looked up without a kind,
--     so "who is refused comes before every other check" does not decide it.
--   * Criterion 10 lets the Developer refuse or ignore a direct write to the
--     two columns. "Refused" here is 42501, as everywhere in this suite; in
--     both cases the stored values must be what they were.
--   * A direct update of deleted_at by a (Super) Administrator on someone else's
--     record that is ALREADY deleted from the office (an attempt to restore it
--     without the function) is refused with 42501 or leaves the three columns
--     as they were (criteria 11 and 12 read together).
--   * Not pinned: the service role writing the two columns directly (it is not
--     "through the API" as a user), and which of SS002 and OD001 a restore of
--     a rig-deleted record gets in a read-only organization.
--
-- How "left exactly as it is" is told apart from "written again with the same
-- values": the touch trigger stamps modified_at with now(), which does not
-- move inside one transaction, so the row's ctid is compared as well. And
-- "modified_at moves" is seen by putting modified_at in the past first.
-- plan: 444
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql

create function t.a() returns uuid language sql immutable as $$ select t.uid('org_a') $$;
create function t.b() returns uuid language sql immutable as $$ select t.uid('org_b') $$;

-- The two kinds, their tables, and a content column the author may change.
create table t.kinds (kind text primary key, tbl text not null, col text not null);
insert into t.kinds values
  ('pipe_record',    'pipe_records',    'formation'),
  ('drilling_event', 'drilling_events', 'title');
grant select on t.kinds to public;

create function t.tbl(kind_ text) returns text language sql stable as $$ select tbl from t.kinds where kind = kind_ $$;
-- The id of the fixture record of that kind in the set `tag`.
create function t.id(kind_ text, tag text) returns uuid language sql stable as $$ select t.rid(t.tbl(kind_), tag) $$;

-- The two calls, as statements.
create function t.del(kind_ text, tag text, reason text default 'Logged twice') returns text language sql stable as $$
  select format('select public.office_delete_record(%L, %L, %L)', kind_, t.id(kind_, tag), reason) $$;
create function t.res(kind_ text, tag text) returns text language sql stable as $$
  select format('select public.office_restore_record(%L, %L)', kind_, t.id(kind_, tag)) $$;

-- More of a cast. In A: a_admin and a_admin2 are the Super Administrators;
-- a_plain is an Administrator WITHOUT the grant; a_lapsed held the grant and
-- was deactivated; a_invadmin was invited as Administrator and has not
-- accepted. ab_admin is an Administrator of both organizations and holds the
-- grant in B only. b_admin is B's Super Administrator.
create table t.more (actor text, org text, status text, primary key (actor, org));
insert into t.more values
  ('a_admin2', 'org_a', 'active'), ('a_plain', 'org_a', 'active'), ('a_lapsed', 'org_a', 'active'),
  ('a_invadmin', 'org_a', 'invited'), ('ab_admin', 'org_a', 'active'), ('ab_admin', 'org_b', 'active');
insert into auth.users (id, email) select distinct t.uid(actor), actor || '@db-test.invalid' from t.more;
delete from public.memberships where user_id in (select t.uid(actor) from t.more);
insert into public.memberships (org_id, user_id, role, status)
  select t.uid(org), t.uid(actor), 'Administrator', status from t.more;

-- The grants, given as they are given: by the platform administrator.
select t.did(format('[D-1 setup] the platform administrator makes %s a Super Administrator of %s', actor, org), 'padmin',
  format('select public.platform_set_super_admin(%L, %L, true)', t.uid(org), t.uid(actor)), 1)
from (values ('a_admin', 'org_a'), ('a_admin2', 'org_a'), ('a_lapsed', 'org_a'), ('b_admin', 'org_b'), ('ab_admin', 'org_b')) v(actor, org)
order by org, actor;
update public.memberships set status = 'deactivated' where org_id = t.a() and user_id = t.uid('a_lapsed');
select t.ok('[D-1 setup] the Super Administrators are a_admin and a_admin2 in A, b_admin and ab_admin in B, and nobody else (a_lapsed''s grant went with the deactivation)',
  format($$ select (select count(*) from public.super_admins) = 4
               and (select count(*) from public.super_admins where org_id = %1$L and user_id in (%3$L, %4$L)) = 2
               and (select count(*) from public.super_admins where org_id = %2$L and user_id in (%5$L, %6$L)) = 2 $$,
         t.a(), t.b(), t.uid('a_admin'), t.uid('a_admin2'), t.uid('b_admin'), t.uid('ab_admin')));

-- A grant row written by hand, past the function and whatever guards the
-- table. If the table refuses even that, there is nothing to get past.
create function t.forge_grant(org uuid, actor text) returns text language sql stable as $$
  select format('do $d$ begin insert into public.super_admins (org_id, user_id, granted_by, granted_at) values (%L, %L, %L, now()); exception when others then null; end $d$',
                org, t.uid(actor), t.uid('padmin')) $$;

-- The subscription states of the proposal's section 8 (grace_days is 7).
create table t.states (st text primary key, status text, ends interval);
insert into t.states values
  ('trial', 'trial', '1 day'), ('active', 'active', null), ('grace', 'active', '-3 days'),
  ('expired', 'active', '-8 days'), ('suspended', 'suspended', null), ('canceled', 'canceled', null);
create function t.state(s text, org uuid default t.a()) returns void
language sql as $$ select t.sub(org, status, now() + ends) from t.states where st = s $$;

-- A Supervisor corrected the Driller's pipe record some time ago, so that
-- edited_by and edited_at hold something an office deletion could disturb.
select t.did('[D-1 setup] a Supervisor corrected the Driller''s pipe record earlier (edited_by is stamped)', 'a_super',
  format('update public.pipe_records set formation = ''Basalt'' where id = %L', t.id('pipe_record', 'a_driller')), 1);

-- Every fixture record was last written a day ago.
alter table public.pipe_records    disable trigger pipe_records_touch_modified_at;
alter table public.drilling_events disable trigger drilling_events_touch_modified_at;
update public.pipe_records    set modified_at = now() - interval '1 day', edited_at = edited_at - interval '1 day';
update public.drilling_events set modified_at = now() - interval '1 day';
alter table public.pipe_records    enable trigger pipe_records_touch_modified_at;
alter table public.drilling_events enable trigger drilling_events_touch_modified_at;

-- One row, every column, and where the row version sits.
create function t.st(tbl text, rid uuid) returns jsonb
language plpgsql stable
as $f$
declare j jsonb;
begin
  execute format('select to_jsonb(r) || jsonb_build_object(''_ctid'', r.ctid::text) from public.%I r where r.id = %L', tbl, rid) into j;
  return j;
end
$f$;

-- The keys on which two copies of a row differ, `skip` aside. '' when none.
create function t.differs(x jsonb, y jsonb, skip text[]) returns text
language sql immutable
as $$
  select coalesce(string_agg(k, ', ' order by k), '')
  from (select coalesce(p.key, q.key) as k
        from jsonb_each(coalesce(x, '{}')) p full join jsonb_each(coalesce(y, '{}')) q on p.key = q.key
        where p.value is distinct from q.value) d
  where k <> all (skip)
$$;

-- The records as the fixture left them, and copies taken along the way.
create table t.base as
  select k.kind, r.id, t.st(k.tbl, r.id) as j
  from t.kinds k, lateral (
    select id from public.pipe_records where k.tbl = 'pipe_records'
    union all
    select id from public.drilling_events where k.tbl = 'drilling_events') r;
create table t.saved (k text primary key, j jsonb);

create function t.save(key text, kind_ text, tag text) returns text language sql stable as $$
  select format('insert into t.saved values (%L, t.st(%L, %L)) on conflict (k) do update set j = excluded.j',
                key, t.tbl(kind_), t.id(kind_, tag)) $$;

-- Puts one record's modified_at an hour back, so that the next write shows.
create function t.backdate(kind_ text, tag text) returns text language sql stable as $$
  select format('do $d$ begin
    alter table public.%1$I disable trigger %2$I;
    update public.%1$I set modified_at = now() - interval ''1 hour'' where id = %3$L;
    alter table public.%1$I enable trigger %2$I;
  end $d$', t.tbl(kind_), t.tbl(kind_) || '_touch_modified_at', t.id(kind_, tag)) $$;

-- --- what a check looks at: each returns 'true', or what is wrong --------------

-- Criterion 5: deleted from the office by `by` for `reason`, and nothing else
-- about the row differs from the fixture.
create function t.office_deleted(kind_ text, tag text, by text, reason text default 'Logged twice') returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  b jsonb := (select x.j from t.base x where x.kind = kind_ and x.id = t.id(kind_, tag));
  p text[] := '{}';
  d text;
begin
  if j is null then return 'the row is gone'; end if;
  if j ->> 'deleted_at' is null or not ((j ->> 'deleted_at')::timestamptz between now() and clock_timestamp()) then
    p := p || ('deleted_at is ' || coalesce(j ->> 'deleted_at', 'null'));
  end if;
  if j ->> 'deleted_by' is distinct from t.uid(by)::text then
    p := p || ('deleted_by is ' || coalesce(j ->> 'deleted_by', 'null'));
  end if;
  if j ->> 'delete_reason' is distinct from reason then
    p := p || ('delete_reason is ' || coalesce(quote_literal(left(j ->> 'delete_reason', 40)), 'null'));
  end if;
  if not coalesce((j ->> 'modified_at')::timestamptz > (b ->> 'modified_at')::timestamptz, false) then
    p := p || 'modified_at did not move'::text;
  end if;
  d := t.differs(j, b, array['deleted_at', 'deleted_by', 'delete_reason', 'modified_at', '_ctid']);
  if d <> '' then p := p || ('other columns changed: ' || d); end if;
  return case when p = '{}' then 'true' else array_to_string(p, '; ') end;
end
$f$;

-- Criterion 8: live again; modified_at later than in the copy `key`; nothing
-- else about the row differs from the fixture.
create function t.restored(kind_ text, tag text, key text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  b jsonb := (select x.j from t.base x where x.kind = kind_ and x.id = t.id(kind_, tag));
  s jsonb := (select x.j from t.saved x where x.k = key);
  p text[] := '{}';
  d text;
begin
  if j is null then return 'the row is gone'; end if;
  if s is null then return 'no copy ' || key || ' was taken'; end if;
  if not (j ? 'deleted_by' and j ? 'delete_reason') then return 'the row has no deleted_by / delete_reason column'; end if;
  if j ->> 'deleted_at' is not null then p := p || ('deleted_at is ' || (j ->> 'deleted_at')); end if;
  if j ->> 'deleted_by' is not null then p := p || ('deleted_by is ' || (j ->> 'deleted_by')); end if;
  if j ->> 'delete_reason' is not null then p := p || ('delete_reason is ' || quote_literal(left(j ->> 'delete_reason', 40))); end if;
  if not coalesce((j ->> 'modified_at')::timestamptz > (s ->> 'modified_at')::timestamptz, false) then
    p := p || 'modified_at did not move'::text;
  end if;
  d := t.differs(j, b, array['modified_at', '_ctid']);
  if d <> '' then p := p || ('differs from the record before its deletion in: ' || d); end if;
  return case when p = '{}' then 'true' else array_to_string(p, '; ') end;
end
$f$;

-- The row is exactly the copy `key`: every column, and never written since.
create function t.untouched_since(kind_ text, tag text, key text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  s jsonb := (select x.j from t.saved x where x.k = key);
  d text;
begin
  if j is null then return 'the row is gone'; end if;
  if s is null then return 'no copy ' || key || ' was taken'; end if;
  d := t.differs(j, s, '{}');
  return case when d = '' then 'true'
              when d = '_ctid' then 'the row was written again (same values)'
              else 'changed: ' || d end;
end
$f$;

-- The row is exactly what the fixture left: every column, never written since.
create function t.untouched(kind_ text, tag text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  b jsonb := (select x.j from t.base x where x.kind = kind_ and x.id = t.id(kind_, tag));
  d text;
begin
  if j is null then return 'the row is gone'; end if;
  d := t.differs(j, b, '{}');
  return case when d = '' then 'true'
              when d = '_ctid' then 'the row was written again (same values)'
              else 'changed: ' || d end;
end
$f$;

-- deleted_at, deleted_by and delete_reason are what they were in the copy
-- `key`, which must be an office deletion.
create function t.deletion_kept(kind_ text, tag text, key text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  s jsonb := (select x.j from t.saved x where x.k = key);
  p text[] := '{}';
  c text;
begin
  if j is null then return 'the row is gone'; end if;
  if s is null then return 'no copy ' || key || ' was taken'; end if;
  if s ->> 'deleted_at' is null or s ->> 'deleted_by' is null or s ->> 'delete_reason' is null then
    return 'the copy ' || key || ' is not an office deletion';
  end if;
  foreach c in array array['deleted_at', 'deleted_by', 'delete_reason'] loop
    if j -> c is distinct from s -> c then
      p := p || (c || ' is now ' || coalesce(j ->> c, 'null'));
    end if;
  end loop;
  return case when p = '{}' then 'true' else array_to_string(p, '; ') end;
end
$f$;

-- The two columns of a record (or of the row with that id) hold nothing.
create function t.unstamped(tbl text, rid uuid) returns text
language plpgsql stable
as $f$
declare j jsonb := t.st(tbl, rid);
begin
  if j is null then return 'true'; end if;   -- refused: no such row was stored
  if not (j ? 'deleted_by' and j ? 'delete_reason') then return 'the row has no deleted_by / delete_reason column'; end if;
  return case when j ->> 'deleted_by' is null and j ->> 'delete_reason' is null then 'true'
              else format('deleted_by is %s, delete_reason is %s', coalesce(j ->> 'deleted_by', 'null'), coalesce(quote_literal(j ->> 'delete_reason'), 'null')) end;
end
$f$;

-- How many audit rows the two functions have written for one record.
create function t.audits(kind_ text, tag text) returns bigint language sql stable as $$
  select count(*) from public.audit_log
  where action like 'record.office%' and target = kind_ || ':' || t.id(kind_, tag) $$;
create function t.all_audits() returns bigint language sql stable as $$
  select count(*) from public.audit_log where action like 'record.office%' $$;

-- ---------------------------------------------------------------------------
-- The interface (criterion 13 and the task's Interface paragraph)
-- ---------------------------------------------------------------------------

select t.ok(format('[D-1 c13] %s.%s exists, is %s, nullable, with no default', tbl, c, typ),
  format($$ select coalesce((select format_type(a.atttypid, a.atttypmod) = %L and not a.attnotnull
                                    and not exists (select 1 from pg_attrdef d where d.adrelid = a.attrelid and d.adnum = a.attnum)
                             from pg_attribute a
                             where a.attrelid = 'public.%I'::regclass and a.attname = %L and not a.attisdropped), false) $$, typ, tbl, c))
from t.kinds cross join (values ('deleted_by', 'uuid'), ('delete_reason', 'text')) c(c, typ)
order by tbl, c;

select t.ok(format('[D-1 c13] %s: deleted_by and delete_reason are null on every existing row', tbl),
  format($$ select count(*) > 0 and bool_and(deleted_by is null and delete_reason is null) from public.%I $$, tbl))
from t.kinds order by tbl;

select t.ok(format('[D-1 c19] %s gains neither column (boreholes and shift logs are not in scope)', tbl),
  format($$ select not exists (select 1 from pg_attribute where attrelid = 'public.%I'::regclass
                                 and attname in ('deleted_by', 'delete_reason') and not attisdropped) $$, tbl))
from (values ('boreholes'), ('shift_logs')) v(tbl) order by tbl;

create table t.fns (sig text primary key);
insert into t.fns values ('office_delete_record(text,uuid,text)'), ('office_restore_record(text,uuid)');

select t.ok(format('[D-1 c13] function public.%s exists and returns void', sig),
  format($$ select coalesce((select pg_get_function_result(p.oid) = 'void' from pg_proc p where p.oid = to_regprocedure(%L)), false) $$, 'public.' || sig))
from t.fns order by sig;
select t.ok(format('[D-1 c6] a signed-out client holds no EXECUTE on %s', sig),
  format($$ select to_regprocedure(%1$L) is not null and not has_function_privilege('anon', to_regprocedure(%1$L), 'EXECUTE') $$, 'public.' || sig))
from t.fns order by sig;
select t.ok(format('[D-1 c6] a signed-in user holds EXECUTE on %s', sig),
  format($$ select to_regprocedure(%1$L) is not null and has_function_privilege('authenticated', to_regprocedure(%1$L), 'EXECUTE') $$, 'public.' || sig))
from t.fns order by sig;
select t.ok('[D-1 c13] exactly these two office_* functions exist in public, one signature each: '
            || coalesce((select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.proname like 'office\_%'), 'none'),
  $$ select count(*) = 2 and count(distinct proname) = 2 from pg_proc
     where pronamespace = 'public'::regnamespace and proname in ('office_delete_record', 'office_restore_record') $$);

-- ---------------------------------------------------------------------------
-- Criterion 5: delete
-- ---------------------------------------------------------------------------

select t.seq(format('[D-1 c5] %s: a Super Administrator deletes a Driller''s record: deleted_at is now, deleted_by the caller, delete_reason the reason, modified_at moves, no other column changes (edited_by and edited_at included)', kind),
  array['a_admin'], array[t.del(kind, 'a_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'a_driller', 'a_admin'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: the row is never removed (the table holds as many rows as before)', kind),
  array['a_admin'], array[t.del(kind, 'a_driller')],
  format('select (select count(*) from public.%I) = %s and exists (select 1 from public.%I where id = %L)',
         tbl, (select count(*) from t.base b where b.kind = k.kind), tbl, t.id(kind, 'a_driller')))
from t.kinds k order by kind;

select t.seq(format('[D-1 c5] %s: the stored reason is the trimmed reason', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', '    Logged twice   ')],
  format('select t.office_deleted(%L, %L, %L, %L)', kind, 'a_driller', 'a_admin', 'Logged twice'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a reason of one character is accepted', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', 'x')],
  format('select t.office_deleted(%L, %L, %L, %L)', kind, 'a_driller', 'a_admin', 'x'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a reason of exactly 500 characters is accepted, also with spaces around it', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', '   ' || repeat('r', 500) || '   ')],
  format('select t.office_deleted(%L, %L, %L, %L)', kind, 'a_driller', 'a_admin', repeat('r', 500)))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a reason is text and nothing else (quotes, a semicolon, SQL)', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', $r$it's "wrong"; drop table public.pipe_records; -- %s$r$)],
  format('select t.office_deleted(%L, %L, %L, %L)', kind, 'a_driller', 'a_admin', $r$it's "wrong"; drop table public.pipe_records; -- %s$r$))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a Super Administrator deletes the record of %s', kind, what),
  array['a_admin'], array[t.del(kind, tag)],
  format('select t.office_deleted(%L, %L, %L)', kind, tag, 'a_admin'))
from t.kinds cross join (values
  ('a_logger', 'a Data Logger'),
  ('a_super',  'a Supervisor'),
  ('a_gone',   'a member who was deactivated since'),
  ('a_admin',  'their own, authored before they became Administrator'),
  ('dual_a',   'a member who also belongs to another organization')) v(tag, what)
order by kind, tag;

select t.seq(format('[D-1 c5] %s: a second Super Administrator of the organization may delete too, and is the one recorded', kind),
  array['a_admin2'], array[t.del(kind, 'a_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'a_driller', 'a_admin2'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a Super Administrator of the other organization deletes a record of theirs', kind),
  array['b_admin'], array[t.del(kind, 'b_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'b_driller', 'b_admin'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5][c6] %s: an Administrator of both organizations who holds the grant in B only deletes a record of B', kind),
  array['ab_admin'], array[t.del(kind, 'b_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'b_driller', 'ab_admin'))
from t.kinds order by kind;
select t.seq(format('[D-1 c5][c1] %s: an Administrator without the grant deletes once the platform administrator has given it', kind),
  array['padmin', 'a_plain'],
  array[format('select public.platform_set_super_admin(%L, %L, true)', t.a(), t.uid('a_plain')), t.del(kind, 'a_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'a_driller', 'a_plain'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: deleting one record leaves every other record of the organization untouched', kind),
  array['a_admin'], array[t.del(kind, 'a_driller')],
  format($$ select coalesce(string_agg(t.untouched(%L, s.tag), ' / ') filter (where t.untouched(%L, s.tag) <> 'true'), 'true')
            from t.sets s where s.tag <> 'a_driller' $$, kind, kind))
from t.kinds order by kind;

-- The deleted row is still read by those who read it before: the dashboard
-- shows it struck through (criteria 14 and 15) and the author's device learns
-- of the deletion from it (criterion 18).
select t.seq(format('[D-1 c5][c14][c15][c18] %s: after the deletion %s still reads the row, with who, when and why', kind, what),
  array['a_admin', actor],
  array[t.del(kind, 'a_driller'),
        t.must(format('select count(*) = 1 from public.%I where id = %L and deleted_at is not null and deleted_by = %L and delete_reason = ''Logged twice''',
                      tbl, t.id(kind, 'a_driller'), t.uid('a_admin')))],
  'select true')
from t.kinds cross join (values
  ('a_admin',   'the Super Administrator'),
  ('a_plain',   'an Administrator without the grant'),
  ('a_super',   'a Supervisor'),
  ('a_driller', 'the author')) v(actor, what)
order by kind, actor;

select t.seq(format('[D-1 c5] %s: a record already deleted from the office is left exactly as it is, without an error (another Super Administrator, another reason)', kind),
  array['a_admin', null, null, 'a_admin2'],
  array[t.del(kind, 'a_driller'), t.backdate(kind, 'a_driller'), t.save('first', kind, 'a_driller'), t.del(kind, 'a_driller', 'A different reason')],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'first'))
from t.kinds order by kind;

select t.seq(format('[D-1 c5] %s: a record its author deleted at the rig is left exactly as it is, without an error (it does not become an office deletion)', kind),
  array['a_driller', null, null, 'a_admin'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        t.backdate(kind, 'a_driller'), t.save('rig', kind, 'a_driller'), t.del(kind, 'a_driller')],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'rig'))
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Criterion 6: who is refused
-- ---------------------------------------------------------------------------
-- The target is the record of A's Driller. For a restore it was deleted from
-- the office first, so the only thing in the caller's way is who they are.

create table t.refused (actor text primary key, what text);
insert into t.refused values
  ('a_plain',    'an Administrator of the organization without the grant'),
  ('a_lapsed',   'a deactivated Administrator who held the grant'),
  ('ab_admin',   'an Administrator of the organization without the grant, who is a Super Administrator of another'),
  ('a_super',    'a Supervisor of the organization'),
  ('a_driller',  'the record''s own author'),
  ('a_driller2', 'another Driller of the organization'),
  ('a_logger',   'a Data Logger of the organization'),
  ('a_exadmin',  'a deactivated Administrator'),
  ('a_invadmin', 'an Administrator who was invited and has not accepted'),
  ('a_invited',  'an invited Supervisor'),
  ('a_gone',     'a deactivated Driller'),
  ('mixed',      'a deactivated Administrator who is an active Driller of another organization'),
  ('dual',       'a Driller of the organization who is a Supervisor of another'),
  ('b_admin',    'a Super Administrator of another organization'),
  ('b_super',    'a Supervisor of another organization'),
  ('stranger',   'an account with no membership whose legacy profile says Administrator'),
  ('padmin',     'a platform administrator with no membership'),
  ('service',    'the service role, which is no signed-in user'),
  ('anon',       'a signed-out client');

select t.throws(format('[D-1 c6] %s: %s cannot delete: 42501', kind, what), actor,
  t.del(kind, 'a_driller'), '42501')
from t.kinds cross join t.refused order by kind, actor;

select t.seq_throws(format('[D-1 c6][c8] %s: %s cannot restore a record deleted from the office: 42501', kind, what),
  array['a_admin', actor], array[t.del(kind, 'a_driller'), t.res(kind, 'a_driller')], '42501')
from t.kinds cross join t.refused order by kind, actor;

-- The grant is what counts, at the moment of the call.
select t.seq_throws(format('[D-1 c6][c1] %s: a Super Administrator from whom the platform administrator took the grant cannot delete any more: 42501', kind),
  array['padmin', 'a_admin'],
  array[format('select public.platform_set_super_admin(%L, %L, false)', t.a(), t.uid('a_admin')), t.del(kind, 'a_driller')], '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6][c3] %s: a Super Administrator made a Supervisor and then an Administrator again cannot delete: the grant did not come back: 42501', kind),
  array[null, null, 'a_admin'],
  array[format('update public.memberships set role = ''Supervisor'' where org_id = %L and user_id = %L', t.a(), t.uid('a_admin')),
        format('update public.memberships set role = ''Administrator'' where org_id = %L and user_id = %L', t.a(), t.uid('a_admin')),
        t.del(kind, 'a_driller')], '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6][c3] %s: a Super Administrator who was deactivated cannot restore what they deleted: 42501', kind),
  array['a_admin2', null, 'a_admin2'],
  array[t.del(kind, 'a_driller'),
        format('update public.memberships set status = ''deactivated'' where org_id = %L and user_id = %L', t.a(), t.uid('a_admin2')),
        t.res(kind, 'a_driller')], '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6][c3] %s: %s cannot delete: 42501', kind, what),
  array[null, actor], array[t.forge_grant(t.a(), actor), t.del(kind, 'a_driller')], '42501')
from t.kinds cross join (values
  ('a_super',    'a Supervisor for whom a grant row was written by hand'),
  ('a_lapsed',   'a deactivated Administrator whose grant row was written back by hand'),
  ('a_invadmin', 'an invited Administrator for whom a grant row was written by hand'),
  ('b_admin',    'a Super Administrator of B for whom a grant row in A was written by hand (no membership there)')) v(actor, what)
order by kind, actor;

select t.throws(format('[D-1 c6] %s: a Data Logger cannot delete their own record either: 42501', kind), 'a_logger',
  t.del(kind, 'a_logger'), '42501')
from t.kinds order by kind;

select t.throws(format('[D-1 c6][c12] %s: a Super Administrator of A cannot delete a record of B: 42501', kind), 'a_admin',
  t.del(kind, 'b_driller'), '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6][c12] %s: a Super Administrator of A cannot restore a record of B that B''s Super Administrator deleted: 42501', kind),
  array['b_admin', 'a_admin'], array[t.del(kind, 'b_driller'), t.res(kind, 'b_driller')], '42501')
from t.kinds order by kind;
select t.throws(format('[D-1 c6][c12] %s: a Supervisor of B who is only a Driller in A cannot delete in B either (not an Administrator anywhere)', kind), 'dual',
  t.del(kind, 'b_driller'), '42501')
from t.kinds order by kind;

-- An id that names no record: the same answer as for a record of another
-- organization, so the answer does not say whether a record exists.
select t.throws(format('[D-1 c6] %s: %s with an id that names no record: 42501', kind, op), 'a_admin',
  case op when 'delete' then format('select public.office_delete_record(%L, %L, ''Logged twice'')', kind, t.uid('no such record'))
          else format('select public.office_restore_record(%L, %L)', kind, t.uid('no such record')) end, '42501')
from t.kinds cross join (values ('delete'), ('restore')) o(op) order by kind, op;

select t.throws(format('[D-1 c6] %s: %s with the id of a record of the OTHER kind names no record: 42501', kind, op), 'a_admin',
  case op when 'delete' then format('select public.office_delete_record(%L, %L, ''Logged twice'')', kind, t.id(other, 'a_driller'))
          else format('select public.office_restore_record(%L, %L)', kind, t.id(other, 'a_driller')) end, '42501')
from (values ('pipe_record', 'drilling_event'), ('drilling_event', 'pipe_record')) k(kind, other)
cross join (values ('delete'), ('restore')) o(op) order by kind, op;

select t.throws(format('[D-1 c6] %s: %s with the id of the record''s BOREHOLE names no record: 42501', kind, op), 'a_admin',
  case op when 'delete' then format('select public.office_delete_record(%L, %L, ''Logged twice'')', kind, t.rid('boreholes', 'a_driller'))
          else format('select public.office_restore_record(%L, %L)', kind, t.rid('boreholes', 'a_driller')) end, '42501')
from t.kinds cross join (values ('delete'), ('restore')) o(op) order by kind, op;

select t.throws(format('[D-1 c6] %s: %s with a NULL id names no record: 42501', kind, op), 'a_admin',
  case op when 'delete' then format('select public.office_delete_record(%L, null, ''Logged twice'')', kind)
          else format('select public.office_restore_record(%L, null)', kind) end, '42501')
from t.kinds cross join (values ('delete'), ('restore')) o(op) order by kind, op;

-- "This check comes before every other."
select t.throws(format('[D-1 c6] %s: a Supervisor sending %s is told 42501, not 22023', kind, what), 'a_super',
  t.del(kind, 'a_driller', reason), '42501')
from t.kinds cross join (values ('a blank reason', '   '), ('a reason of 501 characters', repeat('r', 501))) r(what, reason)
order by kind, what;
select t.throws(format('[D-1 c6] %s: an id that names no record with a blank reason is 42501, not 22023', kind), 'a_admin',
  format('select public.office_delete_record(%L, %L, '''')', kind, t.uid('no such record')), '42501')
from t.kinds order by kind;
select t.throws(format('[D-1 c6] %s: an Administrator without the grant sending a blank reason is told 42501, not 22023', kind), 'a_plain',
  t.del(kind, 'a_driller', ''), '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6] %s, organization %s: an Administrator without the grant is told 42501, not SS002', kind, st),
  array[null, 'a_plain'], array[format('select t.state(%L)', st), t.del(kind, 'a_driller')], '42501')
from t.kinds cross join (values ('expired'), ('suspended')) s(st) order by kind, st;
select t.throws(format('[D-1 c6] %s: a Super Administrator of ANOTHER organization sending a blank reason is told 42501, not 22023', kind), 'b_admin',
  t.del(kind, 'a_driller', ''), '42501')
from t.kinds order by kind;

select t.seq_throws(format('[D-1 c6] %s, organization %s: a Supervisor is told 42501, not SS002 (%s)', kind, st, op),
  array[null, 'a_super'],
  array[format('select t.state(%L)', st),
        case op when 'delete' then t.del(kind, 'a_driller') else t.res(kind, 'a_driller') end], '42501')
from t.kinds cross join (values ('expired'), ('suspended')) s(st) cross join (values ('delete'), ('restore')) o(op)
order by kind, st, op;
select t.seq_throws(format('[D-1 c6] %s, organization A %s: a Super Administrator of B is told 42501 about a record of A, not SS002', kind, st),
  array[null, 'b_admin'], array[format('select t.state(%L)', st), t.del(kind, 'a_driller')], '42501')
from t.kinds cross join (values ('expired'), ('suspended')) s(st) order by kind, st;
select t.seq_throws(format('[D-1 c6] %s, organization expired: an id that names no record is 42501, not SS002', kind),
  array[null, 'a_admin'],
  array['select t.state(''expired'')', format('select public.office_delete_record(%L, %L, ''Logged twice'')', kind, t.uid('no such record'))], '42501')
from t.kinds order by kind;

select t.throws(format('[D-1 c6][c7] an unknown kind from %s is refused (42501 or 22023)', what), actor,
  format('select public.office_delete_record(''borehole'', %L, ''Logged twice'')', t.id('pipe_record', 'a_driller')), '42501', '22023')
from (values ('stranger', 'an account with no membership'), ('a_super', 'a Supervisor of the record''s organization')) v(actor, what)
order by actor;

-- ---------------------------------------------------------------------------
-- Criterion 7: other refusals
-- ---------------------------------------------------------------------------

select t.seq_throws(format('[D-1 c7] %s, access %s (%s): the Super Administrator''s delete is refused with SS002', kind, access, st),
  array[null, 'a_admin'], array[format('select t.state(%L)', st), t.del(kind, 'a_driller')], 'SS002')
from t.kinds cross join (values ('expired', 'read_only'), ('suspended', 'none'), ('canceled', 'none')) s(st, access)
order by kind, st;

select t.seq_throws(format('[D-1 c7][c8] %s, access %s (%s): the Super Administrator''s restore of an office deletion is refused with SS002', kind, access, st),
  array['a_admin', null, 'a_admin'],
  array[t.del(kind, 'a_driller'), format('select t.state(%L)', st), t.res(kind, 'a_driller')], 'SS002')
from t.kinds cross join (values ('expired', 'read_only'), ('suspended', 'none'), ('canceled', 'none')) s(st, access)
order by kind, st;

select t.seq_throws(format('[D-1 c7] %s: an organization with no subscription at all has no access: SS002', kind),
  array[null, 'a_admin'],
  array[format('delete from public.subscriptions where org_id = %L', t.a()), t.del(kind, 'a_driller')], 'SS002')
from t.kinds order by kind;

select t.seq(format('[D-1 c5][c7] %s, subscription %s: access is full and the delete goes through', kind, what),
  array[null, 'a_admin'], array[format('select t.state(%L)', st), t.del(kind, 'a_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'a_driller', 'a_admin'))
from t.kinds cross join (values ('trial', 'on trial'), ('grace', 'past its end date but within grace')) s(st, what)
order by kind, st;

select t.seq(format('[D-1 c7][c12] %s: the subscription of ANOTHER organization decides nothing (B suspended, A''s Super Administrator deletes)', kind),
  array[null, 'a_admin'], array['select t.state(''suspended'', t.b())', t.del(kind, 'a_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'a_driller', 'a_admin'))
from t.kinds order by kind;
select t.seq(format('[D-1 c7][c12] %s: ... and with A suspended, B''s Super Administrator deletes a record of B', kind),
  array[null, 'b_admin'], array['select t.state(''suspended'')', t.del(kind, 'b_driller')],
  format('select t.office_deleted(%L, %L, %L)', kind, 'b_driller', 'b_admin'))
from t.kinds order by kind;

select t.seq(format('[D-1 c7][c8] %s: renewed, the restore refused during the lapse goes through', kind),
  array['a_admin', null, null, null, 'a_admin'],
  array[t.del(kind, 'a_driller'), 'select t.state(''expired'')', 'select t.state(''active'')',
        t.save('lapsed', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format($$ select (t.st(%L, %L) ->> 'deleted_at') is null $$, tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;

-- An unknown kind. The id is a real pipe record of the Super Administrator's own
-- organization (for 'borehole', a real borehole), so nothing else refuses.
create table t.bad_kinds (k text, what text);
insert into t.bad_kinds values
  ('pipe_records',   'the table''s name instead of the kind'),
  ('PIPE_RECORD',    'the kind in upper case'),
  (' pipe_record',   'the kind with a leading space'),
  ('shift_log',      'a shift log'),
  ('',               'an empty kind'),
  ('pipe_record''; drop table public.pipe_records; --', 'SQL in the kind'),
  (null,             'a NULL kind');

select t.throws(format('[D-1 c7] delete with %s: 22023', what), 'a_admin',
  format('select public.office_delete_record(%L, %L, ''Logged twice'')', k, t.id('pipe_record', 'a_driller')), '22023')
from t.bad_kinds order by what;
select t.seq_throws(format('[D-1 c7] restore with %s: 22023', what),
  array['a_admin', 'a_admin'],
  array[t.del('pipe_record', 'a_driller'), format('select public.office_restore_record(%L, %L)', k, t.id('pipe_record', 'a_driller'))], '22023')
from t.bad_kinds order by what;
select t.throws(format('[D-1 c7] a borehole cannot be deleted from the office: kind ''%s'' with a borehole''s id is 22023', k), 'a_admin',
  format('select public.office_delete_record(%L, %L, ''Logged twice'')', k, t.rid('boreholes', 'a_driller')), '22023')
from (values ('borehole'), ('boreholes')) v(k) order by k;

select t.throws(format('[D-1 c7] %s: %s is refused with 22023', kind, what), 'a_admin',
  format('select public.office_delete_record(%L, %L, %s)', kind, t.id(kind, 'a_driller'), reason_sql), '22023')
from t.kinds cross join (values
  ('an empty reason',                              $$''$$),
  ('a reason of spaces only',                      $$'      '$$),
  ('a NULL reason',                                'null'),
  ('a reason of 501 characters',                   format('%L', repeat('r', 501))),
  ('a reason of 501 characters with spaces around', format('%L', '  ' || repeat('r', 501) || '  ')),
  ('a reason of 5000 characters',                  format('%L', repeat('r', 5000)))) r(what, reason_sql)
order by kind, what;

-- ---------------------------------------------------------------------------
-- Criterion 8: restore
-- ---------------------------------------------------------------------------

select t.seq(format('[D-1 c8] %s: a Super Administrator restores a record deleted from the office: deleted_at, deleted_by and delete_reason are cleared, modified_at moves, nothing else changes', kind),
  array['a_admin', null, null, 'a_admin'],
  array[t.del(kind, 'a_driller'), t.backdate(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format('select t.restored(%L, %L, %L)', kind, 'a_driller', 'deleted'))
from t.kinds order by kind;

select t.seq(format('[D-1 c8] %s: another Super Administrator than the one who deleted may restore', kind),
  array['a_admin', null, null, 'a_admin2'],
  array[t.del(kind, 'a_driller'), t.backdate(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format('select t.restored(%L, %L, %L)', kind, 'a_driller', 'deleted'))
from t.kinds order by kind;

select t.seq(format('[D-1 c8] %s: restored, the author reads the row as a live one again', kind),
  array['a_admin', 'a_admin', 'a_driller'],
  array[t.del(kind, 'a_driller'), t.res(kind, 'a_driller'),
        t.must(format('select count(*) = 1 from public.%I where id = %L and deleted_at is null', tbl, t.id(kind, 'a_driller')))],
  'select true')
from t.kinds order by kind;

select t.seq_throws(format('[D-1 c8] %s: a record deleted by its author at the rig is not restored from the office: OD001', kind),
  array['a_driller', 'a_admin'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')), t.res(kind, 'a_driller')], 'OD001')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c8] %s: ... also when its author has been deactivated since', kind),
  array[null, 'a_admin'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_gone')), t.res(kind, 'a_gone')], 'OD001')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c8] %s: ... and an attempt to delete it from the office first does not make it restorable', kind),
  array['a_driller', 'a_admin', 'a_admin'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        t.del(kind, 'a_driller'), t.res(kind, 'a_driller')], 'OD001')
from t.kinds order by kind;

select t.seq(format('[D-1 c8] %s: restoring a live record leaves it exactly as it is, without an error', kind),
  array['a_admin'], array[t.res(kind, 'a_driller')],
  format('select t.untouched(%L, %L)', kind, 'a_driller'))
from t.kinds order by kind;

select t.seq(format('[D-1 c8] %s: a second restore changes nothing', kind),
  array['a_admin', 'a_admin', null, null, 'a_admin2'],
  array[t.del(kind, 'a_driller'), t.res(kind, 'a_driller'), t.backdate(kind, 'a_driller'), t.save('live', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'live'))
from t.kinds order by kind;

select t.seq(format('[D-1 c8] %s: a restored record can be deleted from the office again, for another reason', kind),
  array['a_admin', 'a_admin', 'a_admin2'],
  array[t.del(kind, 'a_driller'), t.res(kind, 'a_driller'), t.del(kind, 'a_driller', 'Wrong borehole')],
  format('select t.office_deleted(%L, %L, %L, %L)', kind, 'a_driller', 'a_admin2', 'Wrong borehole'))
from t.kinds order by kind;

select t.seq(format('[D-1 c8][c12] %s: restored, its author changes and soft-deletes it as on any day', kind),
  array['a_admin', 'a_admin', 'a_driller', 'a_driller'],
  array[t.del(kind, 'a_driller'), t.res(kind, 'a_driller'),
        format('update public.%I set %I = ''after the restore'' where id = %L', tbl, col, t.id(kind, 'a_driller')),
        format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller'))],
  format($$ select j ->> %L = 'after the restore' and j ->> 'deleted_at' is not null and j ->> 'deleted_by' is null and j ->> 'delete_reason' is null
            from t.st(%L, %L) j $$, col, tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Criterion 9: audit
-- ---------------------------------------------------------------------------

select t.ok('[D-1 c9] precondition: no office audit row exists before the first call',
  $$ select t.all_audits() = 0 $$);

select t.seq(format('[D-1 c9] %s: a delete writes exactly one audit row: actor the caller, the record''s organization, action record.office_delete, target %s:<id>, details with borehole_id and the trimmed reason', kind, kind),
  array['a_admin2'], array[t.del(kind, 'a_driller', '  Logged twice ')],
  format($$ select t.all_audits() = 1 and t.audits(%1$L, 'a_driller') = 1
               and (select count(*) from public.audit_log
                    where action = 'record.office_delete' and target = %2$L and actor_id = %3$L and org_id = %4$L
                      and details ->> 'borehole_id' = %5$L and details ->> 'reason' = 'Logged twice') = 1 $$,
         kind, kind || ':' || t.id(kind, 'a_driller'), t.uid('a_admin2'), t.a(), t.rid('boreholes', 'a_driller')))
from t.kinds order by kind;

select t.seq(format('[D-1 c9] %s: a restore writes exactly one more: actor the caller, action record.office_restore, details with borehole_id, the reason, and the deleted_by and deleted_at being undone', kind),
  array['a_admin2', null, 'a_admin'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format($$ select t.all_audits() = 2 and t.audits(%1$L, 'a_driller') = 2
               and (select count(*) from public.audit_log
                    where action = 'record.office_restore' and target = %2$L and actor_id = %3$L and org_id = %4$L
                      and details ->> 'borehole_id' = %5$L and details ->> 'reason' = 'Logged twice'
                      and details ->> 'deleted_by' = %6$L
                      and (details ->> 'deleted_at')::timestamptz = (select (j ->> 'deleted_at')::timestamptz from t.saved where k = 'deleted')) = 1
               and (select count(*) from public.audit_log where action = 'record.office_delete' and target = %2$L and actor_id = %6$L) = 1 $$,
         kind, kind || ':' || t.id(kind, 'a_driller'), t.uid('a_admin'), t.a(), t.rid('boreholes', 'a_driller'), t.uid('a_admin2')))
from t.kinds order by kind;

select t.seq(format('[D-1 c9] %s: the audit row of a record of B carries B''s organization', kind),
  array['b_admin'], array[t.del(kind, 'b_driller')],
  format($$ select count(*) = 1 from public.audit_log
            where action = 'record.office_delete' and target = %L and org_id = %L and actor_id = %L $$,
         kind || ':' || t.id(kind, 'b_driller'), t.b(), t.uid('b_admin')))
from t.kinds order by kind;

select t.seq(format('[D-1 c9] %s: delete, restore, delete again: three audit rows, so a restore does not erase the fact of the deletion', kind),
  array['a_admin', 'a_admin', 'a_admin'],
  array[t.del(kind, 'a_driller', 'First reason'), t.res(kind, 'a_driller'), t.del(kind, 'a_driller', 'Second reason')],
  format($$ select t.audits(%1$L, 'a_driller') = 3
               and (select string_agg(action || '=' || (details ->> 'reason'), ' > ' order by id) from public.audit_log
                    where action like 'record.office%%' and target = %2$L)
                   = 'record.office_delete=First reason > record.office_restore=First reason > record.office_delete=Second reason' $$,
         kind, kind || ':' || t.id(kind, 'a_driller')))
from t.kinds order by kind;

select t.seq(format('[D-1 c9] %s: a call that changed nothing writes no audit row (%s)', kind, what),
  actors, stmts, format('select t.audits(%L, %L) = %s', kind, 'a_driller', n))
from t.kinds k cross join lateral (values
  ('deleting a record already deleted from the office', array['a_admin', 'a_admin2'],
     array[t.del(k.kind, 'a_driller'), t.del(k.kind, 'a_driller', 'Again')], 1),
  ('deleting a record its author deleted at the rig', array['a_driller', 'a_admin'],
     array[format('update public.%I set deleted_at = now() where id = %L', k.tbl, t.id(k.kind, 'a_driller')), t.del(k.kind, 'a_driller')], 0),
  ('restoring a live record', array['a_admin'], array[t.res(k.kind, 'a_driller')], 0),
  ('restoring twice', array['a_admin', 'a_admin', 'a_admin'],
     array[t.del(k.kind, 'a_driller'), t.res(k.kind, 'a_driller'), t.res(k.kind, 'a_driller')], 2)) v(what, actors, stmts, n)
order by kind, what;

select t.seq(format('[D-1 c9][c12] %s: the audit row is read by an Administrator of the organization (with or without the grant) and not by an Administrator of another', kind),
  array['a_admin', 'a_plain', 'b_admin'],
  array[t.del(kind, 'a_driller'),
        t.must(format('select count(*) = 1 from public.audit_log where action = ''record.office_delete'' and target = %L', kind || ':' || t.id(kind, 'a_driller'))),
        t.must('select count(*) = 0 from public.audit_log where action like ''record.office%''')],
  'select true')
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Criterion 10: the two columns are written by these functions only
-- ---------------------------------------------------------------------------
-- Each direct write is either refused (42501) or goes through without
-- touching the two columns. Either way they hold what they held.

-- An INSERT of a new record that arrives already stamped.
create function t.ins_stamped(tbl text, id uuid, borehole uuid, author uuid, by uuid) returns text
language sql immutable as $$
  select replace(replace(t.ins(tbl, id, borehole, author),
                         'recorded_at)', 'recorded_at, deleted_at, deleted_by, delete_reason)'),
                 'now())', format('now(), now(), %L, ''forged'')', by)) $$;

create table t.forgers (actor text primary key, what text);
insert into t.forgers values
  ('a_driller', 'the author'),
  ('a_super',   'a Supervisor'),
  ('a_plain',   'an Administrator without the grant'),
  ('a_admin',   'a Super Administrator'),
  ('a_admin2',  'another Super Administrator');

select t.seq(format('[D-1 c10] %s: %s cannot stamp a live record by a direct update of deleted_by and delete_reason%s', kind, what,
                    case when actor <> 'a_driller' and kind = 'pipe_record' then ' (sent along with a correction they are allowed)' else '' end),
  array[actor],
  array[format('update public.%I set %I = ''Sand'', deleted_by = %L, delete_reason = ''forged'' where id = %L',
               tbl, col, t.uid(actor), t.id(kind, 'a_driller'))],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds cross join t.forgers order by kind, actor;

select t.seq(format('[D-1 c10] %s: %s cannot set %s alone on a live record', kind, what, c),
  array[actor],
  array[format('update public.%I set %s where id = %L', tbl, setc, t.id(kind, 'a_driller'))],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds
cross join (values ('a_driller', 'the author'), ('a_admin', 'a Super Administrator')) f(actor, what)
cross join (values ('delete_reason', $$delete_reason = 'forged'$$),
                   ('deleted_by',    format('deleted_by = %L', t.uid('a_admin')))) c(c, setc)
order by kind, actor, c;

select t.seq(format('[D-1 c10] %s: the author cannot stamp their record through an upsert that names the two columns', kind),
  array['a_driller'],
  array[t.ins_stamped(tbl, t.id(kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), t.uid('a_admin'))
        || ' on conflict (id) do update set deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by, delete_reason = excluded.delete_reason'],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds order by kind;

select t.seq(format('[D-1 c10] %s: a new record cannot be inserted already stamped as an office deletion (stamped with %s)', kind, what),
  array['a_driller'],
  array[t.ins_stamped(tbl, t.uid('stamped ' || kind), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), t.uid(by))],
  format('select t.unstamped(%L, %L)', tbl, t.uid('stamped ' || kind)), array['42501'])
from t.kinds cross join (values ('a_admin', 'a Super Administrator''s id'), ('a_driller', 'the author''s own id')) v(by, what)
order by kind, by;

-- A rig deletion cannot be dressed up as an office deletion, which would make
-- it restorable from the office against criterion 8.
select t.seq(format('[D-1 c10][c8] %s: %s cannot give a rig deletion a reason by a direct update', kind, what),
  array['a_driller', actor],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        format('update public.%I set delete_reason = ''forged'', deleted_by = %L where id = %L', tbl, t.uid(actor), t.id(kind, 'a_driller'))],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds cross join t.forgers order by kind, actor;

-- And an office deletion cannot be rewritten or stripped of who and why.
select t.seq(format('[D-1 c10] %s: %s cannot %s of an office deletion by a direct update', kind, f.what, w.what),
  array['a_admin', null, f.actor],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format('update public.%I set %s where id = %L', tbl, w.setc, t.id(kind, 'a_driller'))],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds cross join t.forgers f
cross join (values
  ('clear the reason and the name',   'delete_reason = null, deleted_by = null'),
  ('rewrite the reason',              $$delete_reason = 'It was fine'$$),
  ('put another name on it',          format('deleted_by = %L', t.uid('a_driller2')))) w(what, setc)
order by kind, f.actor, w.what;

-- "... provided the field app's existing upsert and soft delete, which name
-- neither column, work exactly as today."
select t.rows(format('[D-1 c10] %s: the field app''s upsert of the author''s record, which names neither column, goes through as today', kind), 'a_driller',
  t.ins(tbl, t.id(kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
    || format(' on conflict (id) do update set %I = ''resent'', deleted_at = excluded.deleted_at', col), 1)
from t.kinds order by kind;
select t.rows(format('[D-1 c10] %s: a new record uploaded by the field app goes in as today', kind), 'a_driller',
  t.ins(tbl, t.uid('new ' || kind), t.rid('boreholes', 'a_driller'), t.uid('a_driller')), 1)
from t.kinds order by kind;
select t.seq(format('[D-1 c10] %s: the phone''s own soft delete works as today, and is not stamped (deleted_by and delete_reason stay null)', kind),
  array['a_driller'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller'))],
  format($$ select j ->> 'deleted_at' is not null and j ? 'deleted_by' and j ->> 'deleted_by' is null and j ->> 'delete_reason' is null
            from t.st(%L, %L) j $$, tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;
select t.seq(format('[D-1 c10] %s: the author still takes back their OWN rig deletion (a replayed upsert with deleted_at null), as today', kind),
  array['a_driller', 'a_driller'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        t.ins(tbl, t.id(kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
          || ' on conflict (id) do update set deleted_at = excluded.deleted_at'],
  format($$ select j ->> 'deleted_at' is null from t.st(%L, %L) j $$, tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Criterion 11: an office deletion holds against its author's writes
-- ---------------------------------------------------------------------------
-- None of these writes is refused; each leaves the three columns alone.

create function t.author_writes(kind_ text) returns table (w text, what text, stmt text, also text)
language sql stable as $$
  select v.w, v.what, v.stmt, v.also
  from t.kinds k cross join lateral (values
    ('upsert',   'a replayed upsert of the record as the phone holds it (deleted_at null)',
       t.ins(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
         || format(' on conflict (id) do update set deleted_at = excluded.deleted_at, %I = ''resent''', k.col),
       format('t.st(%L, %L) ->> %L = ''resent''', k.tbl, t.id(k.kind, 'a_driller'), k.col)),
    ('softdel',  'the phone''s own soft delete (another deleted_at)',
       format('update public.%I set deleted_at = ''2026-01-01 00:00:00+00'' where id = %L', k.tbl, t.id(k.kind, 'a_driller')),
       'true'),
    ('undelete', 'an update that sets deleted_at to null',
       format('update public.%I set deleted_at = null where id = %L', k.tbl, t.id(k.kind, 'a_driller')),
       'true'),
    ('edit',     'an edit of its content',
       format('update public.%I set %I = ''edited after'' where id = %L', k.tbl, k.col, t.id(k.kind, 'a_driller')),
       format('t.st(%L, %L) ->> %L = ''edited after''', k.tbl, t.id(k.kind, 'a_driller'), k.col))) v(w, what, stmt, also)
  where k.kind = kind_
$$;

select t.seq(format('[D-1 c11] %s: %s by the author is not refused and leaves deleted_at, deleted_by and delete_reason as they were', kind, what),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'), stmt],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'))
from t.kinds k cross join lateral t.author_writes(k.kind) order by kind, w;

select t.seq(format('[D-1 c11] %s: ... and the rest of that write is applied as today (%s)', kind, w),
  array['a_admin', 'a_driller'], array[t.del(kind, 'a_driller'), stmt], 'select ' || also)
from t.kinds k cross join lateral t.author_writes(k.kind) where also <> 'true' order by kind, w;

select t.seq(format('[D-1 c11] %s: after %s the record is still an office deletion, and only office_restore_record brings it back', kind, what),
  array['a_admin', 'a_driller', null, null, 'a_admin'],
  array[t.del(kind, 'a_driller'), stmt, t.backdate(kind, 'a_driller'), t.save('after', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format($$ select case when j ->> 'deleted_at' is null and j ->> 'deleted_by' is null and j ->> 'delete_reason' is null
                         and (j ->> 'modified_at')::timestamptz > (select (s.j ->> 'modified_at')::timestamptz from t.saved s where s.k = 'after')
                        then 'true' else 'not restored: ' || j::text end
            from t.st(%L, %L) j $$, tbl, t.id(kind, 'a_driller')))
from t.kinds k cross join lateral t.author_writes(k.kind) order by kind, w;

select t.seq(format('[D-1 c11] %s: every one of the author''s writes in a row, and the office deletion still stands', kind),
  array['a_admin', null] || array(select 'a_driller'::text from t.author_writes(kind)),
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller')] || array(select stmt from t.author_writes(kind) order by w),
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'))
from t.kinds order by kind;

select t.seq(format('[D-1 c11] %s: the author''s write to an office-deleted record writes no audit row of its own', kind),
  array['a_admin', 'a_driller'],
  array[t.del(kind, 'a_driller'), format('update public.%I set deleted_at = null where id = %L', tbl, t.id(kind, 'a_driller'))],
  format('select t.audits(%L, %L) = 1', kind, 'a_driller'))
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- Criterion 12: nothing else loosens
-- ---------------------------------------------------------------------------

select t.ok(format('[D-1 c12] %s holds no DELETE privilege on %s', r, tbl),
  format($$ select not has_table_privilege(%L, 'public.%I', 'DELETE') $$, r, tbl))
from t.kinds cross join (values ('anon'), ('authenticated')) w(r) order by tbl, r;

select t.ok('[D-1 c12] no policy on a record table is for DELETE or for ALL: '
            || coalesce((select string_agg(tablename || '.' || policyname, ', ' order by tablename, policyname) from pg_policies
                         where schemaname = 'public' and tablename in ('boreholes', 'pipe_records', 'drilling_events', 'shift_logs')
                           and cmd in ('DELETE', 'ALL')), 'none'),
  $$ select not exists (select 1 from pg_policies
       where schemaname = 'public' and tablename in ('boreholes', 'pipe_records', 'drilling_events', 'shift_logs')
         and cmd in ('DELETE', 'ALL')) $$);

select t.throws(format('[D-1 c12] %s: %s still cannot DELETE the row', kind, what), actor,
  format('delete from public.%I where id = %L', tbl, t.id(kind, 'a_driller')), '42501')
from t.kinds cross join (values ('a_driller', 'the author'), ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator')) v(actor, what)
order by kind, actor;
select t.seq_throws(format('[D-1 c12] %s: ... nor a row that was deleted from the office', kind),
  array['a_admin', 'a_admin'],
  array[t.del(kind, 'a_driller'), format('delete from public.%I where id = %L', tbl, t.id(kind, 'a_driller'))], '42501')
from t.kinds order by kind;

select t.throws(format('[D-1 c12] pipe_record: %s still cannot soft-delete someone else''s pipe record by a direct update of deleted_at: 42501', what), actor,
  format('update public.pipe_records set deleted_at = now() where id = %L', t.id('pipe_record', 'a_driller')), '42501')
from (values ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator'), ('a_admin2', 'another Super Administrator'), ('a_super', 'a Supervisor')) v(actor, what)
order by actor;
select t.none(format('[D-1 c12] drilling_event: %s still cannot soft-delete someone else''s event by a direct update of deleted_at', what), actor,
  format('update public.drilling_events set deleted_at = now() where id = %L', t.id('drilling_event', 'a_driller')))
from (values ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator'), ('a_super', 'a Supervisor')) v(actor, what)
order by actor;

select t.seq(format('[D-1 c12] %s: %s cannot restore an office deletion by a direct update of deleted_at (refused, or the deletion stands)', kind, what),
  array['a_admin', null, actor],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format('update public.%I set deleted_at = null where id = %L', tbl, t.id(kind, 'a_driller'))],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds cross join (values ('a_admin', 'the Super Administrator who deleted it'), ('a_admin2', 'another Super Administrator'), ('a_plain', 'an Administrator without the grant'), ('a_super', 'a Supervisor')) v(actor, what)
order by kind, actor;

select t.none(format('[D-1 c12] %s: a Super Administrator of B cannot touch the deletion columns of a record of A by a direct update', kind), 'b_admin',
  format('update public.%I set deleted_at = now(), deleted_by = %L, delete_reason = ''forged'' where id = %L',
         tbl, t.uid('b_admin'), t.id(kind, 'a_driller')))
from t.kinds order by kind;
select t.seq(format('[D-1 c12] %s: an office deletion in A is not read by a Super Administrator or a Supervisor of B', kind),
  array['a_admin', 'b_admin', 'b_super'],
  array[t.del(kind, 'a_driller'),
        t.must(format('select count(*) = 0 from public.%I where id = %L', tbl, t.id(kind, 'a_driller'))),
        t.must(format('select count(*) = 0 from public.%I where id = %L', tbl, t.id(kind, 'a_driller')))],
  'select true')
from t.kinds order by kind;

-- The reviewer's correction rule.
select t.ok(format('[D-1 c12] pipe_record: %s still corrects the formation of a crew member''s live pipe record and is stamped as editor', what), actor,
  format('with u as (update public.pipe_records set formation = ''Dolerite'' where id = %L returning edited_by) select edited_by = %L from u',
         t.id('pipe_record', 'a_driller2'), t.uid(actor)))
from (values ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator')) v(actor, what) order by actor;
select t.throws(format('[D-1 c12] pipe_record: %s still cannot change the depth of a crew member''s pipe record', what), actor,
  format('update public.pipe_records set end_depth = 99 where id = %L', t.id('pipe_record', 'a_driller2')), '42501')
from (values ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator')) v(actor, what) order by actor;
select t.none(format('[D-1 c12] drilling_event: %s still cannot change a crew member''s event', what), actor,
  format('update public.drilling_events set title = ''changed'' where id = %L', t.id('drilling_event', 'a_driller2')))
from (values ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator'), ('a_admin', 'a Super Administrator')) v(actor, what) order by actor;
select t.seq('[D-1 c12] pipe_record: deleted from the office and restored, a Supervisor corrects it and is stamped as editor; the office calls themselves stamped nobody',
  array['a_admin', 'a_admin', null, 'a_super'],
  array[t.del('pipe_record', 'a_driller2'), t.res('pipe_record', 'a_driller2'), t.save('restored', 'pipe_record', 'a_driller2'),
        format('update public.pipe_records set formation = ''Dolerite'' where id = %L', t.id('pipe_record', 'a_driller2'))],
  format($$ select (select j ->> 'edited_by' is null from t.saved where k = 'restored')
               and t.st('pipe_records', %L) ->> 'edited_by' = %L $$, t.id('pipe_record', 'a_driller2'), t.uid('a_super')));

-- The subscription guard on ordinary writes.
select t.seq_throws(format('[D-1 c12] %s: in a read-only organization the author''s own write is still refused with SS002', kind),
  array[null, 'a_driller'],
  array['select t.state(''expired'')', format('update public.%I set %I = ''late'' where id = %L', tbl, col, t.id(kind, 'a_driller'))], 'SS002')
from t.kinds order by kind;

-- The grant opens the two functions and nothing else: a Super Administrator
-- still does not write records.
select t.throws(format('[D-1 c12] %s: a Super Administrator still cannot create a record', kind), 'a_admin',
  t.ins(tbl, t.uid('new'), t.rid('boreholes', 'a_admin'), t.uid('a_admin'), t.a()), '42501')
from t.kinds order by kind;

rollback;
select 'done';
