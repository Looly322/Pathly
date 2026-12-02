import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from urllib.request import urlopen
from urllib.error import HTTPError
from server import Handler

class AssistantHttpTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True)
        cls.thread.start()
        cls.url='http://127.0.0.1:'+str(cls.server.server_port)
    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown();cls.server.server_close();cls.thread.join()
    def test_schema_endpoint(self):
        with urlopen(self.url+'/api/assistant/tools',timeout=3) as response:
            data=json.load(response)
        self.assertEqual(len(data['tools']),2)
        self.assertFalse(data['modelConfigured'])
    def test_invalid_tool_is_http_400(self):
        with self.assertRaises(HTTPError) as caught:
            urlopen(self.url+'/api/assistant/run?tool=exec',timeout=3)
        self.assertEqual(caught.exception.code,400)
        caught.exception.close()
