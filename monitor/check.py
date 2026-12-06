"""Epil_master monitoring from a host outside the VPS."""
import json
import os
import re
import tempfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

SITE = 'https://152.228.121.198'
STATE_DIR = Path.home() / '.config' / 'epil-master'
CHECKS = ('site', 'admin', 'mail_probe', 'smtp', 'queue')


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(url, *, token=None, timeout=8):
    headers = {'Cache-Control': 'no-cache', 'User-Agent': 'Epil_master health check'}
    if token is not None:
        headers['Authorization'] = f'Bearer {token}'
    request = Request(url, headers=headers)
    opener = build_opener(NoRedirect())
    try:
        with opener.open(request, timeout=timeout) as response:
            return response.status, response.read(4096)
    except HTTPError as error:
        with error:
            return error.code, error.read(4096)
    except (URLError, OSError):
        return 0, b''


def observe(token):
    results = {}
    for key, path in (('site', '/'), ('admin', '/admin')):
        status, body = fetch(SITE + path)
        results[key] = status == 200 and b'Epil_master' in body and b'<html' in body

    status, body = fetch(SITE + '/healthz/mail', token=token, timeout=35)
    result = {}
    if status in (200, 503):
        try:
            result = json.loads(body)
        except (ValueError, UnicodeError):
            pass
    valid = (
        isinstance(result, dict)
        and result.get('smtp') in ('ok', 'unavailable')
        and result.get('queue') in ('ok', 'delayed', 'unavailable')
        and (status == 200) == (result['smtp'] == result['queue'] == 'ok')
    )
    results['mail_probe'] = valid if results['site'] or status in (401, 403, 404) else None
    results['smtp'] = result['smtp'] == 'ok' if valid else None
    results['queue'] = result['queue'] == 'ok' if valid else None
    return results


def advance(previous, results):
    changes, updated = [], {}
    for key in CHECKS:
        old = previous.get(key, {})
        incident = old.get('incident', False)
        result = results[key]
        consecutive = old.get('failures', 0) + 1 if result is False else 0
        if result is True and incident:
            changes.append({'check': key, 'status': 'recovered'})
            incident = False
        elif consecutive >= 2 and not incident:
            changes.append({'check': key, 'status': 'failed'})
            incident = True
        updated[key] = {'failures': min(consecutive, 2), 'incident': incident}
    return updated, changes


def main():
    token = (STATE_DIR / 'monitor-token').read_text().strip()
    if not re.fullmatch('[a-f0-9]{64}', token):
        raise SystemExit('Monitoring credential missing or invalid')
    state_file = STATE_DIR / 'monitor-state.json'
    previous = json.loads(state_file.read_text()) if state_file.exists() else {}
    results = observe(token)
    updated, changes = advance(previous, results)
    with tempfile.NamedTemporaryFile(mode='w', dir=STATE_DIR, delete=False) as temp:
        json.dump(updated, temp)
    os.replace(temp.name, state_file)
    print(json.dumps({'observations': results, 'changes': changes}))


if __name__ == '__main__':
    main()
