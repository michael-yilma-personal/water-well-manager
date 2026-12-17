"""The outside tester's findings (F-1, RF-201 to RF-210), end to end.

Two parts, in the criteria's own numbering (IMPLEMENTATION_STATUS, "F-1 criteria"):

  A. a device that works offline (no account, nothing reaches the server), in
     a browser whose time zone is not UTC:
       6  no form offers a made-up measurement; a required one left empty is
          refused with a visible message and nothing is written
       5  Find my position says what it is doing, fills the fields on success
          and names the reason on failure, leaving the fields as typed
       1  the end of a pipe is the press of END PIPE, not of Save
       10 the same for the event dialog, the pause sheet and Cancel Pipe
       2  (field side, with the Excel report) one count of water strikes
       3  the Downtime tab shows local time
       7  the formation chart labels every bar
       9  the Borehole Summary card follows the theme

  B. a linked device (driller1) and the office dashboard (admin1), against the
     project named by _target:
       2  one borehole shows the same number of water strikes everywhere
       4  "Last upload" moves when a later change arrives
       8  the header badge says waiting to upload, and offline only when offline
       -  a duration is a whole number of minutes: a decimal is refused in the
          form and nothing is queued; a whole one reaches the server (RF-213)
       -  a refuelling saved without a cost reaches the server without one (RF-221)

The fix round after the first validation (REVIEW_FINDINGS RF-213 to RF-222) is
checked in part A where it needs no server; each such check names its RF id:
  RF-213  a duration with a decimal is refused, on every event type
  RF-214  New Borehole opens empty every time: fields, messages, a GPS error,
          and a GPS request still running from the last opening
  RF-216  a negative duration is refused on every event type
  RF-217  a refused save puts focus on the first invalid field and marks it
          aria-invalid until it is corrected; every input of New Borehole,
          End Pipe and the event dialog has an accessible name
  RF-221  a refuelling's cost is optional (absent when empty), never negative
(RF-219, the pipe correction dialog, is in edit_pipe_e2e.py and
edit_pipe_live_e2e.py; RF-218 and RF-222 are unit tests.)

Part B creates one borehole named BH-TF-<run> as driller1 and removes it (and
its rows) at the end, like the other suites.

The re-test of 1.3.2 (F-2, RF-230 to RF-238; IMPLEMENTATION_STATUS, "F-2
criteria") adds, in that list's numbering:

  A.     8  a timeout or "unavailable" while the location permission is
            unanswered or denied gives the permission message (RF-237)
  B.     9  an open, untouched dashboard list reads again on focus, when it
            becomes visible, and by its own timer (RF-238)
  C. a linked device (driller1) and the dashboard (admin1):
         1  a download asked for before an upload finished does not put the
            older borehole back; the depth shown and the next pipe's start are
            never above the deepest saved pipe (RF-234)
         6  a borehole created with no client has an empty client everywhere
         4  Delete this borehole takes the project's queued uploads with it,
            at once, and leaves another project's alone (RF-232)
  D. two accounts this run adds to the organization of admin1 through the
     `saas-members` function, as the Crew screen does (see crew_e2e.py):
         2  a deactivated and a removed membership are noticed, with and
            without unsent records: blocking notice, reason, count (RF-230)
         3  Sign out is then offered over the count and the Excel export;
            records merely waiting on a connection still refuse it (RF-231)
         -  the account is read again on a timer only while uploads are not
            allowed, and a restored membership clears the notice with no reload
  build. 7  no bundle of a built app offers "Reset Demo Data"; the development
            server still does (RF-236)

Criterion 5 (the subscription read again) needs the fixture secrets and is in
e2e/saas/subscriptions_e2e.py.

The fix round after the first F-2 validation (REVIEW_FINDINGS RF-243 to RF-251)
adds part E, on one more account this run adds to the organization of admin1,
and three checks in parts C and D; each names its RF id:
  RF-244  Delete this borehole says how many records of the project have not
          been uploaded and will never reach the office (C: the number is the
          one the badge drops by; E: with none the question is as before, and
          answering No deletes nothing)
  RF-245  a membership restored after its records parked: Sign out, confirmed,
          discards nothing and signs nobody out, a notice says so, and the
          records reach the server; and a sync that was refused, whose re-read
          finds the membership restored, sends the parked records with no
          badge press (with the notice having been shown before, and without)
  RF-246  an account re-check answered after sign-out does not link the phone
          to an organization again (the timer's re-check; the sync badge cannot
          be pressed with nothing unsent, and Sign Out is refused with work
          waiting, so its read cannot be left outstanding the same way)
  RF-248  on the lost-membership screen, choosing another organization over
          unsent work says they cannot be uploaded and to sign out. Nothing in
          the API may create a second organization, so the second one exists
          only in the browser: the answer of `my_organizations` is given one
          more row on its way in. Nothing is written for it anywhere.
  RF-251  (part D) a failed Excel export is said inside the open question
(RF-243 is a unit test: src/services/outboxDrainRemoved.test.ts.)
Part E holds, fails or forges requests in the browser only (route handlers);
the membership it deactivates is its own account's and is restored and
verified before the cleanup, whatever happened.

The second fix round (REVIEW_FINDINGS RF-252 to RF-257) adds, each naming its RF id:
  RF-252  (part C) the borehole changed again while its upload is held on the
          wire: it is sent a second time, the server ends on the later depth,
          and the download that follows leaves the device's value
  RF-253  (part E) a read of the account left unanswered by the account that
          signed out is not waited on by the next sign-in: a refused upload
          reads the account itself
  RF-254  (part D) while the Excel export runs, Cancel, Export and OK of the
          open question are disabled and the question cannot be answered; a
          failure that lands late is still shown inside it. The export is made
          slow in the browser only: the app is told it runs on a phone, where
          the file goes through the share sheet, and the share sheet is a
          promise this suite holds.
  RF-255  (parts C and E) the number in the Delete this borehole question is
          the number of unsent records (pipes, events, shift logs), not of
          queued operations; with only the project's own details unsent the
          question says so with no number. The RF-244 checks that equated the
          stated number with the badge's are restated: the question states the
          records, the badge drops by the operations discarded.
  RF-257  (part E) is the check that failed in the second validation: "also
          when the notice was never shown".

Part C creates BH-TF2-<run> and BH-TF2D-<run> as driller1 and removes them.
Parts D and E never change a seeded account: their accounts are named
tiso-f2-...@example.com, their boreholes are removed, and they are left
without an active membership for the tenant fixture's sweep (every suite under
e2e/saas/), exactly as crew_e2e.py leaves its account.

Run:  python3 e2e/tester_findings_e2e.py     (exit 0 only if every check passes)
      python3 e2e/tester_findings_e2e.py c   (one part: a, b, c, d, e or build)
"""
import _target
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime
from zoneinfo import ZoneInfo

import _cleanup
import _forms

from playwright.sync_api import sync_playwright

APP = _target.start_app()
OUT = _target.OUT
ZONE = 'Asia/Kolkata'          # UTC+05:30: both the hour and the minutes differ from UTC
RUN = uuid.uuid4().hex[:6].upper()
WELL_A = 'BH-TF-LOCAL'
WELL_B = f'BH-TF-{RUN}'
WELL_C = f'BH-TF2-{RUN}'       # part C: the race, the client, the project that stays
WELL_D = f'BH-TF2D-{RUN}'      # part C: the project that is deleted
WELL_E = f'BH-TF2E-{RUN}'      # part D: the deactivated account's
WELL_R = f'BH-TF2R-{RUN}'      # part D: the removed account's (never reaches the server)
WELL_G = f'BH-TF3-{RUN}'       # part E: the fix round's account's
WELL_F = f'BH-TF4-{RUN}'       # part F: RF-258, the pipe refused, parked and then corrected
# The outside tester's organization on the test project: never read, changed or deleted.
TESTER_ORG = 'f3faa6f3-c278-4246-80fd-2848ba2b47b5'
OPEN_SECONDS = 6               # how long a dialog is left open before it is saved
LONG_FORMATION = 'Fractured Basalt (Water Bearing)'
FORMATIONS = ['Stiff Sandy Clay', LONG_FORMATION, 'Fresh Basalt / Dolerite', 'Coarse Sand & Gravel']

results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok)))
    print(f'{"PASS" if ok else "FAIL"}  {name}' + (f'   -- {detail}' if detail else ''))


def section(title):
    print(f'\n=== {title} ===')


def epoch_ms(iso):
    return datetime.fromisoformat(iso.replace('Z', '+00:00')).timestamp() * 1000


def local_minute(iso):
    """YYYY-MM-DD HH:mm of an instant in the browser's zone, worked out here."""
    return datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(ZoneInfo(ZONE)).strftime('%Y-%m-%d %H:%M')


def ls(page, key):
    return page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", key)


def pipes_of(page, bh):
    return sorted((r for r in (ls(page, 'wwdm_pipe_records') or []) if r['boreholeId'] == bh),
                  key=lambda r: r['pipeNumber'])


def events_of(page, bh):
    return [e for e in (ls(page, 'wwdm_events') or []) if e['boreholeId'] == bh]


def borehole_named(page, name):
    return next((b for b in (ls(page, 'wwdm_boreholes') or []) if b['name'] == name), None)


def field(page, label):
    return page.locator(f'[aria-label="{label}"]:visible')


def goto_tab(page, name):
    page.locator(f'button:has-text("{name}")').last.click()
    page.wait_for_timeout(600)


def pressed(page, click):
    """Press something and return the window (ms) in which the press happened."""
    t0 = page.evaluate('Date.now()')
    click()
    t1 = page.evaluate('Date.now()')
    return t0, t1


def at_press(iso, window, slack=1500):
    """Whether a saved instant is that of the press (not of a later Save)."""
    return iso is not None and window[0] - 50 <= epoch_ms(iso) <= window[1] + slack


def alert_shown(dialog):
    alerts = dialog.get_by_role('alert')
    return any(alerts.nth(i).is_visible() and alerts.nth(i).inner_text().strip()
               for i in range(alerts.count()))


def alert_text(dialog):
    return ' | '.join(t.strip() for t in dialog.get_by_role('alert').all_inner_texts())


def focused(loc):
    """Whether this one element has the keyboard focus."""
    return loc.count() == 1 and loc.evaluate('(el) => el === document.activeElement')


def is_marked(loc):
    return loc.count() == 1 and loc.get_attribute('aria-invalid') == 'true'


def only_invalid(dialog, loc):
    """RF-217: this field has focus, is marked aria-invalid, and no other field is."""
    return focused(loc) and is_marked(loc) and dialog.locator('[aria-invalid="true"]').count() == 1


def invalid_detail(dialog):
    return dialog.evaluate("""(root) => {
      const a = document.activeElement;
      const say = (el) => el ? `${el.tagName.toLowerCase()}#${el.id || ''}[${el.getAttribute('aria-label') || ''}]` : 'none';
      return `focus=${say(a)} invalid=${[...root.querySelectorAll('[aria-invalid="true"]')].map(say).join(',') || 'none'}`;
    }""")


# RF-217: the controls of a dialog that a screen reader would announce without a
# name. A name is an aria-label, an aria-labelledby that resolves to text, a
# <label> (for= or wrapping) or a title. A placeholder is not counted: it is an
# example, and it is gone as soon as something is typed.
NAMELESS = """(root) => {
  const text = (el) => (el ? el.textContent : '').replace(/\\s+/g, ' ').trim();
  const controls = [...root.querySelectorAll('input, select, textarea')].filter(el => el.type !== 'hidden');
  const nameOf = (el) => (el.getAttribute('aria-label') || '').trim()
    || (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean)
         .map(id => text(document.getElementById(id))).join(' ').trim()
    || [...(el.labels || [])].map(text).join(' ').trim()
    || (el.getAttribute('title') || '').trim();
  return { total: controls.length,
           nameless: controls.filter(el => !nameOf(el))
             .map(el => `${el.tagName.toLowerCase()}[${el.type || ''}] id=${el.id || '-'} placeholder=${el.getAttribute('placeholder') || '-'}`) };
}"""


def all_named(dialog, at_least):
    got = dialog.evaluate(NAMELESS)
    return got['total'] >= at_least and not got['nameless'], f"{got['total']} controls, nameless: {got['nameless']}"


def end_pipe_shown(page):
    """What the open End Pipe dialog shows: drilling seconds, rate text, paused seconds."""
    text = page.get_by_role('dialog', name='End pipe').inner_text()
    d = re.search(r'Drilling Time\s*(\d+)m (\d+)s', text, re.I)
    r = re.search(r'Drilling Rate\s*([\d.]+) m/hr', text, re.I)
    p = re.search(r'Paused (?:once|\d+ times) for\s+(\d+)m (\d+)s', text, re.I)
    return {'secs': int(d.group(1)) * 60 + int(d.group(2)) if d else None,
            'rate': r.group(1) if r else None,
            'paused': int(p.group(1)) * 60 + int(p.group(2)) if p else None}


def xlsx_rows(path, sheet):
    """The rows of sheet number `sheet` (1-based) of a workbook, as lists of cell texts."""
    ns = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
    with zipfile.ZipFile(path) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            shared = [''.join(t.text or '' for t in si.iter(f'{ns}t'))
                      for si in ET.fromstring(z.read('xl/sharedStrings.xml')).iter(f'{ns}si')]
        rows = []
        for row in ET.fromstring(z.read(f'xl/worksheets/sheet{sheet}.xml')).iter(f'{ns}row'):
            cells = []
            for c in row.iter(f'{ns}c'):
                v = c.find(f'{ns}v')
                if c.get('t') == 's':
                    cells.append(shared[int(v.text)])
                elif c.get('t') == 'inlineStr':
                    cells.append(''.join(t.text or '' for t in c.iter(f'{ns}t')))
                else:
                    cells.append(v.text if v is not None and v.text is not None else '')
            rows.append(cells)
        return rows


def open_event(page, label, exact=False):
    if exact:
        page.get_by_role('button', name=label, exact=True).click()
    else:
        page.locator(f'button:has-text("{label}")').first.click()
    dlg = page.get_by_role('dialog', name='Log drilling event')
    dlg.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(400)
    return dlg


def close_dialog(dlg):
    dlg.locator('button:has(svg.lucide-x)').first.click()
    dlg.wait_for(state='hidden', timeout=10000)


def strike_counts(page, bh):
    """The number of water strikes each field-app screen shows for the active borehole."""
    goto_tab(page, 'Pipe Log')
    button = page.locator('button:has-text("Water Strikes (")').first.inner_text()
    log_count = int(re.search(r'\((\d+)\)', button).group(1))
    page.locator('button:has-text("Water Strikes (")').first.click()
    page.wait_for_timeout(500)
    rows = page.locator('tbody tr:not(:has(td[colspan]))')
    filtered = sorted(int(re.search(r'#?\s*(\d+)', rows.nth(i).inner_text()).group(1)) for i in range(rows.count()))
    badges = {int(re.search(r'#?\s*(\d+)', rows.nth(i).inner_text()).group(1)):
              ' '.join(re.findall(r'\d* ?Strikes?(?: \([\d.]+ L/min\))?', rows.nth(i).inner_text(), re.I))
              for i in range(rows.count())}
    page.locator('button:has-text("Showing Water Strikes Only")').first.click()
    page.wait_for_timeout(300)
    goto_tab(page, 'Downtime')
    downtime = int(page.evaluate("""() => {
      const label = [...document.querySelectorAll('span')].find(s => /^water strikes$/i.test(s.textContent.trim()));
      return label.parentElement.querySelectorAll('span')[1].textContent.trim();
    }"""))
    goto_tab(page, 'Charts')
    analytics = page.evaluate("""() => [...document.querySelectorAll('span')]
      .filter(s => /^\\s*water strike\\s*$/i.test(s.textContent) && s.querySelector('svg'))
      .map(s => Number((s.closest('div.rounded-lg').innerText.match(/#(\\d+)/) || [])[1]))""")
    goto_tab(page, 'Rig Control')
    return {'pipe_log': log_count, 'filter': filtered, 'badges': badges,
            'downtime': downtime, 'analytics': sorted(analytics)}


def drill(page, formation=None, strike_flow=None, air=None, compressor=None, wait=1200):
    """One pipe through the real dialogs. Pressures are typed only when given."""
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(wait)
    page.get_by_text('END PIPE', exact=True).click()
    dlg = page.get_by_role('dialog', name='End pipe')
    dlg.wait_for(state='visible', timeout=10000)
    if formation:
        dlg.locator('select').first.select_option(formation)
    if air is not None:
        _forms.fill_end_pipe(page, air=air, compressor=compressor)
    if strike_flow is not None:
        dlg.get_by_role('button', name='NO', exact=True).click()
        field(page, 'Estimated flow rate (L/min)').fill(strike_flow)
    page.get_by_text('SAVE PIPE RECORD').click()
    dlg.wait_for(state='hidden', timeout=10000)


# ==========================================================================
# Part A: a device working offline. Nothing here reaches the server.
# ==========================================================================
def part_a(browser):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(APP, wait_until='networkidle')
    page.get_by_role('button', name='Continue without signing in').click()
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    check('[A] the browser is not in UTC', page.evaluate('new Date().getTimezoneOffset()') == -330,
          str(page.evaluate('new Date().getTimezoneOffset()')))

    def open_new_borehole():
        page.locator('header button:has(svg.lucide-chevron-down), header button:has-text("BH-")').first.click()
        page.wait_for_timeout(400)
        page.click('button:has-text("New Borehole")')
        dlg = page.get_by_role('dialog', name='New borehole')
        dlg.wait_for(state='visible', timeout=10000)
        page.wait_for_timeout(400)
        return dlg

    numeric = ['Target depth (m)', 'Pipe length (m)', 'Bit diameter (in)', 'Latitude', 'Longitude',
               'Elevation (m)', 'Rig engine hours start', 'Compressor hours start']
    rig = lambda: page.locator('input[placeholder*="Schramm"]:visible')
    wells = lambda: len(ls(page, 'wwdm_boreholes') or [])

    # ------------------------------------------------------------ criterion 6
    section('A6. New Borehole: nothing is offered as a measurement')
    dlg = open_new_borehole()
    shown = {label: field(page, label).input_value() for label in numeric}
    shown['Drilling rig'] = rig().input_value()
    check('every measurement field of New Borehole starts empty', all(v == '' for v in shown.values()),
          str({k: v for k, v in shown.items() if v != ''}))
    check('the bit diameter starts on "Select…", not on a size',
          field(page, 'Bit diameter (in)').locator('option').first.inner_text().strip().startswith('Select'),
          field(page, 'Bit diameter (in)').locator('option').first.inner_text())
    check('the examples are placeholders, not values',
          all((field(page, label).get_attribute('placeholder') or '') != ''
              for label in numeric if label != 'Bit diameter (in)'))
    labels = [line.strip() for line in dlg.inner_text().splitlines()]
    starred = ['Drilling Rig', 'Target Depth (m)', 'Pipe Length (m)', 'Bit Diameter (in)', 'Latitude',
               'Longitude', 'Rig Engine Hours Start', 'Compressor Hours Start']
    missing_star = [s for s in starred if not any(line.lower() == f'{s} *'.lower() for line in labels)]
    check('the eight required fields are marked with " *"', not missing_star, str(missing_star))
    elevation = [line for line in labels if line.lower().startswith('elevation')]
    check('elevation is not marked required', bool(elevation) and not elevation[0].endswith('*'), str(elevation))

    page.fill('input[placeholder*="BH-2026-08"]', WELL_A)
    page.fill('input[placeholder*="Rift Valley"]', 'Tester findings')
    before = wells()
    check('no message before anything is refused', not alert_shown(dlg))
    page.get_by_role('button', name='Create borehole', exact=True).click()
    page.wait_for_timeout(500)
    check('a borehole with no measurements is refused with a visible message',
          alert_shown(dlg) and dlg.is_visible() and wells() == before, f'{before} -> {wells()}')
    check('RF-217 New Borehole: the first field refused (the rig) has focus and is the one marked aria-invalid',
          only_invalid(dlg, rig()), invalid_detail(dlg))
    rig().fill('R')
    check('RF-217 New Borehole: the mark is cleared as soon as that field is corrected',
          not is_marked(rig()) and dlg.locator('[aria-invalid="true"]').count() == 0, invalid_detail(dlg))
    rig().fill('')
    ok, detail = all_named(dlg, 13)
    check('RF-217 every input of New Borehole has an accessible name', ok, detail)

    _forms.fill_new_borehole(page, bit_diameter=None)
    page.get_by_role('button', name='Create borehole', exact=True).click()
    page.wait_for_timeout(400)
    check('refused without a bit diameter', alert_shown(dlg) and dlg.is_visible() and wells() == before)
    check('RF-217 New Borehole: with only the bit diameter missing, the bit diameter has focus and is marked',
          only_invalid(dlg, field(page, 'Bit diameter (in)')), invalid_detail(dlg))
    _forms.fill_new_borehole(page)

    def refused_with(label, value, what):
        target = rig() if label == 'Drilling rig' else field(page, label)
        keep = target.input_value()
        target.fill(value)
        page.get_by_role('button', name='Create borehole', exact=True).click()
        page.wait_for_timeout(350)
        check(what, alert_shown(dlg) and dlg.is_visible() and wells() == before,
              f'alert={alert_shown(dlg)} open={dlg.is_visible()} boreholes {before} -> {wells()}')
        check(f'RF-217 ({what}) that field has focus and is the one marked aria-invalid',
              only_invalid(dlg, target), invalid_detail(dlg))
        if dlg.is_visible():
            target.fill(keep)
            check(f'RF-217 ({what}) the mark is cleared once it is corrected', not is_marked(target),
                  invalid_detail(dlg))

    for label in ['Drilling rig', 'Target depth (m)', 'Pipe length (m)', 'Latitude', 'Longitude',
                  'Rig engine hours start', 'Compressor hours start']:
        refused_with(label, '', f'refused with only "{label}" left empty')
    refused_with('Drilling rig', '   ', 'a rig name of spaces only is refused')
    refused_with('Target depth (m)', '-40', 'a negative target depth is refused')
    refused_with('Pipe length (m)', '0', 'a pipe length of zero is refused')
    refused_with('Latitude', '91', 'a latitude outside -90..90 is refused')
    refused_with('Longitude', '-181', 'a longitude outside -180..180 is refused')
    refused_with('Rig engine hours start', '-1', 'negative engine hours are refused')

    # ------------------------------------------------------------ criterion 5
    section('A5. Find my position, permission denied')
    field(page, 'Latitude').fill('1.5')
    field(page, 'Longitude').fill('2.5')
    gps = dlg.get_by_role('button', name=re.compile(r'position', re.I))
    gps.click()
    dlg.get_by_role('button', name='Find my position').wait_for(state='visible', timeout=30000)
    page.wait_for_timeout(400)
    said = ' | '.join(dlg.get_by_role('alert').all_inner_texts())
    check('a denied permission is said out loud', 'permission' in said.lower(), said)
    check('the typed coordinates are left as they were',
          field(page, 'Latitude').input_value() == '1.5' and field(page, 'Longitude').input_value() == '2.5',
          f"{field(page, 'Latitude').input_value()}, {field(page, 'Longitude').input_value()}")

    # F-2 criterion 8 (RF-237) changed what a failure says: a timeout or "position
    # unavailable" while the location permission is unanswered or denied is the
    # permission's doing and gets the permission message. The two checks that stood
    # here ("error code 2/3 is named") ran in a browser that never granted the
    # permission, so they asserted the text RF-237 replaces. They are kept for a
    # granted permission, where the requirement is unchanged, and the new rule is
    # checked for this browser as it is and for each permission state by name.
    denied_said = said
    def fails_with(code):
        page.evaluate("""(code) => { navigator.geolocation.getCurrentPosition =
            (ok, fail) => setTimeout(() => fail({ code, message: 'stub' }), 300); }""", code)
        gps.click()
        dlg.get_by_role('button', name='Find my position').wait_for(state='visible', timeout=30000)
        page.wait_for_timeout(300)
        return ' | '.join(dlg.get_by_role('alert').all_inner_texts())
    untouched = lambda: (field(page, 'Latitude').input_value() == '1.5'
                         and field(page, 'Longitude').input_value() == '2.5')

    section('A8 (F-2, RF-237). A timeout while the location permission is unanswered or denied')
    real_state = page.evaluate("() => navigator.permissions.query({ name: 'geolocation' }).then(s => s.state)")
    check('(this browser was never asked to allow location: the permission is "prompt" or "denied")',
          real_state in ('prompt', 'denied'), str(real_state))
    for code, word in ((3, 'timed out'), (2, 'unavailable')):
        said = fails_with(code)
        check(f'RF-237 error code {code} with the permission left at "{real_state}": the message is the permission one',
              said == denied_said and 'permission' in said.lower(), said)
        check(f'RF-237 and it does not say "{word}" or suggest open sky; the fields are untouched',
              word not in said.lower() and 'open sky' not in said.lower() and untouched(), said)
    for state in ('prompt', 'denied'):
        page.evaluate("(state) => { navigator.permissions.query = async () => ({ state }); }", state)
        for code, word in ((3, 'timed out'), (2, 'unavailable')):
            said = fails_with(code)
            check(f'RF-237 permission "{state}", error code {code}: exactly the permission message, not "{word}"',
                  said == denied_said and word not in said.lower() and untouched(), said)
    # Granted from here on (the permission query only; the lookup itself stays stubbed):
    # the checks below that put a timeout on screen need the timeout's own message.
    page.evaluate("() => { navigator.permissions.query = async () => ({ state: 'granted' }); }")
    for code, word in ((2, 'unavailable'), (3, 'timed out')):
        said = fails_with(code)
        check(f'error code {code} is named ("{word}") and the fields are untouched (permission granted)',
              word in said.lower() and 'permission' not in said.lower() and untouched(), said)
    page.evaluate("() => { navigator.permissions.query = () => Promise.reject(new TypeError('no')); }")
    for code, word in ((2, 'unavailable'), (3, 'timed out')):
        said = fails_with(code)
        check(f'RF-237 where the permission cannot be read, error code {code} keeps its own message ("{word}")',
              word in said.lower() and 'permission' not in said.lower() and untouched(), said)
    page.evaluate("() => { navigator.permissions.query = async () => ({ state: 'granted' }); }")

    # elevation is optional: create without it
    section('A6. New Borehole: saved as typed, elevation optional')
    _forms.fill_new_borehole(page)
    check('elevation is still empty', field(page, 'Elevation (m)').input_value() == '')
    page.get_by_role('button', name='Create borehole', exact=True).click()
    dlg.wait_for(state='hidden', timeout=10000)
    bh = borehole_named(page, WELL_A)
    check('the borehole is created once every required value is typed', bh is not None and wells() == before + 1)
    bh_id = bh['id']
    check('it holds exactly what was typed',
          bh['rigName'] == _forms.RIG and bh['targetDepth'] == 100 and bh['defaultPipeLength'] == 4.55
          and bh['bitDiameter'] == 8.5 and bh['gpsCoordinates']['lat'] == -1.2921
          and bh['gpsCoordinates']['lng'] == 36.8219 and bh['engineHoursStart'] == 100
          and bh['compressorHoursStart'] == 50, json.dumps(bh)[:260])
    check('an elevation nobody typed is not stored as a number',
          bh['gpsCoordinates'].get('elevation') is None, str(bh['gpsCoordinates']))

    dlg = open_new_borehole()
    again = {label: field(page, label).input_value() for label in numeric}
    again['Drilling rig'] = rig().input_value()
    check('a second New Borehole starts empty too, not with the last borehole\'s values',
          all(v == '' for v in again.values()), str({k: v for k, v in again.items() if v != ''}))
    check('and shows no message from the last attempt', not alert_shown(dlg))
    check('RF-217 nor a field still marked invalid', dlg.locator('[aria-invalid="true"]').count() == 0)

    section('A6. New Borehole (RF-214): a GPS message, and a GPS request still running, do not survive a close')
    # The lookup is held here and answered by hand, so nothing depends on timing.
    page.evaluate("""() => { window.__gps = [];
        navigator.geolocation.getCurrentPosition = (ok, fail) => { window.__gps.push({ ok, fail }); }; }""")
    gps_button = lambda d: d.get_by_role('button', name=re.compile(r'position', re.I))
    answer = lambda js: page.evaluate(f'() => {{ const r = window.__gps.shift(); {js} }}')
    fix = "r.ok({ coords: { latitude: 10.5, longitude: 20.5, altitude: 1500, accuracy: 5 } })"

    gps_button(dlg).click()
    answer("r.fail({ code: 3, message: 'stub' })")
    page.wait_for_timeout(400)
    field(page, 'Latitude').fill('3.3')
    page.fill('input[placeholder*="BH-2026-08"]', 'BH-TF-NEVER')
    check('(a GPS failure is on screen before the dialog is closed)', 'timed out' in alert_text(dlg).lower(),
          alert_text(dlg))
    close_dialog(dlg)
    dlg = open_new_borehole()
    check('RF-214 a GPS error message is gone when New Borehole is opened again', not alert_shown(dlg),
          alert_text(dlg))
    check('RF-214 and so is what was typed and abandoned, the name included',
          field(page, 'Latitude').input_value() == ''
          and page.locator('input[placeholder*="BH-2026-08"]').input_value() == '',
          repr(field(page, 'Latitude').input_value()))

    gps_button(dlg).click()
    page.wait_for_timeout(200)
    check('(the lookup is running when the dialog is closed)',
          dlg.get_by_role('button', name=re.compile('Finding position')).count() == 1)
    close_dialog(dlg)
    dlg = open_new_borehole()
    ready = dlg.get_by_role('button', name='Find my position')
    check('RF-214 closed mid-detect and opened again: the button is ready, not stuck on "Finding position…"',
          ready.count() == 1 and ready.is_enabled())
    answer(fix)
    page.wait_for_timeout(500)
    check('RF-214 a fix that arrives for the opening that was closed is not written into the new form',
          all(field(page, label).input_value() == '' for label in ('Latitude', 'Longitude', 'Elevation (m)')),
          str({label: field(page, label).input_value() for label in ('Latitude', 'Longitude', 'Elevation (m)')}))
    check('RF-214 and the button is still ready', ready.count() == 1 and ready.is_enabled())

    gps_button(dlg).click()
    page.wait_for_timeout(200)
    close_dialog(dlg)
    dlg = open_new_borehole()
    answer("r.fail({ code: 1, message: 'stub' })")
    page.wait_for_timeout(500)
    check('RF-214 a failure that arrives for the opening that was closed shows no message in the new one',
          not alert_shown(dlg), alert_text(dlg))

    gps_button(dlg).click()
    answer(fix)
    page.wait_for_timeout(500)
    check('a lookup asked in this opening still fills latitude and longitude',
          float(field(page, 'Latitude').input_value() or 'nan') == 10.5
          and float(field(page, 'Longitude').input_value() or 'nan') == 20.5,
          str({label: field(page, label).input_value() for label in ('Latitude', 'Longitude')}))
    close_dialog(dlg)
    check('RF-214 none of these openings created a borehole', wells() == before + 1, f'{before + 1} -> {wells()}')

    # ------------------------------------------------------- criteria 6 and 1
    section('A6/A1. End Pipe on a first pipe: empty pressures, and the press is the end')
    pipes = lambda: pipes_of(page, bh_id)
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(3200)
    window = pressed(page, lambda: page.get_by_text('END PIPE', exact=True).click())
    ep = page.get_by_role('dialog', name='End pipe')
    ep.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(500)
    first = end_pipe_shown(page)
    check('the pressures are empty on a first pipe',
          field(page, 'Air pressure (PSI)').input_value() == ''
          and field(page, 'Compressor pressure (PSI)').input_value() == '',
          f"{field(page, 'Air pressure (PSI)').input_value()!r} {field(page, 'Compressor pressure (PSI)').input_value()!r}")
    page.get_by_text('SAVE PIPE RECORD').click()
    page.wait_for_timeout(400)
    check('a pipe without pressures is refused with a visible message',
          alert_shown(ep) and ep.is_visible() and len(pipes()) == 0)
    check('RF-217 End Pipe: the first field refused (air pressure) has focus and is the one marked aria-invalid',
          only_invalid(ep, field(page, 'Air pressure (PSI)')), invalid_detail(ep))
    field(page, 'Air pressure (PSI)').fill('265')
    check('RF-217 End Pipe: the mark is cleared as soon as that field is corrected',
          ep.locator('[aria-invalid="true"]').count() == 0, invalid_detail(ep))
    page.get_by_text('SAVE PIPE RECORD').click()
    page.wait_for_timeout(400)
    check('refused with only the air pressure typed', alert_shown(ep) and ep.is_visible() and len(pipes()) == 0)
    check('RF-217 End Pipe: then the compressor pressure has focus and is the one marked',
          only_invalid(ep, field(page, 'Compressor pressure (PSI)')), invalid_detail(ep))
    field(page, 'Compressor pressure (PSI)').fill('-5')
    page.get_by_text('SAVE PIPE RECORD').click()
    page.wait_for_timeout(400)
    check('a negative pressure is refused', alert_shown(ep) and ep.is_visible() and len(pipes()) == 0)
    check('RF-217 End Pipe: a negative pressure is the field with focus and the mark',
          only_invalid(ep, field(page, 'Compressor pressure (PSI)')), invalid_detail(ep))
    field(page, 'Compressor pressure (PSI)').fill('231')
    ep.get_by_role('button', name='NO', exact=True).click()
    page.wait_for_timeout(300)
    check('the strike flow and static level start empty',
          field(page, 'Estimated flow rate (L/min)').input_value() == ''
          and field(page, 'Static water level (m)').input_value() == '')
    page.get_by_text('SAVE PIPE RECORD').click()
    page.wait_for_timeout(400)
    check('a ticked strike without a flow is refused', alert_shown(ep) and ep.is_visible() and len(pipes()) == 0)
    check('RF-217 End Pipe: the missing strike flow has focus and is the one marked',
          only_invalid(ep, field(page, 'Estimated flow rate (L/min)')), invalid_detail(ep))
    ok, detail = all_named(ep, 7)     # with the strike's two fields on screen
    check('RF-217 every input of End Pipe has an accessible name', ok, detail)
    ep.get_by_role('button', name=re.compile('YES')).click()     # no strike on this pipe after all
    ep.locator('select').first.select_option(FORMATIONS[0])
    page.wait_for_timeout(max(0, OPEN_SECONDS * 1000 - (page.evaluate('Date.now()') - window[1])))
    later = end_pipe_shown(page)
    check('what the dialog shows does not change while it is open', later == first and first['secs'] is not None,
          f'{first} -> {later}')
    saved_at = page.evaluate('Date.now()')
    page.get_by_text('SAVE PIPE RECORD').click()
    ep.wait_for(state='hidden', timeout=10000)
    rec = pipes()[-1] if pipes() else {}
    check('the pipe is saved once the pressures are typed',
          len(pipes()) == 1 and rec.get('airPressure') == 265 and rec.get('compressorPressure') == 231
          and rec.get('waterStrike') is False, str({k: rec.get(k) for k in ('airPressure', 'compressorPressure', 'waterStrike')}))
    check('the saved end time is the press of END PIPE, not of Save',
          at_press(rec.get('endTime'), window) and saved_at - epoch_ms(rec['endTime']) >= (OPEN_SECONDS - 1) * 1000,
          f"press {window}, saved {saved_at}, endTime {rec.get('endTime')}")
    check('the saved drilling time is the one the dialog showed', rec.get('durationSeconds') == first['secs'],
          f"saved {rec.get('durationSeconds')} shown {first['secs']}")
    wall = (epoch_ms(rec['endTime']) - epoch_ms(rec['startTime'])) / 1000
    check('and it is the time from START to the press', abs(rec['durationSeconds'] - wall) <= 1,
          f"{rec['durationSeconds']} vs {wall:.1f}")
    check('the saved rate is the one shown, and length over drilling time',
          f"{rec['penetrationRate']:.1f}" == first['rate']
          and abs(rec['penetrationRate'] - round(4.55 / (rec['durationSeconds'] / 3600), 2)) < 0.011,
          f"saved {rec['penetrationRate']} shown {first['rate']}")

    # --------------------------------------------------- criteria 6, 1 and 10
    section('A6/A1/A10. Second pipe: carried pressures, a pause taken before, the event and pause sheets')
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(1500)

    ev_window = pressed(page, lambda: page.locator('button:has-text("Water Strike")').first.click())
    ev = page.get_by_role('dialog', name='Log drilling event')
    ev.wait_for(state='visible', timeout=10000)
    n_events = len(events_of(page, bh_id))
    check('the water-strike discharge, static level and duration start empty',
          field(page, 'Estimated discharge (L/min)').input_value() == ''
          and field(page, 'Static water level (m)').input_value() == ''
          and field(page, 'Duration (min)').input_value() == '')
    page.get_by_text('SAVE FIELD EVENT').click()
    page.wait_for_timeout(400)
    check('a water strike without a discharge is refused with a visible message',
          alert_shown(ev) and ev.is_visible() and len(events_of(page, bh_id)) == n_events)
    check('RF-217 event dialog: the missing discharge has focus and is the one marked aria-invalid',
          only_invalid(ev, field(page, 'Estimated discharge (L/min)')), invalid_detail(ev))
    field(page, 'Estimated discharge (L/min)').fill('180')
    page.wait_for_timeout(max(0, 4000 - (page.evaluate('Date.now()') - ev_window[1])))
    ev_saved_at = page.evaluate('Date.now()')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)
    strike_ev = next((e for e in events_of(page, bh_id) if e['type'] == 'Water Strike'), {})
    check('the event is saved with the discharge typed, and no static level or duration nobody gave',
          strike_ev.get('details', {}).get('waterStrikeLpm') == 180
          and strike_ev['details'].get('staticWaterLevel') is None and strike_ev.get('durationMinutes') is None,
          json.dumps(strike_ev)[:240])
    check('the event\'s time is the press of its button, not of Save',
          at_press(strike_ev.get('timestamp'), ev_window)
          and ev_saved_at - epoch_ms(strike_ev['timestamp']) >= 3000,
          f"press {ev_window}, saved {ev_saved_at}, timestamp {strike_ev.get('timestamp')}")

    timer = lambda: next((t for t in (ls(page, 'wwdm_active_timer') or {}).values() if t.get('isActive')), None)
    pause_window = pressed(page, lambda: page.get_by_text('PAUSE', exact=True).click())
    page.get_by_text('Weather', exact=True).wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(4000)
    chosen_at = page.evaluate('Date.now()')
    page.get_by_text('Weather', exact=True).click()
    page.wait_for_timeout(600)
    pause = (timer() or {}).get('pauses', [{}])[-1]
    check('the pause starts at the press of PAUSE, not when a reason was picked',
          at_press(pause.get('start'), pause_window) and chosen_at - epoch_ms(pause['start']) >= 3000,
          f"press {pause_window}, chosen {chosen_at}, start {pause.get('start')}")
    pause_ev = next((e for e in events_of(page, bh_id) if e['type'] == 'Drilling Paused'), {})
    check('the Drilling Paused event carries the same instant', pause_ev.get('timestamp') == pause.get('start'),
          f"{pause_ev.get('timestamp')} vs {pause.get('start')}")
    page.wait_for_timeout(1500)
    page.get_by_text('RESUME DRILLING').click()
    page.wait_for_timeout(2200)

    window = pressed(page, lambda: page.get_by_text('END PIPE', exact=True).click())
    ep.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(500)
    first = end_pipe_shown(page)
    check('the second pipe starts from the first pipe\'s pressures',
          field(page, 'Air pressure (PSI)').input_value() == '265'
          and field(page, 'Compressor pressure (PSI)').input_value() == '231',
          f"{field(page, 'Air pressure (PSI)').input_value()!r} {field(page, 'Compressor pressure (PSI)').input_value()!r}")
    check('the dialog shows the pause', first['paused'] is not None and first['paused'] >= 4, str(first))
    ep.locator('select').first.select_option(FORMATIONS[1])
    ep.get_by_role('button', name='NO', exact=True).click()
    field(page, 'Estimated flow rate (L/min)').fill('120')
    page.wait_for_timeout(max(0, OPEN_SECONDS * 1000 - (page.evaluate('Date.now()') - window[1])))
    later = end_pipe_shown(page)
    check('with a pause taken before, the dialog still shows the same values while open', later == first,
          f'{first} -> {later}')
    saved_at = page.evaluate('Date.now()')
    page.get_by_text('SAVE PIPE RECORD').click()
    ep.wait_for(state='hidden', timeout=10000)
    rec = pipes()[-1]
    check('pipe 2: end time is the press', at_press(rec['endTime'], window)
          and saved_at - epoch_ms(rec['endTime']) >= (OPEN_SECONDS - 1) * 1000, rec['endTime'])
    check('pipe 2: saved drilling and paused time are the ones shown',
          rec['durationSeconds'] == first['secs'] and rec['pausedSeconds'] == first['paused'],
          f"saved {rec['durationSeconds']}/{rec['pausedSeconds']} shown {first}")
    wall = (epoch_ms(rec['endTime']) - epoch_ms(rec['startTime'])) / 1000
    check('pipe 2: drilling time is START to the press, less the pause',
          abs(rec['durationSeconds'] + rec['pausedSeconds'] - wall) <= 1.5,
          f"{rec['durationSeconds']} + {rec['pausedSeconds']} vs {wall:.1f}")
    check('pipe 2: saved rate is the one shown', f"{rec['penetrationRate']:.1f}" == first['rate'],
          f"{rec['penetrationRate']} vs {first['rate']}")
    check('pipe 2: strike saved with the flow typed and no static level',
          rec['waterStrike'] is True and rec['waterStrikeDetails'].get('flowRateLpm') == 120
          and rec['waterStrikeDetails'].get('staticWaterLevel') is None, str(rec.get('waterStrikeDetails')))

    # ------------------------------------------------------------ criterion 1
    section('A1. Ending while paused closes the pause at the press')
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(1500)
    page.get_by_text('PAUSE', exact=True).click()
    page.get_by_text('Safety stop', exact=True).click()
    page.wait_for_timeout(2000)
    window = pressed(page, lambda: page.get_by_text('END PIPE', exact=True).click())
    ep.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(500)
    first = end_pipe_shown(page)
    ep.locator('select').first.select_option(FORMATIONS[2])
    page.wait_for_timeout(max(0, OPEN_SECONDS * 1000 - (page.evaluate('Date.now()') - window[1])))
    later = end_pipe_shown(page)
    check('ended while paused: the dialog shows the same values while open', later == first, f'{first} -> {later}')
    page.get_by_text('SAVE PIPE RECORD').click()
    ep.wait_for(state='hidden', timeout=10000)
    rec = pipes()[-1]
    last_pause = (rec.get('pauses') or [{}])[-1]
    check('the open pause is closed at the end of the pipe, which is the press',
          last_pause.get('end') == rec['endTime'] and at_press(rec['endTime'], window),
          f"pause end {last_pause.get('end')} endTime {rec['endTime']} press {window}")
    check('the time the dialog stayed open is not counted as paused time either',
          rec['pausedSeconds'] == first['paused']
          and abs(rec['pausedSeconds'] - (epoch_ms(rec['endTime']) - epoch_ms(last_pause['start'])) / 1000) <= 1,
          f"paused {rec['pausedSeconds']} shown {first['paused']}")
    safety = next((e for e in events_of(page, bh_id)
                   if e['type'] == 'Drilling Paused' and e['id'] == last_pause.get('eventId')), {})
    check('its Drilling Paused event is closed at that same instant',
          safety.get('details', {}).get('resumedAt') == rec['endTime'], str(safety.get('details'))[:160])

    # ----------------------------------------------------------- criterion 10
    section('A10. Cancel Pipe: the time of the press')
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(1500)
    window = pressed(page, lambda: page.get_by_text('Cancel Pipe').first.click())
    page.get_by_role('alertdialog').wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(4000)
    answered_at = page.evaluate('Date.now()')
    _target.answer_dialog(page)
    page.wait_for_timeout(800)
    cancelled = next((e for e in events_of(page, bh_id) if 'cancelled' in (e.get('title') or '')), {})
    check('the cancellation is timed at the press, not at the confirmation',
          at_press(cancelled.get('timestamp'), window) and answered_at - epoch_ms(cancelled['timestamp']) >= 3000,
          f"press {window}, answered {answered_at}, timestamp {cancelled.get('timestamp')}")
    check('no pipe was written by the cancellation', len(pipes()) == 3, str(len(pipes())))

    section('A1. Closing End Pipe and pressing it again is a new press')
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(1500)
    page.get_by_text('END PIPE', exact=True).click()
    ep.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(400)
    first = end_pipe_shown(page)
    close_dialog(ep)
    check('closing the dialog writes no pipe and the pipe keeps running',
          len(pipes()) == 3 and timer() is not None and not page.locator('button:has-text("END PIPE")').is_disabled())
    page.wait_for_timeout(3000)
    window = pressed(page, lambda: page.get_by_text('END PIPE', exact=True).click())
    ep.wait_for(state='visible', timeout=10000)
    page.wait_for_timeout(400)
    second = end_pipe_shown(page)
    check('pressed again later, the dialog shows the time of the new press',
          second['secs'] >= first['secs'] + 2, f'{first} -> {second}')
    ep.locator('select').first.select_option(FORMATIONS[3])
    page.get_by_text('SAVE PIPE RECORD').click()
    ep.wait_for(state='hidden', timeout=10000)
    rec = pipes()[-1]
    check('and the pipe ends at the second press', at_press(rec['endTime'], window)
          and rec['durationSeconds'] == second['secs'], f"{rec['endTime']} {rec['durationSeconds']} {second}")
    check('a fourth pipe is saved on the carried pressures alone',
          len(pipes()) == 4 and pipes()[-1]['airPressure'] == 265 and pipes()[-1]['compressorPressure'] == 231,
          str([(r['pipeNumber'], r['airPressure'], r['compressorPressure']) for r in pipes()]))

    # ------------------------------------------------------------ criterion 6
    section('A6. Event dialogs: empty measurements, required where the type records them')
    DURATION, LITRES, COST = 'Duration (min)', 'Diesel added (liters)', 'Total cost'
    saves = lambda: len(events_of(page, bh_id))

    def refused_event(ev, n_events):
        return alert_shown(ev) and ev.is_visible() and saves() == n_events

    # RF-221: the cost of a refuelling is optional, so it is no longer in the
    # required list (it used to be; the litres still are). It still starts empty.
    needs = {'Breakdown': [DURATION], 'Bit Change': [DURATION], 'Maintenance': [DURATION],
             'Refueling': [DURATION, LITRES]}
    for label, required in needs.items():
        ev = open_event(page, label)
        n_events = saves()
        starts_empty = required + ([COST] if label == 'Refueling' else [])
        check(f'{label}: the measurement fields start empty',
              all(field(page, r).input_value() == '' for r in starts_empty),
              str({r: field(page, r).input_value() for r in starts_empty}))
        ok, detail = all_named(ev, 4)
        check(f'RF-217 {label}: every input of the event dialog has an accessible name', ok, detail)
        page.get_by_text('SAVE FIELD EVENT').click()
        page.wait_for_timeout(400)
        check(f'{label}: refused with a visible message when nothing is typed', refused_event(ev, n_events))
        check(f'RF-217 {label}: the first field refused (the duration) has focus and is the one marked aria-invalid',
              only_invalid(ev, field(page, DURATION)), invalid_detail(ev))
        for skip in required:
            for r in required:
                field(page, r).fill('' if r == skip else '7')
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(350)
            check(f'{label}: refused with only "{skip}" left empty', refused_event(ev, n_events))
            check(f'RF-217 {label}: with only "{skip}" empty, that field has focus and is the one marked',
                  only_invalid(ev, field(page, skip)), invalid_detail(ev))
            field(page, skip).fill('7')
            check(f'RF-217 {label}: the mark on "{skip}" is cleared once it is corrected',
                  ev.locator('[aria-invalid="true"]').count() == 0, invalid_detail(ev))
        field(page, DURATION).fill('-3')
        page.get_by_text('SAVE FIELD EVENT').click()
        page.wait_for_timeout(350)
        check(f'{label}: a negative duration is refused', refused_event(ev, n_events))
        check(f'RF-216 {label} (duration required): the negative duration has focus and is the one marked',
              only_invalid(ev, field(page, DURATION)), invalid_detail(ev))
        # RF-213: minutes are whole. A decimal is refused in the form, nothing is written.
        for decimal in ('7.5', '0.5'):
            field(page, DURATION).fill(decimal)
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(350)
            check(f'RF-213 {label}: a duration of {decimal} minutes is refused with a visible message, nothing written',
                  refused_event(ev, n_events) and only_invalid(ev, field(page, DURATION)),
                  f'{alert_text(ev)!r} {invalid_detail(ev)}')
        check(f'RF-213 {label}: the message says the minutes must be whole',
              re.search(r'whole|decimal|fraction', alert_text(ev), re.I) is not None, alert_text(ev))
        if label == 'Refueling':
            hours = ev.locator('input[type="number"]').evaluate_all('(els) => els.map(e => e.value)')
            check('Refueling: the engine and compressor hours carried from the borehole stay',
                  hours.count('100') == 1 and hours.count('50') == 1, str(hours))
            # RF-221 (replaces "refused with only Total cost left empty", which the
            # requirement no longer asks for): the cost is optional, never negative.
            field(page, DURATION).fill('20')
            field(page, LITRES).fill('150')
            field(page, COST).fill('-5')
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(350)
            check('RF-221 Refueling: a negative cost is refused', refused_event(ev, n_events),
                  f'alert={alert_text(ev)!r} open={ev.is_visible()} events {n_events} -> {saves()}')
            check('RF-221/RF-217 Refueling: the negative cost has focus and is the one marked aria-invalid',
                  ev.is_visible() and only_invalid(ev, field(page, COST)),
                  invalid_detail(ev) if ev.is_visible() else 'dialog closed')
            if ev.is_visible():
                field(page, LITRES).fill('')
                field(page, COST).fill('')
                page.get_by_text('SAVE FIELD EVENT').click()
                page.wait_for_timeout(350)
                check('RF-221 Refueling: the litres are still required when the cost is empty',
                      refused_event(ev, n_events) and only_invalid(ev, field(page, LITRES)), invalid_detail(ev))
                field(page, LITRES).fill('-1')
                page.get_by_text('SAVE FIELD EVENT').click()
                page.wait_for_timeout(350)
                check('RF-221 Refueling: negative litres are refused', refused_event(ev, n_events))
                field(page, LITRES).fill('150')
                page.get_by_text('SAVE FIELD EVENT').click()
                page.wait_for_timeout(600)
            fuel = [e for e in events_of(page, bh_id) if e['type'] == 'Refueling']
            check('RF-221 Refueling: saved with the cost empty',
                  not ev.is_visible() and len(fuel) == 1 and saves() == n_events + 1,
                  f'open={ev.is_visible()} refuelling events={len(fuel)} alert={alert_text(ev) if ev.is_visible() else ""!r}')
            stored = (fuel[0] if fuel else {}).get('details', {})
            check('RF-221 Refueling: the stored event has no cost (absent, not 0), and the litres and minutes typed',
                  len(fuel) == 1 and stored.get('fuelCost') is None and stored.get('fuelLiters') == 150
                  and fuel[0].get('durationMinutes') == 20, json.dumps(fuel[:1])[:300])
            if ev.is_visible():
                close_dialog(ev)
        elif label == 'Breakdown':
            field(page, DURATION).fill('45')
            page.get_by_text('SAVE FIELD EVENT').click()
            ev.wait_for(state='hidden', timeout=10000)
            saved = next((e for e in events_of(page, bh_id) if e['type'] == 'Breakdown'), {})
            check('Breakdown: saved with the duration typed', saved.get('durationMinutes') == 45
                  and saved.get('isNPT') is True, str(saved.get('durationMinutes')))
        else:
            close_dialog(ev)

    section('A6. Event types whose duration is optional (RF-216, RF-213, RF-217)')
    # The button, and what else the type needs before it can be saved.
    optional = {'Rod Connection': {}, 'Water Strike': {'Estimated discharge (L/min)': '50'},
                'Formation': {}, 'Take Photo': {}}
    for label, others in optional.items():
        ev = open_event(page, label, exact=True)
        n_events = saves()
        check(f'{label}: the duration starts empty', field(page, DURATION).input_value() == '',
              repr(field(page, DURATION).input_value()))
        ok, detail = all_named(ev, 4)
        check(f'RF-217 {label}: every input of the event dialog has an accessible name', ok, detail)
        for name, value in others.items():
            field(page, name).fill(value)
        for bad, rf, what in (('-3', 'RF-216', 'a negative duration'), ('-0.5', 'RF-216', 'a negative decimal duration'),
                              ('7.5', 'RF-213', 'a duration of 7.5 minutes')):
            field(page, DURATION).fill(bad)
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(350)
            check(f'{rf} {label} (duration optional): {what} is refused with a visible message, nothing written',
                  refused_event(ev, n_events), f'alert={alert_text(ev)!r} open={ev.is_visible()} events {n_events} -> {saves()}')
            check(f'RF-217 {label}: {what} leaves the duration with focus and the one marked aria-invalid',
                  ev.is_visible() and only_invalid(ev, field(page, DURATION)),
                  invalid_detail(ev) if ev.is_visible() else 'dialog closed')
            if not ev.is_visible():       # it was saved: do not let the next step type into nothing
                ev = open_event(page, label, exact=True)
                n_events = saves()
                for name, value in others.items():
                    field(page, name).fill(value)
        if label == 'Rod Connection':
            # "7.0" is seven whole minutes (RF-213): accepted, and stored as the integer 7.
            field(page, DURATION).fill('7.0')
            check('RF-217 Rod Connection: the mark is cleared once the duration is corrected',
                  ev.locator('[aria-invalid="true"]').count() == 0, invalid_detail(ev))
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(600)
            rod = [e for e in events_of(page, bh_id) if e['type'] == 'Rod Connection']
            check('RF-213 Rod Connection: a duration typed as "7.0" is saved, as the whole number 7',
                  not ev.is_visible() and len(rod) == 1 and rod[0].get('durationMinutes') == 7
                  and isinstance(rod[0].get('durationMinutes'), int), json.dumps(rod[:1])[:200])
            check('Rod Connection: an optional duration does not make the event downtime',
                  len(rod) == 1 and rod[0].get('isNPT') is False)
            if ev.is_visible():
                close_dialog(ev)
        elif label == 'Formation':
            # zero is not negative, and an optional duration may be left empty
            field(page, DURATION).fill('')
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(600)
            changed = [e for e in events_of(page, bh_id) if e['type'] == 'Change Formation']
            check('Formation: saved with the optional duration left empty, and none stored',
                  not ev.is_visible() and len(changed) == 1 and changed[0].get('durationMinutes') is None,
                  json.dumps(changed[:1])[:200])
            if ev.is_visible():
                close_dialog(ev)
        else:
            close_dialog(ev)
        check(f'{label}: nothing refused was written', saves() == n_events + (1 if label in ('Rod Connection', 'Formation') else 0),
              f'{n_events} -> {saves()}')

    # after pipe 4 ended: a second strike, logged as an event only
    ev = open_event(page, 'Water Strike')
    field(page, 'Estimated discharge (L/min)').fill('95')
    field(page, 'Static water level (m)').fill('21.5')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)

    # ------------------------------------------------------------ criterion 2
    section('A2. Water strikes on the field app (offline borehole)')
    counts = strike_counts(page, bh_id)
    check('Pipe Log, Downtime and Analytics agree on two strikes',
          counts['pipe_log'] == 2 and counts['downtime'] == 2 and len(counts['analytics']) == 2, str(counts))
    check('the strike filter and the Analytics rows hold pipe 2 (ticked) and pipe 4 (event after it)',
          counts['filter'] == [2, 4] and counts['analytics'] == [2, 4], str(counts))
    check('the ticked pipe shows its own flow, the event\'s pipe the event\'s; nothing made up',
          '120 l/min' in counts['badges'].get(2, '').lower() and '95 l/min' in counts['badges'].get(4, '').lower(),
          str(counts['badges']))

    section('A2. The Excel report counts the same strikes')
    goto_tab(page, 'Pipe Log')
    try:
        with page.expect_download(timeout=30000) as dl:
            page.click('button:has-text("Export to Excel")')
        summary, log = xlsx_rows(dl.value.path(), 1), xlsx_rows(dl.value.path(), 2)
    except Exception as e:
        summary, log = [], []
        check('the Excel report downloads', False, str(e)[:120])
    total = next((row[1] for row in summary if row and row[0] == 'Water Strikes' and len(row) > 1), None)
    check('its summary says two water strikes', total is not None and float(total) == 2, str(total))
    marked = {int(float(row[0])): row for row in log[1:] if 'YES' in row}
    check('its pipe log marks pipes 2 and 4', sorted(marked) == [2, 4], str(sorted(marked)))
    check('with the flow of each: the pipe\'s own, and the event\'s',
          '120' in marked.get(2, []) and '95' in marked.get(4, []) and '21.5' in marked.get(4, []),
          str([marked.get(2), marked.get(4)])[:300])

    # ------------------------------------------------------------ criterion 3
    section('A3. Downtime shows local time')
    goto_tab(page, 'Downtime')
    rows = page.locator('tbody tr').all_inner_texts()
    evs = events_of(page, bh_id)
    wrong = [(e['title'], local_minute(e['timestamp'])) for e in evs
             if not any(local_minute(e['timestamp']) in row for row in rows)]
    check(f'every event ({len(evs)}) is listed at its local time ({ZONE})', len(evs) >= 5 and not wrong, str(wrong))
    utc = [e['timestamp'][:16].replace('T', ' ') for e in evs]
    check('no event is listed at its UTC time', not any(u in row for u in utc for row in rows),
          str([u for u in utc if any(u in row for row in rows)]))

    # ------------------------------------------------------------ criterion 7
    section('A7. Formation chart labels every bar')
    chart = """() => {
      const h = [...document.querySelectorAll('h2, h3, h4')].find(x => /meters drilled in\\s+each formation/i.test(x.textContent));
      if (!h) return null;
      let box = h.parentElement;
      while (box && !box.querySelector('svg.recharts-surface')) box = box.parentElement;
      const svg = box.querySelector('svg.recharts-surface');
      const frame = svg.getBoundingClientRect();
      const labels = [...svg.querySelectorAll('.recharts-xAxis-tick-labels text')].map(t => {
        const r = t.getBoundingClientRect();
        const parts = [...t.querySelectorAll('tspan')].map(s => s.textContent.trim());
        return { name: (parts.length ? parts : [t.textContent.trim()]).join(' '),
                 inside: r.left >= frame.left - 1 && r.right <= frame.right + 1
                         && r.top >= frame.top - 1 && r.bottom <= frame.bottom + 1 && r.width > 0 };
      });
      return { labels, bars: svg.querySelectorAll('.recharts-bar-rectangle').length };
    }"""
    for width in (1280, 411):
        page.set_viewport_size({'width': width, 'height': 1100})
        goto_tab(page, 'Charts')
        page.wait_for_timeout(1500)
        got = page.evaluate(chart) or {'labels': [], 'bars': 0}
        names = sorted(label['name'] for label in got['labels'])
        check(f'[{width}px] one label per bar, each formation named in full',
              names == sorted(FORMATIONS) and got['bars'] == len(FORMATIONS), f"bars={got['bars']} labels={names}")
        check(f'[{width}px] no label is cut off by the chart\'s edge',
              bool(got['labels']) and all(label['inside'] for label in got['labels']),
              str([label['name'] for label in got['labels'] if not label['inside']]))
        page.screenshot(path=f'{OUT}/tf-formations-{width}.png', full_page=True)
    page.set_viewport_size({'width': 1280, 'height': 1100})

    check('[A] no JS errors', not errs, str(errs[:2]))
    ctx.close()

    # ---------------------------------------------------- criterion 5, granted
    section('A5. Find my position, permission granted')
    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE,
                              permissions=['geolocation'],
                              geolocation={'latitude': -1.28333, 'longitude': 36.81667})
    page = ctx.new_page()
    # The real lookup, held for a moment so the busy state can be seen.
    page.add_init_script("""(() => {
      const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (ok, fail, opts) =>
        setTimeout(() => real(ok, fail, opts), 1500);
    })()""")
    page.goto(APP, wait_until='networkidle')
    page.get_by_role('button', name='Continue without signing in').click()
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    page.locator('header button:has(svg.lucide-chevron-down), header button:has-text("BH-")').first.click()
    page.wait_for_timeout(400)
    page.click('button:has-text("New Borehole")')
    dlg = page.get_by_role('dialog', name='New borehole')
    dlg.wait_for(state='visible', timeout=10000)
    dlg.get_by_role('button', name='Find my position').click()
    page.wait_for_timeout(300)
    busy = dlg.get_by_role('button', name=re.compile('Finding position'))
    check('while it runs the button says "Finding position…" and cannot be pressed twice',
          busy.count() == 1 and busy.is_disabled())
    dlg.get_by_role('button', name='Find my position').wait_for(state='visible', timeout=30000)
    page.wait_for_timeout(300)
    check('a granted position fills latitude and longitude',
          float(field(page, 'Latitude').input_value() or 'nan') == -1.28333
          and float(field(page, 'Longitude').input_value() or 'nan') == 36.81667,
          f"{field(page, 'Latitude').input_value()!r}, {field(page, 'Longitude').input_value()!r}")
    check('and shows no error', not alert_shown(dlg))
    close_dialog(dlg)

    # ------------------------------------------------------------ criterion 9
    section('A9. The Borehole Summary card follows the theme')
    card = """() => {
      const h = [...document.querySelectorAll('h2')].find(x => /borehole summary/i.test(x.textContent));
      let box = h;
      const lum = (c) => { const m = c.match(/[\\d.]+/g).map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
      while (box && /rgba\\(0, 0, 0, 0\\)|transparent/.test(getComputedStyle(box).backgroundColor)) box = box.parentElement;
      return { bg: lum(getComputedStyle(box).backgroundColor), text: lum(getComputedStyle(box).color) };
    }"""
    light = page.evaluate(card)
    check('in the light look it is a light card with dark text', light['bg'] > 0.8 and light['text'] < 0.4, str(light))
    page.evaluate("""() => { const s = JSON.parse(localStorage.getItem('wwdm_settings'));
        s.sunlightMode = false; localStorage.setItem('wwdm_settings', JSON.stringify(s)); }""")
    page.reload(wait_until='networkidle')
    page.get_by_role('button', name='Continue without signing in').click()
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    dark = page.evaluate(card)
    check('in the dark look it is a dark card with light text',
          page.evaluate("document.documentElement.getAttribute('data-theme')") == 'dark'
          and dark['bg'] < 0.3 and dark['text'] > 0.7, str(dark))
    ctx.close()


# ==========================================================================
# Part B: a linked device and the dashboard, on the tested project.
# ==========================================================================
def api(path, tok):
    q = urllib.request.Request(_target.URL + path)
    q.add_header('apikey', _target.KEY)
    q.add_header('Authorization', f'Bearer {tok}')
    return json.loads(urllib.request.urlopen(q).read().decode())


QUEUE = "() => JSON.parse(localStorage.getItem('wwdm_outbox') || '[]').length"
BADGE = """() => {
  const b = [...document.querySelectorAll('header button')]
    .find(x => /waiting|uploading|uploaded/i.test(x.innerText));
  return b ? { text: b.innerText.trim(), title: b.title || '', disabled: b.disabled } : null;
}"""


def says_uploaded(body):
    """Whether a screen claims, in a line of its own as the badge does, that everything is uploaded."""
    return re.search(r'^\s*uploaded\s*$', body, re.I | re.M) is not None


def drained(page, seconds=60):
    for _ in range(seconds):
        if page.evaluate(QUEUE) == 0:
            return True
        page.wait_for_timeout(1000)
    return page.evaluate(QUEUE) == 0


def badge_reads(page, pattern, seconds=30):
    """Wait for the badge to read `pattern`; returns the last badge seen."""
    seen = None
    for _ in range(seconds * 4):
        seen = page.evaluate(BADGE)
        if seen and re.fullmatch(pattern, seen['text']):
            return seen
        page.wait_for_timeout(250)
    return seen


def part_b(browser, driller_tok, admin_tok):
    field_ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE)
    page = field_ctx.new_page()
    office = browser.new_context(viewport={'width': 1440, 'height': 900}, timezone_id=ZONE).new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    office.on('pageerror', lambda e: errs.append(str(e)))

    section('B. Link the device and create the borehole through the dialog')
    page.goto(APP, wait_until='networkidle')
    page.fill('input[type="email"]', _target.DRILLER1)
    page.fill('input[type="password"]', _target.PASSWORD)
    page.get_by_role('button', name='Sign in', exact=True).click()
    # Linking clears the sample job and pulls the account's own boreholes: wait for the
    # sign-in screen to go and for that to settle before touching a form.
    page.locator('input[type="email"]').wait_for(state='hidden', timeout=60000)
    page.wait_for_function(
        "() => /No borehole on this phone yet|CURRENT DEPTH/i.test(document.body.innerText)", timeout=60000)
    page.wait_for_timeout(5000)
    if 'No borehole on this phone yet' in page.inner_text('body'):
        page.get_by_role('button', name='Create a borehole').click()
    else:
        page.locator('header button:has(svg.lucide-chevron-down), header button:has-text("BH-")').first.click()
        page.wait_for_timeout(400)
        page.click('button:has-text("New Borehole")')
    dlg = page.get_by_role('dialog', name='New borehole')
    dlg.wait_for(state='visible', timeout=10000)
    page.fill('input[placeholder*="BH-2026-08"]', WELL_B)
    page.fill('input[placeholder*="Rift Valley"]', 'Tester findings')
    _forms.fill_new_borehole(page)
    page.get_by_role('button', name='Create borehole', exact=True).click()
    dlg.wait_for(state='hidden', timeout=10000)
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    bh_id = borehole_named(page, WELL_B)['id']

    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    check('[B] the borehole and its first pipe upload', drained(page), str(page.evaluate(QUEUE)))
    row = lambda: api(f'/rest/v1/boreholes?select=modified_at,received_at&id=eq.{bh_id}', admin_tok)[0]
    first_server = row()

    # ------------------------------------------------------------ criterion 4
    section('B4. Dashboard "Last upload"')
    office.goto(f'{APP}/admin.html', wait_until='networkidle')
    office.fill('input[type="email"]', _target.ADMIN1)
    office.fill('input[type="password"]', _target.PASSWORD)
    office.get_by_role('button', name='Sign in').click()
    office.locator('tr', has_text=WELL_B).wait_for(state='visible', timeout=60000)
    last_received = lambda: office.locator('tr', has_text=WELL_B).locator('td').last.inner_text().strip()
    as_shown = lambda iso: office.evaluate('(t) => new Date(t).toLocaleString()', iso)
    first_shown = last_received()
    check('[B] "Last upload" shows the last time the server took a change (modified_at)',
          first_shown == as_shown(first_server['modified_at']),
          f"shown {first_shown!r}, modified_at {as_shown(first_server['modified_at'])!r}")

    # ------------------------------------------------------------ criterion 2
    # pipe 2: a strike logged as an event while it is drilled AND ticked at End Pipe: one strike
    page.get_by_text('START PIPE', exact=True).click()
    page.wait_for_timeout(1500)
    ev = open_event(page, 'Water Strike')
    field(page, 'Estimated discharge (L/min)').fill('180')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)
    page.wait_for_timeout(1200)
    page.get_by_text('END PIPE', exact=True).click()
    ep = page.get_by_role('dialog', name='End pipe')
    ep.wait_for(state='visible', timeout=10000)
    ep.locator('select').first.select_option(FORMATIONS[1])
    ep.get_by_role('button', name='NO', exact=True).click()
    field(page, 'Estimated flow rate (L/min)').fill('120')
    page.get_by_text('SAVE PIPE RECORD').click()
    ep.wait_for(state='hidden', timeout=10000)
    # pipe 3: not ticked; a Water Strike event after it ended
    drill(page, formation=FORMATIONS[2])
    page.wait_for_timeout(1200)
    ev = open_event(page, 'Water Strike')
    field(page, 'Estimated discharge (L/min)').fill('95')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)
    check('[B] the later pipes and events upload', drained(page), str(page.evaluate(QUEUE)))

    second_server = row()
    office.reload(wait_until='networkidle')
    office.locator('tr', has_text=WELL_B).wait_for(state='visible', timeout=60000)
    second_shown = last_received()
    check('[B] the server\'s last-change time moved when the later pipes arrived',
          epoch_ms(second_server['modified_at']) > epoch_ms(first_server['modified_at'])
          and second_server['received_at'] == first_server['received_at'],
          f"{first_server['modified_at']} -> {second_server['modified_at']}")
    check('[B] "Last upload" is later than its first value, and is that time',
          second_shown == as_shown(second_server['modified_at']) and second_shown != first_shown,
          f'{first_shown!r} -> {second_shown!r}')
    names = office.locator('tbody tr td:first-child').all_inner_texts()
    check('[B] the borehole that just changed is first in the list (newest first)',
          bool(names) and WELL_B in names[0], str(names[:3]))

    section('B2. One borehole, one number of water strikes on every screen')
    counts = strike_counts(page, bh_id)
    check('[B] Pipe Log button, Downtime tab and Analytics rows all say two strikes',
          counts['pipe_log'] == 2 and counts['downtime'] == 2 and len(counts['analytics']) == 2, str(counts))
    check('[B] the Pipe Log strike filter holds both pipes: the ticked one and the event\'s',
          counts['filter'] == [2, 3], str(counts['filter']))
    check('[B] the Analytics rows mark the same two pipes', counts['analytics'] == [2, 3], str(counts['analytics']))
    check('[B] the event on the ticked pipe is the same strike: the pipe\'s flow wins, counted once',
          '120 l/min' in counts['badges'].get(2, '').lower() and 'strikes' not in counts['badges'].get(2, '').lower(),
          str(counts['badges']))
    server_events = api(f'/rest/v1/drilling_events?select=id&type=eq.Water%20Strike&borehole_id=eq.{bh_id}'
                        '&deleted_at=is.null', admin_tok)
    check('[B] (both Water Strike events are on the server, so the dashboard counts from the same records)',
          len(server_events) == 2, str(len(server_events)))
    office.locator('tr', has_text=WELL_B).click()
    office.get_by_text('Water struck at').wait_for(state='visible', timeout=30000)
    banner = office.get_by_text('Water struck at').first.inner_text()
    check('[B] the dashboard banner: the shallowest strike, and that there are two',
          '9.1m' in banner and '120 L/min' in banner and '2 strikes' in banner, banner)
    water = office.evaluate("""() => {
      const table = [...document.querySelectorAll('table')]
        .find(t => [...t.querySelectorAll('th')].some(h => /^water strike$/i.test(h.textContent.trim())));
      const col = [...table.querySelectorAll('th')].findIndex(h => /^water strike$/i.test(h.textContent.trim()));
      return [...table.querySelectorAll('tbody tr')].map(r => [r.cells[0].textContent.trim(), r.cells[col].textContent.trim()]);
    }""")
    check('[B] the dashboard pipe table marks the same two pipes',
          sorted(n for n, w in water if w == 'YES') == ['#2', '#3'] or
          sorted(re.sub(r'\D', '', n) for n, w in water if w == 'YES') == ['2', '3'], str(water))

    # ------------------------------------------------------------ criterion 8
    section('B8. Header badge: waiting to upload online, offline only when offline')
    idle = page.evaluate(BADGE)
    check('[B] with nothing waiting the badge says Uploaded', bool(idle) and idle['text'] == 'Uploaded', str(idle))
    # The connection works but the uploads do not get through.
    held = lambda route: route.abort()
    field_ctx.route('**/rest/v1/**', held)
    drill(page, formation=FORMATIONS[3])
    pending = badge_reads(page, r'\d+ waiting to upload')
    queued = page.evaluate(QUEUE)
    check('[B] online with a change waiting, the badge reads "N waiting to upload"',
          bool(pending) and queued > 0 and pending['text'] == f'{queued} waiting to upload'
          and page.evaluate('navigator.onLine') is True, f'queue={queued} badge={pending}')
    check('[B] and never the word Offline', bool(pending) and 'offline' not in pending['text'].lower()
          and 'offline' not in pending['title'].lower(), str(pending))
    check('[B] it can be pressed to upload now', bool(pending) and pending['disabled'] is False, str(pending))
    field_ctx.set_offline(True)
    offline = badge_reads(page, r'\d+ waiting \(offline\)')
    check('[B] with the device offline it reads "N waiting (offline)"',
          bool(offline) and offline['text'] == f'{page.evaluate(QUEUE)} waiting (offline)', str(offline))
    field_ctx.set_offline(False)
    back = badge_reads(page, r'\d+ waiting to upload')
    check('[B] back on a connection it reads "N waiting to upload" again', bool(back) and back['text'].endswith('waiting to upload'),
          str(back))
    field_ctx.unroute('**/rest/v1/**', held)
    page.locator('header button:has-text("waiting to upload")').first.click()
    # The outbox retries a failed upload after its own backoff (30 s, doubling), which a
    # press does not shorten; F-1 changes nothing there, so wait it out.
    check('[B] once uploads get through again the waiting work is sent', drained(page, 240),
          str(page.evaluate(QUEUE)))
    settled = badge_reads(page, r'Uploaded')
    check('[B] and the badge returns to Uploaded', bool(settled) and settled['text'] == 'Uploaded', str(settled))

    # ------------------------------------------------------------------ RF-213
    section('B. RF-213: a duration is a whole number of minutes, and that is what reaches the server')
    ev = open_event(page, 'Breakdown')
    n_local, n_queue = len(events_of(page, bh_id)), page.evaluate(QUEUE)
    field(page, 'Duration (min)').fill('12.5')
    page.get_by_text('SAVE FIELD EVENT').click()
    page.wait_for_timeout(600)
    refused = ev.is_visible()
    check('[B] RF-213 a breakdown of 12.5 minutes is refused by the form with a visible message',
          refused and alert_shown(ev), f'dialog open={refused} alert={alert_text(ev) if refused else ""!r}')
    check('[B] RF-213 and nothing is written or queued for upload',
          len(events_of(page, bh_id)) == n_local and page.evaluate(QUEUE) == n_queue,
          f'events {n_local} -> {len(events_of(page, bh_id))}, queue {n_queue} -> {page.evaluate(QUEUE)}')
    if not refused:
        ev = open_event(page, 'Breakdown')
    field(page, 'Duration (min)').fill('12')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)
    whole = [e for e in events_of(page, bh_id) if e['type'] == 'Breakdown' and e.get('durationMinutes') == 12]
    up = drained(page, 60)
    stuck = [f"{o['entity']}: {o.get('lastError')}" for o in (ls(page, 'wwdm_outbox') or [])]
    on_server = (api(f"/rest/v1/drilling_events?select=id,duration_minutes&id=eq.{whole[0]['id']}", admin_tok)
                 if whole else [])
    check('[B] RF-213 corrected to 12 minutes it is saved, uploads, and the server holds 12',
          len(whole) == 1 and up and len(on_server) == 1 and on_server[0]['duration_minutes'] == 12,
          f'local={len(whole)} outbox={stuck} server={on_server}')
    all_breakdowns = api(f'/rest/v1/drilling_events?select=id,duration_minutes&type=eq.Breakdown&borehole_id=eq.{bh_id}',
                         admin_tok)
    check('[B] RF-213 the refused 12.5 never reached the server', len(all_breakdowns) == 1, str(all_breakdowns))

    # ------------------------------------------------------------------ RF-221
    section('B. RF-221: a refuelling without a cost reaches the server without one')
    ev = open_event(page, 'Refueling')
    _forms.fill_event(page, duration='15', litres='180')
    page.get_by_text('SAVE FIELD EVENT').click()
    page.wait_for_timeout(600)
    check('[B] RF-221 a refuelling with litres and no cost is saved', not ev.is_visible(),
          alert_text(ev) if ev.is_visible() else '')
    if ev.is_visible():
        close_dialog(ev)
    fuel = [e for e in events_of(page, bh_id) if e['type'] == 'Refueling']
    up = drained(page, 60)
    stuck = [f"{o['entity']}: {o.get('lastError')}" for o in (ls(page, 'wwdm_outbox') or [])]
    on_server = (api(f"/rest/v1/drilling_events?select=id,duration_minutes,details&id=eq.{fuel[0]['id']}", admin_tok)
                 if fuel else [])
    details = (on_server[0].get('details') or {}) if on_server else {}
    check('[B] RF-221 it uploads, with the litres typed and no cost (absent, not 0)',
          len(fuel) == 1 and up and len(on_server) == 1 and details.get('fuelLiters') == 180
          and details.get('fuelCost') is None and on_server[0]['duration_minutes'] == 15,
          f'local={len(fuel)} outbox={stuck} server={str(on_server)[:240]}')

    # W-2: the office reads the cost with its currency (the field app's half is in run_e2e.py).
    open_event(page, 'Refueling')
    _forms.fill_event(page, **_forms.EVENT_NEEDS['REFUELING'], currency=_forms.FUEL_CURRENCY)
    page.get_by_text('SAVE FIELD EVENT').click()
    up = drained(page, 60)
    office.goto(f'{APP}/admin.html', wait_until='networkidle')
    office.locator('tr', has_text=WELL_B).click()
    try:
        office.get_by_text('32,000 KES').wait_for(state='visible', timeout=20000)
        shown = True
    except Exception:
        shown = False
    check("[B] W-2 the office's event list shows the fuel cost with its currency", up and shown, f'uploaded={up}')

    # --------------------------------------------------- F-2 criterion 9 (RF-238)
    section('B9 (F-2, RF-238). An open, untouched dashboard list does not go stale')
    office.goto(f'{APP}/admin.html', wait_until='networkidle')
    office.locator('tr', has_text=WELL_B).wait_for(state='visible', timeout=60000)
    office.evaluate('() => { window.__sameDocument = true; }')
    depth_shown = lambda: office.locator('tr', has_text=WELL_B).locator('td').nth(4).inner_text().strip()
    goto_tab(page, 'Rig Control')

    def later_pipe():
        """A pipe that reaches the server after the list was read: (server row, depth)."""
        was = row()
        drill(page, formation=FORMATIONS[0])
        up = drained(page, 90)
        now = row()
        depth = api(f'/rest/v1/boreholes?select=current_depth&id=eq.{bh_id}', admin_tok)[0]['current_depth']
        return up and epoch_ms(now['modified_at']) > epoch_ms(was['modified_at']), now, float(depth)

    def list_shows(server_row, seconds):
        want = as_shown(server_row['modified_at'])
        for _ in range(seconds * 2):
            if last_received() == want:
                return True
            office.wait_for_timeout(500)
        return last_received() == want

    stale = last_received()
    check('[B] F-2/9 (the list is open and shows the last change so far)', stale == as_shown(row()['modified_at']),
          f'{stale!r}')
    moved, server_row, depth = later_pipe()
    check('[B] F-2/9 (a later pipe reaches the server and moves the last-change time)', moved, str(server_row))
    office.evaluate("() => { window.dispatchEvent(new Event('focus')); }")
    check('[B] F-2/9 after the tab regains focus, "Last upload" is the new time, with no reload',
          list_shows(server_row, 20) and last_received() != stale and office.evaluate('() => window.__sameDocument === true'),
          f'{stale!r} -> {last_received()!r}, server {as_shown(server_row["modified_at"])!r}')
    check('[B] F-2/9 and the depth in that row is the new depth', depth_shown().startswith(f'{depth:.1f} /'),
          f'{depth_shown()!r}, server {depth}')

    stale = last_received()
    moved, server_row, depth = later_pipe()
    check('[B] F-2/9 (another pipe reaches the server)', moved, str(server_row))
    office.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")
    check('[B] F-2/9 when the tab becomes visible, "Last upload" and the depth follow, with no reload',
          list_shows(server_row, 20) and last_received() != stale and depth_shown().startswith(f'{depth:.1f} /')
          and office.evaluate('() => window.__sameDocument === true'),
          f'{stale!r} -> {last_received()!r}, depth {depth_shown()!r}')

    stale = last_received()
    moved, server_row, depth = later_pipe()
    check('[B] F-2/9 (a third pipe reaches the server)', moved, str(server_row))
    check('[B] F-2/9 with no event at all, the list reads again by its own timer (within 60 s, 75 s allowed)',
          list_shows(server_row, 75) and last_received() != stale and depth_shown().startswith(f'{depth:.1f} /')
          and office.evaluate('() => window.__sameDocument === true'),
          f'{stale!r} -> {last_received()!r}, depth {depth_shown()!r}')
    names = office.locator('tbody tr td:first-child').all_inner_texts()
    check('[B] F-2/9 and the borehole that just changed is first in the list', bool(names) and WELL_B in names[0],
          str(names[:3]))

    check('[B] no JS errors', not errs, str(errs[:2]))
    page.screenshot(path=f'{OUT}/tf-field.png')
    office.screenshot(path=f'{OUT}/tf-office.png')


# ==========================================================================
# F-2 (the re-test of 1.3.2). Shared helpers of parts C and D.
# ==========================================================================
OUTBOX = "() => JSON.parse(localStorage.getItem('wwdm_outbox') || '[]')"
RECORD_TABLES = re.compile(r'/rest/v1/(boreholes|pipe_records|drilling_events|shift_logs)\b')


def link_device(page, email, password):
    page.goto(APP, wait_until='networkidle')
    page.fill('input[type="email"]', email)
    page.fill('input[type="password"]', password)
    page.get_by_role('button', name='Sign in', exact=True).click()
    page.locator('input[type="email"]').wait_for(state='hidden', timeout=60000)


def settle_after_link(page):
    page.wait_for_function(
        "() => /No borehole on this phone yet|CURRENT DEPTH/i.test(document.body.innerText)", timeout=60000)
    page.wait_for_timeout(5000)


def header_menu(page):
    page.locator('header button:has(svg.lucide-chevron-down), header button:has-text("BH-")').first.click()
    page.wait_for_timeout(400)


def create_borehole(page, name, project, client=None):
    """Through the real dialog; the new borehole becomes the active one. Returns its stored row."""
    if 'No borehole on this phone yet' in page.inner_text('body'):
        page.get_by_role('button', name='Create a borehole').click()
    else:
        header_menu(page)
        page.click('button:has-text("New Borehole")')
    dlg = page.get_by_role('dialog', name='New borehole')
    dlg.wait_for(state='visible', timeout=10000)
    page.fill('input[placeholder*="BH-2026-08"]', name)
    page.fill('input[placeholder*="Rift Valley"]', project)
    if client is not None:
        page.fill('input[placeholder*="Nairobi Water Authority"]', client)
    _forms.fill_new_borehole(page)
    page.get_by_role('button', name='Create borehole', exact=True).click()
    dlg.wait_for(state='hidden', timeout=10000)
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    return borehole_named(page, name)


def open_rig_settings(page):
    header_menu(page)
    page.get_by_text('Rig Settings', exact=True).click()
    page.wait_for_timeout(900)


def depth_card(page):
    """The number on the Rig Control "Current Depth" card."""
    text = page.evaluate(r"""() => {
      const label = [...document.querySelectorAll('span')].find(s => /^\s*current depth\s*$/i.test(s.textContent));
      return label && label.nextElementSibling ? label.nextElementSibling.innerText : null;
    }""")
    found = re.search(r'-?\d+(?:\.\d+)?', text or '')
    return float(found.group(0)) if found else None


def touches(op, bh_id):
    """Whether a queued operation would create or update the borehole or a record under it."""
    if op['op'] == 'delete':
        return False
    if op['entity'] == 'borehole':
        return op['entityId'] == bh_id
    return (op.get('payload') or {}).get('boreholeId') == bh_id


def back_online(ctx, page):
    ctx.set_offline(False)
    page.evaluate("() => { window.dispatchEvent(new Event('online')); }")


def waited(page, js, arg=None, seconds=30):
    try:
        page.wait_for_function(js, arg=arg, timeout=seconds * 1000)
        return True
    except Exception:
        return False


# ==========================================================================
# Part C: a linked device and the dashboard. F-2 criteria 1, 6 and 4.
# ==========================================================================
def part_c(browser, driller_tok, admin_tok):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE, accept_downloads=True)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))

    # What the route below does with the device's record requests:
    #   pass   nothing
    #   race   the first download request is sent to the server at once and its answer
    #          held back; uploads are held until that answer exists
    #   abort  every record request fails, as on a connection that drops them
    #   wire   the first write of a borehole is held on the wire (RF-252); the rest passes
    net = {'mode': 'pass', 'pull': None, 'writes': [], 'error': None, 'held': None}

    def on_record_request(route):
        request = route.request
        try:
            if net['mode'] == 'abort':
                return route.abort()
            if (net['mode'] == 'wire' and net['held'] is None and request.method == 'POST'
                    and '/rest/v1/boreholes' in request.url):
                net['held'] = route
                return None
            if net['mode'] == 'race' and net['pull'] is None:
                if request.method == 'GET' and '/rest/v1/boreholes?' in request.url and 'created_by=eq.' in request.url:
                    answer = route.fetch()
                    net['pull'] = (route, answer, answer.text())
                    return None
                if request.method in ('POST', 'PATCH'):
                    net['writes'].append(route)
                    return None
            return route.continue_()
        except Exception as e:               # a request of a page that is gone
            net['error'] = str(e)
            return None

    ctx.route(RECORD_TABLES, on_record_request)
    # Every download's first request, in order: the lower bound it asked from.
    asked_from = []
    page.on('request', lambda r: asked_from.append(urllib.parse.unquote(r.url).split('modified_at=gte.')[-1].split('&')[0])
            if r.method == 'GET' and '/rest/v1/boreholes?' in r.url and 'created_by=eq.' in r.url
            and 'modified_at=gte.' in r.url else None)
    server = lambda bh: api(f'/rest/v1/boreholes?select=current_depth,client,project,modified_at&id=eq.{bh}', admin_tok)
    stored = lambda bh: next((b for b in (ls(page, 'wwdm_boreholes') or []) if b['id'] == bh), None)

    section('C. Link the device; a borehole with no client (F-2 criterion 6, RF-235)')
    link_device(page, _target.DRILLER1, _target.PASSWORD)
    settle_after_link(page)
    made = create_borehole(page, WELL_C, 'Retest findings')        # the client is left empty
    bh_id = made['id']
    check('[C] F-2/6 a borehole created with no client is stored on the device with an empty client',
          made.get('client') == '', repr(made.get('client')))
    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    check('[C] the borehole and its first pipe upload', drained(page), str(page.evaluate(QUEUE)))
    first = server(bh_id)
    d1 = float(first[0]['current_depth']) if first else None
    check('[C] F-2/6 the server holds an empty client, not a made-up name',
          len(first) == 1 and not first[0]['client'], str(first))
    check('[C] F-2/6 the field app shows no made-up client anywhere on Rig Control',
          'Private Water Well' not in page.inner_text('body'))

    # ------------------------------------------------------------ criterion 1
    section('C1 (F-2, RF-234). Pipes logged offline; upload and download overlap after going online')
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[1])
    drill(page, formation=FORMATIONS[2])
    logged = pipes_of(page, bh_id)
    d3 = max((r['endDepth'] for r in logged), default=None)
    queued = page.evaluate(QUEUE)
    check('[C] (three pipes on the device, two of them unsent; the device is at the third pipe\'s depth)',
          len(logged) == 3 and queued > 0 and d1 is not None and d3 is not None and d3 > d1
          and stored(bh_id)['currentDepth'] == d3, f'pipes={len(logged)} queue={queued} d1={d1} d3={d3}')
    watermark = page.evaluate("() => localStorage.getItem('wwdm_pull_watermark')")

    net.update(mode='race', pull=None, writes=[])
    downloads_before = len(asked_from)
    back_online(ctx, page)
    for _ in range(120):
        if net['pull'] is not None:
            break
        page.wait_for_timeout(250)
    asked = net['pull'] is not None
    old_row = next((r for r in json.loads(net['pull'][2]) if r.get('id') == bh_id), None) if asked else None
    check('[C] (the download was asked for and answered by the server before the upload: it carries the borehole'
          ' at the first pipe\'s depth)',
          asked and old_row is not None and float(old_row['current_depth']) == d1,
          f"asked={asked} row={None if old_row is None else old_row.get('current_depth')} error={net['error']}")
    held_writes, net['writes'] = net['writes'], []
    net['mode'] = 'pass'
    for route in held_writes:
        route.continue_()
    up = drained(page, 90)
    now = server(bh_id)
    check('[C] (the upload finished while the download was still in flight: the server is at the third pipe\'s depth)',
          up and len(now) == 1 and float(now[0]['current_depth']) == d3 and stored(bh_id)['currentDepth'] == d3,
          f'drained={up} server={now}')
    if asked:
        with page.expect_response(lambda r: r.request.method == 'GET' and '/rest/v1/shift_logs?' in r.url,
                                  timeout=30000):
            net['pull'][0].fulfill(response=net['pull'][1])
        page.wait_for_timeout(2500)          # the merge, and the screen re-reading storage
    kept = stored(bh_id)
    check('[C] F-2/1 the older copy the download brought did not replace the borehole on the device',
          kept is not None and kept['currentDepth'] == d3, f"device={kept and kept['currentDepth']} wanted={d3}")
    check('[C] F-2/1 the field app shows the deepest pipe\'s depth', depth_card(page) == d3,
          f'card={depth_card(page)} deepest pipe={d3}')
    check('[C] F-2/1 nothing was queued by declining it', page.evaluate(QUEUE) == 0, str(page.evaluate(OUTBOX))[:200])
    # Held back: a download that follows (the app asks again by itself when one was
    # requested meanwhile) starts from the same point as the raced one; with none
    # yet, the stored watermark has not moved.
    since = asked_from[downloads_before:]
    after = page.evaluate("() => localStorage.getItem('wwdm_pull_watermark')")
    check('[C] F-2/1 the watermark was held back: the download after the raced one asks the same window again',
          asked and len(since) >= 1 and (since[1] == since[0] if len(since) > 1 else after == watermark),
          f'asked from {since[:3]}; stored {watermark} -> {after}')

    # The server's newer copy arrives with a later download.
    edited = 'Retest findings (edited on the server)'
    _cleanup._call('PATCH', f'/rest/v1/boreholes?id=eq.{bh_id}', driller_tok, {'project': edited})
    ctx.set_offline(True)
    page.wait_for_timeout(500)
    back_online(ctx, page)
    arrived = waited(page, "([id, p]) => (JSON.parse(localStorage.getItem('wwdm_boreholes') || '[]')"
                           ".find(b => b.id === id) || {}).project === p", [bh_id, edited], 45)
    check('[C] F-2/1 a later download brings the server\'s newer copy of that borehole',
          arrived and stored(bh_id)['currentDepth'] == d3,
          f"project={stored(bh_id).get('project')!r} depth={stored(bh_id)['currentDepth']}")
    moved = page.evaluate("() => localStorage.getItem('wwdm_pull_watermark')")
    check('[C] F-2/1 and then the watermark moves on', moved is not None and (watermark is None or moved > watermark),
          f'{watermark} -> {moved}')

    drill(page, formation=FORMATIONS[3])
    fourth = pipes_of(page, bh_id)[-1]
    check('[C] F-2/1 the next pipe starts at the deepest pipe\'s depth, with no overlap',
          fourth['pipeNumber'] == 4 and fourth['startDepth'] == d3 and fourth['endDepth'] > d3,
          f"pipe {fourth['pipeNumber']}: {fourth['startDepth']} -> {fourth['endDepth']}, deepest before {d3}")
    check('[C] the fourth pipe uploads', drained(page, 90), str(page.evaluate(QUEUE)))
    d4 = fourth['endDepth']

    section('C1. A stored depth that fell behind the pipe log')
    net['mode'] = 'abort'                    # nothing from the server can repair it meanwhile
    page.evaluate("""([id, depth]) => {
      const list = JSON.parse(localStorage.getItem('wwdm_boreholes') || '[]');
      list.find(b => b.id === id).currentDepth = depth;
      localStorage.setItem('wwdm_boreholes', JSON.stringify(list));
    }""", [bh_id, d1])
    page.reload(wait_until='domcontentloaded')
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=30000)
    page.wait_for_timeout(1500)
    check('[C] (the device\'s stored borehole is behind its pipes)', stored(bh_id)['currentDepth'] == d1 and d1 < d4,
          f"stored={stored(bh_id)['currentDepth']} deepest pipe={d4}")
    check('[C] F-2/1 the depth shown is the deepest pipe\'s, not the stored one', depth_card(page) == d4,
          f'card={depth_card(page)} stored={d1} deepest pipe={d4}')
    header_menu(page)
    listed = page.locator('header').inner_text()
    # The menu closes on a press outside it (its backdrop).
    page.locator('div.fixed.inset-0[aria-hidden="true"]').first.click(position={'x': 8, 'y': 1000})
    page.wait_for_timeout(400)
    check('[C] F-2/1 the borehole menu lists it at the deepest pipe\'s depth',
          re.search(rf'{re.escape(WELL_C)}[\s\S]{{0,120}}?{d4:g}m', listed) is not None, listed[:300].replace('\n', ' | '))
    drill(page, formation=FORMATIONS[0])
    fifth = pipes_of(page, bh_id)[-1]
    check('[C] F-2/1 the next pipe starts at the deepest pipe\'s depth, not inside metres already drilled',
          fifth['pipeNumber'] == 5 and fifth['startDepth'] == d4 and fifth['endDepth'] > d4,
          f"pipe {fifth['pipeNumber']}: {fifth['startDepth']} -> {fifth['endDepth']}, deepest before {d4}")
    net['mode'] = 'pass'
    check('[C] the fifth pipe uploads once requests get through', drained(page, 240), str(page.evaluate(OUTBOX))[:200])
    final = server(bh_id)
    check('[C] F-2/1 and the server holds the fifth pipe\'s depth',
          len(final) == 1 and float(final[0]['current_depth']) == fifth['endDepth'], str(final))

    # ------------------------------------------------------------ RF-252
    section('C (RF-252). The borehole changes again while its upload is on the wire')
    # Every depth the device sends for this borehole, in order.
    depths_sent = []

    def on_borehole_write(r):
        if r.method != 'POST' or '/rest/v1/boreholes' not in r.url:
            return
        try:
            body = r.post_data_json
        except Exception:
            body = None
        for row in (body if isinstance(body, list) else [body]):
            if isinstance(row, dict) and row.get('id') == bh_id:
                depths_sent.append(float(row['current_depth']))

    page.on('request', on_borehole_write)
    net.update(mode='wire', held=None)
    drill(page, formation=FORMATIONS[1])                       # the sixth pipe: its borehole upload is held
    d6 = pipes_of(page, bh_id)[-1]['endDepth']
    for _ in range(120):
        if net['held'] is not None:
            break
        page.wait_for_timeout(250)
    on_wire = net['held'] is not None
    drill(page, formation=FORMATIONS[2])                       # the seventh, while that upload is on the wire
    d7 = pipes_of(page, bh_id)[-1]['endDepth']
    slots = [o for o in page.evaluate(OUTBOX) if o['entity'] == 'borehole' and o['op'] == 'upsert'
             and o['entityId'] == bh_id]
    check('[C] (the borehole at the sixth pipe\'s depth is on the wire, held; the seventh pipe then changed it: one'
          ' queue slot, now at the seventh pipe\'s depth)',
          on_wire and depths_sent == [d6] and d7 > d6 and len(slots) == 1 and slots[0]['payload']['currentDepth'] == d7,
          f"held={on_wire} sent={depths_sent} d6={d6} d7={d7} slots={[o['payload']['currentDepth'] for o in slots]}")
    net['mode'] = 'pass'
    if on_wire:
        net['held'].continue_()
    up = drained(page, 150)
    check('[C] RF-252 the borehole is sent again after the first send succeeded: the sixth pipe\'s depth, then the'
          ' seventh\'s, and nothing is left queued',
          up and len(depths_sent) >= 2 and depths_sent[0] == d6 and depths_sent[-1] == d7,
          f'drained={up} sent={depths_sent} queue={str(page.evaluate(OUTBOX))[:160]}')
    row = server(bh_id)
    check('[C] RF-252 the server row has the later value', len(row) == 1 and float(row[0]['current_depth']) == d7,
          f'server={row} wanted {d7}')
    check('[C] (both pipes are on the server)',
          len(api(f'/rest/v1/pipe_records?select=id&borehole_id=eq.{bh_id}&deleted_at=is.null', admin_tok)) == 7)
    # A download that follows brings the server's row: it must be the device's value.
    downloads = len(asked_from)
    ctx.set_offline(True)
    page.wait_for_timeout(500)
    back_online(ctx, page)
    for _ in range(120):
        if len(asked_from) > downloads:
            break
        page.wait_for_timeout(250)
    page.wait_for_timeout(4000)              # the rest of the download, the merge, the screen
    kept = stored(bh_id)
    check('[C] RF-252 a following download leaves the device\'s value: the borehole is still at the seventh pipe\'s'
          ' depth, on the device and on screen',
          len(asked_from) > downloads and kept is not None and kept['currentDepth'] == d7 and depth_card(page) == d7
          and page.evaluate(QUEUE) == 0,
          f"downloads={len(asked_from) - downloads} device={kept and kept['currentDepth']} card={depth_card(page)} wanted={d7}")

    # ------------------------------------------------------------ criterion 6
    section('C6 (F-2, RF-235). No client: the report and the dashboard')
    goto_tab(page, 'Pipe Log')
    try:
        with page.expect_download(timeout=30000) as dl:
            page.click('button:has-text("Export to Excel")')
        summary = xlsx_rows(dl.value.path(), 1)
    except Exception as e:
        summary = []
        check('[C] the Excel report downloads', False, str(e)[:120])
    client_row = next((r for r in summary if r and r[0] == 'Client'), None)
    check('[C] F-2/6 the Excel report shows "—" (or nothing) for the client, never a made-up name',
          client_row is not None and (len(client_row) == 1 or client_row[1] in ('', '—')), str(client_row))
    goto_tab(page, 'Rig Control')

    office = browser.new_context(viewport={'width': 1440, 'height': 900}, timezone_id=ZONE).new_page()
    office.on('pageerror', lambda e: errs.append(str(e)))
    office.goto(f'{APP}/admin.html', wait_until='networkidle')
    office.fill('input[type="email"]', _target.ADMIN1)
    office.fill('input[type="password"]', _target.PASSWORD)
    office.get_by_role('button', name='Sign in').click()
    line = office.locator('tr', has_text=WELL_C)
    line.wait_for(state='visible', timeout=60000)
    cells = [c.strip() for c in line.locator('td').all_inner_texts()]
    check('[C] F-2/6 the dashboard list shows "—" in the client column', len(cells) > 2 and cells[2] == '—', str(cells[:4]))
    line.click()
    office.get_by_role('heading', name=WELL_C).wait_for(state='visible', timeout=30000)
    head = office.get_by_role('heading', name=WELL_C).locator('xpath=..').inner_text()
    check('[C] F-2/6 the borehole\'s own page names no client: no made-up name and no empty slot between the dots',
          'Private Water Well' not in office.inner_text('body') and not re.search(r'·\s*·', head)
          and 'Retest findings' in head, head[:200].replace('\n', ' | '))

    # ------------------------------------------------------------ criterion 4
    section('C4 (F-2, RF-232). Delete this borehole takes its queued uploads with it')
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[1])                       # another project's queued work
    others = page.evaluate(OUTBOX)
    check('[C] (the project that stays has work queued: a pipe and its borehole)',
          len(others) >= 2 and all(touches(o, bh_id) for o in others), str([(o['op'], o['entity']) for o in others]))

    # RF-255: the question counts records, not queued operations.
    def ask_delete_and_decline():
        open_rig_settings(page)
        page.get_by_role('button', name='Delete Borehole').click()
        text = _target.answer_dialog(page, accept=False)
        page.keyboard.press('Escape')
        page.wait_for_timeout(700)
        return text

    asked_c = ask_delete_and_decline()
    check('[C] RF-255 one unsent pipe on an uploaded project reads "1 record(s)", although two operations are queued'
          ' for it (the pipe and the borehole)',
          asked_c == (f'Delete the borehole “{WELL_C}” and all of its records from this phone? 1 record(s) of this borehole have'
                      ' not been uploaded and will never reach the office. Records already uploaded stay in the office. This cannot be undone.')
          and len(others) == 2 and sorted(o['entity'] for o in others) == ['borehole', 'pipeRecord'],
          f"queue={[(o['op'], o['entity']) for o in others]}: {asked_c}")
    check('[C] (answering No deleted nothing)', page.evaluate(OUTBOX) == others and borehole_named(page, WELL_C) is not None)

    doomed = create_borehole(page, WELL_D, 'Retest findings, deleted', client='  Acme Water  ')
    check('[C] F-2/6 a client that was typed is kept as typed, without the spaces around it',
          doomed.get('client') == 'Acme Water', repr(doomed.get('client')))
    own = [o for o in page.evaluate(OUTBOX) if touches(o, doomed['id'])]
    asked_d = ask_delete_and_decline()
    check('[C] RF-255 a project with only its own details unsent (created, no record yet) shows the details sentence,'
          ' with no number',
          asked_d == (f'Delete the borehole “{WELL_D}” and all of its records from this phone? Changes to this borehole that have'
                      ' not been uploaded will never reach the office. Records already uploaded stay in the office. This cannot be undone.')
          and not re.search(r'\d', asked_d.replace(WELL_D, ''))
          and [(o['op'], o['entity']) for o in own] == [('upsert', 'borehole')],
          f"queue={[(o['op'], o['entity']) for o in own]}: {asked_d}")
    check('[C] (answering No deleted nothing: the new project is still the one on screen)',
          borehole_named(page, WELL_D) is not None and len(page.evaluate(OUTBOX)) == len(others) + len(own))
    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    ev = open_event(page, 'Breakdown')
    field(page, 'Duration (min)').fill('10')
    page.get_by_text('SAVE FIELD EVENT').click()
    ev.wait_for(state='hidden', timeout=10000)
    before = page.evaluate(OUTBOX)
    mine = [o for o in before if touches(o, doomed['id'])]
    theirs = [o for o in before if not touches(o, doomed['id'])]
    badge = badge_reads(page, rf'{len(before)} waiting \(offline\)', 10)
    check('[C] (the project to delete has its borehole, a pipe and an event queued, and the badge counts everything)',
          {o['entity'] for o in mine} == {'borehole', 'pipeRecord', 'event'} and len(theirs) == len(others)
          and bool(badge) and badge['text'] == f'{len(before)} waiting (offline)',
          f"mine={[(o['op'], o['entity']) for o in mine]} others={len(theirs)} badge={badge}")

    open_rig_settings(page)
    page.get_by_role('button', name='Delete Borehole').click()
    asked_text = _target.answer_dialog(page)
    at_once = badge_reads(page, rf'{len(theirs)} waiting \(offline\)', 3)
    left = page.evaluate(OUTBOX)
    check('[C] (the question names the project)', WELL_D in asked_text, asked_text)
    # RF-255 (a change of the requirement: "count distinct unsent pipes, events and shift logs"): the number
    # stated is the project's unsent RECORDS, no longer its queued operations, so it is no longer what the badge
    # drops by. Both are asserted, separately.
    records = len({(o['entity'], o['entityId']) for o in mine if o['entity'] in ('pipeRecord', 'event', 'shiftLog')})
    check('[C] RF-244, RF-255 the question says how many records of the project have not been uploaded and will never'
          ' reach the office: its unsent pipe and event, not its own queued upload and not the other project\'s',
          f' {records} record(s) of this borehole have not been uploaded and will never reach the office.' in asked_text
          and records == 2 and len(mine) == 3, f'records={records} operations={len(mine)} queue={len(before)}: {asked_text}')
    check('[C] RF-244, RF-255 the badge drops by the operations discarded (the project\'s borehole, pipe and event),'
          ' which is not the number stated',
          bool(at_once) and at_once['text'] == f'{len(before) - len(mine)} waiting (offline)' and len(mine) != records,
          f'badge={at_once} before={len(before)} operations={len(mine)} stated={records}')
    check('[C] F-2/4 no operation that would create or update the deleted project, its pipe or its event is left'
          ' in wwdm_outbox', [o for o in left if touches(o, doomed['id'])] == [],
          str([(o['op'], o['entity'], o['entityId'][:8]) for o in left if touches(o, doomed['id'])]))
    check('[C] F-2/4 the badge count drops at once to the other project\'s work',
          bool(at_once) and at_once['text'] == f'{len(theirs)} waiting (offline)', f'badge={at_once} wanted {len(theirs)} waiting (offline)')
    check('[C] F-2/4 the other project\'s queued work is untouched: the same operations, the same payloads, the same order',
          left == theirs, f"{[(o['op'], o['entity']) for o in left]} vs {[(o['op'], o['entity']) for o in theirs]}")
    check('[C] the project and its records are gone from the device, the other project is whole',
          borehole_named(page, WELL_D) is None and pipes_of(page, doomed['id']) == []
          and events_of(page, doomed['id']) == [] and len(pipes_of(page, bh_id)) == 8,
          f"{WELL_D} on device={borehole_named(page, WELL_D) is not None} pipes of {WELL_C}={len(pipes_of(page, bh_id))}")
    back_online(ctx, page)
    check('[C] the other project\'s work uploads once online', drained(page, 90), str(page.evaluate(OUTBOX))[:200])
    page.wait_for_timeout(3000)
    on_server = (api(f'/rest/v1/boreholes?select=id&id=eq.{doomed["id"]}', admin_tok)
                 + api(f'/rest/v1/pipe_records?select=id&borehole_id=eq.{doomed["id"]}', admin_tok)
                 + api(f'/rest/v1/drilling_events?select=id&borehole_id=eq.{doomed["id"]}', admin_tok))
    check('[C] F-2/4 a project that never reached the server leaves nothing there after its deletion',
          on_server == [], str(on_server))
    check('[C] the eighth pipe of the project that stays is on the server',
          len(api(f'/rest/v1/pipe_records?select=id&borehole_id=eq.{bh_id}&deleted_at=is.null', admin_tok)) == 8)

    check('[C] no JS errors', not errs, str(errs[:2]))
    page.screenshot(path=f'{OUT}/tf2-field.png')
    ctx.close()


# ==========================================================================
# Part D: an account that loses its membership. F-2 criteria 2 and 3.
# ==========================================================================
def sign_in(email, password):
    r = urllib.request.Request(f'{_target.URL}/auth/v1/token?grant_type=password', method='POST',
                               data=json.dumps({'email': email, 'password': password}).encode())
    r.add_header('apikey', _target.KEY)
    r.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(r) as x:
        return json.loads(x.read().decode())['access_token']


def my_orgs(tok):
    return _cleanup._call('POST', '/rest/v1/rpc/my_organizations', tok, {})


def members(method, tok, org, **fields):
    """The `saas-members` function, as the Crew screen calls it: (HTTP status, body)."""
    r = urllib.request.Request(f'{_target.URL}/functions/v1/saas-members', method=method,
                               data=json.dumps({'org_id': org, **fields}).encode())
    r.add_header('apikey', _target.KEY)
    r.add_header('Authorization', f'Bearer {tok}')
    r.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(r) as x:
            return x.status, json.loads(x.read().decode() or 'null')
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:200]


LOST_FLAG = "() => localStorage.getItem('wwdm_active_org_membership_lost')"
SESSION_KEYS = "() => Object.keys(localStorage).filter(k => /^sb-.*-auth-token$/.test(k)).length"
SIGN_OUT = lambda page: page.get_by_role('button', name='Sign out', exact=True)   # the blocking screen's


def notice_of(page):
    """The blocking screen's message, or '' when the rig screens are up."""
    body = page.inner_text('body')
    if 'START PIPE' in body or 'No borehole on this phone yet' in body:
        return ''
    found = page.locator('p.text-muted').first
    return found.inner_text().strip() if found.count() else ''


def close_dialogs(page):
    """Answer whatever the app is asking: No to a question, OK to a notice. Returns the messages."""
    seen = []
    for _ in range(4):
        dlg = page.get_by_role('alertdialog')
        if not dlg.count() or not dlg.first.is_visible():
            break
        seen.append(dlg.locator('#confirm-message').inner_text())
        page.wait_for_timeout(400)
        dlg.get_by_role('button').first.click()
        page.wait_for_timeout(500)
    return seen


def part_d(browser, admin_tok, state):
    mine = [m for m in my_orgs(admin_tok) if m['status'] == 'active' and m['role'] == 'Administrator']
    if len(mine) != 1 or mine[0]['org_id'] == TESTER_ORG:
        check('[D] admin1 administers exactly one organization, and it is not the outside tester\'s', False,
              str([(m['name'], m['role'], m['status']) for m in mine]))
        return
    org, org_name = mine[0]['org_id'], mine[0]['name']
    marker = uuid.uuid4().hex[:8]
    e_mail = f'tiso-f2-d{marker}@example.com'
    r_mail = f'tiso-f2-r{marker}@example.com'
    e_secret, r_secret = uuid.uuid4().hex, uuid.uuid4().hex

    def add(email, password, name):
        status, body = members('POST', admin_tok, org, email=email, password=password, name=name,
                               role='Driller', badgeNumber='DRL-F2')
        ok = status in (200, 201) and isinstance(body, dict) and body.get('outcome') == 'created'
        check(f'[D] ({name} is added to {org_name} as a Driller, as the Crew screen does)', ok, f'HTTP {status} {body}')
        return body['id'] if ok else None

    statuses = lambda tok: [(m['org_id'] == org, m['status']) for m in my_orgs(tok)]
    e_id = add(e_mail, e_secret, 'F2 Deactivated')
    if not e_id:
        return
    state.update(e_id=e_id, e_mail=e_mail, org=org)
    e_tok = sign_in(e_mail, e_secret)
    state.update(e_tok=e_tok, e_before=_cleanup.borehole_ids(e_tok, WELL_E))

    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE, accept_downloads=True)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    rechecks = []
    page.on('request', lambda r: rechecks.append(r.url) if '/rpc/my_organizations' in r.url else None)

    # ------------------------------------------------- deactivated, with unsent records
    section('D2/D3 (F-2, RF-230, RF-231). A membership deactivated while the phone holds unsent records')
    link_device(page, e_mail, e_secret)
    settle_after_link(page)
    made = create_borehole(page, WELL_E, 'Retest findings, membership')
    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    check('[D] the new account\'s borehole and first pipe upload', drained(page), str(page.evaluate(QUEUE)))
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[1])
    unsent = len(page.evaluate(OUTBOX))
    check('[D] (a second pipe is logged offline and is unsent)', unsent > 0, f'queue={unsent}')

    open_rig_settings(page)
    blocked = page.get_by_role('button', name='Sign Out', exact=True)
    check('[D] F-2/3 records merely waiting on a connection still refuse Sign Out, with today\'s text',
          blocked.is_disabled() and f'{unsent} record(s) still uploading. Wait, or tap the upload button at the top of the screen.' in page.inner_text('body'),
          f'disabled={blocked.is_disabled()}')
    page.keyboard.press('Escape')
    page.wait_for_timeout(700)

    status, body = members('PATCH', admin_tok, org, id=e_id, action='deactivate')
    check('[D] (an Administrator deactivates the membership)',
          status == 200 and statuses(e_tok) == [(True, 'deactivated')], f'HTTP {status} {body} {statuses(e_tok)}')
    back_online(ctx, page)
    noticed = waited(page, "() => /has been deactivated/.test(document.body.innerText)"
                           " && !document.body.innerText.includes('START PIPE')", None, 60)
    text = notice_of(page)
    count = len(page.evaluate(OUTBOX))
    check('[D] F-2/2 on the next sync and re-check the blocking notice appears and names the reason: deactivated',
          noticed and 'deactivated' in text and org_name in text, text)
    check('[D] F-2/2 it says how many records on the phone cannot be uploaded',
          count == unsent and f'{count} record(s) on this phone cannot be uploaded' in text, f'queue={count}: {text}')
    body = page.inner_text('body')
    check('[D] F-2/2 nothing new can be saved: no START PIPE, no event button, no New Borehole, no borehole menu',
          'START PIPE' not in body and 'BREAKDOWN' not in body.upper() and 'New Borehole' not in body
          and page.locator('header').count() == 0, body[:160].replace('\n', ' | '))
    check('[D] F-2/2 the app does not say "Uploaded"', not says_uploaded(body), body[:160])
    check('[D] F-2/2 the device remembers why', page.evaluate(LOST_FLAG) == 'deactivated', str(page.evaluate(LOST_FLAG)))
    still = api(f'/rest/v1/pipe_records?select=pipe_number&borehole_id=eq.{made["id"]}', admin_tok)
    check('[D] (the unsent pipe did not reach the server)', [r['pipe_number'] for r in still] == [1], str(still))

    page.reload(wait_until='networkidle')
    again = waited(page, "() => /has been deactivated/.test(document.body.innerText)", None, 30)
    check('[D] F-2/2 at start the notice is there again, with the count, and still nothing can be saved',
          again and f'{count} record(s) on this phone cannot be uploaded' in notice_of(page)
          and 'START PIPE' not in page.inner_text('body'), notice_of(page))
    cut = lambda route: route.abort()
    ctx.route(re.compile(re.escape(_target.URL)), cut)
    page.reload(wait_until='domcontentloaded')
    cached = waited(page, "() => /has been deactivated/.test(document.body.innerText)", None, 20)
    check('[D] F-2/2 started with the server out of reach, the phone still shows the notice and takes no record',
          cached and 'START PIPE' not in page.inner_text('body')
          and f'{count} record(s) on this phone cannot be uploaded' in notice_of(page), notice_of(page))
    ctx.unroute(re.compile(re.escape(_target.URL)), cut)
    page.reload(wait_until='networkidle')
    waited(page, "() => /has been deactivated/.test(document.body.innerText)", None, 30)

    section('D3 (F-2, RF-231). Sign out over records that can never upload')
    out = SIGN_OUT(page)
    check('[D] F-2/3 Sign out is offered on the notice', out.count() == 1 and out.is_enabled(),
          f'count={out.count()}')
    out.click()
    dlg = page.get_by_role('alertdialog')
    dlg.wait_for(state='visible', timeout=10000)
    question = dlg.locator('#confirm-message').inner_text()
    check('[D] F-2/3 the confirmation states how many records will be discarded from this phone',
          f'{count} record(s)' in question and 'permanently discarded from this phone' in question, question)
    export = dlg.get_by_role('button', name='Export to Excel')
    check('[D] F-2/3 and offers the Excel export first', export.count() == 1 and 'Excel' in question, question)
    page.wait_for_timeout(400)

    # The export fails (the browser refuses the file): the person must learn that
    # before anything is discarded.
    page.evaluate("() => { window.__createObjectURL = URL.createObjectURL;"
                  " URL.createObjectURL = () => { throw new Error('the file could not be written'); }; }")
    if export.count():
        export.click()
    page.wait_for_timeout(2500)
    told = page.inner_text('body')
    failure_told = 'Export failed' in told or 'could not be written' in told
    said = dlg.get_by_role('alert')
    said_text = said.first.inner_text() if said.count() else ''
    offered = [b.strip().upper() for b in dlg.get_by_role('button').all_inner_texts()]
    check('[D] RF-251 the failure is shown inside the open question, as an alert, and says the records were not all'
          ' exported', said.count() == 1 and 'Export failed' in said_text and 'could not be written' in said_text
          and 'not all exported' in said_text, said_text or '(no role="alert" in the dialog)')
    check('[D] RF-251 the question is still the one shown, with its count, and Cancel, Export and OK are still offered',
          dlg.count() == 1 and dlg.locator('#confirm-message').inner_text() == question
          and len(offered) == 3 and 'EXPORT TO EXCEL' in offered, str(offered))
    check('[D] RF-251 nothing was discarded and nobody signed out by the failed export',
          len(page.evaluate(OUTBOX)) == count and page.evaluate(SESSION_KEYS) == 1)
    page.evaluate("() => { URL.createObjectURL = window.__createObjectURL; }")

    # ------------------------------------------------- RF-254: the question waits for the export
    section('D (RF-254). While the export runs, the question cannot be answered')
    # A browser writes the file at once, so there is nothing to wait for. On a phone the file goes through the
    # share sheet: the app is told it is on one, and the share sheet is a promise held here.
    slow = page.evaluate("""() => {
      const cap = window.Capacitor;
      if (!cap || typeof cap.isNativePlatform !== 'function') return false;
      const hold = { native: cap.isNativePlatform, had: 'share' in navigator, share: navigator.share, calls: 0 };
      window.__rf254 = hold;
      cap.isNativePlatform = () => true;
      Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: () =>
        new Promise((resolve, reject) => { hold.calls += 1; hold.resolve = resolve; hold.reject = reject; }) });
      return true;
    }""")
    buttons_now = lambda: page.evaluate(
        """() => [...document.querySelectorAll('[role="alertdialog"] button')]
                 .map(b => [b.textContent.trim(), b.disabled])""")
    if slow and export.count():
        export.click()
    running = slow and waited(page, '() => window.__rf254 && window.__rf254.calls === 1', None, 20)
    during = buttons_now()
    check('[D] (the export is running: the file is with the share sheet, which has not answered)',
          bool(running) and len(during) == 3, f'slow={slow} running={running} buttons={during}')
    check('[D] RF-254 while the export runs, Cancel and OK are disabled',
          len(during) == 3 and during[0] == ['Cancel', True] and during[2] == ['OK', True], str(during))
    check('[D] RF-254 and the export button is disabled and reads "Working…"',
          len(during) == 3 and during[1] == ['Working…', True], str(during))
    # Whatever a person tries meanwhile: the buttons, Escape.
    for b in dlg.get_by_role('button').all():
        try:
            b.click(force=True, timeout=1500)
        except Exception:
            pass
    page.keyboard.press('Escape')
    page.wait_for_timeout(800)
    check('[D] RF-254 the question cannot be answered meanwhile (the buttons, Escape): it is still the one shown,'
          ' the export was started once, nothing was discarded and nobody signed out',
          dlg.count() == 1 and dlg.locator('#confirm-message').inner_text() == question
          and page.evaluate('() => window.__rf254 ? window.__rf254.calls : -1') == 1
          and len(page.evaluate(OUTBOX)) == count and page.evaluate(SESSION_KEYS) == 1
          and 'has been deactivated' in page.inner_text('body'),
          f"dialogs={dlg.count()} exports={page.evaluate('() => window.__rf254 ? window.__rf254.calls : -1')}"
          f' queue={len(page.evaluate(OUTBOX))}')
    # The export fails late, after the moment OK could have been pressed before the fix.
    page.evaluate("() => { window.__rf254 && window.__rf254.reject && window.__rf254.reject(new Error('the share sheet gave up')); }")
    ended = waited(page, """() => [...document.querySelectorAll('[role="alertdialog"] button')].every(b => !b.disabled)""",
                   None, 15)
    after = buttons_now()
    late = dlg.get_by_role('alert')
    late_text = late.first.inner_text() if late.count() else ''
    check('[D] RF-254 once the export has ended, Cancel, Export to Excel and OK are enabled again',
          ended and after == [['Cancel', False], ['Export to Excel', False], ['OK', False]], str(after))
    check('[D] RF-254 a failure that lands late is shown inside the question, which is still open and unanswered',
          late.count() == 1 and 'Export failed' in late_text and 'the share sheet gave up' in late_text
          and dlg.locator('#confirm-message').inner_text() == question and len(page.evaluate(OUTBOX)) == count
          and page.evaluate(SESSION_KEYS) == 1, late_text or '(no role="alert" in the dialog)')
    page.evaluate("""() => {
      const hold = window.__rf254;
      if (!hold) return;
      window.Capacitor.isNativePlatform = hold.native;
      if (hold.had) Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: hold.share });
      else delete navigator.share;
    }""")

    rows, name = [], ''
    try:
        with page.expect_download(timeout=30000) as dl:
            export.click()
        name = dl.value.suggested_filename
        rows = xlsx_rows(dl.value.path(), 2)
    except Exception as e:
        check('[D] the Excel export downloads', False, str(e)[:120])
    check('[D] F-2/3 pressing it downloads a workbook holding both pipes, the unsent one included',
          name.lower().endswith('.xlsx') and len(rows) == 3, f'{name!r}: {len(rows)} row(s) on the pipe sheet')
    check('[D] F-2/3 the question is still open after the export, and nothing was discarded by it',
          dlg.first.is_visible() and len(page.evaluate(OUTBOX)) == count)
    check('[D] RF-251 an export that then succeeds takes the failure message away',
          bool(name) and dlg.get_by_role('alert').count() == 0,
          dlg.get_by_role('alert').first.inner_text() if dlg.get_by_role('alert').count() else '')
    after_cancel = close_dialogs(page)
    # Reported here, once the dialogs are answered, so the detail can say where the message was.
    check('[D] F-2/3 an Excel export that fails is said so while the question is still open, before anything is discarded',
          failure_told, 'not shown while the question was open; shown after it was answered: '
          + str([m for m in after_cancel if 'Export failed' in m]))
    check('[D] F-2/3 answering No keeps the records, the account and the notice',
          len(page.evaluate(OUTBOX)) == count and page.evaluate(SESSION_KEYS) == 1
          and 'has been deactivated' in notice_of(page), str(after_cancel)[:200])

    SIGN_OUT(page).click()
    _target.answer_dialog(page)
    gone = waited(page, "() => /sign in once on this phone/i.test(document.body.innerText)", None, 30)
    left = {k: len(ls(page, k) or []) for k in ('wwdm_outbox', 'wwdm_pipe_records', 'wwdm_boreholes')}
    check('[D] F-2/3 on confirm the account is signed out', gone and page.evaluate(SESSION_KEYS) == 0,
          f'sign-in screen={gone} sessions={page.evaluate(SESSION_KEYS)}')
    check('[D] F-2/3 and the records are gone from the phone', all(n == 0 for n in left.values()), str(left))
    check('[D] F-2/2 the device no longer remembers a lost membership or an organization',
          page.evaluate(LOST_FLAG) is None and page.evaluate("() => localStorage.getItem('wwdm_active_org')") is None)

    status, body = members('PATCH', admin_tok, org, id=e_id, action='reactivate')
    check('[D] (the membership is restored)', status == 200 and statuses(e_tok) == [(True, 'active')],
          f'HTTP {status} {body} {statuses(e_tok)}')

    # ------------------------------------------------- deactivated, nothing unsent
    section('D2 (F-2, RF-230). The same with nothing unsent; the re-check timer')
    link_device(page, e_mail, e_secret)
    settle_after_link(page)
    synced = waited(page, "(n) => JSON.parse(localStorage.getItem('wwdm_boreholes') || '[]').some(b => b.name === n)"
                          " && document.body.innerText.includes('START PIPE')", WELL_E, 60)
    idle = badge_reads(page, r'Uploaded', 30)
    check('[D] (linked again with an active membership: the rig screens, nothing unsent, badge Uploaded)',
          synced and page.evaluate(QUEUE) == 0 and bool(idle) and idle['text'] == 'Uploaded'
          and page.evaluate(LOST_FLAG) is None, f'badge={idle}')
    page.wait_for_timeout(3000)
    n = len(rechecks)
    page.wait_for_timeout(45000)
    check('[D] while uploads are allowed the account is not read on a timer (45 s, no request)',
          len(rechecks) == n, f'{len(rechecks) - n} request(s) to my_organizations')

    status, body = members('PATCH', admin_tok, org, id=e_id, action='deactivate')
    check('[D] (the membership is deactivated again)', status == 200 and statuses(e_tok) == [(True, 'deactivated')],
          f'HTTP {status} {body}')
    page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")
    noticed = waited(page, "() => /has been deactivated/.test(document.body.innerText)"
                           " && !document.body.innerText.includes('START PIPE')", None, 30)
    text, body = notice_of(page), page.inner_text('body')
    check('[D] F-2/2 with nothing unsent, the next re-check shows the blocking notice with the reason',
          noticed and 'deactivated' in text and org_name in text, text)
    check('[D] F-2/2 and no count: there is nothing to discard', 'record(s)' not in text and 'discard' not in text.lower(), text)
    check('[D] F-2/2 nothing new can be saved and nothing says "Uploaded"',
          'START PIPE' not in body and not says_uploaded(body) and page.locator('header').count() == 0,
          body[:160].replace('\n', ' | '))
    check('[D] F-2/3 Sign out is offered', SIGN_OUT(page).count() == 1 and SIGN_OUT(page).is_enabled())

    page.wait_for_timeout(2000)
    n = len(rechecks)
    page.wait_for_timeout(40000)
    check('[D] while uploads are not allowed the account is read again on a timer (within 40 s, no event)',
          len(rechecks) > n, f'{len(rechecks) - n} request(s) to my_organizations')
    status, body = members('PATCH', admin_tok, org, id=e_id, action='reactivate')
    check('[D] (the membership is restored again)', status == 200 and statuses(e_tok) == [(True, 'active')],
          f'HTTP {status} {body}')
    back = waited(page, "() => document.body.innerText.includes('START PIPE')", None, 75)
    check('[D] a restored membership clears the notice by the timer alone, with no reload and no event',
          back and page.evaluate(LOST_FLAG) is None and notice_of(page) == '', notice_of(page))

    open_rig_settings(page)
    page.get_by_role('button', name='Sign Out', exact=True).click()
    plain = _target.answer_dialog(page)
    check('[D] F-2/3 with nothing to discard, Sign Out asks the plain question: no count, no export',
          'discarded' not in plain and 'Excel' not in plain and 'return when you sign in again' in plain, plain)
    waited(page, "() => /sign in once on this phone/i.test(document.body.innerText)", None, 30)

    # ------------------------------------------------- removed, noticed by a sync
    section('D2/D3 (F-2, RF-230, RF-231). A membership removed; noticed when an upload is refused')
    r_id = add(r_mail, r_secret, 'F2 Removed')
    if r_id:
        r_tok = sign_in(r_mail, r_secret)
        state.update(r_mail=r_mail)
        link_device(page, r_mail, r_secret)
        settle_after_link(page)
        status, body = members('DELETE', admin_tok, org, id=r_id)
        check('[D] (an Administrator removes the member, who has no records)',
              status == 200 and isinstance(body, dict) and body.get('action') == 'removed' and my_orgs(r_tok) == [],
              f'HTTP {status} {body} {my_orgs(r_tok)}')
        check('[D] (the phone has not been told yet: the rig screens are up)',
              'No borehole on this phone yet' in page.inner_text('body') and page.evaluate(LOST_FLAG) is None)
        create_borehole(page, WELL_R, 'Retest findings, removed')    # queued; its upload is refused
        noticed = waited(page, "() => /no longer a member/.test(document.body.innerText)"
                               " && !document.body.innerText.includes('START PIPE')", None, 60)
        text = notice_of(page)
        count = len(page.evaluate(OUTBOX))
        check('[D] F-2/2 after the next sync the blocking notice appears and names the reason: no longer a member',
              noticed and 'no longer a member' in text and 'deactivated' not in text, text)
        check('[D] F-2/2 with the count of records that cannot be uploaded',
              count >= 1 and f'{count} record(s) on this phone cannot be uploaded' in text, f'queue={count}: {text}')
        body = page.inner_text('body')
        check('[D] F-2/2 nothing new can be saved and nothing says "Uploaded"',
              'START PIPE' not in body and not says_uploaded(body) and page.locator('header').count() == 0,
              body[:160].replace('\n', ' | '))
        check('[D] F-2/2 the device remembers why', page.evaluate(LOST_FLAG) == 'removed', str(page.evaluate(LOST_FLAG)))
        check('[D] (the refused borehole is not on the server)',
              api(f'/rest/v1/boreholes?select=id&name=eq.{WELL_R}', admin_tok) == [])
        SIGN_OUT(page).click()
        question = _target.answer_dialog(page)
        gone = waited(page, "() => /sign in once on this phone/i.test(document.body.innerText)", None, 30)
        check('[D] F-2/3 Sign out states the count and offers the export; on confirm the phone is empty and signed out',
              f'{count} record(s)' in question and 'permanently discarded from this phone' in question
              and 'Excel' in question and gone and page.evaluate(QUEUE) == 0 and page.evaluate(SESSION_KEYS) == 0
              and len(ls(page, 'wwdm_boreholes') or []) == 0, question)

        section('D. Another account on the same phone afterwards')
        link_device(page, e_mail, e_secret)
        settle_after_link(page)
        fresh = waited(page, "(n) => JSON.parse(localStorage.getItem('wwdm_boreholes') || '[]').some(b => b.name === n)"
                             " && document.body.innerText.includes('START PIPE')", WELL_E, 60)
        check('[D] a different account that signs in after that is not told it lost a membership',
              fresh and page.evaluate(LOST_FLAG) is None and notice_of(page) == '', notice_of(page))

    check('[D] no JS errors', not errs, str(errs[:2]))
    page.screenshot(path=f'{OUT}/tf2-membership.png')
    ctx.close()


def part_d_cleanup(admin_tok, state):
    """Remove what part D made. The two accounts stay, without an active membership."""
    if not state.get('e_id'):
        return
    left = _cleanup.remove_new_boreholes(state['e_tok'], WELL_E, state['e_before'])
    check("[D] this run's borehole and records are removed", left == [], str(left))
    status, body = members('DELETE', admin_tok, state['org'], id=state['e_id'])
    now = [m['status'] for m in my_orgs(state['e_tok']) if m['org_id'] == state['org']]
    check('[D] the account this run added is left without an active membership (removed, or deactivated because'
          ' it has records)', status == 200 and 'active' not in now, f'HTTP {status} {body} {now}')
    seeded = {who: [(m['role'], m['status']) for m in my_orgs(_cleanup.token(who)) if m['org_id'] == state['org']]
              for who in (_target.ADMIN1, _target.DRILLER1)}
    check('[D] the seeded accounts\' memberships are as they were: active',
          all(len(v) == 1 and v[0][1] == 'active' for v in seeded.values()), str(seeded))
    print(f"NOTE  {state['e_mail']} and {state.get('r_mail', '(no second account)')} are left, without an active"
          ' membership, until a suite under e2e/saas/ sweeps')


# ==========================================================================
# Part E: the fix round after the first F-2 validation. RF-244, 245, 246, 248.
# ==========================================================================
ORG_KEYS = "() => Object.keys(localStorage).filter(k => /^wwdm_active_org/.test(k) && localStorage.getItem(k) !== null)"
ALL_PARKED = ("(n) => { const q = JSON.parse(localStorage.getItem('wwdm_outbox') || '[]');"
              " return q.length === n && q.every(o => o.parked === true); }")
FORGED_ORG = 'TF3 Second Organization (browser only)'


def part_e(browser, admin_tok, state):
    mine = [m for m in my_orgs(admin_tok) if m['status'] == 'active' and m['role'] == 'Administrator']
    if len(mine) != 1 or mine[0]['org_id'] == TESTER_ORG:
        check('[E] admin1 administers exactly one organization, and it is not the outside tester\'s', False,
              str([(m['name'], m['role'], m['status']) for m in mine]))
        return
    org, org_name = mine[0]['org_id'], mine[0]['name']
    marker = uuid.uuid4().hex[:8]
    mail, secret = f'tiso-f2-e{marker}@example.com', uuid.uuid4().hex
    status, body = members('POST', admin_tok, org, email=mail, password=secret, name='F2 Restored',
                           role='Driller', badgeNumber='DRL-F2')
    ok = status in (200, 201) and isinstance(body, dict) and body.get('outcome') == 'created'
    check(f'[E] (F2 Restored is added to {org_name} as a Driller, as the Crew screen does)', ok, f'HTTP {status} {body}')
    if not ok:
        return
    uid = body['id']
    tok = sign_in(mail, secret)
    state.update(id=uid, mail=mail, org=org, tok=tok, before=_cleanup.borehole_ids(tok, WELL_G))
    now = lambda: [m['status'] for m in my_orgs(tok) if m['org_id'] == org]

    def membership(action):
        want = {'deactivate': 'deactivated', 'reactivate': 'active'}[action]
        status, body = members('PATCH', admin_tok, org, id=uid, action=action)
        check(f'[E] (an Administrator makes the membership {want})', status == 200 and now() == [want],
              f'HTTP {status} {body} {now()}')

    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE, accept_downloads=True)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))

    # What the browser's requests meet on their way out. Nothing here writes to the server.
    net = {'orgs': 'pass', 'writes': 'pass'}
    reads, held_reads, held_writes = [], [], []

    def on_orgs(route):
        mode = net['orgs']
        reads.append(mode)
        try:
            if mode == 'abort':
                route.abort()
            elif mode == 'hold':
                held_reads.append(route)
            elif mode == 'forge':
                answer = route.fetch()
                rows = answer.json()
                if isinstance(rows, list) and rows:
                    rows.append({**rows[0], 'org_id': str(uuid.uuid4()), 'name': FORGED_ORG, 'status': 'active'})
                route.fulfill(response=answer, json=rows)
            else:
                route.continue_()
        except Exception as e:                      # the page moved on; nothing to answer
            print(f'NOTE  my_organizations route: {str(e)[:80]}')

    def on_records(route):
        if route.request.method not in ('POST', 'PATCH') or net['writes'] == 'pass':
            route.continue_()
        elif net['writes'] == 'abort':
            route.abort()
        else:
            held_writes.append(route)

    ctx.route(re.compile(r'/rest/v1/rpc/my_organizations'), on_orgs)
    ctx.route(RECORD_TABLES, on_records)

    def until(cond, seconds):
        for _ in range(seconds * 4):
            if cond():
                return True
            page.wait_for_timeout(250)
        return cond()

    server_pipes = lambda bh: sorted(r['pipe_number'] for r in api(
        f'/rest/v1/pipe_records?select=pipe_number&borehole_id=eq.{bh}&deleted_at=is.null', admin_tok))
    lost_notice = ("() => /has been deactivated/.test(document.body.innerText)"
                   " && !document.body.innerText.includes('START PIPE')")

    # ---------------------------------------------------------------- RF-244
    section('E (RF-244). Delete this borehole: the question, with and without unsent records')
    link_device(page, mail, secret)
    settle_after_link(page)
    made = create_borehole(page, WELL_G, 'Retest findings, fix round')
    bh = made['id']
    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    check('[E] (the new account\'s borehole and first pipe upload)', drained(page), str(page.evaluate(QUEUE)))
    open_rig_settings(page)
    page.get_by_role('button', name='Delete Borehole').click()
    plain = _target.answer_dialog(page, accept=False)
    check('[E] RF-244 with nothing unsent the question is exactly as before: no count, nothing about the office',
          plain == f'Delete the borehole “{WELL_G}” and all of its records from this phone? Records already uploaded stay in the office. This cannot be undone.', plain)
    page.keyboard.press('Escape')
    page.wait_for_timeout(700)

    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[1])
    queued = page.evaluate(OUTBOX)
    n = len(queued)
    badge = badge_reads(page, rf'{n} waiting \(offline\)', 10)
    open_rig_settings(page)
    page.get_by_role('button', name='Delete Borehole').click()
    asked = _target.answer_dialog(page, accept=False)
    # RF-255 (a change of the requirement): the number stated is the unsent records, here the one pipe; the
    # badge counts the queued operations (the pipe and the borehole it moved). Asserted separately.
    records = len({(o['entity'], o['entityId']) for o in queued if o['entity'] in ('pipeRecord', 'event', 'shiftLog')})
    check('[E] RF-244, RF-255 a project that already reached the server, with a pipe logged since: the question says'
          ' how many records have not been uploaded and will never reach the office: 1',
          n > 0 and all(touches(o, bh) for o in queued) and records == 1
          and asked == (f'Delete the borehole “{WELL_G}” and all of its records from this phone? 1 record(s) of this borehole'
                        ' have not been uploaded and will never reach the office. Records already uploaded stay in the office. This cannot be undone.'),
          f'records={records} queue={n}: {asked}')
    check('[E] RF-244, RF-255 the badge shows the queued operations, which are more than the records stated',
          bool(badge) and badge['text'] == f'{n} waiting (offline)' and n > records, f'badge={badge} operations={n} stated={records}')
    check('[E] RF-244 answering No deletes nothing: the project, both pipes and the queued uploads are as they were',
          page.evaluate(OUTBOX) == queued and borehole_named(page, WELL_G) is not None
          and len(pipes_of(page, bh)) == 2, f'queue={len(page.evaluate(OUTBOX))} pipes={len(pipes_of(page, bh))}')
    page.keyboard.press('Escape')
    page.wait_for_timeout(700)

    # ---------------------------------------------------------------- RF-245, Sign out
    section('E (RF-245). Restored after the records parked: Sign out, confirmed, discards nothing')
    membership('deactivate')
    back_online(ctx, page)
    noticed = waited(page, lost_notice, None, 60)
    parked = waited(page, ALL_PARKED, n, 30)
    check('[E] (deactivated: the notice is up and the phone gave up on its unsent records: all parked)',
          noticed and parked and f'{n} record(s) on this phone cannot be uploaded' in notice_of(page),
          f"{notice_of(page)} {[(o['entity'], o.get('parked')) for o in page.evaluate(OUTBOX)]}")
    net['orgs'] = 'abort'              # until Sign out is confirmed the phone cannot read its account
    membership('reactivate')
    seen = len(reads)
    ticked = until(lambda: len(reads) > seen, 45)
    check('[E] (the membership is restored on the server; the phone does not know: its re-check failed, the notice'
          ' stands)', ticked and page.evaluate(LOST_FLAG) == 'deactivated' and 'has been deactivated' in notice_of(page)
          and waited(page, ALL_PARKED, n, 1), f'ticked={ticked} flag={page.evaluate(LOST_FLAG)}')
    SIGN_OUT(page).click()
    page.get_by_role('alertdialog').wait_for(state='visible', timeout=10000)
    net['orgs'] = 'pass'               # the read Sign out makes gets through
    question = _target.answer_dialog(page)
    check('[E] (Sign out asked to discard the records, and was confirmed)',
          f'{n} record(s)' in question and 'permanently discarded from this phone' in question, question)
    told = ''
    try:
        page.get_by_role('alertdialog').wait_for(state='visible', timeout=20000)
        told = page.get_by_role('alertdialog').locator('#confirm-message').inner_text()
    except Exception:
        pass
    check('[E] RF-245 Sign out, confirmed after the membership was restored, does not sign out',
          page.evaluate(SESSION_KEYS) == 1 and not re.search(r'sign in once on this phone', page.inner_text('body'), re.I),
          f'sessions={page.evaluate(SESSION_KEYS)}')
    check('[E] RF-245 and discards nothing: the project, both pipes and every unsent record are still on the phone',
          borehole_named(page, WELL_G) is not None and len(pipes_of(page, bh)) == 2
          and (len(page.evaluate(OUTBOX)) > 0 or server_pipes(bh) == [1, 2]),
          f'pipes={len(pipes_of(page, bh))} queue={len(page.evaluate(OUTBOX))}')
    check('[E] RF-245 a notice says the membership is active again and the records upload',
          'active again' in told and org_name in told and f'{n} record(s)' in told and 'upload' in told
          and 'nothing was discarded' in told, told or '(no notice)')
    close_dialogs(page)
    check('[E] RF-245 the parked records then reach the server, with no badge press', drained(page, 90)
          and server_pipes(bh) == [1, 2], f'queue={page.evaluate(OUTBOX)!s:.200} server={server_pipes(bh)}')
    check('[E] RF-245 the notice is gone and the rig screens are back, with no reload',
          waited(page, "() => document.body.innerText.includes('START PIPE')", None, 30)
          and page.evaluate(LOST_FLAG) is None and notice_of(page) == '', notice_of(page))

    # ---------------------------------------------------------------- RF-245, a refused sync (notice shown)
    section('E (RF-245). A refused sync whose re-read finds the membership restored (the notice was up)')
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[0])
    k = len(page.evaluate(OUTBOX))
    membership('deactivate')
    net['writes'] = 'hold'             # the upload leaves the phone and waits on the wire
    back_online(ctx, page)
    flagged = waited(page, "() => localStorage.getItem('wwdm_active_org_membership_lost') === 'deactivated'", None, 60)
    sending = until(lambda: len(held_writes) > 0, 30)
    check('[E] (deactivated and noticed, while an upload of the third pipe is on the wire)',
          flagged and sending and k > 0 and len(page.evaluate(OUTBOX)) == k, f'flag={flagged} uploads held={len(held_writes)}')
    net['orgs'] = 'hold'
    stray = len(held_reads)
    net['writes'] = 'pass'
    for route in held_writes:
        route.continue_()              # the server refuses it: the membership is deactivated
    del held_writes[:]
    refused = waited(page, ALL_PARKED, k, 30)
    reread = until(lambda: len(held_reads) > 0, 15)
    check('[E] (the upload is refused, the records are parked, and the sync reads the account again)',
          refused and reread and stray == 0, f'parked={refused} re-reads held={len(held_reads)} before={stray}')
    membership('reactivate')
    net['orgs'] = 'abort'              # every later read (the timer's) fails: only the sync's own answer arrives
    if held_reads:
        held_reads.pop(0).continue_()
    for route in held_reads:
        route.abort()
    del held_reads[:]
    sent = drained(page, 30)
    check('[E] RF-245 a refused sync that reads the account again and finds the membership restored sends the parked'
          ' records with no badge press', sent and server_pipes(bh) == [1, 2, 3],
          f"queue={[(o['entity'], o.get('parked')) for o in page.evaluate(OUTBOX)]} server={server_pipes(bh)}")
    check('[E] RF-245 and the rig screens are back: no lost membership remembered',
          waited(page, "() => document.body.innerText.includes('START PIPE')", None, 15)
          and page.evaluate(LOST_FLAG) is None, f'flag={page.evaluate(LOST_FLAG)}')
    net['orgs'] = 'pass'
    if not sent:                       # so that the rest of the part starts from a clean phone
        page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")
        waited(page, "() => document.body.innerText.includes('START PIPE')", None, 45)
        stuck = page.locator('header button', has_text=re.compile('not uploaded', re.I))
        if stuck.count():
            stuck.first.click()
        drained(page, 90)

    # ---------------------------------------------------------------- RF-245, a refused sync (notice never shown)
    section('E (RF-245). The same when the phone had not been told yet: refused, then read as active')
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[1])
    k = len(page.evaluate(OUTBOX))
    membership('deactivate')
    net['orgs'] = 'hold'               # no answer about the account reaches the phone while it is deactivated
    back_online(ctx, page)
    refused = waited(page, ALL_PARKED, k, 60)
    held = until(lambda: len(held_reads) > 0, 15)
    shown = page.evaluate(BADGE)
    check('[E] (the upload is refused while deactivated: the records are parked, the badge reads "not uploaded"; the'
          ' phone has no answer about its account yet)',
          refused and held and k > 0 and page.evaluate(LOST_FLAG) is None and bool(shown)
          and 'not uploaded' in shown['text'].lower(), f'parked={refused} reads held={len(held_reads)} badge={shown}')
    membership('reactivate')
    net['orgs'] = 'pass'
    for route in held_reads:
        route.continue_()              # answered now: active
    del held_reads[:]
    sent = drained(page, 30)
    shown = page.evaluate(BADGE)
    check('[E] RF-245 a refused sync that reads the account again and finds the membership active sends the parked'
          ' records with no badge press, also when the notice was never shown',
          sent and server_pipes(bh) == [1, 2, 3, 4],
          f"badge={shown} queue={[(o['entity'], o.get('parked')) for o in page.evaluate(OUTBOX)]} server={server_pipes(bh)}")
    if not sent:
        stuck = page.locator('header button', has_text=re.compile('not uploaded', re.I))
        if stuck.count():
            stuck.first.click()
        check('[E] (a press on the badge does send them)', drained(page, 90) and server_pipes(bh) == [1, 2, 3, 4],
              f'server={server_pipes(bh)}')

    # ---------------------------------------------------------------- RF-248
    section('E (RF-248). Lost membership, unsent records, another organization chosen (second organization forged'
            ' in the browser)')
    ctx.set_offline(True)
    drill(page, formation=FORMATIONS[0])
    k = len(page.evaluate(OUTBOX))
    membership('deactivate')
    net['writes'] = 'abort'            # the uploads fail on the way: the records stay waiting, not parked
    net['orgs'] = 'forge'
    back_online(ctx, page)
    noticed = waited(page, lost_notice, None, 60)
    other = page.get_by_role('button', name=re.compile(re.escape(FORGED_ORG)))
    offered = until(lambda: other.count() == 1, 15)
    waiting = page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_outbox') || '[]').filter(o => !o.parked).length")
    linked = page.evaluate("() => localStorage.getItem('wwdm_active_org')")
    check('[E] (the notice is up with records still waiting, and offers the other organization)',
          noticed and offered and waiting > 0 and waiting == k and 'Choose a company' in notice_of(page),
          f'waiting={waiting} of {k} offered={offered}: {notice_of(page)}')
    said = ''
    if offered:
        other.click()
        page.wait_for_timeout(1500)
        said = page.inner_text('body')
    check('[E] RF-248 choosing another organization over unsent work says the records cannot be uploaded, and to sign'
          ' out, with the export first',
          f'{waiting} record(s) on this phone cannot be uploaded by this account' in said
          and re.search(r'sign out', said, re.I) is not None and 'Excel' in said, said[-400:].replace('\n', ' | '))
    check('[E] RF-248 and does not say they are still uploading, or to wait until they are sent',
          bool(said) and 'still uploading' not in said and 'Wait until they are sent' not in said,
          said[-400:].replace('\n', ' | '))
    check('[E] RF-248 the choice changed nothing: the same organization, the same records, no question asked',
          page.evaluate("() => localStorage.getItem('wwdm_active_org')") == linked == org
          and len(page.evaluate(OUTBOX)) == k and page.get_by_role('alertdialog').count() == 0,
          f"org={page.evaluate('() => localStorage.getItem(`wwdm_active_org`)')} queue={len(page.evaluate(OUTBOX))}")
    net['writes'] = 'pass'
    net['orgs'] = 'pass'
    membership('reactivate')
    page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")
    check('[E] (restored: the notice clears and the waiting records upload once their retry is due)',
          waited(page, "() => document.body.innerText.includes('START PIPE')", None, 75) and drained(page, 300)
          and server_pipes(bh) == [1, 2, 3, 4, 5], f'queue={page.evaluate(OUTBOX)!s:.200} server={server_pipes(bh)}')

    def deliver_late():
        """Let the delayed answers through now; whether each names an active membership of the organization."""
        said = []
        for route in held_reads:
            try:
                answer = route.fetch()
                rows = answer.json() if answer.ok else []
                said.append(any(r.get('org_id') == org and r.get('status') == 'active' for r in rows)
                            if isinstance(rows, list) else False)
                route.fulfill(response=answer)
            except Exception as e:
                said.append(False)
                print(f'NOTE  delayed answer: {str(e)[:120]}')
        del held_reads[:]
        page.wait_for_timeout(6000)
        return said

    def signed_out_screen():
        body = page.inner_text('body')
        return (re.search(r'sign in once on this phone', body, re.I) is not None and page.locator('input[type="email"]').count() == 1
                and 'START PIPE' not in body and 'has been deactivated' not in body and page.evaluate(SESSION_KEYS) == 0)

    # ---------------------------------------------------------------- RF-246, the timer's re-check
    section('E (RF-246). A re-check on the timer answered after sign-out')
    membership('deactivate')
    page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); }")
    noticed = waited(page, lost_notice, None, 45)
    page.wait_for_timeout(1500)
    net['orgs'] = 'hold'
    del held_reads[:]
    asked = until(lambda: len(held_reads) > 0, 50)        # the timer's re-check, left unanswered
    net['orgs'] = 'pass'
    check('[E] (deactivated with nothing unsent; a re-check is asked on the timer and its answer is delayed)',
          noticed and asked and page.evaluate(QUEUE) == 0, f'noticed={noticed} held={len(held_reads)}')
    SIGN_OUT(page).click()
    page.wait_for_timeout(800)
    close_dialogs(page) if page.get_by_role('alertdialog').count() else None
    gone = waited(page, "() => /sign in once on this phone/i.test(document.body.innerText)", None, 30)
    check('[E] (signed out while that answer is still outstanding: the phone is linked to no organization)',
          gone and page.evaluate(SESSION_KEYS) == 0 and page.evaluate(ORG_KEYS) == [],
          f'sign-in screen={gone} org keys={page.evaluate(ORG_KEYS)}')
    membership('reactivate')
    answered_active = deliver_late()
    check('[E] (the delayed answer arrives after the sign-out and names an active membership)',
          bool(answered_active) and all(answered_active), str(answered_active))
    body = page.inner_text('body')
    check('[E] RF-246 afterwards the phone is not linked to any organization: none remembered, no access level, no'
          ' lost membership', page.evaluate(ORG_KEYS) == [], str(page.evaluate(ORG_KEYS)))
    check('[E] RF-246 and the sign-in screen shows: no rig screen, no notice, no session', signed_out_screen(),
          body[:200].replace('\n', ' | '))
    check('[E] RF-246 nothing of the signed-out account is left on the phone',
          all(len(ls(page, key) or []) == 0 for key in ('wwdm_outbox', 'wwdm_pipe_records', 'wwdm_boreholes')))

    # ---------------------------------------------------------------- RF-253, the sync's own read
    section('E (RF-253). A read of the account started by a refused upload, unanswered at sign-out')

    def link_in_place():
        """Sign in on the screen that is up: no reload, so the app is the one that saw the sign-out."""
        page.fill('input[type="email"]', mail)
        page.fill('input[type="password"]', secret)
        page.get_by_role('button', name='Sign in', exact=True).click()
        page.locator('input[type="email"]').wait_for(state='hidden', timeout=60000)
        return waited(page, "() => document.body.innerText.includes('START PIPE')", None, 60)

    def refused_with_reads_held():
        """A pipe logged offline, the membership deactivated, the upload refused: how many records parked, how
        many reads of the account were held before the refusal, and whether the refusal started one more."""
        ctx.set_offline(True)
        drill(page, formation=FORMATIONS[0])
        k = len(page.evaluate(OUTBOX))
        membership('deactivate')
        del held_reads[:], held_writes[:]
        net['orgs'], net['writes'] = 'hold', 'hold'
        back_online(ctx, page)
        until(lambda: len(held_reads) > 0 and len(held_writes) > 0, 40)
        page.wait_for_timeout(1500)
        before_refusal = len(held_reads)       # the read made when signal came back
        net['writes'] = 'pass'
        for route in held_writes:
            route.continue_()                  # the server refuses it: the membership is deactivated
        del held_writes[:]
        parked = k > 0 and waited(page, ALL_PARKED, k, 40)
        own = until(lambda: len(held_reads) > before_refusal, 20)
        return k, parked, before_refusal, own

    net['orgs'] = 'pass'
    relinked = link_in_place()
    page.wait_for_timeout(4000)
    k, parked, stray, own = refused_with_reads_held()
    check('[E] (linked again; a pipe is refused while deactivated and parked, and the refused sync started its own'
          ' read of the account, which is not answered)',
          relinked and parked and own and page.evaluate(LOST_FLAG) is None,
          f'linked={relinked} parked={parked} reads held before the refusal={stray}, now={len(held_reads)}')
    left_unanswered = list(held_reads)         # of the account that is about to sign out
    del held_reads[:]
    open_rig_settings(page)
    page.get_by_role('button', name='Sign Out', exact=True).click()
    discard = _target.answer_dialog(page)
    gone = waited(page, "() => /sign in once on this phone/i.test(document.body.innerText)", None, 30)
    check('[E] (signed out over the parked records, confirmed, while that read is still outstanding)',
          gone and f'{k} record(s)' in discard and page.evaluate(SESSION_KEYS) == 0 and page.evaluate(ORG_KEYS) == [],
          f'sign-in screen={gone} org keys={page.evaluate(ORG_KEYS)}: {discard}')

    # The same phone, the same running app, signed in again: its uploads must not wait on that old read.
    membership('reactivate')
    net['orgs'] = 'pass'
    relinked = link_in_place()
    page.wait_for_timeout(4000)
    k, parked, stray, own = refused_with_reads_held()
    check('[E] RF-253 after a sign-out that left a read of the account unanswered, the next sign-in\'s refused upload'
          ' reads the account itself: a new request goes out',
          relinked and parked and own,
          f'linked={relinked} parked={parked} reads held before the refusal={stray}, now={len(held_reads)}')
    membership('reactivate')
    net['orgs'] = 'pass'
    for route in held_reads:
        route.continue_()                      # answered now: active
    del held_reads[:]
    sent = drained(page, 40)
    check('[E] RF-253, RF-257 and its answer, active, sends the parked records with no badge press',
          sent and server_pipes(bh)[-1:] == [len(server_pipes(bh))] and len(pipes_of(page, bh)) == len(server_pipes(bh)),
          f"queue={[(o['entity'], o.get('parked')) for o in page.evaluate(OUTBOX)]} server={server_pipes(bh)}"
          f' device={len(pipes_of(page, bh))}')
    # The old account's answers arrive at last. They are nobody's.
    linked_to = page.evaluate("() => localStorage.getItem('wwdm_active_org')")
    held_reads.extend(left_unanswered)
    late = deliver_late()
    check('[E] RF-253 the answers to the signed-out account\'s reads, arriving at last, change nothing: the same'
          ' organization, the rig screens, no notice, nothing queued',
          len(late) >= 1 and page.evaluate("() => localStorage.getItem('wwdm_active_org')") == linked_to == org
          and 'START PIPE' in page.inner_text('body') and page.evaluate(LOST_FLAG) is None and notice_of(page) == ''
          and page.evaluate(QUEUE) == 0, f'answers={late} flag={page.evaluate(LOST_FLAG)} queue={page.evaluate(QUEUE)}')

    check('[E] no JS errors', not errs, str(errs[:2]))
    page.screenshot(path=f'{OUT}/tf3-fix-round.png')
    ctx.close()


def part_e_cleanup(admin_tok, state):
    """Restore the membership whatever happened, verify it, then leave the account as part D leaves its own."""
    if not state.get('id'):
        return
    org, uid, tok = state['org'], state['id'], state['tok']
    now = lambda: [m['status'] for m in my_orgs(tok) if m['org_id'] == org]
    if now() != ['active']:
        members('PATCH', admin_tok, org, id=uid, action='reactivate')
    check('[E] the membership this part deactivated is restored at the end: active', now() == ['active'], str(now()))
    left = _cleanup.remove_new_boreholes(tok, WELL_G, state['before'])
    check("[E] this run's borehole and records are removed", left == [], str(left))
    status, body = members('DELETE', admin_tok, org, id=uid)
    check('[E] the account this run added is then left without an active membership (removed, or deactivated because'
          ' it has records), as part D leaves its own', status == 200 and 'active' not in now(),
          f'HTTP {status} {body} {now()}')
    seeded = {who: [(m['role'], m['status']) for m in my_orgs(_cleanup.token(who)) if m['org_id'] == org]
              for who in _target.ACCOUNTS}
    check('[E] the five seeded accounts\' memberships are as they were: active',
          all(len(v) == 1 and v[0][1] == 'active' for v in seeded.values()), str(seeded))
    print(f"NOTE  {state['mail']} is left, without an active membership, until a suite under e2e/saas/ sweeps")


# ==========================================================================
# build: F-2 criterion 7 (RF-236).
# ==========================================================================
# ==========================================================================
# Part F: RF-258. A pipe whose upload is refused and parked, then corrected on
# the phone, uploads without a badge press, and the server holds the correction.
#
#   "An upsert enqueued for a record whose existing upsert is PARKED replaces
#    it with a live item ... the badge moves from "not uploaded" to pending at
#    once ... an older payload is never sent after a newer one."
#
# The refusal is the test's: the pipe's write is answered, before it reaches
# the server, as a check violation (a failure for good, so it parks at once).
# ==========================================================================
def part_f(browser, driller_tok, admin_tok):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id=ZONE)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    net = {'refuse': False, 'refused': 0, 'passed': []}

    def on_pipe_request(route):
        request = route.request
        try:
            if request.method in ('POST', 'PATCH'):
                if net['refuse']:
                    net['refused'] += 1
                    return route.fulfill(status=400, content_type='application/json', body=json.dumps(
                        {'code': '23514', 'message': 'refused by the test (RF-258)', 'details': None, 'hint': None}))
                net['passed'].append(request.post_data or '')
            return route.continue_()
        except Exception:                    # a request of a page that is gone
            return None

    ctx.route(re.compile(r'/rest/v1/pipe_records\b'), on_pipe_request)
    PIPE_OPS = ("() => JSON.parse(localStorage.getItem('wwdm_outbox') || '[]')"
                ".filter(o => o.entity === 'pipeRecord' && o.op === 'upsert')")
    server_pipes = lambda bh: api('/rest/v1/pipe_records?select=id,formation,remarks,pipe_number'
                                  f'&deleted_at=is.null&borehole_id=eq.{bh}', admin_tok)

    section('F (RF-258). A pipe refused and parked, then corrected on the phone')
    link_device(page, _target.DRILLER1, _target.PASSWORD)
    settle_after_link(page)
    bh = create_borehole(page, WELL_F, 'Retest findings (RF-258)')
    bh_id = bh['id'] if bh else ''
    on_server = bool(bh_id) and drained(page, 60) and len(api(f'/rest/v1/boreholes?select=id&id=eq.{bh_id}', admin_tok)) == 1
    check('[F] (linked; the borehole is on the server and nothing is queued)', on_server, f'{bh_id} queue={page.evaluate(QUEUE)}')

    net['refuse'] = True
    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    parked = waited(page, "() => { const q = JSON.parse(localStorage.getItem('wwdm_outbox') || '[]');"
                          " return q.length === 1 && q[0].entity === 'pipeRecord' && q[0].parked === true; }", None, 60)
    shown = badge_reads(page, r'.*not uploaded.*', 20)
    ops = page.evaluate(PIPE_OPS)
    first_op = ops[0]['id'] if ops else None
    pipe_id = ops[0]['entityId'] if ops else None
    check('[F] (the pipe\'s upload is refused: it is parked, the badge reads "not uploaded", the server has no pipe)',
          parked and net['refused'] >= 1 and shown is not None and 'not uploaded' in shown['text'].lower()
          and server_pipes(bh_id) == [],
          f"parked={parked} refused={net['refused']} badge={shown} queue={page.evaluate(OUTBOX)} server={server_pipes(bh_id)}")

    # The server would take it now; nothing on the phone knows that, and the badge is not pressed.
    net['refuse'] = False
    page.wait_for_timeout(3000)
    still = page.evaluate(PIPE_OPS)
    check('[F] (left alone, the parked pipe stays parked: nothing sends it by itself)',
          len(still) == 1 and still[0].get('parked') is True and net['passed'] == [] and server_pipes(bh_id) == [],
          f"queue={still} passed={len(net['passed'])}")

    goto_tab(page, 'Pipe Log')
    page.get_by_role('button', name='Edit pipe 1').click()
    dlg = page.get_by_role('dialog')
    dlg.wait_for(state='visible', timeout=10000)
    dlg.locator('select').nth(0).select_option(FORMATIONS[2])
    dlg.locator('textarea').fill('Corrected after the refusal (RF-258)')
    dlg.get_by_role('button', name='Save Changes').click()
    dlg.wait_for(state='hidden', timeout=10000)

    # Read at once: one upsert for the pipe at most (it may be on its way already), never a parked one.
    after = page.evaluate(PIPE_OPS)
    check('[F] RF-258 after the correction the phone holds at most one upload for the pipe, not parked, a new operation'
          ' carrying the correction',
          len(after) <= 1 and all(o.get('parked') is not True and o['id'] != first_op
                                  and o['payload'].get('formation') == FORMATIONS[2] for o in after),
          str([(o['id'], o.get('parked'), o['payload'].get('formation')) for o in after]))
    not_sent = page.evaluate(BADGE)
    check('[F] RF-258 the badge no longer reads "not uploaded"',
          not_sent is not None and 'not uploaded' not in not_sent['text'].lower(), str(not_sent))

    emptied = drained(page, 60)
    rows = server_pipes(bh_id)
    check('[F] RF-258 the correction uploads with no badge press: the queue empties',
          emptied, f"queue={page.evaluate(OUTBOX)}")
    check('[F] RF-258 the server holds the pipe once, with the corrected values',
          len(rows) == 1 and rows[0]['id'] == pipe_id and rows[0]['formation'] == FORMATIONS[2]
          and rows[0]['remarks'] == 'Corrected after the refusal (RF-258)', str(rows))
    sent = [json.loads(b) for b in net['passed'] if b]
    sent = [r for body in sent for r in (body if isinstance(body, list) else [body]) if r.get('id') == pipe_id]
    check('[F] RF-258 the refused values were never sent after the refusal: every write of the pipe carried the correction',
          len(sent) >= 1 and all(r.get('formation') == FORMATIONS[2] for r in sent),
          str([r.get('formation') for r in sent]))
    settled = badge_reads(page, r'Uploaded', 30)
    check('[F] RF-258 the badge settles on Uploaded, and nothing is "not uploaded"',
          settled is not None and re.fullmatch(r'Uploaded', settled['text']) is not None, str(settled))
    check('[F] no page error', errs == [], str(errs[:3]))
    ctx.close()


def part_build(browser):
    section('Build (F-2 criterion 7, RF-236). "Reset Demo Data" in a built app and in the development server')
    page = browser.new_context(viewport={'width': 1280, 'height': 1100}).new_page()
    page.goto(APP, wait_until='networkidle')
    page.get_by_role('button', name='Continue without signing in').click()
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    open_rig_settings(page)
    body = page.inner_text('body')
    check('[build] F-2/7 the development server still offers "Reset Demo Data"',
          page.get_by_role('button', name='Reset Demo Data').count() == 1, body[-200:].replace('\n', ' | '))
    check('[build] (next to "Delete this borehole", which every build keeps)', 'delete this borehole' in body.lower())
    page.context.close()

    out = tempfile.mkdtemp(prefix='drill-f2-build-')        # outside the repository
    try:
        env = dict(os.environ)
        # Built for the tested project, as start_app() serves it: values in the
        # environment win over every .env file. The bundle is only read, never run.
        env['VITE_SUPABASE_URL'] = _target.URL
        env['VITE_SUPABASE_PUBLISHABLE_KEY'] = _target.KEY
        built = subprocess.run(['npx', 'vite', 'build', '--outDir', out, '--emptyOutDir'], cwd=_target.REPO_ROOT,
                               env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=600)
        files = []
        for folder, _dirs, names in os.walk(out):
            files += [os.path.join(folder, n) for n in names]
        text = {}
        for path in files:
            if path.endswith(('.js', '.mjs', '.html', '.css', '.json', '.map')):
                with open(path, encoding='utf-8', errors='replace') as f:
                    text[os.path.relpath(path, out)] = f.read()
        scripts = [n for n in text if n.endswith('.js')]
        check('[build] (the app builds: an index.html and its bundles)',
              built.returncode == 0 and 'index.html' in text and len(scripts) > 0,
              f'exit {built.returncode}: {(built.stderr or built.stdout)[-300:]}')
        check('[build] (the bundles are the field app\'s: they hold "Delete this borehole")',
              any('Delete this borehole' in t for t in text.values()))
        problems = [x for x in (_target.production_source_problem(t, n) for n, t in text.items()) if x]
        check('[build] (and were not built for production)', not problems, str(problems[:2]))
        offering = sorted(n for n, t in text.items() if re.search(r'reset\s+demo\s+data', t, re.I))
        check('[build] F-2/7 no file of the built app contains "Reset Demo Data"', built.returncode == 0 and not offering,
              str(offering))
    finally:
        shutil.rmtree(out, ignore_errors=True)


driller_tok = _cleanup.token(_target.DRILLER1)
admin_tok = _cleanup.token(_target.ADMIN1)
before = _cleanup.borehole_ids(driller_tok, WELL_B)
before_c = {name: _cleanup.borehole_ids(driller_tok, name) for name in (WELL_C, WELL_D)}
before_f = _cleanup.borehole_ids(driller_tok, WELL_F)
only = sys.argv[1] if len(sys.argv) > 1 else ''
if only not in ('', 'a', 'b', 'c', 'd', 'e', 'f', 'build'):
    sys.stderr.write('usage: tester_findings_e2e.py [a|b|c|d|e|f|build]\n')
    sys.exit(2)

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        if only in ('', 'a'):
            part_a(browser)
        if only in ('', 'b'):
            try:
                part_b(browser, driller_tok, admin_tok)
            finally:
                left = _cleanup.remove_new_boreholes(driller_tok, WELL_B, before)
                check("[B] this run's borehole and records are removed", left == [], str(left))
        if only in ('', 'c'):
            try:
                part_c(browser, driller_tok, admin_tok)
            finally:
                left = [x for name in (WELL_C, WELL_D)
                        for x in _cleanup.remove_new_boreholes(driller_tok, name, before_c[name])]
                check("[C] this run's boreholes and records are removed", left == [], str(left))
        if only in ('', 'd'):
            made = {}
            try:
                part_d(browser, admin_tok, made)
            finally:
                part_d_cleanup(admin_tok, made)
        if only in ('', 'e'):
            made_e = {}
            try:
                part_e(browser, admin_tok, made_e)
            finally:
                part_e_cleanup(admin_tok, made_e)
        if only in ('', 'f'):
            try:
                part_f(browser, driller_tok, admin_tok)
            finally:
                left = _cleanup.remove_new_boreholes(driller_tok, WELL_F, before_f)
                check("[F] this run's borehole and records are removed", left == [], str(left))
        if only in ('', 'build'):
            part_build(browser)
        browser.close()
finally:
    _target.stop_app()

failed = [name for name, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed')
for name in failed:
    print(f'  FAILED: {name}')
sys.exit(0 if not failed else 1)
