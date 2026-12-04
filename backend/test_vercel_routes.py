"""Deployment path adapter checks; no provider/network calls or credentials."""
import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch
from server import Handler

spec = importlib.util.spec_from_file_location('vercel_pathly', Path(__file__).resolve().parents[1] / 'api/pathly.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class DeploymentRoutes(unittest.TestCase):
    def route(self, path):
        request = object.__new__(module.handler)
        request.path = path
        with patch.object(Handler, 'do_GET') as forward:
            request.do_GET()
            forward.assert_called_once()
        return request.path

    def test_sdk_proxy_preserves_query(self):
        self.assertEqual(self.route('/api/pathly?__amap=v3/place/text&keywords=garden&city=320500'),
                         '/_AMapService/v3/place/text?keywords=garden&city=320500')

    def test_api_rewrite_unchanged(self):
        self.assertEqual(self.route('/api/pathly?__path=weather&latitude=31'), '/api/weather?latitude=31')

    def test_direct_amap_path_unchanged(self):
        self.assertEqual(self.route('/_AMapService/v4/map/styles?styleid=abc'), '/_AMapService/v4/map/styles?styleid=abc')

if __name__ == '__main__':
    unittest.main()
