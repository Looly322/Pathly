// Real planning bridge: JSON lines in, deterministic tool results out. No network or shell tools.
import {createInterface} from 'node:readline';
import {createSession} from '../src/assistant/session.js';
let session;
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
 try {
  const request=JSON.parse(line);
  if(request.type==='init') {session=createSession(request.plan,request.settings,request.candidates);console.log(JSON.stringify({ok:true}));continue;}
  if(!session)throw Error('SESSION_NOT_INITIALIZED');
  if(request.type==='snapshot'){console.log(JSON.stringify({plan:session.plan,settings:session.settings}));continue;}
  console.log(JSON.stringify(await session.execute(request.name,request.arguments)));
 }catch(error){console.log(JSON.stringify({error:error.message}));}
}
