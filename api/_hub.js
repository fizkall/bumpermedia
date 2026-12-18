// Bumper Media Wiki Hub: cift yonlu wiki + kendini genisleten komut kayit defteri
//
//   Yazma (API -> Wiki): ingest() ham veriyi (Markdown/metin ya da JSON) derler, FRC Kaynaklari'nda
//     "wiki" kategorisinde bir sayfa olarak yayimlar (/kaynaklar/wiki/<slug>). Tablo bicimli veri
//     (nesne dizisi) ayrica veri kumesi olarak saklanir ve otomatik bir komut kaydedilir.
//   Okuma (Wiki -> API/MCP): fetchWiki() sayfayi ve sayfaya bagli komutlarin canli sonuclarini dondurur.
//   Kayit defteri: registerCommand() tanimi R2'ye yazar (hub/registry.json). Her komut:
//     API:  GET /api/v1/commands/<ad>?arg=...       MCP: bumper_exec_<ad>
//   Komutlar bildirimseldir (kod calistirmaz, dis adres cagirmaz):
//     dataset: saklanan veri kumesinde suzme/arama     wiki: bir wiki sayfasini dondurur
//     route:   Bumper dunya API'sinin salt okunur bir yolu (orn. "team/{team}/school")
"use strict";
const S = require("./_store");

const K_REG = "hub/registry.json";
const K_DATA = (slug) => "hub/data/" + slug + ".json";
const K_ATTACH = "hub/attach.json"; // takima baglanan veri kumeleri: { datasets: { slug: { by, columns, title, note, ... } } }
const MAX_COMMANDS = 200, MAX_ROWS = 20000, MAX_PARAMS = 12;
const NAME_RE = /^[a-z][a-z0-9_]{1,40}$/;
const PARAM_RE = /^[a-z][a-z0-9_]{0,30}$/;
const TYPES = new Set(["string", "integer", "number", "boolean"]);
const KINDS = new Set(["dataset", "wiki", "route"]);
const RESERVED = new Set(["register", "unregister", "list"]);
const RESERVED_ARGS = new Set(["limit", "offset", "q", "sort", "order", "format", "formula", "formul"]);
const SITE = "https://bumpermedia.online";

const err = (msg, code) => Object.assign(new Error(msg), { code: code || 400 });
const str = (v, n) => (v == null ? "" : String(v).replace(/\u0000/g, "").trim().slice(0, n));
const slugify = (s) => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const cmdName = (s) => slugify(s).replace(/-/g, "_").replace(/^[^a-z]+/, "").slice(0, 41);
const human = (k) => { const s = String(k).replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim(); return s.charAt(0).toLocaleUpperCase("tr") + s.slice(1); };
const scalar = (v) => v == null || ["string", "number", "boolean"].includes(typeof v);
const show = (v) => (v == null ? "—" : typeof v === "boolean" ? (v ? "evet" : "hayır") : String(v));

// ---------- Derleyici: ham veri -> wiki kaydi ----------
// Markdown/metin: "# Baslik" sayfa basligi, "##"/"###" bolumler, tablolar madde satirlarina,
// "- / *" listeleri madde isaretine cevrilir; ilk bolumden onceki metin ozet olur.
function compileText(text) {
  const out = { title: "", lead: [], sections: [], tables: [] };
  let cur = null, tbl = null;
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  let header = null; // markdown tablo basliklari
  for (let raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (h) {
      header = null; tbl = null;
      const lvl = h[1].length, t = clean(h[2]);
      if (lvl === 1 && !out.title) { out.title = t; continue; }
      cur = { title: t.slice(0, 120), level: Math.min(3, Math.max(1, lvl - 1)), text: [] };
      out.sections.push(cur); continue;
    }
    let l = line;
    const tr = /^\s*\|(.+)\|\s*$/.exec(l);
    if (tr) {
      const cells = tr[1].split("|").map((c) => clean(c));
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // ayirici satir
      if (!header) { header = cells; tbl = { cols: cells.filter(Boolean).slice(0, 40), rows: [] }; out.tables.push(tbl); continue; }
      // Markdown tablo satiri ayrica veri kumesi satiri olur (sayi gorunumlu hucreler sayiya cevrilir)
      if (tbl.rows.length < MAX_ROWS) { const o = {}; header.forEach((k, i) => { if (k && i < 40 && cells[i] !== undefined && cells[i] !== "") o[k] = /^-?\d+(\.\d+)?$/.test(cells[i]) && cells[i].length < 16 ? Number(cells[i]) : cells[i]; }); tbl.rows.push(o); }
      if (tbl.rows.length > 100) continue; // uzun tablonun tamami veri kumesinde; sayfaya ilk 100 satir
      l = "• " + cells.map((c, i) => (header[i] ? header[i] + ": " : "") + brief(c)).filter((c) => !/:\s*$/.test(c)).join(" · ");
    } else { header = null; tbl = null; l = clean(l).replace(/^\s*[-*+]\s+/, "• "); }
    (cur ? cur.text : out.lead).push(l);
  }
  const join = (a) => a.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const big = out.tables.filter((t) => t.rows.length).sort((a, b) => b.rows.length - a.rows.length)[0] || null;
  return { title: out.title, lead: join(out.lead), sections: out.sections.map((s) => ({ title: s.title, level: s.level, text: join(s.text) })).filter((s) => s.title && s.text), table: big };
}
function clean(s) { return String(s || "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/`([^`]*)`/g, "$1").replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 ($2)").trim(); }

// Nesne dizisi: satirlari ve sutunlari dondurur (tablo bicimli veri mi?)
function tableOf(data) {
  if (!Array.isArray(data) || !data.length || !data.every((r) => r && typeof r === "object" && !Array.isArray(r))) return null;
  const cols = [];
  for (const r of data.slice(0, 500)) for (const k of Object.keys(r)) if (!cols.includes(k) && cols.length < 40) cols.push(k);
  const rows = data.slice(0, MAX_ROWS).map((r) => { const o = {}; for (const k of cols) if (scalar(r[k])) o[k] = r[k]; else if (r[k] != null) o[k] = JSON.stringify(r[k]).slice(0, 500); return o; });
  return { cols, rows };
}
// Uzun ";" listeleri ilk 3 oge + kalan sayisi olarak kisaltilir (sayfa okunur kalsin; tamami API'de)
const listItems = (v) => (typeof v === "string" && /;/.test(v) ? [...new Set(v.split(/\s*;\s*/).map((x) => x.trim()).filter(Boolean))] : null);
const brief = (v) => { const L = listItems(v); if (L && L.length > 3) return L.slice(0, 3).join("; ") + " … (+" + (L.length - 3) + ")"; return str(show(v), 160); };
const rowLine = (r, cols) => "• " + cols.filter((c) => r[c] != null && r[c] !== "").slice(0, 8).map((c) => human(c) + ": " + brief(r[c])).join(" · ");

function compileData(data) {
  const facts = [], sections = [];
  let table = tableOf(data);
  if (table) {
    facts.push({ k: "Kayıt sayısı", v: String(table.rows.length) }, { k: "Alanlar", v: table.cols.map(human).join(", ").slice(0, 400) });
    sections.push(tableSection("Kayıtlar", table));
    return { facts, sections, table };
  }
  if (Array.isArray(data)) { sections.push({ title: "Liste", level: 1, text: data.slice(0, 200).map((x) => "• " + str(scalar(x) ? show(x) : JSON.stringify(x), 300)).join("\n") }); return { facts, sections, table: null }; }
  if (!data || typeof data !== "object") return { facts: [{ k: "Değer", v: str(show(data), 400) }], sections, table: null };
  for (const [k, v] of Object.entries(data).slice(0, 60)) {
    if (scalar(v)) { if (facts.length < 40) facts.push({ k: human(k).slice(0, 60), v: str(show(v), 400) }); continue; }
    const t = tableOf(v);
    if (t) { sections.push(tableSection(human(k), t)); if (!table) table = t; continue; }
    if (Array.isArray(v)) { sections.push({ title: human(k).slice(0, 120), level: 1, text: v.slice(0, 200).map((x) => "• " + str(scalar(x) ? show(x) : JSON.stringify(x), 300)).join("\n") }); continue; }
    sections.push({ title: human(k).slice(0, 120), level: 1, text: Object.entries(v).slice(0, 60).map(([a, b]) => human(a) + ": " + str(scalar(b) ? show(b) : JSON.stringify(b), 300)).join("\n") });
  }
  return { facts, sections, table };
}
function tableSection(title, t) {
  const n = Math.min(t.rows.length, 100);
  const more = t.rows.length > n ? "\n\n(" + t.rows.length + " kaydın ilk " + n + " tanesi; tamamı canlı veri ve API'de)" : "";
  return { title: title.slice(0, 120), level: 1, text: t.rows.slice(0, n).map((r) => rowLine(r, t.cols)).join("\n") + more };
}

// Markdown dosyasinin basindaki ayarlar (istege bagli):
//   ---
//   title: OSB verisi          slug: osb      attach: team | place | false      year: 2026
//   puan: osb_sayisi*2 + count(sanayi_adlari)      puan_adi: Sanayi puanı      puan_olcek: minmax | percentile | raw
//   ---
// ya da ```puan { ...JSON... }``` blogu (birden cok puan icin dizi). Istekteki alanlar onceliklidir.
const FM_KEYS = { title: "title", baslik: "title", slug: "slug", summary: "summary", ozet: "summary", tags: "tags", etiketler: "tags", source: "source", kaynak: "source",
  attach: "attach", bagla: "attach", attach_note: "attach_note", not: "attach_note", year: "year", yil: "year", command: "command" };
const FM_SCORE = { puan: "formula", score: "formula", formula: "formula", formul: "formula", puan_adi: "label", score_label: "label", puan_olcek: "scale", score_scale: "scale",
  puan_birim: "unit", score_unit: "unit", puan_yon: "higher_is", score_higher: "higher_is", puan_aciklama: "description", score_description: "description", puan_ondalik: "decimals", score_decimals: "decimals" };
function prepare(input) {
  if (!input || typeof input !== "object") return input;
  let content = typeof input.content === "string" ? input.content : typeof input.markdown === "string" ? input.markdown : typeof input.text === "string" ? input.text : null;
  if (content == null) return input;
  const meta = {}, sc = {};
  const fm = /^\uFEFF?---[ \t]*\n([\s\S]{0,4000}?)\n---[ \t]*(?:\n|$)/.exec(content.replace(/\r\n?/g, "\n"));
  if (fm) {
    content = content.replace(/\r\n?/g, "\n").slice(fm[0].length);
    for (const line of fm[1].split("\n")) {
      const m = /^\s*([A-Za-z_çğıöşüÇĞİÖŞÜ]+)\s*:\s*(.*?)\s*$/.exec(line); if (!m) continue;
      const k = fold(m[1]), v = m[2].replace(/^["']|["']$/g, "");
      if (FM_SCORE[k]) sc[FM_SCORE[k]] = v;
      else if (FM_KEYS[k]) {
        const f = FM_KEYS[k];
        meta[f] = f === "tags" ? v.split(",").map((x) => x.trim()).filter(Boolean) : f === "year" ? parseInt(v, 10) || undefined
          : (f === "attach" || f === "command") && /^(false|hayir|hayır|no|yok)$/i.test(v) ? false : v;
      }
    }
  }
  // ```puan / ```score JSON blogu
  content = content.replace(/```(?:puan|score)[ \t]*\n([\s\S]*?)```/i, (all, j) => { try { meta.score = JSON.parse(j); } catch (e) { throw err("puan bloğu geçerli JSON değil"); } return ""; });
  if (sc.formula && meta.score === undefined) meta.score = sc;
  const out = Object.assign({}, meta, input, { content });
  delete out.markdown; delete out.text;
  return out;
}

// ingest girdisi -> { item (FRC Kaynaklari kaydi), table }
function compile(input) {
  if (!input || typeof input !== "object") throw err("Beklenen: { title, content | data }");
  input = prepare(input);
  const content = typeof input.content === "string" ? input.content : typeof input.markdown === "string" ? input.markdown : typeof input.text === "string" ? input.text : "";
  let data = input.data;
  if (data === undefined && content && /^\s*[[{]/.test(content)) { try { data = JSON.parse(content); } catch (e) {} }
  const tx = content && data === undefined ? compileText(content) : { title: "", lead: "", sections: [], table: null };
  const dx = data !== undefined ? compileData(data) : { facts: [], sections: [], table: tx.table && tx.table.cols.length ? tx.table : null };
  if (data === undefined && dx.table) dx.facts.push({ k: "Kayıt sayısı", v: String(dx.table.rows.length) }, { k: "Alanlar", v: dx.table.cols.map(human).join(", ").slice(0, 400) });
  const title = str(input.title || tx.title || (data && !Array.isArray(data) && typeof data === "object" && (data.title || data.name)), 200);
  if (!title) throw err("Başlık gerekli (title ya da '# Başlık')");
  const slug = slugify(input.slug || title);
  if (!slug) throw err("Geçersiz slug");
  const summary = str(input.summary || tx.lead.split(/\n{2,}/)[0] || (dx.table ? title + ": " + dx.table.rows.length + " kayıtlık veri kümesi." : ""), 2000);
  const body = str(tx.lead.split(/\n{2,}/).slice(input.summary ? 0 : 1).join("\n\n"), 20000);
  const item = {
    category: "wiki", id: slug, title, summary, body,
    facts: dx.facts.slice(0, 40),
    sections: tx.sections.concat(dx.sections).slice(0, 40),
    tags: [...new Set((Array.isArray(input.tags) ? input.tags : []).map((x) => str(x, 40)).filter(Boolean).concat(["Wiki Hub"]))].slice(0, 30),
    sources: input.source ? [typeof input.source === "string" ? { url: input.source } : input.source] : undefined,
    url: input.url || undefined,
    extra: { hub: true, format: data !== undefined ? "json" : "markdown", rows: dx.table ? dx.table.rows.length : 0 },
  };
  for (const k of Object.keys(item)) if (item[k] === undefined || item[k] === "" || (Array.isArray(item[k]) && !item[k].length)) delete item[k];
  return { item, slug, table: dx.table };
}

// ---------- Kayit defteri ----------
let REG = null, REG_AT = 0;
async function registry(fresh) {
  if (!S.enabled()) return { commands: {} };
  if (!fresh && REG && Date.now() - REG_AT < 60000) return REG;
  try { REG = (await S.getJson(K_REG, { fresh: !!fresh })) || { commands: {} }; } catch (e) { if (!REG) REG = { commands: {} }; return REG; }
  REG.commands = REG.commands || {}; REG_AT = Date.now();
  return REG;
}
async function saveRegistry(r) { r.updatedAt = new Date().toISOString(); r.version = (r.version || 0) + 1; await S.putJson(K_REG, r); REG = r; REG_AT = Date.now(); }

function validateParams(list) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > MAX_PARAMS) throw err("params en fazla " + MAX_PARAMS + " öğelik bir dizi olmalı");
  const seen = new Set();
  return list.map((p) => {
    const name = str(p && p.name, 31);
    if (!PARAM_RE.test(name) || seen.has(name) || RESERVED_ARGS.has(name)) throw err("Geçersiz ya da ayrılmış parametre adı: " + name);
    seen.add(name);
    const type = TYPES.has(p.type) ? p.type : "string";
    const o = { name, type, required: !!p.required, description: str(p.description, 300) };
    if (Array.isArray(p.enum) && p.enum.length) o.enum = p.enum.slice(0, 50).map((x) => str(x, 80)).filter(Boolean);
    if (p.match && ["exact", "contains"].includes(p.match)) o.match = p.match;
    if (p.column) o.column = str(p.column, 80);
    return o;
  });
}
// Route sablonu: yalnizca Bumper dunya API'sinin salt okunur yollari (dis adres yok)
const ROUTE_RE = /^[a-z0-9_{}\/-]{2,120}$/;
const ROUTE_ROOTS = new Set(["team", "teams", "kb", "stats", "active", "countries", "schools", "status"]);
function validateRoute(t, params) {
  t = str(t, 120).replace(/^\/+|\/+$/g, "");
  if (!ROUTE_RE.test(t) || t.includes("..") || !ROUTE_ROOTS.has(t.split("/")[0])) throw err("route şablonu geçersiz; izinli kökler: " + [...ROUTE_ROOTS].join(", "));
  for (const m of t.matchAll(/\{([a-z0-9_]+)\}/g)) if (!params.some((p) => p.name === m[1] && p.required)) throw err("Şablondaki {" + m[1] + "} zorunlu parametre olarak tanımlanmalı");
  return t;
}

async function registerCommand(def, who, opts) {
  opts = opts || {};
  if (!S.enabled()) throw err("Depo yapılandırılmamış", 500);
  if (!def || typeof def !== "object") throw err("Beklenen: { name, kind, description, ... }");
  const name = str(def.name, 41);
  if (!NAME_RE.test(name) || RESERVED.has(name)) throw err("name: küçük harf, rakam ve _ (2-41 karakter), harfle başlamalı");
  const kind = KINDS.has(def.kind) ? def.kind : null;
  if (!kind) throw err("kind: dataset | wiki | route");
  const params = validateParams(def.params);
  const c = { name, kind, title: str(def.title || human(name), 120), description: str(def.description, 1000) || "Bumper Media Wiki Hub command " + name, params };
  if (kind === "dataset" || kind === "wiki") {
    c.source = slugify(def.source || def.slug);
    if (!c.source) throw err("source (wiki/veri slug'ı) gerekli");
    if (kind === "dataset" && !(await S.getJson(K_DATA(c.source)).catch(() => null))) throw err("Veri kümesi yok: " + c.source + " (önce /api/v1/ingest ile tablo bicimli veri gönder)", 404);
  }
  if (kind === "route") c.route = validateRoute(def.route, params);
  if (def.page) c.page = slugify(def.page);
  const r = await registry(true);
  const old = r.commands[name];
  if (!old && Object.keys(r.commands).length >= MAX_COMMANDS) throw err("Komut sınırı (" + MAX_COMMANDS + ") doldu");
  if (old && opts.keepExisting) return { ok: true, existed: true, command: describe(old) };
  r.commands[name] = Object.assign(c, { createdAt: (old && old.createdAt) || new Date().toISOString(), updatedAt: new Date().toISOString(), by: str(who, 80) || "?" });
  await saveRegistry(r);
  return { ok: true, created: !old, command: describe(r.commands[name]) };
}
async function unregisterCommand(name) {
  const r = await registry(true);
  if (!r.commands[name]) throw err("Komut yok: " + name, 404);
  delete r.commands[name]; await saveRegistry(r);
  return { ok: true, removed: name };
}
const toolName = (n) => "bumper_exec_" + n;
function describe(c) {
  return { name: c.name, kind: c.kind, title: c.title, description: c.description, params: c.params, source: c.source, route: c.route, page: c.page,
    api: "/api/v1/commands/" + c.name, mcp_tool: toolName(c.name), createdAt: c.createdAt, updatedAt: c.updatedAt };
}
async function listCommands() {
  const r = await registry();
  const cmds = Object.values(r.commands).sort((a, b) => a.name.localeCompare(b.name)).map(describe);
  return { version: r.version || 0, updatedAt: r.updatedAt || null, count: cmds.length, commands: cmds, mcp_tools: cmds.map((c) => mcpToolDef(c)), team_datasets: await attachList().catch(() => []) };
}

// ---------- Calistirma ----------
function coerce(p, v) {
  if (v == null || v === "") return undefined;
  if (p.type === "integer") { const n = parseInt(v, 10); if (!Number.isFinite(n)) throw err(p.name + " tam sayı olmalı"); return n; }
  if (p.type === "number") { const n = Number(v); if (!Number.isFinite(n)) throw err(p.name + " sayı olmalı"); return n; }
  if (p.type === "boolean") return v === true || v === "true" || v === "1" || v === 1;
  const s = str(v, 300);
  if (p.enum && !p.enum.includes(s)) throw err(p.name + ": " + p.enum.join(" | "));
  return s;
}
function readArgs(c, args) {
  args = args || {};
  const out = {};
  for (const p of c.params || []) { const v = coerce(p, args[p.name]); if (v === undefined) { if (p.required) throw err("Eksik parametre: " + p.name); } else out[p.name] = v; }
  out.q = str(args.q, 200) || undefined;
  out.limit = Math.min(200, Math.max(1, parseInt(args.limit, 10) || 50));
  out.offset = Math.max(0, parseInt(args.offset, 10) || 0);
  if (args.formula) out.formula = str(args.formula, 400);
  if (args.sort) { out.sort = str(args.sort, 80); out.order = String(args.order || "").toLowerCase() === "asc" ? "asc" : "desc"; }
  return out;
}
const fold = (s) => String(s == null ? "" : s).toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

// ---------- Puan / oran (guvenli formul, kod calistirmaz) ----------
// score: { name, label, formula, scale: minmax|percentile|raw, unit, decimals, higher_is: better|worse, description }
//   minmax: 0-100 arasi (en dusuk 0, en yuksek 100)   percentile: kayitlarin yuzde kacindan yuksek   raw: formulun kendi sonucu (oran vb.)
const SCALES = ["minmax", "percentile", "raw"];
const F = () => require("./_formula");
function scoreConfigs(score, cols) {
  if (score == null || score === false) return [];
  const list = (Array.isArray(score) ? score : [score]).slice(0, 5);
  const seen = new Set();
  return list.map((x, k) => {
    if (typeof x === "string") x = { formula: x };
    if (!x || typeof x !== "object") throw err("score: { formula, label, scale } nesnesi olmalı");
    const name = cmdName(x.name || x.label || (k ? "puan_" + (k + 1) : "puan")).slice(0, 31) || "puan";
    if (!PARAM_RE.test(name) || seen.has(name) || RESERVED_ARGS.has(name)) throw err("score.name geçersiz ya da tekrar: " + name);
    seen.add(name);
    const fx = F().compile(x.formula);
    const unknown = fx.columns.filter((c) => !cols.includes(c));
    if (unknown.length) throw err("Formülde bilinmeyen sütun: " + unknown.join(", ") + " (sütunlar: " + cols.join(", ") + ")");
    const scale = SCALES.includes(String(x.scale || "").toLowerCase()) ? String(x.scale).toLowerCase() : /^(oran|ratio|ham)$/i.test(String(x.scale || "")) ? "raw" : /^(yuzdelik|yüzdelik)$/i.test(String(x.scale || "")) ? "percentile" : "minmax";
    const worse = /^(worse|lower|dusuk|düşük|kotu|kötü|asc)$/i.test(String(x.higher_is || ""));
    const dec = parseInt(x.decimals, 10);
    return { name, label: str(x.label || human(name), 80), formula: str(x.formula, 400), scale, unit: str(x.unit, 16) || (scale === "raw" ? "" : "/100"),
      decimals: Number.isFinite(dec) ? Math.max(0, Math.min(4, dec)) : scale === "raw" ? 2 : 1, higher_is: worse ? "worse" : "better", description: str(x.description, 400) || undefined };
  });
}
const rnd = (x, d) => { const k = Math.pow(10, d); return Math.round(x * k) / k; };
function computeScores(rows, cfgs) {
  return cfgs.map((c) => {
    const fx = F().compile(c.formula);
    const raw = rows.map((r) => fx.run(r));
    const n = raw.length, sorted = raw.slice().sort((a, b) => a - b);
    const min = n ? sorted[0] : 0, max = n ? sorted[n - 1] : 0, mean = n ? raw.reduce((s, x) => s + x, 0) / n : 0, median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
    const below = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < x) lo = m + 1; else hi = m; } return lo; };
    const above = (x) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= x) lo = m + 1; else hi = m; } return n - lo; };
    const values = raw.map((x) => {
      const lt = below(x), gt = above(x), eq = n - lt - gt;
      let pct = n > 1 ? ((lt + (eq - 1) / 2) / (n - 1)) * 100 : 100; // kayitlarin yuzde kacindan yuksek
      if (c.higher_is === "worse") pct = 100 - pct;
      let val = c.scale === "raw" ? x : c.scale === "percentile" ? pct : max === min ? 100 : ((x - min) / (max - min)) * 100;
      if (c.higher_is === "worse" && c.scale === "minmax") val = 100 - val;
      const rank = (c.higher_is === "worse" ? lt : gt) + 1; // 1 = en iyi
      return [rnd(x, 6), rnd(val, c.decimals), rnd(pct, 1), rank];
    });
    return Object.assign({}, c, { stats: { n, min: rnd(min, 4), max: rnd(max, 4), mean: rnd(mean, 4), median: rnd(median, 4) }, values });
  });
}
// Repodaki veri ayarlari (api/_data/hub-scores.json), veri kumesi basina:
//   derive: okuma aninda turetilen sutunlar (depoya yazilmaz)
//     { as, from, include?, exclude?, dedupe? }  ";" listesini temizler (regex repodan gelir, kullanici girdisi degildir)
//     { as, formula, decimals? }                 guvenli formulle sayi sutunu
//   labels: { sutun: "Gorunen ad" }   hide: [gizlenecek sutunlar]   scores: varsayilan puanlar
//   (veri kumesinde puan alani hic yoksa uygulanir; POST /api/v1/score ya da {remove:true} bunun yerine gecer)
let SEED = null;
function seedCfg(slug) {
  if (!SEED) { try { SEED = require("./_data/hub-scores.json"); } catch (e) { SEED = {}; } }
  const c = SEED[slug];
  return Array.isArray(c) ? { scores: c } : c && typeof c === "object" ? c : null;
}
const seedScores = (slug) => { const c = seedCfg(slug); return c && Array.isArray(c.scores) ? c.scores : null; };
const foldName = (x) => fold(x).replace(/\(.*?\)/g, " ").replace(/\b(o\.?\s?s\.?\s?b\.?|osb)\b/g, "organize sanayi bolgesi")
  .replace(/\s+-\s+.*$/, "").replace(/\s+\d+\.?\s*(kisim|etap|bolum).*$/, "").replace(/\s+/g, " ").trim();
function deriveRows(rows, cols, steps) {
  for (const d of steps || []) {
    if (!d || !d.as) continue;
    if (d.from) {
      const inc = d.include ? new RegExp(d.include, "i") : null, exc = d.exclude ? new RegExp(d.exclude, "i") : null;
      for (const r of rows) {
        const seen = new Map();
        for (let x of String(r[d.from] == null ? "" : r[d.from]).split(/\s*;\s*/)) {
          x = x.trim(); const fx0 = fold(x); // desenler katlanmis (kucuk harf, aksansiz) metne uygulanir
          if (!x || (exc && exc.test(fx0)) || (inc && !inc.test(fx0))) continue;
          const k = d.dedupe === false ? x : foldName(x); if (!seen.has(k)) seen.set(k, x);
        }
        r[d.as] = [...seen.values()].join("; ");
      }
    } else if (d.formula) {
      const fx = F().compile(d.formula), dec = Number.isFinite(d.decimals) ? d.decimals : 0;
      for (const r of rows) r[d.as] = rnd(fx.run(r), dec);
    }
    if (!cols.includes(d.as)) cols.push(d.as);
  }
}
const SEEDED = new Map();
function withSeed(ds) {
  if (!ds || !ds.slug) return ds;
  const cfg = seedCfg(ds.slug); if (!cfg) return ds;
  const key = ds.slug + "|" + ds.updatedAt + "|" + (ds.scoredAt || ""), c = SEEDED.get(key);
  if (c) { ds.rows = c.rows; ds.columns = c.columns; if (ds.scores === undefined) { ds.scores = c.scores; ds.seeded = true; } ds.labels = cfg.labels; ds.hide = cfg.hide; ds.fields = cfg.fields; return ds; }
  ds.columns = (ds.columns || []).slice(); ds.rows = ds.rows || [];
  try { deriveRows(ds.rows, ds.columns, cfg.derive); } catch (e) {}
  let scores = ds.scores;
  if (scores === undefined && Array.isArray(cfg.scores)) { try { scores = computeScores(ds.rows, scoreConfigs(cfg.scores, ds.columns)); } catch (e) { scores = []; } ds.scores = scores; ds.seeded = true; }
  ds.labels = cfg.labels; ds.hide = cfg.hide; ds.fields = cfg.fields;
  SEEDED.set(key, { rows: ds.rows, columns: ds.columns, scores: ds.seeded ? scores : undefined });
  return ds;
}
const getDs = async (slug, o) => withSeed(await S.getJson(K_DATA(slug), o).catch(() => null));
const scoreMeta = (sc) => { const o = Object.assign({}, sc); delete o.values; return o; };
const ID_COLS = ["team", "team_number", "takim", "name", "ad", "isim", "title", "city", "sehir", "state", "country"];
function topRows(ds, sc, k) {
  const idc = (ds.columns || []).filter((c) => ID_COLS.includes(fold(c))).slice(0, 4);
  return sc.values.map((v, i) => ({ i, v })).sort((a, b) => a.v[3] - b.v[3]).slice(0, k || 10)
    .map(({ i, v }) => { const o = {}; for (const c of idc) o[c] = ds.rows[i][c]; return Object.assign(o, { [sc.name]: v[1], raw: v[0], percentile: v[2], rank: v[3] }); });
}
// Puani istedigin an ekle / degistir / kaldir (veriyi yeniden gondermeden). dry_run: kaydetmeden onizleme.
async function setScore(slug, score, who, opts) {
  opts = opts || {};
  slug = slugify(slug);
  if (!slug) throw err("slug gerekli");
  const ds = await getDs(slug, { fresh: true });
  if (!ds) throw err("Veri kümesi yok: " + slug + " (önce tablo biçimli veri gönder)", 404);
  const help = { columns: ds.columns || [], functions: F().FUNCTIONS, scales: SCALES };
  if (score === undefined) return Object.assign({ ok: true, slug, scores: (ds.scores || []).map((sc) => Object.assign(scoreMeta(sc), { top: topRows(ds, sc, 10) })) }, help);
  const cfgs = scoreConfigs(score, ds.columns || []);
  const scores = computeScores(ds.rows || [], cfgs);
  const preview = scores.map((sc) => Object.assign(scoreMeta(sc), { top: topRows(ds, sc, 10) }));
  if (opts.dry) return Object.assign({ ok: true, dry_run: true, slug, scores: preview }, help);
  delete ds.seeded; delete ds.labels; delete ds.hide; delete ds.fields;
  const derived = new Set(((seedCfg(slug) || {}).derive || []).map((d) => d.as));
  if (derived.size) { ds.columns = ds.columns.filter((c) => !derived.has(c)); ds.rows = ds.rows.map((r) => { const o = Object.assign({}, r); for (const k of derived) delete o[k]; return o; }); }
  ds.scores = scores; ds.scoredAt = new Date().toISOString(); ds.scoredBy = str(who, 80) || undefined;
  await S.putJson(K_DATA(slug), ds);
  IDX.delete(slug);
  const att = await readAttach(true);
  if (att.datasets && att.datasets[slug]) { att.datasets[slug].updatedAt = ds.scoredAt; await S.putJson(K_ATTACH, att); ATT = null; } // diger sunucular da yenilesin
  return { ok: true, slug, removed: !scores.length || undefined, scores: preview, page: SITE + "/kaynaklar/wiki/" + slug, api: "/api/v1/commands/" + cmdName(slug) + (scores[0] ? "?sort=" + scores[0].name : "") };
}

async function execCommand(name, rawArgs) {
  const r = await registry();
  const c = r.commands[name];
  if (!c) throw err("Komut yok: " + name + " (liste: /api/v1/commands)", 404);
  const a = readArgs(c, rawArgs);
  const base = { command: c.name, kind: c.kind, args: a };
  if (c.kind === "dataset") {
    const ds = await getDs(c.source);
    if (!ds) throw err("Veri kümesi bulunamadı: " + c.source, 404);
    const SC = ds.scores || [];
    let rows = (ds.rows || []).map((r, i) => ({ r, i }));
    for (const p of c.params || []) {
      if (a[p.name] === undefined) continue;
      const want = a[p.name], col = p.column || p.name;
      rows = rows.filter(({ r: row }) => p.type === "string" ? (p.match === "exact" ? fold(row[col]) === fold(want) : fold(row[col]).includes(fold(want))) : row[col] == want); // eslint-disable-line eqeqeq
    }
    if (a.q) { const w = fold(a.q).split(/\s+/).filter(Boolean); rows = rows.filter(({ r: row }) => { const h = fold(Object.values(row).join(" ")); return w.every((x) => h.includes(x)); }); }
    // Puan sutunlari satira eklenir (ad: puanin adi); sort=puan ya da herhangi bir sutun
    // formula: ziyaretcinin kendi formulu (guvenli, kod calistirmaz) her satira "formul" sutunu olarak eklenir; sort=formul
    let FX = null;
    if (a.formula) { FX = F().compile(a.formula); const cols0 = ds.columns || []; const unk = FX.columns.filter((x) => !cols0.includes(x)); if (unk.length) throw err("Formülde bilinmeyen sütun: " + unk.join(", ") + " (sütunlar: " + cols0.join(", ") + ")"); for (const x of rows) x.f = rnd(FX.run(x.r), 4); }
    const withScores = ({ r, i, f }) => { if (!SC.length && !FX) return r; const o = Object.assign({}, r); for (const sc of SC) { const v = sc.values && sc.values[i]; if (v) o[sc.name] = v[1]; } if (FX) o.formul = f; return o; };
    if (a.sort) {
      const sc = SC.find((x) => x.name === a.sort), cols = ds.columns || [];
      const byF = a.sort === "formul" && FX;
      if (!sc && !byF && !cols.includes(a.sort)) throw err("sort: sütun ya da puan adı olmalı (" + cols.concat(SC.map((x) => x.name)).join(", ") + ")");
      const key = byF ? ({ f }) => f : sc ? ({ i }) => (sc.values[i] ? sc.values[i][1] : -Infinity) : ({ r }) => r[a.sort];
      const dir = a.order === "asc" ? 1 : -1;
      rows.sort((x, y) => { const p = key(x), q = key(y); const pn = typeof p === "number", qn = typeof q === "number"; return dir * (pn && qn ? p - q : String(p == null ? "" : p).localeCompare(String(q == null ? "" : q), "tr")); });
    }
    let fstats;
    if (FX && rows.length) { const v = rows.map((x) => x.f).sort((p, q) => p - q), n = v.length; fstats = { n, min: v[0], max: v[n - 1], mean: rnd(v.reduce((s0, x) => s0 + x, 0) / n, 4), median: n % 2 ? v[(n - 1) / 2] : rnd((v[n / 2 - 1] + v[n / 2]) / 2, 4) }; }
    return Object.assign(base, { source: c.source, updatedAt: ds.updatedAt, columns: ds.columns || [], labels: ds.labels || undefined, formula_stats: fstats, total: rows.length, offset: a.offset, limit: a.limit,
      scores: SC.length ? SC.map(scoreMeta) : undefined, rows: rows.slice(a.offset, a.offset + a.limit).map(withScores), page: SITE + "/kaynaklar/wiki/" + c.source });
  }
  if (c.kind === "wiki") { const w = await fetchWiki(c.source, { live: false }); return Object.assign(base, w); }
  // route: sablonu doldur, Bumper dunya API'sine yonlendir (dis adres yok)
  const used = new Set();
  const path = c.route.replace(/\{([a-z0-9_]+)\}/g, (_, k) => { used.add(k); return encodeURIComponent(String(a[k])); });
  const query = {};
  for (const [k, v] of Object.entries(a)) if (!used.has(k) && v !== undefined && k !== "offset") query[k] = String(v);
  const [code, body] = await require("./world").route(path.split("/").filter(Boolean).slice(0, 4), query, { maxLimit: 200 });
  if (code !== 200) throw err((body && body.error) || "Rota hatası", code);
  return Object.assign(base, { route: "/api/v1/world/" + path, result: body });
}

// ---------- Okuma: wiki sayfasi + bagli canli veri ----------
async function fetchWiki(slug, opts) {
  opts = opts || {};
  const KB = require("./_kb");
  slug = String(slug || "");
  let [cat, id] = slug.includes("/") ? slug.split("/") : ["wiki", slug];
  if (!KB.CATS[cat] || !/^[a-z0-9-]{1,80}$/.test(id || "")) throw err("Geçersiz slug", 400);
  let it = await KB.get(cat, id);
  if (!it && cat === "wiki") { for (const c of Object.keys(KB.CATS)) { it = await KB.get(c, id); if (it) { cat = c; break; } } }
  if (!it || !KB.approved(Object.assign({ category: cat }, it))) throw err("Wiki sayfası bulunamadı: " + slug, 404);
  const page = { key: cat + "/" + it.id, url: SITE + KB.itemPath(Object.assign({ category: cat }, it)), title: it.title, summary: it.summary || "", body: it.body || "",
    facts: it.facts || [], sections: it.sections || [], tags: it.tags || [], updatedAt: it.updatedAt || null, markdown: toMarkdown(it) };
  const ds = cat === "wiki" ? await getDs(it.id) : null;
  if (ds && ds.scores && ds.scores.length) page.scores = ds.scores.map((sc) => Object.assign(scoreMeta(sc), { top: topRows(ds, sc, 10) }));
  if (ds) { page.dataset = { rows: (ds.rows || []).length, columns: ds.columns || [], updatedAt: ds.updatedAt }; page.markdown = toMarkdown(it, ds); }
  page.markdown_url = "/api/v1/wiki/fetch/" + (cat === "wiki" ? it.id : cat + "/" + it.id) + "?format=md";
  if (opts.live === false) return { page };
  const r = await registry();
  const linked = Object.values(r.commands).filter((c) => c.page === it.id || c.source === it.id).slice(0, 5);
  const live = [];
  for (const c of linked) {
    if ((c.params || []).some((p) => p.required)) { live.push({ command: c.name, skipped: "zorunlu parametre ister", api: "/api/v1/commands/" + c.name }); continue; }
    const sortBy = c.kind === "dataset" && c.source === it.id && page.scores && page.scores[0] ? page.scores[0].name : undefined; // puan varsa en yuksekten
    try { const x = await execCommand(c.name, { limit: opts.limit || 20, sort: sortBy }); live.push({ command: c.name, total: x.total, rows: x.rows, result: x.result, scores: x.scores, api: "/api/v1/commands/" + c.name + (sortBy ? "?sort=" + sortBy : "") }); }
    catch (e) { live.push({ command: c.name, error: String(e.message || e).slice(0, 200) }); }
  }
  return { page, live, fetchedAt: new Date().toISOString() };
}
// Sayfanin Markdown hali; veri kumesi varsa tablo (en fazla 1000 satir) ve puan formulleri de eklenir.
// Bu dosya duzenlenip ayni slug ile geri gonderilebilir (POST /api/v1/ingest, Content-Type: text/markdown).
const mdCell = (v) => String(v == null ? "" : typeof v === "object" ? JSON.stringify(v) : v).replace(/\|/g, "/").replace(/\r?\n/g, " ");
function toMarkdown(it, ds) {
  const L = [];
  if (ds) {
    L.push("---", "title: " + it.title, "slug: " + it.id);
    const sc = (ds.scores || [])[0];
    if (sc) L.push("puan: " + sc.formula, "puan_adi: " + sc.label, "puan_olcek: " + sc.scale, "puan_yon: " + sc.higher_is);
    L.push("---", "");
  }
  L.push("# " + it.title, "");
  if (it.summary) L.push(it.summary, "");
  if (it.body) L.push(it.body, "");
  if (ds && it.facts && it.facts.length) { for (const f of it.facts) if (!["Kayıt sayısı", "Alanlar"].includes(f.k)) L.push("- " + f.k + ": " + String(f.v).replace(/\n/g, " ")); L.push(""); }
  else if (it.facts && it.facts.length) { L.push("| Alan | Değer |", "|---|---|"); for (const f of it.facts) L.push("| " + String(f.k).replace(/\|/g, "/") + " | " + String(f.v).replace(/\|/g, "/").replace(/\n/g, " ") + " |"); L.push(""); }
  if (!ds) { for (const s of it.sections || []) L.push("#".repeat(1 + (s.level || 1)) + " " + s.title, "", String(s.text || "").replace(/^• /gm, "- "), ""); return L.join("\n").trim() + "\n"; }
  for (const s of it.sections || []) if (s.title !== "Kayıtlar") L.push("#".repeat(1 + (s.level || 1)) + " " + s.title, "", String(s.text || "").replace(/^• /gm, "- "), "");
  for (const sc of ds.scores || []) {
    L.push("## Puan: " + sc.label, "", "- Formül: `" + sc.formula + "`", "- Ölçek: " + sc.scale + (sc.higher_is === "worse" ? " (düşük daha iyi)" : ""), "- Kayıt: " + sc.stats.n + " · en düşük " + sc.stats.min + " · en yüksek " + sc.stats.max + " · ortalama " + sc.stats.mean);
    if (sc.description) L.push("- " + sc.description);
    L.push("");
  }
  const SC = ds.scores || [], cols = (ds.columns || []).concat(SC.map((x) => x.name)), rows = (ds.rows || []).slice(0, 1000);
  L.push("## Kayıtlar", "", "| " + cols.map(mdCell).join(" | ") + " |", "|" + cols.map(() => "---").join("|") + "|");
  rows.forEach((r, i) => L.push("| " + cols.map((c) => { const sc = SC.find((x) => x.name === c); return mdCell(sc ? sc.values[i] && sc.values[i][1] : r[c]); }).join(" | ") + " |"));
  if ((ds.rows || []).length > rows.length) L.push("", "_" + ds.rows.length + " kaydın ilk " + rows.length + " tanesi; tamamı: /api/v1/commands/" + cmdName(it.id) + "_");
  return L.join("\n").trim() + "\n";
}

// ---------- Yazma: ham veri -> wiki sayfasi (+ veri kumesi + komut) ----------
async function ingest(input, who) {
  if (!S.enabled()) throw err("Depo yapılandırılmamış", 500);
  const KB = require("./_kb");
  input = prepare(input);
  const { item, slug, table } = compile(input);
  // Puan ayari (istege bagli): yazmadan once dogrula; verilmezse onceki puan formulu yeni satirlarla yeniden hesaplanir
  const prevDs = table ? await getDs(slug, { fresh: true }) : null;
  const scoreCfgs = table ? scoreConfigs(input.score !== undefined ? input.score : prevDs && prevDs.scores ? prevDs.scores.map(scoreMeta).filter((c) => { try { scoreConfigs(c, table.cols); return true; } catch (e) { return false; } }) : null, table.cols) : [];
  const attachCfg = table ? attachConfig(table, input) : input.attach === false ? null : undefined; // hatali baglama hicbir sey yazilmadan reddedilir
  let key = "wiki/" + slug;
  if (await KB.get("wiki", slug)) {
    // Ayni sayfa yeniden gonderildi: icerigi birlestirmeden degistir (eski satirlar birikmesin)
    const patch = {}; for (const k of ["title", "summary", "body", "facts", "sections", "tags", "sources", "url"]) patch[k] = item[k] === undefined ? (k === "title" ? item.title : null) : item[k];
    await KB.editItem(key, patch, { by: str(who, 80) || "ingest" });
  } else {
    const imp = await KB.importItems([item], { by: str(who, 80) || "ingest" });
    key = (imp.ids && imp.ids[0]) || key;
    await KB.approveItems([key]);
  }
  const out = { ok: true, slug: key.split("/")[1], key, page: SITE + "/kaynaklar/" + key, fetch: "/api/v1/wiki/fetch/" + key.split("/")[1], rows: table ? table.rows.length : 0, commands: [] };
  if (table) {
    // Disa aktarilan .md dosyasindaki hesaplanmis puan sutunu geri gelirse atilir (puan her zaman formulden hesaplanir)
    const sn = new Set(scoreCfgs.map((c) => c.name));
    if (table.cols.some((c) => sn.has(c))) { table.cols = table.cols.filter((c) => !sn.has(c)); for (const r of table.rows) for (const k of sn) delete r[k]; }
    const scores = computeScores(table.rows, scoreCfgs);
    await S.putJson(K_DATA(out.slug), Object.assign({ slug: out.slug, title: item.title, columns: table.cols, rows: table.rows, updatedAt: new Date().toISOString() }, scores.length ? { scores, scoredAt: new Date().toISOString() } : input.score === false ? { scores: [] } : {}));
    IDX.delete(out.slug);
    if (scores.length) out.scores = scores.map(scoreMeta);
  }
  // Tablo bicimli veri: otomatik dataset komutu (command:false ile kapatilir)
  if (table && input.command !== false) {
    const cdef = input.command && typeof input.command === "object" ? input.command : {};
    const name = cdef.name ? str(cdef.name, 41) : cmdName(out.slug);
    const params = cdef.params || table.cols.filter((c) => PARAM_RE.test(cmdName(c)) && !RESERVED_ARGS.has(cmdName(c))).slice(0, 8)
      .map((c) => ({ name: cmdName(c), column: c, type: table.rows.every((r) => r[c] == null || Number.isInteger(r[c])) ? "integer" : "string", description: "Filter by " + c }));
    const res = await registerCommand({ name, kind: "dataset", source: out.slug, page: out.slug, params,
      title: cdef.title || item.title, description: cdef.description || "Query the '" + item.title + "' dataset from Bumper Media Wiki (" + table.rows.length + " rows; columns: " + table.cols.slice(0, 15).join(", ") + "). Filters match case-insensitively; q searches all columns." }, who);
    out.commands.push(res.command);
  }
  // Takima baglama: takim numarasiyla ya da konumla (sehir/eyalet/ulke) eslesir; takim sayfasinda, API'de ve MCP'de gorunur
  if (table || input.attach === false) out.attach = await setAttach(out.slug, item.title, attachCfg, input);
  // Ek komut tanimlari (route/wiki/dataset) ayni istekte kaydedilebilir
  for (const c of (Array.isArray(input.commands) ? input.commands : []).slice(0, 10)) out.commands.push((await registerCommand(Object.assign({ page: out.slug }, c), who)).command);
  try { out.indexnow = await require("./_indexnow").submit([out.page]); } catch (e) {}
  return out;
}

// ---------- Takima baglanan veri ----------
const TEAM_COLS = ["team", "team_number", "teamnumber", "takim", "takim_no", "takım", "takım_no", "frc", "frc_team", "team_no"];
const PLACE_COLS = { city: ["city", "sehir", "şehir", "ilce", "ilçe", "county_city", "town"], state: ["state", "province", "il", "eyalet", "state_name", "region"], country: ["country", "ulke", "ülke", "country_name"] };
const findCol = (cols, names) => cols.find((c) => names.includes(fold(c).replace(/[\s-]+/g, "_"))) || null;
function attachConfig(table, input) {
  const a = input.attach, cols = table.cols;
  if (a === false) return null;
  const pick = (v) => (v && cols.includes(v) ? v : null);
  const meta = { note: str(input.attach_note || (a && a.note), 400) || undefined, label: str(a && a.label, 80) || undefined, year: parseInt(input.year || (a && a.year), 10) || undefined,
    fields: Array.isArray(a && a.fields) ? a.fields.filter((f) => cols.includes(f)).slice(0, 20) : undefined };
  const by = a === "team" || a === "place" ? a : a && (a.by === "team" || a.by === "place") ? a.by : null;
  if (by === "team" || (!by && a === undefined && findCol(cols, TEAM_COLS))) {
    const column = pick(a && a.column) || findCol(cols, TEAM_COLS);
    if (!column) throw err("attach: takım numarası sütunu bulunamadı (attach.column ver)");
    if (!table.rows.some((r) => Number.isInteger(Number(r[column])) && Number(r[column]) > 0)) throw err("attach: '" + column + "' sütununda takım numarası yok");
    return Object.assign({ by: "team", columns: { team: column } }, meta);
  }
  if (by === "place") {
    const c = { city: pick(a.city) || findCol(cols, PLACE_COLS.city), state: pick(a.state) || findCol(cols, PLACE_COLS.state), country: pick(a.country) || findCol(cols, PLACE_COLS.country) };
    if (!c.city && !c.state) throw err("attach: konum için şehir ya da eyalet/il sütunu gerekli (attach.city / attach.state)");
    for (const k of Object.keys(c)) if (!c[k]) delete c[k];
    return Object.assign({ by: "place", columns: c }, meta);
  }
  return undefined; // baglanmaz
}
async function readAttach(fresh) { return (await S.getJson(K_ATTACH, { fresh: !!fresh }).catch(() => null)) || { datasets: {} }; }
async function setAttach(slug, title, cfg, input) {
  const cur = await readAttach(true); cur.datasets = cur.datasets || {};
  if (cfg === undefined) cfg = cur.datasets[slug] && input.attach !== false ? cur.datasets[slug] : null; // eski baglanti korunur
  if (!cfg) { if (!cur.datasets[slug]) return null; delete cur.datasets[slug]; }
  else cur.datasets[slug] = Object.assign({}, cfg, { title, source: input.source ? str(typeof input.source === "string" ? input.source : input.source.url, 500) : cfg.source, updatedAt: new Date().toISOString() });
  for (const k of Object.keys(cur.datasets[slug] || {})) if (cur.datasets[slug][k] === undefined) delete cur.datasets[slug][k];
  await S.putJson(K_ATTACH, cur); ATT = null;
  return cfg ? Object.assign({ slug }, cur.datasets[slug]) : { slug, removed: true };
}
let ATT = null, ATT_AT = 0; const IDX = new Map();
const W = () => require("./_world");
const placeKey = (country, state, city) => {
  const cn = country ? String(W().countryCanon ? W().countryCanon(country) : fold(country)) : "";
  const st = state ? fold(require("./_states").stateName(cn === "usa" || cn === "canada" || cn === "australia" ? cn : null, state) || state) : "";
  return [cn, st, city ? fold(city).replace(/\s+/g, " ").trim() : ""];
};
async function index(slug, cfg) {
  const c = IDX.get(slug);
  if (c && c.at === cfg.updatedAt && Date.now() - c.t < 600000) return c.map;
  const ds = await getDs(slug);
  const map = new Map();
  const rowsArr = (ds && ds.rows) || [];
  for (let i = 0; i < rowsArr.length; i++) {
    const r = rowsArr[i];
    let k;
    if (cfg.by === "team") { const n = parseInt(r[cfg.columns.team], 10); if (!(n > 0)) continue; k = String(n); }
    else { const [cn, st, ci] = placeKey(cfg.columns.country && r[cfg.columns.country], cfg.columns.state && r[cfg.columns.state], cfg.columns.city && r[cfg.columns.city]); k = [cn, st, ci].join("|"); }
    if (!map.has(k)) map.set(k, { r, i });
  }
  // Takim numarasiyla baglanan bolge verisi: listede olmayan takim icin ayni sehir/il satiri yedek olarak kullanilir
  if (cfg.by === "team" && (cfg.place_fallback || (seedCfg(slug) || {}).place_fallback)) {
    const cols = (ds && ds.columns) || [];
    const pc = { country: findCol(cols, PLACE_COLS.country), state: findCol(cols, PLACE_COLS.state), city: findCol(cols, PLACE_COLS.city) };
    if (pc.state || pc.city) {
      map.place = new Map(); map.placeCols = pc;
      for (let i = 0; i < rowsArr.length; i++) {
        const r = rowsArr[i];
        const [cn, st, ci] = placeKey(pc.country && r[pc.country], pc.state && r[pc.state], pc.city && r[pc.city]);
        const kc = [cn, st, ci].join("|"), ks = [cn, st, ""].join("|");
        if (ci && !map.place.has(kc)) map.place.set(kc, { r, i });
        // il satiri: il merkezi (sehir adi = il adi) tercih edilir
        if (st && (!map.place.has(ks) || (ci && ci === st && !map.place.get(ks).center))) map.place.set(ks, { r, i, center: ci === st });
      }
    }
  }
  map.scores = (ds && ds.scores) || [];
  map.labels = (ds && ds.labels) || {}; map.hideCols = (ds && ds.hide) || []; map.fields = (ds && ds.fields) || null;
  IDX.set(slug, { at: cfg.updatedAt, t: Date.now(), map });
  return map;
}
// Bir takima bagli tum veri kumesi satirlari (takim numarasi ya da konum eslesmesi)
async function teamData(t) {
  if (!t || !S.enabled()) return [];
  if (!ATT || Date.now() - ATT_AT > 60000) { ATT = await readAttach(); ATT_AT = Date.now(); }
  const out = [];
  for (const [slug, cfg] of Object.entries(ATT.datasets || {}).slice(0, 40)) {
    let map; try { map = await index(slug, cfg); } catch (e) { continue; }
    let hit = null, scope = null;
    if (cfg.by === "team") {
      hit = map.get(String(t.number)) || null; scope = "team";
      if (!hit && map.place) {
        const pc = map.placeCols;
        const [cn, st, ci] = placeKey(pc.country ? t.country : null, t.state, t.city);
        if (ci) { hit = map.place.get([cn, st, ci].join("|")) || null; scope = "city"; }
        if (!hit && st) { hit = map.place.get([cn, st, ""].join("|")) || null; scope = "state"; }
      }
    }
    else {
      const [cn, st, ci] = placeKey(cfg.columns.country ? t.country : null, cfg.columns.state ? t.state : null, cfg.columns.city ? t.city : null);
      // en ozelden genele: sehir+eyalet, sonra yalnizca eyalet (veri kumesinde sehir sutunu bossa)
      if (cfg.columns.city && ci) { hit = map.get([cn, st, ci].join("|")) || null; scope = "city"; }
      if (!hit && cfg.columns.state && st) { hit = map.get([cn, st, ""].join("|")) || null; scope = "state"; }
    }
    if (!hit) continue;
    const row = hit.r;
    const scores = (map.scores || []).filter((sc) => sc.values && sc.values[hit.i]).map((sc) => { const v = sc.values[hit.i];
      return { name: sc.name, label: sc.label, value: v[1], raw: v[0], percentile: v[2], rank: v[3], n: sc.stats.n, unit: sc.unit, scale: sc.scale, higher_is: sc.higher_is, formula: sc.formula, description: sc.description || null }; });
    const hide = new Set(Object.values(cfg.columns).concat(map.hideCols || [], map.placeCols ? Object.values(map.placeCols).filter(Boolean) : []));
    const keys = (cfg.fields && cfg.fields.length ? cfg.fields : map.fields && map.fields.length ? map.fields : Object.keys(row).filter((k) => !hide.has(k))).slice(0, 20);
    const values = keys.filter((k) => row[k] != null && row[k] !== "").map((k) => ({ key: k, label: (map.labels || {})[k] || human(k), value: row[k] }));
    out.push({ dataset: slug, title: cfg.label || cfg.title, scope, scope_label: scope === "team" ? "Takıma özel" : scope === "city" ? "Şehir verisi: " + (t.city || "") : "Eyalet/il verisi: " + (t.state || ""),
      note: cfg.note || null, year: cfg.year || null, source: cfg.source || null, page: SITE + "/kaynaklar/wiki/" + slug, scores, values });
  }
  return out;
}
async function teamDataByNumber(n) {
  const d = await W().data(); const t = d.byNumber.get(Number(n));
  if (!t) throw err("Takım bulunamadı", 404);
  return { number: t.number, name: t.name, city: t.city || null, state: t.state || null, country: t.country || null, data: await teamData(t),
    note: "Konum verileri takımı ya da okulu değil, bulunduğu bölgeyi anlatır." };
}
async function attachList() { const a = await readAttach(); return Object.entries(a.datasets || {}).map(([slug, c]) => Object.assign({ slug }, c)); }

// ---------- Regional (etkinlik) verisi: analiz sayfasi icin takim basina tek tablo ----------
// TBA: takimlar, siralama, OPR/DPR/CCWM · Statbotics: EPA · Wiki Hub: takima bagli puanlar (sanayi puani vb.)
const EV_LABELS = { team: "Takım", takim_adi: "Takım adı", sehir: "Şehir", il: "İl / eyalet", ulke: "Ülke", sira: "Sıra", galibiyet: "Galibiyet", maglubiyet: "Mağlubiyet",
  beraberlik: "Beraberlik", mac: "Maç", siralama_puani: "Sıralama puanı", opr: "OPR", dpr: "DPR", ccwm: "CCWM", epa: "EPA (Statbotics)" };
async function eventData(key, opts) {
  opts = opts || {};
  key = String(key || "").toLowerCase();
  if (!/^\d{4}[a-z0-9]{1,16}$/.test(key)) throw err("Geçersiz etkinlik anahtarı (örn. 2026tuis)");
  const T = require("./_tba"), SB = require("./_statbotics");
  const settle = (p) => Promise.race([p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e && e.message || e) })), new Promise((ok) => setTimeout(() => ok({ ok: false, e: "zaman aşımı" }), 9000))]);
  const [ev, tm, rk, op, ep] = await Promise.all([
    settle(T.tba("/event/" + key, 3600000)), settle(T.tba("/event/" + key + "/teams/simple", 3600000)), settle(T.tba("/event/" + key + "/rankings", 300000)),
    settle(T.tba("/event/" + key + "/oprs", 600000)), settle(SB.eventEpas(key)),
  ]);
  if (!ev.ok || !ev.v) throw err(ev.ok ? "Etkinlik bulunamadı: " + key : "Etkinlik bilgisi alınamadı (TBA)", ev.ok ? 404 : 502);
  const rank = new Map(); for (const r of ((rk.ok && rk.v) || {}).rankings || []) rank.set(T.num(r.team_key), r);
  const o = (op.ok && op.v) || {}, epa = new Map(((ep.ok && ep.v) || []).map((x) => [Number(x.team), x.epa]));
  let world = null; try { world = await W().data(); } catch (e) {}
  const rows = [], scoreLabels = {};
  for (const t of ((tm.ok && tm.v) || []).slice().sort((a, b) => a.team_number - b.team_number)) {
    const n = t.team_number, r = rank.get(n), k = "frc" + n;
    const row = { team: n, takim_adi: t.nickname || t.name || "", sehir: t.city || "", il: t.state_prov || "", ulke: t.country || "",
      sira: r ? r.rank : null, galibiyet: r && r.record ? r.record.wins : null, maglubiyet: r && r.record ? r.record.losses : null, beraberlik: r && r.record ? r.record.ties : null,
      mac: r ? r.matches_played : null, siralama_puani: r && r.sort_orders ? T.r2(r.sort_orders[0]) : null,
      opr: o.oprs ? T.r2(o.oprs[k]) : null, dpr: o.dprs ? T.r2(o.dprs[k]) : null, ccwm: o.ccwms ? T.r2(o.ccwms[k]) : null, epa: epa.has(n) ? epa.get(n) : null };
    // Wiki Hub: takima bagli veri kumelerinin puanlari
    const wt = world && world.byNumber.get(n);
    if (wt) { try { for (const d of await teamData(wt)) for (const sc of d.scores || []) { row[sc.name] = sc.value; scoreLabels[sc.name] = sc.label; } } catch (e) {} }
    rows.push(row);
  }
  const columns = []; for (const r of rows) for (const c of Object.keys(r)) if (!columns.includes(c)) columns.push(c);
  // ziyaretci formulu (guvenli)
  let fstats;
  if (opts.formula) {
    const fx = F().compile(str(opts.formula, 400)), unk = fx.columns.filter((x) => !columns.includes(x));
    if (unk.length) throw err("Formülde bilinmeyen sütun: " + unk.join(", ") + " (sütunlar: " + columns.join(", ") + ")");
    for (const r of rows) r.formul = rnd(fx.run(r), 4);
    const v = rows.map((r) => r.formul).sort((p, q) => p - q), nn = v.length;
    if (nn) fstats = { n: nn, min: v[0], max: v[nn - 1], mean: rnd(v.reduce((s0, x) => s0 + x, 0) / nn, 4), median: nn % 2 ? v[(nn - 1) / 2] : rnd((v[nn / 2 - 1] + v[nn / 2]) / 2, 4) };
  }
  const e = ev.v;
  return { event: { key, name: e.name, year: e.year, city: e.city, country: e.country, start_date: e.start_date, end_date: e.end_date, type: e.event_type_string, page: SITE + "/kaynaklar/" + (e.event_type === 99 || e.event_type === 100 ? "offseason" : "yarisma") + "/tba-" + key },
    total: rows.length, columns, labels: Object.assign({}, EV_LABELS, scoreLabels), formula_stats: fstats, rows,
    sources: { tba: "ok", rankings: rk.ok ? "ok" : rk.e, opr: op.ok ? "ok" : op.e, statbotics: ep.ok ? "ok" : ep.e },
    note: "Sıralama, OPR/DPR/CCWM: The Blue Alliance · EPA: Statbotics · Puanlar: Bumper Media Wiki Hub (bölge verileri takımı değil, bölgeyi anlatır).", fetchedAt: new Date().toISOString() };
}
// Etkinlik listesi: Turkiye (TBA + wiki) ya da bir yilin tum etkinlikleri
async function eventList(q) {
  q = q || {};
  if (!q.year || q.country === "tr" || q.country === "turkiye") {
    const L = await require("./_kb").trEvents();
    return { scope: "Türkiye", events: L.filter((e) => e.key).map((e) => ({ key: e.key, name: e.name, year: e.year, date: e.date, city: e.city, type: e.type, offseason: !!e.off })) };
  }
  const y = parseInt(q.year, 10); if (!(y >= 1992 && y <= 2100)) throw err("Geçersiz yıl");
  const L = await require("./_tba").tba("/events/" + y + "/simple", 6 * 3600e3);
  return { scope: String(y), events: (L || []).map((e) => ({ key: e.key, name: e.name, year: y, date: e.start_date, city: e.city, country: e.country, type: e.event_type, offseason: e.event_type === 99 || e.event_type === 100 })).sort((a, b) => String(a.date).localeCompare(String(b.date))) };
}

// ---------- MCP ----------
function mcpToolDef(c) {
  const props = {}, req = [];
  for (const p of c.params || []) { props[p.name] = Object.assign({ type: p.type }, p.description ? { description: p.description } : {}, p.enum ? { enum: p.enum } : {}); if (p.required) req.push(p.name); }
  if (c.kind === "dataset") { props.q = { type: "string", description: "Free-text search across all columns" }; props.offset = { type: "integer", minimum: 0 };
    props.sort = { type: "string", description: "Sort by a column or a score name (score values are added to each row)" }; props.order = { type: "string", enum: ["desc", "asc"] };
    props.formula = { type: "string", maxLength: 400, description: "Optional safe formula over the columns (e.g. osb_sayisi*2 + count(names)); its value is added to each row as formul and can be sorted with sort=formul" }; }
  if (c.kind !== "wiki") props.limit = { type: "integer", minimum: 1, maximum: 200, default: 50 };
  return { name: toolName(c.name), title: c.title, description: c.description + " (Dynamic Bumper Media Wiki Hub command; REST: GET /api/v1/commands/" + c.name + ")",
    inputSchema: Object.assign({ type: "object", properties: props, additionalProperties: false }, req.length ? { required: req } : {}),
    annotations: { title: c.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } };
}
async function mcpTools() {
  try {
    const r = await Promise.race([registry(), new Promise((ok) => setTimeout(() => ok(null), 2500))]);
    if (!r) return [];
    return Object.values(r.commands).map((c) => Object.assign(mcpToolDef(c), { run: (a) => execCommand(c.name, a) }));
  } catch (e) { return []; }
}

// ---------- CLAUDE.md blogu (scripts/hub-sync.mjs kullanir) ----------
function claudeBlock(list) {
  const L = ["<!-- HUB:START (scripts/hub-sync.mjs tarafindan uretilir; elle duzenleme) -->", "", "### Kayıtlı Wiki Hub komutları (" + list.count + ")", ""];
  if (!list.count) L.push("_Henüz komut yok._");
  for (const c of list.commands) {
    const ps = (c.params || []).map((p) => p.name + (p.required ? "*" : "") + ":" + p.type).join(", ");
    L.push("- `" + c.mcp_tool + "` · `GET " + c.api + "`" + (ps ? " · parametreler: " + ps : "") + " — " + c.kind + (c.source ? " ← " + c.source : c.route ? " ← world/" + c.route : ""), "  " + String(c.description).split("\n")[0].slice(0, 300));
  }
  L.push("", "<!-- HUB:END -->");
  return L.join("\n");
}

module.exports = { eventData, eventList, setScore, prepare, scoreConfigs, computeScores, teamData, teamDataByNumber, attachList, setAttach, compile, compileText, compileData, ingest, registerCommand, unregisterCommand, listCommands, execCommand, fetchWiki, mcpTools, mcpToolDef, toolName, claudeBlock, toMarkdown, _reset: () => { REG = null; } };
