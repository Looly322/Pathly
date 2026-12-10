import html
import json
import os
import re
import unicodedata
from urllib.parse import urlencode, unquote
from urllib.request import Request, urlopen
from official_hours import PageText

DETAIL = re.compile(r'https://you\.ctrip\.com/(?:destinationsite/)?sight/[a-z0-9]+/\d+(?:-sight)?\.html', re.I)


TRIP_DETAIL = re.compile(r'https://(?:www\.)?trip\.com/travel-guide/attraction/[a-z0-9-]+/[a-z0-9-]+-\d+/?', re.I)

def key(value):
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', value).casefold())


def read(url, headers):
    with urlopen(Request(url, headers=headers), timeout=4) as response:
        return response.url, response.read(1_500_000).decode('utf-8', errors='replace')


def find_review(payload):
    ctrip = match_platform(payload, DETAIL, 'you.ctrip.com/sight', 'ctrip')
    if ctrip['status'] == 'matched':
        return ctrip
    trip = match_platform(payload, TRIP_DETAIL, 'trip.com/travel-guide/attraction', 'trip')
    return trip if trip['status'] == 'matched' else ctrip


def match_platform(payload, pattern, site, platform):
    if not isinstance(payload, dict):
        return {'status':'unconfirmed'}
    values = lambda field: [s.strip()[:160] for s in payload.get(field, [])[:4]
                            if isinstance(s, str) and s.strip()] if isinstance(payload.get(field), list) else []
    names, cities = values('names'), values('cities')
    address = payload.get('address')
    if not names or not cities or not isinstance(address, str) or len(key(address)) < 5:
        return {'status':'unconfirmed'}
    queries = list(dict.fromkeys(f'{name} {city} site:{site}' for name in names for city in cities[:2]))[:4]
    headers = {'User-Agent':'Mozilla/5.0'}
    api_key = os.getenv('BRAVE_SEARCH_API_KEY','').strip()
    candidates = []
    searched = False
    for terms in queries:
        try:
            if api_key:
                _, body = read('https://api.search.brave.com/res/v1/web/search?'+urlencode({'q':terms,'count':5}),
                               {**headers,'X-Subscription-Token':api_key})
                candidates.extend(row.get('url','') for row in json.loads(body).get('web',{}).get('results',[]))
            else:
                _, body = read('https://html.duckduckgo.com/html/?'+urlencode({'q':terms}),headers)
                if 'result__a' not in body and 'no-results' not in body:
                    continue
                candidates.extend(pattern.findall(unquote(html.unescape(body))))
            searched = True
        except (OSError, ValueError, AttributeError):
            continue
        if len(set(candidates)) >= 4:
            break
    links = list(dict.fromkeys(link for link in candidates if pattern.fullmatch(link)))[:4]
    if not links:
        return {'status':'no_results' if searched else 'search_failed'}
    failed = False
    for link in links:
        try:
            final, page = read(link,headers)
        except OSError:
            failed = True
            continue
        if not pattern.fullmatch(final):
            continue
        h1 = re.search(r'<h1\b[^>]*>(.*?)</h1>',page,re.I|re.S)
        if not h1 or key(html.unescape(re.sub(r'<[^>]*>','',h1[1]))) not in set(map(key,names)):
            continue
        parser = PageText()
        parser.feed(page)
        for index, part in enumerate(parser.parts[:-1]):
            if part not in ('地址','Address'):
                continue
            actual = key(parser.parts[index+1])
            expected = key(address)
            if any(key(city.removesuffix('市')) in actual for city in cities) and (expected in actual or actual in expected):
                anchor = '#commentModule' if re.search(r'id=["\']commentModule["\']',page) else ''
                return {'status':'matched','url':final+anchor,'platform':platform}
    return {'status':'detail_failed' if failed else 'unconfirmed'}
