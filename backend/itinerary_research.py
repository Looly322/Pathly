"""Bounded destination discovery. Results are untrusted excerpts, not opening-hour facts."""
import json
import os
import re
import time
from datetime import datetime, timezone
from threading import BoundedSemaphore, Lock
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from deepseek_itinerary import configured
from guide_research import find_sources

_slots = BoundedSemaphore(2)
_cache_lock = Lock()
_cache = {}


def research(payload, send=urlopen):
    city = payload.get('city') if isinstance(payload, dict) else None
    if isinstance(payload, dict) and payload.get('publicGuide') is True:
        if not isinstance(city, str) or not re.fullmatch(r"[\w .’'()\-]{1,60}", city.strip()):
            return {'status': 'invalid_city', 'sources': []}
        cache_key = ('guide', city.strip().casefold())
        with _cache_lock:
            cached = _cache.get(cache_key)
        if cached and time.monotonic() - cached[0] < 86400:
            return {**cached[1], 'cached': True}
        if not _slots.acquire(blocking=False):
            return {'status': 'busy', 'sources': []}
        try:
            sources = find_sources(city, send)
            result = {'status': 'ready' if sources else 'empty', 'provider': 'wikivoyage', 'sources': sources}
            print(f'itinerary research provider=wikivoyage sources={len(sources)}', flush=True)
            if sources:
                with _cache_lock:
                    if len(_cache) >= 100:
                        _cache.pop(next(iter(_cache)))
                    _cache[cache_key] = (time.monotonic(), result)
            return result
        finally:
            _slots.release()
    if os.getenv('PATHLY_DEEPSEEK_RESEARCH', '').strip() != '1':
        return {'status': 'disabled', 'code': 'RESEARCH_DISABLED', 'sources': []}
    if not configured():
        return {'status': 'key_missing', 'code': 'RESEARCH_KEY_MISSING', 'sources': []}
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
    errors = set()
    raw_count = 0
    def record_error(kind, error):
        code = f'HTTP_{error.code}' if isinstance(error, HTTPError) else 'TIMEOUT' if isinstance(error, TimeoutError) else 'REQUEST_FAILED'
        errors.add(f'{kind.upper()}_{code}')

    try:
        for topic in ('official tourism visitor attractions local culture',
                      'official attractions opening hours tickets seasonal visitor guide ' + month):
            try:
                result = request('search', {'query': (city + ' ' + topic)[:128], 'count': 6})
                rows = result['results']
                if not isinstance(rows, list):
                    raise ValueError()
                raw_count += len(rows)
                for row in rows[:6]:
                    if not isinstance(row, dict):
                        continue
                    url = row.get('url', '')
                    parsed = urlsplit(url)
                    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password:
                        continue
                    title = str(row.get('title') or '')[:180]
                    excerpt = str(row.get('summary') or row.get('snippet') or '')[:600]
                    if not (title or excerpt):
                        continue
                    sources.setdefault(url, {'url': url, 'title': title, 'evidence': excerpt, 'checkedAt': datetime.now(timezone.utc).isoformat()})
            except (OSError, KeyError, ValueError, TypeError, AttributeError) as error:
                record_error('search', error)
        def public_source(row):
            host = urlsplit(row['url']).hostname
            return bool(re.search(r'\.gov(?:\.|$)|\.gouv\.|\.go\.jp$', host) or
                        host in ('www.gotokyo.org', 'parisjetaime.com', 'www.louvre.fr', 'www.musee-orsay.fr', 'osaka-info.jp'))
        ranked = sorted(sources.values(), key=lambda row: not public_source(row))
        for row in ranked[:4]:
            try:
                result = request('fetch', {'url': row['url']})
                content = result.get('content')
                if isinstance(content, str) and content.strip():
                    row['pageExcerpt'] = content[:1800]
            except (OSError, KeyError, ValueError, TypeError, AttributeError) as error:
                record_error('fetch', error)
        result = {'status': 'partial' if ranked and errors else 'ready' if ranked else 'failed' if errors else 'empty',
                  'sources': ranked[:8], 'errors': sorted(errors), 'resultCount': raw_count}
        if ranked:
            with _cache_lock:
                if len(_cache) >= 100:
                    _cache.pop(next(iter(_cache)))
                _cache[key] = (time.monotonic(), result)
        return result
    finally:
        _slots.release()
