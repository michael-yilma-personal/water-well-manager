"""The journey a brand-new crew actually takes: link, create, log, sync."""
import _target
import json, urllib.request, sys
import _cleanup
import _forms
from playwright.sync_api import sync_playwright
OUT=_target.OUT
URL=_target.URL; KEY=_target.KEY
results=[]
def check(n, ok, d=''):
    results.append((n,ok)); print(f'{"PASS" if ok else "FAIL"}  {n}'+(f'   -- {d}' if d else ''))
def sign_in(email):
    r=urllib.request.Request(f'{URL}/auth/v1/token?grant_type=password',method='POST')
    r.add_header('apikey',KEY); r.add_header('Content-Type','application/json')
    with urllib.request.urlopen(r, json.dumps({'email':email,'password':_target.PASSWORD}).encode()) as x:
        return json.loads(x.read().decode())['access_token']
def api(p, t):
    q=urllib.request.Request(URL+p); q.add_header('apikey',KEY); q.add_header('Authorization',f'Bearer {t}')
    return json.loads(urllib.request.urlopen(q).read().decode())

tok=sign_in(_target.DRILLER2)
before={b['id'] for b in api('/rest/v1/boreholes?select=id', tok)}
run_before=_cleanup.borehole_ids(tok, 'BH-NEWCREW-01')

try:
    with sync_playwright() as p:
        b=p.chromium.launch(); ctx=b.new_context(viewport={'width':411,'height':900}, is_mobile=True)
        page=ctx.new_page(); errs=[]
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(_target.start_app(), wait_until='networkidle'); page.wait_for_timeout(2000)
        page.fill('input[type="email"]',_target.DRILLER2)
        page.fill('input[type="password"]',_target.PASSWORD)
        page.get_by_role('button', name='Sign in', exact=True).click(); page.wait_for_timeout(6000)
        check('new crew sees an empty-state prompt, not a crash',
              'No borehole on this phone yet' in page.inner_text('body'))

        page.get_by_role('button', name='Create a borehole').click(); page.wait_for_timeout(2000)
        check('create-borehole modal opens', page.locator('.fixed.inset-0').count() > 0)
        inputs = page.locator('.fixed.inset-0 input[type="text"]')
        n = inputs.count()
        for i in range(min(n, 4)):
            inputs.nth(i).fill(['BH-NEWCREW-01','Newcrew Project','Newcrew Client','Rig #1'][i] if i < 4 else 'x')
        # The measurements start empty and are required (RF-206): type them.
        _forms.fill_new_borehole(page, rig=None)
        page.screenshot(path=f'{OUT}/newcrew-form.png')
        btn=[t for t in ['Create borehole','SAVE','CREATE'] if page.get_by_text(t).count()]
        if btn: page.get_by_text(btn[0]).first.click()
        page.wait_for_timeout(3000)
        check('rig UI appears after creating the first borehole',
              'CURRENT DEPTH' in page.inner_text('body'), page.inner_text('body')[:70].replace('\n',' | '))

        page.get_by_text('START PIPE', exact=True).click(); page.wait_for_timeout(900)
        page.get_by_text('END PIPE', exact=True).click(); page.wait_for_timeout(1100)
        _forms.fill_end_pipe(page)
        page.get_by_text('SAVE PIPE RECORD').click(); page.wait_for_timeout(2000)

        drained=False
        for _ in range(30):
            page.wait_for_timeout(1200)
            if page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_outbox')||'[]').length")==0:
                drained=True; break
        check('first records sync', drained,
              str(page.evaluate("() => JSON.parse(localStorage.getItem('wwdm_outbox')||'[]').map(o=>o.entity+':'+(o.lastError||''))")))
        after=api('/rest/v1/boreholes?select=id,name', tok)
        new=[x for x in after if x['id'] not in before]
        check('the new borehole reached the database', len(new)>=1, str([x['name'] for x in new]))
        check('no JS errors', not errs, str(errs[:2]))
        page.screenshot(path=f'{OUT}/newcrew-done.png')
        b.close()
finally:
    left=_cleanup.remove_new_boreholes(tok, 'BH-NEWCREW-01', run_before)
    check("this run's boreholes and records are removed", left==[], str(left))
print(f'\n{sum(1 for _,ok in results if ok)}/{len(results)} passed')
sys.exit(0 if all(ok for _,ok in results) else 1)
