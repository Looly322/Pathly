import unittest
from unittest.mock import patch
from assistant_tools import dispatch, registry
class ToolsTest(unittest.TestCase):
    def test_schemas(self):
        schemas={s['name']:s for s in registry.schemas()}
        self.assertEqual(set(schemas),{'get_weather','find_destination'})
        self.assertEqual(schemas['get_weather']['parameters']['required'],['latitude','longitude'])
    def test_actual_weather_adapter(self):
        with patch('assistant_tools.forecast',return_value={'source':'test-fixture'}) as call:
            result=dispatch({'tool':'get_weather','latitude':'31.3','longitude':'120.6'})
            call.assert_called_once_with({'latitude':'31.3','longitude':'120.6'})
            self.assertFalse(result['modelUsed'])
    def test_destination(self):
        with patch('assistant_tools.resolve_destinations',return_value=[]) as call:
            dispatch({'tool':'find_destination','query':'苏州'})
            call.assert_called_once_with('苏州')
    def test_reject(self):
        for params in [{'tool':'exec'}, {'tool':'get_weather','latitude':'NaN','longitude':'0'}, {'tool':'find_destination','query':''}]:
            with self.assertRaises(ValueError): dispatch(params)
