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
const MAX_COMMANDS = 200, MAX_ROWS = 20000, MAX_PARAMS = 12;
const NAME_RE = /^[a-z][a-z0-9_]{1,40}$/;
const PARAM_RE = /^[a-z][a-z0-9_]{0,30}$/;
const TYPES = new Set(["string", "integer", "number", "boolean"]);
const KINDS = new Set(["dataset", "wiki", "route"]);
const RESERVED = new Set(["register", "unregister", "list"]);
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
  const out = { title: "", lead: [], sections: [] };
  let cur = null;
  const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  let header = null; // markdown tablo basliklari
  for (let raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const h = /^(#{1,6})\s+(.+)$/.exec(line);
    if (h) {
      header = null;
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
      if (!header) { header = cells; continue; }
      l = "• " + cells.map((c, i) => (header[i] ? header[i] + ": " : "") + c).filter((c) => !/:\s*$/.test(c)).join(" · ");
    } else { header = null; l = clean(l).replace(/^\s*[-*+]\s+/, "• "); }
    (cur ? cur.text : out.lead).push(l);
  }
  const join = (a) => a.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { title: out.title, lead: join(out.lead), sections: out.sections.map((s) => ({ title: s.title, level: s.level, text: join(s.text) })).filter((s) => s.title && s.text) };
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
const rowLine = (r, cols) => "• " + cols.filter((c) => r[c] != null && r[c] !== "").slice(0, 8).map((c) => human(c) + ": " + str(show(r[c]), 160)).join(" · ");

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

// ingest girdisi -> { item (FRC Kaynaklari kaydi), table }
function compile(input) {
  if (!input || typeof input !== "object") throw err("Beklenen: { title, content | data }");
  const content = typeof input.content === "string" ? input.content : typeof input.markdown === "string" ? input.markdown : typeof input.text === "string" ? input.text : "";
  let data = input.data;
  if (data === undefined && content && /^\s*[[{]/.test(content)) { try { data = JSON.parse(content); } catch (e) {} }
  const tx = content && data === undefined ? compileText(content) : { title: "", lead: "", sections: [] };
  const dx = data !== undefined ? compileData(data) : { facts: [], sections: [], table: null };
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
    if (!PARAM_RE.test(name) || seen.has(name) || ["limit", "offset", "q"].includes(name)) throw err("Geçersiz ya da ayrılmış parametre adı: " + name);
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
  return { version: r.version || 0, updatedAt: r.updatedAt || null, count: cmds.length, commands: cmds, mcp_tools: cmds.map((c) => mcpToolDef(c)) };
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
  return out;
}
const fold = (s) => String(s == null ? "" : s).toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ı/g, "i");

async function execCommand(name, rawArgs) {
  const r = await registry();
  const c = r.commands[name];
  if (!c) throw err("Komut yok: " + name + " (liste: /api/v1/commands)", 404);
  const a = readArgs(c, rawArgs);
  const base = { command: c.name, kind: c.kind, args: a };
  if (c.kind === "dataset") {
    const ds = await S.getJson(K_DATA(c.source)).catch(() => null);
    if (!ds) throw err("Veri kümesi bulunamadı: " + c.source, 404);
    let rows = ds.rows || [];
    for (const p of c.params || []) {
      if (a[p.name] === undefined) continue;
      const want = a[p.name], col = p.column || p.name;
      rows = rows.filter((row) => p.type === "string" ? (p.match === "exact" ? fold(row[col]) === fold(want) : fold(row[col]).includes(fold(want))) : row[col] == want); // eslint-disable-line eqeqeq
    }
    if (a.q) { const w = fold(a.q).split(/\s+/).filter(Boolean); rows = rows.filter((row) => { const h = fold(Object.values(row).join(" ")); return w.every((x) => h.includes(x)); }); }
    return Object.assign(base, { source: c.source, updatedAt: ds.updatedAt, total: rows.length, offset: a.offset, limit: a.limit, rows: rows.slice(a.offset, a.offset + a.limit), page: SITE + "/kaynaklar/wiki/" + c.source });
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
  if (opts.live === false) return { page };
  const r = await registry();
  const linked = Object.values(r.commands).filter((c) => c.page === it.id || c.source === it.id).slice(0, 5);
  const live = [];
  for (const c of linked) {
    if ((c.params || []).some((p) => p.required)) { live.push({ command: c.name, skipped: "zorunlu parametre ister", api: "/api/v1/commands/" + c.name }); continue; }
    try { const x = await execCommand(c.name, { limit: opts.limit || 20 }); live.push({ command: c.name, total: x.total, rows: x.rows, result: x.result, api: "/api/v1/commands/" + c.name }); }
    catch (e) { live.push({ command: c.name, error: String(e.message || e).slice(0, 200) }); }
  }
  return { page, live, fetchedAt: new Date().toISOString() };
}
function toMarkdown(it) {
  const L = ["# " + it.title, ""];
  if (it.summary) L.push(it.summary, "");
  if (it.body) L.push(it.body, "");
  if (it.facts && it.facts.length) { L.push("| Alan | Değer |", "|---|---|"); for (const f of it.facts) L.push("| " + String(f.k).replace(/\|/g, "/") + " | " + String(f.v).replace(/\|/g, "/").replace(/\n/g, " ") + " |"); L.push(""); }
  for (const s of it.sections || []) L.push("#".repeat(1 + (s.level || 1)) + " " + s.title, "", String(s.text || "").replace(/^• /gm, "- "), "");
  return L.join("\n").trim() + "\n";
}

// ---------- Yazma: ham veri -> wiki sayfasi (+ veri kumesi + komut) ----------
async function ingest(input, who) {
  if (!S.enabled()) throw err("Depo yapılandırılmamış", 500);
  const KB = require("./_kb");
  const { item, slug, table } = compile(input);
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
  if (table) await S.putJson(K_DATA(out.slug), { slug: out.slug, title: item.title, columns: table.cols, rows: table.rows, updatedAt: new Date().toISOString() });
  // Tablo bicimli veri: otomatik dataset komutu (command:false ile kapatilir)
  if (table && input.command !== false) {
    const cdef = input.command && typeof input.command === "object" ? input.command : {};
    const name = cdef.name ? str(cdef.name, 41) : cmdName(out.slug);
    const params = cdef.params || table.cols.filter((c) => PARAM_RE.test(cmdName(c)) && !["limit", "offset", "q"].includes(cmdName(c))).slice(0, 8)
      .map((c) => ({ name: cmdName(c), column: c, type: table.rows.every((r) => r[c] == null || Number.isInteger(r[c])) ? "integer" : "string", description: "Filter by " + c }));
    const res = await registerCommand({ name, kind: "dataset", source: out.slug, page: out.slug, params,
      title: cdef.title || item.title, description: cdef.description || "Query the '" + item.title + "' dataset from Bumper Media Wiki (" + table.rows.length + " rows; columns: " + table.cols.slice(0, 15).join(", ") + "). Filters match case-insensitively; q searches all columns." }, who);
    out.commands.push(res.command);
  }
  // Ek komut tanimlari (route/wiki/dataset) ayni istekte kaydedilebilir
  for (const c of (Array.isArray(input.commands) ? input.commands : []).slice(0, 10)) out.commands.push((await registerCommand(Object.assign({ page: out.slug }, c), who)).command);
  try { out.indexnow = await require("./_indexnow").submit([out.page]); } catch (e) {}
  return out;
}

// ---------- MCP ----------
function mcpToolDef(c) {
  const props = {}, req = [];
  for (const p of c.params || []) { props[p.name] = Object.assign({ type: p.type }, p.description ? { description: p.description } : {}, p.enum ? { enum: p.enum } : {}); if (p.required) req.push(p.name); }
  if (c.kind === "dataset") { props.q = { type: "string", description: "Free-text search across all columns" }; props.offset = { type: "integer", minimum: 0 }; }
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

module.exports = { compile, compileText, compileData, ingest, registerCommand, unregisterCommand, listCommands, execCommand, fetchWiki, mcpTools, mcpToolDef, toolName, claudeBlock, toMarkdown, _reset: () => { REG = null; } };
