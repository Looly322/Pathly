import io
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import itinerary_research


class ResearchTest(unittest.TestCase):
    def test_disabled_does_not_request_upstream(self):
        with patch.dict(os.environ, {'PATHLY_DEEPSEEK_RESEARCH': '0'}):
            result = itinerary_research.research({'city': 'Paris'}, lambda *_a, **_k: self.fail('unexpected request'))
        self.assertEqual(result['status'], 'disabled')

    def test_budget_official_priority_and_cached_provenance(self):
        calls = []
        urls = ['https://example.org/article', 'https://www.louvre.fr/en/visit/hours-admission']
        def send(request, timeout):
            body = json.loads(request.data)
            calls.append(body)
            if 'query' in body:
                result = {'results': [{'url': url, 'title': 'Test page', 'snippet': 'Test evidence'} for url in urls]}
            else:
                result = {'content': 'Source text kept as evidence'}
            return io.BytesIO(json.dumps(result).encode())

        with patch.dict(os.environ, {'PATHLY_DEEPSEEK_RESEARCH': '1', 'DEEPSEEK_API_KEY': 'fake-test-key'}):
            query = {'city': 'Paris fixture', 'month': '2026-12'}
            result = itinerary_research.research(query, send)
            self.assertEqual(itinerary_research.research(query, send), result)
        self.assertEqual(len(calls), 4)
        self.assertEqual(calls[2]['url'], urls[1])
        self.assertTrue(result['sources'][0]['checkedAt'])
        self.assertEqual(result['sources'][0]['pageExcerpt'], 'Source text kept as evidence')

    def test_empty_and_upstream_errors_are_distinct(self):
        def no_results(*_args, **_kwargs):
            return io.BytesIO(b'{"results":[]}')

        def insufficient_balance(request, **_kwargs):
            raise HTTPError(request.full_url, 402, '', {}, None)

        with patch.dict(os.environ, {'PATHLY_DEEPSEEK_RESEARCH': '1', 'DEEPSEEK_API_KEY': 'fake-test-key'}):
            self.assertEqual(itinerary_research.research({'city': 'Osaka'}, no_results)['status'], 'empty')
            result = itinerary_research.research({'city': 'Osaka'}, insufficient_balance)
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(result['errors'], ['SEARCH_HTTP_402'])
