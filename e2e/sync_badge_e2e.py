"""The sync badge must never claim work is safe when it is not.

The pending count used to refresh only after a drain or a manual tap, never
when a record was saved, so the header sat on a green "Cloud Synced" (now "Uploaded") while
records were queued and unsent - the one reassurance a driller must not be
given falsely. Parked work (given up on) leaves the queue depth too, which
once flipped the badge to green over a record still on the phone.
"""
import _target
import re
import sys

import _cleanup
import _forms

from playwright.sync_api import sync_playwright

OUT = _target.OUT
# The claim that work is safe: "uploaded", unless it is "not uploaded".
CLAIM = re.compile(r'(?<!not )uploaded', re.I)

BADGE = """() => {
  const b = [...document.querySelectorAll('button')]
    .find(x => /waiting|uploading|uploaded/i.test(x.innerText) || /uploaded/i.test(x.title || ''));
  if (!b) return null;
  return { text: b.innerText.trim(), disabled: b.disabled, cls: b.className };
}"""
QUEUE = "() => JSON.parse(localStorage.getItem('wwdm_outbox') || '[]').length"
# One record the server refused for good: retries exhausted, given up on.
PARK = """() => localStorage.setItem('wwdm_outbox', JSON.stringify([{
  id: 'op-parked-1', op: 'upsert', entity: 'pipeRecord', entityId: '33333333-3333-4333-8333-333333333333',
  payload: { id: '33333333-3333-4333-8333-333333333333', pipeNumber: 2 }, attempts: 8,
  lastError: 'upsert pipe_records: insufficient_privilege', enqueuedAt: new Date().toISOString(),
  nextAttemptAt: 0, parked: true }]))"""

results = []
def check(name, ok, detail=''):
    results.append((name, ok))
    print(f'{"PASS" if ok else "FAIL"}  {name}' + (f'   -- {detail}' if detail else ''))

tok = _cleanup.token(_target.DRILLER2)
before_bh = _cleanup.borehole_ids(tok, 'BH-BADGE')

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, label in ((1280, 'desktop'), (400, 'phone')):
            ctx = browser.new_context(viewport={'width': width, 'height': 860}, is_mobile=(width < 600))
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(_target.start_app(), wait_until='networkidle')
            page.wait_for_timeout(2000)
            # Link properly: an unlinked device has no account to attribute records
            # to, so it cannot drain and the round trip could never complete.
            if 'sign in once on this phone' in page.inner_text('body').lower():
                page.fill('input[type="email"]', _target.DRILLER2)
                page.fill('input[type="password"]', _target.PASSWORD)
                page.get_by_role('button', name='Sign in', exact=True).click()
                page.wait_for_timeout(7000)

            # Linking clears the sample job, so give it a real borehole to log on.
            if 'No borehole on this phone yet' in page.inner_text('body'):
                page.evaluate("""() => {
                  const bh = { id: crypto.randomUUID(), name:'BH-BADGE', project:'Badge', client:'C',
                    rigName:'Rig #1', targetDepth:100, currentDepth:0, defaultPipeLength:4.55,
                    bitDiameter:8.5, bitType:'DTH', gpsCoordinates:{lat:0,lng:0}, status:'active',
                    createdAt:new Date().toISOString(), updatedAt:new Date().toISOString(),
                    engineHoursStart:0, compressorHoursStart:0, currentEngineHours:0,
                    currentCompressorHours:0 };
                  const l = JSON.parse(localStorage.getItem('wwdm_boreholes')||'[]'); l.unshift(bh);
                  localStorage.setItem('wwdm_boreholes', JSON.stringify(l));
                  localStorage.setItem('wwdm_active_borehole_id', bh.id);
                }""")
                page.reload(wait_until='networkidle')
                page.wait_for_timeout(3500)
                for _ in range(20):
                    page.wait_for_timeout(1200)
                    if page.evaluate(QUEUE) == 0:
                        break

            print(f'--- {label} ({width}px) ---')
            idle = page.evaluate(BADGE)
            check(f'[{label}] idle badge is worded, not a bare icon', bool(idle and idle['text']), str(idle))
            check(f'[{label}] idle badge is not clickable', idle['disabled'] is True, str(idle))

            # queue work with no connection
            ctx.set_offline(True)
            page.get_by_text('START PIPE', exact=True).click(); page.wait_for_timeout(700)
            page.get_by_text('END PIPE', exact=True).click(); page.wait_for_timeout(900)
            _forms.fill_end_pipe(page)
            page.get_by_text('SAVE PIPE RECORD').click(); page.wait_for_timeout(2500)

            queued = page.evaluate(QUEUE)
            pending = page.evaluate(BADGE)
            check(f'[{label}] work is genuinely queued', queued > 0, f'{queued} operation(s)')
            check(f'[{label}] badge stops claiming everything is uploaded',
                  not CLAIM.search(pending['text']), str(pending))
            check(f'[{label}] badge shows the outstanding count',
                  str(queued) in pending['text'], f"queue={queued} badge={pending['text']!r}")
            # RF-208: without a connection the count is "N waiting (offline)" (online it is "N waiting to upload":
            # tester_findings_e2e.py).
            check(f'[{label}] offline, the badge reads "N waiting (offline)"',
                  pending['text'] == f'{queued} waiting (offline)', repr(pending['text']))
            check(f'[{label}] badge becomes clickable so it can be retried',
                  pending['disabled'] is False, str(pending))
            page.screenshot(path=f'{OUT}/badge-{label}.png', clip={'x': 0, 'y': 0, 'width': width, 'height': 110})

            # reconnect and let it drain
            ctx.set_offline(False)
            drained = False
            for _ in range(40):
                page.wait_for_timeout(1500)
                if page.evaluate(QUEUE) == 0:
                    drained = True
                    break
            settled = page.evaluate(BADGE)
            check(f'[{label}] queue drains once back online', drained, str(page.evaluate(QUEUE)))
            check(f'[{label}] badge returns to Uploaded afterwards',
                  settled['text'] == 'Uploaded' and settled['disabled'] is True, str(settled))

            # Parked work (given up on) leaves depth(); the badge must stay loud over it.
            page.evaluate(PARK)
            page.reload(wait_until='networkidle')
            page.wait_for_timeout(3000)
            b = page.evaluate(BADGE)
            check(f'[{label}] parked: badge renders', b is not None, str(b))
            if b:
                check(f'[{label}] parked: does NOT claim uploaded', not CLAIM.search(b['text']), repr(b['text']))
                check(f'[{label}] parked: names the unsent record', '1' in b['text'], repr(b['text']))
                check(f'[{label}] parked: reads as failure, not mere offline', 'not uploaded' in b['text'].lower(), repr(b['text']))
                check(f'[{label}] parked: is clickable so it can be retried', b['disabled'] is False, str(b['disabled']))
                check(f'[{label}] parked: is styled as an alert (red)', 'red' in b['cls'], b['cls'][:90])
            page.screenshot(path=f'{OUT}/parked-{label}.png', clip={'x': 0, 'y': 0, 'width': width, 'height': 110})
            check(f'[{label}] no JS errors', not errs, str(errs[:2]))
            ctx.close()
        browser.close()
finally:
    left = _cleanup.remove_new_boreholes(tok, 'BH-BADGE', before_bh)
    check("this run's boreholes and records are removed", left == [], str(left))

print(f'\n{sum(1 for _, ok in results if ok)}/{len(results)} passed')
sys.exit(0 if all(ok for _, ok in results) else 1)
