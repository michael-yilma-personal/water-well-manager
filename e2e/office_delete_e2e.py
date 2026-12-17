"""Office deletion of records (task D-1, second version: Super Administrator),
through the dashboard, the platform console and real HTTP, against the project
named by _target.

A Super Administrator - an active Administrator whom the platform
administrator has marked so - may delete and restore a pipe record or a
drilling event from the office dashboard, as a soft delete with a required
reason. Nobody else may.

  1. who gives the grant, who cannot write or read it (criteria 1, 2)
  2. who is refused by the two functions, and the other refusals, as a real
     client meets them (criteria 6, 7, 8, 10, 12)
  3. the dashboard of a Super Administrator with full access: Delete on every
     live pipe and event row, the dialog, the struck-through row with who,
     when and why, Restore behind a confirmation, a failure shown (14)
  4. totals follow: measured depth, pipe count, downtime, the water strike
     banner, the Excel and PDF exports, and the depth in the borehole list,
     which is of the live pipes and not the stored current_depth (17, RF-279)
  5. an office deletion holds against its author's writes (11)
  6. everyone else: an Administrator WITHOUT the grant, a Supervisor and the
     author see neither Delete nor Restore and are refused by the API; the
     Crew view marks a Super Administrator and offers no way to change it (15)
  7. the platform console: which members are Super Administrators, "Make
     Records Manager" and "Remove Records Manager", each behind the
     console's confirmation; the grant ends with the role (16, 3, 4)
  8. a read-only organization: SS002 from both functions, neither button (7, 15)
  9. the grants are taken away again; the audit rows (1, 4, 9)

WHO ACTS. Nobody from _target.ACCOUNTS, and no account that existed before the
run. Everything is done by the accounts of the tenant fixture
(e2e/saas/tenant_fixture.py), which this run creates and removes:

  fa   Administrator of the founding organization: given the grant by the
       platform administrator over real HTTP (platform_set_super_admin)
  fx   Administrator of the founding organization, never given the grant
  fh   Administrator of the founding organization: made and unmade Super
       Administrator through the console, deactivated in between
  fs / fd / fv / fl   Supervisor / the author (a Driller) / another Driller /
       a Data Logger
  sa / ss / sd        Administrator, Supervisor, Driller of the fixture's
       second organization (the one made read-only; never the founding one)
  pa   the platform administrator: a fixture account added to platform_admins
       through the database and removed afterwards, exactly as
       e2e/saas/platform_e2e.py does (D4-2)

Needs DRILL_E2E_DB_URL and DRILL_E2E_SERVICE_ROLE_KEY in the environment (see
tenant_fixture.py); without them the import refuses, exit 2.

WHAT IS LEFT BEHIND: nothing. In a `finally`, whatever happened: every grant
is taken away again as the platform administrator would (over HTTP), then
verified gone in the database and removed there if the call failed; the
platform administrator is removed from platform_admins; this run's audit rows
are deleted; the fixture's tear-down then removes the accounts, the second
organization and every record of theirs, and the end state is compared with
the state before the run (members_e2e.left_as_found). The tester's
organization is never named in a request; the run stops before writing if
either of its organizations is that one.

THE HOOKS THE DASHBOARD IS EXPECTED TO OFFER (admin.html)
  - in each live pipe row and event row, for a Super Administrator with full
    access only, a button whose accessible name starts with "Delete"
    (e.g. "Delete" or "Delete pipe 3");
  - a role="dialog" holding a textbox labelled "Reason", a "Cancel" button
    and a confirm button named exactly "Delete record"; while the reason is
    not valid the confirm button is disabled, or pressing it keeps the dialog
    open and shows a role="alert" message;
  - a deleted row keeps its <tr> and is struck through (text-decoration
    line-through on the row or its cells), and an office-deleted row shows in
    that same <tr> who deleted it, the deletion time (the browser's
    toLocaleString()/toLocaleDateString() or a local YYYY-MM-DD) and the
    reason - for every role that can open the borehole. "Who" (criterion 15
    as clarified on 2026-12-13) is the deleter's name for those who may
    already read the organization's profiles (Supervisors, Administrators);
    a crew role, which reads only its own profile, is shown the text "Records
    Manager" instead and never the name;
  - in an office-deleted row, for a Super Administrator with full access
    only, a button whose accessible name starts with "Restore"; it opens a
    confirmation (role="dialog" or "alertdialog") with "Cancel" and a confirm
    button named exactly "Restore record";
  - in the Crew view, the <tr> of a Super Administrator contains the text
    "Records Manager"; no other row does, and the view holds no button,
    checkbox, switch or option naming "Records Manager".

THE HOOKS THE CONSOLE IS EXPECTED TO OFFER (platform.html, an organization's page)
  - in the Members table, the <tr> of an active Administrator without the
    grant holds a button named exactly "Make Records Manager";
  - the <tr> of a Super Administrator holds a button named exactly "Remove
    Records Manager" (that button is how the console shows who is one);
  - no other row holds either button;
  - both ask through the console's existing confirmation
    (role="alertdialog", _target.answer_dialog) before anything is sent.

Run:  python3 e2e/office_delete_e2e.py    (exit 0 only if every check passes)
"""
import _target  # first: nothing below may reach the network without its checks (e2e/target_selftest.py, section 9)

import os
import sys

# The tenant fixture and the helpers of members_e2e live under e2e/saas/. This
# file sits beside _target.py, so `import _target` above needs no path of its
# own; the line below is only for the two imports further down.
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'saas'))

import io  # noqa: E402
import json  # noqa: E402
import re  # noqa: E402
import uuid  # noqa: E402
import zipfile  # noqa: E402
import zlib  # noqa: E402

import members_e2e as m  # noqa: E402
import tenant_fixture as tf  # noqa: E402
from members_e2e import check, fx  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

OUT = _target.OUT

# The outside tester's organization on staging. Nothing here may touch it.
TESTER_ORG = 'f3faa6f3-c278-4246-80fd-2848ba2b47b5'

RUN = fx.run.upper()
BH = str(uuid.uuid4())
P1, P2, P3 = (str(uuid.uuid4()) for _ in range(3))
E_NPT, E_NOTE = str(uuid.uuid4()), str(uuid.uuid4())
S_BH, S_P1, S_P2 = (str(uuid.uuid4()) for _ in range(3))
BH_NAME = f'TISO BH-OFFDEL-{RUN}'
S_BH_NAME = f'TISO BH-OFFDEL-RO-{RUN}'
# One word each, so that a report never wraps it: what the exports are searched for.
FM = {1: f'Fa{RUN}', 2: f'Fb{RUN}', 3: f'Fc{RUN}'}
T_NPT, T_NOTE = f'Ta{RUN}', f'Tb{RUN}'
REASON_PIPE = f'Logged twice {RUN}'
REASON_EVENT = f'Wrong borehole {RUN}'
REASON_RO = f'Before the subscription ran out {RUN}'

TABLE = {'pipe_record': 'pipe_records', 'drilling_event': 'drilling_events'}
errs = []


def call(method, path, token=None, body=None, prefer=None):
    """One HTTP call to the tested project. token=None sends the publishable
    key only: a signed-out client."""
    status, raw = tf.request(method, path, token=token, body=body, headers={'Prefer': prefer} if prefer else None)
    return status, tf.parse(raw)


def code_of(body):
    return body.get('code') if isinstance(body, dict) else None


def message_of(body):
    return body.get('message') if isinstance(body, dict) else str(body)


def refused(status, body, code):
    return status >= 400 and code_of(body) == code


def rpc(token, name, **args):
    return call('POST', f'/rest/v1/rpc/{name}', token, args)


def rpc_delete(token, kind, rid, reason):
    return rpc(token, 'office_delete_record', p_kind=kind, p_id=rid, p_reason=reason)


def rpc_restore(token, kind, rid):
    return rpc(token, 'office_restore_record', p_kind=kind, p_id=rid)


def set_super(token, org, account, value):
    return rpc(token, 'platform_set_super_admin', p_org=org, p_user=account.id, p_super=value)


def is_super(account, org):
    """What is_org_super_admin answers the account itself: True, False, or the refusal."""
    status, body = rpc(account.token, 'is_org_super_admin', org=org)
    return body if status == 200 else f'HTTP {status} {m.short(body, 80)}'


def xlsx_text(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        return '\n'.join(z.read(n).decode('utf-8', 'replace') for n in z.namelist() if n.endswith('.xml'))


def pdf_text(data):
    parts = []
    for found in re.finditer(rb'stream\r?\n(.*?)\r?\nendstream', data, re.S):
        try:
            parts.append(zlib.decompress(found.group(1)))
        except Exception:
            parts.append(found.group(1))
    return b'\n'.join(parts).decode('latin-1')


def audit(where):
    """This run's audit rows, read from the database (oldest first)."""
    return tf.query(f'select action, actor_id, org_id, target, details from public.audit_log where {where} order by id')


def take_every_grant_away(pa, orgs):
    """The clean-up of the grants. Never raises."""
    accounts = [a for a in fx.accounts.values() if a.id]
    ids = [a.id for a in accounts]
    try:
        if pa is not None and (pa.token or pa.sign_in()):
            for org in orgs:
                for account in accounts:
                    # Taking a grant that does not exist changes nothing and is not an error (criterion 1).
                    set_super(pa.token, org, account, False)
    except Exception as error:  # noqa: BLE001
        print(f'clean-up: taking the grants away over HTTP stopped: {type(error).__name__}', flush=True)
    try:
        if not tf.query("select to_regclass('public.super_admins') is not null as there")[0]['there']:
            check('clean-up: no grant given by this run is left (there is no super_admins table)', True)
            return
        left = tf.query(f'select org_id, user_id from public.super_admins where user_id = any({tf.uids(ids)})')
        if left:
            tf.sql(f'delete from public.super_admins where user_id = any({tf.uids(ids)});')
        check('clean-up: every grant this run gave was taken away again by the platform administrator',
              not left, f'{len(left)} had to be removed through the database')
    except Exception as error:  # noqa: BLE001
        check('clean-up: every grant this run gave was taken away again', False, f'{type(error).__name__}: {m.short(error)}')


def checks():
    F, S = fx.founding, fx.second
    if not check('set-up: neither organization of this run is the tester\'s', TESTER_ORG not in (F, S)):
        return
    m.made.extend([BH, P1, P2, P3, E_NPT, E_NOTE, S_BH, S_P1, S_P2])

    pa = fx._create_account('pa')
    fx.remove_membership(pa, F)   # RF-160: the Auth admin API mirrors a new account into the founding organization
    tf.sql(f'insert into public.platform_admins (user_id) values ({tf.uid(pa.id)});')
    try:
        check('set-up: a platform administrator with no membership', pa.sign_in() and m.memberships(pa.id) == [])
        _checks(F, S, pa)
    finally:
        take_every_grant_away(pa, [F, S])
        try:
            ids = [a.id for a in fx.accounts.values() if a.id]
            targets = ids + [f'{kind}:{rid}' for kind in TABLE for rid in (P1, P2, P3, E_NPT, E_NOTE, S_P1, S_P2)]
            tf.sql(f'delete from public.platform_admins where user_id = {tf.uid(pa.id)};'
                   f' delete from public.audit_log where actor_id = any({tf.uids(ids)})'
                   f' or target = any({tf.texts(targets)});')
            check('clean-up: the platform administrator is removed again, and this run\'s audit rows with it', True)
        except Exception as error:  # noqa: BLE001
            check('clean-up: the platform administrator is removed again, and this run\'s audit rows with it', False,
                  f'{type(error).__name__}: {m.short(error)}')


def _checks(F, S, pa):
    boss, plain, lapsing = fx['fa'], fx['fx'], fx['fh']
    sup_a, author, driller2, logger_a = fx['fs'], fx['fd'], fx['fv'], fx['fl']
    s_admin, s_sup, s_driller = fx['sa'], fx['ss'], fx['sd']
    adm, adm_id = boss.token, boss.id
    d1, d1_id = author.token, author.id
    sup, d2, logger = sup_a.token, driller2.token, logger_a.token

    def row(kind, rid, token=None):
        s, b = call('GET', f'/rest/v1/{TABLE[kind]}?id=eq.{rid}&select=*', token or adm)
        return b[0] if s == 200 and b else None

    def deletion(kind, rid, token=None):
        r = row(kind, rid, token) or {}
        return r.get('deleted_at'), r.get('deleted_by'), r.get('delete_reason')

    def live_and_unstamped(kind, rid, token=None):
        r = row(kind, rid, token)
        return r is not None and 'delete_reason' in r and deletion(kind, rid, token) == (None, None, None)

    def supers(org):
        """The ids platform_super_admins lists for the organization, as the platform administrator reads them."""
        s, b = rpc(pa.token, 'platform_super_admins', p_org=org)
        return set(b) if s == 200 and isinstance(b, list) else f'HTTP {s} {m.short(b, 80)}'

    # ------------------------------------------------------- 1. the grant (criteria 1, 2)
    print('\n== 1. who gives the grant ==', flush=True)
    base = supers(F)
    check('the platform administrator lists the Super Administrators of the founding organization; none of this run\'s accounts is one',
          isinstance(base, set) and not base & {a.id for a in fx.accounts.values()}, m.short(base))
    if not isinstance(base, set):
        return
    check('before any grant, is_org_super_admin answers false to an Administrator', is_super(boss, F) is False, str(is_super(boss, F)))

    for who, account, target in (('an Administrator giving the grant to themself', boss, boss),
                                 ('an Administrator giving the grant to a colleague', boss, plain),
                                 ('a Supervisor giving the grant to their Administrator', sup_a, boss),
                                 ('the Administrator of another organization giving the grant', s_admin, boss)):
        s, b = set_super(account.token, F, target, True)
        check(f'{who} is refused: 42501, nothing changes', refused(s, b, '42501') and supers(F) == base, f'HTTP {s} {m.short(b)}')
    s, b = set_super(None, F, boss, True)
    check('a signed-out client cannot call platform_set_super_admin', s in (401, 403, 404) and supers(F) == base, f'HTTP {s} {m.short(b)}')
    for who, account in (('an Administrator', boss), ('a Supervisor', sup_a)):
        s, b = rpc(account.token, 'platform_super_admins', p_org=F)
        check(f'{who} cannot list the Super Administrators through platform_super_admins: 42501', refused(s, b, '42501'), f'HTTP {s} {m.short(b)}')
    s, b = rpc(None, 'platform_super_admins', p_org=F)
    check('a signed-out client cannot call platform_super_admins', s in (401, 403, 404), f'HTTP {s} {m.short(b)}')

    for who, org, target in (('a Supervisor', F, sup_a), ('a Driller', F, author),
                             ('an active Administrator of ANOTHER organization', F, s_admin),
                             ('the platform administrator themself', F, pa)):
        s, b = set_super(pa.token, org, target, True)
        check(f'the grant cannot be given to {who}: 22023, nothing changes', refused(s, b, '22023') and supers(F) == base,
              f'HTTP {s} {m.short(b)}')
    s, b = set_super(pa.token, F, plain, False)
    check('taking a grant that does not exist is not an error and changes nothing', s < 300 and supers(F) == base, f'HTTP {s} {m.short(b)}')

    s, b = set_super(pa.token, F, boss, True)
    check('the platform administrator makes an active Administrator a Super Administrator',
          s < 300 and supers(F) == base | {boss.id}, f'HTTP {s} {m.short(b)} {m.short(supers(F))}')
    check('is_org_super_admin now answers true to that Administrator, and false to the colleague without the grant',
          is_super(boss, F) is True and is_super(plain, F) is False, f'{is_super(boss, F)} / {is_super(plain, F)}')
    check('... and false for an organization the Super Administrator does not belong to', is_super(boss, S) is False, str(is_super(boss, S)))
    s, b = set_super(pa.token, F, boss, True)
    check('giving a grant that exists is not an error and changes nothing', s < 300 and supers(F) == base | {boss.id}, f'HTTP {s}')
    s, b = set_super(pa.token, S, s_admin, True)
    check('set-up: the Administrator of the second organization is made its Super Administrator',
          s < 300 and supers(S) == {s_admin.id} and supers(F) == base | {boss.id}, f'HTTP {s} {m.short(supers(S))}')

    for what, target, value in (('giving the grant to a colleague', plain, True), ('giving up their own grant through the function', boss, False)):
        s, b = set_super(adm, F, target, value)
        check(f'a Super Administrator {what} is refused: 42501, nothing changes', refused(s, b, '42501') and supers(F) == base | {boss.id},
              f'HTTP {s} {m.short(b)}')

    print('\n== nobody writes the grant directly; who reads it ==', flush=True)
    forged = {'org_id': F, 'user_id': plain.id, 'granted_by': plain.id, 'granted_at': '2026-12-13T08:00:00Z'}
    for who, account, body in (('an Administrator, for themself', plain, forged),
                               ('a Super Administrator, for a colleague', boss, {**forged, 'granted_by': boss.id}),
                               ('the platform administrator, past the function', pa, {**forged, 'granted_by': pa.id})):
        s, b = call('POST', '/rest/v1/super_admins', account.token, body)
        check(f'{who}, cannot INSERT a row of super_admins', s >= 400 and supers(F) == base | {boss.id}, f'HTTP {s} {m.short(b)}')
    s, b = call('POST', '/rest/v1/super_admins', None, forged)
    check('a signed-out client cannot INSERT a row of super_admins', s >= 400 and supers(F) == base | {boss.id}, f'HTTP {s}')
    s, b = call('PATCH', f'/rest/v1/super_admins?org_id=eq.{F}&user_id=eq.{boss.id}', adm, {'user_id': plain.id}, 'return=representation')
    check('a Super Administrator cannot hand their grant to a colleague by a direct UPDATE', supers(F) == base | {boss.id}, f'HTTP {s} {m.short(b)}')
    for who, account in (('a Super Administrator (their own row)', boss), ('a rival Administrator', plain), ('the platform administrator, past the function', pa)):
        s, b = call('DELETE', f'/rest/v1/super_admins?org_id=eq.{F}&user_id=eq.{boss.id}', account.token, None, 'return=representation')
        check(f'{who} cannot DELETE a row of super_admins', supers(F) == base | {boss.id}, f'HTTP {s} {m.short(b)}')

    def reads(account):
        s, b = call('GET', '/rest/v1/super_admins?select=org_id,user_id', account and account.token)
        return {(r['org_id'], r['user_id']) for r in b} if s == 200 and isinstance(b, list) else f'HTTP {s}'

    mine, theirs = (F, boss.id), (S, s_admin.id)
    check('a Super Administrator reads their own row, and no row of another organization',
          isinstance(reads(boss), set) and mine in reads(boss) and all(o == F for o, _ in reads(boss)), m.short(reads(boss)))
    check('an Administrator of the organization reads the organization\'s rows, and no row of another organization',
          isinstance(reads(plain), set) and mine in reads(plain) and all(o == F for o, _ in reads(plain)), m.short(reads(plain)))
    check('the Super Administrator of the second organization reads their own row only',
          reads(s_admin) == {theirs}, m.short(reads(s_admin)))
    for who, account in (('a Supervisor', sup_a), ('a Driller', author), ('a Supervisor of the second organization', s_sup)):
        check(f'{who} reads no row of super_admins', reads(account) == set(), m.short(reads(account)))
    check('a signed-out client reads no row of super_admins', reads(None) in (set(), 'HTTP 401', 'HTTP 403', 'HTTP 404'), m.short(reads(None)))

    # ------------------------------------------------------------------ the records
    print('\n== the records ==', flush=True)
    s, b = call('POST', '/rest/v1/boreholes', d1, {
        'id': BH, 'name': BH_NAME, 'project': 'Office delete test', 'client': 'C', 'rig_name': 'Rig #1',
        'target_depth': 100, 'current_depth': 18, 'default_pipe_length': 6, 'bit_diameter': 8.5,
        'bit_type': 'DTH Hammer - Button Bit', 'status': 'active', 'created_by': d1_id, 'org_id': F,
        'recorded_at': '2026-12-13T07:00:00Z'}, 'return=representation')
    made = s in (200, 201) and isinstance(b, list) and bool(b) and b[0].get('org_id') == F
    check('set-up: the fixture\'s Driller creates a borehole in the founding organization', made, f'HTTP {s} {m.short(b)}')
    if not made:
        return
    for n, pid in ((1, P1), (2, P2), (3, P3)):
        strike = n == 3
        s, b = call('POST', '/rest/v1/pipe_records', d1, {
            'id': pid, 'borehole_id': BH, 'pipe_number': n, 'start_depth': (n - 1) * 6, 'end_depth': n * 6,
            'pipe_length': 6, 'start_time': f'2026-12-13T0{6 + n}:00:00Z', 'end_time': f'2026-12-13T0{6 + n}:30:00Z',
            'duration_seconds': 1800, 'penetration_rate': 12, 'formation': FM[n], 'water_strike': strike,
            'water_strike_details': {'depth': 18, 'flowRateLpm': 40} if strike else None,
            'air_pressure': 250, 'compressor_pressure': 220, 'bit_type': 'DTH Hammer - Button Bit',
            'bit_diameter': 8.5, 'operator': 'Test Driller One', 'remarks': '', 'created_by': d1_id, 'org_id': F,
            'recorded_at': f'2026-12-13T0{6 + n}:30:00Z'})
        check(f'set-up: the Driller logs pipe {n}', s in (200, 201), f'HTTP {s} {m.short(b)}')
    for eid, typ, title, npt, minutes in ((E_NPT, 'Equipment Breakdown', T_NPT, True, 90),
                                          (E_NOTE, 'General Note', T_NOTE, False, None)):
        s, b = call('POST', '/rest/v1/drilling_events', d1, {
            'id': eid, 'borehole_id': BH, 'type': typ, 'title': title, 'occurred_at': '2026-12-13T08:45:00Z',
            'depth_at_event': 12, 'duration_minutes': minutes, 'is_npt': npt, 'operator': 'Test Driller One',
            'details': {}, 'created_by': d1_id, 'org_id': F, 'recorded_at': '2026-12-13T08:45:00Z'})
        check(f'set-up: the Driller logs the event "{typ}"', s in (200, 201), f'HTTP {s} {m.short(b)}')

    check('the pipe rows carry the two new columns, both null', live_and_unstamped('pipe_record', P3), str(deletion('pipe_record', P3)))
    check('the event rows carry the two new columns, both null', live_and_unstamped('drilling_event', E_NPT), str(deletion('drilling_event', E_NPT)))

    # ------------------------------------------- 2. who is refused, over real HTTP (criterion 6)
    print('\n== 2. who is refused ==', flush=True)
    for kind, rid in (('pipe_record', P3), ('drilling_event', E_NPT)):
        s, b = rpc_delete(None, kind, rid, 'signed out')
        check(f'{kind}: a signed-out client cannot call office_delete_record', s in (401, 403, 404) and live_and_unstamped(kind, rid),
              f'HTTP {s} {m.short(b, 100)}')
        s, b = rpc_restore(None, kind, rid)
        check(f'{kind}: a signed-out client cannot call office_restore_record', s in (401, 403, 404), f'HTTP {s} {m.short(b, 100)}')
        for who, tok in (('an Administrator WITHOUT the grant', plain.token), ('a Supervisor', sup), ('the record\'s own author', d1),
                         ('another Driller', d2), ('a Data Logger', logger),
                         ('the Super Administrator of ANOTHER organization', s_admin.token), ('the platform administrator', pa.token)):
            s, b = rpc_delete(tok, kind, rid, 'not allowed')
            check(f'{kind}: {who} cannot delete: 42501, nothing changes',
                  refused(s, b, '42501') and live_and_unstamped(kind, rid), f'HTTP {s} {m.short(b, 120)}')
            s, b = rpc_restore(tok, kind, rid)
            check(f'{kind}: {who} cannot restore: 42501', refused(s, b, '42501'), f'HTTP {s} {m.short(b, 120)}')

        nowhere = str(uuid.uuid4())
        s_none, b_none = rpc_delete(adm, kind, nowhere, 'no such record')
        check(f'{kind}: the Super Administrator with an id that names no record: 42501', refused(s_none, b_none, '42501'),
              f'HTTP {s_none} {m.short(b_none, 120)}')
        for who, tok in (('an Administrator without the grant', plain.token), ('a Supervisor', sup)):
            s_real, b_real = rpc_delete(tok, kind, rid, 'not allowed')
            s_fake, b_fake = rpc_delete(tok, kind, nowhere, 'not allowed')
            check(f'{kind}: the refusal does not tell {who} whether a record exists (same status, code and message for a real id and an unknown one)',
                  (s_real, code_of(b_real), message_of(b_real)) == (s_fake, code_of(b_fake), message_of(b_fake)),
                  f'{s_real} {m.short(b_real, 80)} / {s_fake} {m.short(b_fake, 80)}')
            s, b = rpc_delete(tok, kind, rid, '   ')
            check(f'{kind}: {who} sending a blank reason is told 42501, not 22023 (who comes first)',
                  code_of(b) == '42501', f'HTTP {s} {m.short(b, 120)}')
            # Without a kind no record can be looked up, so the criteria do not say which refusal this is.
            s, b = rpc_delete(tok, 'no_such_kind', rid, 'x')
            check(f'{kind}: {who} sending an unknown kind is refused (42501 or 22023), nothing changes',
                  s >= 400 and code_of(b) in ('42501', '22023') and live_and_unstamped(kind, rid), f'HTTP {s} {m.short(b, 120)}')

        # ------------------------------------------------ other refusals (criterion 7)
        for what, reason in (('an empty reason', ''), ('a reason of spaces', '     '), ('a reason of 501 characters', 'r' * 501)):
            s, b = rpc_delete(adm, kind, rid, reason)
            check(f'{kind}: the Super Administrator with {what}: 22023, nothing changes',
                  refused(s, b, '22023') and live_and_unstamped(kind, rid), f'HTTP {s} {m.short(b, 120)}')
        s, b = rpc_restore(adm, kind, rid)
        check(f'{kind}: restoring a live record is not an error and changes nothing', s < 300 and live_and_unstamped(kind, rid),
              f'HTTP {s} {m.short(b, 120)}')

    for bad in ('pipe_records', 'PIPE_RECORD', 'borehole', 'shift_log', ''):
        s, b = rpc_delete(adm, bad, P3, 'unknown kind')
        check(f'an unknown kind {bad!r}: 22023, nothing changes', refused(s, b, '22023') and live_and_unstamped('pipe_record', P3),
              f'HTTP {s} {m.short(b, 120)}')
    s, b = rpc_delete(adm, 'drilling_event', P3, 'wrong kind for this id')
    check('a pipe record\'s id sent as a drilling_event names no record: 42501', refused(s, b, '42501')
          and live_and_unstamped('pipe_record', P3), f'HTTP {s} {m.short(b, 120)}')
    s, b = rpc_delete(adm, 'pipe_record', BH, 'a borehole')
    hole = call('GET', f'/rest/v1/boreholes?id=eq.{BH}&select=deleted_at', adm)[1]
    check('a borehole cannot be deleted through the function',
          s >= 400 and isinstance(hole, list) and bool(hole) and hole[0]['deleted_at'] is None, f'HTTP {s} {m.short(b, 120)}')

    # ---------------------------- the two columns are not written directly (criteria 10, 12)
    for kind, rid in (('pipe_record', P3), ('drilling_event', E_NPT)):
        for who, tok, uid in (('the author', d1, d1_id), ('the Super Administrator', adm, adm_id),
                              ('an Administrator without the grant', plain.token, plain.id), ('a Supervisor', sup, sup_a.id)):
            s, b = call('PATCH', f'/rest/v1/{TABLE[kind]}?id=eq.{rid}', tok, {'deleted_by': uid, 'delete_reason': 'forged'}, 'return=representation')
            check(f'{kind}: {who} cannot stamp deleted_by / delete_reason by a direct update', live_and_unstamped(kind, rid),
                  f'HTTP {s} {deletion(kind, rid)}')
    for who, tok in (('the Super Administrator', adm), ('an Administrator without the grant', plain.token)):
        s, b = call('PATCH', f'/rest/v1/pipe_records?id=eq.{P3}', tok, {'deleted_at': '2026-12-13T12:00:00Z'}, 'return=representation')
        check(f'{who} still cannot soft-delete someone else\'s pipe record by a direct update', s >= 400 and live_and_unstamped('pipe_record', P3),
              f'HTTP {s} {m.short(b, 100)}')
        s, b = call('DELETE', f'/rest/v1/pipe_records?id=eq.{P3}', tok)
        check(f'{who} cannot DELETE the row', row('pipe_record', P3) is not None, f'HTTP {s}')

    s, profile = call('GET', f'/rest/v1/profiles?id=eq.{adm_id}&select=name', adm)
    admin_name = profile[0]['name'] if s == 200 and profile else None
    check('set-up: the Super Administrator has a profile name to show', bool(admin_name), m.short(profile, 80))

    with sync_playwright() as p:
        browser = p.chromium.launch()
        app = _target.start_app()

        def office(account):
            ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
            page = ctx.new_page()
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(app + '/admin.html', wait_until='networkidle')
            page.wait_for_timeout(1500)
            page.fill('input[type="email"]', account.email)
            page.fill('input[type="password"]', account.secret)
            page.get_by_role('button', name='Sign in').click()
            page.wait_for_timeout(5000)
            return ctx, page

        def open_borehole(page, name=BH_NAME, org=F):
            switcher = page.get_by_label('Company', exact=True)
            if switcher.count() == 1:
                switcher.select_option(org)
                page.wait_for_timeout(2500)
            found = page.locator('tr', has_text=name)
            if found.count() == 0:
                return False
            found.first.click()
            page.wait_for_timeout(3000)
            return 'pipe log' in page.inner_text('body').lower()

        def reopen(page, name=BH_NAME, org=F):
            page.reload(wait_until='networkidle')
            page.wait_for_timeout(4000)
            return open_borehole(page, name, org)

        def list_depth(page, name=BH_NAME, org=F):
            """The depth the borehole list shows ('18.0 / 100 m' -> '18.0'), or what the row says instead."""
            switcher = page.get_by_label('Company', exact=True)
            if switcher.count() == 1:
                switcher.select_option(org)
                page.wait_for_timeout(2500)
            found = page.locator('tr', has_text=name)
            if found.count() != 1:
                return f'{found.count()} rows named {name}'
            text = found.inner_text()
            hit = re.search(r'(\d+(?:\.\d+)?)\s*/\s*100\s*m', text)
            return hit.group(1) if hit else text[:120].replace('\n', ' | ')

        def list_depth_is(page, want):
            # The list may fill in its depths after the rows.
            wait_for(page, lambda: list_depth(page) == want)
            got = list_depth(page)
            return got == want, f'the list shows {got}, expected {want}'

        def wait_for(page, cond, seconds=12):
            for _ in range(seconds * 4):
                if cond():
                    return True
                page.wait_for_timeout(250)
            return bool(cond())

        def pipe_row(page, n):
            return page.locator('tr', has=page.get_by_role('cell', name=f'#{n}', exact=True))

        def event_row(page, title):
            return page.locator('tr', has_text=title)

        def delete_btn(r):
            return r.get_by_role('button', name=re.compile(r'^Delete'))

        def restore_btn(r):
            return r.get_by_role('button', name=re.compile(r'^Restore'))

        def either(page):
            return page.get_by_role('button', name=re.compile(r'^(Delete|Restore)'))

        def struck(r):
            return r.count() == 1 and r.evaluate(
                "(tr) => [tr, ...tr.querySelectorAll('td')].some(el => getComputedStyle(el).textDecorationLine.includes('line-through'))")

        def stat(page, label):
            return page.evaluate(
                """(label) => { const el = [...document.querySelectorAll('div')].find(d => d.children.length === 0
                     && d.textContent.trim().toLowerCase() === label.toLowerCase());
                   return el && el.nextElementSibling ? el.nextElementSibling.textContent.trim() : null }""", label)

        def body(page):
            return page.inner_text('body')

        def shows_time(page, r, iso):
            return bool(iso) and r.count() == 1 and page.evaluate(
                """([text, iso]) => { const d = new Date(iso); const pad = (n) => String(n).padStart(2, '0');
                   const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                   return [d.toLocaleString(), d.toLocaleDateString(), ymd].some(s => text.includes(s)) }""", [r.inner_text(), iso])

        def export(page, label):
            with page.expect_download(timeout=30000) as dl:
                page.get_by_role('button', name=label).click()
            with open(dl.value.path(), 'rb') as f:
                data = f.read()
            return xlsx_text(data) if label == 'Excel' else pdf_text(data)

        # ====================================================== 3. Super Administrator, access full (criterion 14)
        print('\n== 3. the dashboard of a Super Administrator ==', flush=True)
        ctx, page = office(boss)
        check('before: the borehole list shows the depth of the three live pipes, 18.0 m (criterion 17, RF-279)', *list_depth_is(page, '18.0'))
        check('the Super Administrator opens the borehole on the dashboard', open_borehole(page), body(page)[:80].replace('\n', ' | '))

        check('every live pipe row offers Delete', all(delete_btn(pipe_row(page, n)).count() == 1 for n in (1, 2, 3)),
              str([delete_btn(pipe_row(page, n)).count() for n in (1, 2, 3)]))
        check('every live event row offers Delete', all(delete_btn(event_row(page, t)).count() == 1 for t in (T_NPT, T_NOTE)),
              str([delete_btn(event_row(page, t)).count() for t in (T_NPT, T_NOTE)]))
        check('a live row offers no Restore', page.get_by_role('button', name=re.compile(r'^Restore')).count() == 0)
        check('Edit is still offered on the live pipes', all(page.get_by_role('button', name=f'Edit pipe {n}').count() == 1 for n in (1, 2, 3)))

        text = body(page)
        check('before: measured depth 18.00 m, 3 pipes, downtime 1.5 hrs',
              (stat(page, 'Measured depth'), stat(page, 'Pipes'), stat(page, 'Downtime')) == ('18.00 m', '3', '1.5 hrs'),
              str((stat(page, 'Measured depth'), stat(page, 'Pipes'), stat(page, 'Downtime'))))
        check('before: the lists count 3 pipes and 2 events, and the water strike at 18.0m is announced',
              'pipe log (3)' in text.lower() and 'events (2)' in text.lower() and 'Water struck at 18.0m' in text,
              text[text.lower().find('water struck'):][:60] if 'water struck' in text.lower() else 'no banner')
        xl, pdf = export(page, 'Excel'), export(page, 'PDF')
        check('before: the Excel export lists the three pipes and both events', all(x in xl for x in (*FM.values(), T_NPT, T_NOTE)),
              str([x for x in (*FM.values(), T_NPT, T_NOTE) if x not in xl]))
        check('before: the PDF export lists the three pipes and the downtime event (precondition of the PDF checks below; if this fails the suite cannot read the PDF)',
              all(x in pdf for x in (*FM.values(), T_NPT)), str([x for x in (*FM.values(), T_NPT) if x not in pdf]))

        # ---- the dialog
        delete_btn(pipe_row(page, 3)).click()
        page.wait_for_timeout(700)
        dlg = page.get_by_role('dialog')
        shown = dlg.count() == 1 and dlg.is_visible()
        check('Delete opens a dialog', shown)
        if shown:
            dtext = dlg.inner_text()
            check('the dialog names the record: pipe number and depths', re.search(r'(?<!\d)3(?!\d)', dtext) is not None
                  and re.search(r'(?<![\d.])12(\.0+)?(?!\d)', dtext) is not None and re.search(r'(?<![\d.])18(\.0+)?(?!\d)', dtext) is not None,
                  dtext[:160].replace('\n', ' | '))
            reason = dlg.get_by_label('Reason')
            confirm_delete = dlg.get_by_role('button', name='Delete record', exact=True)
            check('the dialog has a "Reason" textbox, Cancel and "Delete record"',
                  reason.count() == 1 and confirm_delete.count() == 1 and dlg.get_by_role('button', name='Cancel').count() == 1)

            def refused_in_dialog():
                if confirm_delete.is_disabled():
                    return True
                confirm_delete.click()
                page.wait_for_timeout(900)
                return dlg.is_visible() and dlg.get_by_role('alert').count() >= 1

            check('without a reason the record cannot be deleted (button disabled, or a visible message and the dialog stays)',
                  refused_in_dialog() and live_and_unstamped('pipe_record', P3), str(deletion('pipe_record', P3)))
            reason.fill('      ')
            check('a reason of spaces only is no reason', refused_in_dialog() and live_and_unstamped('pipe_record', P3),
                  str(deletion('pipe_record', P3)))
            reason.fill('about to cancel')
            dlg.get_by_role('button', name='Cancel').click()
            page.wait_for_timeout(700)
            check('Cancel closes the dialog and deletes nothing', not dlg.is_visible() and live_and_unstamped('pipe_record', P3)
                  and not struck(pipe_row(page, 3)))

        # ---- a failure is said and changes nothing on screen: the office's own sentence for 42501, else the server's
        forced = f'Forced refusal {RUN}'
        for code, sentence in (('42501', 'Only a Records Manager can delete or restore a record.'), ('SS002', forced)):
            page.route('**/rest/v1/rpc/office_delete_record', lambda route: route.fulfill(
                status=403, content_type='application/json',
                body=json.dumps({'code': code, 'message': forced, 'details': None, 'hint': None})))
            delete_btn(pipe_row(page, 3)).click()
            page.wait_for_timeout(700)
            if dlg.is_visible():
                dlg.get_by_label('Reason').fill('this one is refused')
                dlg.get_by_role('button', name='Delete record', exact=True).click()
                page.wait_for_timeout(1500)
            check(f'a refusal {code} shows "{sentence}"', sentence in body(page) and (code != '42501' or forced not in body(page)),
                  body(page)[-200:].replace('\n', ' | '))
            check('... and changes nothing on screen: the row is live, with Delete, and the totals are as before',
                  not struck(pipe_row(page, 3)) and stat(page, 'Pipes') == '3' and stat(page, 'Measured depth') == '18.00 m')
            page.unroute('**/rest/v1/rpc/office_delete_record')
            if dlg.is_visible():
                dlg.get_by_role('button', name='Cancel').click()
                page.wait_for_timeout(600)
        check('... and nothing changed on the server', live_and_unstamped('pipe_record', P3))

        # ---- delete pipe 3
        delete_btn(pipe_row(page, 3)).click()
        page.wait_for_timeout(700)
        if dlg.is_visible():
            dlg.get_by_label('Reason').fill(f'   {REASON_PIPE}   ')
            dlg.get_by_role('button', name='Delete record', exact=True).click()
        gone = wait_for(page, lambda: deletion('pipe_record', P3)[0] is not None)
        at, by, why = deletion('pipe_record', P3)
        check('with a reason, pipe 3 is deleted from the office: deleted_by is the Super Administrator, the reason is stored trimmed',
              gone and by == adm_id and why == REASON_PIPE, str((at, by, why)))
        check('the row was not removed from the table', row('pipe_record', P3) is not None)
        wait_for(page, lambda: struck(pipe_row(page, 3)))
        r3 = pipe_row(page, 3)
        check('the dialog is closed and the row is shown struck through', not dlg.is_visible() and struck(r3))
        rtext = r3.inner_text() if r3.count() == 1 else ''
        check('the row itself shows why', REASON_PIPE in rtext, rtext[:200].replace('\n', ' | '))
        check('the row itself shows who', bool(admin_name) and admin_name in rtext, rtext[:200].replace('\n', ' | '))
        check('the row itself shows when', shows_time(page, r3, at), rtext[:200].replace('\n', ' | '))
        check('the deleted row offers Restore, and neither Delete nor Edit',
              restore_btn(r3).count() == 1 and delete_btn(r3).count() == 0 and page.get_by_role('button', name='Edit pipe 3').count() == 0)
        page.screenshot(path=f'{OUT}/office-delete-pipe.png', full_page=True)

        # ====================================================== 4. totals follow (criterion 17)
        text = body(page)
        check('totals follow: measured depth 12.00 m and 2 pipes', (stat(page, 'Measured depth'), stat(page, 'Pipes')) == ('12.00 m', '2'),
              str((stat(page, 'Measured depth'), stat(page, 'Pipes'))))
        check('totals follow: the list counts 2 pipes and the water strike of the deleted pipe is no longer announced',
              'pipe log (2)' in text.lower() and 'water struck' not in text.lower())
        xl, pdf = export(page, 'Excel'), export(page, 'PDF')
        check('the Excel export leaves the deleted pipe out and keeps the others', FM[3] not in xl and FM[1] in xl and FM[2] in xl)
        check('the PDF export leaves the deleted pipe out and keeps the others', FM[3] not in pdf and FM[1] in pdf and FM[2] in pdf)

        # RF-279: the list too, seen by a page loaded after the deletion. The stored
        # current_depth still says 18, which is what it must not show.
        c2, lst = office(boss)
        s, b = call('GET', f'/rest/v1/boreholes?id=eq.{BH}&select=current_depth', adm)
        check('precondition: the stored current_depth still says 18 (the phone wrote it; the deletion does not)',
              s == 200 and bool(b) and float(b[0]['current_depth']) == 18, f'HTTP {s} {m.short(b)}')
        check('totals follow: the borehole list shows 12.0 m once the deepest pipe is deleted from the office (RF-279)',
              *list_depth_is(lst, '12.0'))
        c2.close()

        # ---- delete the downtime event
        delete_btn(event_row(page, T_NPT)).click()
        page.wait_for_timeout(700)
        if dlg.is_visible():
            check('the dialog names the event: its type', 'Equipment Breakdown' in dlg.inner_text(), dlg.inner_text()[:160].replace('\n', ' | '))
            dlg.get_by_label('Reason').fill(REASON_EVENT)
            dlg.get_by_role('button', name='Delete record', exact=True).click()
        else:
            check('the dialog names the event: its type', False, 'no dialog')
        gone = wait_for(page, lambda: deletion('drilling_event', E_NPT)[0] is not None)
        e_at, e_by, e_why = deletion('drilling_event', E_NPT)
        check('the event is deleted from the office with who and why', gone and e_by == adm_id and e_why == REASON_EVENT, str((e_at, e_by, e_why)))
        wait_for(page, lambda: struck(event_row(page, T_NPT)))
        ev = event_row(page, T_NPT)
        etext = ev.inner_text() if ev.count() == 1 else ''
        check('the event row is struck through and shows who, when and why',
              struck(ev) and REASON_EVENT in etext and bool(admin_name) and admin_name in etext and shows_time(page, ev, e_at),
              etext[:200].replace('\n', ' | '))
        check('the deleted event offers Restore and no Delete; the other event still offers Delete',
              restore_btn(ev).count() == 1 and delete_btn(ev).count() == 0 and delete_btn(event_row(page, T_NOTE)).count() == 1)
        check('totals follow: downtime 0.0 hrs and 1 event', stat(page, 'Downtime') == '0.0 hrs' and 'events (1)' in body(page).lower(),
              str(stat(page, 'Downtime')))
        xl, pdf = export(page, 'Excel'), export(page, 'PDF')
        check('the Excel export leaves the deleted event out and keeps the other', T_NPT not in xl and T_NOTE in xl)
        check('the PDF export leaves the deleted event out', T_NPT not in pdf)

        # ====================================================== 5. it holds against the author's writes (criterion 11)
        print('\n== 5. an office deletion holds ==', flush=True)
        kept = deletion('pipe_record', P3)
        s, b = call('PATCH', f'/rest/v1/pipe_records?id=eq.{P3}', d1, {'deleted_at': None}, 'return=representation')
        check('the author\'s update of deleted_at to null is not refused and does not bring the pipe back',
              s < 300 and deletion('pipe_record', P3) == kept, f'HTTP {s} {deletion("pipe_record", P3)}')
        mine_now = row('pipe_record', P3, d1) or {}
        replay = {k: mine_now.get(k) for k in ('id', 'borehole_id', 'pipe_number', 'start_depth', 'end_depth', 'pipe_length', 'formation',
                                               'created_by', 'recorded_at')}
        s, b = call('POST', '/rest/v1/pipe_records', d1, {**replay, 'remarks': f'replayed {RUN}', 'deleted_at': None},
                    'resolution=merge-duplicates')
        after = row('pipe_record', P3) or {}
        check('the author\'s replayed upsert is not refused, its remarks are applied, and the pipe stays deleted with who and why',
              s < 300 and after.get('remarks') == f'replayed {RUN}' and deletion('pipe_record', P3) == kept,
              f'HTTP {s} {m.short(b, 100)} {deletion("pipe_record", P3)}')
        s, b = call('PATCH', f'/rest/v1/drilling_events?id=eq.{E_NPT}', d1, {'deleted_at': '2026-12-13T13:00:00Z'}, 'return=representation')
        check('the phone\'s own soft delete of the office-deleted event is not refused and leaves the office\'s deletion as it was',
              s < 300 and deletion('drilling_event', E_NPT) == (e_at, e_by, e_why), f'HTTP {s} {deletion("drilling_event", E_NPT)}')
        for who, tok in (('an Administrator without the grant', plain.token), ('a Supervisor', sup), ('the author', d1)):
            s, b = rpc_restore(tok, 'pipe_record', P3)
            check(f'{who} cannot restore the office deletion: 42501', refused(s, b, '42501') and deletion('pipe_record', P3) == kept,
                  f'HTTP {s} {m.short(b, 100)}')
        s, b = rpc_delete(adm, 'pipe_record', P3, 'a second time')
        check('deleting it a second time is not an error and leaves the first deletion exactly as it was',
              s < 300 and deletion('pipe_record', P3) == kept, f'HTTP {s} {deletion("pipe_record", P3)}')

        # ---- a row deleted by its author offers no Restore (criteria 8, 15)
        s, b = call('PATCH', f'/rest/v1/pipe_records?id=eq.{P1}', d1, {'deleted_at': '2026-12-13T12:30:00Z'}, 'return=representation')
        check('set-up: the author deletes pipe 1 at the rig (not stamped: deleted_by and delete_reason stay null)',
              s < 300 and deletion('pipe_record', P1)[0] is not None and deletion('pipe_record', P1)[1:] == (None, None),
              f'HTTP {s} {deletion("pipe_record", P1)}')
        s, b = rpc_restore(adm, 'pipe_record', P1)
        check('the Super Administrator cannot restore a rig deletion: OD001, and it stays deleted',
              refused(s, b, 'OD001') and deletion('pipe_record', P1)[0] is not None, f'HTTP {s} {m.short(b, 120)}')
        check('the Super Administrator reopens the borehole', reopen(page))
        r1 = pipe_row(page, 1)
        check('the row deleted by its author is struck through and offers neither Restore nor Delete, even to a Super Administrator',
              struck(r1) and restore_btn(r1).count() == 0 and delete_btn(r1).count() == 0)
        check('totals follow a rig deletion as before: 1 pipe', stat(page, 'Pipes') == '1', str(stat(page, 'Pipes')))

        # ====================================================== 6. everyone else (criterion 15)
        print('\n== 6. everyone else ==', flush=True)
        for who, account in (('an Administrator WITHOUT the grant', plain), ('a Supervisor', sup_a), ('the author (a Driller)', author)):
            c2, other = office(account)
            check(f'{who} sees the live depth in the borehole list: 12.0 m, not the deleted pipe\'s 18.0 (RF-279)', *list_depth_is(other, '12.0'))
            opened = open_borehole(other)
            check(f'{who} opens the borehole on the dashboard', opened, body(other)[:80].replace('\n', ' | '))
            check(f'{who} sees neither Delete nor Restore, on any row',
                  opened and either(other).count() == 0, str(either(other).all_inner_texts()))
            o3 = pipe_row(other, 3)
            o3text = o3.inner_text() if o3.count() == 1 else ''
            check(f'{who} sees the office-deleted pipe struck through, with when and why',
                  opened and struck(o3) and REASON_PIPE in o3text and shows_time(other, o3, kept[0]),
                  o3text[:160].replace('\n', ' | ') or 'no row')
            # Criterion 15 as clarified on 2026-12-13: "who" is the deleter's name for those who may already
            # read the organization's profiles (Supervisors and Administrators). A crew role reads only its own
            # profile and sees "a Super Administrator" instead. No profile read is widened for this.
            s, readable = call('GET', '/rest/v1/profiles?select=id', account.token)
            read_ids = {r.get('id') for r in readable} if s == 200 and isinstance(readable, list) else None
            if account is author:
                check(f'{who} still reads no profile but their own (no profile read was widened to show the name)',
                      read_ids == {account.id}, f'HTTP {s} {m.short(sorted(read_ids) if read_ids is not None else readable, 120)}')
                check(f'{who} is shown "Records Manager" as who deleted it, and NOT the deleter\'s name',
                      opened and bool(admin_name) and 'Records Manager' in o3text and admin_name not in o3text,
                      o3text[:160].replace('\n', ' | ') or 'no row')
                check(f'... and the deleter\'s name is nowhere on the page {who} is shown',
                      opened and bool(admin_name) and admin_name not in body(other))
            else:
                check(f'set-up: {who} may read the deleter\'s profile, as before',
                      read_ids is not None and adm_id in read_ids, f'HTTP {s}')
                check(f'{who} is shown the deleter\'s name as who deleted it',
                      opened and bool(admin_name) and admin_name in o3text, o3text[:160].replace('\n', ' | ') or 'no row')
            check(f'{who} sees the pipe its author deleted struck through', opened and struck(pipe_row(other, 1)))
            check(f'{who} is still offered Edit on the live pipe, and not on the deleted ones',
                  opened and other.get_by_role('button', name='Edit pipe 2').count() == 1
                  and other.get_by_role('button', name='Edit pipe 3').count() == 0
                  and other.get_by_role('button', name='Edit pipe 1').count() == 0)
            if account is plain:
                # The Crew view (Administrators only) marks a Super Administrator and offers no way to change it.
                other.reload(wait_until='networkidle')
                other.wait_for_timeout(3000)
                other.get_by_role('button', name='Crew').click()

                def crew(a, view=other):
                    return view.locator('tr', has_text=a.email)

                listed = wait_for(other, lambda: crew(boss).count() == 1 and crew(plain).count() == 1)
                check('the Crew view lists the Super Administrator and the plain Administrator', listed)
                check('the Crew view marks the Super Administrator: their row says "Records Manager"',
                      listed and 'Records Manager' in crew(boss).inner_text(), crew(boss).inner_text()[:160].replace('\n', ' | ') if listed else '')
                check('... and marks nobody else: neither the plain Administrator\'s row nor the Supervisor\'s says so',
                      listed and 'Records Manager' not in crew(plain).inner_text()
                      and (crew(sup_a).count() == 0 or 'Records Manager' not in crew(sup_a).first.inner_text()))
                check('... and offers no way to change it: no button, checkbox, switch or option names "Records Manager"',
                      listed and other.get_by_role('button', name=re.compile('Records Manager', re.I)).count() == 0
                      and other.get_by_role('checkbox', name=re.compile('Records Manager', re.I)).count() == 0
                      and other.get_by_role('switch', name=re.compile('Records Manager', re.I)).count() == 0
                      and other.locator('option', has_text=re.compile('Records Manager', re.I)).count() == 0)
            c2.close()

        # ====================================================== restore (criteria 8, 14)
        print('\n== restore ==', flush=True)
        r3 = pipe_row(page, 3)
        restore_btn(r3).click()
        page.wait_for_timeout(800)
        confirm = page.get_by_role('button', name='Restore record', exact=True)
        check('Restore asks for confirmation ("Restore record")', confirm.count() == 1 and deletion('pipe_record', P3) == kept)
        if confirm.count() == 1:
            box = page.locator('[role="dialog"], [role="alertdialog"]').filter(has=confirm)
            box.get_by_role('button', name='Cancel').click()
            page.wait_for_timeout(800)
            check('cancelling the confirmation restores nothing', deletion('pipe_record', P3) == kept and struck(pipe_row(page, 3)))
            restore_btn(pipe_row(page, 3)).click()
            page.wait_for_timeout(800)
            confirm.click()
        back = wait_for(page, lambda: deletion('pipe_record', P3) == (None, None, None))
        check('confirmed, pipe 3 is live again: deleted_at, deleted_by and delete_reason are cleared', back, str(deletion('pipe_record', P3)))
        check('... and it kept the remarks its author sent while it was deleted', (row('pipe_record', P3) or {}).get('remarks') == f'replayed {RUN}')
        wait_for(page, lambda: not struck(pipe_row(page, 3)))
        r3 = pipe_row(page, 3)
        check('the row is no longer struck through, shows no reason, and offers Delete and Edit again',
              not struck(r3) and REASON_PIPE not in r3.inner_text() and delete_btn(r3).count() == 1 and restore_btn(r3).count() == 0
              and page.get_by_role('button', name='Edit pipe 3').count() == 1)
        text = body(page)
        check('totals follow the restore: measured depth 18.00 m, 2 pipes (pipe 1 is still deleted by its author), the water strike is announced again',
              (stat(page, 'Measured depth'), stat(page, 'Pipes')) == ('18.00 m', '2') and 'Water struck at 18.0m' in text,
              str((stat(page, 'Measured depth'), stat(page, 'Pipes'))))

        c2, lst = office(boss)
        check('totals follow the restore: the borehole list shows 18.0 m again (RF-279)', *list_depth_is(lst, '18.0'))
        c2.close()

        restore_btn(event_row(page, T_NPT)).click()
        page.wait_for_timeout(800)
        if confirm.count() == 1:
            confirm.click()
        back = wait_for(page, lambda: deletion('drilling_event', E_NPT) == (None, None, None))
        check('the event is restored', back, str(deletion('drilling_event', E_NPT)))
        wait_for(page, lambda: stat(page, 'Downtime') == '1.5 hrs')
        check('totals follow the restore: downtime 1.5 hrs and 2 events', stat(page, 'Downtime') == '1.5 hrs' and 'events (2)' in body(page).lower(),
              str(stat(page, 'Downtime')))
        xl, pdf = export(page, 'Excel'), export(page, 'PDF')
        check('the Excel export includes the restored pipe and event again', FM[3] in xl and T_NPT in xl and FM[1] not in xl)
        check('the PDF export includes the restored pipe and event again', FM[3] in pdf and T_NPT in pdf and FM[1] not in pdf)
        page.screenshot(path=f'{OUT}/office-delete-restored.png', full_page=True)

        # ---- audit of the delete and the restore (criterion 9), from the database and as an Administrator reads it
        rows = audit(f"target = {tf.text_lit('pipe_record:' + P3)}")
        actions = [a['action'] for a in rows]
        check('the audit log holds one delete and one restore for the pipe, in that order (the refused and no-change calls wrote none)',
              actions == ['record.office_delete', 'record.office_restore'], str(actions))
        if len(rows) == 2:
            dele, rest = rows
            check('the delete\'s audit row: actor, organization, borehole and reason',
                  dele['actor_id'] == adm_id and dele['org_id'] == F and (dele['details'] or {}).get('borehole_id') == BH
                  and (dele['details'] or {}).get('reason') == REASON_PIPE, m.short(dele, 200))
            check('the restore\'s audit row keeps the fact of the deletion: reason, deleted_by and deleted_at',
                  rest['actor_id'] == adm_id and rest['org_id'] == F and (rest['details'] or {}).get('reason') == REASON_PIPE
                  and (rest['details'] or {}).get('deleted_by') == adm_id and bool((rest['details'] or {}).get('deleted_at')), m.short(rest, 200))
        s, seen_rows = call('GET', f'/rest/v1/audit_log?select=action&target=eq.pipe_record:{P3}&order=id.asc', plain.token)
        check('an Administrator of the organization reads both rows in the audit log',
              s == 200 and isinstance(seen_rows, list) and [a['action'] for a in seen_rows] == ['record.office_delete', 'record.office_restore'],
              f'HTTP {s} {m.short(seen_rows)}')
        s, seen_rows = call('GET', f'/rest/v1/audit_log?select=action&target=eq.pipe_record:{P3}', s_admin.token)
        check('the Administrator of another organization reads neither', s == 200 and seen_rows == [], f'HTTP {s} {m.short(seen_rows)}')
        ctx.close()

        # ====================================================== 7. the console (criteria 16, 3, 4)
        print('\n== 7. the platform console ==', flush=True)
        f_name = tf.query(f'select name from public.organizations where id = {tf.uid(F)}')[0]['name']
        cctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        console = cctx.new_page()
        console.on('pageerror', lambda e: errs.append(str(e)))

        def member(account):
            return console.locator('section:has(h2:text("Members")) tbody tr', has_text=account.email)

        def make(account):
            return member(account).get_by_role('button', name='Make Records Manager', exact=True)

        def remove(account):
            return member(account).get_by_role('button', name='Remove Records Manager', exact=True)

        def controls(account):
            return make(account).count(), remove(account).count()

        def open_org():
            console.goto(app + '/platform.html', wait_until='networkidle')
            if console.locator('input[placeholder="Email"]').count() == 1:
                console.fill('input[placeholder="Email"]', pa.email)
                console.fill('input[placeholder="Password"]', pa.secret)
                console.get_by_role('button', name='Sign in').click()
            try:
                console.get_by_role('button', name=f_name, exact=True).first.click(timeout=20000)
                member(boss).first.wait_for(state='visible', timeout=20000)
                return True
            except Exception:
                return False

        def asked(accept):
            """Answer the console's confirmation; its message, or None when none appeared."""
            try:
                return _target.answer_dialog(console, accept=accept, timeout=5000)
            except Exception:
                return None

        def press(button):
            """Click a control that must be there; False when it is not."""
            if button.count() != 1:
                return False
            button.click()
            return True

        check('the platform administrator opens the founding organization in the console and sees its members', open_org())
        wait_for(console, lambda: controls(boss) == (0, 1))
        check('the console shows who is a Super Administrator: that member\'s row offers "Remove Records Manager" and not "Make"',
              controls(boss) == (0, 1), str(controls(boss)))
        for who, account in (('an active Administrator without the grant', plain), ('another active Administrator without the grant', lapsing)):
            check(f'the row of {who} offers "Make Records Manager" and not "Remove"', controls(account) == (1, 0), str(controls(account)))
        for who, account in (('a Supervisor', sup_a), ('a Driller', author)):
            check(f'the row of {who} offers neither', member(account).count() == 1 and controls(account) == (0, 0), str(controls(account)))

        before = supers(F)
        question = asked(False) if press(make(lapsing)) else None
        console.wait_for_timeout(1500)
        check('"Make Records Manager" asks for confirmation, and declining it gives nothing',
              question is not None and supers(F) == before and controls(lapsing) == (1, 0), m.short(question))
        question = asked(True) if press(make(lapsing)) else None
        given = wait_for(console, lambda: supers(F) == before | {lapsing.id})
        check('confirmed, the member is a Super Administrator', question is not None and given, m.short(supers(F)))
        wait_for(console, lambda: controls(lapsing) == (0, 1))
        check('... and their row now offers "Remove Records Manager" and not "Make"', controls(lapsing) == (0, 1), str(controls(lapsing)))
        check('... and is_org_super_admin answers true to them', is_super(lapsing, F) is True, str(is_super(lapsing, F)))
        s, b = rpc_delete(lapsing.token, 'drilling_event', E_NOTE, f'By the one made in the console {RUN}')
        check('... and they can now delete a record from the office', s < 300 and deletion('drilling_event', E_NOTE)[1] == lapsing.id,
              f'HTTP {s} {m.short(b)} {deletion("drilling_event", E_NOTE)}')
        rows = audit(f"action like 'super_admin.%' and target = {tf.text_lit(lapsing.id)}")
        check('the grant is in the audit log: super_admin.grant, the organization, target the member, actor the platform administrator',
              [(a['action'], a['org_id'], a['actor_id']) for a in rows] == [('super_admin.grant', F, pa.id)], m.short(rows, 300))

        # ---- the grant ends with the role (criterion 3) and does not come back
        fx.set_membership_status(lapsing, F, 'deactivated')
        check('deactivated, the member is no Super Administrator any more', supers(F) == before, m.short(supers(F)))
        s, b = rpc_restore(lapsing.token, 'drilling_event', E_NOTE)
        check('... and is refused by the API: 42501, the record stays deleted',
              refused(s, b, '42501') and deletion('drilling_event', E_NOTE)[1] == lapsing.id, f'HTTP {s} {m.short(b)}')
        rows = audit(f"action like 'super_admin.%' and target = {tf.text_lit(lapsing.id)}")
        check('... and the end of the grant is in the audit log: one super_admin.revoke for the organization, with no actor (nobody was signed in)',
              [(a['action'], a['org_id'], a['actor_id']) for a in rows] == [('super_admin.grant', F, pa.id), ('super_admin.revoke', F, None)],
              m.short(rows, 300))
        check('the console is opened again', open_org())
        check('the row of a deactivated Administrator offers neither "Make" nor "Remove"',
              member(lapsing).count() == 1 and controls(lapsing) == (0, 0), str(controls(lapsing)))
        s, b = set_super(pa.token, F, lapsing, True)
        check('the grant cannot be given to a deactivated Administrator: 22023', refused(s, b, '22023') and supers(F) == before, f'HTTP {s} {m.short(b)}')
        fx.set_membership_status(lapsing, F, 'active')
        lapsing.sign_in()
        check('active again, the Administrator does not have the grant back', supers(F) == before and is_super(lapsing, F) is False,
              f'{m.short(supers(F))} / {is_super(lapsing, F)}')
        s, b = rpc_restore(lapsing.token, 'drilling_event', E_NOTE)
        check('... and is still refused by the API: 42501', refused(s, b, '42501') and deletion('drilling_event', E_NOTE)[0] is not None,
              f'HTTP {s} {m.short(b)}')
        s, b = rpc_restore(adm, 'drilling_event', E_NOTE)
        check('another Super Administrator restores what a former one deleted', s < 300 and deletion('drilling_event', E_NOTE) == (None, None, None),
              f'HTTP {s} {m.short(b)}')

        # ---- given again and taken away in the console
        check('the console is opened again', open_org())
        wait_for(console, lambda: controls(lapsing) == (1, 0))
        check('the row of the reactivated Administrator offers "Make Records Manager" again', controls(lapsing) == (1, 0), str(controls(lapsing)))
        if press(make(lapsing)):
            asked(True)
        wait_for(console, lambda: controls(lapsing) == (0, 1))
        check('set-up: the grant is given again in the console', supers(F) == before | {lapsing.id}, m.short(supers(F)))
        question = asked(False) if press(remove(lapsing)) else None
        console.wait_for_timeout(1500)
        check('"Remove Records Manager" asks for confirmation, and declining it takes nothing away',
              question is not None and supers(F) == before | {lapsing.id} and controls(lapsing) == (0, 1), m.short(question))
        question = asked(True) if press(remove(lapsing)) else None
        taken = wait_for(console, lambda: supers(F) == before)
        check('confirmed, the member is no Super Administrator any more', question is not None and taken, m.short(supers(F)))
        wait_for(console, lambda: controls(lapsing) == (1, 0))
        check('... their row offers "Make Records Manager" again, and the other Super Administrator\'s row is as it was',
              controls(lapsing) == (1, 0) and controls(boss) == (0, 1), f'{controls(lapsing)} {controls(boss)}')
        check('... and is_org_super_admin answers false to them', is_super(lapsing, F) is False, str(is_super(lapsing, F)))
        rows = audit(f"action like 'super_admin.%' and target = {tf.text_lit(lapsing.id)}")
        check('the audit log holds the four changes of this member, in order, the last by the platform administrator',
              [(a['action'], a['actor_id']) for a in rows] == [('super_admin.grant', pa.id), ('super_admin.revoke', None),
                                                               ('super_admin.grant', pa.id), ('super_admin.revoke', pa.id)], m.short(rows, 300))
        cctx.close()

        # ---- a non-platform account in the console gets none of it
        octx = browser.new_context(viewport={'width': 1440, 'height': 900})
        outsider = octx.new_page()
        outsider.goto(app + '/platform.html', wait_until='networkidle')
        outsider.fill('input[placeholder="Email"]', boss.email)
        outsider.fill('input[placeholder="Password"]', boss.secret)
        outsider.get_by_role('button', name='Sign in').click()
        outsider.wait_for_timeout(5000)
        check('a Super Administrator opening the console sees no member and neither button',
              outsider.get_by_role('button', name=re.compile('Records Manager')).count() == 0
              and plain.email not in outsider.inner_text('body'), m.short(outsider.inner_text('body')))
        octx.close()

        # ====================================================== 8. a read-only organization (criteria 7, 15)
        print('\n== 8. a read-only organization ==', flush=True)
        sd = s_driller.token
        s, b = call('POST', '/rest/v1/boreholes', sd, {
            'id': S_BH, 'name': S_BH_NAME, 'project': 'Office delete test', 'client': 'C', 'rig_name': 'Rig #2',
            'target_depth': 100, 'current_depth': 12, 'default_pipe_length': 6, 'bit_diameter': 8.5,
            'bit_type': 'DTH Hammer - Button Bit', 'status': 'active', 'created_by': s_driller.id, 'org_id': S,
            'recorded_at': '2026-12-13T07:00:00Z'})
        ok = s in (200, 201)
        for n, pid in ((1, S_P1), (2, S_P2)):
            s, b = call('POST', '/rest/v1/pipe_records', sd, {
                'id': pid, 'borehole_id': S_BH, 'pipe_number': n, 'start_depth': (n - 1) * 6, 'end_depth': n * 6,
                'pipe_length': 6, 'formation': 'Clay', 'created_by': s_driller.id, 'org_id': S,
                'recorded_at': f'2026-12-13T0{6 + n}:30:00Z'})
            ok = ok and s in (200, 201)
        check('set-up: the second organization\'s Driller logs a borehole and two pipes', ok, f'HTTP {s} {m.short(b)}')
        st = s_admin.token
        s, b = rpc_delete(st, 'pipe_record', S_P1, REASON_RO)
        ro_kept = deletion('pipe_record', S_P1, st)
        check('set-up: with full access, the second organization\'s Super Administrator deletes pipe 1',
              s < 300 and ro_kept[1:] == (s_admin.id, REASON_RO), f'HTTP {s} {m.short(b)} {ro_kept}')
        s, b = rpc_delete(adm, 'pipe_record', S_P2, 'not my organization')
        check('the founding organization\'s Super Administrator cannot delete the second organization\'s record: 42501',
              refused(s, b, '42501') and live_and_unstamped('pipe_record', S_P2, st), f'HTTP {s} {m.short(b)}')

        def second_subscription(ends):
            # Never the founding organization's (the same guard as subscriptions_e2e.py).
            tf.sql(f"update public.subscriptions set status = 'active', ends_at = {ends} where org_id = {tf.uid(S)}"
                   ' and org_id in (select id from public.organizations where not is_founding);')
            return tf.query(f'select public.org_access({tf.uid(S)}) as access')[0]['access']

        access = second_subscription("now() - interval '30 days'")
        check('set-up: the second organization\'s subscription ended a month ago: its access is read_only', access == 'read_only', str(access))
        s, b = rpc_delete(st, 'pipe_record', S_P2, 'while read-only')
        check('read-only: its Super Administrator cannot delete: SS002, nothing changes',
              refused(s, b, 'SS002') and live_and_unstamped('pipe_record', S_P2, st), f'HTTP {s} {m.short(b)}')
        s, b = rpc_restore(st, 'pipe_record', S_P1)
        check('read-only: its Super Administrator cannot restore: SS002, the record stays deleted with who and why',
              refused(s, b, 'SS002') and deletion('pipe_record', S_P1, st) == ro_kept, f'HTTP {s} {m.short(b)}')
        s, b = rpc_delete(s_sup.token, 'pipe_record', S_P2, 'while read-only')
        check('read-only: a Supervisor is told 42501, not SS002 (who comes first)', refused(s, b, '42501'), f'HTTP {s} {m.short(b)}')
        s, b = rpc_delete(st, 'pipe_record', S_P2, '   ')
        check('read-only: nothing is deleted with a blank reason either', s >= 400 and code_of(b) in ('SS002', '22023')
              and live_and_unstamped('pipe_record', S_P2, st), f'HTTP {s} {m.short(b)}')
        rctx, ro = office(s_admin)
        opened = open_borehole(ro, S_BH_NAME, S)
        check('read-only: the Super Administrator opens the borehole on the dashboard', opened, body(ro)[:80].replace('\n', ' | '))
        check('read-only: the Super Administrator sees neither Delete nor Restore, on any row',
              opened and either(ro).count() == 0, str(either(ro).all_inner_texts()))
        ro1 = pipe_row(ro, 1)
        check('read-only: the office-deleted pipe is still shown struck through, with why',
              opened and struck(ro1) and REASON_RO in ro1.inner_text(), ro1.inner_text()[:160].replace('\n', ' | ') if ro1.count() == 1 else 'no row')
        access = second_subscription('null')
        check('set-up: the subscription has no end date again: access is full', access == 'full', str(access))
        check('full again: the Super Administrator reopens the borehole and is offered Restore on the deleted pipe and Delete on the live one',
              reopen(ro, S_BH_NAME, S) and restore_btn(pipe_row(ro, 1)).count() == 1 and delete_btn(pipe_row(ro, 2)).count() == 1)
        s, b = rpc_restore(st, 'pipe_record', S_P1)
        check('full again: the restore goes through', s < 300 and deletion('pipe_record', S_P1, st) == (None, None, None), f'HTTP {s} {m.short(b)}')
        rctx.close()

        # ====================================================== the right ends with the role, and the Crew view says so (RF-302, RF-303)
        print('\n== a Records Manager is given another role in the Crew view ==', flush=True)
        STOPS = 'They also stop being a Records Manager. Changing them back to Administrator does not return it.'
        s, b = set_super(pa.token, F, lapsing, True)
        check('set-up: the platform administrator makes a second Administrator a Records Manager',
              s < 300 and supers(F) == before | {lapsing.id}, f'HTTP {s} {m.short(supers(F))}')
        cctx2, crew_page = office(plain)
        crew_page.get_by_role('button', name='Crew').click()
        theirs = crew_page.locator('tr', has_text=lapsing.email)
        marked = wait_for(crew_page, lambda: theirs.count() == 1 and 'Records Manager' in theirs.inner_text())
        check('set-up: the Crew view marks them', marked)

        def to_role(role, accept=True):
            theirs.locator('select').select_option(role)
            question = _target.answer_dialog(crew_page, accept=accept)
            crew_page.wait_for_timeout(1500)
            return question

        question = to_role('Supervisor', accept=False)
        check('RF-302 the question says that they stop being a Records Manager and that changing back does not return it',
              STOPS in question, question)
        check('... and answering No takes nothing away', supers(F) == before | {lapsing.id} and m.memberships(lapsing.id) == [(F, 'Administrator', 'active')],
              f'{m.short(supers(F))} {m.memberships(lapsing.id)}')
        question = to_role('Supervisor')
        ended = wait_for(crew_page, lambda: supers(F) == before)
        check('RF-302 it is true: confirmed, the right is gone and the server says so to them',
              STOPS in question and ended and is_super(lapsing, F) is False, f'{m.short(supers(F))} / {is_super(lapsing, F)}')
        said = wait_for(crew_page, lambda: 'is now a Supervisor. It applies at once.' in body(crew_page))
        check('RF-303 the notice says that the new role applies at once', said, body(crew_page)[:300].replace('\n', ' | '))
        s, b = rpc_delete(lapsing.token, 'pipe_record', P2, 'with the token from before the change')
        check('RF-303 it is true: the session they already had is refused at once (42501), nothing changes',
              refused(s, b, '42501') and live_and_unstamped('pipe_record', P2), f'HTTP {s} {m.short(b)}')
        wait_for(crew_page, lambda: theirs.count() == 1 and 'Records Manager' not in theirs.inner_text())
        question = to_role('Administrator')
        back = wait_for(crew_page, lambda: m.memberships(lapsing.id) == [(F, 'Administrator', 'active')])
        check('RF-302 changed back to Administrator: the question no longer speaks of the right, and it has not returned',
              STOPS not in question and 'Records Manager' not in question and back and supers(F) == before
              and is_super(lapsing, F) is False, f'{question!r} {m.short(supers(F))} / {is_super(lapsing, F)}')
        crew_page.reload(wait_until='networkidle')
        crew_page.get_by_role('button', name='Crew').click()
        wait_for(crew_page, lambda: theirs.count() == 1)
        crew_page.wait_for_timeout(3000)
        check('... and their row is not marked', theirs.count() == 1 and 'Records Manager' not in theirs.inner_text(),
              theirs.inner_text()[:160].replace('\n', ' | ') if theirs.count() == 1 else 'no row')
        cctx2.close()

        check('no JS errors', not errs, m.short(errs[:2]))
        browser.close()

    # ====================================================== 9. the grants are taken away (criteria 1, 4, 19)
    print('\n== 9. the grants are taken away ==', flush=True)
    s, b = set_super(pa.token, F, boss, False)
    check('the platform administrator takes the grant away again', s < 300 and supers(F) == base, f'HTTP {s} {m.short(supers(F))}')
    check('is_org_super_admin answers false to the former Super Administrator', is_super(boss, F) is False, str(is_super(boss, F)))
    s, b = rpc_delete(adm, 'pipe_record', P2, 'after the grant was taken away')
    check('... who is refused by the API from then on: 42501, nothing changes',
          refused(s, b, '42501') and live_and_unstamped('pipe_record', P2), f'HTTP {s} {m.short(b)}')
    rows = audit(f"action like 'super_admin.%' and target = {tf.text_lit(boss.id)}")
    check('the audit log holds one grant and one revoke for them, both by the platform administrator (giving it twice wrote nothing)',
          [(a['action'], a['org_id'], a['actor_id']) for a in rows] == [('super_admin.grant', F, pa.id), ('super_admin.revoke', F, pa.id)],
          m.short(rows, 300))
    s, b = set_super(pa.token, S, s_admin, False)
    check('the second organization\'s grant is taken away too', s < 300 and supers(S) == set(), f'HTTP {s} {m.short(supers(S))}')


if __name__ == '__main__':
    m.run(checks)
