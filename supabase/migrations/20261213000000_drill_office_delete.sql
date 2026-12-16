-- Office deletion of records for Drill (task D-1): a Super Administrator may
-- delete and restore a pipe record or a drilling event from the office, as a
-- soft delete with a required reason.
--
-- A Super Administrator is not a role. It is a grant on top of the
-- Administrator role, per organization: an ACTIVE Administrator of the
-- organization whom a platform administrator has marked so. An organization's
-- Administrators cannot give it to themselves or to each other.
--
-- What this file adds:
--   super_admins                 who holds the grant (read-only for clients)
--   is_org_super_admin(org)      true for the caller when both hold
--   platform_set_super_admin(), platform_super_admins()
--                                the platform administrator gives, takes and
--                                lists the grants
--   deleted_by, delete_reason    on pipe_records and drilling_events; a record
--                                with a delete_reason was deleted from the
--                                office, one with deleted_at alone was deleted
--                                by its author at the rig
--   office_delete_record(), office_restore_record()
--                                the only way those two columns are written
--   a fixed id                   on those two tables a write through the API
--                                can no longer change a record's id (section 3)
--
-- Refusals of the two office functions, in this order:
--   42501  the caller is not a Super Administrator of the record's
--          organization, or the id names no record (the same answer, so it
--          does not say whether a record exists)
--   22023  the kind is not 'pipe_record' or 'drilling_event'
--   SS002  the organization's access is not 'full' (as for any record write)
--   22023  the reason is blank or longer than 500 characters after trimming
--   OD001  restore only: the record was deleted by its author at the rig
-- 42501 and SS002 are decided twice: when the call begins and again once the
-- record is locked, so they hold at the moment the record is changed.
--
-- How a write by the office functions is told apart from a direct write.
-- The two triggers that guard the deletion columns (office_delete_guard and
-- pipe_records_guard_update) bind a write only when row
-- level security is active for the role executing it: row_security_active(),
-- the test subscription_write_guard already uses. Through the API a
-- statement runs as `authenticated` (or `anon`), for which it is always
-- active: it follows from the role, not from anything the client sends, and
-- no header, claim or setting changes it. It is not active only for the
-- tables' owner and for roles that bypass row level security, that is: inside
-- a SECURITY DEFINER function, for the service role, and for a migration.
-- The only SECURITY DEFINER functions that write to the record tables are
-- the two office functions below, and each checks the caller itself before
-- it writes. Whoever adds another one takes on the same duty.
--
-- Installed builds (1.1.7 to 1.3.3) are not changed and send neither column.
-- Their upsert and their own soft delete work as before. For a record deleted
-- from the office, their write is applied except for deleted_at, which stays
-- as the office left it; the device drops the record at its next download.
-- They never send an id other than the row's own (an upsert on the id, an
-- update by the id), so the fixed id changes nothing for them.
--
-- Nothing of an earlier migration is rewritten except the body of
-- pipe_records_guard_update() (section 4). NOTE: 20260928000000 defines that
-- function with CREATE OR REPLACE. Applying that file again puts its version
-- back, which refuses an office deletion of a pipe record (42501); apply this
-- file again after it, as the order of the migrations does.
--
-- No existing row is written: modified_at does not move, so no device
-- downloads anything again.
--
-- Tables and functions are created together with their grants inside one DO
-- block, which is one statement (see saas_core and saas_members for why).
--
-- Re-runnable. Rollback: supabase/rollback/20261213000000_drill_office_delete.sql.

-- ---------------------------------------------------------------------------
-- 1. The grant
-- ---------------------------------------------------------------------------
--
-- A row exists only for a membership, and goes with it: removing the member
-- or deleting the account removes the grant (the cascade), and section 2
-- removes it when the membership stops being an active Administrator's.
-- Clients only read: a member their own row, an Administrator their
-- organization's. No INSERT, UPDATE or DELETE is granted to an API role and
-- no policy allows one.
do $do$
begin
  create table if not exists public.super_admins (
    org_id     uuid not null,
    user_id    uuid not null,
    -- The platform administrator who gave it; kept when that account goes.
    granted_by uuid references auth.users (id) on delete set null,
    granted_at timestamptz not null default now(),
    primary key (org_id, user_id),
    foreign key (org_id, user_id)
      references public.memberships (org_id, user_id) on delete cascade
  );

  alter table public.super_admins enable row level security;

  revoke all on public.super_admins from anon, authenticated;
  grant select on public.super_admins to authenticated;
  grant all on public.super_admins to service_role;

  drop policy if exists super_admins_select on public.super_admins;
  create policy super_admins_select on public.super_admins
    for select to authenticated
    using (
      (user_id = (select auth.uid()) and public.is_org_member(org_id))
      or public.is_org_admin(org_id)
    );
end
$do$;

-- ---------------------------------------------------------------------------
-- 2. The grant's functions and triggers
-- ---------------------------------------------------------------------------
do $do$
begin
  -- Every grant given or taken writes one audit row, whoever caused it and
  -- however: the platform function, the end of the role, the removal of the
  -- member or the deletion of the account. Written by the table itself so
  -- that none of those paths can forget it. The actor is the signed-in
  -- caller, null when there is none.
  create or replace function public.super_admins_audit()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  begin
    if tg_op = 'INSERT' then
      insert into public.audit_log (actor_id, org_id, action, target)
      values (auth.uid(), new.org_id, 'super_admin.grant', new.user_id::text);
    else
      insert into public.audit_log (actor_id, org_id, action, target)
      values (auth.uid(), old.org_id, 'super_admin.revoke', old.user_id::text);
    end if;
    return null;
  end
  $fn$;

  -- The grant ends with the role: when a membership is no longer an active
  -- Administrator's, its grant is deleted, so becoming an Administrator
  -- again does not bring it back. Whoever changes the membership: a member
  -- function, the legacy profile or a ban (drill_tenancy, section 3).
  create or replace function public.super_admins_end_with_role()
  returns trigger
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  begin
    if not (new.status = 'active' and new.role = any (public.saas_admin_roles())) then
      delete from public.super_admins s
      where s.org_id = new.org_id and s.user_id = new.user_id;
    end if;
    return null;
  end
  $fn$;

  -- True only when the caller is, right now, an active Administrator of the
  -- organization AND holds the grant: a grant row alone gives nothing.
  create or replace function public.is_org_super_admin(org uuid)
  returns boolean
  language sql
  stable
  security definer
  set search_path = public
  as $fn$
    select public.is_org_admin(org)
       and exists (
         select 1 from public.super_admins s
         where s.org_id = org and s.user_id = auth.uid()
       );
  $fn$;

  -- Gives (p_super true) or takes (false) the grant. Giving one that exists
  -- and taking one that does not change nothing and are not errors.
  create or replace function public.platform_set_super_admin(
    p_org uuid, p_user uuid, p_super boolean)
  returns void
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  begin
    if not public.is_platform_admin() then
      raise exception 'Platform administrators only.' using errcode = '42501';
    end if;
    if p_super is null then
      raise exception 'Say whether the grant is given (true) or taken (false).'
        using errcode = '22023';
    end if;

    if not p_super then
      delete from public.super_admins s where s.org_id = p_org and s.user_id = p_user;
      return;
    end if;

    -- The membership is locked until this transaction ends, so a change of
    -- its role or status waits and then ends the grant given here, and one
    -- that came first is seen here.
    perform 1 from public.memberships m
    where m.org_id = p_org and m.user_id = p_user
      and m.status = 'active' and m.role = any (public.saas_admin_roles())
    for share;
    if not found then
      raise exception 'Only an active Administrator of the organization can be made a Super Administrator.'
        using errcode = '22023';
    end if;

    insert into public.super_admins (org_id, user_id, granted_by)
    values (p_org, p_user, auth.uid())
    on conflict (org_id, user_id) do nothing;
  end
  $fn$;

  -- The user ids holding the grant in one organization.
  create or replace function public.platform_super_admins(p_org uuid)
  returns setof uuid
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
      select s.user_id from public.super_admins s where s.org_id = p_org order by s.user_id;
  end
  $fn$;

  revoke execute on function public.super_admins_audit(), public.super_admins_end_with_role()
    from public, anon, authenticated;

  revoke execute on function public.is_org_super_admin(uuid) from public, anon;
  grant execute on function public.is_org_super_admin(uuid) to authenticated, service_role;

  -- As every platform function: the service role is not a platform
  -- administrator and holds no EXECUTE either.
  revoke execute on function
    public.platform_set_super_admin(uuid, uuid, boolean), public.platform_super_admins(uuid)
    from public, anon, service_role;
  grant execute on function
    public.platform_set_super_admin(uuid, uuid, boolean), public.platform_super_admins(uuid)
    to authenticated;

  drop trigger if exists super_admins_audit on public.super_admins;
  create trigger super_admins_audit
    after insert or delete on public.super_admins
    for each row execute function public.super_admins_audit();

  drop trigger if exists memberships_super_admin_end on public.memberships;
  create trigger memberships_super_admin_end
    after update on public.memberships
    for each row
    when (old.role is distinct from new.role or old.status is distinct from new.status)
    execute function public.super_admins_end_with_role();
end
$do$;

-- ---------------------------------------------------------------------------
-- 3. Who and why, on the two record tables
-- ---------------------------------------------------------------------------

-- For a write through the API (see the head of this file for how that is
-- known), deleted_by and delete_reason keep the values they had, whatever was
-- sent: null on a new row. And a record deleted from the office keeps its
-- deleted_at too, so its author's replayed upsert, own soft delete or
-- "undelete" neither moves nor undoes the office's deletion; the rest of that
-- write is applied. Ignored, not refused: a refusal would park the record on
-- the author's phone.
--
-- An update through the API keeps the row's id as well, on every row and not
-- only on a deleted one. The audit rows and the restore name a record by its
-- id: if the author of an office-deleted record could give the row another id
-- and insert a new record under the old one, that record would be live again
-- with no restore, and its audit trail would tell of another row.
--
-- Not security definer: it must see who is writing.
do $do$
begin
  create or replace function public.office_delete_guard()
  returns trigger
  language plpgsql
  set search_path = public
  as $fn$
  begin
    if row_security_active(tg_relid) then
      if tg_op = 'INSERT' then
        new.deleted_by := null;
        new.delete_reason := null;
      else
        new.id := old.id;
        new.deleted_by := old.deleted_by;
        new.delete_reason := old.delete_reason;
        if old.delete_reason is not null then
          new.deleted_at := old.deleted_at;
        end if;
      end if;
    end if;
    return new;
  end
  $fn$;

  revoke execute on function public.office_delete_guard() from public, anon, authenticated;
end
$do$;

-- The columns and the trigger that guards them appear in one statement: an
-- API role holds UPDATE on the whole table, so a column without its guard
-- could be written by anyone who may update the row.
--
-- Added without a default, so no existing row is rewritten and modified_at
-- stays where it was. deleted_by follows pipe_records.edited_by: the name is
-- dropped when the account is deleted, the deletion and its reason stay.
--
-- On pipe_records the trigger's name sorts after pipe_records_guard_update,
-- so a reviewer's direct change of deleted_at is still refused there first.
do $do$
declare
  t text;
begin
  foreach t in array array['pipe_records', 'drilling_events']
  loop
    execute format(
      'alter table public.%I '
      'add column if not exists deleted_by uuid references auth.users (id) on delete set null, '
      'add column if not exists delete_reason text',
      t);

    execute format('drop trigger if exists %I on public.%I', t || '_office_delete_guard', t);
    execute format(
      'create trigger %I before insert or update on public.%I '
      'for each row execute function public.office_delete_guard()',
      t || '_office_delete_guard', t);
  end loop;
end
$do$;

-- ---------------------------------------------------------------------------
-- 4. The pipe-record column guard lets the office functions through
-- ---------------------------------------------------------------------------
--
-- This is the function of 20260928000000, bound to the writes for which row
-- level security is active: every write of a signed-in user through the API.
-- For those nothing changes, neither the author rule ("only the author
-- changes depth, time, operator or deletes") nor the stamping of edited_by
-- and edited_at, which no client can write.
--
-- Two writes by the tables' owner need it to stand aside:
--   - the office functions of section 5 set deleted_at on a pipe record its
--     author did not delete;
--   - deleting an account clears edited_by (ON DELETE SET NULL). Putting it
--     back left the record naming an account that is gone and, now that
--     deleted_by is a second such key, made PostgreSQL refuse the deletion
--     of an account that had both corrected and deleted one record (23503).
--     edited_at stays: the correction was made then.
-- The service role and a migration are not bound either: what they write to
-- edited_by and edited_at is what is stored, and a correction they make is
-- not stamped.
create or replace function public.pipe_records_guard_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not row_security_active(tg_relid) then
    return new;
  end if;

  if auth.uid() is not null and auth.uid() <> old.created_by then
    if (new.borehole_id, new.pipe_number, new.start_depth, new.end_depth,
        new.pipe_length, new.start_time, new.end_time, new.duration_seconds,
        new.paused_seconds, new.pauses, new.penetration_rate, new.operator,
        new.gps, new.photo_path, new.created_by, new.recorded_at,
        new.received_at, new.deleted_at)
       is distinct from
       (old.borehole_id, old.pipe_number, old.start_depth, old.end_depth,
        old.pipe_length, old.start_time, old.end_time, old.duration_seconds,
        old.paused_seconds, old.pauses, old.penetration_rate, old.operator,
        old.gps, old.photo_path, old.created_by, old.recorded_at,
        old.received_at, old.deleted_at)
    then
      raise exception 'Only the author can change depth, time, operator or delete a pipe record. Reviewers may correct formation, bit, pressures, water strike and remarks.'
        using errcode = '42501';
    end if;
  end if;

  if (new.formation, new.bit_type, new.bit_diameter, new.air_pressure,
      new.compressor_pressure, new.water_strike, new.water_strike_details,
      new.remarks)
     is distinct from
     (old.formation, old.bit_type, old.bit_diameter, old.air_pressure,
      old.compressor_pressure, old.water_strike, old.water_strike_details,
      old.remarks)
  then
    new.edited_by := coalesce(auth.uid(), old.edited_by);
    new.edited_at := now();
  else
    new.edited_by := old.edited_by;
    new.edited_at := old.edited_at;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Delete and restore from the office
-- ---------------------------------------------------------------------------
--
-- Both are security definer: a Super Administrator has no policy to update
-- an event, nor to change deleted_at on someone else's pipe record, and gets
-- none. So each checks the caller itself, first of all, and writes one audit
-- row with every change it makes. A call that changes nothing writes none.
--
-- The table is named from the kind by a CASE over two constants and nothing
-- the caller sends reaches the statement text: the id and the reason are
-- passed as parameters.
--
-- Who is refused comes before every other check. With an unknown kind no
-- record can be looked up, so the question is then whether the caller is a
-- Super Administrator anywhere at all.
--
-- The grant and the access level must be those at the moment the record is
-- changed. Locking the record can wait for another transaction, and the grant
-- may be taken away or the subscription may end meanwhile. So once the record
-- is locked, whose it is, the grant and the access level are read again. Each
-- statement of a volatile plpgsql function takes a new snapshot (READ
-- COMMITTED, which the API uses), so the second reading sees what was
-- committed during the wait although is_org_super_admin() and org_access()
-- are stable. (A transaction in REPEATABLE READ or SERIALIZABLE keeps one
-- snapshot throughout, so there the second reading can see no more than the
-- first. A client of the API cannot ask for either.) The first reading stays
-- where it was: a caller who is refused is refused as before and locks
-- nothing.
do $do$
begin
  create or replace function public.office_delete_record(
    p_kind text, p_id uuid, p_reason text)
  returns void
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  declare
    tbl text := case p_kind when 'pipe_record' then 'pipe_records'
                            when 'drilling_event' then 'drilling_events' end;
    org uuid;
    borehole uuid;
    -- Trimmed of everything JavaScript's trim() removes, so the dashboard
    -- and this function agree on what is blank and on the length.
    reason text := btrim(p_reason, U&' \0009\000A\000B\000C\000D\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
    changed bigint;
  begin
    if tbl is not null then
      execute format('select r.org_id, r.borehole_id from public.%I r where r.id = $1', tbl)
        into org, borehole using p_id;
    end if;
    if (tbl is not null and (org is null or not public.is_org_super_admin(org)))
       or (tbl is null and not exists (
             select 1 from public.super_admins s
             where s.user_id = auth.uid() and public.is_org_super_admin(s.org_id))) then
      raise exception 'Only a Super Administrator of the organization can delete or restore a record.'
        using errcode = '42501';
    end if;
    if tbl is null then
      raise exception 'A pipe record or a drilling event can be deleted from the office, nothing else.'
        using errcode = '22023';
    end if;
    if public.org_access(org) <> 'full' then
      raise exception 'The organization''s subscription does not allow changes.'
        using errcode = 'SS002';
    end if;
    if reason is null or reason = '' or char_length(reason) > 500 then
      raise exception 'Give a reason of 1 to 500 characters.' using errcode = '22023';
    end if;

    -- Locked, then checked again (see above). A record that has gone
    -- meanwhile is answered like one that never was.
    execute format(
      'select r.org_id, r.borehole_id from public.%I r where r.id = $1 for update', tbl)
      into org, borehole using p_id;
    if org is null or not public.is_org_super_admin(org) then
      raise exception 'Only a Super Administrator of the organization can delete or restore a record.'
        using errcode = '42501';
    end if;
    if public.org_access(org) <> 'full' then
      raise exception 'The organization''s subscription does not allow changes.'
        using errcode = 'SS002';
    end if;

    -- A record that is already deleted, from the office or at the rig, is
    -- left exactly as it is.
    execute format(
      'update public.%I r set deleted_at = now(), deleted_by = $2, delete_reason = $3 '
      'where r.id = $1 and r.deleted_at is null', tbl)
      using p_id, auth.uid(), reason;
    get diagnostics changed = row_count;

    if changed > 0 then
      insert into public.audit_log (actor_id, org_id, action, target, details)
      values (auth.uid(), org, 'record.office_delete', p_kind || ':' || p_id,
              jsonb_build_object('borehole_id', borehole, 'reason', reason));
    end if;
  end
  $fn$;

  -- Brings back a record that was deleted from the office. One its author
  -- deleted at the rig is refused (OD001): the office does not overrule the
  -- crew's own deletion. A live record is left as it is.
  create or replace function public.office_restore_record(p_kind text, p_id uuid)
  returns void
  language plpgsql
  security definer
  set search_path = public
  as $fn$
  declare
    tbl text := case p_kind when 'pipe_record' then 'pipe_records'
                            when 'drilling_event' then 'drilling_events' end;
    org uuid;
    borehole uuid;
    was_at timestamptz;
    was_by uuid;
    was_reason text;
  begin
    if tbl is not null then
      execute format('select r.org_id, r.borehole_id from public.%I r where r.id = $1', tbl)
        into org, borehole using p_id;
    end if;
    if (tbl is not null and (org is null or not public.is_org_super_admin(org)))
       or (tbl is null and not exists (
             select 1 from public.super_admins s
             where s.user_id = auth.uid() and public.is_org_super_admin(s.org_id))) then
      raise exception 'Only a Super Administrator of the organization can delete or restore a record.'
        using errcode = '42501';
    end if;
    if tbl is null then
      raise exception 'A pipe record or a drilling event can be restored from the office, nothing else.'
        using errcode = '22023';
    end if;
    if public.org_access(org) <> 'full' then
      raise exception 'The organization''s subscription does not allow changes.'
        using errcode = 'SS002';
    end if;

    -- Locked, so that what the audit row says was undone is what was undone,
    -- then checked again (see above). A record that has gone meanwhile is
    -- answered like one that never was.
    execute format(
      'select r.org_id, r.borehole_id, r.deleted_at, r.deleted_by, r.delete_reason '
      'from public.%I r where r.id = $1 for update', tbl)
      into org, borehole, was_at, was_by, was_reason using p_id;
    if org is null or not public.is_org_super_admin(org) then
      raise exception 'Only a Super Administrator of the organization can delete or restore a record.'
        using errcode = '42501';
    end if;
    if public.org_access(org) <> 'full' then
      raise exception 'The organization''s subscription does not allow changes.'
        using errcode = 'SS002';
    end if;
    if was_at is null then
      return;
    end if;
    if was_reason is null then
      raise exception 'This record was deleted by its author at the rig. It cannot be restored from the office.'
        using errcode = 'OD001';
    end if;

    execute format(
      'update public.%I r set deleted_at = null, deleted_by = null, delete_reason = null where r.id = $1', tbl)
      using p_id;

    insert into public.audit_log (actor_id, org_id, action, target, details)
    values (auth.uid(), org, 'record.office_restore', p_kind || ':' || p_id,
            jsonb_build_object('borehole_id', borehole, 'reason', was_reason,
                               'deleted_by', was_by, 'deleted_at', was_at));
  end
  $fn$;

  -- For signed-in users only: the service role has no user to record as the
  -- one who deleted.
  revoke execute on function
    public.office_delete_record(text, uuid, text), public.office_restore_record(text, uuid)
    from public, anon, service_role;
  grant execute on function
    public.office_delete_record(text, uuid, text), public.office_restore_record(text, uuid)
    to authenticated;
end
$do$;
