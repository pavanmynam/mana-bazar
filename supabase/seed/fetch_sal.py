# All India products from search.openfoodfacts.org. One query returns at most 10 000,
# so split by barcode prefix (code:8901*, …) until each part is under the cap.
import json, sys, time, urllib.request, urllib.parse
OUT = sys.argv[1]
F = 'code,product_name,product_name_en,brands,quantity,image_front_url,categories,countries,unique_scans_n,obsolete'
def get(q, page, size=100):
    url = 'https://search.openfoodfacts.org/search?' + urllib.parse.urlencode({'q': q, 'page': page, 'page_size': size, 'fields': F})
    for a in range(6):
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'MeeBazarCatalog/1.0 (catalog import)'}), timeout=90)
            return json.load(r)
        except Exception as e:
            print('retry', q, page, e, flush=True); time.sleep(10 * (a + 1))
    raise SystemExit('failed ' + q)
seen = set(); out = open(OUT, 'w')
def run(prefix):
    q = 'countries:"en:india"' + (f' AND code:{prefix}*' if prefix else '')
    d = get(q, 1, 1); n = d.get('count') or 0
    time.sleep(1)
    if n >= 10000:
        for c in '0123456789': run(prefix + c)
        return
    if n == 0: return
    pages = -(-n // 100)
    for p in range(1, pages + 1):
        d = get(q, p)
        for h in d.get('hits') or []:
            if h.get('code') in seen: continue
            seen.add(h.get('code')); out.write(json.dumps(h) + '\n')
        time.sleep(1.2)
    out.flush(); print(prefix or 'all', n, 'total', len(seen), flush=True)
for c in '0123456789': run(c)
print('DONE', len(seen), flush=True)
