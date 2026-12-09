import json
import re

_PATTERN = re.compile(r'[a-zA-Z0-9_-]{1,64}')

def log_event(trace, status, reason, details=None):
    if not all(isinstance(value, str) and _PATTERN.fullmatch(value) for value in (trace, status, reason)):
        return
    if status not in ('not_called', 'request_started', 'request_failed', 'response_received', 'validation_failed', 'adopted'):
        return
    result = dict(trace=trace, status=status, reason=reason)
    if isinstance(details, dict):
        for field in ('candidates', 'returned', 'adopted', 'inputTokens', 'outputTokens'):
            value = details.get(field)
            if type(value) is int and 0 <= value <= 1000000:
                result[field] = value
        if isinstance(details.get('ids'), list):
            result['ids'] = [value for value in details['ids'][:100] if isinstance(value, str) and re.fullmatch(r'[a-zA-Z0-9_:-]{1,160}', value)]
    print('itinerary ' + json.dumps(result), flush=True)