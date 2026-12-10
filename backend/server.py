"""仅绑定本机的开发代理，生产部署需由同源反向代理转发 /api。"""
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from global_places import destinations, search_places, localized_place, current_places, ApiError

from weather import forecast as weather_forecast
from climate import climate
from media_delivery import normalize as normalize_media, image as media_image
from place_media import get_presentation
from osm_places import search_osm
from opentripmap import search as otm_search, details as otm_details, resolve_destinations


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        path=urlparse(self.path).path
        if path not in ('/api/assistant/step','/api/assistant/plan','/api/itinerary/suggest','/api/itinerary/research','/api/itinerary/diagnostic','/api/places/translate','/api/itinerary/recommend','/api/itinerary/cover','/api/places/official-hours','/api/places/ctrip-review'):
            self.send_error(404);return
        origin=self.headers.get('Origin')
        if origin and urlparse(origin).netloc != self.headers.get('Host'):
            self.send_error(403);return
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=(2500000 if urlparse(self.path).path=='/api/assistant/plan' else 200000):raise ApiError('INVALID_BODY_SIZE',413)
            payload=json.loads(self.rfile.read(size))
            if path=='/api/itinerary/suggest':
                from deepseek_itinerary import suggest_itinerary
                data=suggest_itinerary(payload)
            elif path=='/api/itinerary/research':
                from itinerary_research import research
                data=research(payload)
            elif path=='/api/places/ctrip-review':
                from ctrip_reviews import find_review
                data=find_review(payload)
            elif path=='/api/places/official-hours':
                from official_hours import official_hours
                data=official_hours(payload if isinstance(payload,dict) else {})
            elif path=='/api/itinerary/cover':
                from itinerary_cover import cover
                data=cover(payload)
            elif path=='/api/itinerary/recommend':
                if isinstance(payload,dict) and payload.get('phase') in ('value','final','durations'):
                    from itinerary_review import review
                    data=review(payload)
                else:
                    from overseas_recommendations import recommend
                    data=recommend(payload)
            elif path=='/api/places/translate':
                from place_translation import translate
                data=translate(payload)
            elif path=='/api/itinerary/diagnostic':
                from itinerary_diagnostics import log_event
                log_event(payload.get('trace'), payload.get('status'), payload.get('reason'), payload.get('details'))
                data={}
            elif path=='/api/assistant/plan':
                from assistant_runtime import run_plan
                from shared_access import require_shared_editor
                require_shared_editor(payload,self.headers.get('Authorization'))
                data=run_plan(payload)
            else:
                from assistant_agent import next_action
                data=next_action(payload)
            status=200
        except ApiError as error:status,data=error.status,{'error':str(error)}
        except (ValueError,TypeError):status,data=400,{'error':'INVALID_JSON'}
        except Exception:status,data=500,{'error':'INTERNAL_ERROR'}
        body=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Cache-Control','no-store');self.send_header('Content-Length',str(len(body)))
        self.end_headers();self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        params = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path.startswith('/_AMapService/'):
                from amap_proxy import fetch
                body,content_type=fetch(self.path)
                self.send_response(200)
                self.send_header('Content-Type',content_type)
                self.send_header('Cache-Control','no-store')
                self.send_header('Content-Length',str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            elif url.path == '/api/place-image':
                body=media_image(params.get('id',''))
                self.send_response(200)
                self.send_header('Content-Type','image/png' if body.startswith(b'\x89PNG') else 'image/webp' if body.startswith(b'RIFF') else 'image/jpeg')
                self.send_header('Cache-Control','public, max-age=86400')
                self.send_header('Content-Length',str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            elif url.path == '/api/commons-image':
                from commons_images import search_images
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+22
                data=normalize_media(search_images(params),params)
            elif url.path == '/api/climate':
                data = climate(params)
            elif url.path == '/api/weather':
                data = weather_forecast(params)
            elif url.path == '/api/destinations/search':
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+22
                data = {'destinations': resolve_destinations(params.get('q', ''))}
            elif url.path == '/api/place-providers':
                import os
                import settings  # load backend environment before reporting capability
                data = {'geoapify': bool(os.getenv('GEOAPIFY_API_KEY', '').strip()),
                        'opentripmap': bool(os.getenv('OPEN_TRIP_MAP_API_KEY', '').strip())}
            elif url.path == '/api/geoapify/places':
                from geoapify_places import search
                data = search(params)
            elif url.path == '/api/otm/places':
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+40
                data = otm_search(params)
            elif url.path == '/api/otm/details':
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+20
                data = normalize_media(otm_details(params.get('xid',''),params.get('part','all'),params.get('refresh')=='1'),params)
            elif url.path == '/api/named-places':
                from osm_places import search_named
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+25
                data=search_named(params)
            elif url.path == '/api/open-places':
                data = search_osm(params)
            elif url.path == '/api/current-places':
                data = current_places(params)
            elif url.path == '/api/places/search':
                data = search_places(params)
            elif url.path == '/api/places/localize':
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+20
                data = normalize_media(get_presentation(params),params)
            elif url.path == '/api/assistant/status':
                from assistant_agent import configuration
                data=configuration()
            elif url.path == '/api/assistant/tools':
                from assistant_tools import registry
                data = {'tools': registry.schemas(), 'modelConfigured': False}
            elif url.path == '/api/assistant/run':
                from assistant_tools import dispatch
                from global_places import REQUEST_DEADLINE
                import time
                REQUEST_DEADLINE.at=time.monotonic()+22
                try:
                    data=dispatch(params)
                except (ValueError, KeyError, TypeError):
                    raise ApiError('INVALID_TOOL_ARGUMENTS', 400)
            elif url.path == '/api/health':
                data = {'ok': True}
            else:
                raise ApiError('NOT_FOUND', 404)
            status = 200
        except ApiError as error:
            status, data = error.status, {'error': str(error)}
        except Exception:
            status, data = 500, {'error': 'INTERNAL_ERROR'}
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

if __name__ == '__main__':
    import os
    port = int(os.environ.get('PATHLY_API_PORT', '8787'))
    from deepseek_itinerary import configured
    print('DeepSeek key: ' + ('configured' if configured() else 'not configured'), flush=True)
    print(f'Pathly backend: http://127.0.0.1:{port}', flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
