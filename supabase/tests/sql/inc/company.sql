-- Helpers for the checks of task D-2 (deleting an organization from the
-- console): 67_company_delete.sql and 98_platform_super_rollback.sql.
-- Requires lib/helpers.sql and inc/steps.sql; the caller owns the
-- transaction. Names nothing that may not exist when it loads.

-- The calls, as statements.
create function t.kill(org uuid, reason text default 'Contract ended') returns text language sql immutable as $$
  select format('select public.platform_delete_organization(%L, %L)', org, reason) $$;
create function t.unkill(org uuid) returns text language sql immutable as $$
  select format('select public.platform_restore_organization(%L)', org) $$;

-- One more platform administrator, with no membership; `super` sets the super
-- level the way the owner does, in the database.
create function t.platform_admin(actor text, super boolean) returns void language plpgsql as $f$
begin
  insert into auth.users (id, email) values (t.uid(actor), actor || '@db-test.invalid') on conflict do nothing;
  delete from public.memberships where user_id = t.uid(actor);
  insert into public.platform_admins (user_id) values (t.uid(actor)) on conflict do nothing;
  execute format('update public.platform_admins set is_super = %L where user_id = %L', super, t.uid(actor));
end
$f$;

-- The deletion of one organization as 'who/when/why', 'not deleted', or 'no table'.
create function t.deletion(org uuid) returns text language plpgsql stable as $f$
declare r text;
begin
  if to_regclass('public.organization_deletions') is null then return 'no table'; end if;
  execute format($q$ select format('%%s/%%s/%%s', coalesce(deleted_by::text, '-'), deleted_at, reason)
                     from public.organization_deletions where org_id = %L $q$, org) into r;
  return coalesce(r, 'not deleted');
end
$f$;

-- Every row of every table in public, the accounts and the stored photos,
-- with the place of the row version (so that a row written again with the
-- same values shows too). Left out: the new table, and the audit log, which
-- has checks of its own.
create function t.world() returns jsonb language plpgsql stable as $f$
declare
  r record;
  d text;
  j jsonb := '{}';
begin
  for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where c.relkind in ('r', 'p')
             and (n.nspname = 'public' and c.relname not in ('organization_deletions', 'audit_log')
                  or n.nspname = 'auth' and c.relname = 'users' or n.nspname = 'storage' and c.relname in ('objects', 'buckets'))
  loop
    execute format('select count(*) || '':'' || coalesce(md5(string_agg(x.ctid::text || x::text, ''|'' order by x.ctid)), ''-'') from %I.%I x', r.nspname, r.relname) into d;
    j := j || jsonb_build_object(r.nspname || '.' || r.relname, d);
  end loop;
  return j;
end
$f$;
create table t.worlds (k text primary key, j jsonb);
create function t.keep_world(key text) returns text language sql immutable as $$
  select format('insert into t.worlds values (%L, t.world()) on conflict (k) do update set j = excluded.j', key) $$;
-- 'true' when nothing differs from the copy, `skip` aside; otherwise what does.
create function t.world_is(key text, skip text[] default '{}') returns text language sql stable as $$
  select case when not exists (select 1 from t.worlds where k = key) then 'no copy ' || key || ' was taken'
              when (select count(*) from jsonb_object_keys(t.world())) < 6 then 'the digest covers too few tables'
              else coalesce((select 'changed: ' || string_agg(coalesce(a.key, b.key), ', ' order by coalesce(a.key, b.key))
                             from jsonb_each(t.world()) a
                             full join (select x.* from t.worlds w, jsonb_each(w.j) x where w.k = world_is.key) b on a.key = b.key
                             where a.value is distinct from b.value and coalesce(a.key, b.key) <> all (skip)), 'true') end $$;

-- The audit rows of the two functions, oldest first: 'delete <org> by <actor> > restore ...', by label.
create table t.names (id uuid primary key, label text);
create function t.trail() returns text language sql stable as $$
  select coalesce(string_agg(replace(a.action, 'org.', '') || ' ' || coalesce(o.label, a.org_id::text, 'no org') || ' by '
                             || coalesce(c.label, a.actor_id::text, 'nobody'), ' > ' order by a.id), '')
  from public.audit_log a left join t.names o on o.id = a.org_id left join t.names c on c.id = a.actor_id
  where a.action in ('org.delete', 'org.restore')
$$;

-- The tables of public in which some row holds `needle`, anywhere.
create function t.holding(needle text) returns text language plpgsql stable as $f$
declare
  r record;
  hit boolean;
  found_in text[] := '{}';
begin
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1 loop
    execute format('select exists (select 1 from public.%I x where strpos(to_jsonb(x)::text, %L) > 0)', r.relname, needle) into hit;
    if hit then found_in := found_in || r.relname::text; end if;
  end loop;
  return array_to_string(found_in, ', ');
end
$f$;
