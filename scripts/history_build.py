"""Add status, repeal history and repealed-law records to the web data.

Reads web/data/catalog.json (from build_all.py), out/repeals.json (repeals_build.py) and India Code search metadata.
Writes web/data/catalog.json (adds column 'st', appends records for repealed laws not on India Code; existing row
order is kept because the Ask AI index refers to rows by position) and web/data/history.json.
Status codes: r repealed, p repealed in some states only, o ordinance ceased (Constitution art. 123(2) / 213(2)),
n not yet in force (India Code 'Acts not enforced'), c listed as current on India Code, u India Code gives no status.
"""
import json, glob, gzip, re, datetime
CAT = 'web/data/catalog.json'
C = json.load(open(CAT)); F = C['f']
if 'st' in F:  # re-run: drop previous additions
    n0 = C.get('n_indiacode', len(C['rows'])); C['rows'] = [r[:F.index('st')] for r in C['rows'][:n0]]; F = C['f'] = F[:F.index('st')]
rows = {r[0]: dict(zip(F, r)) for r in C['rows']}
RP = json.load(open('out/repeals.json'))
CONST = "https://indiacode.gov.in/handle/123456789/492360"
by_handle = {r['url'].rsplit('/handle/', 1)[-1]: lid for lid, r in rows.items()}
ic_rep, not_enf = {}, set()
for coll in ['ACT', 'CENTRAL_ORDINANCE', 'REGULATION_US_240', 'ACTS_NOT_ENFORCED', 'REPEAL_ACTS']:
    for fn in glob.glob(f'raw/search/{coll}/*/*.json.gz'):
        for o in json.loads(gzip.open(fn).read())['_embedded']['searchResult']['_embedded']['objects']:
            it = o['_embedded']['indexableObject']; lid = by_handle.get(it['handle'])
            if not lid: continue
            v = [x['value'] for x in it['metadata'].get('dc.identifier.repealed', [])]
            ic_rep[lid] = v[0].lower() if v else None
            if coll == 'ACTS_NOT_ENFORCED': not_enf.add(lid)
# events, best first: whole repeals before partial ones, central repealers before state copies
ev = sorted(RP['events'], key=lambda e: (e['type'] != 'repealed', rows.get(e['by'], {}).get('jur') != 'central'))
hist = {}
def H(lid): return hist.setdefault(lid, {'ev': [], 'repeals': []})
seen = set()
for e in ev:
    k = (e['law'], re.sub(r'\W+', '', e['by_title'].lower()), e['type'])
    if k in seen: continue
    seen.add(k)
    if e['type'] == 'repealed_in_part' and any(x[0] == 'repealed' for x in H(e['law'])['ev']): continue
    H(e['law'])['ev'].append([e['type'], e['by'], e['by_title'], e['source_url'], e['how'], e['text'], e.get('in_jur')])
    H(e['by'])['repeals'].append([e['law'], e['type'], e.get('in_jur')])
stub_ids = [s['id'] for s in RP['stubs']]
titles = {**{lid: r['title'] for lid, r in rows.items()}, **{s['id']: s['title'] for s in RP['stubs']}}
for h in hist.values():
    h['repeals'] = [[l, titles.get(l, l), t, j] for l, t, j in h['repeals']]
today = datetime.date(2026, 12, 21)
def status(lid, r):
    h = hist.get(lid, {})
    if any(x[0] == 'repealed' for x in h.get('ev', [])): return 'r', h['ev'][0][3]
    if r['type'] == 'ordinance': return 'o', CONST
    if lid in not_enf: return 'n', r['url']
    if any(x[0] == 'repealed_in_part' for x in h.get('ev', [])): return 'p', h['ev'][0][3]
    if ic_rep.get(lid) == 'false': return 'c', r['url']
    return 'u', r['url']
F.append('st'); F.append('stsrc')
for row in C['rows']:
    s, src = status(row[0], rows[row[0]]); row.append(s); row.append(src)
C['n_indiacode'] = len(C['rows'])
for s in RP['stubs']:
    h = hist.get(s['id'], {'ev': []})
    src = h['ev'][0][3] if h['ev'] else ''
    rec = {'id': s['id'], 'type': s['type'], 'jur': s['jur'], 'year': s['year'], 'num': s['num'] or '', 'title': s['title'], 'ministry': '',
           'sectors': [], 'repealed': True, 'nsec': 0, 'langs': [], 'shard': None, 'url': src, 'enacted': None, 'kw': [],
           'st': 'r' if any(x[0] == 'repealed' for x in h['ev']) else 'p', 'stsrc': src}
    C['rows'].append([rec[k] for k in F])
# keep the old 'repealed' column meaningful for filters and the AI search penalty
ri, si = F.index('repealed'), F.index('st')
for row in C['rows']: row[ri] = row[si] in ('r', 'o')
C['status'] = {'r': 'Repealed', 'p': 'Repealed in some states', 'o': 'Ordinance, ceased to operate', 'n': 'Not yet in force',
               'c': 'Current on India Code', 'u': 'Status not stated'}
C['history_checked'] = '2026-12-21'
json.dump(C, open(CAT, 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump(hist, open('web/data/history.json', 'w'), ensure_ascii=False, separators=(',', ':'))
import collections
print(collections.Counter(r[si] for r in C['rows']), 'rows', len(C['rows']), 'history', len(hist))
