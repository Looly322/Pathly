import os,unittest
from unittest.mock import patch
from assistant_agent import configuration,next_action,CALLS
from global_places import ApiError
ENV={'PATHLY_AI_ENABLED':'1','LLM_API_KEY':'test-only','LLM_BASE_URL':'https://model.example/v1','LLM_MODEL_ID':'test-model'}
class AgentTest(unittest.TestCase):
    def setUp(self):CALLS.clear()
    def test_no_key_no_fake_response(self):
        with patch.dict(os.environ,{},clear=True):
            self.assertFalse(configuration()['enabled'])
            with self.assertRaises(ApiError):next_action({'task':'修改'})
    def test_model_tool_protocol(self):
        with patch.dict(os.environ,ENV,clear=True),patch('assistant_agent.OpenAICompatibleLLM.from_env') as model:
            model.return_value.chat.return_value='{"action":{"type":"tool_call","tool_name":"get_current_plan","arguments":{}}}'
            result=next_action({'task':'查看计划','context':{},'observations':[]})
            self.assertTrue(result['modelUsed']);model.return_value.chat.assert_called_once()
    def test_unknown_tool_invalid_json_and_provider_error(self):
        with patch.dict(os.environ,ENV,clear=True),patch('assistant_agent.OpenAICompatibleLLM.from_env') as model:
            for value in ['not json','{"action":{"type":"tool_call","tool_name":"shell","arguments":{}}}']:
                model.return_value.chat.return_value=value
                with self.assertRaises(ApiError):next_action({'task':'x'})
            model.return_value.chat.side_effect=Exception('secret-token')
            with self.assertRaises(ApiError) as e:next_action({'task':'x'})
            self.assertNotIn('secret-token',str(e.exception))
    def test_real_client_against_explicit_local_provider_fixture(self):
        import json,threading
        from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
        received=[]
        class ProviderFixture(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_POST(self):
                received.append((self.path,json.loads(self.rfile.read(int(self.headers['Content-Length'])))))
                body=json.dumps({'choices':[{'message':{'content':'{"action":{"type":"tool_call","tool_name":"get_current_plan","arguments":{}}}'}}]}).encode()
                self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
        server=ThreadingHTTPServer(('127.0.0.1',0),ProviderFixture)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            env={**ENV,'LLM_BASE_URL':'http://127.0.0.1:'+str(server.server_port)+'/v1'}
            with patch.dict(os.environ,env,clear=True):
                result=next_action({'task':'仅本地 HTTP 协议测试，非真实模型','context':{},'observations':[]})
            self.assertEqual(result['action']['tool_name'],'get_current_plan')
            self.assertEqual(received[0][0],'/v1/chat/completions')
            self.assertEqual(received[0][1]['model'],'test-model')
        finally:server.shutdown();server.server_close();thread.join()
