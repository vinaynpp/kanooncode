"""Split the repealed IPC, CrPC and Evidence Act into sections from government-hosted PDF copies.

India Code no longer carries these three laws. The copies used are the PDFs published by state police
departments (Government): Maharashtra Police (IPC, CrPC) and Uttar Pradesh Police (Evidence Act).
They may not show every amendment made shortly before repeal on 1 July 2024; the site says so.
Output: out/old_codes.json {law_id: {"src": url, "sec": [[num, heading, text], ...], "full": text}}
"""
import json, re, subprocess
SRC = {
    '/in/central/act/1860/45': ('raw/oldcodes/ipc.pdf', 'https://www.mahapolice.gov.in/uploads/acts_rules/TheIndianPenalCode.pdf', 'Maharashtra Police, Government of Maharashtra'),
    '/in/central/act/1974/2': ('raw/oldcodes/crpc.pdf', 'https://www.mahapolice.gov.in/uploads/acts_rules/TheCodeOfCriminalProcedure1973.pdf', 'Maharashtra Police, Government of Maharashtra'),
    '/in/central/act/1872/1': ('raw/oldcodes/iea.pdf', 'https://www.uppolice.gov.in/Site-Content/uploaded-content/pdf/ieact.pdf', 'Uttar Pradesh Police, Government of Uttar Pradesh'),
}
HEAD = re.compile(r"(?<![\w(\[/.,-])(\d{1,3}[A-Z]{0,3})\.\s{0,3}([A-Z\"“][^\n]{1,260}?)\.\s{0,3}(?:-{1,2}|—|–)\s*")
PAIR = re.compile(r"(?<![\w(\[/.,-])(\d{1,3}[A-Z]{0,3})\.\s?([A-Z\"“][^.]{1,200}?)\.\s?\1\.\s?\2\.\s?(?:-{1,2}|—|–)?\s*")
def num_val(n): m = re.match(r"(\d+)([A-Z]*)", n); return int(m.group(1)), m.group(2)
def split(text):
    flat = re.sub(r"[ \t]+", " ", text.replace("\f", " ")).replace("\n", " ")
    flat = re.sub(r"\s{2,}", " ", flat)
    cands, last = [], 0
    ms = sorted(list(PAIR.finditer(flat)) + list(HEAD.finditer(flat)), key=lambda m: (m.start(), -m.end()))
    for m in ms:
        if cands and m.start() < cands[-1][3]: continue  # inside the label just taken
        n, suf = num_val(m.group(1))
        if n < last or n > last + 6 or (n == last and not suf): continue
        if cands and cands[-1][0] == m.group(1): continue
        cands.append((m.group(1), m.group(2).strip(), m.start(), m.end())); last = n
    secs = []
    for k, (num, head, s, e) in enumerate(cands):
        end = cands[k + 1][2] if k + 1 < len(cands) else len(flat)
        body = flat[e:end].strip()
        if k + 1 < len(cands):  # drop the repeated "N. Heading." label that precedes the next section in these PDFs
            nx = cands[k + 1]; body = re.sub(r"\s*" + re.escape(nx[0]) + r"\.\s*" + re.escape(nx[1][:40]) + r".*$", "", body)
        body = re.sub(r"(?<=[.;:])\s\d{1,4}(?=\s\()", "", body)  # PDF page numbers left between sub-sections
        body = re.sub(r"(?<=[.;:—-])\s(?=\((?:\d+[A-Z]?|[a-z]{1,4}|[ivx]+)\)\s)", "\n", body)  # a sub-section or clause after a sentence end starts a new line
        body = re.sub(r"\s(?=(Provided|Explanation|Illustrations?)\b)", "\n", body)
        secs.append([num, head, body])
    return flat, secs
out = {}
for lid, (pdf, url, pub) in SRC.items():
    t = subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout
    flat, secs = split(t)
    out[lid] = {'src': url, 'publisher': pub, 'sec': secs, 'full': t}
    nums = [s[0] for s in secs]
    print(lid, len(secs), nums[:5], nums[-5:])
json.dump(out, open('out/old_codes.json', 'w'), ensure_ascii=False)
