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

// ---------- colour theme ----------
// "system" follows the device setting (light when the browser cannot tell); "light" and "dark" are the reader's choice, kept in this browser.
const THEME_ICON = {
  system: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>',
  light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></svg>',
  dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="currentColor"/></svg>',
};
const THEME_NAME = {system: "Auto", light: "Light", dark: "Dark"};
const THEME_SAY = {system: "follows your system setting", light: "light", dark: "dark"};
function getTheme() { try { const t = localStorage.getItem("kc-theme"); return t === "light" || t === "dark" ? t : "system"; } catch { return "system"; } }
function setTheme(t) {
  try { if (t === "system") localStorage.removeItem("kc-theme"); else localStorage.setItem("kc-theme", t); } catch {}
  if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  // The browser bar colour: pinned to the chosen theme, or left to the system media queries.
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    if (!m.dataset.media) m.dataset.media = m.getAttribute("media") || "";
    if (t === "system") m.setAttribute("media", m.dataset.media); else m.setAttribute("media", m.dataset.media.includes(t) ? "all" : "not all");
  });
  const b = $("theme"), sel = $("themesel");
  if (b) { b.innerHTML = THEME_ICON[t] + `<span>${THEME_NAME[t]}</span>`; b.setAttribute("aria-label", `Colour theme: ${THEME_SAY[t]}. Change theme`); b.title = `Theme: ${THEME_SAY[t]}`; }
  if (sel) sel.value = t;
}
$("theme")?.addEventListener("click", () => setTheme({system: "light", light: "dark", dark: "system"}[getTheme()]));
$("themesel")?.addEventListener("change", e => setTheme(e.target.value));
setTheme(getTheme());

// ---------- views ----------
const VIEWS = ["find", "bills", "ask", "sec", "map", "sub", "about", "law", "cite"];
function show(v) {
  for (const x of VIEWS) { $("v-" + x).classList.toggle("hidden", x !== v); const b = $("t-" + x); if (b) b.classList.toggle("on", x === v); }
  document.body.dataset.view = v;
  const on = $("t-" + v);
  if (MOBILE.matches) { if (on) on.scrollIntoView({block: "nearest", inline: "center"}); else document.querySelector("nav.tabs .wrap").scrollLeft = 0; }
}
const MOBILE = matchMedia("(max-width: 700px)");
function route() {
  let h = location.hash.slice(1); try { h = decodeURIComponent(h); } catch {}
  if (h.startsWith("law-")) { const i = C.byHash[h.split("--")[0]]; if (i != null) return openLaw(i, h.split("--")[1]); }
  if (h.startsWith("bill-")) return openBill(h);
  if (h.startsWith("old-to-new?")) { const u = new URLSearchParams(location.hash.split("?")[1]); $("mq").value = u.get("q") || ""; $("mlaw").value = u.get("law") || ""; if ($("mlaw").selectedIndex < 0) $("mlaw").value = ""; show("map"); loadMap(); return scrollTo({top: 0}); }
  const v = {ask:"ask", sections:"sec", "old-to-new":"map", rules:"sub", about:"about", citations:"cite", bills:"bills"}[h] || "find";
  show(v);
  if (v === "ask") loadAsk(); if (v === "map") loadMap(); if (v === "sub") loadSub(); if (v === "sec") loadHeads(); if (v === "cite") loadCite(); if (v === "bills") loadBills();
  if (v !== "find" && v !== "law") scrollTo({top: 0});
}
for (const [b, h] of [["find", ""], ["bills", "bills"], ["ask", "ask"], ["sec", "sections"], ["map", "old-to-new"], ["sub", "rules"], ["about", "about"]])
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
    if (r && x[F.st] !== r) continue;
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
   <div class="meta">${esc(jurName(x.jur))} · ${esc(TYPE[x.type] || x.type)} ${esc(x.num || "")} of ${esc(x.year || "?")}${x.st !== "c" ? " · <b>" + esc(C.status[x.st]) + "</b>" : ""} · ${x.shard ? (x.nsec ? esc(x.nsec) + " sections" : "full text") : "text not on India Code"}${x.langs.length ? " · " + x.langs.map(l => esc(LANG[l] || l)).join(", ") : ""}</div>
   <div>${secs}${x.ministry ? `<span class="chip">${esc(x.ministry)}</span>` : ""}</div></li>`;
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
// ---------- status and history ----------
let hist = null;
async function loadHist() { if (!hist) hist = await getJSON("data/history.json.gz"); return hist; }
const ST_CLASS = {r: "r", s: "r", p: "", o: "", n: "", c: "g", u: ""};
const stChip = x => `<a class="chip ${ST_CLASS[x.st] || ""}" href="${esc(x.stsrc || x.url)}" title="Source for this status">${esc(C.status[x.st] || "Status not stated")}</a>`;
const SRC = (url, label) => url ? ` <a class="src" href="${esc(url)}">${esc(label || "source")}</a>` : "";
function lawLink(id, title) { const i = C.byId[id]; return i != null ? `<a href="#${lawHash(id)}">${esc(row(i).title)}</a>` : esc(title || id); }
function statusBox(x, H) {
  const ev = (H && H.ev) || [], j = jurName;
  const why = {
    c: `India Code lists this law as not repealed, and no repeal of it was found in the text of any other law on India Code (checked ${esc(C.history_checked)}).${SRC(x.url, "India Code page")}`,
    u: `India Code gives no repeal status for this law, and no repeal of it was found in the text of any other law on India Code (checked ${esc(C.history_checked)}).${SRC(x.url, "India Code page")}`,
    o: `An ordinance stops operating six weeks after the legislature next meets unless it is passed as an Act, under Article 123(2) of the Constitution (Article 213(2) for state ordinances).${SRC(x.stsrc, "Constitution of India on India Code")}`,
    n: `India Code lists this Act under "Acts not enforced": it has been passed but not yet brought into force.${SRC(x.url, "India Code page")}`,
  }[x.st] || "";
  const evHtml = ev.map(([t, by, byT, src, how, text, inJ]) => `<li>${t === "spent" ? "Listed as spent (it has done its work and no longer has effect)" : t === "repealed" ? (by ? "Repealed by " + lawLink(by, byT) : "Repealed") : `Repealed in ${esc(j(inJ))} by ${lawLink(by, byT)}`}, ${esc(how)}.${SRC(src, "Source on India Code")}${text ? `<div class="meta">“${esc(text.length > 300 ? text.slice(0, 300) + "…" : text)}”</div>` : ""}</li>`).join("");
  const reps = (H && H.repeals) || [];
  const repHtml = reps.length ? `<details class="box"><summary><b>This law repealed ${reps.length} other law${reps.length > 1 ? "s" : ""}</b></summary><ul>${reps.map(([id, t, ty, inJ]) => `<li>${lawLink(id, t)}${ty !== "repealed" ? ` <span class="meta">(in ${esc(j(inJ))} only)</span>` : ""}</li>`).join("")}</ul></details>` : "";
  return `<div class="box stbox ${esc(x.st)}"><div><b>Status: ${esc(C.status[x.st])}</b></div>${why ? `<div class="meta">${why}</div>` : ""}${evHtml ? `<ul>${evHtml}</ul>` : ""}<div class="meta">Repeals were found automatically in India Code texts and may contain errors. Check the cited source.</div></div>${repHtml}`;
}
function openStub(x, H) {
  $("v-law").innerHTML = `<div style="max-width:90ch;margin:24px 0 60px"><div class="meta">${esc(jurName(x.jur))} · ${esc(TYPE[x.type] || x.type)} ${esc(x.num || "")} of ${esc(x.year || "?")} · <code>${esc(x.id)}</code></div>
   <h2 style="font-size:clamp(26px,4vw,38px)">${esc(x.title)}</h2>
   <div>${stChip(x)}</div>
   ${statusBox(x, H)}
   ${x.jur === "central" ? '<div id="lawbills"></div>' : ""}
   <p>India Code does not carry this law's text. It is listed here because a law on India Code repealed it, and the source above is where that repeal is recorded.</p>
   <p class="meta">Where to look for the original text: the <a href="https://egazette.gov.in">e-Gazette of India</a> (Government) for laws from 1922 on, the <a href="https://www.abhilekh-patal.in">National Archives of India, Abhilekh Patal</a> (Government) for older laws, and the state gazette for state laws.</p></div>`;
  if (x.jur === "central") lawBills(x);
  scrollTo({top: 0});
}
async function openLaw(i, anchor) {
  const x = row(i), el = $("v-law"); show("law");
  let H = null; try { H = (await loadHist())[x.id]; } catch {}
  if (!x.shard) return openStub(x, H);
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
     <div>${stChip(x)}${x.sectors.map(k => `<span class="chip">${esc(C.sectors[k])}</span>`).join("")}</div>
    </div>
    ${statusBox(x, H)}
    ${x.jur === "central" ? '<div id="lawbills"></div>' : ""}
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
    ${mapKey && mapping?.source ? `<div class="meta">Links from these sections to the old law (“Replaces”) come from the ${esc(mapping.source.publisher)} (Government):${(mapping.source.urls || []).filter(u => u.toLowerCase().includes({ipc_bns: "bns_to_ipc", crpc_bnss: "bnss_to_crpc", iea_bsa: "bsa"}[mapKey])).map(u => SRC(u, "correspondence table (PDF)")).join("")}</div>` : ""}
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
        const oldHtml = old.length ? `<div class="meta">Replaces: ${[...new Set(old)].map(o => { const sn = (o.match(/\d+(?:-?[A-Z]+)?/) || [""])[0].replace("-", ""); return C.byId[oldId] != null && sn ? `<a class="chip g" href="#${lawHash(oldId)}--s${esc(sn)}">${esc(o)}</a>` : `<span class="chip g">${esc(o)}</span>`; }).join("")}</div>` : "";
        const open = !collapsed || ws.length || ("s" + num) === anchor;
        return `<section class="sec" id="${lawHash(x.id)}--s${esc(num)}"><details class="secd"${open ? " open" : ""}><summary><h3>${esc(num)}. ${esc(hd?.en || "")}</h3></summary>${oldHtml}<div class="cols">${parts}</div>${missing.length ? `<div class="meta">${missing.map(l => esc(LANG[l] || l)).join(", ")}: not split into sections yet; the full text is at the end of this page.</div>` : ""}${foot ? `<details class="foot"><summary>Amendment notes</summary>${hl(foot, ws)}</details>` : ""}<div class="meta"><a href="${esc(url || x.url)}">${(url || x.url).includes("indiacode.gov.in") ? "Section on India Code" : "Source PDF (Government)"}</a></div></details></section>`;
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
  if (x.jur === "central") lawBills(x);
  const tocd = $("tocd");
  if (tocd) tocd.querySelector(".toclist").addEventListener("click", e => { if (e.target.closest("a") && MOBILE.matches) tocd.open = false; });
  if (anchor) document.getElementById(lawHash(x.id) + "--" + anchor)?.scrollIntoView(); else scrollTo({top: 0});
}

// ---------- bills (sansad.in) ----------
let B = null, BF = {}, billsReady = null, billPage = 0, billList = [];
const HOUSE = {LS: "Lok Sabha", RS: "Rajya Sabha"};
const BTYPE = {G: "Government bill", P: "Private member's bill"};
const BST_CLASS = {as: "g", pe: "y", pd: "y", pa: "y", la: "r", ng: "r", wd: "", rm: "", rp: "r", ns: ""};
const UPC = ["pe", "pd", "pa"];
const brow = i => { const r = B.rows[i]; const o = {i}; B.f.forEach((k, j) => o[k] = r[j]); return o; };
const billHash = id => "bill-" + id.replace(/^\/in\/central\/bill\//, "").replace(/[^a-zA-Z0-9]+/g, "-");
const fmtD = d => { if (!d) return ""; const [y, m, dd] = d.split("-"); return new Date(Date.UTC(+y, +m - 1, +dd)).toLocaleDateString("en-IN", {day: "numeric", month: "short", year: "numeric", timeZone: "UTC"}); };
const tcase = t => /[a-z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s(“"'-])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(Of|And|The|In|For|On|To|By|With)\b/g, (m, w, o) => o ? w.toLowerCase() : w);
const billSrc = x => B.pages[x.house];
const isNewAct = x => x.st === "as" && !x.linked && x.d[5] && x.d[5] >= B.newSince;
function loadBills() {
  if (!billsReady) billsReady = (async () => {
    $("billcount").textContent = "Loading the bill lists…";
    B = await getJSON("data/bills.json.gz", n => $("billcount").textContent = `Loading the bill lists… ${mb(n)}`);
    B.f.forEach((k, j) => BF[k] = j);
    B.byId = {}; B.byHash = {}; B.byAct = {};
    B.rows.forEach((r, i) => { B.byId[r[BF.id]] = i; B.byHash[billHash(r[BF.id])] = i; for (const k of [r[BF.act], r[BF.amends]]) if (k) (B.byAct[k] ||= []).push(i); });
    B.ntitle = B.rows.map(r => norm([r[BF.title], r[BF.ministry], r[BF.by], r[BF.cat], r[BF.year], HOUSE[r[BF.house]]].join(" ")));
    const y = new Date(); y.setFullYear(y.getFullYear() - 2); B.newSince = y.toISOString().slice(0, 10);
    const cnt = {}; let fresh = 0; for (let i = 0; i < B.rows.length; i++) { const x = brow(i); cnt[x.st] = (cnt[x.st] || 0) + 1; if (isNewAct(x)) fresh++; }
    opts($("bs"), "All statuses", [["up", "In Parliament now (pending or awaiting assent)"], ["new", "New Acts not yet on India Code"], ...Object.entries(B.status).map(([k, v]) => [k, `${v} (${(cnt[k] || 0).toLocaleString("en-IN")})`])]);
    $("bs").value = "up";
    const nIF = C.rows.filter(r => r[F.st] === "n").length;
    const cards = [["pe", (cnt.pe || 0) + (cnt.pd || 0), "bills pending in Parliament"], ["pa", cnt.pa || 0, "passed, assent not yet shown"], ["new", fresh, "new Acts not yet on India Code (last two years)"], ["nif", nIF, "Acts passed but not yet in force (India Code)"], ["all", B.rows.length, "bills since 1952"]];
    $("upc").innerHTML = cards.map(([k, n, t]) => `<button type="button" data-k="${k}"><b>${n.toLocaleString("en-IN")}</b><span>${esc(t)}</span></button>`).join("");
    $("upc").querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.k;
      if (k === "nif") { $("fr").value = "n"; location.hash = ""; show("find"); runFind(); return; }
      $("bs").value = {pe: "up", all: ""}[k] ?? k; $("qb").value = ""; runBills();
    }));
    $("billsrc").innerHTML = `Source (Government): <a href="${esc(B.pages.LS)}">Lok Sabha bills</a> and <a href="${esc(B.pages.RS)}">Rajya Sabha bills</a> on sansad.in, retrieved ${esc(B.retrieved)}. Acts not yet in force come from India Code's “Acts not enforced” list.`;
    for (const id of ["bs", "bh", "bt", "bo"]) $(id).addEventListener("change", runBills);
    $("f-bills").addEventListener("submit", e => { e.preventDefault(); runBills(); });
    runBills();
  })().catch(e => { $("billcount").textContent = "Could not load the bill lists: " + e.message; billsReady = null; });
  return billsReady;
}
function runBills() {
  const ws = words($("qb").value), st = $("bs").value, h = $("bh").value, t = $("bt").value, o = $("bo").value, out = [];
  for (let i = 0; i < B.rows.length; i++) {
    const r = B.rows[i];
    if (st === "up" ? !UPC.includes(r[BF.st]) : st === "new" ? !isNewAct(brow(i)) : st && r[BF.st] !== st) continue;
    if (h && r[BF.house] !== h) continue;
    if (t && r[BF.type] !== t) continue;
    if (ws.length && !ws.every(w => B.ntitle[i].includes(w))) continue;
    out.push(i);
  }
  const key = i => B.rows[i][BF.d][0] || String(B.rows[i][BF.year]);
  if (o === "old") out.sort((a, b) => key(a).localeCompare(key(b)));
  else if (o === "az") out.sort((a, b) => B.rows[a][BF.title].localeCompare(B.rows[b][BF.title]));
  else if (st === "up") out.sort((a, b) => (B.rows[a][BF.type] === "G" ? 0 : 1) - (B.rows[b][BF.type] === "G" ? 0 : 1) || key(b).localeCompare(key(a)));
  // default order in the file is newest first
  billList = out; billPage = 0; drawBills(ws);
}
function billChip(x) { return `<span class="chip ${BST_CLASS[x.st] || ""}">${esc(B.status[x.st])}</span>`; }
function billItem(i, ws) {
  const x = brow(i);
  return `<li><a class="t" href="#${billHash(x.id)}">${hl(tcase(x.title), ws || [])}</a>
   <div class="meta">${esc(HOUSE[x.house])} · Bill No. ${esc(x.num)} of ${esc(x.year)} · ${esc(BTYPE[x.type] || "Type not stated")}${x.d[0] ? " · introduced " + esc(fmtD(x.d[0])) : ""}${x.ministry ? " · " + esc(tcase(x.ministry)) : ""}${x.by ? " · " + esc(x.by) : ""}</div>
   <div>${billChip(x)}${x.act ? (x.linked ? `<a class="chip g" href="#${lawHash(x.act)}">Act ${esc(x.act.split("/").pop())} of ${esc(x.act.split("/")[4])}</a>` : `<span class="chip">Act ${esc(x.act.split("/").pop())} of ${esc(x.act.split("/")[4])}</span>`) : ""}</div></li>`;
}
function drawBills(ws) {
  ws = ws || words($("qb").value);
  $("billcount").textContent = `${billList.length.toLocaleString("en-IN")} bills`;
  $("billres").innerHTML = billList.slice(billPage * PAGE, billPage * PAGE + PAGE).map(i => billItem(i, ws)).join("");
  pager($("billpager"), billPage, billList.length, p => { billPage = p; drawBills(); });
}
async function openBill(h) {
  show("law"); const el = $("v-law");
  el.innerHTML = `<div class="status" style="margin-top:24px">Loading the bill…</div>`;
  try { await loadBills(); } catch {}
  const i = B && B.byHash[h];
  if (i == null) { el.innerHTML = `<p class="warn">Bill not found.</p>`; return; }
  const x = brow(i), [dIn, dLS, dRS, dRef, dRep, dAs] = x.d, other = x.house === "LS" ? "RS" : "LS";
  const E = esc;  // every data value in a step is escaped here; steps are HTML
  const steps = [
    [true, `Introduced in the ${HOUSE[x.house]}${dIn ? " on " + E(fmtD(dIn)) : ""}${x.by ? " by " + E(x.by) : ""}`],
    dRef && [true, `Referred to a committee on ${E(fmtD(dRef))}`],
    dRep && [true, `Committee report presented on ${E(fmtD(dRep))}`],
    ...[[x.house, x.house === "LS" ? dLS : dRS], [other, other === "LS" ? dLS : dRS]].map(([hs, d]) => d ? [true, `Passed by the ${HOUSE[hs]} on ${E(fmtD(d))}`] : (UPC.includes(x.st) || x.st === "as") ? [false, `Not yet passed by the ${HOUSE[hs]} (no date on sansad.in)`] : null),
    x.st === "as" ? [true, `Assent${dAs ? " on " + E(fmtD(dAs)) : ""}`] : UPC.includes(x.st) ? [false, "Assent: not yet shown"] : [true, E(B.status[x.st])],
    x.act && [true, `Became Act ${E(x.act.split("/").pop())} of ${E(x.act.split("/")[4])}${x.linked ? ": " + lawLink(x.act) : " (this Act is not in India Code's main list)"}`],
  ].filter(Boolean);
  const docs = x.files.map(([lab, u]) => `<a class="chip" href="${esc(u)}">${esc(lab)} (PDF)</a>`).join("");
  const note = x.sst && B.status[{Passed: "pa", Pending: "pe"}[x.sst]] && x.st === "as" ? `<div class="meta">sansad.in lists this bill as “${esc(x.sst)}” but also shows its assent date, so it is shown here as assented.</div>` : "";
  el.innerHTML = `<div style="max-width:90ch;margin:24px 0 60px"><div class="meta">${esc(HOUSE[x.house])} · ${esc(BTYPE[x.type] || "Type not stated")} · Bill No. ${esc(x.num)} of ${esc(x.year)}${x.cat ? " · " + esc(x.cat) : ""}${x.ministry ? " · Ministry of " + esc(tcase(x.ministry)) : ""} · <code>${esc(x.id)}</code></div>
   <h2 style="font-size:clamp(24px,4vw,36px)">${esc(tcase(x.title))}</h2>
   <div>${billChip(x)}</div>
   <div class="box stbox ${x.st === "as" ? "c" : UPC.includes(x.st) ? "o" : "r"}"><b>Stages</b><ul class="tl">${steps.map(([done, t]) => `<li class="${done ? "done" : ""}">${t}</li>`).join("")}</ul>${note}</div>
   ${x.amends ? `<div class="box">Amends ${lawLink(x.amends)} <span class="meta">(matched by the bill's title, not checked by hand; the bill's text says exactly what it changes)</span></div>` : ""}
   <div class="box"><b>Official documents</b><div>${docs || '<span class="meta">sansad.in has no PDF for this bill.</span>'}</div>
    <div class="meta">Source (Government): <a href="${esc(billSrc(x))}">${esc(HOUSE[x.house])} bills list on sansad.in</a>, retrieved ${esc(B.retrieved)}.</div></div>
   ${UPC.includes(x.st) ? `<p class="meta">A bill is not law until it is passed by both Houses, gets the President's assent and is brought into force. Check the bill's latest stage on sansad.in.</p>` : ""}</div>`;
  scrollTo({top: 0});
}
async function lawBills(x) {
  const box = $("lawbills"); if (!box) return;
  try { await loadBills(); } catch { return; }
  const list = (B.byAct[x.id] || []).map(brow).sort((a, b) => (b.d[0] || String(b.year)).localeCompare(a.d[0] || String(a.year)));
  if (!list.length) { box.remove(); return; }
  const made = list.filter(b => b.act === x.id), amd = list.filter(b => b.act !== x.id);
  const li = b => `<li><a href="#${billHash(b.id)}">${esc(tcase(b.title))}</a> <span class="meta">${esc(HOUSE[b.house])}, ${esc(b.year)}</span> ${billChip(b)}</li>`;
  box.innerHTML = `<details class="box"${made.length ? " open" : ""}><summary><b>In Parliament: ${made.length ? "the bill that made this law" + (amd.length ? " and " : "") : ""}${amd.length ? `${amd.length} bill${amd.length > 1 ? "s" : ""} to amend it` : ""}</b></summary>
   ${made.length ? `<ul>${made.map(li).join("")}</ul>` : ""}${amd.length ? `<div class="meta">Amendment bills are matched by title and may include near misses.</div><ul>${amd.map(li).join("")}</ul>` : ""}
   <div class="meta">Source (Government): bill lists of the <a href="${esc(B.pages.LS)}">Lok Sabha</a> and <a href="${esc(B.pages.RS)}">Rajya Sabha</a> on sansad.in.</div></details>`;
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

// ---------- citations ----------
const SOURCES = [
  ["India Code", "Government", "Text, sections, translations, rules, notifications, repeal clauses and schedules, status", ["https://indiacode.gov.in", "https://indiacode.gov.in/server/api"]],
  ["Constitution of India (on India Code)", "Government", "Rule that ordinances cease to operate: Articles 123(2) and 213(2)", ["https://indiacode.gov.in/handle/123456789/492360"]],
  ["Bureau of Police Research and Development, Ministry of Home Affairs (hosted by Kerala Prisons)", "Government", "Old to new criminal law section tables (IPC to BNS, CrPC to BNSS, Evidence Act to BSA)", "MAPPING"],
  ["PRS Legislative Research", "Non-government", "Notes on IPC offences left out of the BNS (sedition, adultery, section 377, attempt to suicide)", ["https://prsindia.org/files/bills_acts/bills_parliament/2023/Legislistive_Brief-Bharatiya_Nyaya_Sanhita_2023.pdf"]],
  ["India Code, Repeal Acts and Spent Acts collections", "Government", "4,651 repealed and spent central Acts back to 1834, with their PDFs and repeal notes", ["https://indiacode.gov.in/handle/123456789/487807"]],
  ["Maharashtra Police, Government of Maharashtra", "Government", "Text of the repealed Indian Penal Code, 1860 and Code of Criminal Procedure, 1973 (India Code no longer carries them)", ["https://www.mahapolice.gov.in/uploads/acts_rules/TheIndianPenalCode.pdf", "https://www.mahapolice.gov.in/uploads/acts_rules/TheCodeOfCriminalProcedure1973.pdf"]],
  ["Uttar Pradesh Police, Government of Uttar Pradesh", "Government", "Text of the repealed Indian Evidence Act, 1872", ["https://www.uppolice.gov.in/Site-Content/uploaded-content/pdf/ieact.pdf"]],
  ["Lok Sabha and Rajya Sabha bill lists on sansad.in, Parliament of India", "Government", "Every bill since 1952: stages, dates, ministry, PDFs, and the Act it became", ["https://sansad.in/ls/legislation/bills", "https://sansad.in/rs/legislation/bills", "https://sansad.in/api_rs/legislation/getBills"]],
  ["e-Gazette of India", "Government", "Pointer for the original text of repealed laws", ["https://egazette.gov.in"]],
  ["National Archives of India, Abhilekh Patal", "Government", "Pointer for the text of pre-1947 laws", ["https://www.abhilekh-patal.in"]],
  ["Hugging Face", "Non-government", "AI models your browser downloads: bge-small-en-v1.5 (search) and the chat models you pick", ["https://huggingface.co/Xenova/bge-small-en-v1.5", "https://huggingface.co/BAAI/bge-small-en-v1.5", "https://huggingface.co/mlc-ai"]],
  ["MLC WebLLM and Hugging Face transformers.js, loaded from jsDelivr", "Non-government", "Code that runs the AI models in your browser", ["https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm", "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm", "https://github.com/mlc-ai/web-llm"]],
  ["Google Fonts", "Non-government", "Inter, Space Grotesk, Noto Sans Devanagari and Noto Sans Tamil fonts", ["https://fonts.google.com"]],
  ["Tesseract OCR", "Non-government", "Reading Hindi text from official PDFs whose fonts copy as garbled text", ["https://github.com/tesseract-ocr/tesseract"]],
  ["Your browser's built-in AI (Chrome)", "Non-government", "Optional on-device translation and chat", ["https://developer.chrome.com/docs/ai/built-in"]],
  ["GitHub Pages and Cloudflare", "Non-government", "Hosting and delivery of kanooncode.com", ["https://pages.github.com", "https://www.cloudflare.com"]],
];
let citeReady = false, citePage = 0;
async function loadCite() {
  if (!citeReady) {
    citeReady = true;
    if (!mapping) { try { mapping = await getJSON("data/mapping.json.gz"); } catch {} }
    $("citesrc").querySelector("tbody").innerHTML = SOURCES.map(([n, k, use, urls]) => { const u = urls === "MAPPING" ? (mapping?.source?.urls || []) : urls;
      return `<tr><td><b>${esc(n)}</b></td><td class="${k === "Government" ? "kind-g" : "kind-n"}">${esc(k)}</td><td>${esc(use)}</td><td>${u.map(x => `<a href="${esc(x)}">${esc(x.replace(/^https?:\/\//, ""))}</a>`).join("<br>")}</td></tr>`; }).join("");
    $("citej").innerHTML = $("fj").innerHTML;
    $("citej").addEventListener("change", () => { citePage = 0; drawCite(); });
    let t; $("citeq").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { citePage = 0; drawCite(); }, 250); });
  }
  $("citecount").textContent = C.n_citations ? `${C.n_citations.toLocaleString("en-IN")} links` : "";
  drawCite();
}
function drawCite() {
  const j = $("citej").value, ws = words($("citeq").value), list = [];
  for (let i = 0; i < C.rows.length; i++) { const r = C.rows[i]; if (j && r[F.jur] !== j) continue; if (ws.length && !ws.every(w => C.ntitle[i].includes(w))) continue; list.push(i); }
  $("citeinfo").textContent = `${list.length.toLocaleString("en-IN")} laws`;
  $("citelist").innerHTML = list.slice(citePage * PAGE, citePage * PAGE + PAGE).map(i => { const x = row(i);
    return `<li><a class="t" href="#${lawHash(x.id)}">${esc(x.title)}</a><div class="meta">${esc(jurName(x.jur))} · ${x.shard ? `<a href="${esc(x.url)}">${esc(x.url)}</a> (India Code, Government)` : "Not on India Code"} · status: ${stChip(x)}${x.stsrc && x.stsrc !== x.url ? ` <a href="${esc(x.stsrc)}">${esc(x.stsrc)}</a>` : ""}</div></li>`; }).join("");
  pager($("citepager"), citePage, list.length, p => { citePage = p; drawCite(); });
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

// ---------- old to new (search rules are in mapsearch.js) ----------
let MS = null, mapIx = null, mapRes = null, mapPage = 0, mapTimer = 0, mapLoading = null;
const MAPTRY = ["420", "302", "498A", "CrPC 154", "BNS 103", "FIR", "anticipatory bail", "cheating", "sedition"];
function loadMap() {
  if (mapIx) { runMap(); return mapLoading; }
  $("mapcount").textContent = "Loading…";
  return mapLoading ||= (async () => {
    try {
      [MS, mapping] = await Promise.all([import("./mapsearch.js"), mapping || getJSON("data/mapping.json.gz")]);
      mapIx = MS.buildIndex(mapping);
    } catch (e) { mapLoading = null; $("mapcount").textContent = "Could not load the comparison tables: " + e.message; return; }
    $("mapsrc").innerHTML = `Source: ${esc(mapping.source.publisher)} (Government). ${mapping.source.urls.map((u, i) => `<a href="${esc(u)}">${["IPC and BNS", "CrPC and BNSS", "Evidence Act and BSA"][i]} table (PDF)</a>`).join(", ")}. Everyday-word matches are chosen by this site to help you find sections. They are not part of the official tables.`;
    runMap();
  })();
}
function secLink(key, side, sec, label) {
  const P = MS.PAIRS[key], s = MS.parseSections(sec)[0], id = side === "n" ? P.newId : P.oldId;
  const ok = s && C?.byId[id] != null && (side === "n" || mapping.old_text?.[key]?.includes(s.n));
  return ok ? `<a href="#${lawHash(id)}--s${esc(s.n)}">${esc(label)}</a>` : esc(label);
}
const mapOld = x => secLink(x.key, "o", x.r.old_section, `${MS.PAIRS[x.key].o} ${MS.prettySection(x.r.old_section)}`);
const mapNew = x => secLink(x.key, "n", x.r.new_section, /^\d/.test(x.r.new_section) ? `${MS.PAIRS[x.key].n} ${MS.prettySection(x.r.new_section)}` : `${MS.prettySection(x.r.new_section)} (${MS.PAIRS[x.key].n})`);
const oldBlank = x => !MS.parseSections(x.r.old_section).length;
function mapNote(x) {
  const r = x.r;
  if (!r.dropped) return "";
  return `${esc(r.note || "The official table does not match this old section to any new section.")}${r.see.length ? ` See ${r.see.map(s => secLink(x.key, "n", s, `${MS.PAIRS[x.key].n} ${s}`)).join(", ")}.` : ""}${r.sources.map(([t, u]) => ` <a class="src" href="${esc(u)}">Source: ${esc(t)}</a>`).join("")}`;
}
function runMap() {
  if (!mapIx) return;
  const q = $("mq").value.trim(), only = $("mlaw").value;
  mapRes = MS.search(mapIx, q, only); mapPage = 0;
  const u = new URLSearchParams(); if (q) u.set("q", q); if (only) u.set("law", only);
  if (!$("v-map").classList.contains("hidden")) history.replaceState(history.state, "", "#old-to-new" + (String(u) ? "?" + u : ""));
  const n = mapRes.hits.length, secs = mapRes.mode === "section";
  // For a section number, say the answer in words above the table.
  $("mapans").innerHTML = secs && n && n <= 8 ? `<div class="box"><ul>${mapRes.hits.map(({x, side}) => `<li>${x.r.dropped ? `<b>${mapOld(x)}</b> has no matching new section in the official table.`
    : x.r.is_new_provision || oldBlank(x) ? `<b>${mapNew(x)}</b> ${x.r.is_new_provision && x.r.old_section ? "is new. It has no old section." : "has no single old section."}`
    : side === "new" ? `<b>${mapNew(x)}</b> replaced <b>${mapOld(x)}</b>` : `<b>${mapOld(x)}</b> is now <b>${mapNew(x)}</b>`}<div class="meta">${esc(x.r.subject)}</div></li>`).join("")}</ul></div>` : "";
  if (!n) $("mapcount").textContent = mapRes.secs.length ? `Section ${mapRes.secs.map(s => s.n + s.sub).join(", ")} is not in the official tables for ${mapRes.lawNames}. Check the number, or search by words.` : `Nothing found for “${q}”. Try a section number, or a simpler word such as “theft” or “bail”.`;
  else $("mapcount").textContent = `${mapRes.note ? mapRes.note + " " : ""}${n.toLocaleString("en-IN")} ${n === 1 ? "row" : "rows"}${q && mapRes.mode === "words" ? ", best match first" : ""}`;
  drawMap();
}
function drawMap() {
  const hits = mapRes.hits.slice(mapPage * PAGE, mapPage * PAGE + PAGE), m = t => MS.mark(t, mapRes.stems, esc);
  $("maptab").innerHTML = hits.length ? "<thead><tr><th>Old section</th><th>New section</th><th>Subject</th><th>What changed</th></tr></thead><tbody>" + hits.map(({x}) =>
    `<tr><td>${x.r.is_new_provision ? (x.r.old_section ? "None (new)" : "Several") : mapOld(x)}</td><td>${x.r.dropped ? `<span class="chip y">Not in the table</span>` : mapNew(x)}</td><td>${m(x.r.subject)}</td><td>${x.r.dropped ? mapNote(x) : m(x.r.summary)}</td></tr>`).join("") + "</tbody>" : "";
  pager($("mappager"), mapPage, mapRes.hits.length, p => { mapPage = p; drawMap(); });
}
$("maptry").insertAdjacentHTML("beforeend", MAPTRY.map(t => `<button type="button">${esc(t)}</button>`).join(""));
$("maptry").addEventListener("click", e => { if (e.target.tagName === "BUTTON") { $("mq").value = e.target.textContent; $("mlaw").value = ""; runMap(); } });
$("f-map").addEventListener("submit", e => { e.preventDefault(); clearTimeout(mapTimer); runMap(); });
$("mq").addEventListener("input", () => { clearTimeout(mapTimer); mapTimer = setTimeout(runMap, 150); });
$("mlaw").addEventListener("change", () => runMap());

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
  $("stats").innerHTML = [[C.n_indiacode, "laws on India Code"], [C.rows.length - C.n_indiacode, "repealed laws traced"], [C.n_bills, "bills in Parliament since 1952"], [nsec, "sections"], [C.nsub, "rules, notifications and orders"], [jurs.length, "jurisdictions"]].filter(([n]) => n).map(([n, t]) => `<div><b>${Number(n).toLocaleString("en-IN")}</b><span>${t}</span></div>`).join("");
  const top = Object.entries(byJ).sort((a, b) => b[1] - a[1]).slice(0, 12), max = top[0][1];
  $("jurbars").innerHTML = top.map(([j, n]) => `<div data-j="${esc(j)}" role="button" tabindex="0"><span>${esc(C.jur[j])}</span><i style="width:${(n / max * 100).toFixed(1)}%"></i><em>${n.toLocaleString("en-IN")}</em></div>`).join("");
  $("jurbars").querySelectorAll("div").forEach(d => { const go = () => { $("fj").value = d.dataset.j; if (location.hash) location.hash = ""; show("find"); runFind(); }; d.addEventListener("click", go); d.addEventListener("keydown", e => { if (e.key === "Enter") go(); }); });
  $("gen").textContent = `Data built ${C.generated} from India Code records retrieved ${C.retrieved}.`;
  runFind(); route();
})();
addEventListener("claude:export", e => e.detail.setRows("#findres", findList.slice(0, 500).map(i => { const x = row(i); return {Title: x.title, Jurisdiction: jurName(x.jur), Year: x.year, Number: x.num, Link: x.url}; })));
}
