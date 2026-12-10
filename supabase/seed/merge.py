import json
out = open('off/all.jsonl', 'w')
for l in open('off/sal.jsonl'):
    p = json.loads(l); p['_src'] = 'off'; out.write(json.dumps(p) + '\n')
for f, s in (('off/beauty.jsonl', 'obf'), ('off/products.jsonl', 'opf')):
    for l in open(f):
        for p in json.loads(l)['products']:
            p['_src'] = s; out.write(json.dumps(p) + '\n')
