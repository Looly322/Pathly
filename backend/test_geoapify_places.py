from unittest import TestCase
from unittest.mock import patch

from geoapify_places import named_search


class NamedPlaceTests(TestCase):
    def test_search_checks_city_and_coordinates_and_discards_same_name_bus_stop(self):
        def feature(id, category, city='大阪市', lat=34.6547):
            return {'properties': dict(place_id=id, name='四天王寺', city=city, lat=lat, lon=135.5168,
                                       country_code='jp', category=category, result_type='amenity')}

        features = [feature('stop', 'public_transport.bus'), feature('outside', '', city='堺市'),
                    feature('distant', '', lat=31.45), feature('temple', '')]
        with patch('geoapify_places.get_features', return_value=features) as upstream:
            result = named_search({'city': '大阪'}, (34.69, 135.5), 'jp', 'test', '四天王寺')
        self.assertEqual(upstream.call_args.args[0], 'v1/geocode/search')
        self.assertEqual(upstream.call_args.args[1]['text'], '四天王寺 大阪')
        self.assertEqual(result['status'], 'matched')
        self.assertEqual([place['sourceId'] for place in result['places']], ['temple'])

    def test_empty_response_and_wrong_city_have_separate_outcomes(self):
        outside = {'properties': dict(place_id='wrong', name='庭園', city='堺市', lat=34.65, lon=135.49,
                                      country_code='jp', result_type='amenity')}
        with patch('geoapify_places.get_features', side_effect=[[], [outside]]):
            args = ({'city': '大阪'}, (34.69, 135.5), 'jp', 'test', '庭園')
            self.assertEqual(named_search(*args)['status'], 'empty')
            self.assertEqual(named_search(*args)['status'], 'mismatch')

    def test_tokyo_ward_is_accepted_without_accepting_nearby_cities(self):
        def result(id, city):
            return {'properties': dict(place_id=id, name='浅草寺', city=city, lat=35.713, lon=139.795,
                                       country_code='jp', result_type='amenity')}
        with patch('geoapify_places.get_features', return_value=[result('temple','台東区'), result('namesake','川口市')]) as lookup:
            response=named_search({'city':'東京都'}, (35.68,139.76), 'jp', 'test', '浅草寺')
        self.assertEqual(lookup.call_args.args[1]['text'], '浅草寺 東京')
        self.assertEqual(response['status'], 'matched')
        self.assertEqual(response['places'][0]['sourceId'], 'temple')
