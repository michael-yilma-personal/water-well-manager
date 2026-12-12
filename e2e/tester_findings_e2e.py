"""The outside tester's findings (F-1, RF-201 to RF-210), end to end.

Two parts, in the criteria's own numbering (IMPLEMENTATION_STATUS, "F-1 criteria"):

  A. a device that works offline (no account, nothing reaches the server), in
     a browser whose time zone is not UTC:
       6  no form offers a made-up measurement; a required one left empty is
          refused with a visible message and nothing is written
       5  Auto-Detect GPS says what it is doing, fills the fields on success
          and names the reason on failure, leaving the fields as typed
       1  the end of a pipe is the press of END PIPE, not of Save
       10 the same for the event dialog, the pause sheet and Cancel Pipe
       2  (field side, with the Excel report) one count of water strikes
       3  the Downtime tab shows local time
       7  the formation chart labels every bar
       9  the Production Dashboard card follows the theme

  B. a linked device (driller1) and the office dashboard (admin1), against the
     project named by _target:
       2  one borehole shows the same number of water strikes everywhere
       4  "Last received" moves when a later change arrives
       8  the header badge says Pending online and Offline only when offline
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

Run:  python3 e2e/tester_findings_e2e.py     (exit 0 only if every check passes)
"""
import _target
import json
import re
import sys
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
    r = re.search(r'Rate \(m/hr\)\s*([\d.]+) m/hr', text, re.I)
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
              ' '.join(re.findall(r'\d* ?Strikes?(?: \([\d.]+ L/m\))?', rows.nth(i).inner_text(), re.I))
              for i in range(rows.count())}
    page.locator('button:has-text("Showing Water Strikes Only")').first.click()
    page.wait_for_timeout(300)
    goto_tab(page, 'Downtime')
    downtime = int(page.evaluate("""() => {
      const label = [...document.querySelectorAll('span')].find(s => /^water strikes logged$/i.test(s.textContent.trim()));
      return label.parentElement.querySelectorAll('span')[1].textContent.trim();
    }"""))
    goto_tab(page, 'Analytics')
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
    page.get_by_role('button', name='Work offline for now').click()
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
               'Elevation (m ASL)', 'Rig engine hours start', 'Compressor hours start']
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
    starred = ['Drilling Rig Unit', 'Target Depth (m)', 'Pipe Length (m)', 'Bit Diameter (in)', 'Latitude',
               'Longitude', 'Rig Engine Hours Start', 'Compressor Hours Start']
    missing_star = [s for s in starred if not any(line.lower() == f'{s} *'.lower() for line in labels)]
    check('the eight required fields are marked with " *"', not missing_star, str(missing_star))
    elevation = [line for line in labels if line.lower().startswith('elevation')]
    check('elevation is not marked required', bool(elevation) and not elevation[0].endswith('*'), str(elevation))

    page.fill('input[placeholder*="BH-2026-08"]', WELL_A)
    page.fill('input[placeholder*="Rift Valley"]', 'Tester findings')
    before = wells()
    check('no message before anything is refused', not alert_shown(dlg))
    page.get_by_text('CREATE BOREHOLE SITE').click()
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
    page.get_by_text('CREATE BOREHOLE SITE').click()
    page.wait_for_timeout(400)
    check('refused without a bit diameter', alert_shown(dlg) and dlg.is_visible() and wells() == before)
    check('RF-217 New Borehole: with only the bit diameter missing, the bit diameter has focus and is marked',
          only_invalid(dlg, field(page, 'Bit diameter (in)')), invalid_detail(dlg))
    _forms.fill_new_borehole(page)

    def refused_with(label, value, what):
        target = rig() if label == 'Drilling rig' else field(page, label)
        keep = target.input_value()
        target.fill(value)
        page.get_by_text('CREATE BOREHOLE SITE').click()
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
    section('A5. Auto-Detect GPS, permission denied')
    field(page, 'Latitude').fill('1.5')
    field(page, 'Longitude').fill('2.5')
    gps = dlg.get_by_role('button', name=re.compile(r'GPS', re.I))
    gps.click()
    dlg.get_by_role('button', name='Auto-Detect GPS').wait_for(state='visible', timeout=30000)
    page.wait_for_timeout(400)
    said = ' | '.join(dlg.get_by_role('alert').all_inner_texts())
    check('a denied permission is said out loud', 'permission' in said.lower(), said)
    check('the typed coordinates are left as they were',
          field(page, 'Latitude').input_value() == '1.5' and field(page, 'Longitude').input_value() == '2.5',
          f"{field(page, 'Latitude').input_value()}, {field(page, 'Longitude').input_value()}")

    for code, word in ((2, 'unavailable'), (3, 'timed out')):
        page.evaluate("""(code) => { navigator.geolocation.getCurrentPosition =
            (ok, fail) => setTimeout(() => fail({ code, message: 'stub' }), 300); }""", code)
        gps.click()
        dlg.get_by_role('button', name='Auto-Detect GPS').wait_for(state='visible', timeout=30000)
        page.wait_for_timeout(300)
        said = ' | '.join(dlg.get_by_role('alert').all_inner_texts())
        check(f'error code {code} is named ("{word}") and the fields are untouched',
              word in said.lower() and 'permission' not in said.lower()
              and field(page, 'Latitude').input_value() == '1.5', said)

    # elevation is optional: create without it
    section('A6. New Borehole: saved as typed, elevation optional')
    _forms.fill_new_borehole(page)
    check('elevation is still empty', field(page, 'Elevation (m ASL)').input_value() == '')
    page.get_by_text('CREATE BOREHOLE SITE').click()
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
    gps_button = lambda d: d.get_by_role('button', name=re.compile(r'GPS', re.I))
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
          dlg.get_by_role('button', name=re.compile('Detecting GPS')).count() == 1)
    close_dialog(dlg)
    dlg = open_new_borehole()
    ready = dlg.get_by_role('button', name='Auto-Detect GPS')
    check('RF-214 closed mid-detect and opened again: the button is ready, not stuck on "Detecting GPS…"',
          ready.count() == 1 and ready.is_enabled())
    answer(fix)
    page.wait_for_timeout(500)
    check('RF-214 a fix that arrives for the opening that was closed is not written into the new form',
          all(field(page, label).input_value() == '' for label in ('Latitude', 'Longitude', 'Elevation (m ASL)')),
          str({label: field(page, label).input_value() for label in ('Latitude', 'Longitude', 'Elevation (m ASL)')}))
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
          and field(page, 'Estimated duration (min)').input_value() == '')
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
    DURATION, LITRES, COST = 'Estimated duration (min)', 'Diesel added (liters)', 'Total cost'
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
    optional = {'Rod Conn.': {}, 'Water Strike': {'Estimated discharge (L/min)': '50'},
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
        if label == 'Rod Conn.':
            # "7.0" is seven whole minutes (RF-213): accepted, and stored as the integer 7.
            field(page, DURATION).fill('7.0')
            check('RF-217 Rod Conn.: the mark is cleared once the duration is corrected',
                  ev.locator('[aria-invalid="true"]').count() == 0, invalid_detail(ev))
            page.get_by_text('SAVE FIELD EVENT').click()
            page.wait_for_timeout(600)
            rod = [e for e in events_of(page, bh_id) if e['type'] == 'Rod Connection']
            check('RF-213 Rod Conn.: a duration typed as "7.0" is saved, as the whole number 7',
                  not ev.is_visible() and len(rod) == 1 and rod[0].get('durationMinutes') == 7
                  and isinstance(rod[0].get('durationMinutes'), int), json.dumps(rod[:1])[:200])
            check('Rod Conn.: an optional duration does not make the event downtime',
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
        check(f'{label}: nothing refused was written', saves() == n_events + (1 if label in ('Rod Conn.', 'Formation') else 0),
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
          '120 l/m' in counts['badges'].get(2, '').lower() and '95 l/m' in counts['badges'].get(4, '').lower(),
          str(counts['badges']))

    section('A2. The Excel report counts the same strikes')
    goto_tab(page, 'Pipe Log')
    try:
        with page.expect_download(timeout=30000) as dl:
            page.click('button:has-text("Export Excel")')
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
      const h = [...document.querySelectorAll('h2, h3, h4')].find(x => /geological formation/i.test(x.textContent));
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
        goto_tab(page, 'Analytics')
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
    section('A5. Auto-Detect GPS, permission granted')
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
    page.get_by_role('button', name='Work offline for now').click()
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    page.locator('header button:has(svg.lucide-chevron-down), header button:has-text("BH-")').first.click()
    page.wait_for_timeout(400)
    page.click('button:has-text("New Borehole")')
    dlg = page.get_by_role('dialog', name='New borehole')
    dlg.wait_for(state='visible', timeout=10000)
    dlg.get_by_role('button', name='Auto-Detect GPS').click()
    page.wait_for_timeout(300)
    busy = dlg.get_by_role('button', name=re.compile('Detecting GPS'))
    check('while it runs the button says "Detecting GPS…" and cannot be pressed twice',
          busy.count() == 1 and busy.is_disabled())
    dlg.get_by_role('button', name='Auto-Detect GPS').wait_for(state='visible', timeout=30000)
    page.wait_for_timeout(300)
    check('a granted position fills latitude and longitude',
          float(field(page, 'Latitude').input_value() or 'nan') == -1.28333
          and float(field(page, 'Longitude').input_value() or 'nan') == 36.81667,
          f"{field(page, 'Latitude').input_value()!r}, {field(page, 'Longitude').input_value()!r}")
    check('and shows no error', not alert_shown(dlg))
    close_dialog(dlg)

    # ------------------------------------------------------------ criterion 9
    section('A9. The Production Dashboard card follows the theme')
    card = """() => {
      const h = [...document.querySelectorAll('h2')].find(x => /production dashboard/i.test(x.textContent));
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
    page.get_by_role('button', name='Work offline for now').click()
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
    .find(x => /pending|offline|synced|syncing|not sent/i.test(x.innerText));
  return b ? { text: b.innerText.trim(), title: b.title || '', disabled: b.disabled } : null;
}"""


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
    page.get_by_role('button', name='Link this device').click()
    # Linking clears the sample job and pulls the account's own boreholes: wait for the
    # sign-in screen to go and for that to settle before touching a form.
    page.locator('input[type="email"]').wait_for(state='hidden', timeout=60000)
    page.wait_for_function(
        "() => /No borehole on this device yet|CURRENT DEPTH/i.test(document.body.innerText)", timeout=60000)
    page.wait_for_timeout(5000)
    if 'No borehole on this device yet' in page.inner_text('body'):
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
    page.get_by_text('CREATE BOREHOLE SITE').click()
    dlg.wait_for(state='hidden', timeout=10000)
    page.get_by_text('START PIPE', exact=True).wait_for(state='visible', timeout=20000)
    bh_id = borehole_named(page, WELL_B)['id']

    drill(page, formation=FORMATIONS[0], air='250', compressor='220')
    check('[B] the borehole and its first pipe upload', drained(page), str(page.evaluate(QUEUE)))
    row = lambda: api(f'/rest/v1/boreholes?select=modified_at,received_at&id=eq.{bh_id}', admin_tok)[0]
    first_server = row()

    # ------------------------------------------------------------ criterion 4
    section('B4. Dashboard "Last received"')
    office.goto(f'{APP}/admin.html', wait_until='networkidle')
    office.fill('input[type="email"]', _target.ADMIN1)
    office.fill('input[type="password"]', _target.PASSWORD)
    office.get_by_role('button', name='Sign in').click()
    office.locator('tr', has_text=WELL_B).wait_for(state='visible', timeout=60000)
    last_received = lambda: office.locator('tr', has_text=WELL_B).locator('td').last.inner_text().strip()
    as_shown = lambda iso: office.evaluate('(t) => new Date(t).toLocaleString()', iso)
    first_shown = last_received()
    check('[B] "Last received" shows the last time the server took a change (modified_at)',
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
    check('[B] "Last received" is later than its first value, and is that time',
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
          '120 l/m' in counts['badges'].get(2, '').lower() and 'strikes' not in counts['badges'].get(2, '').lower(),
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
        .find(t => [...t.querySelectorAll('th')].some(h => /^water$/i.test(h.textContent.trim())));
      const col = [...table.querySelectorAll('th')].findIndex(h => /^water$/i.test(h.textContent.trim()));
      return [...table.querySelectorAll('tbody tr')].map(r => [r.cells[0].textContent.trim(), r.cells[col].textContent.trim()]);
    }""")
    check('[B] the dashboard pipe table marks the same two pipes',
          sorted(n for n, w in water if w == 'YES') == ['#2', '#3'] or
          sorted(re.sub(r'\D', '', n) for n, w in water if w == 'YES') == ['2', '3'], str(water))

    # ------------------------------------------------------------ criterion 8
    section('B8. Header badge: Pending online, Offline only when offline')
    idle = page.evaluate(BADGE)
    check('[B] with nothing waiting the badge says synced', bool(idle) and 'synced' in idle['text'].lower(), str(idle))
    # The connection works but the uploads do not get through.
    held = lambda route: route.abort()
    field_ctx.route('**/rest/v1/**', held)
    drill(page, formation=FORMATIONS[3])
    pending = badge_reads(page, r'\d+ Pending')
    queued = page.evaluate(QUEUE)
    check('[B] online with a change waiting, the badge reads "N Pending"',
          bool(pending) and queued > 0 and pending['text'] == f'{queued} Pending'
          and page.evaluate('navigator.onLine') is True, f'queue={queued} badge={pending}')
    check('[B] and never the word Offline', bool(pending) and 'offline' not in pending['text'].lower()
          and 'offline' not in pending['title'].lower(), str(pending))
    check('[B] it can be pressed to upload now', bool(pending) and pending['disabled'] is False, str(pending))
    field_ctx.set_offline(True)
    offline = badge_reads(page, r'\d+ Offline')
    check('[B] with the device offline it reads "N Offline"',
          bool(offline) and offline['text'] == f'{page.evaluate(QUEUE)} Offline', str(offline))
    field_ctx.set_offline(False)
    back = badge_reads(page, r'\d+ Pending')
    check('[B] back on a connection it reads "N Pending" again', bool(back) and back['text'].endswith('Pending'),
          str(back))
    field_ctx.unroute('**/rest/v1/**', held)
    page.locator('header button:has-text("Pending")').first.click()
    # The outbox retries a failed upload after its own backoff (30 s, doubling), which a
    # press does not shorten; F-1 changes nothing there, so wait it out.
    check('[B] once uploads get through again the waiting work is sent', drained(page, 240),
          str(page.evaluate(QUEUE)))
    settled = badge_reads(page, r'(Cloud )?Synced')
    check('[B] and the badge returns to synced', bool(settled) and 'synced' in settled['text'].lower(), str(settled))

    # ------------------------------------------------------------------ RF-213
    section('B. RF-213: a duration is a whole number of minutes, and that is what reaches the server')
    ev = open_event(page, 'Breakdown')
    n_local, n_queue = len(events_of(page, bh_id)), page.evaluate(QUEUE)
    field(page, 'Estimated duration (min)').fill('12.5')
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
    field(page, 'Estimated duration (min)').fill('12')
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

    check('[B] no JS errors', not errs, str(errs[:2]))
    page.screenshot(path=f'{OUT}/tf-field.png')
    office.screenshot(path=f'{OUT}/tf-office.png')


driller_tok = _cleanup.token(_target.DRILLER1)
admin_tok = _cleanup.token(_target.ADMIN1)
before = _cleanup.borehole_ids(driller_tok, WELL_B)
only = sys.argv[1] if len(sys.argv) > 1 else ''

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
        browser.close()
finally:
    _target.stop_app()

failed = [name for name, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed')
for name in failed:
    print(f'  FAILED: {name}')
sys.exit(0 if not failed else 1)
