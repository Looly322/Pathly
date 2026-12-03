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

    def test_disabled_model_and_invalid_post(self):
        import os
        from unittest.mock import patch
        from urllib.request import Request
        with patch.dict(os.environ,{},clear=True):
            with urlopen(self.url+'/api/assistant/status') as response:
                self.assertFalse(json.load(response)['enabled'])
            for body,code in [(b'{"task":"hello"}',503),(b'bad-json',400),(b'',413)]:
                request=Request(self.url+'/api/assistant/step',data=body,headers={'Content-Type':'application/json'})
                with self.assertRaises(HTTPError) as caught:urlopen(request,timeout=3)
                self.assertEqual(caught.exception.code,code);caught.exception.close()
            request=Request(self.url+'/api/assistant/step',data=b'{}',headers={'Origin':'https://untrusted.example'})
            with self.assertRaises(HTTPError) as caught:urlopen(request,timeout=3)
            self.assertEqual(caught.exception.code,403);caught.exception.close()
