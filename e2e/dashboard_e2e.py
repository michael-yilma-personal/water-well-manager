"""Admin dashboard E2E against the project named by _target."""
import _target
import json, re, urllib.request, sys, os, zipfile
from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeout

OUT = _target.OUT
URL = _target.URL
KEY = _target.KEY

results = []
def check(name, ok, detail=''):
    results.append((name, ok))
    print(f'{"PASS" if ok else "FAIL"}  {name}' + (f'   -- {detail}' if detail else ''))

def sign_in_api(email):
    req = urllib.request.Request(f'{URL}/auth/v1/token?grant_type=password', method='POST')
    req.add_header('apikey', KEY); req.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(req, json.dumps({'email': email, 'password': _target.PASSWORD}).encode()) as r:
        d = json.loads(r.read().decode()); return d['access_token'], d['user']['id']

def api(path, token):
    req = urllib.request.Request(URL + path)
    req.add_header('apikey', KEY); req.add_header('Authorization', f'Bearer {token}')
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read().decode())

admin_token, _ = sign_in_api(_target.ADMIN1)
d1_token, _ = sign_in_api(_target.DRILLER1)
all_bh = api('/rest/v1/boreholes?select=id,name', admin_token)
d1_bh = api('/rest/v1/boreholes?select=id,name', d1_token)
print(f'server: {len(all_bh)} borehole(s) total, {len(d1_bh)} owned by driller1\n')

with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(_target.start_app() + '/admin.html', wait_until='networkidle')
    page.wait_for_timeout(2000)

    check('dashboard asks for sign-in', 'Office sign-in' in page.inner_text('body'),
          page.inner_text('body')[:60].replace('\n', ' | '))

    page.fill('input[type="email"]', _target.ADMIN1)
    page.fill('input[type="password"]', _target.PASSWORD)
    page.get_by_role('button', name='Sign in').click()
    page.wait_for_timeout(6000)

    body = page.inner_text('body')
    check('borehole list renders', 'Every borehole reported from the field' in body,
          body[:80].replace('\n', ' | '))
    rows = page.evaluate("() => document.querySelectorAll('tbody tr').length")
    check('admin sees every crew\'s boreholes', rows >= len(all_bh),
          f'{rows} row(s) in table vs {len(all_bh)} on server')
    check('admin sees MORE than one crew owns', len(all_bh) > len(d1_bh),
          f'{len(all_bh)} total vs {len(d1_bh)} for driller1')
    page.screenshot(path=f'{OUT}/dash-list.png', full_page=False)

    # search
    page.fill('input[placeholder*="Search"]', 'OFFLINE')
    page.wait_for_timeout(1200)
    filtered = page.evaluate("() => document.querySelectorAll('tbody tr').length")
    check('search filters the list', filtered < rows and filtered > 0, f'{rows} -> {filtered}')
    page.fill('input[placeholder*="Search"]', '')
    page.wait_for_timeout(1000)

    # open a borehole that actually has pipe records
    target = None
    for b in all_bh:
        pipes = api(f"/rest/v1/pipe_records?select=id&borehole_id=eq.{b['id']}", admin_token)
        if len(pipes) >= 2:
            target = (b, len(pipes))
            break
    check('found a borehole with pipe records to open', target is not None)

    if target:
        b, n = target
        page.get_by_text(b['name'], exact=False).first.click()
        page.wait_for_timeout(4000)
        detail = page.inner_text('body')
        check('detail view opens', 'pipe log' in detail.lower(), detail[:70].replace('\n', ' | '))
        prow = page.evaluate("() => document.querySelectorAll('tbody tr').length")
        check('pipe log lists the records', prow >= n, f'{prow} row(s), server has {n}')
        check('measured depth is shown', 'measured depth' in detail.lower())
        page.screenshot(path=f'{OUT}/dash-detail.png', full_page=False)

        # exports must work from the dashboard
        for label, ext in [('Excel', '.xlsx'), ('PDF', '.pdf')]:
            try:
                asked = False
                with page.expect_download(timeout=90000 if label == 'PDF' else 25000) as dl:
                    page.get_by_role('button', name=label, exact=True).click()
                    if label == 'PDF':
                        # R-1: a borehole with site photos is asked about first; one without is not.
                        question = page.get_by_role('dialog', name='Export PDF', exact=True)
                        try:
                            question.wait_for(state='visible', timeout=3000)
                            asked = True
                        except PlaywrightTimeout:
                            pass
                        if asked:
                            question.get_by_role('button', name='Export', exact=True).click()
                d = dl.value
                if asked:
                    question.wait_for(state='detached', timeout=10000)
                    # Photos that could not be had are told in a notice, which covers the page.
                    try:
                        page.get_by_role('alertdialog').wait_for(state='visible', timeout=2000)
                    except PlaywrightTimeout:
                        pass
                    else:
                        _target.answer_dialog(page)
                sz = os.path.getsize(d.path())
                check(f'{label} export downloads', sz > 5000, f'{d.suggested_filename} {sz/1024:.0f} KB')
            except Exception as e:
                check(f'{label} export downloads', False, str(e)[:80])

        # RF-293: free-form values made by hand, put into the answers of the server (nothing is written).
        formula = {'t': 'n', 'v': 1, 'f': 'HYPERLINK("http://x.invalid","1")'}
        fields = ('fuelLiters', 'fuelCost', 'fuelCurrency', 'waterStrikeLpm', 'waterStrikeDepth', 'staticWaterLevel',
                  'notes', 'pauseReason', 'pipeNumber')
        made_up = [{'id': f'00000000-0000-4000-8000-00000000000{i}', 'borehole_id': b['id'], 'type': kind,
                    'title': f'HAND-MADE {i}', 'occurred_at': '2026-12-15T08:00:00Z', 'recorded_at': '2026-12-15T08:00:00Z',
                    'is_npt': False, 'operator': 'x', 'depth_at_event': 1, 'details': {k: formula for k in fields},
                    'created_by': b['id']}
                   for i, kind in enumerate(('Refueling', 'Water Strike', 'Drilling Paused'))]
        page.route('**/rest/v1/drilling_events?*', lambda r: r.fulfill(json=made_up))

        def hostile_pipes(r):
            rows = r.fetch().json()
            for row in rows:
                row.update(water_strike=True, paused_seconds=60, pauses=[{'reason': formula}],
                           water_strike_details={'depth': formula, 'flowRateLpm': formula, 'staticWaterLevel': formula})
            r.fulfill(json=rows)
        page.route('**/rest/v1/pipe_records?*', hostile_pipes)
        page.get_by_role('button', name='All boreholes').click()
        page.wait_for_timeout(4000)
        page.get_by_text(b['name'], exact=False).first.click()
        page.wait_for_timeout(4000)
        shown = page.inner_text('body')
        check('RF-293 hand-made values in a record do not stop the borehole page',
              all(f'HAND-MADE {i}' in shown for i in range(3)) and 'pipe log' in shown.lower()
              and 'Fuel cost' not in shown and '[object' not in shown and not errs, f'{errs[:1]} {shown[-200:]!r}')
        with page.expect_download(timeout=25000) as dl:
            page.get_by_role('button', name='Excel').click()
        with zipfile.ZipFile(dl.value.path()) as book:
            sheets = [book.read(n).decode() for n in book.namelist() if n.startswith('xl/') and n.endswith('.xml')]
        check('RF-293 and its Excel export holds no formula',
              any('HAND-MADE 0' in x for x in sheets) and not any(re.search(r'<f[ >]', x) for x in sheets),
              f'{len(sheets)} part(s) read')

    check('no JS errors', not errs, str(errs[:2]))
    browser.close()

print(f'\n{sum(1 for _, ok in results if ok)}/{len(results)} passed')
sys.exit(0 if all(ok for _, ok in results) else 1)
