#!/usr/bin/env node
/* Bumper Media dinamik MCP sunucusu (yerel, stdio)
 *
 * Asil MCP sunucusu canlidadir: https://bumpermedia.online/mcp (api/mcp.js). Kayit defterindeki
 * (R2: hub/registry.json) her komutu her istekte bumper_exec_<ad> araci olarak sunar; ek kurulum gerekmez.
 * Bu dosya, Claude Code / Claude Desktop'ta yerel stdio sunucusu isteyenler icindir:
 *   - tools/list: canli /mcp listesini alir (temel + dinamik araclar); ag yoksa mcp-tools-registry.json'dan okur
 *   - okuma araclari canli /mcp'ye iletilir
 *   - bumper_ingest_and_compile ve bumper_register_command, BUMPER_MEDIA_API_KEY (yonetici bm_ anahtari)
 *     ile REST'e (POST /api/v1/ingest, /api/v1/commands/register) gider; sonra liste yenilenir
 *
 * Kurulum: claude mcp add bumper-hub -e BUMPER_MEDIA_API_KEY=bm_... -- node /yol/bumpermedia/mcp-server.js
 * Ortam: BUMPER_API_BASE (varsayilan https://bumpermedia.online), BUMPER_MEDIA_API_KEY (yalnizca yazma icin)
 * Bagimlilik yok (Node 18+).
 */
"use strict";
const fs = require("fs");
const path = require("path");

const BASE = String(process.env.BUMPER_API_BASE || "https://bumpermedia.online").replace(/\/+$/, "");
const KEY = process.env.BUMPER_MEDIA_API_KEY || "";
const REG_FILE = path.join(__dirname, "mcp-tools-registry.json");
const UA = "bumper-mcp-local/1.0";

const WRITE_TOOLS = [
  {
    name: "bumper_ingest_and_compile",
    description: "Compile raw data (Markdown/plain text in content, or any JSON in data) into a published Bumper Media Wiki page. An array of objects is also stored as a dataset and auto-registered as command bumper_exec_<slug>. Needs BUMPER_MEDIA_API_KEY (admin).",
    inputSchema: { type: "object", properties: { title: { type: "string" }, slug: { type: "string" }, summary: { type: "string" }, content: { type: "string" }, data: {}, tags: { type: "array", items: { type: "string" } }, source: { type: "string" }, command: {}, commands: { type: "array", items: { type: "object" } }, attach: {}, attach_note: { type: "string" }, year: { type: "integer" } } },
    rest: "/api/v1/ingest",
  },
  {
    name: "bumper_register_command",
    description: "Register a declarative command (kind dataset | wiki | route) so it appears as REST GET /api/v1/commands/<name> and MCP tool bumper_exec_<name>. Needs BUMPER_MEDIA_API_KEY (admin). remove: true deletes it.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, kind: { type: "string", enum: ["dataset", "wiki", "route"] }, title: { type: "string" }, description: { type: "string" }, source: { type: "string" }, route: { type: "string" }, page: { type: "string" }, params: { type: "array", items: { type: "object" } }, remove: { type: "boolean" } }, required: ["name"] },
    rest: "/api/v1/commands/register",
  },
];

async function http(p, init) {
  const r = await fetch(BASE + p, Object.assign({ signal: AbortSignal.timeout(30000) }, init, { headers: Object.assign({ "User-Agent": UA, Accept: "application/json" }, (init && init.headers) || {}) }));
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch (e) { j = { error: t.slice(0, 300) }; }
  if (!r.ok) throw new Error((j && j.error && (j.error.message || j.error)) || "HTTP " + r.status);
  return j;
}
const remote = (method, params) => http("/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });

async function listTools() {
  let tools;
  try { tools = (await remote("tools/list", {})).result.tools; }
  catch (e) { // ag yok: repodaki kopya
    let reg = { mcp_tools: [] }; try { reg = JSON.parse(fs.readFileSync(REG_FILE, "utf8")); } catch (x) {}
    tools = [
      { name: "bumper_read_wiki", description: "Read a Bumper Media Wiki page with live linked data (offline list; calls need network).", inputSchema: { type: "object", properties: { slug: { type: "string" }, limit: { type: "integer" } }, required: ["slug"] } },
      { name: "bumper_query_data", description: "List or run Bumper Media Wiki Hub commands.", inputSchema: { type: "object", properties: { command: { type: "string" }, args: { type: "object" } } } },
    ].concat(reg.mcp_tools || []);
  }
  return tools.filter((t) => !WRITE_TOOLS.some((w) => w.name === t.name)).concat(WRITE_TOOLS.map(({ rest, ...t }) => t));
}
async function callTool(name, args) {
  const w = WRITE_TOOLS.find((t) => t.name === name);
  if (w) {
    if (!/^bm_/.test(KEY)) return { content: [{ type: "text", text: "Yazma için BUMPER_MEDIA_API_KEY (yönetici bm_ anahtarı) ortam değişkeni gerekli." }], isError: true };
    const isRemove = name === "bumper_register_command" && args && args.remove;
    const out = await http(isRemove ? "/api/v1/commands/unregister" : w.rest, { method: "POST", headers: { "Content-Type": "application/json", "X-BM-Auth-Key": KEY }, body: JSON.stringify(args || {}) });
    notify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }); // yeni komut: istemci listeyi yeniler
    return { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] };
  }
  const r = await remote("tools/call", { name, arguments: args || {} });
  if (r.error) return { content: [{ type: "text", text: r.error.message || "Hata" }], isError: true };
  return r.result;
}

// ---------- stdio JSON-RPC (satir basina bir mesaj) ----------
const notify = (m) => process.stdout.write(JSON.stringify(m) + "\n");
async function onMessage(msg) {
  const reply = (result) => notify({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message) => notify({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  if (msg.id === undefined) return; // bildirimler
  try {
    switch (msg.method) {
      case "initialize": return reply({ protocolVersion: (msg.params && msg.params.protocolVersion) || "2025-06-18", capabilities: { tools: { listChanged: true } }, serverInfo: { name: "bumper-hub-local", version: "1.0.0" },
        instructions: "Bumper Media Wiki Hub. Read: bumper_read_wiki, bumper_query_data, bumper_exec_<command>. Write (admin key): bumper_ingest_and_compile, bumper_register_command." });
      case "ping": return reply({});
      case "tools/list": return reply({ tools: await listTools() });
      case "tools/call": return reply(await callTool(msg.params && msg.params.name, msg.params && msg.params.arguments));
      case "resources/list": return reply({ resources: [] });
      case "prompts/list": return reply({ prompts: [] });
      default: return fail(-32601, "Desteklenmeyen metot: " + msg.method);
    }
  } catch (e) { return msg.method === "tools/call" ? reply({ content: [{ type: "text", text: String(e.message || e) }], isError: true }) : fail(-32603, String(e.message || e)); }
}
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d; let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch (e) { notify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON çözümlenemedi" } }); continue; }
    onMessage(m);
  }
});
