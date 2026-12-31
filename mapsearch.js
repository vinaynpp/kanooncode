// Search over the old-to-new criminal law tables. No page access here, so it can be tested with Node.
export const PAIRS = {
  ipc_bns: {o: "IPC", n: "BNS", oldId: "/in/central/act/1860/45", newId: "/in/central/act/2023/45"},
  crpc_bnss: {o: "CrPC", n: "BNSS", oldId: "/in/central/act/1974/2", newId: "/in/central/act/2023/46"},
  iea_bsa: {o: "Evidence Act", n: "BSA", oldId: "/in/central/act/1872/1", newId: "/in/central/act/2023/47"},
};
const KEYS = Object.keys(PAIRS);

// Names people type for each law. Longer names come first, so BNSS is read before BNS.
const LAWS = [
  ["crpc_bnss", "n", /\bb\.?n\.?s\.?s\b\.?|(bharatiya |bhartiya )?nagarik suraksha( sanhita)?|बी\s?एन\s?एस\s?एस|(भारतीय )?नागरिक सुरक्षा( संहिता)?/g],
  ["ipc_bns", "n", /\bb\.?n\.?s\b\.?|(bharatiya |bhartiya )?nyaya sanhita|बी\s?एन\s?एस|(भारतीय )?न्याय संहिता/g],
  ["iea_bsa", "n", /\bb\.?s\.?a\b\.?|(bharatiya |bhartiya )?sakshya( adhiniyam)?|बी\s?एस\s?ए|(भारतीय )?साक्ष्य अधिनियम/g],
  ["crpc_bnss", "o", /\bcr\.? ?p\.? ?c\b\.?|(code of )?criminal procedure( code)?|सी\s?आर\s?पी\s?सी|दंड प्रक्रिया संहिता/g],
  ["ipc_bns", "o", /\bi\.?p\.?c\b\.?|(indian )?penal code|आई\s?पी\s?सी|भारतीय दंड संहिता/g],
  ["iea_bsa", "o", /\bi\.?e\.?a\b\.?|(indian )?evidence act/g],
].map(([k, side, re]) => [k, side, new RegExp(re.source.normalize("NFKD"), "g")]);

// Everyday words, including common Hindi ones, and the sections they mean. o = old sections, n = new sections.
const TOPICS = [
  ["fir|f i r|first information report|zero fir|e fir|police complaint|एफआईआर|प्राथमिकी", {crpc_bnss: {o: "154"}}],
  ["chargesheet|charge sheet|challan|police report|आरोप पत्र|चार्जशीट", {crpc_bnss: {o: "173"}}],
  ["anticipatory bail|pre arrest bail|agrim jamanat|agrim zamanat|अग्रिम जमानत", {crpc_bnss: {o: "438"}}],
  ["default bail|statutory bail", {crpc_bnss: {o: "167"}}],
  ["bail|jamanat|zamanat|जमानत", {crpc_bnss: {o: "436 437 438 439"}}],
  ["remand|police custody|judicial custody|custody|हिरासत|रिमांड", {crpc_bnss: {o: "167"}}],
  ["arrest|arrest without warrant|giraftari|गिरफ्तारी", {crpc_bnss: {o: "41 46 50 57"}}],
  ["handcuff|handcuffs|handcuffing|hathkadi|हथकड़ी", {crpc_bnss: {o: "46"}}],
  ["quash|quashing|quash fir|inherent powers", {crpc_bnss: {o: "482"}}],
  ["maintenance|alimony|wife maintenance|गुजारा भत्ता|भरण पोषण", {crpc_bnss: {o: "125"}}],
  ["curfew|prohibitory order|prohibitory orders", {crpc_bnss: {o: "144"}}],
  ["witness statement|statement to police", {crpc_bnss: {o: "161"}}],
  ["statement before magistrate|statement to magistrate", {crpc_bnss: {o: "164"}}],
  ["private complaint|complaint to magistrate", {crpc_bnss: {o: "156 200"}}],
  ["compromise|settlement|settle|compoundable|राजीनामा|समझौता", {crpc_bnss: {o: "320"}}],
  ["post mortem|postmortem|inquest", {crpc_bnss: {o: "174 176"}}],
  ["seized vehicle|release of vehicle|superdari|supurdari|seized property", {crpc_bnss: {o: "451 457"}}],
  ["mercy petition|mercy plea", {crpc_bnss: {n: "472"}}],
  ["trial in absentia|in absentia|absconding accused", {crpc_bnss: {n: "356"}}],
  ["video conferencing|video conference|online hearing|electronic trial", {crpc_bnss: {n: "530"}}],
  ["murder|kill|killing|homicide|hatya|qatl|हत्या|कत्ल", {ipc_bns: {o: "302 300 304", n: "103"}}],
  ["attempt to murder|half murder", {ipc_bns: {o: "307"}}],
  ["mob lynching|lynching|lynch", {ipc_bns: {n: "103(2) 117(4)"}}],
  ["hit and run", {ipc_bns: {o: "279 304A", n: "106(2)"}}],
  ["road accident|accident|accidental death|rash driving|death by negligence|medical negligence|दुर्घटना", {ipc_bns: {o: "304A 279 337 338"}}],
  ["beating|assault|hurt|marpeet|maarpeet|marpit|मारपीट", {ipc_bns: {o: "323 324 325 352"}}],
  ["rape|sexual assault|balatkar|बलात्कार", {ipc_bns: {o: "376 375 376D"}}],
  ["molestation|molest|eve teasing|groping|outraging modesty|chhedchhad|छेड़छाड़", {ipc_bns: {o: "354 354A 509"}}],
  ["stalking|stalker|पीछा करना", {ipc_bns: {o: "354D"}}],
  ["acid attack|acid|एसिड", {ipc_bns: {o: "326A 326B"}}],
  ["false promise of marriage|promise to marry|promise of marriage", {ipc_bns: {n: "69"}}],
  ["domestic violence|cruelty|cruelty by husband|dowry harassment|घरेलू हिंसा", {ipc_bns: {o: "498A"}}],
  ["dowry|dahej|दहेज", {ipc_bns: {o: "304B 498A"}, iea_bsa: {o: "113B"}}],
  ["bigamy|second marriage", {ipc_bns: {o: "494 495"}}],
  ["adultery|extramarital affair|व्यभिचार", {ipc_bns: {o: "497"}}],
  ["homosexuality|gay|unnatural sex|sodomy", {ipc_bns: {o: "377"}}],
  ["abortion|miscarriage|गर्भपात", {ipc_bns: {o: "312 313 314"}}],
  ["kidnapping|kidnap|abduction|abduct|apaharan|अपहरण", {ipc_bns: {o: "363 359 364 364A 365 366"}}],
  ["human trafficking|trafficking|मानव तस्करी", {ipc_bns: {o: "370"}}],
  ["theft|steal|stealing|stolen|chori|चोरी", {ipc_bns: {o: "379 378 380 411"}}],
  ["snatching|chain snatching|mobile snatching", {ipc_bns: {n: "304"}}],
  ["robbery|loot|लूट", {ipc_bns: {o: "392 390"}}],
  ["dacoity|dakaiti|डकैती", {ipc_bns: {o: "395 391"}}],
  ["extortion|blackmail|ransom|जबरन वसूली", {ipc_bns: {o: "384 383 364A"}}],
  ["cheating|fraud|scam|online fraud|cyber fraud|dhokhadhadi|dhokha|धोखाधड़ी|ठगी", {ipc_bns: {o: "420 415 417 419"}}],
  ["breach of trust|embezzlement|misappropriation|अमानत में खयानत", {ipc_bns: {o: "406 405 409 403"}}],
  ["forgery|forged document|fake document|fake documents|jalsazi|जालसाजी", {ipc_bns: {o: "465 463 468 471"}}],
  ["fake currency|fake notes|counterfeit currency|नकली नोट", {ipc_bns: {o: "489A 489B 489C"}}],
  ["defamation|manhani|मानहानि", {ipc_bns: {o: "500 499"}}],
  ["threat|threatening|threaten|criminal intimidation|dhamki|धमकी", {ipc_bns: {o: "506 503 507"}}],
  ["trespass|encroachment|अतिक्रमण", {ipc_bns: {o: "447 441 448"}}],
  ["sedition|rajdroh|deshdroh|राजद्रोह|देशद्रोह", {ipc_bns: {o: "124A", n: "152"}}],
  ["terrorism|terrorist|terror|आतंकवाद", {ipc_bns: {n: "113"}}],
  ["organised crime|gang crime|mafia", {ipc_bns: {n: "111 112"}}],
  ["hate speech|communal hatred|religious insult", {ipc_bns: {o: "153A 295A 505"}}],
  ["fake news|misinformation", {ipc_bns: {o: "505", n: "197(1)"}}],
  ["riot|rioting|danga|दंगा", {ipc_bns: {o: "147 146 148"}}],
  ["conspiracy|साजिश|षड्यंत्र", {ipc_bns: {o: "120B 120A"}}],
  ["attempt to suicide|attempted suicide|suicide attempt|attempt to commit suicide", {ipc_bns: {o: "309", n: "226"}}],
  ["suicide|aatmahatya|atmahatya|आत्महत्या", {ipc_bns: {o: "306 305 309", n: "226"}}],
  ["self defence|self defense|private defence|आत्मरक्षा", {ipc_bns: {o: "96 97 100 103"}}],
  ["insanity|mental illness|unsound mind", {ipc_bns: {o: "84"}}],
  ["false case|false complaint|false fir|झूठा केस", {ipc_bns: {o: "211 182"}}],
  ["perjury|false evidence|झूठी गवाही", {ipc_bns: {o: "193 191"}}],
  ["obstructing police|attack on public servant|assault on police", {ipc_bns: {o: "353 186 332"}}],
  ["obscenity|pornography|अश्लील", {ipc_bns: {o: "292 293 294"}}],
  ["community service", {ipc_bns: {n: "4"}}],
  ["electronic evidence|digital evidence|whatsapp chat|whatsapp|cctv|call recording|65b certificate", {iea_bsa: {o: "65B 65A", n: "61"}}],
  ["dying declaration|मृत्युकालिक कथन", {iea_bsa: {o: "32"}}],
  ["confession|confession to police|इकबालिया बयान", {iea_bsa: {o: "24 25 26 27"}, crpc_bnss: {o: "164"}}],
  ["hostile witness", {iea_bsa: {o: "154"}}],
  ["expert opinion|handwriting expert", {iea_bsa: {o: "45"}}],
  ["witness|gawah|गवाह", {iea_bsa: {o: "118"}, crpc_bnss: {o: "160 161", n: "398"}}],
];
const STOP = new Set("a an the of in on to for by is are was be and or with under what which new old now law laws act code section sections sec secs s u us equivalent vs versus replaced replaces replace into from as it my me has have how when धारा का की के में को क्या dhara kya hai".normalize("NFKD").split(" "));

// ---------- text ----------
const clean = s => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f\u200b-\u200d]/g, "")
  .replace(/[०-९]/g, c => c.charCodeAt(0) - 0x966).replace(/[’‘]/g, "'");
const split = s => s.replace(/'s\b/g, "").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
function stem(w) {
  if (!/^[a-z]{4,}$/.test(w)) return w;
  w = w.replace(/is(e|es|ed|er|ing|ation)$/, "iz$1").replace(/fence$/, "fense");  // British and American spellings
  const s = w.replace(/(ations?|ingly|ings?|edly|ed|ies|es|s|e|y)$/, "");
  return s.length >= (/(e|y|es)$/.test(w) ? 4 : 3)  // keeps "fire" apart from "FIR"
    ? s.replace(/([^aeiouls])\1$/, "$1") : w;
}
function near(a, b, max) {  // edit distance, counting a swap of two letters as one
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = [], p = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
      low = Math.min(low, c[j]);
    }
    if (low > max) return max + 1;
    p2 = p; p = c;
  }
  return p[b.length];
}

// ---------- section numbers ----------
// "376(1) & 376(2)" gives 376 with (1) and 376 with (2); "230 to 232" gives 230, 231 and 232.
export function parseSections(s) {
  s = String(s).replace(/para\s*\d+|clause\s*-?\s*\d+/gi, "")
    .replace(/(\d+) to (\d+)/g, (_, a, b) => { const r = []; for (let i = +a; i <= +b; i++) r.push(i); return r.join(", "); });
  const out = [];
  for (const m of s.matchAll(/(\d+)(?:-?([A-Z]{1,2})(?![a-z]))?((?:\s*\(\s*\w+\s*\))*)((?:\s*[,/&]\s*\(\s*\w+\s*\))*)/g)) {
    const n = m[1] + (m[2] || ""), sub = m[3].replace(/\s/g, "").toLowerCase();
    out.push({n, sub});
    for (const x of m[4].matchAll(/\(\s*(\w+)\s*\)/g)) out.push({n, sub: `(${x[1].toLowerCase()})`});
  }
  return out;
}
export function prettySection(s) {
  return String(s).replace(/^(Explanation|Firstproviso|Secondproviso|Proviso)tosection/, (_, a) => a.replace("proviso", " proviso") + " to section ")
    .replace(/^IEA /, "").replace(/Interpret ation/, "interpretation").replace(/Explanat ion/, "explanation").replace(/\(\s*(\w+)\s*\)/g, "($1)")
    .replace(/(\d) \(/g, "$1(").replace(/[\],\s]+$/, "").replace(/\)d$/, ")(d)");
}
const subFits = (have, want) => !want || !have || have.startsWith(want) || want.startsWith(have);

// ---------- index ----------
export function buildIndex(mapping) {
  const rows = [], vocab = new Map();
  const tokens = t => split(clean(t)).map(w => { const s = stem(w); if (/^\p{L}{4,}$/u.test(w)) { const v = vocab.get(s) || {n: 0, w}; v.n++; vocab.set(s, v); } return s; });
  for (const key of KEYS) {
    for (const r of mapping[key]) rows.push({key, r, olds: r.is_new_provision ? [] : parseSections(r.old_section), news: parseSections(r.new_section), head: tokens(r.subject), body: tokens(r.summary)});
    for (const d of mapping.dropped?.[key] || []) rows.push({key, r: {...d, summary: d.note, dropped: true}, olds: parseSections(d.old_section), news: [], head: tokens(d.subject), body: tokens(d.note)});
  }
  rows.forEach((x, i) => { x.i = i; x.text = " " + split(clean(x.r.subject)).join(" ") + " "; });
  const topics = TOPICS.flatMap(([names, secs]) => names.split("|").map(p => ({p: split(clean(p)).map(stem).join(" "), secs}))).sort((a, b) => b.p.length - a.p.length);
  const words = new Map(TOPICS.flatMap(([names]) => split(clean(names)).map(w => [stem(w), w])));
  return {rows, vocab, topics, words};
}

// ---------- query ----------
export function parseQuery(q) {
  let s = " " + clean(q) + " ";
  const laws = [];
  for (const [key, side, re] of LAWS) s = s.replace(re, () => { laws.push({key, side}); return " "; });
  s = s.replace(/\b\d{4,}\b/g, " ");  // years
  const secs = [];
  const cue = /(\bsections?|\bsecs?\b|\bs\.|\bu\/s|\bdhara|§|धारा)/.test(s);
  s = s.replace(/(^|[^\p{L}\p{N}])(\d{1,3})(?:\s?-?\s?([a-z]{1,2})(?![\p{L}\p{N}]))?((?:\s*\(\s*[0-9a-z]{1,4}\s*\))*)(?![\p{L}\p{N}])/gu, (all, pre, n, l, sub) => {
    if (l && /^(in|of|to|or|is|vs|by|on|as|rs|km|kg)$/.test(l)) { secs.push({n, sub: ""}); return pre + " " + l; }
    secs.push({n: n + (l || "").toUpperCase(), sub: sub.replace(/\s/g, "")}); return pre + " ";
  });
  const words = split(s).filter(w => !STOP.has(w));
  return {laws, secs, words, cue: cue || laws.length > 0};
}

function wordScore(x, stems, exact) {  // null when a word is missing; exact stops "fir" from matching "fire"
  let score = 0;
  for (const w of stems) {
    const inHead = x.head.includes(w), prefix = w.length >= (exact ? 4 : 3);
    if (inHead) score += 10;
    else if (prefix && x.head.some(t => t.startsWith(w))) score += 7;
    else if (x.body.includes(w)) score += 2;
    else if (prefix && x.body.some(t => t.startsWith(w))) score += 1;
    else return null;
  }
  return score + 3 * stems.length / (x.head.length || 1);
}

/** Returns {hits, mode, note, secs, words}. Each hit is {x: row, side: "old" | "new" | null, score}. */
export function search(ix, q, only) {
  const p = parseQuery(q);
  // Naming a law beats the picker. "IPC 420 in BNS" names both sides, and the number is read as the old one.
  const olds = p.laws.filter(l => l.side === "o").map(l => l.key), news = p.laws.filter(l => l.side === "n").map(l => l.key);
  const keys = new Set(p.laws.length ? p.laws.map(l => l.key) : only ? [only] : KEYS);
  const pool = ix.rows.filter(x => keys.has(x.key));
  const res = {hits: [], mode: "all", note: "", lawNames: [...keys].map(k => `${PAIRS[k].o} and ${PAIRS[k].n}`).join(", "), secs: p.secs, words: p.words, stems: []};
  if (!p.secs.length && !p.words.length) { res.hits = pool.map(x => ({x, side: null, score: 0})); return res; }

  if (p.secs.length) {
    const hits = [];
    const find = (exact) => {
      for (const s of p.secs) for (const [side, list, named] of [["old", "olds", olds], ["new", "news", news]]) {
        if (p.laws.length && !named.length) continue;           // only the other side was named
        if (side === "new" && olds.length && news.length) continue;
        for (const x of pool) {
          if (p.laws.length && !named.includes(x.key)) continue;
          const m = x[list].filter(y => y.n === s.n && (!exact || subFits(y.sub, s.sub)));
          if (m.length && !hits.some(h => h.x === x && h.side === side)) hits.push({x, side, score: (side === "old" ? 100 : 50) - p.secs.indexOf(s)});
        }
      }
    };
    find(true);
    if (!hits.length && p.secs.some(s => s.sub)) { find(false); if (hits.length) res.note = "That sub-section is not listed on its own. Showing the whole section."; }
    const stems = p.words.map(stem);
    if (stems.length) {
      const both = hits.filter(h => wordScore(h.x, stems) != null);
      if (both.length) { both.forEach(h => h.exact = true); hits.splice(0, hits.length, ...both); }
      else if (!p.cue) hits.length = 0;  // "24 hours custody": the number is not a section, so search the words
    }
    if (hits.length || !p.words.length || p.cue) {
      res.mode = "section"; res.stems = stems;
      res.hits = hits.sort((a, b) => b.score - a.score || a.x.i - b.x.i);
      return res;
    }
    res.secs = [];
  }
  res.mode = "words";
  const byWords = list => {
    const stems = list.map(stem), line = ` ${stems.join(" ")} `, scores = new Map();
    let rest = line; const hit = [];
    for (const t of ix.topics) if (rest.includes(` ${t.p} `)) { hit.push(t); rest = rest.replace(` ${t.p} `, "  "); }
    // While someone is still typing, "anticip" already finds the anticipatory bail topic.
    if (!hit.length && line.length >= 6) { const t = ix.topics.filter(t => t.p.startsWith(line.trim())); if (t.length) { hit.push(t[t.length - 1]); rest = ""; } }
    const whole = !rest.trim();
    for (const t of hit) for (const [key, s] of Object.entries(t.secs)) for (const [f, side] of [["olds", s.o], ["news", s.n]])
      (side ? parseSections(side) : []).forEach((want, rank) => pool.forEach(x => {
        if (x.key !== key || !x[f].some(y => y.n === want.n && subFits(y.sub, want.sub))) return;
        scores.set(x, Math.max(scores.get(x) || 0, (whole ? 60 : 14) - rank));
      }));
    const phrase = ` ${split(clean(list.join(" "))).join(" ")} `;
    for (const x of pool) {
      const w = wordScore(x, stems, whole && hit.length);
      if (w != null) scores.set(x, (scores.get(x) || 0) + w + (list.length > 1 && x.text.includes(phrase) ? 12 : 0));
    }
    res.stems = stems;
    return scores;
  };
  // Fix likely typing mistakes: a word that no row, topic or longer word starts with.
  const known = s => ix.vocab.has(s) || ix.words.has(s) || [...ix.vocab.keys(), ...ix.words.keys()].some(k => k.startsWith(s));
  const fixed = p.words.map(w => {
    if (!/^[a-z]{4,}$/.test(w) || known(stem(w)) || known(w)) return w;
    const max = w.length >= 7 ? 2 : 1; let best = null;
    for (const v of ix.vocab.values()) { const d = near(w, v.w, max); if (d <= max && (!best || d < best.d || (d === best.d && v.n > best.n))) best = {d, n: v.n, w: v.w}; }
    for (const k of ix.words.values()) { const d = near(w, k, max); if (d <= max && (!best || d < best.d)) best = {d, n: 0, w: k}; }
    return best ? best.w : w;
  });
  if (fixed.join() !== p.words.join()) { res.note = `Showing results for “${fixed.join(" ")}”.`; res.words = fixed; }
  const scores = byWords(fixed);
  if (!scores.size && fixed.length > 1) {
    for (const x of pool) { let t = 0; for (const s of res.stems) t += wordScore(x, [s]) || 0; if (t) scores.set(x, t); }
    if (scores.size) res.note = "No section matches all of those words. Showing the closest matches.";
  }
  res.hits = [...scores].map(([x, score]) => ({x, side: null, score})).sort((a, b) => b.score - a.score || a.x.i - b.x.i);
  return res;
}

/** Marks whole words in the text that match the query stems. esc must escape HTML. */
export function mark(text, stems, esc) {
  if (!stems.length) return esc(text);
  return String(text ?? "").split(/([\p{L}\p{M}\p{N}]+)/u).map((t, i) => {
    if (i % 2 === 0) return esc(t);
    const s = stem(clean(t));
    return stems.some(w => s === w || (w.length >= 3 && s.startsWith(w))) ? `<mark>${esc(t)}</mark>` : esc(t);
  }).join("");
}
