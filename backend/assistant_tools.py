"""Read-only business tools using the MIT TripWeave registry (not a chat mock)."""
from vendor.tripweave.tool import ToolRegistry
from weather import forecast
from opentripmap import resolve_destinations
from global_places import ApiError

registry = ToolRegistry()

@registry.register(description='查询目的地的实时天气预报。仅在预报范围内回答，不推测远期天气。')
def get_weather(latitude: float, longitude: float):
    if isinstance(latitude,bool) or isinstance(longitude,bool):
        raise ValueError('INVALID_COORDINATES')
    if not -90 <= latitude <= 90 or not -180 <= longitude <= 180:
        raise ValueError('INVALID_COORDINATES')
    return forecast({'latitude': str(latitude), 'longitude': str(longitude)})

@registry.register(description='查找真实城市候选；存在重名时返回候选供用户选择。')
def find_destination(query: str):
    if not isinstance(query,str) or not 1 <= len(query.strip()) <= 100:
        raise ValueError('INVALID_QUERY')
    return {'destinations': resolve_destinations(query.strip())}

def dispatch(params):
    name=params.get('tool')
    # Explicit whitelist and input conversion: do not expose arbitrary Python calls.
    if name == 'get_weather':
        arguments={'latitude':float(params['latitude']), 'longitude':float(params['longitude'])}
    elif name == 'find_destination':
        arguments={'query':params.get('query','')}
    else:
        raise ValueError('UNKNOWN_TOOL')
    result=registry.call(name,arguments)
    return {'tool':name,'arguments':arguments,'result':result,'mode':'business-tool','modelUsed':False}
