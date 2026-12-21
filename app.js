// Kanoon Code reader. Plain script, no build step. Data files live in ./data/
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const LANG = {en:"English", hi:"Hindi", ta:"Tamil", mr:"Marathi", gu:"Gujarati", bn:"Bengali", te:"Telugu", kn:"Kannada", ml:"Malayalam", or:"Odia", pa:"Punjabi", ur:"Urdu", as:"Assamese"};
const TYPE = {act:"Act", ordinance:"Ordinance", regulation:"Regulation", statute:"Statute"};
const NEWLAW = {"/in/central/act/2023/45":"ipc_bns", "/in/central/act/2023/46":"crpc_bnss", "/in/central/act/2023/47":"iea_bsa"};
let C = null, F = {}, heads = null, sub = null, mapping = null;
const shards = {};
const PAGE = 50;
let findPage = 0, findList = [], subPage = 0, subList = [];

async function getJSON(path, label) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(path + " " + r.status);
  let b;
  if (r.body && label) {
    const rd = r.body.getReader(); const parts = []; let n = 0;
    for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); n += value.length; label(n); }
    b = new Uint8Array(n); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; }
  } else b = new Uint8Array(await r.arrayBuffer());
  if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const o = JSON.parse(new TextDecoder().decode(b));
  if (o && o.enc === "gzip+base64") {  // large text files are stored compressed inside JSON to fit the hosting size limit
    const bin = Uint8Array.from(atob(o.data), c => c.charCodeAt(0));
    return JSON.parse(await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
  }
  return o;
}
const mb = n => (n / 1048576).toFixed(1) + " MB";
const row = i => { const r = C.rows[i]; const o = {i}; C.f.forEach((k, j) => o[k] = r[j]); return o; };
const norm = s => (s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const words = q => norm(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const jurName = c => C.jur[c] || c;
const lawHash = id => "law-" + id.replace(/^\//, "").replace(/[^a-zA-Z0-9]+/g, "-");

function hl(text, ws) {
  let s = esc(text);
  for (const w of ws) if (w.length > 1) s = s.replace(new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>");
  return s;
}

// ---------- legal text layout ----------
// Turns a section's plain text into nested blocks: sub-sections (1), clauses (a),
// sub-clauses (i), items (A), with provisos, explanations and collapsible illustrations.
const ROMAN = /^(?=[ivxl])(x{0,3})(ix|iv|v?i{0,3})$/;
const MARK = /^((?:\d+\[|\[|\*+\s*)?)\(([0-9]+[A-Z]{0,2}|[a-z]{1,3}|[A-Z]{1,2}|[\u0900-\u097F]{1,3})\)\s*/;
const RANK = {num: 0, alpha: 1, roman: 2, upper: 3};
const nextLetter = c => c && c.length === 1 ? String.fromCharCode(c.charCodeAt(0) + 1) : "";
function reflow(t) {
  // PDF text is hard-wrapped: join wrapped lines, keep real paragraph starts, drop stray page furniture.
  const out = [];
  for (let l of t.split("\n")) {
    l = l.trim();
    if (!l || /^\d{1,3}$/.test(l) || (l.length <= 2 && !/^\(/.test(l))) continue;
    const prev = out[out.length - 1];
    const start = MARK.test(l) || /^(Provided|Explanation|Illustrations?|CHAPTER|PART|SCHEDULE)\b/i.test(l) || /^\d+[A-Z]?\.\s/.test(l);
    if (prev != null && !start && !/[.:;—]$/.test(prev)) out[out.length - 1] = prev.endsWith("-") ? prev + l : prev + " " + l;
    else out.push(l);
  }
  return out;
}
let RAW = [], collapsed = false;
function legal(text, ws, pdf) {
  if (!text) return "";
  const paras = pdf ? reflow(text) : text.split("\n").map(s => s.trim()).filter(Boolean);
  if (paras.length < 2 && !MARK.test(paras[0] || "")) return `<div class="txt">${hl(text, ws)}</div>`;
  let stack = [], lastAlpha = "", html = "", illus = null;
  const kindOf = tok => {
    if (/^\d/.test(tok)) return "num";
    if (/^[A-Z]/.test(tok)) return "upper";
    if (/^[\u0900-\u097F]/.test(tok)) return "alpha";
    if (ROMAN.test(tok) && tok !== nextLetter(lastAlpha) && !(tok.length === 1 && "cdlm".includes(tok))) {
      if (tok === "i" || tok === "v" || tok === "x" ? (stack.includes("roman") || stack.includes("alpha") || !lastAlpha) : true) return "roman";
    }
    return "alpha";
  };
  const block = (cls, depth, inner) => `<div class="lp ${cls}" style="--d:${depth}">${inner}</div>`;
  const closeIllus = () => { if (illus) { html += `<details class="lp illus" style="--d:${illus.d}"><summary>${hl(illus.title, ws)}</summary>${illus.body}</details>`; illus = null; } };
  for (const p of paras) {
    const m = p.match(MARK);
    if (illus) {
      const k = m ? (/^\d/.test(m[2]) ? "num" : "x") : "";
      if (k === "num" || /^(Explanation|Provided)\b/.test(p)) { closeIllus(); }
      else {
        illus.body += m ? `<div class="lp item" style="--d:0"><span class="mk">${hl(m[1] + "(" + m[2] + ")", ws)}</span>${hl(p.slice(m[0].length), ws)}</div>` : `<div class="lp" style="--d:0">${hl(p, ws)}</div>`;
        continue;
      }
    }
    if (m) {
      const kind = kindOf(m[2]);
      if (kind === "alpha" && m[2].length === 1) lastAlpha = m[2];
      if (kind === "num") lastAlpha = "";
      while (stack.length && RANK[stack[stack.length - 1]] >= RANK[kind]) stack.pop();
      stack.push(kind);
      html += block("item k-" + kind, stack.length - 1, `<span class="mk">${hl(m[1] + "(" + m[2] + ")", ws)}</span>${hl(p.slice(m[0].length), ws)}`);
    } else if (/^\d+[A-Z]{0,2}\.\s/.test(p) && pdf) {
      stack = []; lastAlpha = "";
      html += block("shead", 0, hl(p, ws));
    } else if (/^Illustrations?\b/i.test(p)) {
      illus = {title: p.replace(/[.\s—-]+$/, ""), body: "", d: stack.length};
    } else if (/^Provided\b/.test(p)) {
      html += block("prov", stack.length, hl(p, ws));
    } else if (/^Explanation\b/i.test(p)) {
      const em = p.match(/^(Explanation\s*[0-9IVX]*\.?)\s*[—–-]*\s*/i);
      html += block("expl", stack.length, `<b>${hl(em[1].replace(/\.$/, ""), ws)}.</b> ${hl(p.slice(em[0].length), ws)}`);
    } else {
      if (stack.length && /^[a-z]/.test(p)) stack.pop();
      html += block("", stack.length, hl(p, ws));
    }
  }
  closeIllus();
  return `<div class="legal">${html}</div>`;
}

// ---------- views ----------
const VIEWS = ["find", "ask", "sec", "map", "sub", "about", "law"];
function show(v) {
  for (const x of VIEWS) { $("v-" + x).classList.toggle("hidden", x !== v); const b = $("t-" + x); if (b) b.classList.toggle("on", x === v); }
  document.body.dataset.view = v;
  const on = $("t-" + v);
  if (MOBILE.matches) { if (on) on.scrollIntoView({block: "nearest", inline: "center"}); else document.querySelector("nav.tabs .wrap").scrollLeft = 0; }
}
const MOBILE = matchMedia("(max-width: 700px)");
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith("law-")) { const i = C.byHash[h.split("--")[0]]; if (i != null) return openLaw(i, h.split("--")[1]); }
  const v = {ask:"ask", sections:"sec", "old-to-new":"map", rules:"sub", about:"about"}[h] || "find";
  show(v);
  if (v === "ask") loadAsk(); if (v === "map") loadMap(); if (v === "sub") loadSub(); if (v === "sec") loadHeads();
}
for (const [b, h] of [["find", ""], ["ask", "ask"], ["sec", "sections"], ["map", "old-to-new"], ["sub", "rules"], ["about", "about"]])
  $("t-" + b).addEventListener("click", () => { if (location.hash.slice(1) === h) route(); else location.hash = h; });
addEventListener("hashchange", route);
MOBILE.addEventListener("change", () => { const d = $("tocd"); if (d) d.open = !MOBILE.matches; });

// ---------- find laws ----------
function opts(sel, first, items) { sel.innerHTML = `<option value="">${esc(first)}</option>` + items.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(""); }
function runFind() {
  const ws = words($("q").value), j = $("fj").value, t = $("ft").value, s = $("fs").value, r = $("fr").value, o = $("fo").value;
  const out = [];
  for (let i = 0; i < C.rows.length; i++) {
    const x = C.rows[i];
    if (j && x[F.jur] !== j) continue;
    if (t && x[F.type] !== t) continue;
    if (s && !x[F.sectors].includes(+s)) continue;
    if (r && String(+x[F.repealed]) !== r) continue;
    let score = 0;
    if (ws.length) {
      const title = C.ntitle[i], extra = C.nextra[i];
      let ok = true;
      const phrase = ws.join(" ");
      if (title.replace(/[^\p{L}\p{N}]+/gu, " ").includes(phrase)) score += 4;
      if (x[F.jur] === "central") score += 1;
      score -= title.length / 120;
      for (const w of ws) { if (title.includes(w)) score += title.startsWith(w) ? 3 : 2; else if (extra.includes(w)) score += 1; else { ok = false; break; } }
      if (!ok) continue;
      if (!x[F.repealed]) score += .5;
      if (x[F.nsec]) score += .3;
    }
    out.push([i, score]);
  }
  const yr = i => C.rows[i][F.year] || 0;
  if (o === "new" || (o === "rel" && !ws.length)) out.sort((a, b) => yr(b[0]) - yr(a[0]));
  else if (o === "old") out.sort((a, b) => yr(a[0]) - yr(b[0]));
  else if (o === "az") out.sort((a, b) => C.rows[a[0]][F.title].localeCompare(C.rows[b[0]][F.title]));
  else out.sort((a, b) => b[1] - a[1] || yr(b[0]) - yr(a[0]));
  findList = out.map(x => x[0]); findPage = 0; drawFind(ws);
}
function lawItem(i, ws) {
  const x = row(i);
  const secs = x.sectors.map(k => `<span class="chip">${esc(C.sectors[k])}</span>`).join("");
  return `<li><a class="t" href="#${lawHash(x.id)}">${hl(x.title, ws || [])}</a>
   <div class="meta">${esc(jurName(x.jur))} · ${esc(TYPE[x.type] || x.type)} ${esc(x.num || "")} of ${esc(x.year || "?")}${x.repealed ? " · <b>Repealed</b>" : ""} · ${x.nsec ? esc(x.nsec) + " sections" : "full text"} · ${x.langs.map(l => esc(LANG[l] || l)).join(", ")}</div>
   <div>${secs}<span class="chip">${esc(x.ministry || "")}</span></div></li>`;
}
function pager(el, page, total, go) {
  const n = Math.ceil(total / PAGE);
  el.innerHTML = n > 1 ? `<button type="button" ${page ? "" : "disabled"} data-p="${page - 1}">Previous</button><span class="meta">Page ${page + 1} of ${n}</span><button type="button" ${page + 1 < n ? "" : "disabled"} data-p="${page + 1}">Next</button>` : "";
  el.querySelectorAll("button").forEach(b => b.addEventListener("click", () => { go(+b.dataset.p); scrollTo({top: el.parentElement.offsetTop - 60}); }));
}
function drawFind(ws) {
  ws = ws || words($("q").value);
  $("findcount").textContent = `${findList.length.toLocaleString("en-IN")} laws`;
  $("findres").innerHTML = findList.slice(findPage * PAGE, findPage * PAGE + PAGE).map(i => lawItem(i, ws)).join("");
  pager($("findpager"), findPage, findList.length, p => { findPage = p; drawFind(); });
}
$("f-find").addEventListener("submit", e => { e.preventDefault(); if (location.hash) location.hash = ""; runFind(); });
for (const id of ["fj", "ft", "fs", "fr", "fo"]) $(id).addEventListener("change", runFind);

// ---------- read a law ----------
async function loadShard(name, status) {
  if (!shards[name]) shards[name] = getJSON(`data/text/${name}.json.gz`, status);
  return shards[name];
}
async function openLaw(i, anchor) {
  const x = row(i), el = $("v-law"); show("law");
  el.innerHTML = `<div class="status" style="margin-top:24px">Loading ${esc(x.title)}…</div>`;
  let L;
  try { L = (await loadShard(x.shard, n => { const s = el.querySelector(".status"); if (s) s.textContent = `Loading ${x.title}… ${mb(n)}`; }))[x.id]; }
  catch (e) { el.innerHTML = `<p class="warn">Could not load this law's text (${esc(e.message)}).</p>`; return; }
  if (!L) { el.innerHTML = `<p class="warn">No text stored for this law.</p>`; return; }
  const mapKey = NEWLAW[x.id];
  if (mapKey) await loadMap(true);
  const langs = [...new Set(["en", ...x.langs])];
  const secList = L.sec || [];
  const toc = secList.map(s => `<a href="#${lawHash(x.id)}--s${esc(s[0])}">${esc(s[0])}. ${esc((s[1] && (s[1].en || Object.values(s[1])[0])) || "")}</a>`).join("");
  const other = langs.filter(l => l !== "en");
  const flags = (L.flags || []).map(f => `<li>${esc(f)}</li>`).join("");
  const rel = (L.rel || []);
  const relHtml = rel.length ? `<details class="box"><summary><b>Rules, notifications and amendments (${rel.length})</b></summary><ul>${rel.map(r => `<li><a href="${esc(r[3])}">${esc(r[1])}</a> <span class="meta">${esc(r[0])}${r[2] ? " · " + esc(r[2]) : ""}</span></li>`).join("")}</ul></details>` : "";
  const docs = (L.docs || []).map(d => `<a class="chip" href="${esc(d[2])}">${esc(LANG[d[1]] || d[1] || "?")} PDF</a>`).join("");
  el.innerHTML = `<div class="reader">
   <aside class="toc">${toc ? `<details id="tocd"${MOBILE.matches ? "" : " open"}><summary>Sections (${secList.length})<span aria-hidden="true">▾</span></summary><div class="toclist">${toc}</div></details>` : '<span class="meta">This law has no section records yet, so its full text is shown.</span>'}</aside>
   <article>
    <div class="lawhead"><div class="meta">${esc(jurName(x.jur))} · ${esc(TYPE[x.type] || x.type)} ${esc(x.num || "")} of ${esc(x.year || "?")} · <code>${esc(x.id)}</code></div>
     <h2>${esc(x.title)}</h2>
     ${L.lt ? `<p>${esc(L.lt)}</p>` : ""}
     <div>${x.repealed ? '<span class="chip"><b>Repealed</b></span>' : '<span class="chip g">In force</span>'}${x.sectors.map(k => `<span class="chip">${esc(C.sectors[k])}</span>`).join("")}</div>
    </div>
    <div class="box"><div class="meta">Enacted ${esc(L.dates?.enacted || "?")} · In force ${esc(L.dates?.in_force || "?")} · Text as on ${esc(L.dates?.as_on || "?")} · ${esc(x.ministry || "")}</div>
     <div>Source (Government of India): <a href="${esc(x.url)}">India Code page</a> ${docs}</div>
     ${flags ? `<ul class="warn meta">${flags}</ul>` : ""}</div>
    <div class="tool box">
     <label for="langpick">Show</label><select id="langpick">${["en", ...other].map(l => `<option value="${l}">${esc(LANG[l] || l)}</option>`).join("")}${other.length ? `<option value="both" selected>English and ${esc(other.map(l => LANG[l] || l).join(", "))} side by side</option>` : ""}</select>
     <input id="infind" type="search" placeholder="Find in this law" aria-label="Find in this law">
     <button type="button" id="tr">Translate English with my browser</button><select id="trl" aria-label="Translate to">${Object.entries(LANG).filter(([k]) => k !== "en").map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
     ${secList.length > 1 ? `<button type="button" id="collapse">${collapsed ? "Expand all sections" : "Collapse all sections"}</button>` : ""}
     <span class="status" id="trs"></span>
    </div>
    ${relHtml}
    ${L.pre?.en ? `<div class="sec"><h3>Preamble</h3><div class="txt">${esc(L.pre.en)}</div></div>` : ""}
    <div id="body"></div>
   </article></div>`;
  const body = $("body");
  const pdfLang = l => (L.flags || []).some(f => l === "en" ? f.startsWith("sections were split from the PDF") : f.startsWith(l + " section texts were split from the PDF"));
  const draw = () => {
    RAW = [];
    const pick = $("langpick").value, ws = words($("infind").value);
    const show = pick === "both" ? langs : [pick];
    if (secList.length) {
      body.innerHTML = secList.map(s => {
        const [num, hd, tx, foot, url] = s;
        const missing = show.filter(l => l !== "en" && !tx?.[l]);
        const parts = show.filter(l => tx?.[l]).map(l => tx?.[l] ? `<div><div class="lang">${esc(LANG[l] || l)}</div>${hd?.[l] && l !== "en" ? `<b>${esc(hd[l])}</b>` : ""}<div class="txt" data-l="${l}" data-r="${RAW.push([tx[l], pdfLang(l)]) - 1}">${legal(tx[l], ws, pdfLang(l))}</div></div>` : (l === "en" ? "" : `<div><div class="lang">${esc(LANG[l] || l)}</div><span class="meta">Not split into sections yet; see the full ${esc(LANG[l] || l)} text below.</span></div>`)).join("");
        const old = mapKey ? (mapping[mapKey].filter(m => m.new_section.split("(")[0] === String(num)).map(m => m.is_new_provision ? "new provision" : m.old_law + " " + m.old_section)) : [];
        const oldId = {ipc_bns: "/in/central/act/1860/45", crpc_bnss: "/in/central/act/1974/2", iea_bsa: "/in/central/act/1872/1"}[mapKey];
        const oldHtml = old.length ? `<div class="meta">Replaces: ${[...new Set(old)].map(o => { const sn = (o.match(/\d+[A-Z]*/) || [""])[0]; return C.byId[oldId] != null && sn ? `<a class="chip g" href="#${lawHash(oldId)}--s${esc(sn)}">${esc(o)}</a>` : `<span class="chip g">${esc(o)}</span>`; }).join("")}</div>` : "";
        const open = !collapsed || ws.length || ("s" + num) === anchor;
        return `<section class="sec" id="${lawHash(x.id)}--s${esc(num)}"><details class="secd"${open ? " open" : ""}><summary><h3>${esc(num)}. ${esc(hd?.en || "")}</h3></summary>${oldHtml}<div class="cols">${parts}</div>${missing.length ? `<div class="meta">${missing.map(l => esc(LANG[l] || l)).join(", ")}: not split into sections yet; the full text is at the end of this page.</div>` : ""}${foot ? `<details class="foot"><summary>Amendment notes</summary>${hl(foot, ws)}</details>` : ""}<div class="meta"><a href="${esc(url || x.url)}">Section on India Code</a></div></details></section>`;
      }).join("");
    } else body.innerHTML = "";
    const full = Object.entries(L.full || {}).filter(([l]) => show.includes(l) || (secList.length && l !== "en"));
    body.innerHTML += full.map(([l, t]) => `<details class="sec" ${secList.length ? "" : "open"}><summary><b>Full text in ${esc(LANG[l] || l)}</b>${L.fullsrc?.[l] ? ` <span class="meta">(${esc(L.fullsrc[l])})</span>` : ""}</summary><div class="txt" data-l="${l}" data-r="${RAW.push([t, true]) - 1}">${legal(t, ws, true)}</div></details>`).join("");
    if (ws.length) body.querySelector("mark")?.scrollIntoView({block: "center"});
  };
  $("langpick").addEventListener("change", draw);
  let ft; $("infind").addEventListener("input", () => { clearTimeout(ft); ft = setTimeout(draw, 300); });
  $("tr").addEventListener("click", () => translate($("trl").value));
  $("collapse")?.addEventListener("click", e => {
    collapsed = !collapsed; e.target.textContent = collapsed ? "Expand all sections" : "Collapse all sections";
    body.querySelectorAll("details.secd").forEach(d => d.open = !collapsed);
  });
  draw();
  const tocd = $("tocd");
  if (tocd) tocd.querySelector(".toclist").addEventListener("click", e => { if (e.target.closest("a") && MOBILE.matches) tocd.open = false; });
  if (anchor) document.getElementById(lawHash(x.id) + "--" + anchor)?.scrollIntoView(); else scrollTo({top: 0});
}

async function translate(to) {
  const s = $("trs");
  try {
    if (!("Translator" in self)) { s.textContent = "This browser has no built-in translator. Chrome 138 or newer on a computer has one."; return; }
    const av = await Translator.availability({sourceLanguage: "en", targetLanguage: to});
    if (av === "unavailable") { s.textContent = "Your browser cannot translate English to " + (LANG[to] || to) + "."; return; }
    s.textContent = "Preparing the on-device translator…";
    const t = await Translator.create({sourceLanguage: "en", targetLanguage: to, monitor(m) { m.addEventListener("downloadprogress", e => s.textContent = `Downloading language model ${Math.round(e.loaded * 100)}%`); }});
    const nodes = [...document.querySelectorAll('#body .txt[data-l="en"]')];
    let n = 0;
    for (const el of nodes) {
      const [raw, pdf] = RAW[el.dataset.r] || [el.textContent, false];
      const out = await t.translate(pdf ? reflow(raw).join("\n") : raw);
      let box = el.nextElementSibling;
      if (!box || !box.classList.contains("mt")) { box = document.createElement("div"); box.className = "mt box"; el.after(box); }
      box.innerHTML = `<div class="lang">${esc(LANG[to] || to)}, machine translation by your browser, not official</div><div class="txt">${legal(out, [], false)}</div>`;
      s.textContent = `Translated ${++n} of ${nodes.length}`;
    }
  } catch (e) { s.textContent = "Translation failed: " + e.message; }
}

// ---------- section search ----------
async function loadHeads() {
  if (heads) return heads;
  $("secstatus").textContent = "Loading section headings…";
  heads = await getJSON("data/heads.json.gz", n => $("secstatus").textContent = `Loading section headings… ${mb(n)}`);
  heads.n = heads.rows.map(r => norm(r[2]));
  $("secstatus").textContent = `${heads.rows.length.toLocaleString("en-IN")} section headings ready to search.`;
  return heads;
}
async function runSec() {
  await loadHeads();
  const ws = words($("qs").value), j = $("sj").value;
  if (!ws.length) return;
  const out = [];
  for (let k = 0; k < heads.rows.length && out.length < 300; k++) {
    const r = heads.rows[k];
    if (j && C.rows[r[0]][F.jur] !== j) continue;
    if (ws.every(w => heads.n[k].includes(w))) out.push(r);
  }
  $("secstatus").textContent = `${out.length >= 300 ? "First 300" : out.length} matching section headings${j ? " in " + jurName(j) : ""}.`;
  $("secres").innerHTML = out.map(r => { const x = row(r[0]); return `<li><a class="t" href="#${lawHash(x.id)}--s${esc(r[1])}">Section ${esc(r[1])}. ${hl(r[2], ws)}</a><div class="meta">${esc(x.title)} · ${esc(jurName(x.jur))}</div></li>`; }).join("");
}
$("f-sec").addEventListener("submit", e => { e.preventDefault(); runSec(); });
$("sj").addEventListener("change", runSec);
$("fulltext").addEventListener("click", async () => {
  const ws = words($("qs").value), j = $("sj").value || "central";
  if (!ws.length) { $("secstatus").textContent = "Type some words first."; return; }
  const names = C.shards[j] || [];
  const out = []; let bytes = 0;
  for (const [k, name] of names.entries()) {
    const d = await loadShard(name, n => $("secstatus").textContent = `Searching ${jurName(j)}: file ${k + 1} of ${names.length}, ${mb(bytes + n)}`);
    for (const [id, L] of Object.entries(d)) {
      const i = C.byId[id];
      for (const s of L.sec || []) { const t = norm(s[2]?.en); if (ws.every(w => t.includes(w))) out.push([i, s[0], s[1]?.en || "", s[2].en]); }
      if (!(L.sec || []).length) for (const [l, t] of Object.entries(L.full || {})) { const nt = norm(t); if (ws.every(w => nt.includes(w))) { out.push([i, null, "Full text (" + (LANG[l] || l) + ")", t]); break; } }
    }
  }
  $("secstatus").textContent = `${out.length} matches in the full text of ${jurName(j)} laws${out.length > 300 ? ", showing the first 300" : ""}.`;
  $("secres").innerHTML = out.slice(0, 300).map(([i, num, h, t]) => {
    const x = row(i), nt = norm(t), p = Math.max(0, nt.indexOf(ws[0]) - 80);
    return `<li><a class="t" href="#${lawHash(x.id)}${num ? "--s" + esc(num) : ""}">${num ? "Section " + esc(num) + ". " : ""}${esc(h)}</a><div class="meta">${esc(x.title)}</div><div>…${hl(t.slice(p, p + 260), ws)}…</div></li>`;
  }).join("");
});

// ---------- old to new ----------
async function loadMap(quiet) {
  if (!mapping) mapping = await getJSON("data/mapping.json.gz");
  if (!quiet) runMap();
}
function runMap() {
  const key = $("mlaw").value, q = $("mq").value.trim(), ws = words(q), rows = mapping[key];
  const isNum = /^\d+[A-Z]?$/i.test(q);
  const hit = rows.filter(r => !q ? true : isNum ? r.old_section.split(/[^0-9A-Za-z]+/).some(p => p.toUpperCase() === q.toUpperCase()) || r.old_section.toUpperCase().startsWith(q.toUpperCase() + "(") : ws.every(w => norm(r.subject + " " + r.summary).includes(w)));
  const [o, n] = key === "ipc_bns" ? ["IPC", "BNS"] : key === "crpc_bnss" ? ["CrPC", "BNSS"] : ["Evidence Act", "BSA"];
  const lawId = Object.keys(NEWLAW).find(k => NEWLAW[k] === key), li = C.byId[lawId];
  $("mapcount").textContent = `${hit.length} rows`;
  $("maptab").innerHTML = `<thead><tr><th>${o} section</th><th>${n} section</th><th>Subject</th><th>What changed</th></tr></thead><tbody>` + hit.slice(0, 400).map(r => `<tr><td>${esc(r.is_new_provision ? "New" : r.old_section)}</td><td>${li != null ? `<a href="#${lawHash(lawId)}--s${esc(r.new_section.split("(")[0])}">${esc(r.new_section)}</a>` : esc(r.new_section)}</td><td>${hl(r.subject, ws)}</td><td>${hl(r.summary, ws)}</td></tr>`).join("") + "</tbody>";
}
$("f-map").addEventListener("submit", e => { e.preventDefault(); runMap(); });
$("mlaw").addEventListener("change", runMap);

// ---------- rules and notifications ----------
async function loadSub() {
  if (!sub) {
    $("subcount").textContent = "Loading…";
    sub = await getJSON("data/sub.json.gz", n => $("subcount").textContent = `Loading… ${mb(n)}`);
    sub.n = sub.rows.map(r => norm(r[2] + " " + (r[4] >= 0 ? C.rows[r[4]][F.title] : "") + " " + (r[6] || "")));
    opts($("rt"), "All types", sub.types.map((t, i) => [i, t]));
  }
  runSub();
}
function runSub() {
  const ws = words($("qr").value), j = $("rj").value, t = $("rt").value;
  subList = [];
  for (let k = 0; k < sub.rows.length; k++) {
    const r = sub.rows[k];
    if (j && r[1] !== j) continue; if (t && r[0] !== +t) continue;
    if (ws.length && !ws.every(w => sub.n[k].includes(w))) continue;
    subList.push(k);
  }
  subList.sort((a, b) => String(sub.rows[b][3] || "").localeCompare(String(sub.rows[a][3] || "")));
  subPage = 0; drawSub(ws);
}
function drawSub(ws) {
  ws = ws || words($("qr").value);
  $("subcount").textContent = `${subList.length.toLocaleString("en-IN")} records`;
  $("subres").innerHTML = subList.slice(subPage * PAGE, subPage * PAGE + PAGE).map(k => {
    const r = sub.rows[k], parent = r[4] >= 0 ? row(r[4]) : null;
    return `<li><a class="t" href="${esc(r[5])}">${hl(r[2], ws)}</a><div class="meta">${esc(sub.types[r[0]])} · ${esc(jurName(r[1]))}${r[3] ? " · " + esc(r[3]) : ""}${r[6] ? " · " + esc(r[6]) : ""}</div>${parent ? `<div class="meta">Under <a href="#${lawHash(parent.id)}">${esc(parent.title)}</a></div>` : ""}</li>`;
  }).join("");
  pager($("subpager"), subPage, subList.length, p => { subPage = p; drawSub(); });
}
$("f-sub").addEventListener("submit", e => { e.preventDefault(); runSub(); });
$("rj").addEventListener("change", runSub); $("rt").addEventListener("change", runSub);

// ---------- ask AI (chat.js, loaded on first use) ----------
let askReady = null;
function loadAsk() { if (!askReady) askReady = import("./chat.js").then(m => m.initAsk()).catch(e => { $("askstatus").textContent = "Could not load the chat: " + e.message; }); return askReady; }
window.KC = { get C() { return C; }, get F() { return F; }, row, loadShard, lawHash, jurName, loadHeads };

// ---------- boot ----------
(async () => {
  try {
    C = await getJSON("data/catalog.json.gz", n => $("stats").innerHTML = `<div><b>${mb(n)}</b><span>Loading the catalogue</span></div>`);
  } catch (e) { $("stats").innerHTML = `<div class="warn">Could not load the catalogue: ${esc(e.message)}</div>`; return; }
  C.f.forEach((k, j) => F[k] = j);
  C.byId = {}; C.byHash = {};
  C.ntitle = C.rows.map(r => norm(r[F.title]));
  C.nextra = C.rows.map(r => norm([r[F.ministry], r[F.sectors].map(k => C.sectors[k]).join(" "), (r[F.kw] || []).join(" "), r[F.jur], C.jur[r[F.jur]], r[F.year], r[F.id]].join(" ")));
  C.rows.forEach((r, i) => { C.byId[r[F.id]] = i; C.byHash[lawHash(r[F.id])] = i; });
  const byJ = {}; for (const r of C.rows) byJ[r[F.jur]] = (byJ[r[F.jur]] || 0) + 1;
  const jurs = Object.keys(C.jur).sort((a, b) => (a === "central" ? -1 : b === "central" ? 1 : C.jur[a].localeCompare(C.jur[b])));
  for (const id of ["fj", "sj", "rj"]) opts($(id), "All jurisdictions", jurs.map(j => [j, C.jur[j]]));
  opts($("ft"), "All types", [...new Set(C.rows.map(r => r[F.type]))].map(t => [t, TYPE[t] || t]));
  opts($("fs"), "All sectors", C.sectors.map((s, i) => [i, s]).sort((a, b) => a[1].localeCompare(b[1])));
  const nsec = C.rows.reduce((a, r) => a + (r[F.nsec] || 0), 0);
  $("stats").innerHTML = [[C.rows.length, "laws"], [nsec, "sections"], [C.nsub, "rules, notifications and orders"], [jurs.length, "jurisdictions"]].map(([n, t]) => `<div><b>${Number(n).toLocaleString("en-IN")}</b><span>${t}</span></div>`).join("");
  const top = Object.entries(byJ).sort((a, b) => b[1] - a[1]).slice(0, 12), max = top[0][1];
  $("jurbars").innerHTML = top.map(([j, n]) => `<div data-j="${esc(j)}" role="button" tabindex="0"><span>${esc(C.jur[j])}</span><i style="width:${(n / max * 100).toFixed(1)}%"></i><em>${n.toLocaleString("en-IN")}</em></div>`).join("");
  $("jurbars").querySelectorAll("div").forEach(d => { const go = () => { $("fj").value = d.dataset.j; if (location.hash) location.hash = ""; show("find"); runFind(); }; d.addEventListener("click", go); d.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); });
  $("gen").textContent = `Data built ${C.generated} from India Code records retrieved ${C.retrieved}.`;
  runFind(); route();
})();
addEventListener("claude:export", e => e.detail.setRows("#findres", findList.slice(0, 500).map(i => { const x = row(i); return {Title: x.title, Jurisdiction: jurName(x.jur), Year: x.year, Number: x.num, Link: x.url}; })));
}
