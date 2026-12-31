// Checks the old-to-new law search against known answers. Run: node --test scripts/mapsearch.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {buildIndex, parseSections, search} from "../mapsearch.js";

const mapping = JSON.parse(gunzipSync(readFileSync(new URL("../data/mapping.json.gz", import.meta.url))));
const ix = buildIndex(mapping);
const top = (q, only) => { const h = search(ix, q, only).hits[0]; return h ? `${h.x.r.old_section}>${h.x.r.new_section ?? "dropped"}` : ""; };

const CASES = {
  "420": "420>318(4)", "IPC 420": "420>318(4)", "u/s 420 I.P.C.": "420>318(4)", "धारा ४२०": "420>318(4)", "ipc 302 to bns": "302>103(1)",
  "498-a": "498A>85", "BNS 318(4)": "420>318(4)", "376(2)(n) ipc": "376(1) & 376(2)>64", "ipc 248": "230 to 232, 246 to 249, 255, 489A>178",
  "crpc 265I": "265-I>297", "65B": "65B>63", "crpc 151": "151>170", "crpc 202": "202>225", "crpc 321": "321>360", "crpc 295": "295>331", "evidence act 119": "119>125",
  "ipc 124A": "124A>dropped", "ipc 377": "377>dropped", "FIR": "154>173", "anticipatory bail": "438>482", "anticipatry bail": "438>482",
  "जमानत": "436>478", "धोखाधड़ी": "420>318(4)", "defmation": "499>356(1)", "sedition": "124A>dropped", "mob lynching": "->103(2)",
  "24 hours custody": "167>187", "medical examination of rape victim": "164A>184", "organised crime": "->111", "ipc 999": "",
};
for (const [q, want] of Object.entries(CASES)) test(`"${q}" finds ${want || "nothing"}`, () => assert.equal(top(q), want));

test("the law picker limits results, and a law named in the query wins", () => {
  assert.ok(search(ix, "bail", "crpc_bnss").hits.every(h => h.x.key === "crpc_bnss"));
  assert.equal(top("ipc 420", "crpc_bnss"), "420>318(4)");
});
test("every section of the three new laws has a row", () => {
  for (const [key, n] of [["ipc_bns", 358], ["crpc_bnss", 531], ["iea_bsa", 170]]) {
    const have = new Set(mapping[key].flatMap(r => parseSections(r.new_section).map(s => +s.n)));
    assert.deepEqual(Array.from({length: n}, (_, i) => i + 1).filter(i => !have.has(i)), [], key);
  }
});
