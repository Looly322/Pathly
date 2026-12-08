import json
import os
import re
import unicodedata
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

import settings
from global_places import ApiError, distance_m

GROUPS = {
    'CULTURE': ('entertainment.museum', 'heritage', 'tourism.sights.castle', 'tourism.sights.city_hall', 'tourism.sights.archaeological_site', 'tourism.sights.place_of_worship'),
    'CITY_WALK': ('leisure.park', 'tourism.sights.square', 'tourism.sights.bridge', 'tourism.attraction.viewpoint', 'tourism.sights.city_gate'),
}


def search(params):
    key = os.getenv('GEOAPIFY_API_KEY', '').strip()
    if not key:
        raise ApiError('GEOAPIFY_KEY_MISSING', 503)
    try:
        lat, lon = float(params['latitude']), float(params['longitude'])
        categories = GROUPS[params.get('interest', 'CULTURE')]
        country = params['countryCode'].lower()
        if not (-90 <= lat <= 90 and -180 <= lon <= 180 and re.fullmatch('[a-z]{2}', country)):
            raise ValueError()
    except (KeyError, TypeError, ValueError):
        raise ApiError('GEOAPIFY_INVALID_QUERY', 400) from None
    query = urlencode(dict(categories=','.join(categories), filter=f'circle:{lon},{lat},8500',
                           bias=f'proximity:{lon},{lat}', conditions='named', limit=250, lang='zh', apiKey=key))
    try:
        with urlopen('https://api.geoapify.com/v2/places?' + query, timeout=12) as response:
            features = json.load(response)['features']
        if not isinstance(features, list):
            raise ValueError()
    except HTTPError as error:
        raise ApiError(f'GEOAPIFY_HTTP_{error.code}', 502) from None
    except (OSError, ValueError, KeyError, TypeError):
        raise ApiError('GEOAPIFY_UPSTREAM_FAILED', 502) from None
    candidates = []
    for feature in features:
        p = feature.get('properties', {})
        tags = p.get('datasource', {}).get('raw', {})
        name, place_id = p.get('name'), p.get('place_id')
        labels = p.get('categories', [])
        matched = [category for category in categories if any(t == category or t.startswith(category + '.') for t in labels)]
        if not name or not place_id or not matched or p.get('country_code') != country:
            continue
        if any(t.startswith(('catering', 'accommodation', 'entertainment.escape_game')) for t in labels):
            continue
        point = (p.get('lat'), p.get('lon'))
        if not all(isinstance(x, (float, int)) for x in point):
            continue
        distance = distance_m((lat, lon), point)
        if distance > 8500:
            continue
        names = {re.sub(r'[^\w]+', '', unicodedata.normalize('NFKC', n).casefold())
                 for n in (name, tags.get('name'), tags.get('name:en'), tags.get('name:zh'), tags.get('alt_name')) if isinstance(n, str) and n}
        record = dict(id='geoapify-'+place_id, sourceId=place_id, source='geoapify', name=name,
                      sourceAliases=[tags[k] for k in ('name:en','alt_name','official_name') if isinstance(tags.get(k), str)],
                      nameZhHans=tags.get('name:zh-Hans'), nameZh=tags.get('name:zh-Hans') or tags.get('name:zh'),
                      latitude=point[0], longitude=point[1], coordinateSystem='WGS84',
                      city=p.get('city'), countryCode=country.upper(), address=p.get('formatted'),
                      category=params.get('interest', 'CULTURE'), subcategories=[params.get('interest', 'CULTURE')],
                      categories=[{'name': label} for label in matched], wikidata=tags.get('wikidata'),
                      openingHoursText=tags.get('opening_hours'), website=tags.get('website'),
                      tourismEvidence=True)
        candidates.append((record, names, distance, bool(tags.get('wikipedia') or tags.get('wikidata'))))
    candidates.sort(key=lambda row: (not row[3], row[2], row[0]['sourceId']))
    unique = []
    for record, names, distance, evidence in candidates:
        if any(record['id'] == previous['id'] or (
            distance_m((record['latitude'], record['longitude']), (previous['latitude'], previous['longitude'])) < 70
            and (names & aliases or record['wikidata'] and record['wikidata'] == previous['wikidata']))
               for previous, aliases in unique):
            continue
        unique.append((record, names))
    return {'source': 'geoapify', 'places': [
        {**record, 'discoveryRank': index} for index, (record, _) in enumerate(unique)
    ]}
