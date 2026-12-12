# Download all India products from one Open *Facts site, 100 per page, politely (≤10 requests/min).
import json, sys, time, urllib.request, os
host, out = sys.argv[1], sys.argv[2]
F = 'code,product_name,product_name_en,brands,quantity,image_front_url,categories_tags,unique_scans_n'
done = set()
if os.path.exists(out):
    for l in open(out): done.add(json.loads(l)['_page'])
page, total = 1, None
while True:
    if page in done: page += 1; continue
    url = f'https://{host}/api/v2/search?countries_tags_en=india&page_size=100&page={page}&fields={F}'
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'MeeBazarCatalog/1.0 (catalog import)'})
            d = json.load(urllib.request.urlopen(req, timeout=90)); break
        except Exception as e:
            print('retry', page, e, flush=True); time.sleep(30)
    else:
        print('gave up', page, flush=True); page += 1; continue
    total = d.get('count'); prods = d.get('products') or []
    with open(out, 'a') as f:
        f.write(json.dumps({'_page': page, 'products': prods}) + '\n')
    print(host, 'page', page, 'of', -(-total // 100), len(prods), flush=True)
    if not prods or page * 100 >= total: break
    page += 1; time.sleep(float(os.environ.get("DELAY", "6.5")))
print('DONE', host, flush=True)
