import io
import json
import os
from unittest import TestCase
from unittest.mock import patch

from itinerary_review import review


class ItineraryReviewTests(TestCase):
    def test_preference_review_cannot_introduce_unverified_places(self):
        def send(request, timeout):
            body = json.loads(request.data)
            self.assertIn('JSON', body['messages'][0]['content'])
            content = {'reviews': [
                {'id': 'known', 'tier': 'A', 'role': 'public_venue', 'reason': 'Public entrance and exhibitions'},
                {'id': 'invented', 'tier': 'S', 'role': 'landmark'},
            ]}
            return io.BytesIO(json.dumps({'choices': [
                {'finish_reason': 'stop', 'message': {'content': json.dumps(content)}},
            ]}).encode())

        with patch.dict(os.environ, {'DEEPSEEK_API_KEY': 'fake-test-key'}):
            result = review({'phase': 'value', 'candidates': [{'id': 'known'}]}, send)
        self.assertEqual(result['status'], 'ready')
        self.assertEqual([row['id'] for row in result['reviews']], ['known'])
