import json
import re

_PATTERN = re.compile(r'[a-zA-Z0-9_-]{1,64}')

def log_event(trace, status, reason):
    if not all(isinstance(value, str) and _PATTERN.fullmatch(value) for value in (trace, status, reason)):
        return
    if status not in ('not_called', 'request_started', 'request_failed', 'response_received', 'validation_failed', 'adopted'):
        return
    print('itinerary ' + json.dumps(dict(trace=trace, status=status, reason=reason)), flush=True)
