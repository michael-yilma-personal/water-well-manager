#!/usr/bin/env python3
"""Office delete and restore under concurrency. Test tooling only.

  office_concurrency.py

Task D-1, criterion 8, as extended for RF-274: "For both functions the grant
and the access level are those at the moment the record is changed, not only
when the call began." A check inside one transaction cannot show this: the
call has to wait for another session while a third one commits. So this uses
real sessions, as lib/members_concurrency.py does:

  fixture     an organization with two Super Administrators, an Administrator
              without the grant and a Driller, and a fresh record of the
              Driller's for every case (committed: every session must see it)
  session 1   opens a transaction that holds the record's row, and leaves it
              OPEN: a plain row lock, or the author's own write as a phone
              sends it, or another office call
  session 2   calls office_delete_record or office_restore_record as a
              signed-in user. It must be SEEN waiting for session 1
              (PostgreSQL names the session it waits for: pg_blocking_pids)
  session 3   while session 2 waits, commits what ends the caller's right:
              the platform administrator takes the grant, the caller is
              deactivated or demoted, or the subscription ends. Session 2
              must still be waiting after that
  session 1   commits, and session 2 finishes

Expected of session 2: 42501 when the grant is gone, SS002 when the access is
(criteria 6 and 7), the record as it was and no audit row. And with the same
sessions:

  control     nothing changes during the wait: the call is carried out, with
              one audit row, and the author's write that was in flight is kept
  refused at once
              a caller without the grant is refused (42501) while session 1
              still holds the row, that is, without waiting for it: "this
              check comes before every other" (criterion 6)
  gone        the row disappears during the wait (nobody can do that through
              the API): 42501, as for any id that names no record
  two at once (criteria 5, 8, 9) two deletes, two restores, a restore against
              a restore-and-delete-again, a rig deletion against an office
              delete: one audit row per change, and it says what was undone

No sleep decides anything: the only clock is a deadline after which the case
is a failure. Every case stands alone, so one that breaks does not hide the
next. What is created is committed, so it is deleted again whatever happens,
and the last line says whether it is gone. Accounts are
oconc-*@db-test.invalid; the organization is "Office concurrency test".

Talks only to the database named by the PG* environment (run.sh has already
refused any host that is not this machine) through psql. Prints one line per
check, `ok<TAB>name` or `FAIL<TAB>name :: detail`, and exits 0; run.sh counts
the lines (LINES). Standard library only.
"""

import hashlib
import json
import os
import re
import subprocess
import sys
import time
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from in_flight import Harness, Session, lit  # noqa: E402

DEADLINE_SECONDS = 60
LINES = 54
KINDS = {"pipe_record": ("pipe_records", "formation", "a pipe record"),
         "drilling_event": ("drilling_events", "title", "an event")}
REASON = "Logged twice"


def uid(label):
    return str(uuid.UUID(hashlib.md5(("drill-db-test:oconc-" + label).encode()).hexdigest()))


ORG, HOLE = uid("org"), uid("hole")
BOSS, BOSS2, PLAIN, DRILLER, PADMIN = (uid(x) for x in ("boss", "boss2", "plain", "driller", "padmin"))
PEOPLE = {"boss": BOSS, "boss2": BOSS2, "plain": PLAIN, "driller": DRILLER, "padmin": PADMIN}


def signed_in(user, sql):
    """The statements of one request of a signed-in user, without begin and commit."""
    claims = json.dumps({"sub": user, "role": "authenticated"})
    return "set local role authenticated; select set_config('request.jwt.claims', %s, true); %s" % (lit(claims), sql)


def office(fn, kind, rid, reason=REASON):
    if fn == "delete":
        return "select public.office_delete_record(%s, %s, %s);" % (lit(kind), lit(rid), lit(reason))
    return "select public.office_restore_record(%s, %s);" % (lit(kind), lit(rid))


def first_error(text):
    for line in text.splitlines():
        m = re.search(r"(?:ERROR|FATAL):\s+([0-9A-Z]{5}):\s+(.*)$", line)
        if m:
            return m.group(1), m.group(2).strip()
    return "?????", text.strip()[:200]


def once(h, sql):
    """Commit sql in a session of its own. A statement that hangs is an error, not a hang."""
    out = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", h.db,
                          "-c", "begin; " + sql + " commit;"],
                         capture_output=True, text=True, timeout=DEADLINE_SECONDS)
    if out.returncode != 0:
        raise RuntimeError("a step of the case failed: %s %s" % first_error(out.stderr))


# What session 3 commits, what session 2 must then get, and how to say it.
CAUSES = {
    "revoked": (signed_in(PADMIN, "select public.platform_set_super_admin(%s, %s, false);" % (lit(ORG), lit(BOSS))),
                "42501", "the platform administrator takes the caller's grant away"),
    "deactivated": ("set local role service_role; select public.saas_set_member_status(%s, %s, 'deactivated', %s);"
                    % (lit(ORG), lit(BOSS), lit(BOSS2)), "42501", "the caller is deactivated"),
    "demoted": ("set local role service_role; select public.saas_set_member_role(%s, %s, 'Supervisor', %s);"
                % (lit(ORG), lit(BOSS), lit(BOSS2)), "42501", "the caller is made a Supervisor"),
    "expired": ("update public.subscriptions set ends_at = now() - interval '30 days' where org_id = %s;" % lit(ORG),
                "SS002", "the subscription runs out (access read_only)"),
    "suspended": ("update public.subscriptions set status = 'suspended' where org_id = %s;" % lit(ORG),
                  "SS002", "the organization is suspended (access none)"),
}
# The right is not merely the caller's word: what the database says of it.
ENDED = {
    "42501": "select not exists (select 1 from public.super_admins where org_id = %s and user_id = %s)" % (lit(ORG), lit(BOSS)),
    "SS002": "select public.org_access(%s) <> 'full'" % lit(ORG),
}


def cleanup(h):
    h.q(
        "begin;"
        "delete from public.pipe_records where org_id = {o};"
        "delete from public.drilling_events where org_id = {o};"
        "delete from public.boreholes where org_id = {o};"
        "delete from public.subscriptions where org_id = {o};"
        "delete from public.memberships where org_id = {o} or user_id in ({u});"
        "delete from public.platform_admins where user_id in ({u});"
        "delete from public.audit_log where org_id = {o} or actor_id in ({u});"
        "delete from auth.users where id in ({u});"
        "delete from public.organizations where id = {o};"
        "commit;".format(o=lit(ORG), u=", ".join(lit(u) for u in PEOPLE.values())))


def left_behind(h):
    ids = ", ".join(lit(u) for u in PEOPLE.values())
    return h.q(
        "select (select count(*) from public.organizations where id = {o}) + (select count(*) from auth.users where id in ({u}))"
        " + (select count(*) from public.profiles where id in ({u})) + (select count(*) from public.platform_admins where user_id in ({u}))"
        " + (select count(*) from public.memberships where org_id = {o} or user_id in ({u}))"
        " + (select count(*) from public.super_admins where org_id = {o} or user_id in ({u}))"
        " + (select count(*) from public.boreholes where org_id = {o}) + (select count(*) from public.pipe_records where org_id = {o})"
        " + (select count(*) from public.drilling_events where org_id = {o})"
        " + (select count(*) from public.audit_log where org_id = {o} or actor_id in ({u}))".format(o=lit(ORG), u=ids))


def fixture(h):
    people = list(PEOPLE.items())
    once(h,
         "insert into public.organizations (id, name) values (%s, 'Office concurrency test');" % lit(ORG)
         + "insert into public.subscriptions (org_id, plan_id, status, max_users_override) values (%s, 'standard', 'active', null)"
           " on conflict (org_id) do update set plan_id = 'standard', status = 'active', ends_at = null;" % lit(ORG)
         + "insert into auth.users (id, email) values %s;" % ", ".join(
             "(%s, %s)" % (lit(u), lit("oconc-%s@db-test.invalid" % n)) for n, u in people)
         # Whatever the accounts were given on creation is replaced by exactly this.
         + "delete from public.memberships where user_id in (%s);" % ", ".join(lit(u) for _, u in people)
         + "insert into public.platform_admins (user_id) values (%s);" % lit(PADMIN)
         + "insert into public.memberships (org_id, user_id, role, status) values %s;" % ", ".join(
             "(%s, %s, %s, 'active')" % (lit(ORG), lit(u), lit(r)) for u, r in
             ((BOSS, "Administrator"), (BOSS2, "Administrator"), (PLAIN, "Administrator"), (DRILLER, "Driller")))
         + "insert into public.boreholes (id, name, created_by, recorded_at, org_id) values (%s, 'concurrency hole', %s, now(), %s);"
         % (lit(HOLE), lit(DRILLER), lit(ORG)))


class Case:
    """One record and up to three sessions around it."""

    def __init__(self, h, n, kind, deleted):
        self.h, self.n, self.kind = h, n, kind
        self.tbl, self.col, _ = KINDS[kind]
        self.rid = uid("record-%d" % n)
        self.waited = False
        # Everybody has their right again, whatever the case before took. One
        # transaction: the owner's part first, then each signed-in user's.
        depth = ", pipe_number, start_depth, end_depth" if kind == "pipe_record" else ""
        once(h,
             "update public.subscriptions set status = 'active', ends_at = null, grace_days = 7 where org_id = %s;" % lit(ORG)
             + "update public.memberships set role = 'Administrator', status = 'active' where org_id = %s and user_id in (%s, %s);"
             % (lit(ORG), lit(BOSS), lit(BOSS2))
             + "insert into public.%s (id, borehole_id, created_by, recorded_at, org_id, %s%s) values (%s, %s, %s, now(), %s, 'as drilled'%s);"
             % (self.tbl, self.col, depth, lit(self.rid), lit(HOLE), lit(DRILLER), lit(ORG), ", 1, 0, 6" if depth else "")
             + signed_in(PADMIN, "".join(
                 "select public.platform_set_super_admin(%s, %s, true);" % (lit(ORG), lit(u)) for u in (BOSS, BOSS2)))
             + (signed_in(BOSS2, office("delete", kind, self.rid, "First reason")) if deleted else ""))
        self.before, self.audit_from = self.row(), int(h.q("select coalesce(max(id), 0) from public.audit_log"))
        if self.before is None or (self.before["delete_reason"] is not None) != deleted:
            raise RuntimeError("the record of the case is not what the case needs")

    def row(self):
        got = self.h.q("set timezone = 'UTC'; select to_jsonb(r) from public.%s r where id = %s" % (self.tbl, lit(self.rid)))
        return json.loads(got) if got else None

    def audits(self):
        """The office audit rows written since the case began, oldest first."""
        return json.loads(self.h.q(
            "select coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]') from public.audit_log a "
            "where a.id > %d and a.action like 'record.office%%'" % self.audit_from))

    def blocked_by(self, app, pid):
        return pid in self.h.q(
            "select coalesce(string_agg(distinct x.b::text, ','), '') from pg_stat_activity a "
            "cross join lateral unnest(pg_blocking_pids(a.pid)) as x(b) where a.application_name = %s" % lit(app)).split(",")

    def run(self, hold, caller, call, during=None, ended=None, must_wait=True):
        """Hold the row with `hold` (session 1), make the call (session 2), commit `during` (session 3) while it
        waits, let go. Returns the SQLSTATE of the call ('00000' when it committed). Raises when the sessions did
        not meet as described: then the case shows nothing."""
        app = "drill-fly-office-2-%d" % self.n
        s1, s2 = Session(self.h, "office-1-%d" % self.n), None
        try:
            state = s1.run("begin;\n" + hold)
            s1.open = True
            if state != "idle in transaction":
                raise RuntimeError("session 1 could not take the row (%s)" % state)
            s2 = subprocess.Popen(
                ["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-d", self.h.db,
                 "-c", "begin; " + signed_in(caller, call) + " commit;"],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True, env=dict(os.environ, PGAPPNAME=app))
            end = time.monotonic() + DEADLINE_SECONDS
            while s2.poll() is None and not self.waited:
                self.waited = self.blocked_by(app, s1.pid)
                if time.monotonic() > end:
                    raise RuntimeError("the call neither finished nor waited for session 1")
                if not self.waited:
                    time.sleep(0.01)
            if must_wait:
                if not self.waited:
                    raise RuntimeError("the call finished without waiting for session 1 (%s %s)"
                                       % (first_error(s2.stderr.read()) if s2.returncode else ("00000", "")))
                if during is not None:
                    once(self.h, during)
                    if ended is not None and self.h.q(ended) != "t":
                        raise RuntimeError("session 3 did not end the caller's right")
                    if s2.poll() is not None or not self.blocked_by(app, s1.pid):
                        raise RuntimeError("the call was no longer waiting once session 3 had committed")
            elif self.waited:
                raise RuntimeError("the call waited for the session that holds the row")
            s1.run("commit;")
            s1.open = False
            _, err = s2.communicate(timeout=DEADLINE_SECONDS)
            if s2.returncode == 0:
                return "00000"
            state, msg = first_error(err)
            # Not a refusal by the function: the call itself is broken.
            return state if not msg.startswith("permission denied for") else "%s (%s)" % (state, msg)
        finally:
            if s2 is not None and s2.poll() is None:
                s2.kill()
            if s1.open:
                try:
                    s1.run("rollback;")
                except Exception:
                    pass
            s1.close()

    # What session 1 does to hold the row.
    def lock(self):
        return "select 1 from public.%s where id = %s for update;" % (self.tbl, lit(self.rid))

    def author_writes(self):
        return signed_in(DRILLER, "update public.%s set %s = 'in flight' where id = %s;" % (self.tbl, self.col, lit(self.rid)))

    # Verdicts: a list of what is wrong, empty when nothing is.
    def deletion_is(self, by, reason):
        j = self.row()
        if j is None:
            return ["the row is gone"]
        if by is None:
            want = j["deleted_at"] is None and j["deleted_by"] is None and j["delete_reason"] is None
        else:
            want = j["deleted_at"] is not None and j["deleted_by"] == by and j["delete_reason"] == reason
        return [] if want else ["deleted_at %s, deleted_by %s, delete_reason %s" % (j["deleted_at"], j["deleted_by"], j["delete_reason"])]

    def same_but(self, *columns):
        """The row as it was before the case, `columns` (and modified_at when there are any) aside."""
        j = self.row() or {}
        skip = set(columns) | ({"modified_at"} if columns else set())
        diff = sorted(k for k in set(j) | set(self.before) if k not in skip and j.get(k) != self.before.get(k))
        return ["changed: " + ", ".join(diff)] if diff else []

    def audit_is(self, *want):
        """want: (action, actor, reason) of each row, in order; all of them about this record."""
        got = [(a["action"].replace("record.office_", ""), a["actor_id"], (a["details"] or {}).get("reason")) for a in self.audits()]
        wrong = [a["target"] for a in self.audits() if a["target"] != "%s:%s" % (self.kind, self.rid) or a["org_id"] != ORG]
        out = [] if got == list(want) else ["audit rows: %s" % (", ".join("%s by %s (%s)" % g for g in got) or "none")]
        return out + (["an audit row about something else: " + wrong[0]] if wrong else [])


DELETION = ("deleted_at", "deleted_by", "delete_reason")
EDITED = ("edited_by", "edited_at")


def state_is(got, want):
    return [] if got == want else ["the call ended with %s, expected %s" % (got, want)]


def ended_case(fn, hold, cause):
    sql, want, _ = CAUSES[cause]

    def go(h, n, kind):
        c = Case(h, n, kind, deleted=fn == "restore")
        got = c.run(c.lock() if hold == "lock" else c.author_writes(), BOSS, office(fn, kind, c.rid), sql, ENDED[want])
        # Under a plain lock nothing at all may have been written; the
        # author's own write, which was first, is kept.
        bad = c.same_but() if hold == "lock" else c.same_but(c.col, *EDITED)
        if hold == "write" and (c.row() or {}).get(c.col) != "in flight":
            bad.append("the author's write is lost")
        return state_is(got, want) + bad + c.audit_is()
    return go


def control_case(fn, hold):
    def go(h, n, kind):
        c = Case(h, n, kind, deleted=fn == "restore")
        got = c.run(c.lock() if hold == "lock" else c.author_writes(), BOSS, office(fn, kind, c.rid))
        bad = c.same_but(*DELETION) if hold == "lock" else c.same_but(c.col, *(DELETION + EDITED))
        if hold == "write" and (c.row() or {}).get(c.col) != "in flight":
            bad.append("the author's write is lost")
        if fn == "delete":
            return state_is(got, "00000") + bad + c.deletion_is(BOSS, REASON) + c.audit_is(("delete", BOSS, REASON))
        return state_is(got, "00000") + bad + c.deletion_is(None, None) + c.audit_is(("restore", BOSS, "First reason"))
    return go


def refused_at_once_case(fn, caller):
    def go(h, n, kind):
        c = Case(h, n, kind, deleted=fn == "restore")
        got = c.run(c.lock(), caller, office(fn, kind, c.rid), must_wait=False)
        return state_is(got, "42501") + c.same_but() + c.audit_is()
    return go


def gone_case(fn):
    def go(h, n, kind):
        c = Case(h, n, kind, deleted=fn == "restore")
        got = c.run("delete from public.%s where id = %s;" % (c.tbl, lit(c.rid)), BOSS, office(fn, kind, c.rid))
        return state_is(got, "42501") + (["the row is back"] if c.row() else []) + c.audit_is()
    return go


def two_deletes(h, n, kind):
    c = Case(h, n, kind, deleted=False)
    got = c.run(signed_in(BOSS2, office("delete", kind, c.rid, "The first")), BOSS, office("delete", kind, c.rid, "The second"))
    return state_is(got, "00000") + c.same_but(*DELETION) + c.deletion_is(BOSS2, "The first") + c.audit_is(("delete", BOSS2, "The first"))


def two_restores(h, n, kind):
    c = Case(h, n, kind, deleted=True)
    got = c.run(signed_in(BOSS2, office("restore", kind, c.rid)), BOSS, office("restore", kind, c.rid))
    return state_is(got, "00000") + c.same_but(*DELETION) + c.deletion_is(None, None) + c.audit_is(("restore", BOSS2, "First reason"))


def restore_of_another_deletion(h, n, kind):
    c = Case(h, n, kind, deleted=True)
    got = c.run(signed_in(BOSS2, office("restore", kind, c.rid) + office("delete", kind, c.rid, "Second reason")),
                BOSS, office("restore", kind, c.rid))
    return (state_is(got, "00000") + c.same_but(*DELETION) + c.deletion_is(None, None)
            + c.audit_is(("restore", BOSS2, "First reason"), ("delete", BOSS2, "Second reason"), ("restore", BOSS, "Second reason")))


def rig_deletion_first(h, n, kind):
    c = Case(h, n, kind, deleted=False)
    got = c.run(signed_in(DRILLER, "update public.%s set deleted_at = '2026-12-13 09:00:00+00' where id = %s;" % (c.tbl, lit(c.rid))),
                BOSS, office("delete", kind, c.rid))
    j = c.row() or {}
    bad = [] if str(j.get("deleted_at")).startswith("2026-12-13T09:00:00") and j.get("deleted_by") is None and j.get("delete_reason") is None \
        else ["it is not the author's deletion any more: %s, %s, %s" % tuple(j.get(k) for k in DELETION)]
    return state_is(got, "00000") + c.same_but(*DELETION) + bad + c.audit_is()


def cases():
    """(name, function, kind) of every case, in order."""
    out = []
    holds = {"lock": "another session's row lock", "write": "the author's write in flight"}
    for fn in ("delete", "restore"):
        for kind, (_, _, what) in KINDS.items():
            for hold, causes in (("write", ("revoked", "expired")), ("lock", ("revoked", "deactivated", "demoted", "expired", "suspended"))):
                for cause in causes:
                    _, want, text = CAUSES[cause]
                    out.append(("[D-1 c8] office %s of %s waits for %s; meanwhile %s: refused with %s, the deletion columns as they were, no audit row"
                                % (fn, what, holds[hold], text, want), ended_case(fn, hold, cause), kind))
            for hold in ("write", "lock"):
                out.append(("[D-1 c8][c9] office %s of %s waits for %s and nothing changes meanwhile: it is carried out, with one audit row"
                            % (fn, what, holds[hold]), control_case(fn, hold), kind))
    for fn, who, caller in (("delete", "an Administrator without the grant", PLAIN), ("restore", "the record's author", DRILLER)):
        for kind, (_, _, what) in KINDS.items():
            out.append(("[D-1 c6] office %s of %s by %s is refused with 42501 at once, while another session holds the row: it does not wait"
                        % (fn, what, who), refused_at_once_case(fn, caller), kind))
    for fn in ("delete", "restore"):
        for kind, (_, _, what) in KINDS.items():
            out.append(("[D-1 c6] office %s of %s whose row disappears while the call waits: 42501, as for an id that names no record, and no audit row"
                        % (fn, what), gone_case(fn), kind))
    for kind, (_, _, what) in KINDS.items():
        out += [
            ("[D-1 c5][c9] two Super Administrators delete %s at the same moment: the first one's name and reason stay, one audit row, and the second gets no error" % what,
             two_deletes, kind),
            ("[D-1 c8][c9] two Super Administrators restore %s at the same moment: it is live, one audit row, and the second gets no error" % what,
             two_restores, kind),
            ("[D-1 c9] %s is restored and deleted again while another restore waits: the audit row of that restore names the deletion it undid, not the one it first saw" % what,
             restore_of_another_deletion, kind),
            ("[D-1 c5][c9] the author deletes %s at the rig while an office delete waits: it stays the author's deletion, without name or reason, and no audit row is written" % what,
             rig_deletion_first, kind),
        ]
    return out


def main():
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
        broken = str(exc)
    line(broken is None, "[harness] office concurrency: an organization with two Super Administrators, an Administrator without the grant and a Driller is there", broken or "")
    for n, (name, go, kind) in enumerate(cases(), start=1):
        if broken is not None:
            line(False, name, "not checked, the fixture did not load")
            continue
        try:
            bad = go(h, n, kind)
            line(not bad, name, "; ".join(bad))
        except Exception as exc:   # the sessions did not meet, or the tool itself: the case shows nothing
            line(False, name, "not checked: " + (str(exc) or type(exc).__name__))
    try:
        cleanup(h)
        left = left_behind(h)
        line(left == "0", "[harness] office concurrency: afterwards nothing of the test is left in the database", "%s row(s) left behind" % left)
    except Exception as exc:
        line(False, "[harness] office concurrency: afterwards nothing of the test is left in the database", "the cleanup failed: " + str(exc))

    print("\n".join(out))
    if len(out) != LINES:
        print("%d lines, LINES says %d" % (len(out), LINES))
    return 0


if __name__ == "__main__":
    sys.exit(main())
