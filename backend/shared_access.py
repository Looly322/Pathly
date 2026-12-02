"""Verify shared-plan edit authority with Supabase before any paid model call.
Only public project credentials live here; JWTs are forwarded, never logged.
"""
import os,json,uuid
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.parse import urlencode
from global_places import ApiError

def project_config():
    env={}
    path=Path(__file__).resolve().parents[1]/'.env.local'
    if path.exists():
        for line in path.read_text().splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                k,v=line.split('=',1);env[k.strip()]=v.strip().strip('\"\'')
    return (os.getenv('SUPABASE_URL') or env.get('VITE_SUPABASE_URL',''),os.getenv('SUPABASE_PUBLISHABLE_KEY') or env.get('VITE_SUPABASE_PUBLISHABLE_KEY') or env.get('VITE_SUPABASE_ANON_KEY',''))

def require_shared_editor(payload,authorization):
    trip=payload.get('sharedTripId') if isinstance(payload,dict) else None
    if not trip:return
    try:uuid.UUID(trip)
    except (ValueError,TypeError,AttributeError):raise ApiError('INVALID_SHARED_TRIP',400)
    url,key=project_config()
    if not url.startswith('https://') or not key:raise ApiError('SHARED_SERVICE_NOT_CONFIGURED',503)
    if not authorization or not authorization.startswith('Bearer '):raise ApiError('EDIT_FORBIDDEN',403)
    def get(path):
        try:
            req=Request(url.rstrip('/')+path,headers={'apikey':key,'Authorization':authorization})
            with urlopen(req,timeout=8) as r:return json.load(r)
        except Exception:raise ApiError('SHARED_ACCESS_UNVERIFIED',403) from None
    person=get('/auth/v1/user')
    params=urlencode({'trip_id':'eq.'+trip,'user_id':'eq.'+person['id'],'select':'role'})
    members=get('/rest/v1/trip_members?'+params)
    if not members or members[0].get('role') not in ('owner','editor'):raise ApiError('EDIT_FORBIDDEN',403)
