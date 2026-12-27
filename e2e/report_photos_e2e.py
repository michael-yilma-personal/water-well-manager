"""R-1: the office dashboard's PDF export asks whether to include the site photos.

The criteria are in docs/saas/IMPLEMENTATION_STATUS.md, "R-1 criteria
(2026-12-27)"; the numbers in the checks are theirs. The layout of the section
is in src/utils/reportsPhotos.test.ts, the fetching in
src/admin/reportPhotos.test.ts; here it is the dialog and the real loader.

No account and no data are needed, and nothing reaches the tested project:
every request to it is answered here, by `Server`. A request it does not know,
and one to any other address (but the web font's, which is only refused), is
refused and fails the run.

Needs Playwright and Pillow.   Run:  python3 e2e/report_photos_e2e.py
"""
import _target

import base64
import io
import json
import re
import sys
import time
import urllib.parse
import uuid
import zlib

from PIL import Image
from playwright.sync_api import sync_playwright

OK, BAD = '\033[92mPASS\033[0m', '\033[91mFAIL\033[0m'
results = []


def check(name, ok, detail=''):
    ok = bool(ok)
    results.append((name, ok))
    print(f'  [{OK if ok else BAD}] {name}' + (f'  ({detail})' if detail else ''), flush=True)
    return ok


def section(title):
    print(f'\n== {title} ==', flush=True)


ORG, ME, AUTHOR = (str(uuid.uuid4()) for _ in range(3))
SIGNED = 'signed-' + uuid.uuid4().hex       # in every signed link, so that a printed one is found
LINK_DIR = '/storage/v1/object/sign/drilling-photos/'
RED, GREEN, BLUE = (200, 30, 30), (30, 160, 30), (30, 30, 200)


def jpeg(width, height, colour):
    out = io.BytesIO()
    Image.new('RGB', (width, height), colour).save(out, 'JPEG', quality=80)
    return out.getvalue()


def turned():
    """As a phone held upright stores it: the pixels lie on their side, a note says how to turn them.
    Upright it is 600 x 1200, red above green."""
    picture = Image.new('RGB', (1200, 600), RED)
    picture.paste(GREEN, (600, 0, 1200, 600))
    exif = Image.Exif()
    exif[0x0112] = 6
    out = io.BytesIO()
    picture.save(out, 'JPEG', quality=80, exif=exif)
    return out.getvalue()


def token():
    part = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip('=')
    return '.'.join([part({'alg': 'none'}), part({'sub': ME, 'role': 'authenticated', 'exp': int(time.time()) + 86400}), 'x'])


TOKEN = token()


class Borehole:
    """A borehole and its events. `photos` gives what the server does with each photo:
    image bytes, 'refused', 'broken', 'network' or 'silent'."""
    def __init__(self, name, *events):
        self.id, self.name = str(uuid.uuid4()), name
        self.events, self.photos = [], {}
        for i, (title, photo, deleted) in enumerate(events):
            file = f'{uuid.uuid4()}.jpg' if photo is not None else None
            if file:
                self.photos[file] = photo
            at = f'2026-11-{i + 3:02d}T09:15:00+00:00'
            self.events.append({
                'id': str(uuid.uuid4()), 'org_id': ORG, 'borehole_id': self.id, 'type': 'Maintenance', 'title': title,
                'occurred_at': at, 'depth_at_event': 10 + i, 'duration_minutes': None, 'is_npt': False,
                'operator': 'Asha', 'details': {}, 'photo_path': file, 'created_by': AUTHOR, 'recorded_at': at,
                'deleted_at': '2026-11-20T00:00:00+00:00' if deleted else None})

    def row(self):
        at = '2026-11-01T08:00:00+00:00'
        return {'id': self.id, 'org_id': ORG, 'name': self.name, 'project': 'R-1', 'client': 'C', 'rig_name': 'Rig',
                'target_depth': 100, 'current_depth': 20, 'default_pipe_length': 4.55, 'bit_diameter': 6, 'bit_type': 'DTH',
                'gps': None, 'status': 'active', 'created_at': at, 'updated_at': at, 'created_by': AUTHOR,
                'recorded_at': at, 'received_at': at, 'modified_at': at, 'deleted_at': None}


WITH = Borehole('BH-WITH', ('Wide', jpeg(2400, 1200, RED), False), ('Plain', None, False),
                ('Removed', jpeg(400, 300, BLUE), True), ('Tall', jpeg(1500, 2000, GREEN), False),
                ('Small', jpeg(300, 200, BLUE), False))
FAILING = Borehole('BH-FAILING', ('Refused', 'refused', False), ('Network', 'network', False),
                   ('Broken', 'broken', False), ('Silent', 'silent', False), ('Good', jpeg(800, 600, GREEN), False))
WITHOUT = Borehole('BH-WITHOUT', ('Plain', None, False), ('Removed', jpeg(400, 300, BLUE), True))
EMPTY = Borehole('BH-EMPTY')
TURNED = Borehole('BH-TURNED', ('Upright', turned(), False))
BOREHOLES = [WITH, FAILING, WITHOUT, EMPTY, TURNED]


class Server:
    """Stands in for the tested project."""
    def __init__(self, app):
        self.app = app
        self.unknown, self.outside = [], []
        self.photo_requests = []      # (method, path, Authorization) of every request to the storage
        self.holding, self.held, self.silent = False, [], []
        self.holding_events, self.held_events = False, []

    def __call__(self, route):
        request = route.request
        url = request.url
        if url.startswith((self.app + '/', 'blob:', 'data:')):
            return route.continue_()
        if not url.startswith(_target.URL + '/'):
            if urllib.parse.urlsplit(url).hostname not in ('fonts.googleapis.com', 'fonts.gstatic.com'):   # the app's typeface
                self.outside.append(url)
            return route.abort()
        parts = urllib.parse.urlsplit(url)
        path, query = urllib.parse.unquote(parts.path), urllib.parse.parse_qs(parts.query)
        if request.method == 'OPTIONS':
            return self.answer(route, 200, {})
        if path.startswith('/storage/'):
            self.photo_requests.append((request.method, path, request.headers.get('authorization', '')))
            return self.storage(route, request.method, path)
        reply = self.api(request.method, path, query)
        if reply is None:
            self.unknown.append(f'{request.method} {path}?{parts.query}')
            return self.answer(route, 404, {'message': 'not known to this suite'})
        if self.holding_events and path == '/rest/v1/drilling_events' and 'borehole_id' in query:
            self.held_events.append((route, reply))
            return None
        return self.answer(route, 200, reply)

    def let_events_go(self):
        self.holding_events = False
        while self.held_events:
            route, reply = self.held_events.pop(0)
            self.answer(route, 200, reply)

    @staticmethod
    def answer(route, status, body, kind='application/json'):
        data = body if isinstance(body, bytes) else json.dumps(body)
        route.fulfill(status=status, content_type=kind, body=data, headers={
            'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'})

    @staticmethod
    def api(method, path, query):
        user = {'id': ME, 'aud': 'authenticated', 'role': 'authenticated', 'email': 'office@example.org',
                'app_metadata': {}, 'user_metadata': {}, 'created_at': '2026-01-01T00:00:00Z'}
        if (method, path) == ('POST', '/auth/v1/token'):
            return {'access_token': TOKEN, 'token_type': 'bearer', 'expires_in': 86400,
                    'expires_at': int(time.time()) + 86400, 'refresh_token': 'r', 'user': user}
        if (method, path) == ('GET', '/auth/v1/user'):
            return user
        if (method, path) == ('POST', '/rest/v1/rpc/my_organizations'):
            return [{'org_id': ORG, 'name': 'Company', 'role': 'Supervisor', 'status': 'active', 'access': 'full', 'ends_at': None}]
        if (method, path) == ('POST', '/rest/v1/rpc/is_org_super_admin'):
            return False
        if method != 'GET':
            return None                                   # every write is unknown, and fails the run
        wanted = query.get('borehole_id', [''])[0].removeprefix('eq.')
        if path == '/rest/v1/profiles':
            return []
        if path == '/rest/v1/boreholes':
            return [b.row() for b in BOREHOLES] if query.get('select') == ['*'] else []
        if path == '/rest/v1/pipe_records':
            return []
        if path == '/rest/v1/drilling_events':
            return next((b.events for b in BOREHOLES if b.id == wanted), [])
        return None

    def storage(self, route, method, path):
        file = path.rsplit('/', 1)[-1]
        thumb = file.endswith('_thumb.jpg')
        photo = next((b.photos[f] for b in BOREHOLES for f in b.photos if f == file.replace('_thumb.jpg', '.jpg')), None)
        ours = path == f'{LINK_DIR}{ORG}/{AUTHOR}/{file}'
        if method == 'POST' and path.startswith(LINK_DIR):
            if photo == 'refused' or photo is None or not ours:
                return self.answer(route, 400, {'statusCode': '404', 'error': 'not_found', 'message': 'Object not found'})
            return self.answer(route, 200, {'signedURL': path.removeprefix('/storage/v1') + f'?token={SIGNED}'})
        if method != 'GET' or not ours or photo is None:
            self.unknown.append(f'{method} {path}')
            return self.answer(route, 404, {'message': 'not known to this suite'})
        if thumb:                                          # the table's own small pictures
            return self.answer(route, 200, jpeg(64, 48, RED), 'image/jpeg')
        if photo == 'network':
            return route.abort('connectionreset')
        if photo == 'broken':
            return self.answer(route, 200, b'this is not a picture', 'image/jpeg')
        if photo == 'silent':
            self.silent.append(route)                      # never answered
            return None
        if self.holding:
            self.held.append((route, photo))
            return None
        return self.answer(route, 200, photo, 'image/jpeg')

    def release(self, count=None):
        """Answer held photos, the oldest first. One whose request was cancelled is gone already."""
        for _ in range(len(self.held) if count is None else count):
            route, photo = self.held.pop(0)
            try:
                self.answer(route, 200, photo, 'image/jpeg')
            except Exception:  # noqa: BLE001
                pass

    def hang_up(self):
        """At the end: the requests never answered, so that the browser can close."""
        for route in self.silent:
            try:
                route.abort()
            except Exception:  # noqa: BLE001
                pass

    def let_go(self):
        self.holding = False
        self.release()


class Pdf:
    """The words of a PDF, and its photos in the order they are drawn: (width, height, colour)."""
    def __init__(self, path):
        with open(path, 'rb') as f:
            self.raw = f.read()
        objects = {int(m[1]): m[2] for m in re.finditer(rb'(?:^|\n)(\d+) 0 obj\s(.*?)\nendobj', self.raw, re.S)}
        streams = {}
        for number, body in objects.items():
            m = re.search(rb'stream\r?\n(.*)\r?\nendstream', body, re.S)
            if m:
                streams[number] = zlib.decompress(m[1]) if b'/FlateDecode' in body.split(b'stream')[0] else m[1]
        pages = [int(m[1]) for m in re.finditer(rb'/Contents (\d+) 0 R', self.raw)]
        drawn = b'\n'.join(streams[n] for n in pages)
        self.text = ' '.join(re.sub(r'\\(.)', r'\1', s.decode('latin-1'))
                             for s in re.findall(rb'\(((?:\\.|[^\\()])*)\)\s*Tj', drawn, re.S))
        named = {m[1]: int(m[2]) for m in re.finditer(rb'/(I\d+) (\d+) 0 R', self.raw)}
        self.photos, self.filters, self.pictures = [], [], []
        for name in re.findall(rb'/(I\d+) Do', drawn):
            self.filters.append(b'/DCTDecode' in objects[named[name]])
            picture = Image.open(io.BytesIO(streams[named[name]])).convert('RGB')
            self.pictures.append(picture)
            self.photos.append((*picture.size, picture.getpixel((picture.width // 2, picture.height // 2))))


def like(colour, wanted):
    return all(abs(a - b) < 25 for a, b in zip(colour, wanted))


def slow_download(context, app, errors, until, silent):
    """A download that arrives in pieces, 15 seconds apart; a `silent` one stops after the first.
    The page's clock is moved by hand, and the pieces come from a stand-in for `fetch`, because a
    request answered by `Server` is answered whole. One export for each page: the dialog's fade
    does not come to its end on a clock that was moved."""
    page = context.new_page()
    downloads = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('download', lambda d: downloads.append(d))
    page.goto(app + '/admin.html', wait_until='networkidle')
    page.get_by_text(TURNED.name, exact=True).first.click()
    page.get_by_role('cell', name='Upright', exact=True).first.wait_for()
    page.evaluate('''() => {
      const real = window.fetch;
      window.fetch = (input, init) => {
        const url = String(input?.url ?? input);
        if (!url.includes('/object/sign/') || !url.includes('token=') || url.includes('_thumb')) return real(input, init);
        const body = new ReadableStream({ start(c) { window.__photo = c; } });
        return Promise.resolve(new Response(body, { headers: { 'content-type': 'image/jpeg' } }));
      };
    }''')
    data = list(TURNED.photos.values())[0]
    size = len(data) // 4 + 1
    pieces = [list(data[i:i + size]) for i in range(0, len(data), size)]
    dialog = page.get_by_role('dialog', name='Export PDF', exact=True)
    notice = page.get_by_role('alertdialog')

    def forward(seconds):
        page.clock.fast_forward(seconds * 1000)
        page.wait_for_timeout(150)

    def send(piece):
        page.evaluate('p => window.__photo.enqueue(new Uint8Array(p))', piece)
        page.wait_for_timeout(150)

    page.get_by_role('button', name='PDF', exact=True).click()
    dialog.get_by_role('button', name='Export', exact=True).click()
    if not check('(g): (a photo is being downloaded)', until(lambda: page.evaluate('() => !!window.__photo'))):
        return page.close()
    if silent:
        forward(15)
        send(pieces[0])
        forward(15)
        check('(g): 15 seconds after its last piece a photo is still waited for', not downloads and notice.count() == 0)
        forward(6)
        check('(g): 21 seconds after it, it is given up and the report is saved',
              until(lambda: len(downloads) == 1) and 'Photo not available' in Pdf(downloads[0].path()).text)
        check('(h): the notice says 1 of 1', until(lambda: notice.count() == 1) and '1 of 1 photos' in notice.inner_text())
    else:
        for piece in pieces:
            forward(15)
            send(piece)
        check('(g): nothing is given up or saved while pieces arrive, a minute on', not downloads and notice.count() == 0)
        page.evaluate('() => window.__photo.close()')
        pdf = Pdf(downloads[0].path()) if until(lambda: len(downloads) == 1) else None
        check('(g): the slow photo is in the report', pdf and len(pdf.photos) == 1 and 'not available' not in pdf.text)
    page.close()


def run(browser):
    app = _target.start_app()
    server = Server(app)
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True, service_workers='block')
    context.route('**/*', server)
    page = context.new_page()
    errors, downloads = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('download', lambda d: downloads.append(d))

    dialog = page.get_by_role('dialog', name='Export PDF', exact=True)
    box = dialog.get_by_role('checkbox')
    button = lambda name: dialog.get_by_role('button', name=name, exact=True)
    pdf_button = page.get_by_role('button', name='PDF', exact=True)
    photo_calls = lambda: len(server.photo_requests)

    def until(condition, seconds=10):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if condition():
                return True
            page.wait_for_timeout(50)
        return bool(condition())

    def open_borehole(b):
        back = page.get_by_role('button', name='All boreholes')
        if back.count():
            back.click()
        page.get_by_text(b.name, exact=True).first.click()
        page.get_by_role('heading', name=b.name, exact=True).wait_for()
        for e in b.events:
            page.get_by_role('cell', name=e['title'], exact=True).first.wait_for()
        # The table's own small pictures are asked for now, not during an export.
        until(lambda: page.get_by_text('loading…').count() == 0)
        page.wait_for_load_state('networkidle')

    def ask():
        """Press PDF and wait for the question. Whether the dialog closes by itself after an
        export is not in the criteria, so one still open is left through Cancel first."""
        if dialog.count() and not closed():
            button('Cancel').click()
            closed()
        pdf_button.click()
        dialog.wait_for(state='visible', timeout=10000)

    notice = page.get_by_role('alertdialog')

    def closed():
        return until(lambda: dialog.count() == 0, 5)

    def quiet(before, wait=1500):
        """No file was saved since `before`. There is no event for 'nothing happened', hence the wait."""
        page.wait_for_timeout(wait)
        return len(downloads) == before

    def saved(action, seconds=30):
        """The one file `action` leads to."""
        before = len(downloads)
        action()
        if not until(lambda: len(downloads) > before, seconds):
            return None
        page.wait_for_timeout(500)
        return Pdf(downloads[before].path()) if len(downloads) == before + 1 else None

    page.goto(app + '/admin.html', wait_until='networkidle')
    page.get_by_label('Email').fill('office@example.org')
    page.get_by_label('Password').fill(uuid.uuid4().hex)
    page.get_by_role('button', name='Sign in', exact=True).click()
    page.get_by_text(WITH.name, exact=True).first.wait_for()

    section('Criterion 2: no photos, no question')
    for b, what in ((WITHOUT, 'whose only photo is on a deleted event'), (EMPTY, 'with no events')):
        open_borehole(b)
        pdf = saved(pdf_button.click)
        check(f'2: a borehole {what} gives the PDF at once', pdf and 'BOREHOLE COMPLETION REPORT' in pdf.text)
        check('2: without a dialog, a photo section or a photo', dialog.count() == 0 and pdf and 'Site Photos' not in pdf.text and not pdf.photos)

    open_borehole(WITH)
    before = len(downloads)
    page.get_by_role('button', name='Excel', exact=True).click()
    check('2: Excel never asks, also on a borehole with photos',
          until(lambda: len(downloads) == before + 1, 30) and downloads[-1].suggested_filename.endswith('.xlsx') and dialog.count() == 0)

    section('Clarified (e): PDF waits for the records')
    page.get_by_role('button', name='All boreholes').click()
    server.holding_events = True
    page.get_by_text(WITH.name, exact=True).first.click()
    check('(e): (the events are being asked for)', until(lambda: server.held_events))
    check('(e): PDF is disabled until they are here', pdf_button.is_disabled())
    server.let_events_go()
    check('(e): and enabled then', until(pdf_button.is_enabled))
    open_borehole(WITH)

    section('Criterion 1: the question')
    before, calls = len(downloads), photo_calls()
    ask()
    check('1: PDF opens the dialog "Export PDF" with "Include site photos (3)": live events with a photo only',
          dialog.get_by_role('checkbox', name='Include site photos (3)', exact=True).count() == 1, dialog.inner_text().replace('\n', ' | '))
    check('1: ticked, with Cancel and Export', box.is_checked() and button('Cancel').is_enabled() and button('Export').is_enabled())
    check('1: nothing is saved or asked for before the answer', quiet(before) and photo_calls() == calls)
    ways = {'Cancel': lambda: button('Cancel').click(), 'Escape': lambda: page.keyboard.press('Escape'),
            'the scrim': lambda: page.mouse.click(8, 8)}
    for name, leave in ways.items():
        if not dialog.count():
            ask()
        check(f'1: the box is ticked when the dialog opens (before {name})', box.is_checked())
        box.uncheck()                                      # must not be remembered
        leave()
        check(f'1: {name} closes the dialog and exports nothing', closed() and quiet(before, 800) and photo_calls() == calls)

    # A closed dialog fades out, and its checkbox can still be clicked meanwhile.
    ask()
    dialog.evaluate('''async d => {
      const box = d.querySelector('input[type=checkbox]');
      [...d.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel').click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      if (box.isConnected) box.click();
    }''')
    closed()
    ask()
    check('1: a click on the box while the dialog fades out is not remembered', box.is_checked())
    if not box.is_checked():                               # so that the checks below start as they should
        button('Cancel').click()
        closed()
        ask()
    button('Cancel').click()
    closed()

    section('Criterion 3: unticked')
    ask()
    check('1: the box is ticked again after it was left unticked', box.is_checked())
    calls = photo_calls()
    box.uncheck()
    pdf = saved(button('Export').click)
    check('3: unticked, the PDF has no photo section, number or photo',
          pdf and 'Events & Downtime' in pdf.text and not re.search(r'Site Photos|Photo \d|not available', pdf.text) and not pdf.photos)
    check('3: and no photo was asked for', photo_calls() == calls, f'{photo_calls() - calls} request(s)')

    section('Criteria 4, 6, 8, 10: ticked')
    ask()
    check('1: the box is ticked after an export without photos', box.is_checked())
    calls = photo_calls()
    pdf = saved(button('Export').click)
    asked = server.photo_requests[calls:]
    check('(b): the dialog closes by itself after the export', closed())
    page.wait_for_timeout(500)                             # nothing is to appear, hence the wait
    check('(h): no notice when every photo is in the report', notice.count() == 0)
    if check('4: ticked, one PDF is saved with the section', pdf and '5. Site Photos' in pdf.text):
        check('4: with the three photos in the order of the events, whole',
              len(pdf.photos) == 3 and all(like(p[2], c) for p, c in zip(pdf.photos, (RED, GREEN, BLUE))), str(pdf.photos))
        sizes = [p[:2] for p in pdf.photos]
        check('8: the large ones are reduced to at most 1000 px, in proportion, and are not the table\'s small pictures',
              len(sizes) == 3 and all(64 < max(s) <= 1000 for s in sizes)
              and abs(sizes[0][0] / sizes[0][1] - 2) < 0.02 and abs(sizes[1][0] / sizes[1][1] - 0.75) < 0.02, str(sizes))
        check('8: the small one is not enlarged', len(sizes) == 3 and sizes[2] == (300, 200), str(sizes))
        check('8: all as JPEG', pdf.filters and all(pdf.filters))
        check('6: each number is in the table and over a caption', all(len(re.findall(rf'Photo {n}\b', pdf.text)) == 2 for n in (1, 2, 3)))
        check('10: no signed link is in the file', SIGNED.encode() not in pdf.raw and SIGNED not in pdf.text and '/object/sign' not in pdf.text)
    check('10: photos were asked for by signed link only, as the signed-in person, in the active company',
          asked and all(path.startswith(f'{LINK_DIR}{ORG}/') for _, path, _ in asked)
          and all(auth == f'Bearer {TOKEN}' for method, _, auth in asked if method == 'POST'), f'{len(asked)} request(s)')

    section('Criterion 9: while it works')
    server.holding = True
    ask()
    before = len(downloads)
    button('Export').dblclick()
    check('9: (the photos are being asked for)', until(lambda: len(server.held) == 3), f'{len(server.held)} held')
    page.wait_for_timeout(300)
    live = dialog.locator('button:enabled', has_text=re.compile('export', re.I))
    check('9: Export cannot be pressed again', dialog.count() == 1 and live.count() == 0)
    state = lambda: dialog.evaluate(
        "d => d.innerText + [...d.querySelectorAll('[role=progressbar], progress')].map(p => p.outerHTML).join()") if dialog.count() else ''
    first = state()
    if server.held:
        server.release(1)
    check('9: the dialog shows progress: it changes when one photo has arrived',
          first and until(lambda: state() not in ('', first), 5), first.replace('\n', ' | ')[:120])
    check('9: nothing is saved until all have', quiet(before, 500))
    server.let_go()
    check('9: then one file is, although Export was pressed twice',
          until(lambda: len(downloads) == before + 1) and quiet(before + 1) and len(Pdf(downloads[-1].path()).photos) == 3)

    back = page.get_by_role('button', name='All boreholes', include_hidden=True)
    leaving = {'Cancel': ways['Cancel'], 'Escape': ways['Escape'],
               # The dialog covers the button; keyboard and assistive technology still reach it.
               'leaving the borehole': lambda: back.evaluate('b => b.click()')}
    for name, leave in leaving.items():
        server.holding = True
        before = len(downloads)
        ask()
        button('Export').click()
        loading = until(lambda: len(server.held) == 3)
        leave()
        gone = closed()
        server.let_go()
        check(f'9: {name} while photos load closes the dialog and saves no file', loading and gone and quiet(before))
        if name == 'leaving the borehole':
            check('9: and the list is shown', page.get_by_text(WITHOUT.name, exact=True).count() > 0)
        else:
            check(f'9: after {name} the borehole is still open', page.get_by_role('heading', name=WITH.name, exact=True).count() == 1)
    open_borehole(WITH)
    ask()
    pdf = saved(button('Export').click)
    check('9: a new export after a cancelled one is complete', pdf and len(pdf.photos) == 3)
    if not closed():
        button('Cancel').click()

    section('Clarified (b): an export that fails')
    ask()
    page.evaluate('''() => {
      const real = URL.createObjectURL;
      window.__mend = () => { URL.createObjectURL = real; };
      URL.createObjectURL = (b) => { if (b.type === 'application/pdf') throw new Error('no room'); return real.call(URL, b); };
    }''')
    before = len(downloads)
    button('Export').click()
    message = _target.answer_dialog(page)
    page.evaluate('window.__mend()')
    check('(b): the failure is said, and no file is saved', 'could not be made' in message and quiet(before, 500), message)
    check('(b): the dialog is still open and can be used again',
          dialog.count() == 1 and until(button('Export').is_enabled) and box.is_enabled() and box.is_checked())
    pdf = saved(button('Export').click)
    check('(b): and the next try gives the whole report', pdf and len(pdf.photos) == 3 and closed())

    section('Criterion 9: a cancelled export and the next question')
    server.holding = True
    ask()
    before = len(downloads)
    button('Export').click()
    until(lambda: len(server.held) == 3)
    button('Cancel').click()
    closed()
    ask()
    server.let_go()
    check('9: the cancelled export neither saves a file nor touches the new dialog',
          quiet(before) and dialog.count() == 1 and box.is_checked() and button('Export').is_enabled())
    button('Cancel').click()
    closed()

    section('Clarified (d): upright')
    open_borehole(TURNED)
    ask()
    pdf = saved(button('Export').click)
    if check('(d): a photo stored on its side is upright and reduced', pdf and [p[:2] for p in pdf.photos] == [(500, 1000)],
             str(pdf and pdf.photos)):
        top, bottom = (pdf.pictures[0].getpixel((250, y)) for y in (100, 900))
        check('(d): and the right way up', like(top, RED) and like(bottom, GREEN), f'{top} above {bottom}')

    section('Criterion 7: photos that cannot be had')
    open_borehole(FAILING)
    ask()
    check('1: the number counts every photo, also those that will fail',
          dialog.get_by_role('checkbox', name='Include site photos (5)', exact=True).count() == 1)
    # The silent one is given up 20 seconds after its link.
    pdf = saved(button('Export').click, 90)
    if check('7: refused, unreachable, unreadable and silent photos do not stop the report', pdf):
        check('7: each says "Photo not available", and the good one is there',
              pdf.text.count('Photo not available') == 4 and len(pdf.photos) == 1 and like(pdf.photos[0][2], GREEN),
              f'{pdf.text.count("Photo not available")} not available, {pdf.photos}')
        check('7: all five keep their number, in the table and in the caption',
              all(len(re.findall(rf'Photo {n}\b', pdf.text)) == 2 for n in range(1, 6)))

    told = until(lambda: notice.count() == 1)
    check('(h): a notice follows, and the export dialog is closed by then', told and closed() and notice.count() == 1)
    if told:
        message = _target.answer_dialog(page)
        check('(h): it says how many of how many, and one sentence on why',
              re.fullmatch(r'The PDF was saved, but 4 of 5 photos were not available\.\s+[A-Z][^.!?]+\.', message), message)
        check('(h): and is said once', quiet(len(downloads), 500) and notice.count() == 0 and dialog.count() == 0)
    before = len(downloads)
    ask()
    box.uncheck()
    pdf = saved(button('Export').click)
    page.wait_for_timeout(500)
    check('(h): no notice for a report without photos', pdf and closed() and notice.count() == 0)

    server.hang_up()

    section('Clarified (g): a slow download')
    context.clock.install()
    for silent in (False, True):
        slow_download(context, app, errors, until, silent)

    section('Nothing else happened')
    check('10: the page made no request that this suite does not know (no write among them)', not server.unknown, '; '.join(server.unknown[:3]))
    check('no request left for another address', not server.outside, '; '.join(server.outside[:3]))
    check('no script error', not errors, '; '.join(errors[:2]))


with sync_playwright() as p:
    chromium = p.chromium.launch()
    try:
        run(chromium)
    except Exception as error:  # noqa: BLE001
        check('the run came to its end', False, f'{type(error).__name__}: {str(error)[:300]}')
    finally:
        chromium.close()

failed = [name for name, ok in results if not ok]
print(f'\n{len(results) - len(failed)}/{len(results)} passed')
for name in failed:
    print(f'  FAILED: {name}')
sys.exit(1 if failed else 0)
