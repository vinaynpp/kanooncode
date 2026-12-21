"""Build repeal events and stub records for repealed laws from India Code texts.

Inputs: web/data/catalog.json, web/data/text/*.json (section and full text),
out/repeal_clauses.json (repeals_scan.py), raw/schedules/*.json (repeal_schedules_fetch.py).
Output: out/repeals.json = {"events": [...], "stubs": [...], "stats": {...}}
Every event keeps the source link (India Code section or schedule page) and the matched text.
"""
import json, glob, re, collections, os
C = json.load(open('web/data/catalog.json')); F = C['f']
rows = {r[0]: dict(zip(F, r)) for r in C['rows'][:C.get('n_indiacode', len(C['rows']))]}
SITE = "https://indiacode.gov.in"
STATE_HINT = [(r"\bU\.\s?P\.|\bUP\b|United Provinces|Uttar Pradesh", "up"), (r"\bOrissa\b|\bOdisha\b|\bOri\.", "od"), (r"\bBihar\b|\bBih\.", "br"),
              (r"\bBengal\b|\bBen\.", "wb"), (r"\bMadras\b|Tamil Nadu|\bT\.N\.", "tn"), (r"\bMysore\b|Karnataka|\bKar\.", "ka"),
              (r"\bKerala\b|Travancore|Cochin", "kl"), (r"\bPunjab\b|\bPun\.", "pb"), (r"Himachal|\bH\.P\.", "hp"), (r"Rajasthan|\bRaj\.", "rj"),
              (r"Andhra|Hyderabad|\bA\.P\.", "ap"), (r"\bAssam\b", "as"), (r"Madhya Pradesh|\bM\.P\.|Madhya Bharat|Central Provinces|\bC\.P\.", "mp"),
              (r"Gujarat|\bGuj\.", "gj"), (r"Maharashtra|\bMah\.", "mh"), (r"Haryana", "hr"), (r"Jammu|Kashmir", "jk"), (r"Goa\b", "ga"),
              (r"Manipur", "mn"), (r"Meghalaya", "ml"), (r"Tripura", "tr"), (r"Nagaland", "nl"), (r"Mizoram", "mz"), (r"Sikkim", "sk"),
              (r"Arunachal", "ar"), (r"Uttarakhand|Uttaranchal", "uk"), (r"Jharkhand", "jh"), (r"Chhattisgarh", "cg"), (r"Telangana", "tg"),
              (r"Delhi", "dl"), (r"Puducherry|Pondicherry", "py"), (r"Central Act|\bCentral\b", "central")]
ROMAN = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100}
def roman(s):
    n = 0
    for a, b in zip(s, s[1:] + ' '): n += -ROMAN[a] if ROMAN.get(b, 0) > ROMAN[a] else ROMAN[a]
    return n
SMALL = r"(?:of|and|the|for|in|on|to|by|with|under|or|from|at|as|its|into|upon|&)"
WORD = r"(?:[A-Z(\[][\w’'().&\-\]/]*|" + SMALL + r")"
CITE = re.compile(r"\b(The\s(?:" + WORD + r"\s+){0,22}?(?:Act|Code|Regulation|Ordinance|Sanhita|Adhiniyam))\b\.?\s*,?\s*(\d{4})?\s*(?:\(([^()]{0,60}?)\b(\d+|[IVXLC]+)\s+of\s+(\d{4})\))?")
def norm(t):
    t = t.lower().replace("&", " and "); t = re.sub(r"\b(the|act|code|regulation|ordinance|\d{4})\b", " ", t)
    return " ".join(re.sub(r"[^a-z0-9]+", " ", t).split())
idx_t, idx_n = collections.defaultdict(list), {}
for lid, r in rows.items():
    idx_t[(r['jur'], norm(r['title']))].append(lid)
    if r['num'] and r['year']: idx_n[(r['jur'], str(r['year']), str(r['num']).lower())] = lid
CITE2 = re.compile(r"\b(The\s+Code\s+of\s+(?:[A-Z][a-z]+\s?){1,4}?)\s*,\s*(\d{4})\s*(?:\(([^()]{0,60}?)\b(\d+|[IVXLC]+)\s+of\s+(\d{4})\))?")
def cites(text):
    out = []
    for m in list(CITE.finditer(text)) + list(CITE2.finditer(text)):
        title, y1, pre, num, y2 = m.groups()
        if not (y1 or y2): continue
        before = text[max(0, m.start() - 25):m.start()]
        if re.search(r"section\s+[\w()]+\s+of\s*$|provisions? of\s*$", before, re.I): continue  # "section 6 of the General Clauses Act"
        if re.search(r"General Clauses", title): continue
        year = y1 or y2
        if num and re.fullmatch(r"[IVXLC]+", num): num = str(roman(num))
        hint = next((j for p, j in STATE_HINT if pre and re.search(p, pre)), None) or next((j for p, j in STATE_HINT[:-1] if re.search(p, title)), None)
        out.append({'title': re.sub(r"\s+", " ", title).strip(), 'year': year, 'nyear': (y2 if num and y2 else year), 'num': num, 'hint': hint, 'raw': m.group(0)[:200]})
    return out
def kind(title):
    return 'regulation' if re.search(r"Regulation\W*$", title, re.I) else 'ordinance' if re.search(r"Ordinance\W*$", title, re.I) else 'act'
def similar(a, b):
    a, b = set(norm(a).split()), set(norm(b).split())
    return len(a & b) / max(1, len(a | b))
def match(c, jur):
    # Same title (normalised) and year, or same number and year with a similar title; never across law types.
    for j in dict.fromkeys([c['hint'], jur, 'central']):
        if not j: continue
        hits = [h for h in idx_t.get((j, norm(c['title'])), []) if str(rows[h]['year']) in (c['year'], c['nyear']) and rows[h]['type'] == kind(c['title'])]
        if hits: return hits[0]
        h = idx_n.get((j, c['nyear'], (c['num'] or '').lower()))
        if h and rows[h]['type'] == kind(c['title']) and similar(rows[h]['title'], c['title']) >= 0.5: return h
    return None
UT_NOLEG = {'an', 'ch', 'dd', 'dn', 'la', 'ld'}  # union territories without a legislature: the laws they cite are central laws
events, stubs = [], {}
def add(by, c, src_url, how, context, partial):
    by_r = rows[by]
    if norm(c['title']) == norm(by_r['title']) and c['year'] == str(by_r['year']): return
    if re.search(r"\b(Amendment|Repealing)\b", by_r['title']) is None and int(c['year']) > int(by_r['year'] or 9999) + 1: return  # can't repeal a later law
    tgt = match(c, by_r['jur'])
    if tgt and by_r['jur'] != 'central' and rows[tgt]['jur'] != by_r['jur']: partial = True  # a state can only repeal another law within its own territory
    if tgt is None:
        j = c['hint'] or ('central' if by_r['jur'] in UT_NOLEG else by_r['jur'])
        typ = 'regulation' if re.search(r"Regulation$", c['title']) else 'ordinance' if re.search(r"Ordinance$", c['title']) else 'act'
        key = (j, norm(c['title']), c['year'])
        if key not in stubs:
            num = c['num'] or "t-" + "-".join(norm(c['title']).split()[:6])
            sid = f"/in/{j}/{typ}/{c['nyear']}/{num}"
            while sid in rows or sid in {v['id'] for v in stubs.values()}: sid += "-x"  # number already used by another law in the catalogue
            stubs[key] = {'id': sid, 'jur': j, 'type': typ, 'year': int(c['nyear']), 'num': c['num'],
                          'title': c['title'] if re.search(r"\d{4}$", c['title']) else f"{c['title']}, {c['year']}"}
        tgt = stubs[key]['id']
    events.append({'law': tgt, 'type': 'repealed_in_part' if partial else 'repealed', 'in_jur': by_r['jur'] if partial else None, 'by': by, 'by_title': by_r['title'],
                   'source_url': src_url, 'how': how, 'text': context[:500], 'cited_as': c['raw']})
# 1. "is hereby repealed" clauses in section text
for cl in json.load(open('out/repeal_clauses.json')):
    for c in cites(cl['sentence']):
        add(cl['by'], c, cl['url'] or rows[cl['by']]['url'], 'repeal clause in section ' + str(cl['sec']), cl['sentence'], cl['application'])
# 2. India Code schedule items of repealing laws
sched_laws = set()
for fn in glob.glob('raw/schedules/*.json'):
    s = json.load(open(fn)); t = "\n".join(f.get('text', '') for f in s['files'] if f['bundle'] == 'TEXT')
    head = (s['title'] + " " + t[:600])
    if not re.search(r"repeal", head, re.I) or re.search(r"^\s*AMENDMENTS?\b", t[:400].strip(), re.I) and not re.search(r"repeal", t[:400], re.I): continue
    sched_laws.add(s['law']); flat = re.sub(r"\s+", " ", t)
    for c in cites(flat):
        add(s['law'], c, f"{SITE}/handle/{s['handle']}", f"{s['title'].strip()} (schedule)", c['raw'], bool(re.search(r"in its application to", c['raw'])))
# 3. Repealing laws whose schedule is only inside their own text (mostly state Acts split from PDFs)
for fn in sorted(f for f in glob.glob('web/data/text/*.json') if 'central-rep' not in f and 'central-old' not in f):
    d = json.load(open(fn))
    for lid, L in d.items():
        if lid in sched_laws or not re.search(r"repeal", rows[lid]['title'], re.I): continue
        t = (L.get('full') or {}).get('en') or "\n".join((s[2] or {}).get('en', '') for s in L.get('sec') or [])
        pdf_txt = f"raw/repeal_pdfs/{lid.strip('/').replace('/', '_')}.txt"
        if len(t) < 300 and os.path.exists(pdf_txt): t = open(pdf_txt).read()
        i = t.upper().find('SCHEDULE')
        if i < 0: continue
        flat = re.sub(r"\s+", " ", t[i:])
        for c in cites(flat):
            add(lid, c, rows[lid]['url'], 'schedule in the text of the repealing law', c['raw'], bool(re.search(r"in its application to", c['raw'])))
# a state-level stub for a law that also exists as a central law is the central law, repealed in that state only
central_by = {(norm(r['title']), str(r['year'])): lid for lid, r in rows.items() if r['jur'] == 'central'}
central_by.update({(k[1], k[2]): v['id'] for k, v in stubs.items() if k[0] == 'central'})
redirect = {}
for k, v in list(stubs.items()):
    if k[0] != 'central' and (k[1], k[2]) in central_by:
        redirect[v['id']] = central_by[(k[1], k[2])]; del stubs[k]
for e in events:
    if e['law'] in redirect:
        e['law'] = redirect[e['law']]
        if rows[e['by']]['jur'] != 'central' and rows[e['by']]['jur'] not in UT_NOLEG: e['type'], e['in_jur'] = 'repealed_in_part', rows[e['by']]['jur']
# de-duplicate events
seen, ev = set(), []
for e in events:
    k = (e['law'], e['by'], e['type'])
    if k not in seen: seen.add(k); ev.append(e)
st = collections.Counter(e['type'] for e in ev)
known = {e['law'] for e in ev if e['law'] in rows and e['type'] == 'repealed'}
stats = {'events': len(ev), **st, 'catalog_laws_repealed': len(known), 'stub_records': len(stubs),
         'stubs_pre_1947': sum(1 for s in stubs.values() if s['year'] < 1947), 'stub_jurisdictions': dict(collections.Counter(s['jur'] for s in stubs.values()).most_common())}
json.dump({'events': ev, 'stubs': list(stubs.values()), 'stats': stats}, open('out/repeals.json', 'w'), ensure_ascii=False, indent=0)
print(json.dumps(stats, indent=1))
