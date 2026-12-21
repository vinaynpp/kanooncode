"""Write web/data/citations.csv: every source link the site uses, one row each."""
import json, glob, csv, gzip, io
C = json.load(open('web/data/catalog.json')); F = C['f']
rows = [dict(zip(F, r)) for r in C['rows']]
H = json.load(open('web/data/history.json'))
M = json.load(open('web/data/mapping.json'))
out = io.StringIO(); w = csv.writer(out)
w.writerow(['source_kind', 'law_id', 'law_title', 'what', 'url'])
n = 0
def put(*a):
    global n; w.writerow(a); n += 1
for r in rows:
    if r['shard']: put('Government (India Code)', r['id'], r['title'], 'law page', r['url'])
    if r['stsrc'] and r['stsrc'] != r['url']: put('Government', r['id'], r['title'], 'status: ' + C['status'][r['st']], r['stsrc'])
for lid, h in H.items():
    for e in h['ev']: put('Government (India Code)', lid, '', f"{e[0]} by {e[2]} ({e[4]})", e[3])
for fn in sorted(glob.glob('web/data/text/*.json')):
    for lid, L in json.load(open(fn)).items():
        for d in L.get('docs') or []: put('Government (India Code)', lid, '', f"PDF ({d[1] or 'language unknown'}) {d[0]}", d[2])
        for s in L.get('sec') or []:
            if s[4]: put('Government (India Code)', lid, '', f"section {s[0]}", s[4])
        for rl in L.get('rel') or []: put('Government (India Code)', lid, '', f"{rl[0]}: {rl[1]}", rl[3])
B = json.load(open('web/data/bills.json')); BF = {k: i for i, k in enumerate(B['f'])}
for h, u in B['pages'].items(): put('Government (sansad.in, Parliament of India)', '', '', f'{h} bills list', u)
for b in B['rows']:
    for lab, u in b[BF['files']]: put('Government (sansad.in, Parliament of India)', b[BF['id']], b[BF['title']], f'bill PDF: {lab}', u)
for u in M['source']['urls']: put('Government (BPR&D, Ministry of Home Affairs)', '', '', 'old to new criminal law table', u)
for kind, what, u in [('Government', 'Constitution of India, Articles 123 and 213', 'https://indiacode.gov.in/handle/123456789/492360'),
                      ('Non-government (Hugging Face)', 'search model', 'https://huggingface.co/Xenova/bge-small-en-v1.5'),
                      ('Non-government (Hugging Face)', 'chat models (MLC builds)', 'https://huggingface.co/mlc-ai'),
                      ('Non-government (jsDelivr)', 'WebLLM 0.2.89', 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm'),
                      ('Non-government (jsDelivr)', 'transformers.js 4.3.2', 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm'),
                      ('Non-government (Google)', 'fonts', 'https://fonts.google.com'),
                      ('Non-government', 'Tesseract OCR', 'https://github.com/tesseract-ocr/tesseract')]:
    put(kind, '', '', what, u)
data = out.getvalue().encode('utf-8')
open('web/data/citations.csv', 'wb').write(data)
C['n_citations'] = n
json.dump(C, open('web/data/catalog.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(n, 'links', len(data) // 1048576, 'MB', len(gzip.compress(data, 9)) // 1048576, 'MB gz')
