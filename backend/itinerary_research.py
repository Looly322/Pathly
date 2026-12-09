"""Bounded destination discovery. Results are untrusted excerpts, not opening-hour facts."""
import json
import os
import re
import time
from datetime import datetime, timezone
from threading import BoundedSemaphore, Lock
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from deepseek_itinerary import configured

_slots = BoundedSemaphore(2)
_cache_lock = Lock()
_cache = {}


def research(payload, send=urlopen):
    if os.getenv('PATHLY_DEEPSEEK_RESEARCH', '').strip() != '1':
        return {'status': 'disabled', 'sources': []}
    if not configured():
        return {'status': 'key_missing', 'sources': []}
    city = payload.get('city') if isinstance(payload, dict) else None
    if not isinstance(city, str) or not re.fullmatch(r"[\w .’'()\-]{1,60}", city.strip()):
        return {'status': 'invalid_city', 'sources': []}
    month = payload.get('month', '')
    month = month if isinstance(month, str) and re.fullmatch(r'20\d\d-(?:0[1-9]|1[0-2])', month) else ''
    key = (city.strip().casefold(), month)
    with _cache_lock:
        cached = _cache.get(key)
        if cached and time.monotonic() - cached[0] < 86400:
            return cached[1]
    if not _slots.acquire(blocking=False):
        return {'status': 'busy', 'sources': []}

    deadline = time.monotonic() + 14
    def request(kind, body):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError()
        req = Request('https://api.deepseek.com/v1/tools/' + kind,
                      data=json.dumps(body).encode(),
                      headers={'Authorization': 'Bearer ' + os.environ['DEEPSEEK_API_KEY'].strip(),
                               'Content-Type': 'application/json'})
        with send(req, timeout=min(4, remaining)) as response:
            return json.loads(response.read(2_000_000))

    sources = {}
    failed = False
    try:
        for topic in ('official tourism visitor attractions local culture',
                      'official attractions opening hours tickets seasonal visitor guide ' + month):
            try:
                result = request('search', {'query': (city + ' ' + topic)[:128], 'count': 6})
                for row in result.get('results', [])[:6]:
                    url = row.get('url', '')
                    parsed = urlsplit(url)
                    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
                        continue
                    title = str(row.get('title') or '')[:180]
                    excerpt = str(row.get('snippet') or row.get('summary') or '')[:600]
                    sources.setdefault(url, {'url': url, 'title': title, 'evidence': excerpt, 'checkedAt': datetime.now(timezone.utc).isoformat()})
            except (OSError, KeyError, ValueError, TypeError, AttributeError):
                failed = True
        def public_source(row):
            host = urlsplit(row['url']).hostname
            return bool(re.search(r'\.gov(?:\.|$)|\.gouv\.|\.go\.jp$', host) or
                        host in ('www.gotokyo.org', 'parisjetaime.com', 'www.louvre.fr', 'www.musee-orsay.fr'))
        ranked = sorted(sources.values(), key=lambda row: not public_source(row))
        for row in ranked[:4]:
            try:
                result = request('fetch', {'url': row['url']})
                content = result.get('content')
                if isinstance(content, str) and content.strip():
                    row['pageExcerpt'] = content[:1800]
            except (OSError, KeyError, ValueError, TypeError, AttributeError):
                failed = True
        result = {'status': 'partial' if ranked and failed else 'ready' if ranked else 'failed' if failed else 'empty',
                  'sources': ranked[:8]}
        if ranked:
            with _cache_lock:
                if len(_cache) >= 100:
                    _cache.pop(next(iter(_cache)))
                _cache[key] = (time.monotonic(), result)
        return result
    finally:
        _slots.release()
