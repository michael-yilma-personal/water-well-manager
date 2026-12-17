-- Rollback of 20261213000000_drill_office_delete.sql.
--
-- Newest first: run it after the rollback of
-- 20261215000000_saas_platform_super.sql and before every older one
-- (super_admins references memberships).
--
-- This DELETES EVERY SUPER ADMINISTRATOR GRANT, and on every pipe record and
-- drilling event the name of who deleted it from the office and the reason.
-- Applying the migration again afterwards does not bring them back: nobody is
-- a Super Administrator until a platform administrator says so again.
--
-- A record that was deleted from the office STAYS DELETED: deleted_at is not
-- touched, so no row is rewritten and modified_at does not move. Without its
-- reason it can no longer be told from a record its author deleted, and from
-- then on its author can bring it back from their phone, as before the
-- migration. Who deleted it and why remain in audit_log (record.office_delete,
-- record.office_restore, super_admin.grant, super_admin.revoke): those rows
-- stay. EXPORT public.super_admins AND THE deleted_by AND delete_reason OF
-- public.pipe_records AND public.drilling_events FIRST if they are needed.
--
-- pipe_records_guard_update() is put back as 20260928000000 defines it. No
-- transaction statements: the caller wraps it.

drop function if exists public.office_restore_record(text, uuid);
drop function if exists public.office_delete_record(text, uuid, text);

-- The body is 20260928000000's to the byte.
create or replace function public.pipe_records_guard_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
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

-- The guard goes together with the columns it guards. With it goes the fixed
-- id: as before the migration, an update through the API can change a
-- record's id on these two tables.
do $do$
declare
  t text;
begin
  foreach t in array array['pipe_records', 'drilling_events']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_office_delete_guard', t);
    execute format(
      'alter table public.%I drop column if exists deleted_by, drop column if exists delete_reason', t);
  end loop;
end
$do$;
drop function if exists public.office_delete_guard();

drop trigger if exists memberships_super_admin_end on public.memberships;
drop function if exists public.platform_super_admins(uuid);
drop function if exists public.platform_set_super_admin(uuid, uuid, boolean);
drop function if exists public.is_org_super_admin(uuid);

-- The table takes its policy and its audit trigger with it; dropping a table
-- fires no row trigger, so this writes no audit row.
drop table if exists public.super_admins;
drop function if exists public.super_admins_end_with_role();
drop function if exists public.super_admins_audit();
