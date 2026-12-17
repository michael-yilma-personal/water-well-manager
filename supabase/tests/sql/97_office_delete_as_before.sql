-- Task D-1, validation: "exactly as before", taken literally.
--
-- Criterion 10: "... provided the field app's existing upsert and soft
-- delete, which name neither column, work exactly as today." Criterion 12:
-- "The reviewer's correction rule, the subscription guard, the organization
-- guards and tenant isolation behave as before." Criterion 18/19: no change
-- for an installed build (1.1.7 to 1.3.3).
--
-- "Before" is a database without the migration, and one transaction can have
-- both: the same story of statements is run with the migration applied, then
-- again after the migration's rollback script (which local.sh shows puts the
-- catalog back exactly), then again with the migration applied a second
-- time. Each time the story is undone, and what it did is carried out: for
-- every step whether it ran and on how many rows, or the SQLSTATE and message
-- it was refused with; then every row of the four record tables, column by
-- column (deleted_by and delete_reason left out, they exist in one world
-- only), and the audit rows it wrote. The three results must be identical.
-- now() does not move inside a transaction, so the timestamps the triggers
-- stamp are the same in all three.
--
-- The statements are the ones the installed builds and the dashboard send
-- (src/services/syncTransport.ts, src/services/mappers.ts, adminApi.ts):
--   upsert       INSERT of the full payload ... ON CONFLICT (id) DO UPDATE SET
--                every payload column = EXCLUDED.column. The payload never
--                names deleted_at, deleted_by or delete_reason.
--   soft delete  UPDATE ... SET deleted_at = <the device's clock> WHERE id = ...
--   correction   UPDATE of the End Pipe fields by a reviewer.
--
-- Two guards against a comparison that passes for the wrong reason: what each
-- step of each story must do is written out by hand and checked first (a
-- story whose statements are all refused by a typo would otherwise be "the
-- same" in every world), and the tool is tried on two stories that differ.
--
-- None of these stories names an id other than the row's own, because no
-- installed build does, so their expectation stands unchanged. The ONE write
-- that is meant to differ since 2026-12-13 (criterion 11, RF-268) has a story
-- of its own, kept out of t.stories: a write that names another id. With the
-- migration the id stays; without it the row gets the other id; everything
-- else the write does must be the same in both worlds.
--
-- Also here, because it needs the rollback script: a record deleted from the
-- office before a rollback stays deleted and is not written by the rollback
-- (criterion 13, as local.sh requires of every existing row), and the audit
-- rows stay, as after every other rollback script of this project.
--
-- run.sh passes the file paths as psql variables and refuses to run this file
-- when one of them is missing or contains transaction control.
-- plan: 90
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql

create function t.a() returns uuid language sql immutable as $$ select t.uid('org_a') $$;
create function t.b() returns uuid language sql immutable as $$ select t.uid('org_b') $$;

-- --- the statements ----------------------------------------------------------

create function t.upsert_sql(tbl text, cols text[], vals text[]) returns text language sql immutable as $$
  select format('insert into public.%I (%s) values (%s) on conflict (id) do update set %s', tbl,
                array_to_string(cols, ', '), array_to_string(vals, ', '),
                (select string_agg(c || ' = excluded.' || c, ', ' order by o) from unnest(cols) with ordinality u(c, o)))
$$;

-- pipeToRow of the current build. `old` leaves out paused_seconds and pauses,
-- as the builds from before pausing do.
create function t.pipe_upsert(id uuid, borehole uuid, author uuid, formation text default 'Granite', depth numeric default 6, old boolean default false)
returns text language sql immutable as $$
  select t.upsert_sql('pipe_records',
    array['id', 'borehole_id', 'pipe_number', 'start_depth', 'end_depth', 'pipe_length', 'start_time', 'end_time', 'duration_seconds']
      || case when old then '{}'::text[] else array['paused_seconds', 'pauses'] end
      || array['penetration_rate', 'formation', 'water_strike', 'water_strike_details', 'air_pressure', 'compressor_pressure',
               'bit_type', 'bit_diameter', 'operator', 'remarks', 'gps', 'photo_path', 'created_by', 'recorded_at'],
    array[quote_literal(id), quote_literal(borehole), '1', '0', depth::text, '6', $v$'2026-12-13 07:00:00+00'$v$, $v$'2026-12-13 07:30:00+00'$v$, '1800']
      || case when old then '{}'::text[] else array['120', $v$'[{"start": "2026-12-13T07:10:00.000Z", "end": "2026-12-13T07:12:00.000Z"}]'$v$] end
      || array['12', quote_literal(formation), 'true', $v$'{"depth": 6, "flowRateLpm": 40}'$v$, '250', '220',
               $v$'DTH Hammer - Button Bit'$v$, '8.5', $v$'Test Driller'$v$, $v$'as sent by the phone'$v$, $v$'{"lat": -1.28, "lng": 36.82}'$v$, 'null',
               quote_literal(author), $v$'2026-12-13 07:30:00+00'$v$])
$$;
-- eventToRow.
create function t.event_upsert(id uuid, borehole uuid, author uuid, title text default 'Compressor hose') returns text language sql immutable as $$
  select t.upsert_sql('drilling_events',
    array['id', 'borehole_id', 'type', 'title', 'occurred_at', 'depth_at_event', 'duration_minutes', 'is_npt', 'operator', 'details',
          'photo_path', 'created_by', 'recorded_at'],
    array[quote_literal(id), quote_literal(borehole), $v$'Equipment Breakdown'$v$, quote_literal(title), $v$'2026-12-13 08:45:00+00'$v$, '6', '90', 'true',
          $v$'Test Driller'$v$, $v$'{"cause": "hose"}'$v$, 'null', quote_literal(author), $v$'2026-12-13 08:45:00+00'$v$])
$$;
-- `at` is the device's clock when it sends the delete: a retry carries a later one.
create function t.soft_delete(tbl text, id uuid, at timestamptz default '2026-12-13 09:00:00+00') returns text language sql immutable as $$
  select format($q$update public.%I set deleted_at = %L where id = %L$q$, tbl, at, id) $$;
-- correctionRowFor of the dashboard.
create function t.correction(id uuid, formation text default 'Dolerite') returns text language sql immutable as $$
  select format($q$update public.pipe_records set formation = %L, bit_type = 'Tricone', bit_diameter = 6.5, air_pressure = 260,
                   compressor_pressure = 230, water_strike = false, water_strike_details = null, remarks = 'corrected in the office' where id = %L$q$,
                formation, id) $$;

-- --- the stories ---------------------------------------------------------------
-- `want` is what each step must do in EVERY world: 'ok N' (ran, N rows) or the
-- SQLSTATE it is refused with. Written by hand from the rules of the earlier
-- phases, not read off a run.

create table t.stories (n int primary key, name text not null, actors text[] not null, stmts text[] not null, want text[] not null);
insert into t.stories values
  (1, 'the author''s phone re-sends a pipe record and an event with changed content (the full payload)',
     array['a_driller', 'a_driller'],
     array[t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.event_upsert(t.rid('drilling_events', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))],
     array['ok 1', 'ok 1']),
  (2, 'the same upsert arrives twice (a replay), then a third time with another depth',
     array['a_driller', 'a_driller', 'a_driller'],
     array[t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), 'Granite', 5.5)],
     array['ok 1', 'ok 1', 'ok 1']),
  (3, 'a new pipe record and a new event are uploaded, soft-deleted from the phone, and their upserts replayed afterwards',
     array['a_driller', 'a_driller', 'a_driller', 'a_driller', 'a_driller', 'a_driller'],
     array[t.pipe_upsert(t.uid('new pipe'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.event_upsert(t.uid('new event'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.soft_delete('pipe_records', t.uid('new pipe')), t.soft_delete('drilling_events', t.uid('new event')),
           t.pipe_upsert(t.uid('new pipe'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), 'Basalt'),
           t.event_upsert(t.uid('new event'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), 'Replayed')],
     array['ok 1', 'ok 1', 'ok 1', 'ok 1', 'ok 1', 'ok 1']),
  (4, 'the phone soft-deletes an existing pipe record and event, twice (a retry with a later time), and the author takes one deletion back',
     array['a_driller', 'a_driller', 'a_driller', 'a_driller', 'a_driller'],
     array[t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')), t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller'), '2026-12-13 09:20:00+00'),
           t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller'), '2026-12-13 09:20:00+00'),
           format('update public.pipe_records set deleted_at = null where id = %L', t.rid('pipe_records', 'a_driller'))],
     array['ok 1', 'ok 1', 'ok 1', 'ok 1', 'ok 1']),
  (5, 'a build from before pausing re-sends a pipe record (no paused_seconds, no pauses) and uploads a new one',
     array['a_driller', 'a_driller'],
     array[t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), 'Granite', 6, true),
           t.pipe_upsert(t.uid('old build pipe'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), 'Clay', 6, true)],
     array['ok 1', 'ok 1']),
  (6, 'a Data Logger and a Supervisor do the same with their own records',
     array['a_logger', 'a_logger', 'a_logger', 'a_super', 'a_super'],
     array[t.pipe_upsert(t.rid('pipe_records', 'a_logger'), t.rid('boreholes', 'a_logger'), t.uid('a_logger')),
           t.event_upsert(t.rid('drilling_events', 'a_logger'), t.rid('boreholes', 'a_logger'), t.uid('a_logger')),
           t.soft_delete('drilling_events', t.rid('drilling_events', 'a_logger')),
           t.pipe_upsert(t.rid('pipe_records', 'a_super'), t.rid('boreholes', 'a_super'), t.uid('a_super')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_super'))],
     array['ok 1', 'ok 1', 'ok 1', 'ok 1', 'ok 1']),
  (7, 'another Driller''s phone sends an upsert and a soft delete for a colleague''s records',
     array['a_driller2', 'a_driller2', 'a_driller2', 'a_driller2'],
     array[t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller2')),
           t.event_upsert(t.rid('drilling_events', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller2')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')), t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller'))],
     array['42501', '42501', 'ok 0', 'ok 0']),
  (8, 'the dashboard: a Supervisor and an Administrator correct a Driller''s pipe record; neither may delete it or change its depth, nor change an event',
     array['a_super', 'a_admin', 'a_super', 'a_admin', 'a_super', 'a_admin', 'a_admin'],
     array[t.correction(t.rid('pipe_records', 'a_driller')), t.correction(t.rid('pipe_records', 'a_driller'), 'Schist'),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')), t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')),
           format('update public.pipe_records set end_depth = 99 where id = %L', t.rid('pipe_records', 'a_driller')),
           t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller')),
           format('update public.drilling_events set title = ''changed'' where id = %L', t.rid('drilling_events', 'a_driller'))],
     array['ok 1', 'ok 1', '42501', '42501', '42501', 'ok 0', 'ok 0']),
  (9, 'the organization is read-only: the phone''s upserts and soft deletes are held with SS002, and the dashboard''s correction too',
     array[null, 'a_driller', 'a_driller', 'a_driller', 'a_driller', 'a_super'],
     array[format('select t.sub(%L, ''active'', now() - interval ''8 days'')', t.a()),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.event_upsert(t.uid('held event'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')), t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller')),
           t.correction(t.rid('pipe_records', 'a_driller'))],
     array['ok 1', 'SS002', 'SS002', 'SS002', 'SS002', 'SS002']),
  (10, 'the organization is suspended: nothing of it is read, so the soft delete matches no row and the upsert is refused',
     array[null, 'a_driller', 'a_driller', 'a_driller'],
     array[format('select t.sub(%L, ''suspended'', null)', t.a()),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller')),
           t.event_upsert(t.uid('held event'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))],
     array['ok 1', 'SS002', 'ok 0', 'SS002']),
  (11, 'a member of two organizations writes in each; a deactivated member, a member of another organization and a signed-out client are refused',
     array['dual', 'dual', 'dual', 'a_gone', 'a_gone', 'b_driller', 'b_driller', 'anon', 'anon'],
     array[t.pipe_upsert(t.rid('pipe_records', 'dual_a'), t.rid('boreholes', 'dual_a'), t.uid('dual')),
           t.event_upsert(t.rid('drilling_events', 'dual_b'), t.rid('boreholes', 'dual_b'), t.uid('dual')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'dual_b')),
           t.pipe_upsert(t.rid('pipe_records', 'a_gone'), t.rid('boreholes', 'a_gone'), t.uid('a_gone')),
           t.soft_delete('drilling_events', t.rid('drilling_events', 'a_gone')),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('b_driller')),
           t.soft_delete('drilling_events', t.rid('drilling_events', 'a_driller')),
           t.pipe_upsert(t.rid('pipe_records', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
           t.soft_delete('pipe_records', t.rid('pipe_records', 'a_driller'))],
     array['ok 1', 'ok 1', 'ok 1', '42501', 'ok 0', '42501', 'ok 0', '42501', '42501']),
  (12, 'an upsert that would move a record to a borehole of another organization, or to a borehole that does not exist',
     array['dual', 'dual', 'a_driller'],
     array[t.pipe_upsert(t.rid('pipe_records', 'dual_a'), t.rid('boreholes', 'dual_b'), t.uid('dual')),
           t.event_upsert(t.rid('drilling_events', 'dual_a'), t.rid('boreholes', 'dual_b'), t.uid('dual')),
           t.pipe_upsert(t.uid('orphan pipe'), t.uid('no such borehole'), t.uid('a_driller'))],
     array['42501', '42501', '23503']);
grant select on t.stories to public;

-- The story that names another id: the author re-keys a pipe record and an
-- event while changing their content, and a Supervisor re-keys another
-- Driller's pipe record in a correction.
create table t.rekeyed (tbl text not null, old_id uuid not null, new_id uuid not null);
insert into t.rekeyed values
  ('pipe_records',    t.rid('pipe_records', 'a_driller'),    t.uid('as before: other pipe 1')),
  ('drilling_events', t.rid('drilling_events', 'a_driller'), t.uid('as before: other event')),
  ('pipe_records',    t.rid('pipe_records', 'a_driller2'),   t.uid('as before: other pipe 2'));
create table t.rekey_story as
  select array['a_driller', 'a_driller', 'a_super'] as actors,
         array[format($q$update public.pipe_records set id = %L, formation = 'Basalt', end_depth = 5.5 where id = %L$q$,
                      t.uid('as before: other pipe 1'), t.rid('pipe_records', 'a_driller')),
               format($q$update public.drilling_events set id = %L, title = 'Renamed' where id = %L$q$,
                      t.uid('as before: other event'), t.rid('drilling_events', 'a_driller')),
               format($q$update public.pipe_records set id = %L, formation = 'Dolerite', remarks = 'corrected in the office' where id = %L$q$,
                      t.uid('as before: other pipe 2'), t.rid('pipe_records', 'a_driller2'))] as stmts;
grant select on t.rekeyed, t.rekey_story to public;

-- --- the tool --------------------------------------------------------------------

-- Every row of the record tables, by 'table:id', without the two columns that
-- exist in one world only; and how many rows hold something in either.
create function t.records() returns jsonb language plpgsql stable as $f$
declare
  r jsonb := '{}';
  part jsonb;
  tbl text;
begin
  foreach tbl in array array['boreholes', 'pipe_records', 'drilling_events', 'shift_logs'] loop
    execute format($q$ select coalesce(jsonb_object_agg(%L || ':' || x.id, to_jsonb(x) - 'deleted_by' - 'delete_reason'), '{}') from public.%I x $q$, tbl, tbl) into part;
    r := r || part;
  end loop;
  return r;
end
$f$;
create function t.stamped() returns bigint language plpgsql stable as $f$
declare n bigint := 0; part bigint; tbl text;
begin
  foreach tbl in array array['pipe_records', 'drilling_events'] loop
    execute format($q$ select count(*) from public.%I x where to_jsonb(x) ->> 'deleted_by' is not null or to_jsonb(x) ->> 'delete_reason' is not null $q$, tbl) into part;
    n := n + part;
  end loop;
  return n;
end
$f$;

-- Runs the story, each step as its actor (a refused step is undone alone and
-- the story goes on, as a phone goes on to its next queued change), collects
-- what happened, and undoes all of it.
create function t.outcome(actors text[], stmts text[]) returns jsonb
language plpgsql
as $f$
declare
  n int := coalesce(array_length(stmts, 1), 0);
  steps jsonb := '[]';
  said jsonb := '[]';
  c bigint;
  v text;
  audit_from bigint := (select coalesce(max(id), 0) from public.audit_log);
begin
  begin
    for i in 1 .. n loop
      begin
        perform t._become(actors[i]);
        execute stmts[i];
        get diagnostics c = row_count;
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
        steps := steps || to_jsonb('ok ' || c);
        said := said || to_jsonb(''::text);
      exception when others then
        steps := steps || to_jsonb(sqlstate);
        said := said || to_jsonb(sqlerrm);
      end;
    end loop;
    raise exception using errcode = 'TR001', message = jsonb_build_object(
      'steps', steps, 'said', said, 'rows', t.records(), 'stamped', t.stamped(),
      'audit', (select coalesce(jsonb_agg(jsonb_build_array(a.action, a.actor_id, a.org_id, a.target, a.details) order by a.id), '[]')
                from public.audit_log a where a.id > audit_from))::text;
  exception when sqlstate 'TR001' then
    get stacked diagnostics v = message_text;
  end;
  return v::jsonb;
end
$f$;

-- Where two outcomes differ: '' when they are the same.
create function t.outcome_diff(x jsonb, y jsonb) returns text language sql immutable as $$
  select concat_ws('; ',
    case when x -> 'steps' is distinct from y -> 'steps' then 'steps: ' || (x -> 'steps')::text || ' against ' || (y -> 'steps')::text end,
    case when x -> 'said' is distinct from y -> 'said' then 'messages: ' || (x -> 'said')::text || ' against ' || (y -> 'said')::text end,
    case when x -> 'audit' is distinct from y -> 'audit' then 'audit rows: ' || (x -> 'audit')::text || ' against ' || (y -> 'audit')::text end,
    (select 'rows: ' || string_agg(coalesce(p.key, q.key) || ' ('
                                    || coalesce((select string_agg(coalesce(a.key, b.key), ', ' order by coalesce(a.key, b.key))
                                                 from jsonb_each(coalesce(p.value, '{}')) a full join jsonb_each(coalesce(q.value, '{}')) b on a.key = b.key
                                                 where a.value is distinct from b.value), '') || ')', ', ' order by coalesce(p.key, q.key))
     from jsonb_each(x -> 'rows') p full join jsonb_each(y -> 'rows') q on p.key = q.key
     where p.value is distinct from q.value))
$$;

-- Of the three records of the re-key story: how many are under their own id
-- and how many under the other, as 'own/other'.
create function t.rekey_count(o jsonb) returns text language sql stable as $$
  select count(*) filter (where o -> 'rows' ? (tbl || ':' || old_id)) || '/' || count(*) filter (where o -> 'rows' ? (tbl || ':' || new_id)) from t.rekeyed $$;
-- An outcome with the re-keyed rows put back under their own id, and nothing
-- else touched: what is left to compare is "the rest of the write".
create function t.rename_back(o jsonb) returns jsonb language sql stable as $$
  select jsonb_set(o, '{rows}', (o -> 'rows') - array_agg(tbl || ':' || new_id)
                                || jsonb_object_agg(tbl || ':' || old_id, (o -> 'rows' -> (tbl || ':' || new_id)) || jsonb_build_object('id', old_id))
                                   filter (where o -> 'rows' ? (tbl || ':' || new_id)))
  from t.rekeyed $$;

create function t.has_col(tbl text, col text) returns boolean language sql stable as $$
  select exists (select 1 from pg_attribute where attrelid = to_regclass('public.' || tbl) and attname = col and not attisdropped) $$;

-- ---------------------------------------------------------------------------
-- With the migration applied
-- ---------------------------------------------------------------------------

select t.ok('[D-1 c13] precondition: the migration is applied (the office functions and the columns exist)',
  $$ select to_regprocedure('public.office_delete_record(text,uuid,text)') is not null
        and t.has_col('pipe_records', 'delete_reason') and t.has_col('drilling_events', 'delete_reason') $$);

create table t.world as select 'applied'::text as w, s.n, t.outcome(s.actors, s.stmts) as o from t.stories s;
grant select on t.world to public;
create table t.rekey_world as select 'applied'::text as w, t.outcome(r.actors, r.stmts) as o from t.rekey_story r;
grant select on t.rekey_world to public;

select t._line(format('[harness] story %s does what it was written to do with the migration applied: %s', s.n, array_to_string(s.want, ', ')),
  w.o -> 'steps' = to_jsonb(s.want), 'it did: ' || (w.o -> 'steps')::text || ' ' || (w.o -> 'said')::text)
from t.stories s join t.world w on w.n = s.n and w.w = 'applied' order by s.n;
select t._line('[harness] the comparison sees a difference when there is one (stories 1 and 4 against each other), and none between a story and itself',
  t.outcome_diff((select o from t.world where n = 1), (select o from t.world where n = 4)) like '%rows: %'
  and t.outcome_diff((select o from t.world where n = 1), t.outcome((select actors from t.stories where n = 1), (select stmts from t.stories where n = 1))) = '',
  t.outcome_diff((select o from t.world where n = 1), t.outcome((select actors from t.stories where n = 1), (select stmts from t.stories where n = 1))));
select t._line(format('[D-1 c10] %s: no record ends up with a deleted_by or a delete_reason', s.name),
  (w.o ->> 'stamped')::int = 0, (w.o ->> 'stamped') || ' record(s) stamped')
from t.stories s join t.world w on w.n = s.n and w.w = 'applied' order by s.n;
select t._line(format('[D-1 c9] %s: no audit row is written about an office deletion or a grant', s.name),
  not exists (select 1 from jsonb_array_elements(w.o -> 'audit') a where a ->> 0 like 'record.office%' or a ->> 0 like 'super_admin.%'),
  (w.o -> 'audit')::text)
from t.stories s join t.world w on w.n = s.n and w.w = 'applied' order by s.n;

select t._line('[harness] the story that names another id runs with the migration applied: three writes of one row each',
  o -> 'steps' = '["ok 1", "ok 1", "ok 1"]', 'it did: ' || (o -> 'steps')::text || ' ' || (o -> 'said')::text)
from t.rekey_world where w = 'applied';
select t._line('[D-1 c11] writes that name another id (the author on a pipe record and an event, a Supervisor in a correction): with the migration the three records keep their ids',
  t.rekey_count(o) = '3/0', 'under their own id / under the other: ' || t.rekey_count(o))
from t.rekey_world where w = 'applied';

-- A record deleted from the office and a grant, made now and KEPT, so that the
-- rollback below meets them.
insert into auth.users (id, email) values (t.uid('a_admin2'), 'a_admin2@db-test.invalid');
delete from public.memberships where user_id = t.uid('a_admin2');
insert into public.memberships (org_id, user_id, role, status) values (t.a(), t.uid('a_admin2'), 'Administrator', 'active');
select t.did('[D-1 setup] the platform administrator makes a second Administrator of A a Super Administrator', 'padmin',
  format('select public.platform_set_super_admin(%L, %L, true)', t.a(), t.uid('a_admin2')), 1);
select t.did(format('[D-1 setup] the Super Administrator deletes the Supervisor''s %s from the office', tbl), 'a_admin2',
  format('select public.office_delete_record(%L, %L, ''Before the rollback'')', kind, t.rid(tbl, 'a_super')), 1)
from (values ('pipe_record', 'pipe_records'), ('drilling_event', 'drilling_events')) v(kind, tbl) order by kind;

-- The stories again, now that an office-deleted record and a grant exist next
-- to the records they touch: nothing about them may differ.
select t._line(format('[D-1 c10][c12] %s: the same with an office deletion and a grant elsewhere in the organization', s.name),
  d.d = '', d.d)
from t.stories s join t.world w on w.n = s.n and w.w = 'applied'
cross join lateral (select t.outcome_diff(w.o - 'rows' - 'stamped' - 'audit', t.outcome(s.actors, s.stmts) - 'rows' - 'stamped' - 'audit') as d) d
order by s.n;

create table t.kept as
  select 'pipe_records'::text as tbl, to_jsonb(x) - 'deleted_by' - 'delete_reason' as j, x.ctid::text as c
  from public.pipe_records x where x.id = t.rid('pipe_records', 'a_super')
  union all
  select 'drilling_events', to_jsonb(x) - 'deleted_by' - 'delete_reason', x.ctid::text from public.drilling_events x where x.id = t.rid('drilling_events', 'a_super');
create table t.audit_before as select count(*) as n from public.audit_log where action like 'record.office%' or action like 'super_admin.%';
grant select on t.kept, t.audit_before to public;
select t.ok('[D-1 setup] two records are deleted from the office and three audit rows say who did what (one grant, two deletions)',
  $$ select (select count(*) from t.kept where j ->> 'deleted_at' is not null) = 2 and (select n from t.audit_before) = 3 $$);

-- ---------------------------------------------------------------------------
-- Without the migration
-- ---------------------------------------------------------------------------

\i :rollback_drill_office_delete

select t.ok('[D-1 c13] precondition: the migration is rolled back (no office function, no such column)',
  $$ select to_regprocedure('public.office_delete_record(text,uuid,text)') is null
        and not t.has_col('pipe_records', 'delete_reason') and not t.has_col('drilling_events', 'delete_reason') $$);

insert into t.world select 'rolled back', s.n, t.outcome(s.actors, s.stmts) from t.stories s;

select t._line(format('[D-1 c10][c12][c19] %s: step for step, row for row and message for message as on a database without the migration', s.name),
  d.d = '', d.d)
from t.stories s
join t.world a on a.n = s.n and a.w = 'applied'
join t.world b on b.n = s.n and b.w = 'rolled back'
-- The rows are compared on the records the story touches and on every other
-- record but the two deleted from the office in between, which are compared
-- on their own below.
cross join lateral (select t.outcome_diff(
    jsonb_set(a.o, '{rows}', (a.o -> 'rows') - ('pipe_records:' || t.rid('pipe_records', 'a_super')) - ('drilling_events:' || t.rid('drilling_events', 'a_super'))) - 'stamped',
    jsonb_set(b.o, '{rows}', (b.o -> 'rows') - ('pipe_records:' || t.rid('pipe_records', 'a_super')) - ('drilling_events:' || t.rid('drilling_events', 'a_super'))) - 'stamped') as d) d
order by s.n;

insert into t.rekey_world select 'rolled back', t.outcome(r.actors, r.stmts) from t.rekey_story r;
select t._line('[harness] ... without the migration the same writes run and do give the records the other ids, so keeping them is the migration''s doing (and the rollback takes it away, as its header says)',
  o -> 'steps' = '["ok 1", "ok 1", "ok 1"]' and t.rekey_count(o) = '0/3',
  'under their own id / under the other: ' || t.rekey_count(o) || '; ' || (o -> 'steps')::text || ' ' || (o -> 'said')::text)
from t.rekey_world where w = 'rolled back';
select t._line('[D-1 c11][c12] ... and the id is the ONLY difference: steps, messages, audit rows and every other column of every record are the same with and without the migration',
  d.d = '', d.d)
from t.rekey_world a join t.rekey_world b on a.w = 'applied' and b.w = 'rolled back'
cross join lateral (select t.outcome_diff(
    jsonb_set(a.o, '{rows}', (a.o -> 'rows') - ('pipe_records:' || t.rid('pipe_records', 'a_super')) - ('drilling_events:' || t.rid('drilling_events', 'a_super'))) - 'stamped',
    jsonb_set(t.rename_back(b.o), '{rows}', (t.rename_back(b.o) -> 'rows') - ('pipe_records:' || t.rid('pipe_records', 'a_super')) - ('drilling_events:' || t.rid('drilling_events', 'a_super'))) - 'stamped') as d) d;

-- Criterion 13, on rows the upgrade phase of local.sh does not have: records
-- that were deleted from the office when the rollback ran.
select t.ok(format('[D-1 c13] the rollback leaves a %s that was deleted from the office deleted, every other column as it was, and does not write the row (modified_at and the row version are the same)', tbl),
  format($$ select coalesce((select to_jsonb(x) = k.j and x.ctid::text = k.c and k.j ->> 'deleted_at' is not null
                             from public.%I x join t.kept k on k.tbl = %L where x.id = %L), false) $$, tbl, tbl, t.rid(tbl, 'a_super')))
from (values ('pipe_records'), ('drilling_events')) v(tbl) order by tbl;
select t.ok('[D-1 c9][c13] the rollback keeps the audit rows of the deletions and of the grant (as every rollback script here keeps audit_log)',
  $$ select (select count(*) from public.audit_log where action like 'record.office%' or action like 'super_admin.%') = (select n from t.audit_before)
        and (select count(*) from public.audit_log where action = 'record.office_delete' and details ->> 'reason' = 'Before the rollback') = 2 $$);

-- ---------------------------------------------------------------------------
-- With the migration applied again
-- ---------------------------------------------------------------------------

\i :mig_drill_office_delete

select t.ok('[D-1 c13] precondition: the migration is applied again',
  $$ select to_regprocedure('public.office_delete_record(text,uuid,text)') is not null
        and t.has_col('pipe_records', 'delete_reason') and t.has_col('drilling_events', 'delete_reason') $$);

insert into t.world select 'applied again', s.n, t.outcome(s.actors, s.stmts) from t.stories s;

select t._line(format('[D-1 c10][c13] %s: and the same again once the migration is applied a second time after its rollback', s.name),
  d.d = '' and (b.o ->> 'stamped')::int = 0, concat_ws('; ', nullif(d.d, ''), (b.o ->> 'stamped') || ' record(s) stamped'))
from t.stories s
join t.world a on a.n = s.n and a.w = 'rolled back'
join t.world b on b.n = s.n and b.w = 'applied again'
cross join lateral (select t.outcome_diff(a.o - 'stamped', b.o - 'stamped') as d) d
order by s.n;

insert into t.rekey_world select 'applied again', t.outcome(r.actors, r.stmts) from t.rekey_story r;
select t._line('[D-1 c11][c13] writes that name another id: once the migration is applied again the records keep their ids again',
  o -> 'steps' = '["ok 1", "ok 1", "ok 1"]' and t.rekey_count(o) = '3/0',
  'under their own id / under the other: ' || t.rekey_count(o) || '; ' || (o -> 'steps')::text)
from t.rekey_world where w = 'applied again';
select t._line('[D-1 c11][c13] ... and again the id is the only difference from the same writes without the migration',
  d.d = '', d.d)
from t.rekey_world a join t.rekey_world b on a.w = 'rolled back' and b.w = 'applied again'
cross join lateral (select t.outcome_diff(t.rename_back(a.o) - 'stamped', b.o - 'stamped') as d) d;

rollback;
select 'done';
