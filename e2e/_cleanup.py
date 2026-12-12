"""Remove what a suite created on the test project, so the next run starts clean (RF-192, RF-194, RF-199).

Scoped to boreholes with the run's own name that were not there before the run,
and soft-deleted (`deleted_at`) like every other suite's cleanup.
"""
import _target
import json
import urllib.request
from datetime import datetime, timezone


def _call(method, path, tok, body=None):
    r = urllib.request.Request(_target.URL + path, method=method,
                               data=json.dumps(body).encode() if body is not None else None)
    r.add_header('apikey', _target.KEY); r.add_header('Authorization', f'Bearer {tok}')
    r.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(r) as x:
        raw = x.read().decode()
    return json.loads(raw) if raw else None


def token(email):
    r = urllib.request.Request(f'{_target.URL}/auth/v1/token?grant_type=password', method='POST',
                               data=json.dumps({'email': email, 'password': _target.PASSWORD}).encode())
    r.add_header('apikey', _target.KEY); r.add_header('Content-Type', 'application/json')
    with urllib.request.urlopen(r) as x:
        return json.loads(x.read().decode())['access_token']


def borehole_ids(tok, name):
    return {b['id'] for b in _call('GET', f'/rest/v1/boreholes?select=id&name=eq.{name}', tok)}


def remove_new_boreholes(tok, name, before):
    """Soft-delete the boreholes named `name` not in `before`, and every row on them.

    Returns what is still live afterwards (empty when the cleanup worked)."""
    ids = sorted(borehole_ids(tok, name) - set(before))
    if not ids:
        return []
    inl = f"in.({','.join(ids)})"
    stamp = {'deleted_at': datetime.now(timezone.utc).isoformat()}
    for path in (f'pipe_records?borehole_id={inl}', f'drilling_events?borehole_id={inl}',
                 f'shift_logs?borehole_id={inl}', f'boreholes?id={inl}'):
        _call('PATCH', f'/rest/v1/{path}&deleted_at=is.null', tok, stamp)
    return (_call('GET', f'/rest/v1/boreholes?select=id&deleted_at=is.null&id={inl}', tok)
            + _call('GET', f'/rest/v1/pipe_records?select=id&deleted_at=is.null&borehole_id={inl}', tok))
