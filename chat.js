// Ask AI: retrieval over every section (bge-small embeddings, int8) + an in-browser language model.
// Models are fetched from Hugging Face / the MLC CDN at first use; nothing model-related is hosted here.
const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
const WEBLLM = "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm";
const MODELS = [
  {id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", name: "Qwen 2.5, 1.5B (recommended, about 1.1 GB download)"},
  {id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", name: "Qwen 2.5, 0.5B (fastest, weakest, about 0.4 GB)"},
  {id: "Qwen3.5-2B-q4f16_1-MLC", name: "Qwen 3.5, 2B (about 1.5 GB)"},
  {id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", name: "Llama 3.2, 3B (about 1.8 GB)"},
  {id: "Qwen2.5-3B-Instruct-q4f16_1-MLC", name: "Qwen 2.5, 3B (about 2 GB)"},
  {id: "gemma-2-2b-it-q4f16_1-MLC", name: "Gemma 2, 2B (about 1.4 GB)"},
  {id: "Qwen3.5-4B-q4f16_1-MLC", name: "Qwen 3.5, 4B (best answers, about 2.6 GB, needs a good GPU)"},
  {id: "Qwen2.5-7B-Instruct-q4f16_1-MLC", name: "Qwen 2.5, 7B (about 4.5 GB, desktop GPUs only)"},
];
const SYSTEM = `You are Kanoon Code, an assistant that explains Indian law in plain language.
Answer ONLY from the numbered law sections provided. Cite them like [1] or [2] after each claim.
If the sections do not answer the question, say so and suggest what to search for instead.
Name the law and section when you rely on it. Keep answers short and clear. Answer in the same language as the question.
End with one line: "This is general information, not legal advice."`;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let index = null, embedder = null, engine = null, engineId = null, history = [], busy = false;

function status(t) { $("askstatus").textContent = t; }
async function fetchBytes(url, onBytes) {
  const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status);
  const rd = r.body.getReader(); const parts = []; let n = 0;
  for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(n); }
  const b = new Uint8Array(n); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; } return b;
}
async function loadIndex() {
  if (index) return index;
  const meta = await (await fetch("data/vec/meta.json")).json();
  const total = meta.meta.length, vec = new Int8Array(total * meta.dim);
  let off = 0, got = 0;
  for (let k = 0; k < meta.shards; k++) {
    const b = await fetchBytes(`data/vec/vec-${String(k).padStart(2, "0")}.bin`, n => status(`Loading the search index: ${((got + n) / 1048576).toFixed(0)} of about ${(total * meta.dim / 1048576).toFixed(0)} MB (first time only)`));
    vec.set(new Int8Array(b.buffer, b.byteOffset, b.length), off); off += b.length; got += b.length;
  }
  index = {meta, vec};
  return index;
}
async function embed(text) {
  if (!embedder) {
    status("Loading the search model from Hugging Face (about 35 MB, first time only)…");
    const {pipeline} = await import(TRANSFORMERS);
    embedder = await pipeline("feature-extraction", index.meta.model, {dtype: "q8"});
  }
  const out = await embedder(index.meta.query_prefix + text, {pooling: "cls", normalize: true});
  return out.data;
}
const ACRONYMS = {rti: "right to information", ipc: "indian penal code bharatiya nyaya sanhita", bns: "bharatiya nyaya sanhita", bnss: "bharatiya nagarik suraksha sanhita",
  crpc: "code of criminal procedure bharatiya nagarik suraksha sanhita", bsa: "bharatiya sakshya adhiniyam evidence", fir: "first information report information in cognizable cases",
  posh: "sexual harassment of women at workplace", pocso: "protection of children from sexual offences", gst: "goods and services tax", rera: "real estate regulation",
  ndps: "narcotic drugs psychotropic substances", dv: "domestic violence", mv: "motor vehicles", dpdp: "digital personal data protection", uapa: "unlawful activities prevention",
  pil: "public interest", nri: "non-resident", epf: "employees provident fund", esi: "employees state insurance", mgnrega: "rural employment guarantee", sc: "scheduled castes", st: "scheduled tribes"};
const STOP = new Set("a an the of in on to for and or is are be can my me i we you your what which who how when where does do did with without by from under about any this that it as at law laws act section sections india indian".split(" "));
const normq = s => (s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
function expand(q) {
  const ws = normq(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ws.map(w => ACRONYMS[w] ? w + " " + ACRONYMS[w] : w).join(" ");
}
async function search(q, jur, k = 6) {
  await loadIndex();
  const C = KC.C, F = KC.F, {vec, meta} = index, D = meta.dim, N = meta.meta.length;
  const eq = expand(q), words = [...new Set(eq.split(" ").filter(w => w.length > 2 && !STOP.has(w)))];
  const qv = await embed(eq);
  const cos = i => { let s = 0; const o = i * D; for (let d = 0; d < D; d++) s += qv[d] * vec[o + d]; return s / meta.scale; };
  // states named in the question get a boost; otherwise central law gets a small one
  const named = Object.entries(C.jur).filter(([c, n]) => c !== "central" && normq(q).includes(normq(n))).map(([c]) => c);
  const prior = li => { const j = C.rows[li][F.jur]; return named.length ? (named.includes(j) ? 0.06 : j === "central" ? 0.02 : -0.04) : (j === "central" ? 0.04 : 0); };
  const ok = li => !jur || C.rows[li][F.jur] === jur;
  const cand = new Map();  // vector index -> score
  // 1) meaning-based: best 60 by cosine
  const top = [];
  for (let i = 0; i < N; i++) {
    if (!ok(meta.meta[i][0])) continue;
    const s = cos(i);
    if (top.length < 60) { top.push([s, i]); if (top.length === 60) top.sort((a, b) => a[0] - b[0]); }
    else if (s > top[0][0]) { top[0] = [s, i]; top.sort((a, b) => a[0] - b[0]); }
  }
  for (const [s, i] of top) cand.set(i, s);
  // 2) keyword: law titles and section headings that contain the question's words
  if (words.length) {
    if (!index.key) { index.key = new Map(); meta.meta.forEach((m, i) => index.key.set(m[0] + "|" + m[1], i)); }
    const H = await KC.loadHeads();
    if (!index.hmap) { index.hmap = new Map(); H.rows.forEach((r, k) => index.hmap.set(r[0] + "|" + r[1], H.n[k])); }
    const lex = [];
    for (let r = 0; r < H.rows.length; r++) {
      const [li, num] = H.rows[r]; if (!ok(li)) continue;
      const t = H.n[r] + " " + C.ntitle[li];
      let hit = 0; for (const w of words) if (t.includes(w)) hit++;
      if (hit) lex.push([hit / words.length, r]);
    }
    lex.sort((a, b) => b[0] - a[0]);
    for (const [, r] of lex.slice(0, 80)) { const i = index.key.get(H.rows[r][0] + "|" + H.rows[r][1]); if (i != null && !cand.has(i)) cand.set(i, cos(i)); }
  }
  // 3) rerank: meaning + keyword overlap in title/heading + jurisdiction prior + in force
  const scored = [...cand].map(([i, s]) => {
    const [li, num] = meta.meta[i], x = C.rows[li];
    const head = num != null ? (index.hmap?.get(li + "|" + num) || "") : "";
    const t = C.ntitle[li] + " " + head;
    const kw = words.length ? words.filter(w => t.includes(w)).length / words.length : 0;
    return [s + 0.10 * kw + prior(li) + (x[F.repealed] ? -0.06 : 0) + (x[F.nsec] ? 0.01 : 0), i];
  }).sort((a, b) => b[0] - a[0]).slice(0, 16);
  const hits = [];
  for (const [score, i] of scored) {
    const [li, num] = meta.meta[i], x = KC.row(li);
    const L = (await KC.loadShard(x.shard, () => {}))[x.id]; if (!L) continue;
    const sec = num != null ? L.sec.find(z => String(z[0]) === String(num)) : null;
    const text = sec ? (sec[2]?.en || "") : (L.full?.en || L.lt || "");
    const headTxt = sec ? (sec[1]?.en || "") : "";
    const low = normq(x.title + " " + headTxt + " " + text.slice(0, 3000));
    const kw = words.length ? words.filter(w => low.includes(w)).length / words.length : 0;
    hits.push({score: score + 0.06 * kw, x, num, head: headTxt, text, url: sec?.[4] || x.url});
    if (hits.length >= 12 && hits.filter(h => h.score > score).length >= k) break;
  }
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, k);
}
async function getEngine(id) {
  if (id === "chrome") {
    if (!("LanguageModel" in self)) throw new Error("This browser has no built-in model. Chrome 138 or newer on a computer has one.");
    const av = await LanguageModel.availability();
    if (av === "unavailable") throw new Error("Chrome's built-in model is not available on this device.");
    return {kind: "chrome"};
  }
  if (engine && engineId === id) return engine;
  if (!navigator.gpu) throw new Error("This browser has no WebGPU, so it cannot run an AI model. Try Chrome or Edge on a computer, or pick 'Search only'.");
  const webllm = await import(WEBLLM);
  if (engine?.unload) await engine.unload();
  engine = await webllm.CreateMLCEngine(id, {initProgressCallback: r => status(`Loading ${id}: ${Math.round((r.progress || 0) * 100)}% ${r.text || ""}`)});
  engineId = id; return engine;
}
async function generate(id, messages, onText) {
  const isQwen3 = /Qwen3/.test(id);
  if (id === "chrome") {
    const sys = messages[0].content, rest = messages.slice(1);
    const s = await LanguageModel.create({initialPrompts: [{role: "system", content: sys}, ...rest.slice(0, -1)], monitor(m) { m.addEventListener("downloadprogress", e => status(`Downloading Chrome's model ${Math.round(e.loaded * 100)}%`)); }});
    let out = "";
    for await (const chunk of s.promptStreaming(rest[rest.length - 1].content)) { out = chunk.startsWith(out) ? chunk : out + chunk; onText(out); }
    s.destroy?.(); return out;
  }
  const eng = await getEngine(id);
  if (isQwen3) messages = messages.map((m, i) => i === messages.length - 1 ? {...m, content: m.content + " /no_think"} : m);
  const stream = await eng.chat.completions.create({messages, stream: true, temperature: 0.2, max_tokens: 700});
  let out = "";
  for await (const ch of stream) { out += ch.choices[0]?.delta?.content || ""; onText(out.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim()); }
  return out.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
}
function addMsg(role, html) {
  const d = document.createElement("div"); d.className = "msg " + role; d.innerHTML = html; $("asklog").append(d); d.scrollIntoView({block: "end"}); return d;
}
function sourcesHtml(hits) {
  return `<ol class="srcs">${hits.map(h => `<li><a href="#${KC.lawHash(h.x.id)}${h.num != null ? "--s" + esc(h.num) : ""}">${esc(h.x.title)}${h.num != null ? ", section " + esc(h.num) : ""}</a> <span class="meta">${esc(KC.jurName(h.x.jur))} · ${esc(KC.C.status?.[h.x.st] || "")}${h.head ? " · " + esc(h.head) : ""}</span></li>`).join("")}</ol>`;
}
async function ask(e) {
  e.preventDefault();
  const q = $("askq").value.trim(); if (!q || busy) return;
  busy = true; $("askbtn").disabled = true; $("askq").value = "";
  if (matchMedia("(pointer: coarse)").matches) $("askq").blur(); // close the phone keyboard so the answer is visible
  const model = $("askmodel").value, jur = $("askjur").value;
  addMsg("user", esc(q));
  const bot = addMsg("bot", '<div class="txt">Searching every section…</div>');
  try {
    let sq = q;
    if (/[^\u0000-\u024f]/.test(q) && model !== "none") {  // non-Latin question: translate for the English search index
      status("Translating your question for search…");
      sq = await generate(model, [{role: "system", content: "Translate the user's text to English. Reply with the translation only."}, {role: "user", content: q}], () => {});
    }
    const hits = await search(sq, jur);
    if (!hits.length) { bot.innerHTML = "No matching sections found."; return; }
    if (model === "none") {
      bot.innerHTML = `<div class="txt">Most relevant sections:</div>${sourcesHtml(hits)}${hits.slice(0, 3).map((h, i) => `<details class="box"><summary>[${i + 1}] ${esc(h.x.title)}${h.num != null ? ", section " + esc(h.num) : ""}</summary><div class="txt">${esc(h.text.slice(0, 2500))}</div></details>`).join("")}`;
      status(""); return;
    }
    const ctx = hits.map((h, i) => `[${i + 1}] ${h.x.title} (${KC.jurName(h.x.jur)}; status: ${KC.C.status?.[h.x.st] || "not stated"})${h.num != null ? `, Section ${h.num}` : ""}${h.head ? `: ${h.head}` : ""}\n${h.text.slice(0, 1100)}`).join("\n\n");
    const msgs = [{role: "system", content: SYSTEM}, ...history.slice(-4), {role: "user", content: `Law sections:\n\n${ctx}\n\nQuestion: ${q}`}];
    bot.innerHTML = `<div class="txt">Loading the model…</div>${sourcesHtml(hits)}`;
    const t = bot.querySelector(".txt");
    const ans = await generate(model, msgs, s => { t.textContent = s; });
    history.push({role: "user", content: q}, {role: "assistant", content: ans});
    status("");
  } catch (err) { bot.innerHTML = `<span class="warn">${esc(err.message || err)}</span>`; status(""); }
  finally { busy = false; $("askbtn").disabled = false; }
}
export function initAsk() {
  const sel = $("askmodel");
  sel.innerHTML = MODELS.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join("") +
    `<option value="chrome">Chrome's built-in model (no download if Chrome already has it)</option><option value="none">Search only, no AI</option>`;
  let saved = null;
  try { saved = localStorage.getItem("kc-model"); if (saved && [...sel.options].some(o => o.value === saved)) sel.value = saved; else saved = null; } catch {}
  // Phones: default to the smallest model unless the user already picked one.
  if (!saved && matchMedia("(max-width: 700px), (pointer: coarse)").matches) sel.value = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
  if (!navigator.gpu && sel.value !== "chrome") sel.value = ("LanguageModel" in self) ? "chrome" : "none";
  sel.addEventListener("change", () => { try { localStorage.setItem("kc-model", sel.value); } catch {} });
  $("askjur").innerHTML = $("fj").innerHTML;
  $("askform").addEventListener("submit", ask);
  $("askclear").addEventListener("click", () => { history = []; $("asklog").innerHTML = ""; });
  if (!navigator.gpu) status("This browser has no WebGPU, so AI models can't run here. Search only and Chrome's built-in model still work.");
}
