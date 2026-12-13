// Bumper Media MCP sunucusu: Claude'un uzak baglayicisi (Remote MCP, Streamable HTTP).
// Adres: https://bumpermedia.online/mcp  (vercel.json: /mcp -> /api/mcp)
//
// - Durumsuz: her POST bagimsiz bir JSON-RPC 2.0 istegidir; oturum kimligi verilmez, yanit application/json.
// - Girissiz ve sadece okuma: herkese acik FRC verisi (TBA, Statbotics, Bumper OSINT/forum). IP basina hiz siniri var.
// - Ortam degiskeni: TBA_AUTH_KEY (thebluealliance.com > Account > Read API Keys). Yoksa TBA kismi atlanir.
"use strict";

const { TOOLS, ToolError } = require("./_mcp_tools");
const TEAM = require("./_team");

const PRM_URL = "https://bumpermedia.online/.well-known/oauth-protected-resource/mcp/team";
const TEAM_SERVER = { name: "bumper-media-team", title: "Bumper Media FRC (takımım)", version: "1.0.0" };
const TEAM_INSTRUCTIONS =
  "Bumper Media FRC connector with the user's Bumper Media account. In addition to the public FRC tools, it reads the user's OWN team data: " +
  "get_my_teams lists the user's teams and their team_code values; get_team_scouting, get_team_schedule, get_team_tasks and get_team_finance (team leads only) read that team's data. Read-only; nothing is changed.";

const SERVER = { name: "bumper-media", title: "Bumper Media FRC", version: "1.0.0" };
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS =
  "New: get_frc_season (any season 1992+: game, facts, Wikipedia, documents), get_frc_game_archive (historical field/scoring images), get_frc_news and get_frc_news_stats (Bumper Media FRC news, filters incl. exclude), get_control_system_hardware (WPILib hardware overview), get_team_photos (archive + The Blue Alliance photos) (signed-in /mcp/team users also get suggest_frc_resource_edit for wiki-style edit suggestions). " +
  "Bumper Media FRC connector. Combines FIRST Robotics Competition team and event data from The Blue Alliance (TBA), Statbotics (EPA) and Bumper Media's own OSINT and community data. " +
  "get_team_full_profile answers questions about a team, get_event_analytics about an event, compare_teams_for_alliance compares teams for alliance selection, and search_bumper_media_intel searches Bumper Media community content and Turkish FRC OSINT. " +
  "For the world archive of every FRC team use search_world_teams (detailed filters: country, rookie years, fields a team has or misses, completeness), get_world_team_detail (one team with selectable parts: coverage, site text, AI wiki, Wayback, live TBA) and get_world_stats (grouped counts and field coverage). " +
  "Each response has a sources field showing which source answered; if one source is unavailable the others still return, and when TBA or Statbotics is down the last cached copy is returned (marked 'cached copy'). " +
  "If no tool fits, use ask_frc (searches everything at once) or the raw readers tba_api, statbotics_api and bumper_api, which can read any path. Arguments are forgiving: unknown fields are ignored, 'frc254' or 'Team 254' work as team numbers, and very large results are shortened with a note on how to page.";
const MAX_BODY = 64 * 1024;
const MAX_TEXT = 120000;

// ---------- Hiz siniri (sunucu ornegi basina) ----------
const hits = new Map();
function limited(ip, max) {
  const now = Date.now();
  if (hits.size > 10000) for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) { hits.set(ip, { t: now, c: 1 }); return false; }
  return ++h.c > max;
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate");
  res.setHeader("Access-Control-Max-Age", "86400");
}
function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
const rpcError = (id, code, message, data) => ({ jsonrpc: "2.0", id: id === undefined ? null : id, error: Object.assign({ code, message }, data ? { data } : {}) });

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  let text;
  if (typeof req.body === "string") text = req.body;
  else if (Buffer.isBuffer(req.body)) text = req.body.toString("utf8");
  else {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_BODY) throw Object.assign(new Error("too_large"), { status: 413 }); chunks.push(c); }
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (text.length > MAX_BODY) throw Object.assign(new Error("too_large"), { status: 413 });
  return JSON.parse(text);
}

// ---------- Girdi: esnek (hosgorulu) okuma ----------
// Bilinmeyen parametre atilir, benzer adlar eslenir (team -> team_number), tipler duzeltilir
// ("frc254" -> 254, "true" -> true), sinirlar asilirsa kirpilir. Zorunlu alan yoksa MissingArg atilir.
class MissingArg extends ToolError {}
const nk = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
const ALIAS = { team: "teamnumber", teamkey: "teamnumber", number: "teamnumber", num: "teamnumber", takim: "teamnumber", event: "eventkey", etkinlik: "eventkey", match: "matchkey", season: "year", yil: "year", sezon: "year", query: "q", search: "q", text: "q", keyword: "q", soru: "q", question: "q" };
function propFor(k, P) {
  const names = Object.keys(P);
  const n = nk(k);
  let hit = names.find((x) => x === k) || names.find((x) => nk(x) === n);
  if (hit) return hit;
  const al = ALIAS[n];
  if (al) { hit = names.find((x) => nk(x) === al) || (al === "year" && names.find((x) => nk(x) === "season")) || (al === "teamnumber" && names.find((x) => nk(x) === "teams" || nk(x) === "numbers")); if (hit) return hit; }
  if (n === "year" && P.season) return "season";
  return names.find((x) => nk(x).startsWith(n) || (n.length > 3 && n.startsWith(nk(x)))) || null;
}
function coerce(v, sc) {
  if (!sc || v == null) return v;
  const t = Array.isArray(sc.type) ? sc.type[0] : sc.type;
  if (t === "integer" || t === "number") {
    let x = typeof v === "number" ? v : Number((/-?\d+(?:\.\d+)?/.exec(String(v)) || [])[0]);
    if (!isFinite(x)) return undefined;
    if (t === "integer") x = Math.round(x);
    if (sc.minimum != null && x < sc.minimum) x = sc.minimum;
    if (sc.maximum != null && x > sc.maximum) x = sc.maximum;
    return x;
  }
  if (t === "boolean") return typeof v === "boolean" ? v : /^(1|true|yes|evet|on)$/i.test(String(v).trim());
  if (t === "array") {
    let arr = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,;\s]+/).filter(Boolean) : [v];
    arr = arr.map((x) => coerce(x, sc.items)).filter((x) => x !== undefined && x !== "");
    return sc.maxItems ? arr.slice(0, sc.maxItems) : arr;
  }
  if (t === "string") {
    let x = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (sc.enum) { const e = sc.enum.find((y) => nk(y) === nk(x)); return e === undefined ? undefined : e; }
    return sc.maxLength ? x.slice(0, sc.maxLength) : x;
  }
  if (t === "object") { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return undefined; } } return v; }
  return v;
}
function checkArgs(tool, args) {
  const s = tool.inputSchema || {};
  const P = s.properties || {};
  if (typeof args === "string") { try { args = JSON.parse(args); } catch (e) {} }
  if (args != null && typeof args !== "object") { const r = (s.required || [])[0] || Object.keys(P)[0]; args = r ? { [r]: args } : {}; }
  if (args == null || typeof args !== "object" || Array.isArray(args)) args = {};
  const out = {};
  for (const [k, v] of Object.entries(args)) {
    const key = propFor(k, P);
    if (!key || out[key] !== undefined) continue;
    const c = coerce(v, P[key]);
    if (c !== undefined && c !== "") out[key] = c;
  }
  for (const r of s.required || []) if (out[r] === undefined || out[r] === null || out[r] === "") throw new MissingArg("Eksik parametre: " + r);
  return out;
}

// Bilinmeyen arac adi: en yakin araca yonlendir (kelime ortusmesi), yoksa ask_frc
const words = (x) => String(x || "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !["get", "the", "of", "frc", "a", "an", "by", "for", "list", "fetch", "show"].includes(w));
function closestTool(name, tools) {
  const want = words(name);
  if (!want.length) return null;
  let best = null, bs = 0;
  for (const t of tools) {
    const have = new Set(words(t.name).concat(words(t.title)));
    let sc = 0;
    for (const w of want) if (have.has(w)) sc += 2; else if ([...have].some((h) => h.startsWith(w) || w.startsWith(h))) sc += 1;
    sc = sc / (want.length + 0.5);
    if (sc > bs) { bs = sc; best = t; }
  }
  return bs >= 0.8 ? best : null;
}
const argText = (a) => (a && typeof a === "object" ? Object.values(a).map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v))).join(" ") : String(a || ""));

// Buyuk yanitlar: JSON gecerli kalsin diye en buyuk listeler yarilanir, uzun metinler kisaltilir
function fitJson(obj, max) {
  let text = JSON.stringify(obj);
  if (text == null) return "null";
  if (text.length <= max) return text;
  let o = JSON.parse(text);
  const cut = {};
  for (let i = 0; i < 60 && text.length > max; i++) {
    let best = null;
    (function walk(x, path) {
      if (Array.isArray(x)) {
        if (x.length > 1) { const l = JSON.stringify(x).length; if (!best || l > best.l) best = { x, l, path }; }
        x.forEach((y, j) => { if (y && typeof y === "object") walk(y, path + "[" + j + "]"); });
      } else if (x && typeof x === "object") for (const k of Object.keys(x)) if (x[k] && typeof x[k] === "object") walk(x[k], path ? path + "." + k : k);
    })(o, "");
    if (!best) break;
    const p = best.path || "(kök)";
    if (cut[p] == null) cut[p] = best.x.length;
    best.x.splice(Math.max(1, Math.floor(best.x.length / 2)));
    text = JSON.stringify(o);
  }
  if (text.length > max) {
    (function trim(x) { if (x && typeof x === "object") for (const k of Object.keys(x)) { if (typeof x[k] === "string" && x[k].length > 1500) x[k] = x[k].slice(0, 1500) + "…"; else trim(x[k]); } })(o);
    text = JSON.stringify(o);
  }
  const note = { note: "Yanıt çok büyük olduğu için bazı listeler kısaltıldı. Tamamı için limit/offset ile sayfalayın veya filtre ekleyin.", original_lengths: cut };
  if (o && typeof o === "object" && !Array.isArray(o)) { o._truncated = note; text = JSON.stringify(o); }
  else text = JSON.stringify({ data: o, _truncated: note });
  if (text.length > max) text = text.slice(0, max - 20) + "…(kısaltıldı)";
  return text;
}

function toolResult(obj) {
  return { content: [{ type: "text", text: fitJson(obj, MAX_TEXT) }], isError: false };
}

// Yalnizca site yoneticisinin oturumunda gorunen yazma araclari
const { SUPER_ADMIN } = require("./_admin");
const NEWS_ITEM = {
  type: "object",
  properties: {
    title: { type: "string", maxLength: 200, description: "Turkish headline, exactly as written in the source" },
    summary: { type: "string", maxLength: 3000, description: "Turkish description, as written" },
    title_en: { type: "string", maxLength: 200, description: "English headline, if the source has one" },
    summary_en: { type: "string", maxLength: 4000, description: "English description, if the source has one" },
    date: { type: "string", maxLength: 10, description: "YYYY-MM-DD, only if stated" },
    city: { type: "string", maxLength: 100 }, country: { type: "string", maxLength: 80 },
    organizer: { type: "string", maxLength: 200, description: "Organizing team or institution" },
    teams: { type: "array", maxItems: 30, items: { type: "integer", minimum: 1, maximum: 99999 } },
    tags: { type: "array", maxItems: 20, items: { type: "string", maxLength: 40 } },
    links: { type: "array", maxItems: 20, items: { type: "string", maxLength: 500 } },
  },
  required: ["title"],
  additionalProperties: false,
};
const ADMIN_TOOLS = [
  {
    name: "run_daily_posts",
    title: "Run the daily automatic posts now",
    description: "Admin only. Publishes the daily automatic news posts now (normally a cron does this every morning): 'Bu nedir?' explainers written from FRC resources wiki pages plus one active Turkish team introduction, never repeating a topic. count = how many (default 3), force = post even if today's posts are done, dry = preview without publishing. Without arguments also returns today's status.",
    inputSchema: { type: "object", properties: { count: { type: "integer", minimum: 1, maximum: 10, default: 3 }, force: { type: "boolean" }, dry: { type: "boolean" } }, additionalProperties: false },
    annotations: { title: "Daily posts", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async (a, ctx) => { admin(ctx); return require("./_daily").run({ budgetMs: 50000, count: a.count, force: !!a.force, dry: !!a.dry }); },
  },
  {
    name: "add_frc_news",
    title: "Add news to Bumper Media (admin)",
    description: "Adds news articles to the Bumper Media FRC resources wiki as published 'olay' (news) records. One item per distinct news story; put the Turkish and English versions of the same story in one item (title/summary and title_en/summary_en). Do not invent dates, places or translations. Records with the same title are merged. Returns the page URLs.",
    inputSchema: { type: "object", properties: { news: { type: "array", minItems: 1, maxItems: 30, items: NEWS_ITEM } }, required: ["news"], additionalProperties: false },
    annotations: { title: "Add news", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { if (!ctx || ctx.uid !== SUPER_ADMIN) throw new ToolError("Yalnızca yönetici"); return require("./_kb").addNews(a.news, "mcp"); },
  },
  {
    name: "import_news_text",
    title: "Import news from text (admin)",
    description: "Parses raw news text WITHOUT AI and publishes it: either a labelled file (Başlık/Title, Açıklama/Description, Organizatör, Yer, Tarih, Etiketler; Turkish and English versions are paired) or, with post true, one simple post (first line title, rest text). Optional photos as https URLs or data: URLs (post only).",
    inputSchema: { type: "object", properties: { text: { type: "string", maxLength: 3000000 }, post: { type: "boolean" }, photos: { type: "array", maxItems: 6, items: { type: "string", maxLength: 3000000 } } }, required: ["text"], additionalProperties: false },
    annotations: { title: "Import news text", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").newsParse({ text: a.text, post: !!a.post, photos: a.photos, by: "mcp" }); },
  },
  {
    name: "edit_frc_resource",
    title: "Edit an FRC resources page (admin)",
    description: "Directly edits a Bumper Media FRC resources page (published at once). key is 'category/id'; patch holds only the fields to change: title, summary, body, url, year, date, endDate, city, country, location, vendor, partNumber, price, amount, deadline, tags, teams, links/sources [{url,title}], facts [{k,v}], sections [{title,level,text}], photos [url], seasons, contact, category (move).",
    inputSchema: { type: "object", properties: { key: { type: "string", maxLength: 120 }, patch: { type: "object" } }, required: ["key", "patch"], additionalProperties: false },
    annotations: { title: "Edit resource", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").editItem(a.key, a.patch, { by: "mcp" }); },
  },
  {
    name: "list_edit_suggestions",
    title: "List wiki edit suggestions (admin)",
    description: "Lists edit suggestions sent by visitors for FRC resources pages, with before/after values. status: bekliyor (pending, default), uygulandı (applied), reddedildi (rejected) or tumu (all).",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ["bekliyor", "uygulandı", "reddedildi", "tumu"] } }, additionalProperties: false },
    annotations: { title: "Edit suggestions", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").suggestions(a.status === "tumu" ? null : a.status || "bekliyor"); },
  },
  {
    name: "resolve_edit_suggestion",
    title: "Apply or reject a wiki edit suggestion (admin)",
    description: "Applies (uygula) or rejects (reddet) a pending edit suggestion by its sid from list_edit_suggestions.",
    inputSchema: { type: "object", properties: { sid: { type: "string", maxLength: 80 }, action: { type: "string", enum: ["uygula", "reddet"] } }, required: ["sid", "action"], additionalProperties: false },
    annotations: { title: "Resolve suggestion", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").resolveSuggestion(a.sid, a.action, "mcp"); },
  },
  {
    name: "remove_resource_photo",
    title: "Remove a photo from an FRC resources page (admin)",
    description: "Removes one photo (exact URL as listed in the page's photos) from a resources page; it is remembered so it is not added back by later scans.",
    inputSchema: { type: "object", properties: { key: { type: "string", maxLength: 120 }, url: { type: "string", maxLength: 2000 } }, required: ["key", "url"], additionalProperties: false },
    annotations: { title: "Remove resource photo", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").removePhoto(a.key, a.url, "mcp"); },
  },
  {
    name: "hide_team_photo",
    title: "Hide a photo on a team page (admin)",
    description: "Hides one photo (archive or The Blue Alliance; exact URL from get_team_photos) on a team's Bumper Media page and in the API.",
    inputSchema: { type: "object", properties: { team_number: { type: "integer", minimum: 1, maximum: 99999 }, url: { type: "string", maxLength: 2000 } }, required: ["team_number", "url"], additionalProperties: false },
    annotations: { title: "Hide team photo", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_kb").removeTeamPhoto(a.team_number, a.url, "mcp"); },
  },
];
ADMIN_TOOLS.push(
  {
    name: "bumper_ingest_and_compile",
    title: "Compile raw data into a Bumper Media Wiki page (admin)",
    description: "Admin only. Compiles raw data into a published Bumper Media Wiki page (/kaynaklar/wiki/<slug>): content is Markdown or plain text ('# Title', '## Section', lists, tables, 'Label: value' lines) or data is any JSON. An array of objects is also stored as a dataset and auto-registered as a command (tool bumper_exec_<slug>, REST GET /api/v1/commands/<slug>) unless command is false. Re-sending the same slug replaces the page. Extra commands (kind dataset, wiki or route) can be registered in commands.",
    inputSchema: { type: "object", properties: {
      title: { type: "string", maxLength: 200 }, slug: { type: "string", maxLength: 80 }, summary: { type: "string", maxLength: 2000 },
      content: { type: "string", maxLength: 500000, description: "Markdown or plain text" }, data: { description: "Any JSON (object or array of objects)" },
      tags: { type: "array", maxItems: 30, items: { type: "string", maxLength: 40 } }, source: { type: "string", maxLength: 1000, description: "Source URL" },
      command: { description: "false to skip the automatic dataset command, or { name, title, description, params }" },
      commands: { type: "array", maxItems: 10, items: { type: "object" }, description: "Extra command definitions, same shape as bumper_register_command" },
      attach: { description: "Link table rows to teams: 'team' (a team number column, auto-detected for columns like team/team_number), 'place' or { by: 'place', city, state, country, note, fields, label } to match team location (area statistics such as crime rates; state codes like CA work), or false to unlink. Linked data shows on team pages, GET /api/world/team/{n}/data and get_world_team_detail include data." },
      attach_note: { type: "string", maxLength: 400, description: "Short note shown with linked data, e.g. unit and that area data describes the location, not the team" },
      year: { type: "integer", minimum: 1990, maximum: 2100, description: "Data year shown with linked data" },
      score: { description: "Optional score or ratio computed per row with a safe formula, e.g. { label: 'Industry score', formula: 'osb_sayisi*2 + count(sanayi_adlari)', scale: 'minmax' }. Same shape as bumper_set_score. Shown on linked team pages." },
    }, additionalProperties: false },
    annotations: { title: "Ingest and compile", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); return require("./_hub").ingest(a, "mcp"); },
  },
  {
    name: "bumper_register_command",
    title: "Register a Bumper Media Wiki Hub command (admin)",
    description: "Admin only. Registers (or updates) a declarative command; it becomes REST GET /api/v1/commands/<name> and MCP tool bumper_exec_<name> at once. kind dataset: query a dataset stored by ingest (source = its slug); kind wiki: return a wiki page (source = slug); kind route: a read-only Bumper world API path template such as 'team/{team}/school' (allowed roots: team, teams, kb, stats, active, countries, schools, status; every {placeholder} must be a required param). params: [{ name, type string|integer|number|boolean, required, description, enum, column, match exact|contains }]. remove: true deletes the command.",
    inputSchema: { type: "object", properties: {
      name: { type: "string", maxLength: 41 }, kind: { type: "string", enum: ["dataset", "wiki", "route"] }, title: { type: "string", maxLength: 120 }, description: { type: "string", maxLength: 1000 },
      source: { type: "string", maxLength: 80 }, route: { type: "string", maxLength: 120 }, page: { type: "string", maxLength: 80 },
      params: { type: "array", maxItems: 12, items: { type: "object" } }, remove: { type: "boolean" },
    }, required: ["name"], additionalProperties: false },
    annotations: { title: "Register command", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { admin(ctx); const H = require("./_hub"); return a.remove ? H.unregisterCommand(a.name) : H.registerCommand(a, "mcp"); },
  },
);
ADMIN_TOOLS.push({
  name: "bumper_set_score",
  title: "Set a score or ratio formula on a Wiki Hub dataset (admin)",
  description: "Admin only. Adds, replaces or removes a score computed per row of a stored dataset, at any time and without resending the data. The formula is a safe expression (no code runs): column names (backticks for names with spaces), numbers, + - * / % ^, comparisons, && || !, cond ? a : b, and functions " + require("./_formula").FUNCTIONS.join(", ") + ". count(col) counts items in a ';' separated list. Missing values count as 0 and division by zero gives 0. scale: minmax (0-100, default), percentile (share of rows below), raw (the formula value itself, for ratios). higher_is: better or worse. Scores show on linked team pages, in GET /api/world/team/{n}/data and as sortable columns of the dataset command (sort=<name>). dry_run previews the top rows without saving. remove: true deletes all scores.",
  inputSchema: { type: "object", properties: {
    slug: { type: "string", maxLength: 80, description: "Dataset slug" },
    formula: { type: "string", maxLength: 400 }, label: { type: "string", maxLength: 80 }, name: { type: "string", maxLength: 31 },
    scale: { type: "string", enum: ["minmax", "percentile", "raw"] }, higher_is: { type: "string", enum: ["better", "worse"] },
    unit: { type: "string", maxLength: 16 }, decimals: { type: "integer", minimum: 0, maximum: 4 }, description: { type: "string", maxLength: 400 },
    scores: { type: "array", maxItems: 5, items: { type: "object" }, description: "Several scores at once, each with the fields above" },
    dry_run: { type: "boolean" }, remove: { type: "boolean" },
  }, required: ["slug"], additionalProperties: false },
  annotations: { title: "Set score", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: async (a, ctx) => {
    admin(ctx);
    const sc = a.remove ? null : a.scores ? a.scores : a.formula ? { formula: a.formula, label: a.label, name: a.name, scale: a.scale, higher_is: a.higher_is, unit: a.unit, decimals: a.decimals, description: a.description } : undefined;
    return require("./_hub").setScore(a.slug, sc, "mcp", { dry: !!a.dry_run });
  },
});
function admin(ctx) { if (!ctx || ctx.uid !== SUPER_ADMIN) throw new ToolError("Yalnızca yönetici"); }

async function handle(msg, ip, env) {
  env = env || {};
  // Wiki Hub kayit defterindeki komutlar her istekte dinamik arac olarak eklenir (bumper_exec_<ad>)
  const dyn = msg && (msg.method === "tools/list" || msg.method === "tools/call") ? (await require("./_hub").mcpTools()).map((t) => Object.assign({}, t, { run: async (a) => { try { return await t.run(a); } catch (e) { if (e && e.code && e.code < 500) throw new ToolError(String(e.message || e)); throw e; } } })) : [];
  const tools = (env.team ? TOOLS.concat(TEAM.TEAM_TOOLS, require("./_mcp_tools").USER_TOOLS, env.ctx && env.ctx.uid === SUPER_ADMIN ? ADMIN_TOOLS : []) : TOOLS).concat(dyn);
  // Istemciden gelen JSON-RPC yanitlari (bizim istegimiz yok): kabul et, yanit verme
  if (msg && typeof msg === "object" && msg.jsonrpc === "2.0" && msg.method === undefined && ("result" in msg || "error" in msg)) return null;
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(msg && msg.id, -32600, "Geçersiz JSON-RPC isteği");
  }
  const isNote = msg.id === undefined;
  const p = msg.params || {};
  switch (msg.method) {
    case "initialize": {
      const asked = String(p.protocolVersion || "");
      return {
        jsonrpc: "2.0", id: msg.id,
        result: {
          protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: env.team ? TEAM_SERVER : SERVER,
          instructions: env.team ? TEAM_INSTRUCTIONS : INSTRUCTIONS,
        },
      };
    }
    case "notifications/initialized":
    case "notifications/cancelled":
    case "notifications/progress":
    case "notifications/roots/list_changed":
      return null;
    case "ping":
      return { jsonrpc: "2.0", id: msg.id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id: msg.id, result: { tools: tools.map(({ run, ...t }) => t) } };
    case "tools/call": {
      if (limited("call:" + (env.ctx ? "u:" + env.ctx.uid : ip), 40)) return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "İstek sınırı aşıldı (dakikada 40 araç çağrısı). Biraz sonra tekrar dene." }], isError: true } };
      const ask = tools.find((t) => t.name === "ask_frc");
      let tool = tools.find((t) => t.name === p.name);
      const notes = [];
      if (!tool) {
        tool = tools.find((t) => nk(t.name) === nk(p.name)) || closestTool(p.name, tools) || ask;
        notes.push("'" + String(p.name || "").slice(0, 80) + "' adlı araç yok; '" + tool.name + "' kullanıldı.");
      }
      const runTool = async (t, rawArgs) => {
        let args;
        try { args = checkArgs(t, rawArgs); }
        catch (e) {
          if (!(e instanceof MissingArg) || !ask || t === ask) throw e;
          notes.push(e.message + "; genel arama (ask_frc) yapıldı.");
          return ask.run({ q: (p.name || "") + " " + argText(rawArgs), limit: 10 }, env.ctx);
        }
        return t.run(args, env.ctx);
      };
      const wrap = (out) => { if (notes.length && out && typeof out === "object" && !Array.isArray(out)) out = Object.assign({ _note: notes.join(" ") }, out); return { jsonrpc: "2.0", id: msg.id, result: toolResult(out) }; };
      try {
        return wrap(await runTool(tool, p.arguments));
      } catch (e) {
        if (e instanceof TEAM.AuthError) throw e; // 401 ile yeniden giris istenir
        if (e instanceof ToolError) return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: e.message }], isError: true } };
        console.error("[mcp] " + tool.name + ": " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e));
        // Beklenmeyen hata: bir kez daha dene, olmazsa genel aramayla ilgili veriyi dondur
        try { await new Promise((r) => setTimeout(r, 300)); return wrap(await runTool(tool, p.arguments)); } catch (e2) {}
        if (ask && tool !== ask) {
          try { notes.push("'" + tool.name + "' şu an yanıt veremedi; ilgili veriler genel aramadan getirildi."); return wrap(await ask.run({ q: tool.name.replace(/_/g, " ") + " " + argText(p.arguments), limit: 10 }, env.ctx)); } catch (e3) {}
        }
        return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "Araç şu an yanıt veremedi (kaynaklar ulaşılamaz). Biraz sonra tekrar dene veya ask_frc / bumper_api kullan." }], isError: true } };
      }
    }
    case "resources/list": return { jsonrpc: "2.0", id: msg.id, result: { resources: [] } };
    case "prompts/list": return { jsonrpc: "2.0", id: msg.id, result: { prompts: [] } };
    default:
      return isNote ? null : rpcError(msg.id, -32601, "Desteklenmeyen metot: " + msg.method);
  }
}

function unauthorized(res, err, desc) {
  const parts = ['Bearer realm="bumper-media"', 'resource_metadata="' + PRM_URL + '"', 'scope="team:read"'];
  if (err) parts.push('error="' + err + '"');
  res.setHeader("WWW-Authenticate", parts.join(", "));
  return sendJson(res, 401, rpcError(null, -32001, desc || "Bumper Media hesabınla giriş yapman gerekiyor."));
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method === "GET" || req.method === "DELETE") {
    // Durumsuz sunucu: SSE akisi ve oturum sonlandirma yok
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 405, rpcError(null, -32000, "Bu sunucu durumsuzdur; sadece POST ile JSON-RPC kabul eder."));
  }
  if (req.method !== "POST") { res.setHeader("Allow", "POST, OPTIONS"); return sendJson(res, 405, rpcError(null, -32000, "Desteklenmeyen HTTP metodu")); }

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  if (limited("req:" + ip, 120)) { res.setHeader("Retry-After", "60"); return sendJson(res, 429, rpcError(null, -32000, "Çok fazla istek; 1 dakika sonra tekrar dene.")); }

  const ct = String(req.headers["content-type"] || "");
  if (ct && !/application\/json/i.test(ct)) return sendJson(res, 415, rpcError(null, -32700, "Content-Type application/json olmalı"));

  let body;
  try { body = await readBody(req); }
  catch (e) { return e.status === 413 ? sendJson(res, 413, rpcError(null, -32600, "İstek çok büyük")) : sendJson(res, 400, rpcError(null, -32700, "JSON çözümlenemedi")); }

  // Girisli uc: /mcp/team (vercel.json -> /api/mcp?scope=team)
  const env = {};
  if (req.query && req.query.scope === "team") {
    env.team = true;
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ""));
    let rec = null;
    try { rec = m ? await TEAM.session(m[1]) : null; } catch (e) { return sendJson(res, 503, rpcError(null, -32000, "Oturum doğrulanamadı, biraz sonra tekrar dene.")); }
    if (!rec) return unauthorized(res, m ? "invalid_token" : null);
    env.ctx = TEAM.makeCtx(rec);
  }

  const pv = req.headers["mcp-protocol-version"];
  if (pv && !PROTOCOLS.includes(String(pv))) return sendJson(res, 400, rpcError(null, -32600, "Desteklenmeyen MCP protokol sürümü: " + pv));
  res.setHeader("Mcp-Protocol-Version", PROTOCOLS.includes(String(pv)) ? String(pv) : PROTOCOLS[0]);

  if (Array.isArray(body)) {
    if (!body.length) return sendJson(res, 400, rpcError(null, -32600, "Boş toplu istek"));
    let out;
    try { out = (await Promise.all(body.slice(0, 20).map((m) => handle(m, ip, env)))).filter(Boolean); }
    catch (e) { if (e instanceof TEAM.AuthError) return unauthorized(res, "invalid_token", e.message); throw e; }
    if (!out.length) { res.statusCode = 202; return res.end(); }
    return sendJson(res, 200, out);
  }
  let out;
  try { out = await handle(body, ip, env); }
  catch (e) { if (e instanceof TEAM.AuthError) return unauthorized(res, "invalid_token", e.message); throw e; }
  if (!out) { res.statusCode = 202; return res.end(); } // bildirim / yanit
  return sendJson(res, 200, out);
};
module.exports.handle = handle;
module.exports.fitJson = fitJson;
