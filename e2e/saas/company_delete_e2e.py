"""Deleting a company from the platform console (task D-2), with real sign-ins,
against the project named by _target: criterion 7 through the console and
criterion 4 over real HTTP, with 1, 3, 5 and 6 as a real client meets them.

  1. who is refused over HTTP, and that nobody gives themselves the super level
  2. the console of a platform administrator WITHOUT the super level: no button
  3. the console of a super platform administrator: "Delete company", the
     dialog, a failure shown, the deletion, the "Deleted organizations" list
  4. locked out: records, photos, member management, an invitation accepted, a
     subscription reactivated; a member of another organization is not affected
  5. the deleted list for an administrator without the super level: no button
  6. Restore behind the confirmation, and everything as it was
  7. the audit rows, and that the reason stays in the console
  8. the console still opens when the migration is missing

ONLY the fixture's second organization is ever deleted (tenant_fixture.py
creates and removes it), by accounts this run creates:

  pa   a platform administrator without the super level
  su   a super platform administrator; the level is set through the database,
       as the owner does
  sa / ss / sd / dual   Administrator, Supervisor, Driller of the second
       organization; dual is also a Driller of the founding one
  fv   a Driller of the founding organization, invited during the deletion

That the founding organization is refused is tried in the database tests
(supabase/tests/sql/67_company_delete.sql) and NOT here: if the rule were
broken, this run would lock out everyone on the project.

WHAT IS LEFT BEHIND: nothing. In a `finally` the deletion is undone in the
database, pa and su leave platform_admins, this run's audit rows go, and the
fixture's tear-down removes the rest and compares with the state before.

THE HOOKS THE CONSOLE IS EXPECTED TO OFFER (criterion 7; platform.html)
  - the existing section with the heading "Organizations", its names being
    buttons; a deleted organization is not in it;
  - a <section> with a heading named exactly "Deleted organizations", only
    while there is one, with a <tr> per organization holding its name, when
    (the browser's toLocaleString()/toLocaleDateString(), or YYYY-MM-DD), the
    email of who, and the reason;
  - in that row, for a super platform administrator only, a button whose name
    starts with "Restore", behind the console's existing confirmation
    (role="alertdialog", _target.answer_dialog), which names the organization;
  - on an organization's page, for a super platform administrator only, a
    button named exactly "Delete company". It opens a role="dialog" that names
    the organization and holds the textboxes "Reason" and "Company name", and
    the buttons "Cancel" and "Delete company", the latter disabled until the
    reason has 1 to 500 characters after trimming and the name is exact;
  - when the server refuses, its message is shown on the page or in the dialog,
    also when the dialog was asked to close while the request ran.

Needs DRILL_E2E_DB_URL and DRILL_E2E_SERVICE_ROLE_KEY (see tenant_fixture.py).

Run:  python3 e2e/saas/company_delete_e2e.py    (exit 0 only if every check passes)
"""
import members_e2e as m  # first: it puts e2e/ on the path and imports _target
from members_e2e import check, fx

import _target
import json
import re
import urllib.error
import urllib.request
import uuid

import tenant_fixture as tf
from dashboard_orgs_e2e import signed_in
from platform_e2e import console
from playwright.sync_api import sync_playwright

# The outside tester's organization on staging. Nothing here may touch it.
TESTER_ORG = 'f3faa6f3-c278-4246-80fd-2848ba2b47b5'
BUCKET = tf.BUCKET
JPEG = b'\xff\xd8\xff\xe0' + b'company delete e2e' + b'\xff\xd9'
REASON = f'Contract ended {fx.run}'
errs = []


def rpc(name, account, **args):
    """(status, error code or None, body) of one call; account None: signed out."""
    status, raw = tf.request('POST', f'/rest/v1/rpc/{name}', token=account and account.token, body=args)
    body = tf.parse(raw)
    return status, body.get('code') if isinstance(body, dict) else None, body


def code(body):
    return body.get('code') if isinstance(body, dict) else None


def deleted(org):
    """The deletion of `org` in the database, or None."""
    rows = tf.query(f'select deleted_at, deleted_by, reason from public.organization_deletions where org_id = {tf.uid(org)}')
    return rows[0] if rows else None


def picture(org):
    """Everything of the organization a deletion must leave alone."""
    o = tf.uid(org)
    parts = [f"select 'organizations' as what, md5(t::text) as d from public.organizations t where id = {o}"]
    parts += [f"select '{t}', md5(x::text) from public.{t} x where org_id = {o}" for t in ('memberships', 'subscriptions') + tf.RECORD_TABLES]
    parts += [f"select 'photos', md5(concat_ws('|', name, owner, metadata ->> 'eTag')) from storage.objects"
              f" where bucket_id = {tf.text_lit(BUCKET)} and name like {tf.text_lit(str(org) + '/%')}",
              f"select 'accounts', md5(concat_ws('|', id, email, banned_until, encrypted_password)) from auth.users"
              f' where id in (select user_id from public.memberships where org_id = {o})']
    return sorted((r['what'], r['d']) for r in tf.query(' union all '.join(parts)))


def upload(account, path):
    status, raw = tf.request('POST', f'/storage/v1/object/{BUCKET}/{path}', token=account.token, data=JPEG,
                             headers={'Content-Type': 'image/jpeg'})
    return status, tf.parse(raw)


def downloads(account, path):
    return tf.request('GET', f'/storage/v1/object/authenticated/{BUCKET}/{path}', token=account.token) == (200, JPEG)


def photo_answer(account, path, query=''):
    """One download, with what tells a cached answer from the server's own:
    (status, 'cf-cache-status / age / cache-control'). Nothing of the request is returned."""
    req = urllib.request.Request(f'{_target.URL}/storage/v1/object/authenticated/{BUCKET}/{path}{query}',
                                 headers={'apikey': _target.KEY, 'Authorization': f'Bearer {account.token}'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            status, headers = r.status, r.headers
            r.read()
    except urllib.error.HTTPError as e:
        status, headers = e.code, e.headers
    return status, ' / '.join(str(headers.get(h)) for h in ('cf-cache-status', 'age', 'cache-control'))


def send_borehole(author, org, name):
    """One upload as the field app makes it. (status, body, id)"""
    rid = str(uuid.uuid4())
    m.made.append(rid)
    status, body = m.rest('POST', '/boreholes', author, {
        'id': rid, 'created_by': author.id, 'recorded_at': '2026-12-15T08:00:00Z', 'name': name, 'project': 'company delete e2e', 'org_id': org})
    return status, body, rid


def section(page, heading):
    return page.locator('section', has=page.get_by_role('heading', name=heading, exact=True))


def wait_for(page, cond, seconds=15):
    for _ in range(seconds * 4):
        if cond():
            return True
        page.wait_for_timeout(250)
    return bool(cond())


def to_list(page):
    """Back to the first page of the console, with its organizations loaded."""
    back = page.get_by_role('button', name='← All organizations')
    if back.count() == 1:
        back.click()
    live = section(page, 'Organizations')
    return wait_for(page, lambda: live.count() == 1 and live.locator('tbody button').count() > 0)


def open_org(page, name):
    to_list(page)
    section(page, 'Organizations').get_by_role('button', name=name, exact=True).click()
    return wait_for(page, lambda: page.get_by_role('heading', name=name, exact=True).count() == 1
                    and page.get_by_role('heading', name='Members', exact=True).count() == 1)


def delete_button(page):
    """The button on the organization's page (not the dialog's)."""
    return page.locator('button:not([role="dialog"] button)').filter(has_text=re.compile(r'^\s*Delete company\s*$', re.I))


def shows_time(page, text, iso):
    return page.evaluate(
        """([text, iso]) => { const d = new Date(iso); const pad = (n) => String(n).padStart(2, '0');
           const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
           return [d.toLocaleString(), d.toLocaleDateString(), ymd, iso.slice(0, 10)].some(s => text.includes(s)) }""", [text, iso])


def checks():
    F, S, name = fx.founding, fx.second, fx.second_name
    if not check('set-up: neither organization of this run is the tester\'s, and the one to be deleted is not the founding one',
                 TESTER_ORG not in (F, S) and S != F):
        return
    there = tf.query("select to_regclass('public.organization_deletions') is not null as there")[0]['there']
    if not check('set-up: the migration saas_platform_super is applied to the tested project', there):
        return
    deletions = "select md5(d::text) as d from public.organization_deletions d order by 1"
    found = tf.query(deletions)
    pa, su = fx._create_account('pa'), fx._create_account('su')
    for account in (pa, su):
        fx.remove_membership(account, F)   # RF-160: the Auth admin API mirrors it into the founding organization
    try:
        tf.sql(f'insert into public.platform_admins (user_id) values ({tf.uid(pa.id)}), ({tf.uid(su.id)});'
               f' update public.platform_admins set is_super = true where user_id = {tf.uid(su.id)};')
        check('set-up: two platform administrators with no membership, one with the super level',
              pa.sign_in() and su.sign_in() and m.memberships(pa.id) == [] and m.memberships(su.id) == [])
        _checks(F, S, name, pa, su)
    finally:
        ids = tf.uids([a.id for a in fx.accounts.values() if a.id])
        tf.sql(f'delete from public.organization_deletions where org_id = {tf.uid(S)};'
               f' delete from public.platform_admins where user_id in ({tf.uid(pa.id)}, {tf.uid(su.id)});'
               f' delete from public.audit_log where actor_id = any({ids}) or org_id = {tf.uid(S)};')
        left = tf.query(deletions)
        check('organization_deletions: identical to before the run', left == found, f'{len(found)} before, {len(left)} after')


def _checks(F, S, name, pa, su):
    sa, ss, sd, dual, fv = fx['sa'], fx['ss'], fx['sd'], fx['dual'], fx['fv']
    others_deleted = tf.query(f'select count(*) as n from public.organization_deletions where org_id <> {tf.uid(S)}')[0]['n']

    print('\n== the records and photos ==', flush=True)
    s, b, well = send_borehole(sd, S, f'TISO {fx.run} company well')
    check('set-up: a Driller of the second organization uploads a borehole', s in (200, 201), f'HTTP {s} {m.short(b)}')
    photo, f_photo = f'{S}/{sd.id}/d2-{fx.run}.jpg', f'{F}/{dual.id}/d2-{fx.run}.jpg'
    check('set-up: ... and a photo', upload(sd, photo)[0] == 200 and downloads(sd, photo) and downloads(sa, photo))
    # Never downloaded before the deletion, so no cache anywhere can hold it.
    unseen = f'{S}/{sd.id}/d2-{fx.run}-unseen.jpg'
    check('set-up: ... and another one, which nobody downloads yet', upload(sd, unseen)[0] == 200)
    check('set-up: its Administrator and Supervisor read the borehole', m.sees(sa, well) and m.sees(ss, well))

    print('\n== 1. who is refused ==', flush=True)
    for account, want in ((su, True), (pa, False), (sa, False), (sd, False)):
        s, _, b = rpc('is_platform_super_admin', account)
        check(f'is_platform_super_admin() answers {want} to {account.label}', s == 200 and b is want, f'HTTP {s} {m.short(b)}')
    for who, account in (('a platform administrator without the super level', pa), ('the organization\'s own Administrator', sa),
                         ('its Driller', sd)):
        got = [rpc('platform_delete_organization', account, p_org=S, p_reason='not allowed')[:2],
               rpc('platform_restore_organization', account, p_org=S)[:2],
               rpc('platform_delete_organization', account, p_org=str(uuid.uuid4()), p_reason=' ')[:2]]
        check(f'{who} is refused by delete and restore, before any other check: 403, 42501', got == [(403, '42501')] * 3, m.short(got))
    got = [rpc('platform_delete_organization', None, p_org=S, p_reason='x')[0], rpc('platform_restore_organization', None, p_org=S)[0],
           rpc('platform_deleted_organizations', None)[0]]
    check('a signed-out client cannot call any of the three', all(g in (401, 403, 404) for g in got), f'HTTP {got}')
    check('the organization\'s Administrator is refused the deleted list: 42501', rpc('platform_deleted_organizations', sa)[:2] == (403, '42501'))
    for what, args in (('a blank reason', {'p_org': S, 'p_reason': '   '}), ('a reason of 501 characters', {'p_org': S, 'p_reason': 'r' * 501}),
                       ('an organization that does not exist', {'p_org': str(uuid.uuid4()), 'p_reason': 'x'})):
        s, c, b = rpc('platform_delete_organization', su, **args)
        check(f'the super platform administrator with {what}: 22023', s == 400 and c == '22023', f'HTTP {s} {m.short(b)}')
    for account in (pa, sa, sd):
        s, b = m.rest('PATCH', f'/platform_admins?user_id=eq.{account.id}', account, {'is_super': True})
        s2, b2 = m.rest('POST', '/platform_admins', account, {'user_id': account.id, 'is_super': True})
        check(f'{account.label} cannot give themselves the super level', code(b) == '42501' and code(b2) == '42501'
              and not tf.query(f'select 1 from public.platform_admins where user_id = {tf.uid(account.id)} and is_super'), f'HTTP {s}/{s2} {m.short(b)}')
    check('nothing of this deleted anything', deleted(S) is None)

    with sync_playwright() as p:
        browser = p.chromium.launch()
        before = picture(S)

        print('\n== 2. the console without the super level ==', flush=True)
        plain = console(browser, pa, errs)
        check('it opens the organization\'s page', open_org(plain, name))
        plain.wait_for_timeout(1500)
        check('... which offers no "Delete company"', delete_button(plain).count() == 0)

        print('\n== 3. the console of a super platform administrator ==', flush=True)
        page = console(browser, su, errs)
        to_list(page)
        page.wait_for_timeout(1000)
        check('"Deleted organizations" is shown only when there is one', (section(page, 'Deleted organizations').count() == 1) == (others_deleted > 0),
              f'{others_deleted} other deleted organization(s) on the project')
        check('the organization is in the Organizations list and its page opens', open_org(page, name))
        offered = wait_for(page, lambda: delete_button(page).count() == 1)
        if not check('its page offers "Delete company"', offered):
            return
        delete_button(page).click()
        dlg = page.get_by_role('dialog')
        if not check('it opens a dialog naming the company', wait_for(page, lambda: dlg.count() == 1) and name in dlg.inner_text()):
            return
        reason, typed = (dlg.get_by_role('textbox', name=n, exact=True) for n in ('Reason', 'Company name'))
        go, cancel = (dlg.get_by_role('button', name=n, exact=True) for n in ('Delete company', 'Cancel'))
        if not check('the dialog has the textboxes "Reason" and "Company name" and the buttons "Cancel" and "Delete company"',
                     [x.count() for x in (reason, typed, go, cancel)] == [1] * 4, str([x.count() for x in (reason, typed, go, cancel)])):
            return
        for what, r, n, want in (('with nothing entered', '', '', False), ('with a reason only', REASON, '', False), ('with the name only', '', name, False),
                                 ('with a reason of spaces', '    ', name, False), ('with the name in another case', REASON, name.upper(), False),
                                 ('with part of the name', REASON, name[:-1], False), ('with both', REASON, name, True)):
            reason.fill(r)
            typed.fill(n)
            page.wait_for_timeout(150)
            check(f'the confirm button is {"enabled" if want else "disabled"} {what}', go.is_enabled() == want)
        reason.fill('')
        reason.focus()
        page.keyboard.insert_text('r' * 501)
        page.wait_for_timeout(150)
        check('a reason of 501 characters cannot be sent: the box stops at 500, or the button is disabled',
              len(reason.input_value()) <= 500 or go.is_disabled(), f'{len(reason.input_value())} characters')
        reason.fill(REASON)
        cancel.click()
        check('Cancel closes the dialog and deletes nothing', wait_for(page, lambda: dlg.count() == 0) and deleted(S) is None)

        forced = f'Forced refusal {fx.run}'
        page.route('**/rest/v1/rpc/platform_delete_organization', lambda route: route.fulfill(
            status=400, content_type='application/json', body=json.dumps({'code': '22023', 'message': forced, 'details': None, 'hint': None})))
        delete_button(page).click()
        wait_for(page, lambda: dlg.count() == 1)
        reason.fill(REASON)
        typed.fill(name)
        go.click()
        check('when the server refuses, its message is shown', wait_for(page, lambda: page.get_by_text(forced).count() > 0) and deleted(S) is None)
        page.unroute('**/rest/v1/rpc/platform_delete_organization')
        if dlg.count() == 1:
            cancel.click()
            wait_for(page, lambda: dlg.count() == 0)

        # A close request that is no key press, such as Back on an Android phone.
        close = "document.querySelector('dialog').requestClose()"

        def reopened():
            delete_button(page).click()
            return wait_for(page, lambda: dlg.count() == 1, 5)

        if check('the dialog opens for the next check', reopened()):
            page.evaluate(close)
            page.wait_for_timeout(400)
            check('closed by a close request without a key press, it deletes nothing and "Delete company" opens it again', deleted(S) is None and reopened())
        page.reload(wait_until='networkidle')   # whatever the check above left, this one stands alone
        if check('the organization\'s page is open again', open_org(page, name) and wait_for(page, lambda: delete_button(page).count() == 1) and reopened()):
            held = []
            page.route('**/rest/v1/rpc/platform_delete_organization', lambda route: held.append(route))
            reason.fill(REASON)
            typed.fill(name)
            go.click()
            wait_for(page, lambda: len(held) == 1)
            page.evaluate(close)
            page.wait_for_timeout(400)
            for route in held:
                route.fulfill(status=400, content_type='application/json', body=json.dumps({'code': '22023', 'message': forced + ' late', 'details': None, 'hint': None}))
            check('a close request while the deletion runs does not hide its refusal: the message can be read',
                  wait_for(page, lambda: page.get_by_text(forced + ' late').count() == 1 and page.get_by_text(forced + ' late').is_visible(), 5) and deleted(S) is None)
            page.unroute('**/rest/v1/rpc/platform_delete_organization')
        page.reload(wait_until='networkidle')
        check('set-up: the console is loaded again', to_list(page))

        open_org(page, name)
        wait_for(page, lambda: delete_button(page).count() == 1)
        delete_button(page).click()
        wait_for(page, lambda: dlg.count() == 1)
        check('opened again, the dialog is empty: nothing is confirmed by an earlier answer',
              (reason.input_value(), typed.input_value()) == ('', '') and go.is_disabled())
        reason.fill(f'  {REASON}  ')
        typed.fill(name)
        go.click()
        done = wait_for(page, lambda: deleted(S) is not None)
        row = deleted(S) or {}
        if not check('confirmed, the company is deleted: by whom and why (trimmed)', done and row.get('deleted_by') == su.id and row.get('reason') == REASON, m.short(row)):
            return
        check('... and no organization, membership, subscription, record, photo or account changed', picture(S) == before)
        to_list(page)
        gone = section(page, 'Deleted organizations')
        check('it is listed under "Deleted organizations"', wait_for(page, lambda: gone.locator('tr', has_text=name).count() == 1))
        line = gone.locator('tr', has_text=name)
        text = line.inner_text() if line.count() == 1 else ''
        check('... with when, by whom and why', su.email in text and REASON in text and shows_time(page, text, row['deleted_at']), m.short(text))
        check('... and is no longer in the Organizations list', section(page, 'Organizations').get_by_role('button', name=name, exact=True).count() == 0)
        page.screenshot(path=f'{_target.OUT}/company-delete.png', full_page=True)

        print('\n== 4. locked out, over real HTTP ==', flush=True)

        def locked(when):
            for account in (sa, ss, sd, dual):
                s, b = m.rest('GET', f'/boreholes?select=id&org_id=eq.{S}', account)
                check(f'{when}: {account.label} reads no record of the deleted company', s == 200 and b == [] and not m.sees(account, well), f'HTTP {s} {m.short(b)}')
                s, b, _ = send_borehole(account, S, f'TISO {fx.run} refused')
                check(f'{when}: an upload by {account.label} is refused with SS002, so a phone holds it', s >= 400 and code(b) == 'SS002', f'HTTP {s} {m.short(b)}')

        locked('deleted')
        for account in (sa, ss, sd, dual):
            got = photo_answer(account, unseen)
            check(f'the server gives {account.label} no photo of it that was not downloaded before', got[0] in (400, 403, 404), f'HTTP {got[0]}')
            got = photo_answer(account, photo, f'?fresh={uuid.uuid4().hex}')
            check(f'the server gives {account.label} no photo of it, asked past any cache', got[0] in (400, 403, 404), f'HTTP {got[0]}; cache: {got[1]}')
        # The CDN in front of the storage server may still hold the copies sa and sd downloaded. Nobody else may be given one.
        for account, who in ((ss, 'a Supervisor of it'), (dual, 'a Driller of it'), (fv, 'a member of another organization')):
            got = [photo_answer(account, photo) for _ in range(10)]
            check(f'{who} who had not downloaded the photo is given no copy of it, cached or not, in ten requests',
                  all(g[0] in (400, 403, 404) for g in got), '; '.join(sorted({f'HTTP {s}, cache: {c}' for s, c in got})))
        # RF-290, criterion 4 as clarified in (e): sa and sd downloaded this photo before the deletion, and the cache in
        # front of Supabase Storage may give them that same copy again until it expires. It is not ours to clear, and
        # nobody else is given it (above). So for these two, and this photo only, an answer FROM THE CACHE is let
        # through; a photo that came from the server (a 200 that is not a HIT) is a failure.
        for account in (sa, sd):
            got = [photo_answer(account, photo) for _ in range(10)]
            check(f'the server gives {account.label} no photo of it again: refused, or the copy they already had, from the cache (RF-290), in ten requests',
                  all(s in (400, 403, 404) or (s == 200 and c.split(' / ')[0] == 'HIT') for s, c in got),
                  '; '.join(sorted({f'HTTP {s}, cache: {c}' for s, c in got})))
        s, b = upload(sd, f'{S}/{sd.id}/d2-{fx.run}-late.jpg')
        check('a photo cannot be added', s >= 400 and not tf.query(
            f"select 1 from storage.objects where name = {tf.text_lit(f'{S}/{sd.id}/d2-{fx.run}-late.jpg')}"), f'HTTP {s} {m.short(b)}')
        stray, people = fx.email('stray'), m.memberships(sd.id)
        got = [m.fn('GET', sa, S)[0], m.fn('POST', sa, S, email=stray, name='x', role='Driller', password=uuid.uuid4().hex + 'Aa1')[0],
               m.fn('PATCH', sa, S, id=sd.id, action='deactivate')[0], m.fn('DELETE', sa, S, id=sd.id)[0]]
        check('its Administrator\'s member management is refused, and changes nothing', all(400 <= g < 500 for g in got)
              and fx.account_by_email(stray) is None and m.memberships(sd.id) == people, f'HTTP {got}')
        tf.sql('insert into public.memberships (org_id, user_id, role, status)'
               f" values ({tf.uid(S)}, {tf.uid(fv.id)}, 'Supervisor', 'invited');")
        s, _, b = rpc('accept_membership', fv, org=S)
        check('an invitation accepted meanwhile gives no access', not m.sees(fv, well) and code(send_borehole(fv, S, f'TISO {fx.run} refused')[1]) in ('SS002', '42501'),
              f'accept: HTTP {s} {m.short(b)}')
        fx.remove_membership(fv, S)
        s, c, b = rpc('platform_update_subscription', pa, p_org=S, p_action='reactivate', p_args={})
        check('a platform administrator reactivates its subscription', s < 300, f'HTTP {s} {m.short(b)}')
        locked('subscription reactivated')
        s, b, rid = send_borehole(dual, F, f'TISO {fx.run} elsewhere')
        check('a member of another organization keeps full use of that one: uploads, reads, adds a photo',
              s in (200, 201) and m.sees(dual, rid) and upload(dual, f_photo)[0] == 200 and downloads(dual, f_photo), f'HTTP {s} {m.short(b)}')
        dash = signed_in(browser, _target.start_app(), sa, errs)
        dash.wait_for_timeout(3000)
        check('its Administrator\'s dashboard shows none of its records', f'TISO {fx.run} company well' not in dash.inner_text('body'))

        print('\n== 5. the deleted list without the super level ==', flush=True)
        plain.reload(wait_until='networkidle')
        to_list(plain)
        theirs = section(plain, 'Deleted organizations').locator('tr', has_text=name)
        check('a platform administrator without the super level sees the deleted company, with why', wait_for(plain, lambda: theirs.count() == 1)
              and REASON in theirs.inner_text())
        check('... with no "Restore" and no "Delete company" anywhere', section(plain, 'Deleted organizations').get_by_role('button', name=re.compile('^Restore')).count() == 0
              and delete_button(plain).count() == 0)
        check('... and calling restore directly is refused: 42501', rpc('platform_restore_organization', pa, p_org=S)[:2] == (403, '42501') and deleted(S) == row)

        print('\n== 6. restore ==', flush=True)
        subscription = tf.query(f'select md5(s::text) as d from public.subscriptions s where org_id = {tf.uid(S)}')
        restore = line.get_by_role('button', name=re.compile('^Restore'))
        if not check('the super platform administrator\'s row offers "Restore"', restore.count() == 1):
            return
        restore.click()
        asked = _target.answer_dialog(page, accept=False)
        page.wait_for_timeout(800)
        check('it asks first, naming the company, and Cancel restores nothing', name in asked and deleted(S) == row, m.short(asked))
        restore.click()
        _target.answer_dialog(page)
        check('confirmed, the company is restored', wait_for(page, lambda: deleted(S) is None))
        to_list(page)
        check('... is in the Organizations list again and no longer among the deleted',
              wait_for(page, lambda: section(page, 'Organizations').get_by_role('button', name=name, exact=True).count() == 1
                       and section(page, 'Deleted organizations').locator('tr', has_text=name).count() == 0))
        check('"Deleted organizations" is shown only when there is one', (section(page, 'Deleted organizations').count() == 1) == (others_deleted > 0))
        after = [x for x in picture(S) if x[0] != 'subscriptions']
        check('everything of it is as it was before the deletion (the subscription as the platform left it)',
              after == [x for x in before if x[0] != 'subscriptions']
              and tf.query(f'select md5(s::text) as d from public.subscriptions s where org_id = {tf.uid(S)}') == subscription)
        check('its members read the borehole and the photo again', all(m.sees(a, well) for a in (sa, ss, sd, dual)) and downloads(sd, photo) and downloads(sa, photo)
              and downloads(sd, unseen) and downloads(sa, unseen))
        s, b, _ = send_borehole(sd, S, f'TISO {fx.run} held upload')
        check('an upload that was held is accepted now', s in (200, 201), f'HTTP {s} {m.short(b)}')
        check('its Administrator manages members again', m.fn('GET', sa, S)[0] == 200)

        print('\n== 7. audit and privacy ==', flush=True)
        log = tf.query(f"select action, actor_id, row_to_json(l)::text as whole from public.audit_log l where org_id = {tf.uid(S)}"
                       " and action in ('org.delete', 'org.restore') order by id")
        check('one audit row for the deletion and one for the restore, by the super platform administrator, without the reason',
              [(r['action'], r['actor_id']) for r in log] == [('org.delete', su.id), ('org.restore', su.id)] and not any(REASON in r['whole'] for r in log), m.short(log, 300))
        s, b = m.rest('GET', f'/audit_log?org_id=eq.{S}&select=*', sa)
        check('the organization\'s Administrator reads both rows, and the reason in none', s == 200 and isinstance(b, list)
              and {'org.delete', 'org.restore'} <= {r['action'] for r in b} and REASON not in json.dumps(b), f'HTTP {s} {m.short(b)}')
        for account in (su, pa, sa, sd):
            s, b = m.rest('GET', '/organization_deletions?select=*', account)
            s2, b2 = m.rest('POST', '/organization_deletions', account, {'org_id': S, 'deleted_at': '2026-12-15T00:00:00Z', 'reason': 'forged'})
            check(f'organization_deletions is neither readable nor writable through the API by {account.label}',
                  s >= 400 and s2 >= 400 and deleted(S) is None, f'HTTP {s}/{s2} {m.short(b)}')

        print('\n== 8. the migration is missing ==', flush=True)
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        for fn in ('is_platform_super_admin', 'platform_deleted_organizations'):
            ctx.route(f'**/rest/v1/rpc/{fn}', lambda route: route.fulfill(
                status=404, content_type='application/json',
                body=json.dumps({'code': 'PGRST202', 'message': 'Could not find the function', 'details': None, 'hint': None})))
        old = ctx.new_page()
        old.on('pageerror', lambda e: errs.append(str(e)))
        old.goto(_target.start_app() + '/platform.html', wait_until='networkidle')
        old.fill('input[placeholder="Email"]', su.email)
        old.fill('input[placeholder="Password"]', su.secret)
        old.get_by_role('button', name='Sign in').click()
        check('the console still opens, lists the organizations and opens one', open_org(old, name))
        old.wait_for_timeout(1500)
        check('... without "Delete company" and without "Deleted organizations"', delete_button(old).count() == 0
              and to_list(old) and section(old, 'Deleted organizations').count() == 0)
        check('no JS errors', not errs, m.short(errs[:2]))
        browser.close()


if __name__ == '__main__':
    m.run(checks)
