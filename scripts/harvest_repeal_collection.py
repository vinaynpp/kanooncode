"""Harvest India Code's 'Repeal Acts' and 'Spent Acts' collections (repealed laws back to 1834).

These items have no dc.identifier.collection, so the main harvest (which filters on it) missed them.
Saves raw/repeal_acts/items.json (search records), raw/repeal_acts/<uuid>.json (bundles) and <uuid>.txt (India Code's extracted text).
"""
import json, os, time, urllib.request, concurrent.futures as cf
API = "https://indiacode.gov.in/server/api"
OUT = "raw/repeal_acts"; os.makedirs(OUT, exist_ok=True)
def get(url, raw=False, tries=8):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'kanooncode-harvester'}), timeout=90) as r:
                b = r.read(); return b if raw else json.loads(b)
        except Exception:
            time.sleep(min(30, 2 * (k + 1)))
    raise RuntimeError(url)
cols = json.load(open('raw/collections.json'))
targets = [(c['community'], n, u) for c in cols for n, u in c['collections'] if n in ('Repeal Acts', 'Spent Acts')]
items = []
if os.path.exists(f"{OUT}/items.json"): items = json.load(open(f"{OUT}/items.json"))
else:
    for comm, name, u in targets:
        page = 0
        while True:
            d = get(f"{API}/discover/search/objects?scope={u}&size=100&page={page}&sort=dc.date.accessioned,ASC")
            objs = d['_embedded']['searchResult']['_embedded']['objects']
            for o in objs:
                it = o['_embedded']['indexableObject']
                items.append({'community': comm, 'collection': name, 'uuid': it['uuid'], 'handle': it['handle'], 'name': it['name'], 'metadata': it['metadata']})
            pg = d['_embedded']['searchResult']['page']
            if page + 1 >= pg['totalPages']: break
            page += 1
        print(comm, name, len(items), flush=True)
    json.dump(items, open(f"{OUT}/items.json", 'w'), ensure_ascii=False)
def one(it):
    p = f"{OUT}/{it['uuid']}.json"
    if os.path.exists(p): return 'cached'
    b = get(f"{API}/core/items/{it['uuid']}/bundles?embed=bitstreams")
    files = []
    for bd in b['_embedded']['bundles']:
        for bs in bd['_embedded']['bitstreams']['_embedded']['bitstreams']:
            files.append({'bundle': bd['name'], 'name': bs['name'], 'bytes': bs['sizeBytes'], 'uuid': bs['uuid'], 'url': bs['_links']['content']['href']})
    for f in files:
        if f['bundle'] == 'TEXT':
            open(f"{OUT}/{it['uuid']}--{f['uuid']}.txt", 'wb').write(get(f['url'], raw=True))
    json.dump({'uuid': it['uuid'], 'files': files}, open(p, 'w'), ensure_ascii=False)
    return 'ok'
done = 0
with cf.ThreadPoolExecutor(8) as ex:
    for r in ex.map(lambda it: (lambda: one(it))(), items):
        done += 1
        if done % 250 == 0: print('bundles', done, len(items), flush=True)
print('finished', done)
