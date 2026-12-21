"""Build web/data/bills.json from the raw sansad.in bill lists (raw/bills/).

Each bill becomes one row. Assented bills are linked to their Act in the catalogue
by Act number and year; amendment bills are matched to the Act they amend by title
(marked as a title match). Run after past_laws_build.py and before citations_build.py.
"""
import json, glob, re, collections, datetime

C = json.load(open('web/data/catalog.json')); F = {k: i for i, k in enumerate(C['f'])}
ids = {r[F['id']] for r in C['rows']}
recs = []
for h in ('lok', 'rajya'):
    for f in sorted(glob.glob(f'raw/bills/{h}/page-*.json')):
        recs += json.load(open(f))['records']
meta = json.load(open('raw/bills/meta.json'))

def iso(s):
    if not s: return None
    s = s.strip()
    m = re.match(r'(\d{4})-(\d\d)-(\d\d)', s)
    if m: return '-'.join(m.groups())
    m = re.match(r'(\d\d)/(\d\d)/(\d{4})$', s)
    if m: return f'{m[3]}-{m[2]}-{m[1]}'
    return s
clean = lambda s: re.sub(r'\s+', ' ', s or '').strip() or None

ST = {'Pending': 'pe', 'Passed': 'pa', 'Part-discussed': 'pd', 'Assented': 'as', 'Lapsed': 'la',
      'Withdrawn': 'wd', 'Negatived': 'ng', 'Removed': 'rm', 'Repealed': 'rp', None: 'ns'}
LABEL = {'pe': 'Pending in Parliament', 'pa': 'Passed (assent not shown on sansad.in)', 'pd': 'Part-discussed',
         'as': 'Assented, now an Act', 'la': 'Lapsed', 'wd': 'Withdrawn', 'ng': 'Negatived (voted down)',
         'rm': 'Removed from the list', 'rp': 'Repealed', 'ns': 'Status not stated'}
FILES = [('billIntroducedFile', 'As introduced'), ('billPassedInLSFile', 'As passed by Lok Sabha'),
         ('billPassedInRSFile', 'As passed by Rajya Sabha'), ('billPassedInBothHousesFile', 'As passed by both Houses'),
         ('errataFile', 'Errata'), ('reportFile', 'Committee report'), ('billGazettedFile', 'Gazette notification'),
         ('billSynopsisFile', 'Synopsis')]

# Central Acts by normalized title, for amendment matching
def nt(t):
    t = (t or '').lower().replace('&', 'and')
    t = re.sub(r',?\s*\d{4}\s*$', '', t.strip())
    t = re.sub(r'^the\s+', '', t)
    return re.sub(r'[^a-z0-9]+', ' ', t).strip()
acts = collections.defaultdict(list)
for r in C['rows']:
    if r[F['jur']] == 'central' and r[F['type']] == 'act' and r[F['year']]:
        acts[nt(r[F['title']])].append((r[F['year']], r[F['id']]))
AMD = re.compile(r'\s*\((?:[a-z\s-]*\s)?amendments?(?:\s(?:and|&)\s[^)]*)?\)|\s+(?:[a-z\s-]*\s)?amendments?(?:\s(?:and|&)\s\w+)?$', re.I)
def amends(title, year):
    t = re.sub(r',?\s*\d{4}\s*$', '', title.strip().rstrip('.').strip())
    if not re.search(r'amendment', t, re.I): return None
    if re.match(r'(the\s+)?constitution\s*\(.*amendment\)\s*bill', t, re.I): return '/in/central/act/1950/1' if '/in/central/act/1950/1' in ids else None
    if re.search(r'constitution', t, re.I): return None
    t = re.sub(r'\s+bill$', '', t, flags=re.I)
    base = AMD.sub('', t)
    if base == t: return None
    c = [a for a in acts.get(nt(base + ' Act'), []) if a[0] <= year]
    return max(c)[1] if c else None

rows, seen = [], collections.Counter()
for r in recs:
    title = clean(r['billName']) or '(Title not given on sansad.in)'; house = 'LS' if r['billIntroducedInHouse'] == 'Lok Sabha' else 'RS'
    num = clean(r['billNumber']) or '?'; year = r['billYear']
    bid = f"/in/central/bill/{year}/{house.lower()}-{re.sub(r'[^A-Za-z0-9]+', '-', num).strip('-')}"
    seen[bid] += 1
    if seen[bid] > 1: bid += f'-x{seen[bid]}'
    st = ST.get(r['status'], 'ns')
    if r['billAssentedDate'] and st in ('pa', 'pe', 'ns'): st = 'as'  # sansad.in shows an assent date but has not updated the status
    act = None; linked = False
    if r['actNo'] and r['actNo'].strip() and r['actYear']:
        act = f"/in/central/act/{r['actYear']}/{r['actNo'].strip()}"; linked = act in ids
    files = [[lab, r[k]] for k, lab in FILES if r.get(k)]
    d = [iso(r['billIntroducedDate']), iso(r['billPassedInLSDate']), iso(r['billPassedInRSDate']),
         iso(r['referredToCommitteeDate']), iso(r['reportPresentedDate']), iso(r['billAssentedDate'])]
    typ = {'Government': 'G', 'Private Member': 'P'}.get(clean(r['billType']), '')
    rows.append([bid, house, num, year, title, typ, clean(r['billCategory']), clean(r['ministryName']), st,
                 clean(r['billIntroducedBy']), d, files, act, linked, amends(title, year) if year and title else None, r['status']])
rows.sort(key=lambda x: (x[10][0] or f'{x[3]}-00-00', x[0]), reverse=True)
out = {'retrieved': meta['fetched'], 'api': meta['api'],
       'pages': {'LS': 'https://sansad.in/ls/legislation/bills', 'RS': 'https://sansad.in/rs/legislation/bills'},
       'status': LABEL, 'f': ['id', 'house', 'num', 'year', 'title', 'type', 'cat', 'ministry', 'st', 'by',
                              'd', 'files', 'act', 'linked', 'amends', 'sst'], 'rows': rows}
json.dump(out, open('web/data/bills.json', 'w'), ensure_ascii=False, separators=(',', ':'))
c = collections.Counter(x[8] for x in rows)
print(len(rows), 'bills', dict(c), 'linked', sum(x[13] for x in rows), 'acts named', sum(1 for x in rows if x[12]),
      'amends matched', sum(1 for x in rows if x[14]), 'files', sum(len(x[11]) for x in rows))
C['n_bills'] = len(rows); C['bills_retrieved'] = meta['fetched']
json.dump(C, open('web/data/catalog.json', 'w'), ensure_ascii=False, separators=(',', ':'))
