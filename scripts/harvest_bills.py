"""Harvest every Parliament bill listed on sansad.in (Lok Sabha and Rajya Sabha).

Source: the JSON feed behind https://sansad.in/ls/legislation/bills and
https://sansad.in/rs/legislation/bills (Government source, Parliament of India).
Raw pages are saved unchanged under raw/bills/<house>/page-NNNN.json.
"""
import json, os, sys, time, urllib.request, urllib.parse

BASE = "https://sansad.in/api_rs/legislation/getBills"
UA = {"User-Agent": "kanooncode-harvester"}
OUT = os.path.join(os.path.dirname(__file__), "..", "raw", "bills")
SIZE = 200

def url(house, page):
    q = dict(loksabha="", sessionNo="", billName="", house=house, ministryName="",
             billType="", billCategory="", billStatus="", introductionDateFrom="",
             introductionDateTo="", passedInLsDateFrom="", passedInLsDateTo="",
             passedInRsDateFrom="", passedInRsDateTo="", page=page, size=SIZE,
             locale="en", sortOn="billIntroducedDate", sortBy="asc")
    return BASE + "?" + urllib.parse.urlencode(q, quote_via=urllib.parse.quote)

def get(u):
    for i in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60) as r:
                return json.loads(r.read())
        except Exception as e:
            print("retry", i, e, file=sys.stderr); time.sleep(2 + 3 * i)
    raise SystemExit("failed " + u)

for house in ("Lok Sabha", "Rajya Sabha"):
    d = os.path.join(OUT, house.split()[0].lower())
    os.makedirs(d, exist_ok=True)
    page, total = 1, None
    while True:
        f = os.path.join(d, "page-%04d.json" % page)
        if os.path.exists(f):
            j = json.load(open(f))
        else:
            j = get(url(house, page)); json.dump(j, open(f, "w"), ensure_ascii=False)
        total = j["_metadata"]["totalPages"]
        print(house, page, "/", total, len(j["records"]))
        if page >= total or not j["records"]:
            break
        page += 1
json.dump({"fetched": time.strftime("%Y-%m-%d"), "api": BASE}, open(os.path.join(OUT, "meta.json"), "w"))
