-- SaaS foundation, platform administration: a super level for platform
-- administrators, who may delete an organization and restore it.
--
-- Deleting only marks the organization: one row in organization_deletions.
-- Nothing of it is changed or removed, neither its members, subscription and
-- accounts nor anything an application keeps for it. What locks it out is
-- org_access(), which answers 'none' while the row exists, whatever the
-- subscription says. Every rule an application or a member function bases on
-- org_access() follows. Restoring removes the row.
--
-- Reusable like saas_core. It names one thing an application may have added:
-- organizations.is_founding, the mark of the organization that older
-- installed clients and new accounts depend on, which cannot be deleted. The
-- mark is read from the row as a whole, so a database without that column
-- (the foundation alone) has no such organization and nothing fails.
--
-- The super level is platform_admins.is_super. No client can write that
-- table, so it is given in the database, by the project's owner:
--   update public.platform_admins set is_super = true where user_id = '<id>';
--
-- Refusals of delete and restore, in this order:
--   42501  the caller is not a super platform administrator
--   22023  no such organization; delete only: it is the founding one, or the
--          reason is blank or longer than 500 characters after trimming
-- The list of what is deleted is for every platform administrator (42501 for
-- anyone else).
--
-- organization_deletions has row level security, no policy and no grant for
-- an API role: it is read through platform_deleted_organizations() only. The
-- reason stays there. It is not in the audit rows (org.delete, org.restore),
-- because an organization's administrators read their organization's.
--
-- The table and the functions are created together with their grants inside
-- one DO block, which is one statement (see saas_core and saas_members for why).
--
-- Re-runnable. Rollback: supabase/rollback/20261215000000_saas_platform_super.sql.
-- NOTE: 20261125000000 defines org_access() with CREATE OR REPLACE. Applying
-- that file again puts its version back, which gives a deleted organization
-- its access; apply this file again after it.

do $do$
begin
  alter table public.platform_admins
    add column if not exists is_super boolean not null default false;

  -- A row means the organization is deleted.
  create table if not exists public.organization_deletions (
    org_id     uuid primary key references public.organizations (id),
    deleted_at timestamptz not null default now(),
    -- The organization stays deleted when the account of who did it goes.
    deleted_by uuid references auth.users (id) on delete set null,
    reason     text not null
  );

  alter table public.organization_deletions enable row level security;

  revoke all on public.organization_deletions from anon, authenticated;
  grant all on public.organization_deletions to service_role;

  create or replace function public.is_platform_super_admin()
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
  as $fn$
    select exists (
      select 1 from public.platform_admins p where p.user_id = auth.uid() and p.is_super
    );
  $fn$;

  -- As in saas_subscriptions, and 'none' for a deleted organization.
  create or replace function public.org_access(org uuid)
  returns text
  language sql
  stable
  security definer
  set search_path = public
  as $fn$
    select coalesce((
      select case
               when s.status not in ('trial', 'active') then 'none'
               when s.ends_at is null
                 or now() <= s.ends_at + s.grace_days * interval '24 hours' then 'full'
               else 'read_only'
             end
      from public.subscriptions s
      where s.org_id = org
        and not exists (
          select 1 from public.organization_deletions d where d.org_id = org)), 'none');
  $fn$;

  -- Deleting and restoring lock the organization's row (the lock the member
  -- functions take), so of two calls at the same moment the second waits,
  -- sees what the first did, changes nothing and writes no audit row. The
  -- caller is checked before the lock, so that nobody else can take it, and
  -- again after it, because the super level may have been taken away during
  -- the wait. Each statement of a volatile function sees what was committed
  -- before it (READ COMMITTED, which the API uses).
  create or replace function public.platform_delete_organization(p_org uuid, p_reason text)
  returns void
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  declare
    org jsonb;
    -- Trimmed of everything JavaScript's trim() removes, so a console and
    -- this function agree on what is blank and on the length.
    why text := btrim(p_reason, U&' \0009\000A\000B\000C\000D\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  begin
    if not public.is_platform_super_admin() then
      raise exception 'Super platform administrators only.' using errcode = '42501';
    end if;
    select to_jsonb(o) into org from public.organizations o where o.id = p_org for no key update;
    if not public.is_platform_super_admin() then
      raise exception 'Super platform administrators only.' using errcode = '42501';
    end if;
    if org is null then
      raise exception 'No such organization.' using errcode = '22023';
    end if;
    if (org ->> 'is_founding')::boolean then
      raise exception 'The founding organization cannot be deleted.' using errcode = '22023';
    end if;
    if why is null or why = '' or char_length(why) > 500 then
      raise exception 'Give a reason of 1 to 500 characters.' using errcode = '22023';
    end if;

    insert into public.organization_deletions (org_id, deleted_by, reason)
    values (p_org, auth.uid(), why)
    on conflict (org_id) do nothing;
    if found then
      insert into public.audit_log (actor_id, org_id, action)
      values (auth.uid(), p_org, 'org.delete');
    end if;
  end
  $fn$;

  create or replace function public.platform_restore_organization(p_org uuid)
  returns void
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  begin
    if not public.is_platform_super_admin() then
      raise exception 'Super platform administrators only.' using errcode = '42501';
    end if;
    perform 1 from public.organizations o where o.id = p_org for no key update;
    if not found then
      raise exception 'No such organization.' using errcode = '22023';
    end if;
    if not public.is_platform_super_admin() then
      raise exception 'Super platform administrators only.' using errcode = '42501';
    end if;

    delete from public.organization_deletions d where d.org_id = p_org;
    if found then
      insert into public.audit_log (actor_id, org_id, action)
      values (auth.uid(), p_org, 'org.restore');
    end if;
  end
  $fn$;

  -- The deleted organizations, the last one first. The email is null when
  -- the account is gone.
  create or replace function public.platform_deleted_organizations()
  returns table (org_id uuid, deleted_at timestamptz, deleted_by_email text, reason text)
  language plpgsql
  stable
  security definer
  set search_path = public
  as $fn$
  begin
    if not public.is_platform_admin() then
      raise exception 'Platform administrators only.' using errcode = '42501';
    end if;
    return query
      select d.org_id, d.deleted_at, u.email::text, d.reason
      from public.organization_deletions d
      left join auth.users u on u.id = d.deleted_by
      order by d.deleted_at desc, d.org_id;
  end
  $fn$;

  revoke execute on function public.org_access(uuid), public.is_platform_super_admin()
    from public, anon;
  grant execute on function public.org_access(uuid), public.is_platform_super_admin()
    to authenticated, service_role;

  -- As every platform function: the service role is not a platform
  -- administrator and holds no EXECUTE either.
  revoke execute on function
    public.platform_delete_organization(uuid, text), public.platform_restore_organization(uuid),
    public.platform_deleted_organizations()
    from public, anon, service_role;
  grant execute on function
    public.platform_delete_organization(uuid, text), public.platform_restore_organization(uuid),
    public.platform_deleted_organizations()
    to authenticated;
end
$do$;
