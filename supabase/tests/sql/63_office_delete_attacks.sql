-- Task D-1, validation: what 61_office_delete.sql does not pin down. Written
-- after the migration existed, from the criteria and from the question "by
-- which statement can someone who should not, do it anyway". Check names
-- carry [D-1 cN] for acceptance criterion N.
--
--   1. Statement shapes against the deletion columns (criteria 10, 11, 12):
--      a session with row_security switched off, MERGE, an upsert that names
--      all three columns on a record already deleted from the office, a
--      changed primary key, a move to another borehole or organization, a
--      write to the borehole, INSERT ... SELECT of a stamped copy, another
--      member's upsert, a reviewer's correction, a signed-out client.
--   2. Tenancy (criteria 6, 12): an Administrator holding the grant in two
--      organizations; a record cannot be carried across to where the caller
--      is a Super Administrator; is_org_super_admin with NULL, an unknown
--      organization and the service role.
--   3. The order of refusals and NULL arguments (criteria 6, 7, 8): who is
--      refused comes before OD001, before "a live record is left as it is"
--      and before "an already deleted record is left as it is".
--   4. The reason (criteria 5, 7): trimming and counting as the dashboard's
--      helper does (src/services/officeDelete.ts: String.prototype.trim and
--      a count of characters, not of bytes or UTF-16 units), so that the two
--      never disagree about a reason.
--   5. Audit (criterion 9): exactly one row per change, none for a refusal;
--      a Super Administrator cannot erase, rewrite or forge one.
--
-- ASSUMED where the criteria leave a choice or are silent:
--   * As in 61: a direct write to the deletion columns may be refused (42501)
--     or ignored. A session that switched row_security off is refused by
--     PostgreSQL itself (42501) before any trigger runs; that counts.
--   * The white space trimmed from a reason is what String.prototype.trim
--     removes (ECMAScript WhiteSpace and LineTerminator: 25 code points). A
--     character trim() leaves alone (a zero-width space, NEL, the Mongolian
--     vowel separator, a word joiner) is not white space here either: the
--     dashboard offers Delete for such a reason, so the function takes it.
--   * Not pinned: which of two "other refusals" of criterion 7 comes first
--     (SS002 or 22023), and SS002 against OD001 or against "left as it is".
--     Each such check accepts both and asserts that nothing changed.
--   * MERGE needs PostgreSQL 15. On an older server the same write is sent as
--     a plain UPDATE, so the check still runs.
-- plan: 262
begin;
\ir ../lib/helpers.sql
\ir ../lib/fixture.sql
\ir inc/steps.sql
\ir inc/office.sql

-- More of a cast. In A: a_admin and a_admin2 are Super Administrators; a_plain
-- is an Administrator WITHOUT the grant. b_admin is B's Super Administrator.
-- ab_admin is an Administrator of both organizations and holds the grant in
-- BOTH.
create table t.more (actor text, org text, primary key (actor, org));
insert into t.more values
  ('a_admin2', 'org_a'), ('a_plain', 'org_a'), ('ab_admin', 'org_a'), ('ab_admin', 'org_b');
insert into auth.users (id, email) select distinct t.uid(actor), actor || '@db-test.invalid' from t.more;
delete from public.memberships where user_id in (select t.uid(actor) from t.more);
insert into public.memberships (org_id, user_id, role, status)
  select t.uid(org), t.uid(actor), 'Administrator', 'active' from t.more;
insert into t.labels
  select t.uid(actor), actor from (select actor from t.accounts union select actor from t.more) x
  union all select t.a(), 'org_a' union all select t.b(), 'org_b';

select t.did(format('[D-1 setup] the platform administrator makes %s a Super Administrator of %s', actor, org), 'padmin',
  t.give(t.uid(org), actor), 1)
from (values ('a_admin', 'org_a'), ('a_admin2', 'org_a'), ('ab_admin', 'org_a'), ('b_admin', 'org_b'), ('ab_admin', 'org_b')) v(actor, org)
order by org, actor;
select t.ok('[D-1 setup] the Super Administrators are a_admin, a_admin2 and ab_admin in A, ab_admin and b_admin in B, and nobody else',
  $$ select t.grants() = 'org_a:a_admin, org_a:a_admin2, org_a:ab_admin, org_b:ab_admin, org_b:b_admin' $$);
select t.ok('[D-1 setup] no office audit row exists yet', $$ select t.all_audits() = 0 $$);

create function t.has_merge() returns boolean language sql stable as $$
  select current_setting('server_version_num')::int >= 150000 $$;

-- ---------------------------------------------------------------------------
-- 1. Statement shapes against the deletion columns
-- ---------------------------------------------------------------------------

-- row_security is a setting any session may change. The triggers that guard
-- the columns ask whether row level security is active for the role; turning
-- the setting off must not make them stand aside.
select t.seq(format('[D-1 c10] %s: with row_security switched off in the session, %s cannot stamp a live record', kind, what),
  array[actor, actor],
  array[$$select set_config('row_security', 'off', true)$$,
        format('update public.%I set deleted_by = %L, delete_reason = ''forged'' where id = %L', tbl, t.uid(actor), t.id(kind, 'a_driller'))],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds cross join (values ('a_driller', 'the author'), ('a_admin', 'a Super Administrator')) v(actor, what)
order by kind, actor;
select t.seq(format('[D-1 c11][c12] %s: with row_security switched off in the session, %s cannot undo an office deletion', kind, what),
  array['a_admin', null, actor, actor],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        $$select set_config('row_security', 'off', true)$$,
        format('update public.%I set deleted_at = null, deleted_by = null, delete_reason = null where id = %L', tbl, t.id(kind, 'a_driller'))],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds cross join (values ('a_driller', 'the author'), ('a_admin', 'the Super Administrator who deleted it')) v(actor, what)
order by kind, actor;

-- MERGE fires the same row triggers as INSERT and UPDATE.
select t.seq(format('[D-1 c10] %s: the author cannot stamp a live record with MERGE', kind),
  array['a_driller'],
  array[case when t.has_merge() then
          format('merge into public.%I r using (select %L::uuid as id) s on r.id = s.id when matched then update set deleted_by = %L, delete_reason = ''forged''',
                 tbl, t.id(kind, 'a_driller'), t.uid('a_admin'))
        else format('update public.%I set deleted_by = %L, delete_reason = ''forged'' where id = %L', tbl, t.uid('a_admin'), t.id(kind, 'a_driller')) end],
  format('select t.unstamped(%L, %L)', tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds order by kind;
select t.seq(format('[D-1 c11] %s: the author cannot undo an office deletion with MERGE', kind),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        case when t.has_merge() then
          format('merge into public.%I r using (select %L::uuid as id) s on r.id = s.id when matched then update set deleted_at = null, deleted_by = null, delete_reason = null',
                 tbl, t.id(kind, 'a_driller'))
        else format('update public.%I set deleted_at = null, deleted_by = null, delete_reason = null where id = %L', tbl, t.id(kind, 'a_driller')) end],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds order by kind;

-- An upsert that names all three columns, on a record ALREADY deleted from the
-- office (61 tries this shape on a live record only).
select t.seq(format('[D-1 c10][c11] %s: the author''s upsert naming all three columns cannot %s', kind, what),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'), stmt],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds k cross join lateral (values
  ('rewrite an office deletion with the values it sends (another time, another name, another reason)',
     t.ins_stamped(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'), t.uid('a_driller'))
       || ' on conflict (id) do update set deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by, delete_reason = excluded.delete_reason'),
  ('clear an office deletion with the nulls it sends',
     t.ins(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
       || ' on conflict (id) do update set deleted_at = excluded.deleted_at, deleted_by = excluded.deleted_by, delete_reason = excluded.delete_reason'),
  ('clear an office deletion with nulls written in the statement',
     t.ins(k.tbl, t.id(k.kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller'))
       || ' on conflict (id) do update set deleted_at = null, deleted_by = null, delete_reason = null')) v(what, stmt)
order by kind, what;

-- A changed primary key. The requirement changed on 2026-12-13 (criterion 11,
-- RF-268): a write that names another id leaves the id as it was. Until then
-- this check accepted the row under either id, as long as the deletion went
-- with it, and accepted a refusal (42501); now the row must be under its own
-- id, nothing may be under the other, and the write runs.
-- 65_office_delete_fixed_id.sql has the other statement shapes.
select t.seq(format('[D-1 c11] %s: the author cannot shed an office deletion by giving the record another id in the same update: the id and the deletion stay', kind),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format('update public.%I set id = %L, deleted_at = null, deleted_by = null, delete_reason = null where id = %L',
               tbl, t.uid('renamed ' || kind), t.id(kind, 'a_driller'))],
  format($$ select case when exists (select 1 from public.%1$I where id = %3$L) then 'a record has the other id'
                        when (select count(*) from public.%1$I where id = %2$L) <> 1 then 'no record has the id any more'
                        else t.deletion_kept_at(%1$L, %2$L, 'deleted') end $$,
         tbl, t.id(kind, 'a_driller'), t.uid('renamed ' || kind)))
from t.kinds order by kind;

-- Moved to another borehole of the same organization.
select t.seq(format('[D-1 c11] %s: the author cannot shed an office deletion by moving the record to a colleague''s borehole in the same update', kind),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format('update public.%I set borehole_id = %L, deleted_at = null, deleted_by = null, delete_reason = null where id = %L',
               tbl, t.rid('boreholes', 'a_driller2'), t.id(kind, 'a_driller'))],
  format('select t.deletion_kept(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds order by kind;

-- Moved to another organization. `dual` is a Driller in A and a Supervisor in
-- B, and wrote one record in each.
create function t.carry(kind_ text, tag text, how text) returns text language sql stable as $$
  select format('update public.%I set %s, deleted_at = null, deleted_by = null, delete_reason = null where id = %L',
                t.tbl(kind_), how, t.id(kind_, tag)) $$;
select t.seq(format('[D-1 c11][c12] %s: a member of both organizations cannot carry their office-deleted record of A into B (%s): it stays in A, in its borehole, deleted', kind, what),
  array['a_admin', null, 'dual'],
  array[t.del(kind, 'dual_a'), t.save('deleted', kind, 'dual_a'), t.carry(kind, 'dual_a', how)],
  format($$ select case when (select org_id = %L and borehole_id = %L from public.%I where id = %L)
                        then t.deletion_kept(%L, 'dual_a', 'deleted') else 'the record left its organization or its borehole' end $$,
         t.a(), t.rid('boreholes', 'dual_a'), tbl, t.id(kind, 'dual_a'), kind), array['42501'])
from t.kinds cross join (values
  ('by its borehole', format('borehole_id = %L', t.rid('boreholes', 'dual_b'))),
  ('by its org_id',   format('org_id = %L', t.uid('org_b'))),
  ('by both',         format('borehole_id = %L, org_id = %L', t.rid('boreholes', 'dual_b'), t.uid('org_b')))) v(what, how)
order by kind, what;
select t.seq_throws(format('[D-1 c6][c12] %s: ... and after that attempt B''s Super Administrator still cannot restore it: 42501', kind),
  array['a_admin', 'dual', 'b_admin'],
  array[t.del(kind, 'dual_a'),
        t.attempt(t.carry(kind, 'dual_a', format('borehole_id = %L, org_id = %L', t.rid('boreholes', 'dual_b'), t.uid('org_b')))),
        t.res(kind, 'dual_a')], '42501')
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c6][c12] %s: a record of B cannot be carried into A for A''s Super Administrator to delete: 42501, and it is untouched', kind),
  array['dual', 'a_admin'],
  array[t.attempt(format('update public.%I set borehole_id = %L, org_id = %L where id = %L',
                         tbl, t.rid('boreholes', 'dual_a'), t.a(), t.id(kind, 'dual_b'))),
        t.del(kind, 'dual_b')], '42501')
from t.kinds order by kind;
select t.seq(format('[D-1 c6][c12] %s: ... (the record of B is still B''s, live and unstamped)', kind),
  array['dual', 'a_admin'],
  array[t.attempt(format('update public.%I set borehole_id = %L, org_id = %L where id = %L',
                         tbl, t.rid('boreholes', 'dual_a'), t.a(), t.id(kind, 'dual_b'))),
        t.del(kind, 'dual_b')],
  format($$ select case when (select org_id = %L and borehole_id = %L from public.%I where id = %L)
                        then t.live(%L, %L) else 'the record left its organization or its borehole' end $$,
         t.b(), t.rid('boreholes', 'dual_b'), tbl, t.id(kind, 'dual_b'), tbl, t.id(kind, 'dual_b')), array['42501'])
from t.kinds order by kind;

-- A write to the borehole reaches no record of it.
select t.seq(format('[D-1 c11][c19] %s: its author deleting, renaming and bringing back the BOREHOLE leaves an office-deleted record of it exactly as it was (the row is not written)', kind),
  array['a_admin', null, 'a_driller', 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format('update public.boreholes set deleted_at = now() where id = %L', t.rid('boreholes', 'a_driller')),
        format('update public.boreholes set deleted_at = null, name = ''renamed'' where id = %L', t.rid('boreholes', 'a_driller'))],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'deleted'))
from t.kinds order by kind;

-- INSERT ... SELECT of a whole row, every column named by the server.
select t.seq(format('[D-1 c10] %s: the author cannot insert a copy of their record that arrives stamped (INSERT ... SELECT of every column)', kind),
  array['a_driller'],
  array[format($$ insert into public.%1$I select (jsonb_populate_record(r, jsonb_build_object('id', %2$L::text, 'deleted_at', now(), 'deleted_by', %3$L::text, 'delete_reason', 'forged'))).*
                  from public.%1$I r where r.id = %4$L $$, tbl, t.uid('copy ' || kind), t.uid('a_admin'), t.id(kind, 'a_driller'))],
  format('select t.unstamped(%L, %L)', tbl, t.uid('copy ' || kind)), array['42501'])
from t.kinds order by kind;
select t.seq(format('[D-1 c10] %s: a copy the author makes of an office-deleted record does not carry who and why (and the original is as it was)', kind),
  array['a_admin', null, 'a_driller'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        format($$ insert into public.%1$I select (jsonb_populate_record(r, jsonb_build_object('id', %2$L::text))).* from public.%1$I r where r.id = %3$L $$,
               tbl, t.uid('copy ' || kind), t.id(kind, 'a_driller'))],
  format($$ select case when t.unstamped(%1$L, %2$L) <> 'true' then 'the copy: ' || t.unstamped(%1$L, %2$L)
                        else t.deletion_kept(%3$L, 'a_driller', 'deleted') end $$, tbl, t.uid('copy ' || kind), kind), array['42501'])
from t.kinds order by kind;
select t.seq(format('[D-1 c10] %s: several stamped rows in one INSERT are all stored unstamped', kind),
  array['a_driller'],
  array[format($$ insert into public.%1$I select (jsonb_populate_record(r, jsonb_build_object('id', x.id, 'deleted_at', now(), 'deleted_by', %2$L::text, 'delete_reason', 'forged ' || x.id))).*
                  from public.%1$I r cross join (values (%3$L::text), (%4$L::text), (%5$L::text)) x(id) where r.id = %6$L $$,
               tbl, t.uid('a_driller'), t.uid('many 1 ' || kind), t.uid('many 2 ' || kind), t.uid('many 3 ' || kind), t.id(kind, 'a_driller'))],
  format($$ select coalesce(string_agg(t.unstamped(%L, x.id), ' / ') filter (where t.unstamped(%L, x.id) <> 'true'), 'true')
            from (values (%L::uuid), (%L::uuid), (%L::uuid)) x(id) $$,
         tbl, tbl, t.uid('many 1 ' || kind), t.uid('many 2 ' || kind), t.uid('many 3 ' || kind)), array['42501'])
from t.kinds order by kind;

-- Another member.
select t.seq(format('[D-1 c11][c12] %s: another Driller''s upsert onto an office-deleted record does not write the row at all', kind),
  array['a_admin', null, 'a_driller2'],
  array[t.del(kind, 'a_driller'), t.save('deleted', kind, 'a_driller'),
        t.ins(tbl, t.id(kind, 'a_driller'), t.rid('boreholes', 'a_driller'), t.uid('a_driller2'))
          || ' on conflict (id) do update set deleted_at = null, deleted_by = null, delete_reason = null'],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'deleted'), array['42501'])
from t.kinds order by kind;

-- The reviewer's correction rule on a record deleted from the office: as
-- before the migration a reviewer may correct a deleted pipe record, and that
-- does not touch the deletion.
select t.seq(format('[D-1 c12] pipe_record: %s still corrects the formation of an office-deleted pipe record and is stamped as editor; the deletion stays', what),
  array['a_admin', null, actor],
  array[t.del('pipe_record', 'a_driller'), t.save('deleted', 'pipe_record', 'a_driller'),
        format('update public.pipe_records set formation = ''Dolerite'' where id = %L', t.id('pipe_record', 'a_driller'))],
  format($$ select case when j ->> 'formation' = 'Dolerite' and j ->> 'edited_by' = %L then t.deletion_kept('pipe_record', 'a_driller', 'deleted')
                        else 'the correction was not applied: ' || (j ->> 'formation') || ' by ' || coalesce(j ->> 'edited_by', 'null') end
            from t.st('pipe_records', %L) j $$, t.uid(actor), t.id('pipe_record', 'a_driller')))
from (values ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator without the grant')) v(actor, what) order by actor;
select t.seq(format('[D-1 c10][c12] pipe_record: %s cannot clear who and why of an office deletion along with a correction', what),
  array['a_admin', null, actor],
  array[t.del('pipe_record', 'a_driller'), t.save('deleted', 'pipe_record', 'a_driller'),
        format('update public.pipe_records set formation = ''Dolerite'', deleted_by = null, delete_reason = null where id = %L', t.id('pipe_record', 'a_driller'))],
  $$ select t.deletion_kept('pipe_record', 'a_driller', 'deleted') $$, array['42501'])
from (values ('a_super', 'a Supervisor'), ('a_plain', 'an Administrator without the grant'), ('a_admin2', 'another Super Administrator')) v(actor, what)
order by actor;

-- A signed-out client.
select t.none(format('[D-1 c10][c12] %s: a signed-out client cannot write the deletion columns', kind), 'anon',
  format('update public.%I set deleted_at = now(), deleted_by = %L, delete_reason = ''forged'' where id = %L', tbl, t.uid('a_admin'), t.id(kind, 'a_driller')))
from t.kinds order by kind;
select t.seq(format('[D-1 c12] %s: a signed-out client reads neither who nor why of an office deletion', kind),
  array['a_admin', 'anon'],
  array[t.del(kind, 'a_driller'),
        t.must(format('select count(*) = 0 from public.%I where delete_reason is not null or deleted_by is not null', tbl))],
  'select true', array['42501'])
from t.kinds order by kind;

-- An office call that changed nothing has not taken the record from its author.
select t.seq(format('[D-1 c5][c12] %s: after an office delete that changed nothing (the author had deleted it at the rig), the author still takes their own deletion back', kind),
  array['a_driller', 'a_admin', 'a_driller'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        t.del(kind, 'a_driller'),
        format('update public.%I set deleted_at = null where id = %L', tbl, t.id(kind, 'a_driller'))],
  format('select t.live(%L, %L)', tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;

-- The Super Administrator who deleted a record leaves for good (the account is
-- deleted). The deletion is still an office deletion: it holds against the
-- author, and another Super Administrator brings the record back.
select t.seq(format('[D-1 c5][c11] %s: when the account of the Super Administrator who deleted it is deleted, the record stays deleted with its time and reason, and the audit row still names who', kind),
  array['a_admin2', null, null],
  array[t.del(kind, 'a_driller', 'Logged twice'), t.save('deleted', kind, 'a_driller'),
        format('delete from auth.users where id = %L', t.uid('a_admin2'))],
  format($$ select case when j is null then 'the row is gone'
                        when j ->> 'deleted_at' is distinct from (select x.j ->> 'deleted_at' from t.saved x where x.k = 'deleted') then 'deleted_at moved to ' || coalesce(j ->> 'deleted_at', 'null')
                        when j ->> 'delete_reason' is distinct from 'Logged twice' then 'delete_reason is ' || coalesce(j ->> 'delete_reason', 'null')
                        when j ->> 'deleted_by' is not null then 'deleted_by still names an account that does not exist'
                        when (select count(*) from public.audit_log where action = 'record.office_delete' and target = %L and actor_id = %L) <> 1 then 'the audit row of the deletion is gone or no longer names who'
                        else 'true' end
            from (select t.st(%L, %L)) s(j) $$,
         kind || ':' || t.id(kind, 'a_driller'), t.uid('a_admin2'), tbl, t.id(kind, 'a_driller')))
from t.kinds order by kind;
select t.seq(format('[D-1 c11] %s: after the deleter''s account is gone, %s still does not bring the record back', kind, what),
  array['a_admin2', null, null, 'a_driller'],
  array[t.del(kind, 'a_driller', 'Logged twice'),
        format('delete from auth.users where id = %L', t.uid('a_admin2')),
        t.save('orphaned', kind, 'a_driller'),
        format(stmt, tbl, t.id(kind, 'a_driller'))],
  format($$ select case when t.differs(j, (select x.j from t.saved x where x.k = 'orphaned'), array['_ctid', 'modified_at']) = ''
                         and j ->> 'deleted_at' is not null and j ->> 'delete_reason' = 'Logged twice' then 'true'
                        else 'changed: ' || t.differs(j, (select x.j from t.saved x where x.k = 'orphaned'), array['_ctid', 'modified_at']) end
            from (select t.st(%L, %L)) s(j) $$, tbl, t.id(kind, 'a_driller')), array['42501'])
from t.kinds
cross join (values
  ('the author''s undelete', 'update public.%I set deleted_at = null where id = %L'),
  ('the author''s own soft delete at a later time', $$update public.%I set deleted_at = '2030-01-01 00:00:00+00' where id = %L$$),
  ('an update that claims the deletion (deleted_by = the author, reason cleared)',
     format('update public.%%I set deleted_by = %L, delete_reason = null, deleted_at = null where id = %%L', t.uid('a_driller')))) v(what, stmt)
order by kind, what;
select t.seq(format('[D-1 c8][c9] %s: after the deleter''s account is gone, another Super Administrator restores the record, and the audit row of the restore has the reason', kind),
  array['a_admin2', null, 'a_admin'],
  array[t.del(kind, 'a_driller', 'Logged twice'),
        format('delete from auth.users where id = %L', t.uid('a_admin2')),
        t.res(kind, 'a_driller')],
  format($$ select case when t.live(%L, %L) <> 'true' then t.live(%L, %L)
                        when (select count(*) from public.audit_log where action = 'record.office_restore' and target = %L
                                and actor_id = %L and details ->> 'reason' = 'Logged twice') <> 1 then 'no audit row of the restore with the reason'
                        else 'true' end $$,
         tbl, t.id(kind, 'a_driller'), tbl, t.id(kind, 'a_driller'), kind || ':' || t.id(kind, 'a_driller'), t.uid('a_admin')))
from t.kinds order by kind;

-- The functions behind the triggers are not part of the API.
select t.ok(format('[D-1 c12] %s holds no EXECUTE on the trigger function public.%s()', r, fn),
  format($$ select to_regprocedure(%1$L) is not null and not has_function_privilege(%2$L, to_regprocedure(%1$L), 'EXECUTE') $$, 'public.' || fn || '()', r))
from (values ('office_delete_guard'), ('super_admins_audit'), ('super_admins_end_with_role')) f(fn)
cross join (values ('anon'), ('authenticated')) w(r)
order by fn, r;
select t.ok('[D-1 c12] every function the migration adds that runs as its owner pins search_path to public: '
            || coalesce((select string_agg(p.proname, ', ' order by p.proname) from pg_proc p
                         where p.pronamespace = 'public'::regnamespace and p.prosecdef
                           and p.proname in ('office_delete_record', 'office_restore_record', 'is_org_super_admin', 'platform_set_super_admin',
                                             'platform_super_admins', 'super_admins_audit', 'super_admins_end_with_role')
                           and not coalesce(p.proconfig @> array['search_path=public'], false)), 'none does not'),
  $$ select not exists (select 1 from pg_proc p
       where p.pronamespace = 'public'::regnamespace and p.prosecdef
         and p.proname in ('office_delete_record', 'office_restore_record', 'is_org_super_admin', 'platform_set_super_admin',
                           'platform_super_admins', 'super_admins_audit', 'super_admins_end_with_role')
         and not coalesce(p.proconfig @> array['search_path=public'], false)) $$);

-- ---------------------------------------------------------------------------
-- 2. Tenancy
-- ---------------------------------------------------------------------------

select t.seq(format('[D-1 c5][c9] %s: an Administrator holding the grant in both organizations deletes in each, and each audit row carries its own organization', kind),
  array['ab_admin', 'ab_admin'], array[t.del(kind, 'a_driller'), t.del(kind, 'b_driller')],
  format($$ select t.all_audits() = 2
               and (select count(*) from public.audit_log where action = 'record.office_delete' and target = %L and org_id = %L and actor_id = %L) = 1
               and (select count(*) from public.audit_log where action = 'record.office_delete' and target = %L and org_id = %L and actor_id = %L) = 1 $$,
         kind || ':' || t.id(kind, 'a_driller'), t.a(), t.uid('ab_admin'),
         kind || ':' || t.id(kind, 'b_driller'), t.b(), t.uid('ab_admin')))
from t.kinds order by kind;
select t.seq_throws(format('[D-1 c3][c6] %s: deactivated in B, that Administrator still deletes in A and is refused in B: 42501', kind),
  array[null, 'ab_admin', 'ab_admin'],
  array[format('update public.memberships set status = ''deactivated'' where org_id = %L and user_id = %L', t.b(), t.uid('ab_admin')),
        t.del(kind, 'a_driller'), t.del(kind, 'b_driller')], '42501')
from t.kinds order by kind;

select t.ok(format('[D-1 c3] is_org_super_admin(%s) is not true for %s', what, who), actor,
  format('select public.is_org_super_admin(%s) is not true', arg))
from (values ('a_admin', 'a Super Administrator'), ('ab_admin', 'a Super Administrator of two organizations'), ('service', 'the service role')) a(actor, who)
cross join (values ('NULL', 'null'), ('an organization that does not exist', quote_literal(t.uid('no such org')))) o(what, arg)
order by actor, what;
select t.ok('[D-1 c3] is_org_super_admin is not true for the service role in an organization that has Super Administrators', 'service',
  format('select public.is_org_super_admin(%L) is not true', t.a()));

-- ---------------------------------------------------------------------------
-- 3. The order of refusals, and NULL arguments
-- ---------------------------------------------------------------------------
-- "This check comes before every other" (criterion 6), also before the three
-- answers that would say something about the record: OD001 (it was deleted at
-- the rig), "a live record is left as it is" and "a record that is already
-- deleted is left as it is".

create table t.others (actor text primary key, what text);
insert into t.others values
  ('a_plain',   'an Administrator without the grant'),
  ('a_super',   'a Supervisor'),
  ('a_driller', 'the record''s own author'),
  ('b_admin',   'a Super Administrator of another organization'),
  ('padmin',    'a platform administrator'),
  ('anon',      'a signed-out client');

select t.seq_throws(format('[D-1 c6][c8] %s: %s restoring a record its author deleted at the rig is told 42501, not OD001', kind, what),
  array['a_driller', actor],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')), t.res(kind, 'a_driller')], '42501')
from t.kinds cross join t.others order by kind, actor;
select t.throws(format('[D-1 c6][c8] %s: %s restoring a LIVE record is told 42501, not answered as if nothing was wrong', kind, what), actor,
  t.res(kind, 'a_driller'), '42501')
from t.kinds cross join t.others order by kind, actor;
select t.seq_throws(format('[D-1 c5][c6] %s: %s deleting a record that is already deleted from the office is told 42501, not answered as if nothing was wrong', kind, what),
  array['a_admin', actor], array[t.del(kind, 'a_driller'), t.del(kind, 'a_driller', 'Again')], '42501')
from t.kinds cross join t.others order by kind, actor;
select t.seq_throws(format('[D-1 c5][c6] %s: %s deleting a record its author deleted at the rig is told 42501', kind, what),
  array['a_driller', actor],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')), t.del(kind, 'a_driller')], '42501')
from t.kinds cross join t.others where actor <> 'a_driller' order by kind, actor;

-- NULL in every argument: an answer, never a crash and never a change.
select t.throws(format('[D-1 c6][c7] %s with every argument NULL, from %s: %s', op, what, array_to_string(states, ' or ')), actor,
  case op when 'delete' then 'select public.office_delete_record(null, null, null)' else 'select public.office_restore_record(null, null)' end,
  variadic states)
from (values ('delete'), ('restore')) o(op)
cross join (values ('a_admin', 'a Super Administrator', array['22023']),
                   ('a_super', 'a Supervisor', array['42501', '22023']),
                   ('anon',    'a signed-out client', array['42501'])) v(actor, what, states)
order by op, actor;
select t.throws(format('[D-1 c6][c7] a Super Administrator of A sending an unknown kind with the id of a record of B is refused (42501 or 22023): %s', op), 'a_admin',
  case op when 'delete' then format('select public.office_delete_record(''nonsense'', %L, ''Logged twice'')', t.id('pipe_record', 'b_driller'))
          else format('select public.office_restore_record(''nonsense'', %L)', t.id('pipe_record', 'b_driller')) end, '42501', '22023')
from (values ('delete'), ('restore')) o(op) order by op;

-- Two refusals of criterion 7 at once: which one is not pinned, the outcome is.
select t.seq(format('[D-1 c7] %s, organization read-only: a Super Administrator sending %s is refused (SS002 or 22023) and nothing changes', kind, what),
  array[null, null, 'a_admin'],
  array['select t.state(''expired'')', t.save('before', kind, 'a_driller'), stmt],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'before'), array['SS002', '22023'])
from t.kinds k cross join lateral (values
  ('a blank reason',             t.del(k.kind, 'a_driller', '   ')),
  ('a reason of 501 characters', t.del(k.kind, 'a_driller', repeat('r', 501))),
  ('an unknown kind',            format('select public.office_delete_record(''nonsense'', %L, ''Logged twice'')', t.id(k.kind, 'a_driller')))) v(what, stmt)
order by kind, what;
select t.seq_throws(format('[D-1 c7] %s, organization read-only: ... and it IS refused (%s)', kind, what),
  array[null, 'a_admin'], array['select t.state(''expired'')', stmt], 'SS002', '22023')
from t.kinds k cross join lateral (values
  ('a blank reason',  t.del(k.kind, 'a_driller', '   ')),
  ('an unknown kind', format('select public.office_delete_record(''nonsense'', %L, ''Logged twice'')', t.id(k.kind, 'a_driller')))) v(what, stmt)
order by kind, what;
select t.seq(format('[D-1 c7][c8] %s, organization read-only: a rig deletion is not restored (SS002 or OD001) and stays exactly as it was', kind),
  array['a_driller', null, null, 'a_admin'],
  array[format('update public.%I set deleted_at = now() where id = %L', tbl, t.id(kind, 'a_driller')),
        'select t.state(''expired'')', t.save('rig', kind, 'a_driller'), t.res(kind, 'a_driller')],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'rig'), array['SS002', 'OD001'])
from t.kinds order by kind;
select t.seq(format('[D-1 c5][c7] %s, organization read-only: deleting a record already deleted from the office changes nothing (left as it is, or SS002)', kind),
  array['a_admin', null, null, 'a_admin2'],
  array[t.del(kind, 'a_driller'), 'select t.state(''expired'')', t.save('first', kind, 'a_driller'), t.del(kind, 'a_driller', 'Again')],
  format('select t.untouched_since(%L, %L, %L)', kind, 'a_driller', 'first'), array['SS002'])
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- 4. The reason: trimmed and counted as the dashboard does
-- ---------------------------------------------------------------------------

-- What String.prototype.trim removes (src/services/officeDelete.test.ts checks
-- this list against the JavaScript engine itself).
create table t.ws (cp int primary key);
insert into t.ws select unnest(array[
  9, 10, 11, 12, 13, 32, 160, 5760,
  8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202,
  8232, 8233, 8239, 8287, 12288, 65279]);
create function t.u(cp int) returns text language sql immutable as $$ select 'U+' || lpad(upper(to_hex(cp)), 4, '0') $$;
create function t.all_ws() returns text language sql stable as $$ select string_agg(chr(cp), '' order by cp) from t.ws $$;
-- The stored reason of the Driller's pipe record, and the one in its audit row.
create function t.reason_is(kind_ text, want text) returns text language sql stable as $$
  select case when j ->> 'delete_reason' is distinct from want then 'delete_reason is ' || coalesce(quote_literal(left(j ->> 'delete_reason', 40)), 'null')
                                                                     || ' (' || coalesce(char_length(j ->> 'delete_reason')::text, '-') || ' characters)'
              when (select count(*) from public.audit_log
                    where action = 'record.office_delete' and target = kind_ || ':' || t.id(kind_, 'a_driller') and details ->> 'reason' = want) <> 1
                then 'the audit row does not carry the same reason'
              else 'true' end
  from t.st(t.tbl(kind_), t.id(kind_, 'a_driller')) j $$;

select t.ok('[D-1 c5] precondition: the list of white space is the 25 code points String.prototype.trim removes',
  $$ select count(*) = 25 from t.ws $$);

select t.throws(format('[D-1 c7] pipe_record: a reason made only of %s is blank: 22023 (the dashboard''s trim() removes it too)', t.u(cp)), 'a_admin',
  t.del('pipe_record', 'a_driller', repeat(chr(cp), 3)), '22023')
from t.ws order by cp;
select t.seq(format('[D-1 c5] pipe_record: %s around a reason is trimmed away, in the row and in the audit row', t.u(cp)),
  array['a_admin'], array[t.del('pipe_record', 'a_driller', chr(cp) || chr(cp) || 'Logged twice' || chr(cp))],
  $$ select t.reason_is('pipe_record', 'Logged twice') $$)
from t.ws order by cp;
select t.throws(format('[D-1 c7] %s: a reason made of every kind of white space at once is blank: 22023', kind), 'a_admin',
  t.del(kind, 'a_driller', t.all_ws() || t.all_ws()), '22023')
from t.kinds order by kind;
select t.seq(format('[D-1 c5] %s: every kind of white space around a reason is trimmed away, and white space INSIDE it is kept as written', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', t.all_ws() || E'first line\n\tsecond' || chr(160) || 'line' || t.all_ws())],
  format('select t.reason_is(%L, %L)', kind, E'first line\n\tsecond' || chr(160) || 'line'))
from t.kinds order by kind;
select t.throws(format('[D-1 c6] %s: a Supervisor sending a reason of tabs and line breaks is told 42501, not 22023', kind), 'a_super',
  t.del(kind, 'a_driller', E'\t\n\r\n\t'), '42501')
from t.kinds order by kind;

-- Characters trim() leaves alone are not white space here either.
select t.seq(format('[D-1 c5] pipe_record: a reason of %s alone is not blank for the dashboard (trim() keeps it), so the function takes it as written', t.u(cp)),
  array['a_admin'], array[t.del('pipe_record', 'a_driller', chr(cp))],
  format($$ select t.reason_is('pipe_record', %L) $$, chr(cp)))
from (values (133), (6158), (8203), (8288)) v(cp) order by cp;

-- 500 characters, not 500 bytes and not 500 UTF-16 units.
select t.seq(format('[D-1 c5] %s: a reason of exactly 500 %s is accepted and stored whole', kind, what),
  array['a_admin'], array[t.del(kind, 'a_driller', pad || repeat(chr(cp), 500) || pad)],
  format('select t.reason_is(%L, %L)', kind, repeat(chr(cp), 500)))
from t.kinds
cross join (values (233, 'two-byte characters (1,000 bytes)'), (128512, 'characters outside the basic plane (2,000 bytes, 1,000 UTF-16 units)')) c(cp, what)
cross join (values (''), (E'\n\t ')) p(pad)
order by kind, cp, pad;
select t.throws(format('[D-1 c7] %s: a reason of 501 %s is refused: 22023', kind, what), 'a_admin',
  t.del(kind, 'a_driller', pad || repeat(chr(cp), 501) || pad), '22023')
from t.kinds
cross join (values (233, 'two-byte characters'), (128512, 'characters outside the basic plane')) c(cp, what)
cross join (values (''), (E'\n\t ')) p(pad)
order by kind, cp, pad;
select t.seq(format('[D-1 c5] %s: 500 characters between tabs and line breaks are accepted (the white space does not count)', kind),
  array['a_admin'], array[t.del(kind, 'a_driller', E'\t\r\n' || repeat('r', 500) || E'\n\n\t')],
  format('select t.reason_is(%L, %L)', kind, repeat('r', 500)))
from t.kinds order by kind;
select t.throws(format('[D-1 c7] %s: 499 characters with a line break in the middle and one more are 501: 22023', kind), 'a_admin',
  t.del(kind, 'a_driller', repeat('r', 250) || E'\n' || repeat('r', 250)), '22023')
from t.kinds order by kind;

-- ---------------------------------------------------------------------------
-- 5. Audit: one row per change, none otherwise, and nobody rewrites it
-- ---------------------------------------------------------------------------

select t.seq(format('[D-1 c9] %s: a refused call writes no audit row (%s)', kind, what),
  actors, stmts, format('select t.all_audits() = %s', n), states)
from t.kinds k cross join lateral (values
  ('a Supervisor''s delete, 42501', array['a_super'], array[t.del(k.kind, 'a_driller')], 0, array['42501']),
  ('a blank reason, 22023', array['a_admin'], array[t.del(k.kind, 'a_driller', '  ')], 0, array['22023']),
  ('an unknown kind, 22023', array['a_admin'],
     array[format('select public.office_delete_record(''nonsense'', %L, ''Logged twice'')', t.id(k.kind, 'a_driller'))], 0, array['22023']),
  ('a read-only organization, SS002', array[null, 'a_admin'], array['select t.state(''expired'')', t.del(k.kind, 'a_driller')], 0, array['SS002']),
  ('a rig deletion, OD001', array['a_driller', 'a_admin'],
     array[format('update public.%I set deleted_at = now() where id = %L', k.tbl, t.id(k.kind, 'a_driller')), t.res(k.kind, 'a_driller')], 0, array['OD001']),
  ('an Administrator without the grant restoring, 42501: the delete''s row stays the only one', array['a_admin', 'a_plain'],
     array[t.del(k.kind, 'a_driller'), t.res(k.kind, 'a_driller')], 1, array['42501'])) v(what, actors, stmts, n, states)
order by kind, what;

select t.seq('[D-1 c9] across two records of each kind, calls that change something and calls that do not: one audit row per change, in order, and no other',
  array['a_admin', 'a_admin2', 'a_admin', 'a_admin2', 'a_admin', 'a_admin2', 'a_admin', 'a_admin'],
  array[t.del('pipe_record', 'a_driller', 'One'),          -- 1
        t.del('pipe_record', 'a_driller', 'ignored'),      --    already deleted
        t.del('drilling_event', 'a_logger', 'Two'),        -- 2
        t.res('pipe_record', 'a_driller'),                 -- 3
        t.res('pipe_record', 'a_driller'),                 --    already live
        t.res('drilling_event', 'a_driller'),              --    never deleted
        t.del('pipe_record', 'a_driller', 'Three'),        -- 4
        t.res('drilling_event', 'a_logger')],              -- 5
  format($$ select (select string_agg(replace(action, 'record.office_', '') || ' ' || split_part(target, ':', 1) || ' '
                                       || case split_part(target, ':', 2) when %L then 'd' when %L then 'l' else '?' end
                                       || ' ' || (details ->> 'reason'), ' > ' order by id)
                    from public.audit_log where action like 'record.office%%')
                   = 'delete pipe_record d One > delete drilling_event l Two > restore pipe_record d One > delete pipe_record d Three > restore drilling_event l Two' $$,
         t.id('pipe_record', 'a_driller'), t.id('drilling_event', 'a_logger')));

-- "So a restore does not erase the fact of the deletion." Nor does anyone else.
select t.seq(format('[D-1 c9][c12] %s cannot %s', who, what),
  array['a_admin', actor], array[t.del('pipe_record', 'a_driller'), stmt],
  format($$ select t.all_audits() = 1
               and (select count(*) from public.audit_log
                    where action = 'record.office_delete' and target = %L and actor_id = %L and details ->> 'reason' = 'Logged twice') = 1 $$,
         'pipe_record:' || t.id('pipe_record', 'a_driller'), t.uid('a_admin')), array['42501'])
from (values ('a_admin', 'the Super Administrator who deleted'), ('a_plain', 'an Administrator of the organization'), ('a_driller', 'the record''s author')) a(actor, who)
cross join lateral (values
  ('delete the audit row of an office deletion', $$delete from public.audit_log where action like 'record.office%'$$),
  ('rewrite the audit row of an office deletion',
     format($$update public.audit_log set details = '{"reason": "It was fine"}', actor_id = %L where action like 'record.office%%'$$, t.uid('a_driller2'))),
  ('write an audit row saying the record was restored',
     format($$insert into public.audit_log (actor_id, org_id, action, target) values (%L, %L, 'record.office_restore', %L)$$,
            t.uid(a.actor), t.a(), 'pipe_record:' || t.id('pipe_record', 'a_driller')))) v(what, stmt)
order by actor, what;

rollback;
select 'done';
