#!/usr/bin/env python3
"""Deleting and restoring an organization under concurrency. Test tooling only.

  company_concurrency.py ROLLBACK_SCRIPT

Task D-2. A check inside one transaction cannot show what two calls at the
same moment do to each other, so this uses real sessions, as
lib/office_concurrency.py does (its docstring explains the method):

  session 1   opens a transaction that holds what session 2 needs, or a write
              that is not committed yet, and leaves it OPEN
  session 2   makes the call under test. It must be SEEN waiting for session 1
              (pg_blocking_pids), or, where that is the point, seen finishing
              without waiting
  session 3   while session 2 waits, commits what changes the answer
  session 1   commits, and session 2 finishes

What is tried:

  criteria 2, 5, 6   two deletes, two restores, a delete against a restore and
                     the reverse: one audit row for each change, none for a
                     call that changed nothing, and no error
  criteria 1, 3      the super level is taken away while the call waits: 42501
                     and nothing changed; someone without it is refused at
                     once, without waiting for (and so without taking) the lock
  criterion 4        a record or a member change IN FLIGHT when the
                     organization is deleted. The criteria give the result
                     while an organization is deleted, not for a write that
                     began before. What holds, and is pinned here:
                       - recording never waits for a deletion, nor the reverse;
                       - a record write the server has accepted is kept: hidden
                         while the organization is deleted, there after a
                         restore. One that is refused gets SS002, which a phone
                         holds. There is no third outcome, so nothing is lost;
                       - a member change that had reached the database before
                         the deletion was committed is carried out, whole, with
                         its audit row, and gives nobody access meanwhile. (The
                         member functions do not look at the access level; the
                         Edge Function asks before it calls them.)
  criterion 8 (c)    the rollback script waits for a delete that is in flight
                     and then refuses. It is always undone here, so a script
                     that does not refuse cannot spoil the database

No sleep decides anything: the only clock is a deadline after which the case
is a failure. What is created is committed, so it is deleted again whatever
happens, and the last line says whether it is gone. Accounts are
cconc-*@db-test.invalid; the organizations are "Company concurrency test ...".

Talks only to the database named by the PG* environment (run.sh has already
refused any host that is not this machine) through psql. Prints one line per
check, `ok<TAB>name` or `FAIL<TAB>name :: detail`, and exits 0; run.sh counts
the lines. Standard library only.
"""

import hashlib
import json
import os
import subprocess
import sys
import time
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from in_flight import Harness, Session, lit  # noqa: E402
from office_concurrency import DEADLINE_SECONDS, first_error, once, signed_in, state_is  # noqa: E402


def uid(label):
    return str(uuid.UUID(hashlib.md5(("drill-db-test:cconc-" + label).encode()).hexdigest()))


ORG, OTHER, HOLE = uid("org"), uid("other"), uid("hole")
PEOPLE = {n: uid(n) for n in ("super1", "super2", "padmin", "admin", "admin2", "driller", "driller2")}
SUPER1, SUPER2, PADMIN, ADMIN, ADMIN2, DRILLER, DRILLER2 = PEOPLE.values()
NAMES = {v: k for k, v in PEOPLE.items()}


def kill(org=ORG, reason="First reason"):
    return "select public.platform_delete_organization(%s, %s);" % (lit(org), lit(reason))


def unkill(org=ORG):
    return "select public.platform_restore_organization(%s);" % lit(org)


def service(sql):
    """The statements of one request of the Edge Function, which calls with the service role."""
    return "set local role service_role; " + sql


LOCK = "select 1 from public.organizations where id = %s for no key update;" % lit(ORG)
NOT_SUPER = "update public.platform_admins set is_super = false where user_id = %s;" % lit(SUPER2)
NOT_PLATFORM = "delete from public.platform_admins where user_id = %s;" % lit(SUPER2)


def cleanup(h):
    h.q(
        "begin;"
        "delete from public.organization_deletions where org_id in ({o}) or deleted_by in ({u});"
        "delete from public.pipe_records where org_id in ({o});"
        "delete from public.boreholes where org_id in ({o});"
        "delete from public.subscriptions where org_id in ({o});"
        "delete from public.memberships where org_id in ({o}) or user_id in ({u});"
        "delete from public.platform_admins where user_id in ({u});"
        "delete from public.audit_log where org_id in ({o}) or actor_id in ({u});"
        "delete from auth.users where id in ({u});"
        "delete from public.organizations where id in ({o});"
        "commit;".format(**ids()))


def ids():
    return {"o": "%s, %s" % (lit(ORG), lit(OTHER)), "u": ", ".join(lit(u) for u in PEOPLE.values())}


def left_behind(h):
    tables = ("organization_deletions where org_id in ({o})", "pipe_records where org_id in ({o})", "boreholes where org_id in ({o})",
              "subscriptions where org_id in ({o})", "memberships where org_id in ({o}) or user_id in ({u})",
              "platform_admins where user_id in ({u})", "audit_log where org_id in ({o}) or actor_id in ({u})",
              "profiles where id in ({u})", "organizations where id in ({o}) or name like 'Company concurrency test%'")
    return h.q("select (select count(*) from auth.users where id in ({u}))".format(**ids())
               + "".join(" + (select count(*) from public.%s)" % t.format(**ids()) for t in tables))


def fixture(h):
    once(h,
         "insert into public.organizations (id, name) values (%s, 'Company concurrency test A'), (%s, 'Company concurrency test B');" % (lit(ORG), lit(OTHER))
         + "insert into public.subscriptions (org_id, plan_id, status) values (%s, 'standard', 'active'), (%s, 'standard', 'active')"
           " on conflict (org_id) do update set status = 'active', ends_at = null;" % (lit(ORG), lit(OTHER))
         + "insert into auth.users (id, email) values %s;" % ", ".join(
             "(%s, %s)" % (lit(u), lit("cconc-%s@db-test.invalid" % n)) for n, u in PEOPLE.items())
         # Whatever the accounts were given on creation is replaced by what each case sets.
         + "delete from public.memberships where user_id in (%(u)s);" % ids()
         + "insert into public.boreholes (id, name, created_by, recorded_at, org_id) values (%s, 'concurrency hole', %s, now(), %s);"
         % (lit(HOLE), lit(DRILLER), lit(ORG)))


def pipe(rid, text="as drilled"):
    """A phone's insert of one pipe record."""
    return ("insert into public.pipe_records (id, borehole_id, created_by, recorded_at, org_id, formation, pipe_number, start_depth, end_depth)"
            " values (%s, %s, %s, now(), %s, %s, 1, 0, 6)" % (lit(rid), lit(HOLE), lit(DRILLER), lit(ORG), lit(text)))


class Case:
    """The two organizations as every case finds them, and up to three sessions around them."""

    def __init__(self, h, n, deleted):
        self.h, self.n, self.waited = h, n, False
        self.rid, self.new = uid("record-%d" % n), uid("new-%d" % n)
        people = ((ADMIN, "Administrator"), (ADMIN2, "Administrator"), (DRILLER, "Driller"), (DRILLER2, "Driller"))
        once(h,
             "delete from public.organization_deletions where org_id in (%(o)s);"
             "delete from public.platform_admins where user_id in (%(u)s);"
             "delete from public.memberships where org_id in (%(o)s);" % ids()
             + "insert into public.platform_admins (user_id, is_super) values (%s, true), (%s, true), (%s, false);" % (lit(SUPER1), lit(SUPER2), lit(PADMIN))
             + "insert into public.memberships (org_id, user_id, role, status) values %s;" % ", ".join(
                 "(%s, %s, %s, 'active')" % (lit(ORG), lit(u), lit(r)) for u, r in people)
             + pipe(self.rid) + ";"
             + signed_in(PADMIN, "select public.platform_set_super_admin(%s, %s, true);" % (lit(ORG), lit(ADMIN)))
             + (signed_in(SUPER1, kill(reason="Before")) if deleted else ""))
        self.audit_from = int(h.q("select coalesce(max(id), 0) from public.audit_log"))
        if self.access() != ("none" if deleted else "full"):
            raise RuntimeError("the organization of the case is not what the case needs")

    def access(self, org=ORG):
        return self.h.q("select public.org_access(%s)" % lit(org))

    def blocked_by(self, app, pid):
        return pid in self.h.q(
            "select coalesce(string_agg(distinct x.b::text, ','), '') from pg_stat_activity a "
            "cross join lateral unnest(pg_blocking_pids(a.pid)) as x(b) where a.application_name = %s" % lit(app)).split(",")

    def run(self, hold, call, during=None, must_wait=True, end="commit", before_commit=None, hold_end="commit"):
        """Session 1 runs `hold` and stays open; session 2 makes `call` and finishes with `end`; session 3 commits
        `during` while it waits; session 1 ends with `hold_end`. Returns the SQLSTATE of the call ('00000' when it
        finished). With must_wait False the call must finish while session 1 is still open, and before_commit()
        is called then. Raises when the sessions did not meet as described: then the case shows nothing."""
        app = "drill-fly-company-2-%d" % self.n
        s1, s2 = Session(self.h, "company-1-%d" % self.n), None
        try:
            state = s1.run("begin;\n" + hold)
            s1.open = True
            if state != "idle in transaction":
                raise RuntimeError("session 1 could not do its part (%s)" % state)
            s2 = subprocess.Popen(
                ["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", self.h.db],
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, env=dict(os.environ, PGAPPNAME=app))
            s2.stdin.write("begin;\n" + call + "\n" + end + ";\n")
            s2.stdin.close()
            s2.stdin = None
            limit = time.monotonic() + DEADLINE_SECONDS
            while s2.poll() is None and not self.waited:
                self.waited = self.blocked_by(app, s1.pid)
                if time.monotonic() > limit:
                    raise RuntimeError("the call neither finished nor waited for session 1")
                if not self.waited:
                    time.sleep(0.01)
            if must_wait:
                if not self.waited:
                    raise RuntimeError("the call finished without waiting for session 1 (%s %s)"
                                       % (first_error(s2.stderr.read()) if s2.returncode else ("00000", "")))
                if during is not None:
                    once(self.h, during)
                    if s2.poll() is not None or not self.blocked_by(app, s1.pid):
                        raise RuntimeError("the call was no longer waiting once session 3 had committed")
            elif self.waited:
                raise RuntimeError("the call waited for session 1")
            elif before_commit is not None:
                before_commit()
            s1.run(hold_end + ";")
            s1.open = False
            _, err = s2.communicate(timeout=DEADLINE_SECONDS)
            if s2.returncode == 0:
                return "00000"
            self.message = first_error(err)[1]
            return first_error(err)[0]
        finally:
            if s2 is not None and s2.poll() is None:
                s2.kill()
            if s1.open:
                try:
                    s1.run("rollback;")
                except Exception:
                    pass
            s1.close()

    # Verdicts: a list of what is wrong, empty when nothing is.
    def deletion_is(self, by=None, reason=None, org=ORG):
        got = json.loads(self.h.q("select coalesce((select to_jsonb(d) from public.organization_deletions d where org_id = %s), 'null')" % lit(org)))
        want = got is None if by is None else got is not None and (got["deleted_by"], got["reason"]) == (by, reason)
        access = self.access(org)
        out = [] if want else ["the deletion is %s" % ("by %s: %s" % (NAMES.get(got["deleted_by"]), got["reason"]) if got else "not there")]
        return out + ([] if access == ("full" if by is None else "none") else ["org_access() is " + access])

    def audit_is(self, *want):
        """want: (action, actor) of each row of delete and restore since the case began, in order."""
        got = [(a["action"].replace("org.", ""), a["actor_id"]) for a in json.loads(self.h.q(
            "select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]') from public.audit_log a "
            "where a.id > %d and a.action in ('org.delete', 'org.restore')" % self.audit_from))]
        return [] if got == list(want) else ["audit rows: " + (", ".join("%s by %s" % (a, NAMES.get(u, u)) for a, u in got) or "none")]

    def as_user(self, user, sql):
        """One value, read as a signed-in user."""
        return self.h.q("begin; %s rollback;" % signed_in(user, sql)).splitlines()[-1]

    def seen(self, user, rid):
        return self.as_user(user, "select count(*) from public.pipe_records where id = %s;" % lit(rid)) == "1"

    def formation(self, rid):
        return self.h.q("select coalesce((select formation from public.pipe_records where id = %s), 'no such row')" % lit(rid))

    def restored(self):
        once(self.h, signed_in(SUPER1, unkill()))


def two_deletes(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill(reason="The first")), signed_in(SUPER2, kill(reason="The second")))
    return state_is(got, "00000") + c.deletion_is(SUPER1, "The first") + c.audit_is(("delete", SUPER1))


def first_delete_undone(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill(reason="The first")), signed_in(SUPER2, kill(reason="The second")), hold_end="rollback")
    return state_is(got, "00000") + c.deletion_is(SUPER2, "The second") + c.audit_is(("delete", SUPER2))


def two_restores(h, n):
    c = Case(h, n, deleted=True)
    got = c.run(signed_in(SUPER1, unkill()), signed_in(SUPER2, unkill()))
    return state_is(got, "00000") + c.deletion_is() + c.audit_is(("restore", SUPER1))


def delete_after_restore(h, n):
    c = Case(h, n, deleted=True)
    got = c.run(signed_in(SUPER1, unkill()), signed_in(SUPER2, kill(reason="Again")))
    return state_is(got, "00000") + c.deletion_is(SUPER2, "Again") + c.audit_is(("restore", SUPER1), ("delete", SUPER2))


def restore_after_delete(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill()), signed_in(SUPER2, unkill()))
    return state_is(got, "00000") + c.deletion_is() + c.audit_is(("delete", SUPER1), ("restore", SUPER2))


def two_organizations(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill()), signed_in(SUPER2, kill(OTHER, "Other reason")), must_wait=False)
    return (state_is(got, "00000") + c.deletion_is(SUPER1, "First reason") + c.deletion_is(SUPER2, "Other reason", OTHER)
            + c.audit_is(("delete", SUPER1), ("delete", SUPER2)))


def call_of(fn):
    return signed_in(SUPER2, kill(reason="Too late") if fn == "delete" else unkill())


def ended_while_waiting(fn, sql):
    def go(h, n):
        c = Case(h, n, deleted=fn == "restore")
        got = c.run(LOCK, call_of(fn), sql)
        return state_is(got, "42501") + (c.deletion_is(SUPER1, "Before") if fn == "restore" else c.deletion_is()) + c.audit_is()
    return go


def nothing_changed(fn):
    def go(h, n):
        c = Case(h, n, deleted=fn == "restore")
        got = c.run(LOCK, call_of(fn))
        return state_is(got, "00000") + (c.deletion_is() if fn == "restore" else c.deletion_is(SUPER2, "Too late")) + c.audit_is((fn, SUPER2))
    return go


def refused_at_once(fn, caller):
    def go(h, n):
        c = Case(h, n, deleted=fn == "restore")
        got = c.run(LOCK, signed_in(caller, kill() if fn == "delete" else unkill()), must_wait=False)
        return state_is(got, "42501") + (c.deletion_is(SUPER1, "Before") if fn == "restore" else c.deletion_is()) + c.audit_is()
    return go


def gone(fn):
    def go(h, n):
        c = Case(h, n, deleted=False)
        org = uid("gone-%d" % n)
        once(h, "insert into public.organizations (id, name) values (%s, 'Company concurrency test gone');" % lit(org)
             + "delete from public.subscriptions where org_id = %s;" % lit(org))
        got = c.run("delete from public.organizations where id = %s;" % lit(org), signed_in(SUPER2, kill(org) if fn == "delete" else unkill(org)))
        return state_is(got, "22023") + c.audit_is()
    return go


def kept(c, rid, text):
    """A record write the server accepted: stored, hidden while the organization is deleted, back after a restore."""
    bad = [] if c.formation(rid) == text else ["the accepted record is %s in the database" % c.formation(rid)]
    bad += ["its author reads it while the organization is deleted"] if c.seen(DRILLER, rid) else []
    c.restored()
    return bad + ([] if c.seen(DRILLER, rid) and c.formation(rid) == text else ["after the restore its author does not read it"])


def upload_in_flight(h, n):
    c, after = Case(h, n, deleted=False), []
    got = c.run(signed_in(DRILLER, pipe(c.new) + ";"), signed_in(SUPER1, kill()), must_wait=False,
                before_commit=lambda: after.extend(c.deletion_is(SUPER1, "First reason")))
    return state_is(got, "00000") + after + c.audit_is(("delete", SUPER1)) + kept(c, c.new, "as drilled")


def upload_during_deletion(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill()), signed_in(DRILLER, pipe(c.new) + ";"), must_wait=False)
    return state_is(got, "00000") + c.deletion_is(SUPER1, "First reason") + kept(c, c.new, "as drilled")


def write_waits(sql, hold="select 1 from public.pipe_records where id = {rid} for update;", during=None, caller=DRILLER):
    """A write that began before the deletion and waits for its row while the deletion is committed."""
    def go(h, n):
        c = Case(h, n, deleted=False)
        got = c.run(hold.format(rid=lit(c.rid)), signed_in(caller, sql(c)), during or signed_in(SUPER1, kill()))
        bad = state_is(got, "SS002") + c.deletion_is(SUPER1, "First reason") + c.audit_is(("delete", SUPER1))
        if c.formation(c.rid) != "as drilled":
            bad.append("the refused write changed the record: " + c.formation(c.rid))
        if h.q("select deleted_at is null and deleted_by is null from public.pipe_records where id = %s" % lit(c.rid)) != "t":
            bad.append("the record is marked deleted")
        return bad
    return go


def write_waits_for_restore(h, n):
    c = Case(h, n, deleted=True)
    got = c.run(signed_in(SUPER2, unkill()), signed_in(DRILLER, pipe(c.new) + ";"), must_wait=False)
    bad = state_is(got, "SS002") + (["the refused record is stored"] if c.formation(c.new) != "no such row" else [])
    once(h, signed_in(DRILLER, pipe(c.new) + ";"))   # what the phone does next
    return bad + c.deletion_is() + ([] if c.seen(DRILLER, c.new) else ["sent again after the restore, it is not there"])


def member(c, user):
    return c.h.q("select coalesce((select role || '/' || status from public.memberships where org_id = %s and user_id = %s), 'no member')" % (lit(ORG), lit(user)))


# What the Edge Function calls, and what the membership must be then.
MEMBER_CHANGES = {
    "the deactivation of a member": ("select public.saas_set_member_status({o}, {m}, 'deactivated', {a});", "Driller/deactivated", "member.status"),
    "a change of role": ("select public.saas_set_member_role({o}, {m}, 'Administrator', {a});", "Administrator/active", "member.role"),
    "the removal of a member": ("select public.saas_remove_member({o}, {m}, {a});", "no member", "member.remove"),
}


def member_change(what, deletion_first):
    sql, want, _ = MEMBER_CHANGES[what]
    change = service(sql.format(o=lit(ORG), m=lit(DRILLER2), a=lit(ADMIN)))

    def go(h, n):
        c = Case(h, n, deleted=False)
        delete = signed_in(SUPER1, kill())
        got = c.run(delete, change) if deletion_first else c.run(change, delete)
        bad = state_is(got, "00000") + c.deletion_is(SUPER1, "First reason") + c.audit_is(("delete", SUPER1))
        rows = h.q("select count(*) from public.audit_log where id > %d and org_id = %s and action like 'member.%%' and target = %s and actor_id = %s"
                   % (c.audit_from, lit(ORG), lit(DRILLER2), lit(ADMIN)))
        if (member(c, DRILLER2), rows) != (want, "1"):
            bad.append("the member is %s with %s audit row(s), expected %s with one" % (member(c, DRILLER2), rows, want))
        if c.as_user(DRILLER2, "select (select count(*) from public.boreholes) + (select count(*) from public.pipe_records);") != "0":
            bad.append("the member reads records of the deleted organization")
        c.restored()
        return bad + ([] if member(c, DRILLER2) == want else ["after the restore the member is " + member(c, DRILLER2)])
    return go


def reactivated(h, n):
    c = Case(h, n, deleted=False)
    got = c.run(signed_in(SUPER1, kill()), signed_in(PADMIN, "select public.platform_update_subscription(%s, 'reactivate', '{}');" % lit(ORG)), must_wait=False)
    return state_is(got, "00000") + c.deletion_is(SUPER1, "First reason")


def rollback_waits(script):
    def go(h, n):
        c = Case(h, n, deleted=False)
        with open(script, encoding="utf-8") as f:
            got = c.run(signed_in(SUPER1, kill()), f.read(), end="rollback")
        bad = [] if got == "P0001" and "deleted" in c.message else ["the script ended with %s" % ("no error" if got == "00000" else got + " " + c.message)]
        return bad + c.deletion_is(SUPER1, "First reason") + c.audit_is(("delete", SUPER1))
    return go


def cases(script):
    """(name, function) of every case, in order."""
    out = [
        ("[D-2 c2][c6] two super platform administrators delete an organization at the same moment: the first one's name and reason stay, one audit row, and the second gets no error", two_deletes),
        ("[D-2 c2][c6] ... and when the first deletion is not committed after all, the second is carried out, under its own name and reason", first_delete_undone),
        ("[D-2 c5][c6] two super platform administrators restore an organization at the same moment: it is restored, one audit row, and the second gets no error", two_restores),
        ("[D-2 c2][c6] a delete that waits for a restore deletes anew: by the second person, with the second reason, one audit row each", delete_after_restore),
        ("[D-2 c5][c6] a restore that waits for a delete undoes it, one audit row each", restore_after_delete),
        ("[D-2 c2] deleting one organization does not wait for the deletion of another", two_organizations),
    ]
    for fn in ("delete", "restore"):
        for what, sql in (("their super level is taken away", NOT_SUPER), ("they stop being a platform administrator", NOT_PLATFORM)):
            out.append(("[D-2 c1][c3] the %s of a super platform administrator waits and meanwhile %s: 42501, nothing changed, no audit row" % (fn, what), ended_while_waiting(fn, sql)))
        out.append(("[D-2 c1][c3] ... and when nothing changes meanwhile, the %s is carried out, with one audit row" % fn, nothing_changed(fn)))
        for what, who in (("a platform administrator without the super level", PADMIN), ("the organization's Administrator", ADMIN)):
            out.append(("[D-2 c3] the %s by %s is refused with 42501 at once, while another session holds the organization: it does not wait" % (fn, what), refused_at_once(fn, who)))
        out.append(("[D-2 c3] the %s of an organization that disappears while the call waits: 22023, as for one that does not exist, and no audit row" % fn, gone(fn)))
    update = "update public.pipe_records set formation = 'late' where id = %s;"
    out += [
        ("[D-2 c4] a record whose upload is in flight when the organization is deleted: the deletion does not wait for it and locks out at once; the accepted record is kept, hidden, and is back after a restore", upload_in_flight),
        ("[D-2 c4] a record uploaded while a deletion is not committed yet: the upload does not wait and is accepted; it is kept, hidden, and is back after a restore", upload_during_deletion),
        ("[D-2 c4] a change by the author that waits for its record while the organization is deleted: SS002, so a phone holds it, and the record is as it was",
         write_waits(lambda c: update % lit(c.rid))),
        ("[D-2 c4] ... the same for a phone sending the record again (an upsert)",
         write_waits(lambda c: pipe(c.rid, "late") + " on conflict (id) do update set formation = excluded.formation;")),
        ("[D-2 c4] ... and for the author's own soft delete",
         write_waits(lambda c: "update public.pipe_records set deleted_at = now() where id = %s;" % lit(c.rid))),
        ("[D-2 c4] ... and for an office delete by the organization's Super Administrator (D-1)",
         write_waits(lambda c: "select public.office_delete_record('pipe_record', %s, 'Logged twice');" % lit(c.rid), caller=ADMIN)),
        ("[D-2 c4][c5] a record uploaded while a restore is not committed yet: SS002 without waiting, and accepted when the phone sends it again", write_waits_for_restore),
        ("[D-2 c4] a subscription reactivated while the deletion is not committed yet: carried out without waiting, and the access is none all the same", reactivated),
    ]
    for what in MEMBER_CHANGES:
        out += [
            ("[D-2 c4] %s in flight when the organization is deleted: the deletion waits for it, then both stand, the change with its audit row, and the member reads nothing" % what, member_change(what, False)),
            ("[D-2 c4] %s that reaches the database while the deletion is being committed: it waits, is carried out, with its audit row, and the member reads nothing" % what, member_change(what, True)),
        ]
    out.append(("[D-2 c8] the rollback script waits for a deletion that is in flight and then refuses: the organization stays deleted", rollback_waits(script)))
    return out


def main(argv):
    if len(argv) != 2:
        sys.stderr.write(__doc__)
        return 2
    out = []

    def line(ok, name, detail=""):
        out.append("%s\t%s%s" % ("ok" if ok else "FAIL", name, "" if ok or not detail else " :: " + " ".join(detail.split())[:400]))

    db = os.environ.get("PGDATABASE") or ""
    if not db:
        db = subprocess.run(["psql", "-X", "-q", "-At", "-c", "select current_database()"],
                            capture_output=True, text=True).stdout.strip()
    h = Harness(db)

    broken = None
    try:
        cleanup(h)   # of an earlier run that was killed
        fixture(h)
    except Exception as exc:
        broken = str(exc) or type(exc).__name__
    line(broken is None, "[harness] company concurrency: two organizations, their members and three platform administrators are there", broken or "")
    todo = cases(argv[1])
    for n, (name, go) in enumerate(todo, start=1):
        if broken is not None:
            line(False, name, "not checked, the fixture did not load")
            continue
        try:
            bad = go(h, n)
            line(not bad, name, "; ".join(bad))
        except Exception as exc:   # the sessions did not meet, or the tool itself: the case shows nothing
            line(False, name, "not checked: " + (str(exc) or type(exc).__name__))
    try:
        cleanup(h)
        left = left_behind(h)
        line(left == "0", "[harness] company concurrency: afterwards nothing of the test is left in the database", "%s row(s) left behind" % left)
    except Exception as exc:
        line(False, "[harness] company concurrency: afterwards nothing of the test is left in the database", "the cleanup failed: " + str(exc))

    print("\n".join(out))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
