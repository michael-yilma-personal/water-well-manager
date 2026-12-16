-- Task D-1, RF-278: deleting the account of someone who corrected a pipe
-- record and later deleted that same record from the office.
--
-- pipe_records has two columns that name an account and are cleared when the
-- account goes (ON DELETE SET NULL): edited_by (20260928000000) and deleted_by
-- (D-1). The guard put edited_by back whenever no End Pipe field changed, so
-- also when the foreign key cleared it. With one such column the row was left
-- naming an account that does not exist; with both PostgreSQL checks again and
-- refuses the deletion of the account (23503).
--
-- Criterion 19 (as extended): "the `edited_by` and `edited_at` stamping bound
-- to writes through the API, so that deleting an account clears `edited_by` as
-- its foreign key says and is not refused (RF-278); every refusal it makes
-- through the API stays".
--
--   1. The account is deleted: edited_by and deleted_by are null, the record
--      stays deleted with its time and reason, and nothing else changes.
--   2. Through the API nobody writes edited_by or edited_at, and the stamp of
--      a correction is what it was.
--
-- ASSUMED: edited_at is not a reference to the account, so it stays when the
-- account goes (a correction was made then, by someone no longer known).
-- plan: 41
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql

-- a_boss and a_boss2: Super Administrators of A who authored no record (an
-- account that authored records cannot be deleted at all, created_by).
insert into auth.users (id, email) select t.uid(a), a || '@db-test.invalid' from unnest(array['a_boss', 'a_boss2', 'a_plain']) a;
delete from public.memberships where user_id in (t.uid('a_boss'), t.uid('a_boss2'), t.uid('a_plain'));
insert into public.memberships (org_id, user_id, role, status)
  select t.a(), t.uid(a), 'Administrator', 'active' from unnest(array['a_boss', 'a_boss2', 'a_plain']) a;
select t.did(format('[D-1 setup] the platform administrator makes %s a Super Administrator', a), 'padmin', t.give(t.a(), a), 1)
from unnest(array['a_boss', 'a_boss2']) a order by a;

create function t.correct(value text default 'Dolerite') returns text language sql stable as $$
  select format('update public.pipe_records set formation = %L where id = %L', value, t.id('pipe_record', 'a_driller')) $$;
create function t.leave(actor text) returns text language sql immutable as $$
  select format('delete from auth.users where id = %L', t.uid(actor)) $$;
-- Who the pipe record names: 'edited_by/deleted_by', by label, '-' for null,
-- and what else differs from the copy 'before'.
create function t.after_leaving(edited text, deleted text) returns text
language plpgsql stable
as $f$
declare
  j jsonb := t.st('pipe_records', t.id('pipe_record', 'a_driller'));
  s jsonb := (select x.j from t.saved x where x.k = 'before');
  got text;
  d text;
begin
  if j is null then return 'the record is gone'; end if;
  select coalesce((select a from unnest(array['a_boss', 'a_boss2', 'a_super']) a where t.uid(a)::text = j ->> 'edited_by'), j ->> 'edited_by', '-') || '/'
      || coalesce((select a from unnest(array['a_boss', 'a_boss2', 'a_super']) a where t.uid(a)::text = j ->> 'deleted_by'), j ->> 'deleted_by', '-') into got;
  d := t.differs(j, s, array['_ctid', 'modified_at', 'edited_by', 'deleted_by']);
  return case when got <> edited || '/' || deleted then format('edited_by/deleted_by is %s, expected %s/%s', got, edited, deleted)
              when d <> '' then 'also changed: ' || d
              else 'true' end;
end
$f$;

-- ---------------------------------------------------------------------------
-- 1. The account is deleted
-- ---------------------------------------------------------------------------

select t.seq('[D-1 c19] RF-278: an account that corrected a pipe record and then deleted it from the office can be deleted: edited_by and deleted_by are null, the record stays deleted with its time and reason, nothing else changes',
  array['a_boss', 'a_boss', null, null],
  array[t.correct(), t.del('pipe_record', 'a_driller'), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss')],
  $$ select t.after_leaving('-', '-') $$);
select t.seq('[D-1 c19] RF-278: ... the same when the correction came after the office deletion',
  array['a_boss', 'a_boss', null, null],
  array[t.del('pipe_record', 'a_driller'), t.correct(), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss')],
  $$ select t.after_leaving('-', '-') $$);
select t.seq('[D-1 c8][c19] RF-278: ... and another Super Administrator still restores the record afterwards, live and with no editor named',
  array['a_boss', 'a_boss', null, 'a_boss2'],
  array[t.correct(), t.del('pipe_record', 'a_driller'), t.leave('a_boss'), t.res('pipe_record', 'a_driller')],
  format($$ select case when (select edited_by is not null from public.pipe_records where id = %1$L) then 'it still names an editor'
                        else t.live('pipe_records', %1$L) end $$, t.id('pipe_record', 'a_driller')));
select t.seq('[D-1 c19] RF-278: corrected by one account and deleted from the office by another: deleting the first clears edited_by only',
  array['a_boss', 'a_boss2', null, null],
  array[t.correct(), t.del('pipe_record', 'a_driller'), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss')],
  $$ select t.after_leaving('-', 'a_boss2') $$);
select t.seq('[D-1 c19] RF-278: ... deleting the second clears deleted_by only',
  array['a_boss', 'a_boss2', null, null],
  array[t.correct(), t.del('pipe_record', 'a_driller'), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss2')],
  $$ select t.after_leaving('a_boss', '-') $$);
select t.seq('[D-1 c19] RF-278: ... and deleting both, one after the other, clears both',
  array['a_boss', 'a_boss2', null, null, null],
  array[t.correct(), t.del('pipe_record', 'a_driller'), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss'), t.leave('a_boss2')],
  $$ select t.after_leaving('-', '-') $$);
select t.seq('[D-1 c19] RF-278: an account that only corrected a live pipe record can be deleted, and the record names no account that does not exist',
  array['a_boss', null, null],
  array[t.correct(), t.save('before', 'pipe_record', 'a_driller'), t.leave('a_boss')],
  $$ select t.after_leaving('-', '-') $$);

-- ---------------------------------------------------------------------------
-- 2. Nobody writes the stamp through the API
-- ---------------------------------------------------------------------------

create table t.writers (actor text primary key, what text);
insert into t.writers values
  ('a_driller', 'the author'), ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator'), ('a_boss', 'a Super Administrator');
grant select on t.writers to public;
create table t.stamps (what text primary key, edited text);
insert into t.stamps values
  ('naming somebody else and another time', format('edited_by = %L, edited_at = ''2001-01-01 00:00:00+00''', t.uid('a_driller2'))),
  ('clearing both', 'edited_by = null, edited_at = null');
grant select on t.stamps to public;

-- The record was corrected earlier by another account of A
-- (a_boss2 here), at a time now() cannot be mistaken for.
select t.did('[D-1 setup] the pipe record was corrected earlier', 'a_boss2', t.correct('Gneiss'), 1);
alter table public.pipe_records disable trigger user;
select t.did('[D-1 setup] ... on a day of its own', null,
  format('update public.pipe_records set edited_at = ''2026-12-01 10:00:00+00'' where id = %L', t.id('pipe_record', 'a_driller')), 1);
alter table public.pipe_records enable trigger user;

select t.seq(format('[D-1 c19] %s writing the stamp directly, %s: refused or ignored, the stamp and the rest of the record are as they were', w.what, s.what),
  array[null, w.actor],
  array[t.save('before', 'pipe_record', 'a_driller'),
        format('update public.pipe_records set %s where id = %L', s.edited, t.id('pipe_record', 'a_driller'))],
  $$ select t.after_leaving('a_boss2', '-') $$, array['42501'])
from t.writers w cross join t.stamps s order by w.actor, s.what;
select t.seq(format('[D-1 c19] %s correcting the record and %s in the same update: the stamp says who corrected it and when, not what was sent', w.what, s.what),
  array[w.actor],
  array[format('update public.pipe_records set formation = ''Dolerite'', %s where id = %L', s.edited, t.id('pipe_record', 'a_driller'))],
  format($$ select case when formation <> 'Dolerite' then 'the correction was not applied'
                        when edited_by is distinct from %L then 'edited_by is ' || coalesce(edited_by::text, 'null')
                        when edited_at is distinct from now() then 'edited_at is ' || coalesce(edited_at::text, 'null')
                        else 'true' end from public.pipe_records where id = %L $$, t.uid(w.actor), t.id('pipe_record', 'a_driller')))
from t.writers w cross join t.stamps s order by w.actor, s.what;
select t.seq(format('[D-1 c19] a correction by %s without naming the stamp is stamped with who and when, as before', w.what),
  array[w.actor], array[t.correct()],
  format($$ select formation = 'Dolerite' and edited_by = %L and edited_at = now() from public.pipe_records where id = %L $$, t.uid(w.actor), t.id('pipe_record', 'a_driller')))
from t.writers w order by w.actor;
select t.seq(format('[D-1 c19] an update by %s that corrects nothing leaves the earlier stamp, as before', w.what),
  array[null, w.actor],
  array[t.save('before', 'pipe_record', 'a_driller'), t.correct('Gneiss')],
  $$ select t.after_leaving('a_boss2', '-') $$)
from t.writers w order by w.actor;
select t.seq(format('[D-1 c19] the author''s upsert %s leaves the earlier stamp when it corrects nothing', what),
  array[null, 'a_driller'],
  array[t.save('before', 'pipe_record', 'a_driller'),
        t.ins('pipe_records', t.id('pipe_record', 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
          || ' on conflict (id) do update set pipe_number = excluded.pipe_number' || extra],
  $$ select t.after_leaving('a_boss2', '-') $$, array['42501'])
from (values ('that names neither column (a phone sending again)', ''),
             ('that names both', ', edited_by = null, edited_at = null')) v(what, extra) order by what;
select t.none('[D-1 c19] a signed-out client does not write the stamp', 'anon',
  format('update public.pipe_records set edited_by = %L where id = %L', t.uid('a_driller2'), t.id('pipe_record', 'a_driller')));
select t.seq(format('[D-1 c19] the office functions leave the correction''s stamp alone: %s', what),
  array[null, 'a_boss', 'a_boss'],
  array[t.save('before', 'pipe_record', 'a_driller'), t.del('pipe_record', 'a_driller'), last],
  format($$ select edited_by = %L and edited_at = '2026-12-01 10:00:00+00' and (deleted_at is null) = %L from public.pipe_records where id = %L $$,
         t.uid('a_boss2'), live, t.id('pipe_record', 'a_driller')))
from (values ('delete', 'select 1', false), ('delete and restore', t.res('pipe_record', 'a_driller'), true)) v(what, last, live) order by what;

rollback;
select 'done';
