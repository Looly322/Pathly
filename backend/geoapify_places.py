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
    'CITY_WALK': ('leisure.park', 'tourism.sights.square', 'tourism.sights.bridge', 'tourism.attraction.viewpoint', 'tourism.sights.city_gate', 'tourism.sights.tower'),
    'FAMILY': ('entertainment.theme_park', 'entertainment.aquarium'),
}
TOKYO_WARDS = set('千代田区 中央区 港区 新宿区 文京区 台東区 墨田区 江東区 品川区 目黒区 大田区 世田谷区 渋谷区 中野区 杉並区 豊島区 北区 荒川区 板橋区 練馬区 足立区 葛飾区 江戸川区'.split())

def name_key(value):
    return re.sub(r'[^\w]+', '', unicodedata.normalize('NFKC', str(value or '')).casefold())


def get_features(endpoint, query, timeout):
    try:
        with urlopen('https://api.geoapify.com/' + endpoint + '?' + urlencode(query), timeout=timeout) as response:
            features = json.load(response)['features']
        if not isinstance(features, list):
            raise ValueError()
        return features
    except HTTPError as error:
        raise ApiError(f'GEOAPIFY_HTTP_{error.code}', 502) from None
    except TimeoutError:
        raise ApiError('GEOAPIFY_TIMEOUT', 502) from None
    except (OSError, ValueError, KeyError, TypeError):
        raise ApiError('GEOAPIFY_UPSTREAM_FAILED', 502) from None


def named_search(params, origin, country, key, name):
    city = params['city'].strip()
    city_keys = {name_key(value).removesuffix('市') for value in
                 [city, *params.get('cityAliases', '')[:260].split('|')] if value.strip()}
    if not city_keys or len(city) > 100:
        raise ApiError('GEOAPIFY_INVALID_QUERY', 400)
    tokyo = country == 'jp' and bool(city_keys & {'tokyo', '東京', '東京都', '东京', '东京都'})
    query_city = '東京' if tokyo else city
    query = dict(text=f'{name} {query_city}', filter=f'countrycode:{country}',
                 bias=f'proximity:{origin[1]},{origin[0]}', limit=12, apiKey=key)
    if country == 'jp':
        query['lang'] = 'ja'
    elif country == 'kr':
        query['lang'] = 'ko'
    expected = {name_key(value) for value in [name, *params.get('aliases', '')[:420].split('|')] if value.strip()}
    features = get_features('v1/geocode/search', query, 5)
    matches = []
    for feature in features:
        p = feature.get('properties', {})
        tags = p.get('datasource', {}).get('raw') or {}
        place_id, label = p.get('place_id'), p.get('name')
        point = p.get('lat'), p.get('lon')
        in_city = name_key(p.get('city')).removesuffix('市') in city_keys
        if tokyo and not in_city:
            # Geoapify reports Tokyo's special wards as municipalities, sometimes without a prefecture.
            in_city = p.get('city') in TOKYO_WARDS and (not p.get('state') or name_key(p['state']) in {'東京', '東京都', 'tokyo'})
        if (p.get('country_code') != country or not in_city
                or not all(isinstance(value, (int, float)) for value in point)
                or not (-90 <= point[0] <= 90 and -180 <= point[1] <= 180)
                or distance_m(origin, point) > 30000 or not place_id or not label):
            continue
        result_type = p.get('result_type')
        if result_type not in ('amenity', 'suburb', 'locality', 'city', 'street'):
            continue
        aliases = [part.strip() for field in ('name', 'name:en', 'name:ja', 'name:zh', 'official_name', 'alt_name')
                   if isinstance(tags.get(field), str) for part in tags[field].split(';') if part.strip()]
        if not expected.intersection(map(name_key, (label, *aliases))):
            continue
        category = p.get('category') or ''
        if (category.startswith(('catering', 'accommodation', 'office', 'public_transport', 'rental',
                                 'commercial.tickets_and_lottery', 'tourism.sights.memorial.boundary_stone'))
                or tags.get('shop') or tags.get('tourism') in ('hotel', 'hostel')
                or tags.get('amenity') in ('restaurant', 'cafe', 'fast_food', 'bar', 'school')
                or tags.get('disused') == 'yes' or tags.get('abandoned') == 'yes'):
            continue
        labels = [category, 'district' if result_type in ('city', 'suburb', 'locality') else result_type,
                  *(str(tags[field]) for field in ('tourism', 'historic', 'leisure', 'amenity') if tags.get(field))]
        place = dict(id='geoapify-'+place_id, sourceId=place_id, source='geoapify', name=label,
                     aliases=aliases, nameZhHans=tags.get('name:zh-Hans'), nameZh=tags.get('name:zh'),
                     latitude=point[0], longitude=point[1], coordinateSystem='WGS84',
                     city=p['city'], countryCode=country.upper(), address=p.get('formatted'),
                     category='CULTURE', categories=[{'name': value} for value in labels if value],
                     wikidata=tags.get('wikidata'), openingHoursText=tags.get('opening_hours'),
                     website=tags.get('website'), tourismEvidence=True)
        attraction = category.startswith(('tourism.', 'heritage', 'entertainment.', 'leisure.', 'commercial.marketplace'))
        matches.append((place, result_type == 'amenity', attraction, tags.get('osm_type') in ('relation', 'way')))
    # Prefer the mapped attraction to its namesake administrative district, and its grounds to a label node.
    matches.sort(key=lambda item: item[1:], reverse=True)
    if any(row[1] for row in matches):
        matches = [row for row in matches if row[1]]
    unique = []
    for place, *_ in matches:
        if any(place['id'] == old['id'] or
               (place['wikidata'] and place['wikidata'] == old['wikidata']) or
               (name_key(place['name']) == name_key(old['name']) and
                distance_m((place['latitude'], place['longitude']), (old['latitude'], old['longitude'])) < 250)
               for old in unique):
            continue
        unique.append(place)
    status = 'matched' if len(unique) == 1 else 'ambiguous' if unique else 'mismatch' if features else 'empty'
    return {'source': 'geoapify', 'status': status, 'resultCount': len(features),
            'places': unique if status == 'matched' else []}


def search(params):
    key = os.getenv('GEOAPIFY_API_KEY', '').strip()
    if not key:
        raise ApiError('GEOAPIFY_KEY_MISSING', 503)
    try:
        lat, lon = float(params['latitude']), float(params['longitude'])
        interest = params.get('interest', 'CULTURE')
        name_filter = params.get('name', '').strip()
        if len(name_filter) > 120:
            raise ValueError()
        categories = ('tourism', 'heritage', 'entertainment.museum', 'leisure.park', 'man_made.tower', 'entertainment.theme_park', 'entertainment.aquarium') if name_filter else GROUPS[interest]
        country = params['countryCode'].lower()
        if not (-90 <= lat <= 90 and -180 <= lon <= 180 and re.fullmatch('[a-z]{2}', country)):
            raise ValueError()
    except (KeyError, TypeError, ValueError):
        raise ApiError('GEOAPIFY_INVALID_QUERY', 400) from None
    if name_filter and params.get('city'):
        return named_search(params, (lat, lon), country, key, name_filter)
    radius = 30000 if interest == 'FAMILY' else 22000 if name_filter else 8500
    query_params = dict(categories=','.join(categories), filter=f'circle:{lon},{lat},{radius}',
                           bias=f'proximity:{lon},{lat}', conditions='named', limit=250, lang='zh', apiKey=key)
    if name_filter:
        query_params.update(name=name_filter, limit=12)
    features = get_features('v2/places', query_params, 12)
    candidates = []
    for feature in features:
        p = feature.get('properties', {})
        tags = p.get('datasource', {}).get('raw', {})
        name, place_id = p.get('name'), p.get('place_id')
        labels = p.get('categories', [])
        matched = [category for category in categories if any(t == category or t.startswith(category + '.') for t in labels)]
        if tags.get('disused') == 'yes' or tags.get('abandoned') == 'yes' or tags.get('opening_hours') == 'closed':
            continue
        if not name or not place_id or not matched or p.get('country_code') != country:
            continue
        if any(t.startswith(('catering', 'accommodation', 'entertainment.escape_game')) for t in labels):
            continue
        point = (p.get('lat'), p.get('lon'))
        if not all(isinstance(x, (float, int)) for x in point):
            continue
        distance = distance_m((lat, lon), point)
        if distance > radius:
            continue
        names = {re.sub(r'[^\w]+', '', unicodedata.normalize('NFKC', n).casefold())
                 for n in (name, tags.get('name'), tags.get('name:en'), tags.get('name:zh'), tags.get('alt_name')) if isinstance(n, str) and n}
        if name_filter:
            expected = re.sub(r'[^\w]+', '', unicodedata.normalize('NFKC', name_filter).casefold())
            if expected not in names:
                continue
        record = dict(id='geoapify-'+place_id, sourceId=place_id, source='geoapify', name=name,
                      sourceAliases=[tags[k] for k in ('name:en','alt_name','official_name') if isinstance(tags.get(k), str)],
                      nameZhHans=tags.get('name:zh-Hans'), nameZh=tags.get('name:zh-Hans') or tags.get('name:zh'),
                      latitude=point[0], longitude=point[1], coordinateSystem='WGS84',
                      city=p.get('city'), countryCode=country.upper(), address=p.get('formatted'),
                      category=params.get('interest', 'CULTURE'), subcategories=[params.get('interest', 'CULTURE')],
                      categories=[{'name': label} for label in labels if label in matched or label.startswith(('tourism.', 'entertainment.', 'leisure.'))], wikidata=tags.get('wikidata'),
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
