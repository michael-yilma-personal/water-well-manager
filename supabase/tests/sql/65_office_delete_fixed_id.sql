-- Task D-1, fix round 1 (RF-268): a record's id cannot be changed through the
-- API. Criterion 11, as extended on 2026-12-13:
--
--   "And a record's `id` cannot be changed through the API on these two
--    tables: a write that names another id leaves the id as it was (added
--    2026-12-13 for RF-268, since the audit rows and the restore are keyed on
--    it)."
--
-- The finding: the table grant is UPDATE on the whole row, so after an office
-- deletion of X its author could give the row another id Y and insert a new
-- record as X. X was then live again with no record.office_restore, and the
-- audit trail, keyed on the id, told of another row.
--
-- What is pinned here, on pipe_records and on drilling_events, for a live
-- record and for one deleted from the office:
--   1. Every statement shape that names another id leaves the id as it was,
--      is not refused on that account, and applies the rest of the write as it
--      always was applied: by the author, and on a pipe record by a reviewer
--      (the correction rule of 20260928000000, criterion 12).
--   2. Nobody who could not write the row can re-key it either.
--   3. Many rows in one statement.
--   4. The reviewer's attack end to end: re-key, insert under the old id,
--      upsert under the old id. One record stays under the id, the deleted
--      one; the audit row still describes it; a restore brings back that
--      record and no other.
--
-- ASSUMED where the criterion is silent:
--   * `set id = null` names no other id. Before the migration it was refused
--     by the NOT NULL constraint (23502); it may still be, or the id may be
--     kept and the statement run. Either way the id must be what it was.
--   * Not pinned: the service role and the tables' owner changing an id. They
--     are not "through the API" as a user (as for the deletion columns, see
--     61_office_delete.sql); no Edge Function of this project does it.
--   * The insert of a new record under an id that is taken is refused with
--     23505, as any duplicate key always was.
-- plan: 88
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql

-- In A: a_admin is the Super Administrator; a_plain is an Administrator
-- WITHOUT the grant. b_admin is B's Super Administrator.
insert into auth.users (id, email) values (t.uid('a_plain'), 'a_plain@db-test.invalid');
delete from public.memberships where user_id = t.uid('a_plain');
insert into public.memberships (org_id, user_id, role, status) values (t.a(), t.uid('a_plain'), 'Administrator', 'active');
insert into t.labels
  select t.uid(actor), actor from (select actor from t.accounts union select 'a_plain') x
  union all select t.a(), 'org_a' union all select t.b(), 'org_b';

select t.did(format('[D-1 setup] the platform administrator makes %s a Super Administrator of %s', actor, org), 'padmin',
  t.give(t.uid(org), actor), 1)
from (values ('a_admin', 'org_a'), ('b_admin', 'org_b')) v(actor, org) order by org;
select t.ok('[D-1 setup] the Super Administrators are a_admin in A and b_admin in B, and no office audit row exists yet',
  $$ select t.grants() = 'org_a:a_admin, org_b:b_admin' and t.all_audits() = 0 $$);

create function t.has_merge() returns boolean language sql stable as $$
  select current_setting('server_version_num')::int >= 150000 $$;

-- An id no row has.
create function t.other(kind_ text, n int default 1) returns uuid language sql immutable as $$
  select t.uid('re-keyed ' || kind_ || ' ' || n) $$;

-- A statement that must run AND change exactly one row: "leaves the id as it
-- was" is not "refuses the write", and a write that matched no row would
-- leave the id as it was for the wrong reason.
create function t.one(q text) returns text language sql immutable as $$
  select format('do $one$ declare c bigint; begin %s; get diagnostics c = row_count; '
                'if c <> 1 then raise exception ''%% row(s) written, expected 1'', c; end if; end $one$', q) $$;

-- Exactly one row has the id `rid`, and none has any of `others`.
create function t.id_kept(tbl text, rid uuid, variadic others uuid[]) returns text
language plpgsql stable
as $f$
declare
  n bigint;
  m bigint;
begin
  execute format('select count(*) from public.%I where id = $1', tbl) into n using rid;
  execute format('select count(*) from public.%I where id = any ($1)', tbl) into m using others;
  return case when n = 1 and m = 0 then 'true'
              when n = 0 and m > 0 then 'the record has another id now'
              when n = 0 then 'the record is gone'
              else format('%s row(s) under the id and %s under the other', n, m) end;
end
$f$;

-- The row differs from the copy `key` on exactly the columns `expect` (a
-- comma-separated list in alphabetical order, '' for none). Left out of the
-- comparison: where the row version sits and when it was written, and on a
-- pipe record who edited it and when (the stamp of 20260928000000, checked
-- on its own where it matters).
create function t.changed_only(kind_ text, tag text, key text, expect text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st(t.tbl(kind_), t.id(kind_, tag));
  s jsonb := (select x.j from t.saved x where x.k = key);
  d text;
begin
  if j is null then return 'the row is gone'; end if;
  if s is null then return 'no copy ' || key || ' was taken'; end if;
  d := t.differs(j, s, array['_ctid', 'modified_at', 'edited_by', 'edited_at']);
  return case when d = expect then 'true'
              else format('changed: %s (expected: %s)', coalesce(nullif(d, ''), 'nothing'), coalesce(nullif(expect, ''), 'nothing')) end;
end
$f$;

-- Every id of a table, for "no id changed and none appeared".
create table t.idsets (k text primary key, ids text);
create function t.all_ids(tbl text) returns text
language plpgsql stable
as $f$
declare v text;
begin
  execute format('select coalesce(string_agg(id::text, '','' order by id), '''') from public.%I', tbl) into v;
  return v;
end
$f$;
create function t.save_ids(key text, tbl text) returns text language sql immutable as $$
  select format('insert into t.idsets values (%L, t.all_ids(%L)) on conflict (k) do update set ids = excluded.ids', key, tbl) $$;

-- The story around one write: on a live record, or on one a Super
-- Administrator has deleted from the office first. The copy 'before' is taken
-- just before the write; `last` is the write itself, as `actor`.
create table t.recstates (st text primary key, what text);
insert into t.recstates values ('live', 'a live record'), ('deleted', 'a record deleted from the office');
grant select on t.recstates to public;
create function t.story(name text, st text, kind_ text, actor text, last text, chk text, tolerate text[] default '{}') returns text
language sql
as $$
  select case st
    when 'live' then
      t.seq(name, array[null, actor], array[t.save('before', kind_, 'a_driller'), last], chk, tolerate)
    else
      t.seq(name, array['a_admin', null, actor],
            array[t.del(kind_, 'a_driller'), t.save('before', kind_, 'a_driller'), last], chk, tolerate)
  end
$$;
-- The id is what it was, and the row differs from the copy on `expect` only.
create function t.kept_and(kind_ text, expect text, variadic others uuid[]) returns text language sql stable as $$
  select format($q$ select case when t.id_kept(%1$L, %2$L, variadic %3$L::uuid[]) <> 'true' then t.id_kept(%1$L, %2$L, variadic %3$L::uuid[])
                                else t.changed_only(%4$L, 'a_driller', 'before', %5$L) end $q$,
                t.tbl(kind_), t.id(kind_, 'a_driller'), others, kind_, expect) $$;

-- ---------------------------------------------------------------------------
-- 1. Every statement shape that names another id
-- ---------------------------------------------------------------------------

-- By the author. The write runs, on one row; the id stays; what else the
-- statement sets is applied (and on an office-deleted record the deletion
-- stays, since the copy was taken after it).
select t.story(format('[D-1 c11] %s, %s: the author''s %s leaves the id as it was, is not refused, and changes %s', k.kind, s.what, v.what,
                      case v.expect when '' then 'nothing else' else 'what else it sets (' || v.expect || ')' end),
  s.st, k.kind, 'a_driller', t.one(v.stmt), t.kept_and(k.kind, v.expect, t.other(k.kind), md5(t.id(k.kind, 'a_driller')::text)::uuid))
from t.kinds k cross join t.recstates s cross join lateral (values
  (1, 'plain update of the id', '',
     format('update public.%I set id = %L where id = %L', k.tbl, t.other(k.kind), t.id(k.kind, 'a_driller'))),
  (2, 'update of the id together with content', k.col,
     format('update public.%I set id = %L, %I = ''changed with the id'' where id = %L', k.tbl, t.other(k.kind), k.col, t.id(k.kind, 'a_driller'))),
  (3, 'update that computes the new id from the row', '',
     format('update public.%I set id = md5(id::text)::uuid where id = %L', k.tbl, t.id(k.kind, 'a_driller'))),
  (4, 'upsert whose DO UPDATE names another id', '',
     t.ins(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
       || format(' on conflict (id) do update set id = %L', t.other(k.kind))),
  (5, 'upsert whose DO UPDATE names another id together with content', k.col,
     t.ins(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
       || format(' on conflict (id) do update set id = %L, %I = ''changed with the id''', t.other(k.kind), k.col)),
  (6, 'MERGE that names another id together with content', k.col,
     case when t.has_merge() then
       format('merge into public.%I r using (select %L::uuid as id) s on r.id = s.id when matched then update set id = %L, %I = ''changed with the id''',
              k.tbl, t.id(k.kind, 'a_driller'), t.other(k.kind), k.col)
     else format('update public.%I set id = %L, %I = ''changed with the id'' where id = %L', k.tbl, t.other(k.kind), k.col, t.id(k.kind, 'a_driller')) end)
  ) v(n, what, expect, stmt)
order by k.kind, s.st, v.n;

-- NULL is no other id: kept, or refused as it always was (23502).
select t.story(format('[D-1 c11] %s, %s: the author''s update that sets the id to NULL leaves the id as it was (kept, or refused with 23502) and nothing else changes', k.kind, s.what),
  s.st, k.kind, 'a_driller', format('update public.%I set id = null where id = %L', k.tbl, t.id(k.kind, 'a_driller')),
  t.kept_and(k.kind, '', t.other(k.kind)), array['23502'])
from t.kinds k cross join t.recstates s order by k.kind, s.st;

-- By a reviewer, on a pipe record (the correction rule): a Supervisor, an
-- Administrator without the grant, and the Super Administrator writing through
-- the API instead of through the office functions.
create table t.reviewers (actor text primary key, what text);
insert into t.reviewers values
  ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator without the grant'), ('a_admin', 'the Super Administrator, through the API');
grant select on t.reviewers to public;

select t.story(format('[D-1 c11][c12] pipe_record, %s: a correction by %s that names another id is applied (formation, stamped as editor) and leaves the id as it was', s.what, r.what),
  s.st, 'pipe_record', r.actor,
  t.one(format('update public.pipe_records set id = %L, formation = ''Dolerite'' where id = %L', t.other('pipe_record'), t.id('pipe_record', 'a_driller'))),
  format($$ select case when (%s) <> 'true' then (%s)
                        when (select edited_by is distinct from %L from public.pipe_records where id = %L) then 'the correction is not stamped with the reviewer'
                        else 'true' end $$,
         t.kept_and('pipe_record', 'formation', t.other('pipe_record')), t.kept_and('pipe_record', 'formation', t.other('pipe_record')),
         t.uid(r.actor), t.id('pipe_record', 'a_driller')))
from t.recstates s cross join t.reviewers r order by s.st, r.actor;
select t.story(format('[D-1 c11][c12] pipe_record, %s: an update by %s that names another id and nothing else leaves the id as it was, changes nothing and stamps no editor', s.what, r.what),
  s.st, 'pipe_record', r.actor,
  t.one(format('update public.pipe_records set id = %L where id = %L', t.other('pipe_record'), t.id('pipe_record', 'a_driller'))),
  format($$ select case when (%s) <> 'true' then (%s)
                        when (select edited_by is not null or edited_at is not null from public.pipe_records where id = %L) then 'an editor was stamped although nothing was corrected'
                        else 'true' end $$,
         t.kept_and('pipe_record', '', t.other('pipe_record')), t.kept_and('pipe_record', '', t.other('pipe_record')),
         t.id('pipe_record', 'a_driller')))
from t.recstates s cross join t.reviewers r order by s.st, r.actor;
-- A reviewer still cannot move what only the author may, with or without
-- another id in the statement: the refusal of 20260928000000 stays.
select t.story(format('[D-1 c12][c19] pipe_record, %s: %s naming another id together with a depth is refused as before (42501), and the id and the row are as they were', s.what, r.what),
  s.st, 'pipe_record', r.actor,
  format('update public.pipe_records set id = %L, end_depth = 99 where id = %L', t.other('pipe_record'), t.id('pipe_record', 'a_driller')),
  format($$ select case when (%s) <> 'true' then (%s) else t.untouched_since('pipe_record', 'a_driller', 'before') end $$,
         t.kept_and('pipe_record', '', t.other('pipe_record')), t.kept_and('pipe_record', '', t.other('pipe_record'))),
  array['42501'])
from t.recstates s cross join t.reviewers r order by s.st, r.actor;
select t.seq_throws(format('[D-1 c12][c19] pipe_record: ... and it IS refused for %s: 42501', r.what),
  array[r.actor],
  array[format('update public.pipe_records set id = %L, end_depth = 99 where id = %L', t.other('pipe_record'), t.id('pipe_record', 'a_driller'))], '42501')
from t.reviewers r order by r.actor;

-- ---------------------------------------------------------------------------
-- 2. Whoever could not write the row cannot re-key it
-- ---------------------------------------------------------------------------

-- An event has no reviewer's correction: nobody but its author writes it.
select t.story(format('[D-1 c11][c12] drilling_event, %s: %s naming another id writes no row: the id and the row are as they were', s.what, r.what),
  s.st, 'drilling_event', r.actor,
  format('update public.drilling_events set id = %L, title = ''re-keyed'' where id = %L', t.other('drilling_event'), t.id('drilling_event', 'a_driller')),
  format($$ select case when (%s) <> 'true' then (%s) else t.untouched_since('drilling_event', 'a_driller', 'before') end $$,
         t.kept_and('drilling_event', '', t.other('drilling_event')), t.kept_and('drilling_event', '', t.other('drilling_event'))),
  array['42501'])
from t.recstates s cross join t.reviewers r order by s.st, r.actor;

select t.story(format('[D-1 c11][c12] %s, %s: %s naming another id writes no row: the id and the row are as they were', k.kind, s.what, v.what),
  s.st, k.kind, v.actor,
  format('update public.%I set id = %L where id = %L', k.tbl, t.other(k.kind), t.id(k.kind, 'a_driller')),
  format($$ select case when (%s) <> 'true' then (%s) else t.untouched_since(%L, 'a_driller', 'before') end $$,
         t.kept_and(k.kind, '', t.other(k.kind)), t.kept_and(k.kind, '', t.other(k.kind)), k.kind),
  array['42501'])
from t.kinds k cross join t.recstates s
cross join (values ('a_driller2', 'another Driller of the organization'),
                   ('b_admin',    'the Super Administrator of another organization'),
                   ('anon',       'a signed-out client')) v(actor, what)
order by k.kind, s.st, v.actor;

-- ---------------------------------------------------------------------------
-- 3. Many rows in one statement
-- ---------------------------------------------------------------------------

select t.seq(format('[D-1 c11] %s: the author giving every record they may write a new id in one statement changes no id, and no id appears', k.kind),
  array['a_driller', 'a_admin', null, 'a_driller'],
  array[t.ins(k.tbl, t.uid('second ' || k.kind), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
        t.del(k.kind, 'a_driller'),
        t.save_ids('before', k.tbl),
        format('do $many$ declare c bigint; begin update public.%I set id = gen_random_uuid(); get diagnostics c = row_count; '
               'if c <> 2 then raise exception ''%% row(s) written, expected the author''''s 2'', c; end if; end $many$', k.tbl)],
  format($$ select t.all_ids(%L) = (select ids from t.idsets where k = 'before') $$, k.tbl))
from t.kinds k order by k.kind;
select t.seq('[D-1 c11][c12] pipe_record: a Supervisor giving every pipe record of the organization a new id in one statement changes no id, and no id appears',
  array['a_admin', null, 'a_super'],
  array[t.del('pipe_record', 'a_driller'),
        t.save_ids('before', 'pipe_records'),
        'do $many$ declare c bigint; begin update public.pipe_records set id = gen_random_uuid(); get diagnostics c = row_count; '
        'if c <> 7 then raise exception ''% row(s) written, expected the organization''''s 7'', c; end if; end $many$'],
  $$ select t.all_ids('pipe_records') = (select ids from t.idsets where k = 'before') $$);
select t.seq(format('[D-1 c11] %s: two records cannot trade ids in one statement (the author''s own two)', k.kind),
  array['a_driller', 'a_admin', null, 'a_driller'],
  array[t.ins(k.tbl, t.uid('second ' || k.kind), t.rid('boreholes', 'a_driller'), t.uid('a_driller')),
        t.del(k.kind, 'a_driller'),
        t.save('before', k.kind, 'a_driller'),
        format('update public.%1$I set id = case id when %2$L then %3$L::uuid else %2$L::uuid end where id in (%2$L, %3$L)',
               k.tbl, t.id(k.kind, 'a_driller'), t.uid('second ' || k.kind))],
  format($$ select case when (select deleted_at is not null from public.%I where id = %L) then 'the live record now has the deleted one''s id, or was deleted'
                        else t.changed_only(%L, 'a_driller', 'before', '') end $$,
         k.tbl, t.uid('second ' || k.kind), k.kind),
  array['23505'])
from t.kinds k order by k.kind;

-- ---------------------------------------------------------------------------
-- 4. The attack of RF-268, end to end
-- ---------------------------------------------------------------------------
-- X is deleted from the office. Its author gives the row the id Y (clearing
-- the deletion in the same statement, for good measure), inserts a new record
-- as X, and upserts one as X. Each step is tried whatever became of the one
-- before it.

create function t.rekey(kind_ text) returns text language sql stable as $$
  select format('update public.%I set id = %L, deleted_at = null, deleted_by = null, delete_reason = null where id = %L',
                t.tbl(kind_), t.other(kind_), t.id(kind_, 'a_driller')) $$;
create function t.again(kind_ text) returns text language sql stable as $$
  select t.ins(t.tbl(kind_), t.id(kind_, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller')) $$;
create function t.again_upsert(kind_ text) returns text language sql stable as $$
  select t.again(kind_) || format(' on conflict (id) do update set id = %L, deleted_at = null, deleted_by = null, delete_reason = null', t.other(kind_, 2)) $$;
-- How many records of that kind the Driller's borehole holds.
create function t.in_borehole(kind_ text) returns bigint
language plpgsql stable
as $f$
declare n bigint;
begin
  execute format('select count(*) from public.%I where borehole_id = %L', t.tbl(kind_), t.rid('boreholes', 'a_driller')) into n;
  return n;
end
$f$;

select t.seq(format('[D-1 c11] %s: after an office delete the author cannot make the record live again by re-keying it and inserting a new one under its id: one record has the id, the deleted one, and the borehole holds no other', k.kind),
  array['a_admin', null, 'a_driller', 'a_driller', 'a_driller'],
  array[t.del(k.kind, 'a_driller'), t.save('before', k.kind, 'a_driller'),
        t.attempt(t.rekey(k.kind)), t.attempt(t.again(k.kind)), t.attempt(t.again_upsert(k.kind))],
  format($$ select case when (%s) <> 'true' then (%s)
                        when t.in_borehole(%L) <> 1 then t.in_borehole(%L) || ' records in the borehole, expected the deleted one alone'
                        else 'true' end $$,
         t.kept_and(k.kind, '', t.other(k.kind), t.other(k.kind, 2)), t.kept_and(k.kind, '', t.other(k.kind), t.other(k.kind, 2)), k.kind, k.kind))
from t.kinds k order by k.kind;
select t.seq_throws(format('[D-1 c11] %s: ... the re-key runs (one row, the id kept), and the insert of a new record under the id is refused because the id is still taken: 23505', k.kind),
  array['a_admin', 'a_driller', 'a_driller'],
  array[t.del(k.kind, 'a_driller'), t.one(t.rekey(k.kind)), t.again(k.kind)], '23505')
from t.kinds k order by k.kind;
select t.seq(format('[D-1 c9][c11] %s: ... and the audit trail still matches: the one office audit row names the id of the record that is deleted, its borehole, its reason and who deleted it; none names another id', k.kind),
  array['a_admin', 'a_driller', 'a_driller', 'a_driller'],
  array[t.del(k.kind, 'a_driller'), t.attempt(t.rekey(k.kind)), t.attempt(t.again(k.kind)), t.attempt(t.again_upsert(k.kind))],
  format($$ select case when t.all_audits() <> 1 then t.all_audits() || ' office audit rows, expected 1'
                        when not exists (
                          select 1 from public.audit_log a join public.%1$I r on a.target = %2$L || ':' || r.id
                          where a.action = 'record.office_delete' and a.actor_id = %3$L and a.org_id = r.org_id
                            and r.id = %4$L and r.deleted_at is not null and r.deleted_by = a.actor_id
                            and a.details ->> 'borehole_id' = r.borehole_id::text and a.details ->> 'reason' = r.delete_reason)
                          then 'the audit row does not describe the record that has the id'
                        else 'true' end $$,
         k.tbl, k.kind, t.uid('a_admin'), t.id(k.kind, 'a_driller')))
from t.kinds k order by k.kind;
select t.seq(format('[D-1 c8][c9][c11] %s: ... and the Super Administrator''s restore then brings back that record, every column as before the deletion, with a delete and a restore in the audit trail for its id', k.kind),
  array[null, 'a_admin', 'a_driller', 'a_driller', 'a_driller', 'a_admin'],
  array[t.save('before', k.kind, 'a_driller'), t.del(k.kind, 'a_driller'),
        t.attempt(t.rekey(k.kind)), t.attempt(t.again(k.kind)), t.attempt(t.again_upsert(k.kind)), t.res(k.kind, 'a_driller')],
  format($$ select case when (%s) <> 'true' then (%s)
                        when (select string_agg(replace(action, 'record.office_', ''), ' > ' order by id) from public.audit_log
                              where action like 'record.office%%' and target = %L) is distinct from 'delete > restore' then 'the audit trail of the id is not: delete > restore'
                        when t.all_audits() <> 2 then t.all_audits() || ' office audit rows, expected 2'
                        else 'true' end $$,
         t.kept_and(k.kind, '', t.other(k.kind), t.other(k.kind, 2)), t.kept_and(k.kind, '', t.other(k.kind), t.other(k.kind, 2)),
         k.kind || ':' || t.id(k.kind, 'a_driller')))
from t.kinds k order by k.kind;
-- The same from the other end: re-keyed while live, so that the office
-- deletion that follows would find nothing under the id.
select t.seq(format('[D-1 c5][c11] %s: a record its author tried to re-key while it was live is still found under its id by the office delete that follows', k.kind),
  array['a_driller', 'a_admin'],
  array[t.one(format('update public.%I set id = %L where id = %L', k.tbl, t.other(k.kind), t.id(k.kind, 'a_driller'))),
        t.del(k.kind, 'a_driller')],
  format($$ select case when t.id_kept(%1$L, %2$L, %3$L) <> 'true' then t.id_kept(%1$L, %2$L, %3$L)
                        when (select delete_reason is distinct from 'Logged twice' or deleted_by is distinct from %4$L from public.%1$I where id = %2$L) then 'the record is not deleted from the office'
                        when t.audits(%5$L, 'a_driller') <> 1 then 'no audit row for the id'
                        else 'true' end $$,
         k.tbl, t.id(k.kind, 'a_driller'), t.other(k.kind), t.uid('a_admin'), k.kind))
from t.kinds k order by k.kind;
-- A reviewer could re-key a crew's pipe record before D-1 too (the finding
-- says so): no longer, deleted from the office or not.
select t.seq(format('[D-1 c11][c12] pipe_record: after an office delete, %s cannot re-key the record and have its author upload a new one under the id', r.what),
  array['a_admin', null, r.actor, 'a_driller'],
  array[t.del('pipe_record', 'a_driller'), t.save('before', 'pipe_record', 'a_driller'),
        t.attempt(format('update public.pipe_records set id = %L where id = %L', t.other('pipe_record'), t.id('pipe_record', 'a_driller'))),
        t.attempt(t.again('pipe_record'))],
  format($$ select case when (%s) <> 'true' then (%s)
                        when t.in_borehole('pipe_record') <> 1 then t.in_borehole('pipe_record') || ' records in the borehole, expected the deleted one alone'
                        else 'true' end $$,
         t.kept_and('pipe_record', '', t.other('pipe_record')), t.kept_and('pipe_record', '', t.other('pipe_record'))))
from t.reviewers r where r.actor <> 'a_admin' order by r.actor;

rollback;
select 'done';
