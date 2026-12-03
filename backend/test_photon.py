import unittest
from unittest.mock import patch
from osm_places import search_named_index
class PhotonTests(unittest.TestCase):
 def test_filters_country_role_distance_and_preserves_source(self):
  def feature(country='FR',role='restaurant',point=[2.34,48.85]):return {'geometry':{'coordinates':point},'properties':{'name':'Protocol test only','countrycode':country,'osm_value':role,'osm_type':'N','osm_id':123}}
  with patch('osm_places.get_json',return_value={'features':[feature(),feature('US'),feature(role='supermarket'),feature(point=[12,40])] } ):
   result=search_named_index({'countryCode':'FR','city':'Paris'},48.85,2.34,'test','restaurant')
  self.assertEqual(len(result['places']),1);self.assertEqual(result['places'][0]['sourceUrl'],'https://www.openstreetmap.org/node/123')
  self.assertNotIn('rating',result['places'][0]);self.assertNotIn('openingHours',result['places'][0])
