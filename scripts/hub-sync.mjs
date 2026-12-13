#!/usr/bin/env node
// Wiki Hub kayit defterini repoya yansitir:
//   mcp-tools-registry.json  <- GET /api/v1/commands (kayitli komutlar + MCP arac tanimlari)
//   CLAUDE.md                <- "<!-- HUB:START -->...<!-- HUB:END -->" blogu yeniden yazilir
// Canli kayit defteri R2'dedir (hub/registry.json); bu dosyalar onun repodaki kopyasidir.
// Calistir: node scripts/hub-sync.mjs            (BUMPER_API_BASE varsayilan https://bumpermedia.online)
//           node scripts/hub-sync.mjs --check    (degisiklik varsa 1 ile cikar, yazmaz)
// GitHub Actions: .github/workflows/hub-sync.yml her gun calistirir ve degisikligi commit'ler.
import { readFileSync, writeFileSync, existsSync } from "fs";
import { createRequire } from "module";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.BUMPER_API_BASE || "https://bumpermedia.online").replace(/\/+$/, "");
const CHECK = process.argv.includes("--check");
const require = createRequire(import.meta.url);
const { claudeBlock } = require(join(ROOT, "api/_hub.js"));

const r = await fetch(BASE + "/api/v1/commands", { headers: { Accept: "application/json", "User-Agent": "bumper-hub-sync/1.0" } });
if (!r.ok) { console.error("Kayit defteri alinamadi: HTTP " + r.status); process.exit(2); }
const list = await r.json();

const regPath = join(ROOT, "mcp-tools-registry.json");
const reg = JSON.stringify({
  $comment: "scripts/hub-sync.mjs tarafindan uretilir. Canli kaynak: " + BASE + "/api/v1/commands (R2: hub/registry.json). Elle duzenleme; komut eklemek icin POST /api/v1/commands/register.",
  source: BASE + "/api/v1/commands", version: list.version, updatedAt: list.updatedAt, count: list.count,
  base_tools: ["bumper_read_wiki", "bumper_query_data", "bumper_ingest_and_compile", "bumper_register_command"],
  commands: list.commands, mcp_tools: list.mcp_tools,
}, null, 2) + "\n";

const mdPath = join(ROOT, "CLAUDE.md");
const md = existsSync(mdPath) ? readFileSync(mdPath, "utf8") : "";
const block = claudeBlock(list);
const re = /<!-- HUB:START[\s\S]*?<!-- HUB:END -->/;
const nextMd = re.test(md) ? md.replace(re, block) : md.replace(/\s*$/, "\n\n") + block + "\n";

const oldReg = existsSync(regPath) ? readFileSync(regPath, "utf8") : "";
const changed = [];
if (oldReg !== reg) changed.push("mcp-tools-registry.json");
if (md !== nextMd) changed.push("CLAUDE.md");
if (CHECK) { console.log(changed.length ? "Guncel degil: " + changed.join(", ") : "Guncel"); process.exit(changed.length ? 1 : 0); }
if (oldReg !== reg) writeFileSync(regPath, reg);
if (md !== nextMd) writeFileSync(mdPath, nextMd);
console.log((changed.length ? "Yazildi: " + changed.join(", ") : "Degisiklik yok") + " (" + list.count + " komut)");
