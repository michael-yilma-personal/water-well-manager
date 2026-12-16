-- Helpers shared by the validation checks of task D-1 (office deletion of
-- records): 63_office_delete_attacks.sql and 64_super_admins_lifecycle.sql.
-- Requires lib/helpers.sql, lib/fixture.sql and inc/steps.sql; the caller
-- owns the transaction. (61_office_delete.sql and 62_super_admins.sql, written
-- before the migration existed, carry their own copies and are left as they
-- were.)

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

-- The calls, as statements.
create function t.del(kind_ text, tag text, reason text default 'Logged twice') returns text language sql stable as $$
  select format('select public.office_delete_record(%L, %L, %L)', kind_, t.id(kind_, tag), reason) $$;
create function t.res(kind_ text, tag text) returns text language sql stable as $$
  select format('select public.office_restore_record(%L, %L)', kind_, t.id(kind_, tag)) $$;
create function t.give(org uuid, actor text, val boolean default true) returns text language sql stable as $$
  select format('select public.platform_set_super_admin(%L, %L, %L)', org, t.uid(actor), val) $$;

-- A statement run as its actor inside a block that swallows a refusal, for a
-- step in the middle of a story that may be refused or may go through: what
-- matters is checked afterwards either way.
create function t.attempt(q text) returns text language sql immutable as $$
  select format('do $at$ begin %s; exception when others then null; end $at$', q) $$;

-- The subscription states of the proposal's section 8 (grace_days is 7).
create table t.states (st text primary key, status text, ends interval);
insert into t.states values
  ('trial', 'trial', '1 day'), ('active', 'active', null), ('grace', 'active', '-3 days'),
  ('expired', 'active', '-8 days'), ('suspended', 'suspended', null), ('canceled', 'canceled', null);
create function t.state(s text, org uuid default t.a()) returns void
language sql as $$ select t.sub(org, status, now() + ends) from t.states where st = s $$;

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

-- Copies of a row taken along the way.
create table t.saved (k text primary key, j jsonb);
create function t.save(key text, kind_ text, tag text) returns text language sql stable as $$
  select format('insert into t.saved values (%L, t.st(%L, %L)) on conflict (k) do update set j = excluded.j',
                key, t.tbl(kind_), t.id(kind_, tag)) $$;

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

-- deleted_at, deleted_by and delete_reason of the row with id `rid` are what
-- they were in the copy `key`, which must be an office deletion.
create function t.deletion_kept_at(tbl text, rid uuid, key text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(tbl, rid);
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
create function t.deletion_kept(kind_ text, tag text, key text) returns text language sql stable as $$
  select t.deletion_kept_at(t.tbl(kind_), t.id(kind_, tag), key) $$;

-- The two columns of the row with that id hold nothing. A row that does not
-- exist (the write was refused) holds nothing either.
create function t.unstamped(tbl text, rid uuid) returns text
language plpgsql stable
as $f$
declare j jsonb := t.st(tbl, rid);
begin
  if j is null then return 'true'; end if;
  if not (j ? 'deleted_by' and j ? 'delete_reason') then return 'the row has no deleted_by / delete_reason column'; end if;
  return case when j ->> 'deleted_by' is null and j ->> 'delete_reason' is null then 'true'
              else format('deleted_by is %s, delete_reason is %s', coalesce(j ->> 'deleted_by', 'null'), coalesce(quote_literal(j ->> 'delete_reason'), 'null')) end;
end
$f$;

-- The row is live and unstamped: 'true', or what it is instead.
create function t.live(tbl text, rid uuid) returns text
language plpgsql stable
as $f$
declare j jsonb := t.st(tbl, rid);
begin
  if j is null then return 'the row is gone'; end if;
  return case when j ->> 'deleted_at' is null and j ->> 'deleted_by' is null and j ->> 'delete_reason' is null then 'true'
              else format('deleted_at is %s, deleted_by is %s, delete_reason is %s', coalesce(j ->> 'deleted_at', 'null'),
                          coalesce(j ->> 'deleted_by', 'null'), coalesce(quote_literal(j ->> 'delete_reason'), 'null')) end;
end
$f$;

-- How many audit rows the two office functions have written, for one record
-- and in all.
create function t.audits(kind_ text, tag text) returns bigint language sql stable as $$
  select count(*) from public.audit_log
  where action like 'record.office%' and target = kind_ || ':' || t.id(kind_, tag) $$;
create function t.all_audits() returns bigint language sql stable as $$
  select count(*) from public.audit_log where action like 'record.office%' $$;

-- An INSERT of a new record that arrives already stamped as an office deletion.
create function t.ins_stamped(tbl text, id uuid, borehole uuid, author uuid, by uuid) returns text
language sql immutable as $$
  select replace(replace(t.ins(tbl, id, borehole, author),
                         'recorded_at)', 'recorded_at, deleted_at, deleted_by, delete_reason)'),
                 'now())', format('now(), now(), %L, ''forged'')', by)) $$;

-- Who holds the grant: 'org_a:a_admin, org_b:b_admin' by label, '' when nobody.
-- The caller fills t.labels.
create table t.labels (id uuid primary key, label text);
create function t.grants() returns text language sql stable as $$
  select coalesce(string_agg(coalesce(o.label, s.org_id::text) || ':' || coalesce(u.label, s.user_id::text), ', '
                             order by coalesce(o.label, s.org_id::text), coalesce(u.label, s.user_id::text)), '')
  from public.super_admins s left join t.labels o on o.id = s.org_id left join t.labels u on u.id = s.user_id
$$;
-- The audit rows about grants: 'grant org_a:a_admin by padmin > revoke ...', oldest first.
create function t.grant_audit() returns text language sql stable as $$
  select coalesce(string_agg(replace(a.action, 'super_admin.', '') || ' ' || coalesce(o.label, a.org_id::text, 'no org') || ':'
                             || coalesce(u.label, a.target, 'no target') || ' by ' || coalesce(c.label, a.actor_id::text, 'nobody'),
                             ' > ' order by a.id), '')
  from public.audit_log a left join t.labels o on o.id = a.org_id left join t.labels u on u.id::text = a.target
       left join t.labels c on c.id = a.actor_id
  where a.action like 'super_admin.%'
$$;
-- Criterion 3 as one fact about the whole table: every grant row belongs to a
-- membership that is, right now, an active Administrator's. 'true', or the
-- grants that do not.
create function t.grants_follow_roles() returns text language sql stable as $$
  select coalesce(string_agg(coalesce(o.label, s.org_id::text) || ':' || coalesce(u.label, s.user_id::text), ', '), 'true')
  from public.super_admins s left join t.labels o on o.id = s.org_id left join t.labels u on u.id = s.user_id
  where not exists (select 1 from public.memberships m
                    where m.org_id = s.org_id and m.user_id = s.user_id and m.status = 'active' and m.role = 'Administrator')
$$;
