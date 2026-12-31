"""Parse the BPR&D correspondence tables (old criminal laws to new) from the official PDFs with pdfplumber.

Usage: python3 parse_mapping.py <folder with the three PDFs> <output .json or .json.gz>

On most BNSS and BSA pages the first row sits above the ruled lines, so pdfplumber leaves it out of the table.
Those rows are read from the word positions instead, using the column edges of the table below them.
"""
import gzip, json, re, sys
from collections import Counter

import pdfplumber

SPECS = [  # file, key, new law, old law, column order, id of the new law
    ("comparison_summary_BNS_to_IPC", "ipc_bns", "BNS", "IPC", ("new", "subject", "old", "summary"), "/in/central/act/2023/45"),
    ("comparison_summary_BNSS_to_CrPC", "crpc_bnss", "BNSS", "CrPC", ("new", "subject", "old", "summary"), "/in/central/act/2023/46"),
    ("comparison_summary_BSA_to_IEA", "iea_bsa", "BSA", "IEA", ("new", "old", "subject", "summary"), "/in/central/act/2023/47"),
]
HEADER = re.compile(r"^(BNS|BNSS|BSA)\b")


def clean(s):
    return re.sub(r"\s+", " ", (s or "").replace("\n", " ")).strip()


def row_above(page, table):
    """The four cells printed above the ruled table, or None."""
    layouts = Counter(tuple(round(c[0]) for c in r.cells if c) for r in table.rows)
    edges = max((e for e in layouts if len(e) == 4), key=layouts.get, default=None)
    if not edges:
        return None
    cells = [[], [], [], []]
    for line in page.crop((0, 0, page.width, table.bbox[1] + 1)).extract_text_lines(return_chars=False):
        for w in page.crop((0, max(0, line["top"] - 1), page.width, line["bottom"] + 1)).extract_words():
            if w["bottom"] > table.bbox[1] + 1:
                continue
            col = max([i for i, x in enumerate(edges) if w["x0"] >= x - 2], default=0)
            cells[col].append(w["text"])
    cells = [clean(" ".join(c)) for c in cells]
    return cells if any(cells) else None


def read(path, order):
    rows = []

    def add(cells):
        d = dict(zip(order, map(clean, cells)))
        if HEADER.match(d["new"]) or (not re.search(r"\d", d["new"]) and (d["new"] or not rows)):
            return
        if not d["new"] and rows:
            rows[-1]["summary"] = clean(rows[-1]["summary"] + " " + d["summary"])
        else:
            rows.append(d)

    with pdfplumber.open(path) as pdf:
        for n, page in enumerate(pdf.pages):
            tables = page.find_tables()
            if n and tables:
                first = row_above(page, tables[0])
                if first:
                    add(first)
            for t in tables:
                for r, box in zip(t.extract(), t.rows):
                    cells = [c for c in r if c is not None]
                    if len(r) >= 4 and len(cells) == 1:  # a summary split over several ruled lines
                        add(["" if o != "summary" else cells[0] for o in order])
                        continue
                    if len(r) == 4 and len(cells) == 3 and r[3] is None:  # the summary cell has no ruled box
                        x0, y0, x1, y1 = box.bbox
                        cells.append(page.crop((x1, y0, t.bbox[2], y1)).extract_text() or "")
                    if len(cells) > 4:
                        full = [c for c in cells if c != ""]
                        cells = full if len(full) == 4 else cells[-4:]
                    if len(cells) == 4:
                        add(cells)
    return rows


def main(folder, dest):
    out = {"source": {
        "publisher": "Bureau of Police Research & Development (BPR&D), Ministry of Home Affairs — correspondence tables prepared by CAPT Bhopal",
        "government": True,
        "urls": [f"https://keralaprisons.gov.in/userfiles/act-and-rules/{s[0]}.pdf" for s in SPECS]}}
    for fn, key, new, old, order, law in SPECS:
        out[key] = []
        for d in read(f"{folder}/{fn}.pdf", order):
            sec = d["new"].replace(" ", "")
            num = re.search(r"\d+", sec)
            out[key].append({
                "new_law": new, "new_section": sec, "new_id": f"{law}/sec_{num[0]}" if num else None,
                "old_law": old, "old_section": d["old"], "subject": d["subject"], "summary": d["summary"],
                "is_new_provision": bool(re.match(r"^(new|new sub- ?section|-|–|nil)?$", d["old"].lower()))})
        print(key, len(out[key]))
    data = json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode()
    with open(dest, "wb") as f:
        f.write(gzip.compress(data, 9, mtime=0) if dest.endswith(".gz") else data)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
