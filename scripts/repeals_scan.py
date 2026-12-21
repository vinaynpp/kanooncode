"""Find repeal clauses in every law's section text: sentences with 'hereby repealed'."""
import json, glob, re, collections
C = json.load(open('web/data/catalog.json')); F = C['f']
rows = {r[0]: dict(zip(F, r)) for r in C['rows']}
CIT = re.compile(r'((?:the\s+)?[A-Z][\w’\'(),.&\- ]{3,160}?),?\s*\((\d+|[IVXL]+)\s+of\s+(\d{4})\)')
out = []
for fn in sorted(glob.glob('web/data/text/*.json')):
    d = json.load(open(fn))
    for lid, L in d.items():
        for s in L.get('sec') or []:
            t = (s[2] or {}).get('en') or ''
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
