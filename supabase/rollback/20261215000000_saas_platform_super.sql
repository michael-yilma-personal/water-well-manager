-- Rollback of 20261215000000_saas_platform_super.sql.
--
-- Run FIRST (newest first), before any other rollback.
--
-- REFUSES, changing nothing, while any organization is deleted: without the
-- migration a deleted organization would silently have its access back.
-- Restore each of them first (the console, or platform_restore_organization()).
--
-- This DELETES WHO HAS THE SUPER LEVEL (platform_admins.is_super). Applying
-- the migration again does not bring it back: nobody has it until the owner
-- gives it again. The audit rows (org.delete, org.restore) stay.
--
-- org_access() is put back as 20261125000000 defines it. One statement, so
-- the refusal holds and nothing is half done even when the caller does not
-- wrap the file. No transaction statements: the caller wraps it.

do $do$
declare
  deleted bigint;
begin
  if to_regclass('public.organization_deletions') is not null then
    -- Nobody deletes an organization between the count and the drop.
    lock table public.organization_deletions in access exclusive mode;
    select count(*) into deleted from public.organization_deletions;
    if deleted > 0 then
      raise exception 'Not rolled back: % organization(s) are deleted, and would silently have their access back. Restore them first (platform_restore_organization), then run this again.', deleted;
    end if;
  end if;

  drop function if exists public.platform_deleted_organizations();
  drop function if exists public.platform_restore_organization(uuid);
  drop function if exists public.platform_delete_organization(uuid, text);
  drop function if exists public.is_platform_super_admin();

  -- Not brought back where the subscriptions were rolled back already. Its
  -- grants are the same before and after, and stay. The body is
  -- 20261125000000's to the byte.
  if to_regprocedure('public.org_access(uuid)') is not null then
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
      where s.org_id = org), 'none');
  $fn$;
  end if;

  drop table if exists public.organization_deletions;
  alter table public.platform_admins drop column if exists is_super;
end
$do$;
