"""Add to mapping.json.gz the old sections that the BPR&D tables do not match to any new section.

Usage: python3 mapping_dropped.py data/mapping.json.gz data/text/central-old.json.gz
Run after parse_mapping.py. "dropped" lists those sections with their old headings and, where a source explains
what happened, a note. "old_text" lists the old sections whose text the site holds, so the page only links to those.
"""
import gzip, json, re, sys

OLD = {"ipc_bns": "/in/central/act/1860/45", "crpc_bnss": "/in/central/act/1974/2", "iea_bsa": "/in/central/act/1872/1"}
PRS = [["PRS Legislative Research, brief on the BNS (not government)",
        "https://prsindia.org/files/bills_acts/bills_parliament/2023/Legislistive_Brief-Bharatiya_Nyaya_Sanhita_2023.pdf"]]
NOTES = {("ipc_bns", "124A"): ("The BNS removes the offence of sedition. BNS 152 is a new offence of acts endangering the sovereignty, unity and integrity of India, which keeps some aspects of it.", ["152"]),
         ("ipc_bns", "309"): ("The general offence of attempting suicide is not kept. BNS 226 covers only an attempt made to compel or restrain a public servant.", ["226"]),
         ("ipc_bns", "377"): ("Not kept in the BNS. The Supreme Court had already read it down to exclude consensual acts between adults.", []),
         ("ipc_bns", "497"): ("Not kept in the BNS. The Supreme Court had already struck down the offence of adultery.", []),
         ("ipc_bns", "143"): ("The table has no row for this section. BNS 189(2) sets the punishment for being a member of an unlawful assembly.", ["189(2)"])}
SOURCES = {("ipc_bns", "143"): [["BNS section 189, India Code (government)", "#law-in-central-act-2023-45--s189"]]}
HEADINGS = {("ipc_bns", "143"): "Punishment for being a member of an unlawful assembly", ("ipc_bns", "311"): "Punishment for being a thug",
            ("ipc_bns", "16"): 'Definition of "Government of India" (already repealed)', ("ipc_bns", "165A"): "Already repealed by the Prevention of Corruption Act, 1988",
            ("iea_bsa", "2"): "Repeal of enactments (already repealed)"}


def sections(s):
    """Section numbers named in an "old section" cell, with ranges like "230 to 232" filled in."""
    s = re.sub(r"para\s*\d+|clause\s*-?\s*\d+|\(\s*\w+\s*\)", "", s, flags=re.I)
    s = re.sub(r"(\d+) to (\d+)", lambda m: " ".join(map(str, range(int(m[1]), int(m[2]) + 1))), s)
    return {a + b for a, b in re.findall(r"(\d+)-?([A-Z]{0,2})(?![a-z])", s)}


def main(mapping, old_text):
    d, texts = json.load(gzip.open(mapping)), json.load(gzip.open(old_text))
    d["dropped"], d["old_text"] = {}, {}
    for key, law in OLD.items():
        listed = set().union(*(sections(r["old_section"]) for r in d[key]))
        d["old_text"][key] = [s[0] for s in texts[law]["sec"]]
        d["dropped"][key] = []
        for s in texts[law]["sec"]:
            if s[0] in listed:
                continue
            head = HEADINGS.get((key, s[0])) or re.split(r"\.\s*(?:\d+\*?)?\[?\d+[A-Z]?\.|\.\s*\d+\*\[", (s[1] or {}).get("en", ""))[0].strip(' "')
            note, see = NOTES.get((key, s[0]), ("", []))
            d["dropped"][key].append({"old_section": s[0], "subject": head, "note": note, "see": see, "sources": SOURCES.get((key, s[0]), PRS) if note else []})
        print(key, [(x["old_section"], x["subject"]) for x in d["dropped"][key]])
    with open(mapping, "wb") as f:
        f.write(gzip.compress(json.dumps(d, ensure_ascii=False, separators=(",", ":")).encode(), 9, mtime=0))


if __name__ == "__main__":
    main(*sys.argv[1:3])
