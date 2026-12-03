"""Unit authorization boundary, not live Supabase account acceptance."""
import unittest
from unittest.mock import patch
from shared_access import require_shared_editor
from global_places import ApiError
class SharedAccessTests(unittest.TestCase):
 def test_missing_bearer_rejected_before_network(self):
  with patch('shared_access.project_config',return_value=('https://unit.invalid','public-test')),patch('shared_access.urlopen') as request:
   with self.assertRaises(ApiError) as error:require_shared_editor({'sharedTripId':'11111111-1111-4111-8111-111111111111'},None)
   self.assertEqual(error.exception.status,403);request.assert_not_called()
 def test_viewer_is_rejected(self):
  import io,json
  with patch('shared_access.project_config',return_value=('https://unit.invalid','public-test')),patch('shared_access.urlopen',side_effect=[io.BytesIO(json.dumps({'id':'user-test'}).encode()),io.BytesIO(b'[{"role":"viewer"}]')]):
   with self.assertRaises(ApiError) as error:require_shared_editor({'sharedTripId':'11111111-1111-4111-8111-111111111111'},'Bearer unit-only')
   self.assertEqual(error.exception.status,403)
