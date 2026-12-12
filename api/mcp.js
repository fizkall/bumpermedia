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
  "Bumper Media FRC connector. Combines FIRST Robotics Competition team and event data from The Blue Alliance (TBA), Statbotics (EPA) and Bumper Media's own OSINT and community data. " +
  "get_team_full_profile answers questions about a team, get_event_analytics about an event, compare_teams_for_alliance compares teams for alliance selection, and search_bumper_media_intel searches Bumper Media community content and Turkish FRC OSINT. " +
  "For the world archive of every FRC team use search_world_teams (detailed filters: country, rookie years, fields a team has or misses, completeness), get_world_team_detail (one team with selectable parts: coverage, site text, AI wiki, Wayback, live TBA) and get_world_stats (grouped counts and field coverage). " +
  "Each response has a sources field showing which source answered; if one source is unavailable the others still return.";
const MAX_BODY = 64 * 1024;
const MAX_TEXT = 90000;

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

// ---------- Girdi dogrulama (sema ile uyumlu, hafif) ----------
function checkArgs(tool, args) {
  const s = tool.inputSchema;
  if (args == null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) throw new ToolError("arguments bir nesne olmalı");
  for (const r of s.required || []) if (args[r] === undefined || args[r] === null || args[r] === "") throw new ToolError("Eksik parametre: " + r);
  for (const k of Object.keys(args)) if (!s.properties[k]) throw new ToolError("Bilinmeyen parametre: " + k);
  return args;
}

function toolResult(obj) {
  let text = JSON.stringify(obj);
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) + "…(kısaltıldı)";
  return { content: [{ type: "text", text }], isError: false };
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
    name: "add_frc_news",
    title: "Add news to Bumper Media (admin)",
    description: "Adds news articles to the Bumper Media FRC resources wiki as published 'olay' (news) records. One item per distinct news story; put the Turkish and English versions of the same story in one item (title/summary and title_en/summary_en). Do not invent dates, places or translations. Records with the same title are merged. Returns the page URLs.",
    inputSchema: { type: "object", properties: { news: { type: "array", minItems: 1, maxItems: 30, items: NEWS_ITEM } }, required: ["news"], additionalProperties: false },
    annotations: { title: "Add news", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, ctx) => { if (!ctx || ctx.uid !== SUPER_ADMIN) throw new ToolError("Yalnızca yönetici"); return require("./_kb").addNews(a.news, "mcp"); },
  },
];

async function handle(msg, ip, env) {
  env = env || {};
  const tools = env.team ? TOOLS.concat(TEAM.TEAM_TOOLS, env.ctx && env.ctx.uid === SUPER_ADMIN ? ADMIN_TOOLS : []) : TOOLS;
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
      const tool = tools.find((t) => t.name === p.name);
      if (!tool) return rpcError(msg.id, -32602, "Bilinmeyen araç: " + String(p.name || ""));
      if (limited("call:" + (env.ctx ? "u:" + env.ctx.uid : ip), 40)) return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "İstek sınırı aşıldı (dakikada 40 araç çağrısı). Biraz sonra tekrar dene." }], isError: true } };
      try {
        const out = await tool.run(checkArgs(tool, p.arguments), env.ctx);
        return { jsonrpc: "2.0", id: msg.id, result: toolResult(out) };
      } catch (e) {
        if (e instanceof TEAM.AuthError) throw e; // 401 ile yeniden giris istenir
        const known = e instanceof ToolError;
        if (!known) console.error("[mcp] " + tool.name + ": " + (e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e));
        return { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: known ? e.message : "Araç çalışırken beklenmeyen bir hata oluştu; tekrar dene." }], isError: true } };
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
