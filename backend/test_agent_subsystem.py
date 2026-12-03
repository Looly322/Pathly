"""Protocol safety tests only: scripted model is NOT real AI acceptance."""
import unittest,json
from vendor.tripweave.agent import HandwrittenAgent
class ScriptedModel:
 def chat(self,*args,**kwargs):return json.dumps({'action':{'type':'final_answer','content':'unit-only'}})
class Tools:
 def schemas(self):return []
 def call(self,*args):raise ValueError('failed')
class AgentSubsystemTest(unittest.TestCase):
 def test_early_final_is_not_accepted(self):
  r=HandwrittenAgent(llm=ScriptedModel(),tool_registry=Tools(),max_iterations=2,required_tools=['validate_plan']).run('test')
  self.assertIsNotNone(r.steps[-1].observation)
  self.assertIn('max_iterations',r.content)
 def test_failed_tool_does_not_satisfy_required(self):
  class Model:
   calls=0
   def chat(self,*args,**kwargs):
    self.calls+=1
    return json.dumps({'action':{'type':'tool_call','tool_name':'validate_plan','arguments':{}} if self.calls==1 else {'type':'final_answer','content':'unit'}})
  r=HandwrittenAgent(llm=Model(),tool_registry=Tools(),max_iterations=3,required_tools=['validate_plan']).run('test')
  self.assertIn('max_iterations',r.content)
