"""Fetch the text of India Code SCHEDULE items that belong to laws which repeal other laws."""
import json, glob, gzip, re, os, time, urllib.request, concurrent.futures as cf
API = "https://indiacode.gov.in/server/api"
C = json.load(open('web/data/catalog.json')); F = C['f']
rows = {r[0]: dict(zip(F, r)) for r in C['rows']}
by_handle = {r['url'].rsplit('/handle/', 1)[-1]: lid for lid, r in rows.items()}
act_to_law = {}
for coll in ['ACT', 'CENTRAL_ORDINANCE', 'REGULATION_US_240', 'ACTS_NOT_ENFORCED', 'REPEAL_ACTS']:
    for fn in glob.glob(f'raw/search/{coll}/*/*.json.gz'):
        for o in json.loads(gzip.open(fn).read())['_embedded']['searchResult']['_embedded']['objects']:
            it = o['_embedded']['indexableObject']; m = it['metadata']
            aid = (m.get('dc.identifier.act_id') or [{}])[0].get('value')
            if aid and it['handle'] in by_handle: act_to_law[aid] = by_handle[it['handle']]
clauses = json.load(open('out/repeal_clauses.json'))
want = {c['by'] for c in clauses if c['schedule']} | {lid for lid, r in rows.items() if re.search(r'repeal', r['title'], re.I)}
scheds = []
for fn in glob.glob('raw/search/SCHEDULE/*/*.json.gz'):
    for o in json.loads(gzip.open(fn).read())['_embedded']['searchResult']['_embedded']['objects']:
        it = o['_embedded']['indexableObject']; m = it['metadata']
        aid = (m.get('dc.identifier.act_id') or [{}])[0].get('value'); lid = act_to_law.get(aid)
        if lid in want: scheds.append({'law': lid, 'uuid': it['uuid'], 'handle': it['handle'], 'title': it['name'],
                                       'order': (m.get('dc.identifier.order_number') or [{}])[0].get('value')})
print('laws wanted', len(want), 'schedules', len(scheds), flush=True)
os.makedirs('raw/schedules', exist_ok=True)
def get(url, tries=6):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'kanooncode-harvester'}), timeout=60) as r: return r.read()
        except Exception as e:
            time.sleep(2 * (k + 1))
    raise RuntimeError(url)
def one(s):
    p = f"raw/schedules/{s['uuid']}.json"
    if os.path.exists(p): return 'cached'
    b = json.loads(get(f"{API}/core/items/{s['uuid']}/bundles?embed=bitstreams"))
    s['files'] = []
    for bd in b['_embedded']['bundles']:
        for bs in bd['_embedded']['bitstreams']['_embedded']['bitstreams']:
            f = {'bundle': bd['name'], 'name': bs['name'], 'url': bs['_links']['content']['href']}
            if bd['name'] == 'TEXT': f['text'] = get(f['url']).decode('utf-8', 'replace')
            s['files'].append(f)
    json.dump(s, open(p, 'w'), ensure_ascii=False)
    return 'ok'
with cf.ThreadPoolExecutor(6) as ex:
    res = list(ex.map(lambda s: (lambda: one(s))() if True else None, scheds))
print({r: res.count(r) for r in set(res)})
