"""Add India Code's 'Repeal Acts' / 'Spent Acts' collections and the old criminal codes to the web data.

Run after history_build.py. Upgrades repealed-law records to carry text, adds the ones not yet traced,
records each India Code repeal note ("Rep., Act 8 of 1868") as a history event with its India Code link,
and writes text shards web/data/text/central-rep-NNN.json and central-old.json.
"""
import json, glob, re, os, html, collections
SITE = "https://indiacode.gov.in"
CAT = 'web/data/catalog.json'
C = json.load(open(CAT)); F = C['f']; I = {k: j for j, k in enumerate(F)}
H = json.load(open('web/data/history.json'))
by_id = {r[0]: r for r in C['rows']}
ic_ids = {r[0] for r in C['rows'][:C['n_indiacode']]}  # laws India Code also lists as current: keep their own text and page
def norm(t):
    t = t.lower().replace("&", " and "); t = re.sub(r"\b(the|act|code|regulation|ordinance|\d{4})\b", " ", t)
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t).split())
by_num = {(r[I['jur']], str(r[I['year']]), str(r[I['num']]).lower(), r[I['type']]): r[0] for r in C['rows'] if r[I['num']]}
by_title = collections.defaultdict(list)
for r in C['rows']: by_title[(r[I['jur']], norm(r[I['title']]))].append(r[0])
ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100}
def roman(s):
    n = 0
    for a, b in zip(s, s[1:] + ' '): n += -ROMAN[a] if ROMAN.get(b, 0) > ROMAN[a] else ROMAN[a]
    return n
NUM = re.compile(r"\b(?:Act\s+|No\.?\s*)?(\d{1,4}[A-Z]?|[IVXLC]+)\s+of\s+(\d{4})")
def parse(name):
    name = html.unescape(name).strip().strip('"')
    m = NUM.search(name)
    if not m: return None
    num, year = m.group(1), m.group(2)
    if re.fullmatch(r"[IVXLC]+", num): num = str(roman(num))
    title = re.sub(r"[\s,(]+$", "", name[:m.start()]).strip()
    if not re.search(r"\d{4}$", title): title = f"{title}, {year}"
    note = name[m.end():].strip(" ,()")
    return {'title': title, 'num': num, 'year': int(year), 'note': note}
def repealer(note):
    """First 'Act N of YYYY' in the note, central unless a state abbreviation comes right before it."""
    m = re.search(r"(?:(Bom|Ben|Mad|U\.P|Bih|Pun|Ori|C\.P|Assam|Burma|Reg)\.?\s*)?(?:Act,?\s*)?(\d{1,4})\s+of\s+(\d{4})", note)
    if not m: return None
    if m.group(1): return None  # a provincial Act: kept as text only
    return by_num.get(('central', m.group(3), m.group(2), 'act'))
items = json.load(open('raw/repeal_acts/items.json'))
seen = set(); items = [i for i in items if not (i['uuid'] in seen or seen.add(i['uuid']))]
texts, added, upgraded, skipped = {}, 0, 0, 0
pending = []
JUR = {'CENTRAL': 'central', 'Maharashtra': 'mh', 'Uttar Pradesh': 'up'}
for it in items:
    p = parse(it['name']); bp = f"raw/repeal_acts/{it['uuid']}.json"
    if not p or not os.path.exists(bp): skipped += 1; continue
    jur = JUR.get(it['community'], 'central')
    files = json.load(open(bp))['files']
    txt = ""
    for f in files:
        tp = f"raw/repeal_acts/{it['uuid']}--{f['uuid']}.txt"
        if f['bundle'] == 'TEXT' and os.path.exists(tp): txt = open(tp, encoding='utf-8', errors='replace').read()
    pdfs = [[f['name'], 'en', f['url']] for f in files if f['bundle'] == 'ORIGINAL']
    page = f"{SITE}/handle/{it['handle']}"
    typ = 'regulation' if re.search(r"Regulation", p['title']) and not re.search(r"\bAct\b", p['title']) else 'act'
    lid = f"/in/{jur}/{typ}/{p['year']}/{p['num']}"
    tgt = None
    if lid in by_id and not by_id[lid][I['shard']]: tgt = lid  # a repealed-law record already traced from another law
    elif lid in by_id:
        r = by_id[lid]
        if norm(r[I['title']]) != norm(p['title']): lid += "-r"  # number already used by another law in the catalogue
        else: tgt = lid
    if tgt is None:
        cand = [x for x in by_title.get((jur, norm(p['title'])), []) if str(by_id[x][I['year']]) == str(p['year']) and not by_id[x][I['shard']]]
        tgt = cand[0] if cand else None
    spent = it['collection'] == 'Spent Acts'
    if tgt is None:
        while lid in by_id: lid += "-r"
        row = [None] * len(F)
        vals = {'id': lid, 'type': typ, 'jur': jur, 'year': p['year'], 'num': p['num'], 'title': p['title'], 'ministry': '', 'sectors': [], 'repealed': True,
                'nsec': 0, 'langs': ['en'] if txt else [], 'shard': None, 'url': page, 'enacted': None, 'kw': [], 'st': 's' if spent else 'r', 'stsrc': page}
        for k, v in vals.items(): row[I[k]] = v
        C['rows'].append(row); by_id[lid] = row; tgt = lid; added += 1
    else: upgraded += 1
    row = by_id[tgt]
    if tgt not in ic_ids: row[I['url']] = page
    if spent: row[I['st']] = 's'
    elif row[I['st']] != 'r': row[I['st']] = 'r'
    row[I['stsrc']] = page; row[I['repealed']] = True
    if txt and tgt not in ic_ids: row[I['langs']] = ['en']
    pending.append((tgt, p['note'], page, spent))
    if tgt in ic_ids: continue
    texts[tgt] = {'lt': '', 'pre': {}, 'dates': {}, 'sec': [], 'full': {'en': txt} if txt else {}, 'fullsrc': {'en': f"text extracted by India Code from {pdfs[0][0]}"} if txt and pdfs else {},
                  'docs': pdfs, 'rel': [], 'flags': ["repealed law: text as published on India Code's Repeal Acts collection"]}
# repeal notes, resolved once every record exists, so a repealing Act that is itself repealed can be linked
by_num.update({(r[I['jur']], str(r[I['year']]), str(r[I['num']]).lower(), r[I['type']]): r[0] for r in C['rows'] if r[I['num']]})
for tgt, note, page, spent in pending:
    h = H.setdefault(tgt, {'ev': [], 'repeals': []})
    by = repealer(note)
    if by == tgt: by = None
    if not any(e[3] == page for e in h['ev']):
        h['ev'].insert(0, ['spent' if spent else 'repealed', by, by_id[by][I['title']] if by else note, page,
                           "India Code's Spent Acts collection" if spent else "India Code's Repeal Acts collection", f"India Code note: {note}" if note else '', None])
    if by and not any(x[0] == tgt for x in H.setdefault(by, {'ev': [], 'repeals': []})['repeals']): H[by]['repeals'].append([tgt, by_id[tgt][I['title']], 'repealed', None])
# the old criminal codes, from state police PDFs
OC = json.load(open('out/old_codes.json'))
for lid, o in OC.items():
    if lid not in by_id: continue
    row = by_id[lid]; row[I['nsec']] = len(o['sec']); row[I['langs']] = ['en']; row[I['shard']] = 'central-old'
    texts[lid] = {'lt': '', 'pre': {}, 'dates': {}, 'sec': [[n, {'en': h}, {'en': t}, None, o['src']] for n, h, t in o['sec']], 'full': {},
                  'fullsrc': {}, 'docs': [[o['src'].rsplit('/', 1)[-1], 'en', o['src']]], 'rel': [],
                  'flags': [f"India Code no longer carries this repealed law. Text is from the PDF published by {o['publisher']} (Government), split into sections automatically. It may not show every amendment made before repeal on 1 July 2024."]}
# shards
old = {k: v for k, v in texts.items() if by_id[k][I['shard']] == 'central-old'}
json.dump(old, open('web/data/text/central-old.json', 'w'), ensure_ascii=False, separators=(',', ':'))
rest = sorted((k for k in texts if k not in old), key=lambda k: (by_id[k][I['year']], k))
shard, size, n = {}, 0, 0
names = []
for k in rest:
    b = len(json.dumps(texts[k], ensure_ascii=False))
    if size + b > 12_000_000 and shard:
        nm = f"central-rep-{n:03d}"; json.dump(shard, open(f"web/data/text/{nm}.json", 'w'), ensure_ascii=False, separators=(',', ':')); names.append(nm); shard, size, n = {}, 0, n + 1
    shard[k] = texts[k]; size += b; by_id[k][I['shard']] = f"central-rep-{n:03d}"
if shard:
    nm = f"central-rep-{n:03d}"; json.dump(shard, open(f"web/data/text/{nm}.json", 'w'), ensure_ascii=False, separators=(',', ':')); names.append(nm)
C['shards'].setdefault('central', [])
C['shards']['central'] = [s for s in C['shards']['central'] if not s.startswith('central-rep') and s != 'central-old'] + ['central-old'] + names
C['status']['s'] = 'Spent (no longer has any effect)'
json.dump(C, open(CAT, 'w'), ensure_ascii=False, separators=(',', ':'))
json.dump(H, open('web/data/history.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print({'added': added, 'upgraded': upgraded, 'skipped': skipped, 'shards': names, 'rows': len(C['rows'])})
