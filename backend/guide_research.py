"""Read-only destination research from Wikivoyage. No metered search credentials."""
import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

HOST = 'en.wikivoyage.org'
HEADINGS = {'see', 'do', 'districts', 'attractions', 'museums', 'landmarks', 'architecture'}


def find_sources(city, send=urlopen):
    def api(host=HOST, **params):
        req = Request(f'https://{host}/w/api.php?' + urlencode(dict(params, format='json', formatversion=2)),
                      headers={'User-Agent': 'Pathly/1.0 (travel research; https://github.com/Looly322/Pathly)'})
        with send(req, timeout=5) as response:
            return json.loads(response.read(1_500_000))

    try:
        article = api(action='parse', page=city, prop='wikitext', redirects=1)['parse']
        title, raw = article['title'], article['wikitext']
    except (OSError, ValueError, KeyError, TypeError):
        # City names may be localized. A failed exact lookup is explicitly a downgrade.
        try:
            if re.search(r'[\u3400-\u9fff]', city):
                links = api('zh.wikivoyage.org', action='query', titles=city, redirects=1, prop='langlinks', lllang='en')
                page = links['query']['pages'][0]['langlinks'][0]['title']
            else:
                choices = api(action='opensearch', search=city, namespace=0, limit=3)[1]
                page = choices[0]
            article = api(action='parse', page=page, prop='wikitext', redirects=1)['parse']
            title, raw = article['title'], article['wikitext']
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            return []

    region = re.findall(r'\|\s*region\d+name\s*=\s*\[\[([^]|#]+)', raw, re.I)
    districts = [district for district in dict.fromkeys(region)
                 if district.startswith(title + '/') and len(district) < 120][:6]
    # District links come from the destination guide, never from a city-specific list.
    def read(page):
        try:
            chunks = api(action='query', titles=page, redirects=1, prop='extracts', explaintext=1)['query']['pages']
            article = chunks[0]
            extract = article['extract']
            sections = re.split(r'(?m)^==\s*([^=\n]+?)\s*==\s*$', extract)
            relevant = [sections[i+1] for i in range(1, len(sections)-1, 2) if sections[i].lower() in HEADINGS]
            if not relevant:
                return None
            # Retain activity/section names and short context across the whole article.
            evidence = '\n'.join('\n'.join(line.strip()[:155] for line in section.splitlines() if line.strip())[:3800]
                                 for section in relevant)[:6500]
            return {'url': f'https://{HOST}/wiki/' + quote(article['title'].replace(' ', '_'), safe='/'),
                    'title': article['title'], 'evidence': evidence,
                    'checkedAt': datetime.now(timezone.utc).isoformat(), 'provider': 'wikivoyage'}
        except (OSError, ValueError, KeyError, TypeError, IndexError):
            return None

    with ThreadPoolExecutor(max_workers=4) as workers:
        return [source for source in workers.map(read, [title, *districts]) if source]
