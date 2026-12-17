"""A saved pipe can be corrected on the phone, and remarks are kept as typed.

RF-219 (F-1 fix round): a water strike switched on in the correction dialog
starts without a flow and the flow is required, as on End Pipe; a flow of 0
that nobody measured is never written. Also what the dialog does with a pipe
stored by an older version (a strike with no details, a strike with flow 0).
"""
import _target
import json
import sys
import _forms
from playwright.sync_api import sync_playwright
OUT = _target.OUT
results = []
def check(n, ok, d=''):
    results.append((n, ok)); print(f'{"PASS" if ok else "FAIL"}  {n}' + (f'   -- {d}' if d else ''))

LAST = "() => { const p = JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]'); return p[p.length-1] }"

with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_context(viewport={'width': 411, 'height': 900}, is_mobile=True).new_page()
    errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
    page.goto(_target.start_app(), wait_until='networkidle'); page.wait_for_timeout(2000)
    if 'sign in once on this phone' in page.inner_text('body').lower():
        page.get_by_role('button', name='Continue without signing in').click(); page.wait_for_timeout(2500)

    # --- remarks: kept exactly, and never invented
    page.get_by_text('START PIPE', exact=True).click(); page.wait_for_timeout(1200)
    page.get_by_text('END PIPE', exact=True).click(); page.wait_for_timeout(500)
    check('End Pipe sheet labels the field "Remarks"', page.get_by_text('Remarks', exact=True).count() == 1
          and 'DRILLER NOTES' not in page.inner_text('body').upper())
    page.fill('input[placeholder*="Hard Quartzite"]', 'Lost circulation at 17m, regained')
    _forms.fill_end_pipe(page)
    page.click('button:has-text("SAVE PIPE RECORD")'); page.wait_for_timeout(600)
    check('remarks saved exactly as typed', page.evaluate(LAST)['remarks'] == 'Lost circulation at 17m, regained',
          page.evaluate(LAST)['remarks'])

    page.get_by_text('START PIPE', exact=True).click(); page.wait_for_timeout(1200)
    page.get_by_text('END PIPE', exact=True).click(); page.wait_for_timeout(500)
    _forms.fill_end_pipe(page)
    page.click('button:has-text("SAVE PIPE RECORD")'); page.wait_for_timeout(600)
    check('blank remarks stay blank', page.evaluate(LAST)['remarks'] == '', repr(page.evaluate(LAST)['remarks']))
    before = page.evaluate(LAST)

    # --- correct the last pipe from the Pipe Log
    page.locator('nav button, .fixed.bottom-0 button').filter(has_text='Pipe Log').first.click(); page.wait_for_timeout(1200)
    check('a hint says pipes can be tapped', page.get_by_text('Tap a pipe to edit or delete it').count() == 1)
    box = page.get_by_role('button', name=f"Edit pipe {before['pipeNumber']}").bounding_box()
    check('the edit target is on screen at phone width, and big enough for a glove',
          box is not None and box['x'] >= 0 and box['x'] + box['width'] <= 411 and box['height'] >= 44, str(box))
    # Tap the depth cell, not the button: the whole row opens the pipe.
    page.locator('tr', has_text=f"#{before['pipeNumber']}").locator('td').nth(1).click(); page.wait_for_timeout(600)
    check('edit sheet opens for that pipe', f"EDIT PIPE #{before['pipeNumber']}" in page.inner_text('body').upper())
    dlg = page.get_by_role('dialog')
    dlg.locator('select').nth(0).select_option('Fresh Basalt / Dolerite')
    dlg.locator('select').nth(1).select_option(index=2)
    dlg.locator('textarea').fill('Corrected: hard dolerite from 20m')
    dlg.get_by_role('button', name='NO', exact=True).click()
    # RF-219: the flow starts empty and is required. (This step used to save
    # straight away and got a strike of 0 L/min.)
    flow = dlg.get_by_label('Estimated Flow Rate (L/min)')
    static = dlg.get_by_label('Static Water Level (m)')
    alert = lambda: ' | '.join(dlg.get_by_role('alert').all_inner_texts()) if dlg.is_visible() else '(dialog closed)'
    unchanged = lambda: json.dumps(page.evaluate(LAST), sort_keys=True) == json.dumps(before, sort_keys=True)
    check('RF-219 a strike switched on starts with an empty flow, not 0, and an empty static level',
          flow.count() == 1 and flow.input_value() == '' and static.input_value() == '',
          f'{flow.input_value()!r} {static.input_value()!r}')
    dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
    check('RF-219 saving a strike without a flow is refused with a visible message',
          dlg.is_visible() and dlg.get_by_role('alert').count() >= 1 and 'flow' in alert().lower(), alert())
    check('RF-219 and nothing was written: the stored pipe is exactly as before', unchanged(),
          str(page.evaluate(LAST).get('waterStrikeDetails')))
    check('RF-217 the flow has focus and is marked aria-invalid',
          dlg.is_visible() and flow.evaluate('(el) => el === document.activeElement')
          and flow.get_attribute('aria-invalid') == 'true')
    if dlg.is_visible():
        flow.fill('-4')
        dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
        check('RF-219 a negative flow is refused too', dlg.is_visible() and unchanged(), alert())
    if dlg.is_visible():
        static.fill('12.5')
        flow.fill('')
        dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
        check('RF-219 a static level alone does not stand in for the flow', dlg.is_visible() and unchanged(), alert())
        static.fill('')
        flow.fill('85')
        check('RF-217 the mark is cleared once the flow is typed', flow.get_attribute('aria-invalid') != 'true')
    page.screenshot(path=f'{OUT}/edit-pipe-phone.png')
    if dlg.is_visible():
        dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)

    after = page.evaluate(LAST)
    check('RF-219 with a flow typed the correction is saved, and the stored record has that flow, not 0',
          after.get('waterStrike') is True and (after.get('waterStrikeDetails') or {}).get('flowRateLpm') == 85,
          str(after.get('waterStrikeDetails')))
    check('RF-219 a static level nobody typed is not stored',
          (after.get('waterStrikeDetails') or {}).get('staticWaterLevel') is None, str(after.get('waterStrikeDetails')))
    check('formation corrected', after['formation'] == 'Fresh Basalt / Dolerite', after['formation'])
    check('bit type corrected', after['bitType'] != before['bitType'], f"{before['bitType']} -> {after['bitType']}")
    check('remarks corrected', after['remarks'] == 'Corrected: hard dolerite from 20m')
    check('water strike added, at the bottom of the pipe',
          after['waterStrike'] and after['waterStrikeDetails']['depth'] == after['endDepth'], str(after.get('waterStrikeDetails')))
    check('depth, time and rate untouched', all(after[k] == before[k] for k in
          ['startDepth', 'endDepth', 'startTime', 'endTime', 'durationSeconds', 'penetrationRate', 'operator']))
    check('marked as edited', bool(after.get('editedAt')))
    check('same record, not a new one', after['id'] == before['id'] and
          page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]').filter(r => r.id === '%s').length" % before['id']) == 1)
    body = page.inner_text('body')
    check('pipe log shows the correction', 'Corrected: hard dolerite from 20m' in body and 'Edited' in body)
    check('RF-219 the pipe log shows the strike with the flow typed, never "Strike (0 L/min)"',
          'strike (85 l/min)' in body.lower() and '(0 l/min)' not in body.lower(),     # the badge is upper-cased by CSS
          str([line for line in body.splitlines() if 'l/m' in line.lower()][:4]))

    # --- RF-219: reopen it. The flow shown is the stored one; switched off and
    # on again in one sitting, the strike keeps nothing it should not.
    open_edit = lambda n: (page.get_by_role('button', name=f'Edit pipe {n}').click(), page.wait_for_timeout(600))
    open_edit(before['pipeNumber'])
    check('RF-219 reopened, the dialog shows the stored flow', flow.input_value() == '85', repr(flow.input_value()))
    static.fill('14.5')
    dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
    again = page.evaluate(LAST)
    check('a static level added later is saved next to the flow, which is kept',
          again['waterStrikeDetails'].get('flowRateLpm') == 85 and again['waterStrikeDetails'].get('staticWaterLevel') == 14.5
          and again['waterStrikeDetails'].get('depth') == again['endDepth'], str(again.get('waterStrikeDetails')))
    open_edit(before['pipeNumber'])
    static.fill('')
    dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
    again = page.evaluate(LAST)
    check('a static level cleared is removed, not kept and not stored as 0',
          again['waterStrikeDetails'].get('flowRateLpm') == 85 and again['waterStrikeDetails'].get('staticWaterLevel') is None,
          str(again.get('waterStrikeDetails')))
    open_edit(before['pipeNumber'])
    dlg.get_by_role('button', name='YES', exact=True).click()
    dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
    off = page.evaluate(LAST)
    check('a strike switched off is saved without a flow being asked for, and drops its details',
          off['waterStrike'] is False and off.get('waterStrikeDetails') is None, str(off.get('waterStrikeDetails')))

    # --- RF-219: pipes as an older version stored them. The dialog must never
    # turn "no flow recorded" into a flow of 0.
    first = page.evaluate("""([bh, n]) => JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]')
        .find(r => r.boreholeId === bh && r.pipeNumber === n && !r.deletedAt)""", [before['boreholeId'], before['pipeNumber'] - 1])
    STORE = """([id, details]) => { const all = JSON.parse(localStorage.getItem('wwdm_pipe_records'));
        const r = all.find(x => x.id === id); r.waterStrike = true;
        if (details) r.waterStrikeDetails = details; else delete r.waterStrikeDetails;
        localStorage.setItem('wwdm_pipe_records', JSON.stringify(all)); }"""
    BY_ID = "(id) => JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]').find(r => r.id === id)"

    def reopen_app():
        page.reload(wait_until='networkidle'); page.wait_for_timeout(2000)
        if 'sign in once on this phone' in page.inner_text('body').lower():
            page.get_by_role('button', name='Continue without signing in').click(); page.wait_for_timeout(2500)
        page.locator('nav button, .fixed.bottom-0 button').filter(has_text='Pipe Log').first.click(); page.wait_for_timeout(1200)

    page.evaluate(STORE, [first['id'], None])
    reopen_app()
    open_edit(first['pipeNumber'])
    check('RF-219 an older pipe stored with a strike and no details opens with the flow empty, not 0',
          dlg.is_visible() and flow.count() == 1 and flow.input_value() == '', repr(flow.input_value() if flow.count() else None))
    dlg.locator('textarea').fill('remarks only')
    dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
    stored = page.evaluate(BY_ID, first['id'])
    check('RF-219 saving it without typing a flow never writes a flow of 0',
          (stored.get('waterStrikeDetails') or {}).get('flowRateLpm') != 0, str(stored.get('waterStrikeDetails')))
    print(f"NOTE  older strike without details, saved without a flow: "
          f"{'refused: ' + alert() if dlg.is_visible() else 'saved, details=' + str(stored.get('waterStrikeDetails'))}")
    if dlg.is_visible():
        flow.fill('33')
        dlg.get_by_role('button', name='Save Changes').click(); page.wait_for_timeout(700)
        stored = page.evaluate(BY_ID, first['id'])
        check('RF-219 with a flow typed it is saved with that flow, at the bottom of the pipe',
              stored['waterStrikeDetails'].get('flowRateLpm') == 33 and stored['waterStrikeDetails'].get('depth') == stored['endDepth']
              and stored['remarks'] == 'remarks only', str(stored.get('waterStrikeDetails')))

    page.evaluate(STORE, [first['id'], {'depth': first['endDepth'], 'flowRateLpm': 0}])
    reopen_app()
    open_edit(first['pipeNumber'])
    shown = flow.input_value() if dlg.is_visible() and flow.count() else None
    check('an older pipe stored with a strike and a flow of 0 opens (no crash) with its strike on',
          dlg.is_visible() and dlg.get_by_role('button', name='YES', exact=True).count() == 1 and shown in ('', '0'), repr(shown))
    print(f'NOTE  older strike stored with flow 0: the dialog shows the flow as {shown!r}')
    if dlg.is_visible():
        dlg.get_by_role('button', name='Close').click(); page.wait_for_timeout(500)
    stored = page.evaluate(BY_ID, first['id'])
    check('closing the dialog without saving changes nothing', stored['waterStrikeDetails'] == {'depth': first['endDepth'], 'flowRateLpm': 0}
          , str(stored.get('waterStrikeDetails')))

    # --- delete now lives inside the edit sheet
    count = page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]').length")
    page.get_by_role('button', name=f"Edit pipe {before['pipeNumber']}").click(); page.wait_for_timeout(600)
    page.get_by_role('button', name='Delete this pipe').click(); _target.answer_dialog(page); page.wait_for_timeout(700)
    ids = page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_pipe_records')||'[]').map(r => r.id)")
    check('deleting from the edit sheet removes that pipe', len(ids) == count - 1 and before['id'] not in ids)
    page.screenshot(path=f'{OUT}/pipelog-phone-after.png')
    check('no JS errors', not errs, str(errs[:2]))
    b.close()
print(f'\n{sum(1 for _, ok in results if ok)}/{len(results)} passed')
sys.exit(0 if all(ok for _, ok in results) else 1)
