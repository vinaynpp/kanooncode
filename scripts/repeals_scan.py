"""Find repeal clauses in every law's section text: sentences with 'hereby repealed'."""
import json, glob, re, collections, os
C = json.load(open('web/data/catalog.json')); F = C['f']
rows = {r[0]: dict(zip(F, r)) for r in C['rows'][:C.get('n_indiacode', len(C['rows']))]}
CIT = re.compile(r'((?:the\s+)?[A-Z][\w’\'(),.&\- ]{3,160}?),?\s*\((\d+|[IVXL]+)\s+of\s+(\d{4})\)')
out = []
for fn in sorted(f for f in glob.glob('web/data/text/*.json') if 'central-rep' not in f and 'central-old' not in f):
    d = json.load(open(fn))
    for lid, L in d.items():
        if lid not in rows: continue
        units = [(s[0], (s[2] or {}).get('en') or '', s[4]) for s in L.get('sec') or []]
        if not units:  # no section records: scan the full text (and the PDF text fetched for repeal laws with no text)
            ft = (L.get('full') or {}).get('en') or ''
            pdf_txt = f"raw/repeal_pdfs/{lid.strip('/').replace('/', '_')}.txt"
            if len(ft) < 300 and os.path.exists(pdf_txt): ft = open(pdf_txt).read()
            units = [('full text', ft, rows[lid]['url'])]
        for num, t, url in units:
            s = [num, None, None, None, url]
            if 'repeal' not in t.lower(): continue
            for sent in re.split(r'(?<=[.;:])\s+(?=[A-Z(])', t.replace('\n', ' ')):
                if not re.search(r'(is|are|shall stand|stand|shall be|be)\s+(hereby\s+)?repealed', sent, re.I): continue
                cits = CIT.findall(sent)
                sched = bool(re.search(r'Schedule', sent))
                out.append({'by': lid, 'sec': s[0], 'url': s[4], 'sentence': sent[:600], 'cits': cits, 'schedule': sched,
                            'application': bool(re.search(r'in (its|their) application to', sent, re.I))})
json.dump(out, open('/home/user/kc/out/repeal_clauses.json', 'w'), ensure_ascii=False, indent=0)
c = collections.Counter()
for o in out: c['clauses'] += 1; c['with cits'] += bool(o['cits']); c['cit count'] += len(o['cits']); c['schedule'] += o['schedule']; c['by laws'] += 0
print(c, len({o['by'] for o in out}))
for o in out[:8]: print(o['by'], o['sec'], o['cits'][:3], o['sentence'][:200])
